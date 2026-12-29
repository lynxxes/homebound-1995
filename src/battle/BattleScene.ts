import bestiaryData from '../data/bestiary.json';
import partyData from '../data/party.json';
import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import { getItemById, type CatalogItem } from '../engine/ItemCatalog';
import {
  FONT_UI,
  PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  drawPixelText,
  drawScanlines,
  drawScrew,
} from '../engine/Palette';
import { SaveManager, type SavedPartyMember } from '../engine/SaveManager';
import { SpriteCache } from '../engine/SpriteCache';
import { SignalLostOverlay, type VictorySummary } from '../ui/SignalLostOverlay';
import { OscilloscopeArena } from './OscilloscopeArena';
import { TunerAttackBar, type TunerResult } from './TunerAttackBar';

export type BattleState =
  | 'PLAYER_CMD'
  | 'ACTION_RESOLVE'
  | 'ENEMY_TRANSMISSION'
  | 'OSCILLOSCOPE_DODGE'
  | 'VICTORY'
  | 'SIGNAL_LOST';

type CommandId = 'STRIKE' | 'TUNE' | 'PACK' | 'REACH';
const COMMANDS: readonly CommandId[] = ['STRIKE', 'TUNE', 'PACK', 'REACH'];

interface BestiaryEnemy {
  id: string;
  name: string;
  tier: string;
  zone: string;
  hp: number;
  atk: number;
  def: number;
  clarityMax: number;
  exp: number;
  quarters: number;
  sprite: string;
  transmission: string;
  oscilloscopePattern: string;
}

interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  timer: number;
}

interface ActiveVfx {
  sprite: string;
  x: number;
  y: number;
  w: number;
  h: number;
  timer: number;
  maxTimer: number;
}

export interface BattleVictoryResult {
  enemyId: string;
  pacified: boolean;
}

export interface BattleCallbacks {
  onVictory: (result: BattleVictoryResult) => void;
  onRewind: () => void;
  onReturnTitle: () => void;
}

const ALL_ENEMIES: readonly BestiaryEnemy[] = bestiaryData.enemies;
const STABILITY_RESONANCE_THRESHOLD = 70;

// Oscilloscope frame bounds matching Sheet 27
const SCOPE_FRAME = { x: 10, y: 126, w: 328, h: 90 };
const ARENA_BOUNDS = { x: 18, y: 136, w: 312, h: 72 };

/**
 * HOMEBOUND (1995) — Original 1995 Analog Battle Engine
 * Matching `26_Battle_UI_Kit_Homebound_v2.jpg`, `27_Battle_Screen_Mockup_Homebound_v2.jpg`,
 * and `32_UI_Victory_and_Game_Over.jpg`.
 *
 * Deterministic 6-state machine:
 *   1. PLAYER_CMD          (STRIKE / TUNE / PACK / REACH + TunerAttackBar)
 *   2. ACTION_RESOLVE      (Party pose + VFX burst + screen shake + popups)
 *   3. ENEMY_TRANSMISSION  ([STATIC]: ... notched radio speech bubble)
 *   4. OSCILLOSCOPE_DODGE  (5s real-time cassette-icon bullet-dodge + +2 HZ graze)
 *   5. VICTORY             (STATIC QUIETED! + EXP/Quarters/Drops + TUNED UP!)
 *   6. SIGNAL_LOST         (Snapped cassette + [<< REWIND] / [TITLE])
 */
export class BattleScene {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly sprites: SpriteCache;

  private readonly tunerBar: TunerAttackBar;
  private readonly arena: OscilloscopeArena;
  private readonly overlay: SignalLostOverlay;

  private state: BattleState = 'PLAYER_CMD';
  private subMenu: 'root' | 'tune' | 'pack' | 'tuner' = 'root';
  private callbacks: BattleCallbacks | null = null;

  // Encounter state
  private enemy: BestiaryEnemy = ALL_ENEMIES[0]!;
  private enemyHp = 100;
  private enemyMaxHp = 100;
  private enemyStability = 0; // 0..100 (amber resonance zone >= 70)
  private enemyChannel = 'CH-04';
  private enemyFlashTimer = 0;
  private enemyShakeTimer = 0;
  private pacified = false;

  // Party turn state
  private activeMemberIdx = 0;
  private cmdCursor = 0;
  private subCursor = 0;
  private hurtFlashByMember = new Map<string, number>();

  // Action resolve visuals
  private resolveTimer = 0;
  private resolveMessage = '';
  private actingMemberId: string | null = null;
  private actingPose: 'attack' | 'act' | 'victory' = 'attack';
  private activeVfx: ActiveVfx | null = null;
  private readonly popups: FloatingPopup[] = [];

  // Transmission & camera shake
  private transmissionTimer = 0;
  private screenShake = 0;
  private elapsed = 0;
  private statusBanner = '';

  constructor(
    input: InputManager,
    audio: AudioManager,
    saves: SaveManager,
    sprites?: SpriteCache
  ) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
    this.sprites = sprites ?? new SpriteCache();

    this.tunerBar = new TunerAttackBar(input, audio);
    this.arena = new OscilloscopeArena(input, audio, this.sprites);
    this.overlay = new SignalLostOverlay(input, audio, this.sprites);
  }

  public getState(): BattleState {
    return this.state;
  }

  public startEncounter(
    enemyId: string,
    callbacks: BattleCallbacks,
    options?: { cueId?: string }
  ): void {
    const found =
      ALL_ENEMIES.find((e) => e.id === enemyId) ??
      ALL_ENEMIES.find((e) => e.id === 'culvert_leviathan') ??
      ALL_ENEMIES[0]!;

    this.enemy = found;
    this.enemyMaxHp = found.hp;
    this.enemyHp = found.hp;
    this.enemyStability = 18; // Baseline signal lock
    this.enemyChannel = found.tier === 'boss' ? 'CH-04' : 'CH-03';
    this.enemyFlashTimer = 0;
    this.enemyShakeTimer = 0;
    this.pacified = false;

    this.callbacks = callbacks;
    this.state = 'PLAYER_CMD';
    this.subMenu = 'root';
    this.cmdCursor = 0;
    this.subCursor = 0;
    this.activeMemberIdx = this.findNextLivingMember(0);
    this.actingMemberId = null;
    this.activeVfx = null;
    this.popups.length = 0;
    this.hurtFlashByMember.clear();
    this.screenShake = 0;
    this.overlay.hide();
    this.arena.stop();

    const lead = this.getActiveMember();
    this.statusBanner = `${found.name.toUpperCase()} TUNED IN! ${lead?.name ?? 'SAM'}'S TURN.`;

    this.audio.setDialogueDucking(false);
    this.audio.setBattleAmbienceDucking(true);
    this.audio.playSfx('battle_start');
    const battleCueId =
      options?.cueId ??
      (found.id === 'culvert_leviathan' || found.tier === 'boss'
        ? 'BATTLE_BOSS_CULVERT_LEVIATHAN'
        : 'BATTLE_ACT1_STANDARD');
    void this.audio.playCue(battleCueId);
  }

  private getParty(): SavedPartyMember[] {
    return this.saves.getActiveSave()?.party ?? [];
  }

  private getActiveMember(): SavedPartyMember | undefined {
    return this.getParty()[this.activeMemberIdx];
  }

  private findNextLivingMember(startFrom: number): number {
    const party = this.getParty();
    for (let i = startFrom; i < party.length; i++) {
      if ((party[i]?.hp ?? 0) > 0) return i;
    }
    return -1;
  }

  private isPartyDefeated(): boolean {
    const party = this.getParty();
    return party.length > 0 && party.every((m) => m.hp <= 0);
  }

  private getMemberTuneSkills(memberId: string) {
    const def = partyData.characters.find((c) => c.id === memberId);
    return def?.tuneSkills ?? [];
  }

  private getUsablePackItems(): Array<{ item: CatalogItem; qty: number }> {
    const inv = this.saves.getActiveSave()?.inventory ?? {};
    const out: Array<{ item: CatalogItem; qty: number }> = [];
    for (const [id, qty] of Object.entries(inv)) {
      if (qty <= 0) continue;
      const item = getItemById(id);
      if (item && item.category === 'consumable') {
        out.push({ item, qty });
      }
    }
    return out;
  }

  // ============================================================================
  // UPDATE (60 FPS STATE MACHINE)
  // ============================================================================

  public update(dt: number): void {
    this.elapsed += dt;
    this.saves.tickOdometer(dt);

    if (this.enemyFlashTimer > 0) this.enemyFlashTimer = Math.max(0, this.enemyFlashTimer - dt);
    if (this.enemyShakeTimer > 0) this.enemyShakeTimer = Math.max(0, this.enemyShakeTimer - dt);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 28);

    for (const [id, t] of this.hurtFlashByMember) {
      const next = t - dt;
      if (next <= 0) this.hurtFlashByMember.delete(id);
      else this.hurtFlashByMember.set(id, next);
    }

    if (this.activeVfx) {
      this.activeVfx.timer -= dt;
      if (this.activeVfx.timer <= 0) this.activeVfx = null;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      if (!p) continue;
      p.timer -= dt;
      p.y -= 20 * dt;
      if (p.timer <= 0) this.popups.splice(i, 1);
    }

    switch (this.state) {
      case 'PLAYER_CMD':
        this.updatePlayerCmd(dt);
        break;
      case 'ACTION_RESOLVE':
        this.updateActionResolve(dt);
        break;
      case 'ENEMY_TRANSMISSION':
        this.updateEnemyTransmission(dt);
        break;
      case 'OSCILLOSCOPE_DODGE':
        this.arena.update(dt);
        break;
      case 'VICTORY':
      case 'SIGNAL_LOST':
        this.overlay.update(dt);
        break;
    }
  }

  private updatePlayerCmd(dt: number): void {
    const member = this.getActiveMember();
    if (!member || member.hp <= 0) {
      this.advanceTurnOrEnemyPhase();
      return;
    }

    // Active Tuner Attack Bar (88-108 MHz)
    if (this.subMenu === 'tuner') {
      this.tunerBar.update(dt);
      return;
    }

    // TUNE skill submenu
    if (this.subMenu === 'tune') {
      const skills = this.getMemberTuneSkills(member.id);
      if (skills.length === 0) {
        this.subMenu = 'root';
        return;
      }
      if (this.input.isRepeated('up')) {
        this.subCursor = (this.subCursor + skills.length - 1) % skills.length;
        this.audio.sfx.playTunerTick(1.05);
      } else if (this.input.isRepeated('down')) {
        this.subCursor = (this.subCursor + 1) % skills.length;
        this.audio.sfx.playTunerTick(0.95);
      } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
        this.subMenu = 'root';
        this.audio.sfx.playCancelChime();
      } else if (this.input.isJustPressed('confirm')) {
        const skill = skills[this.subCursor];
        if (!skill) return;
        if (member.hz < skill.hzCost) {
          this.audio.sfx.playStaticBurst(0.1);
          this.statusBanner = `NEED ${skill.hzCost} HZ! GRAZE WAVES TO RECOVER HZ.`;
          return;
        }
        this.executeTuneSkill(member, skill);
      }
      return;
    }

    // PACK consumable submenu
    if (this.subMenu === 'pack') {
      const items = this.getUsablePackItems();
      if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
        this.subMenu = 'root';
        this.audio.sfx.playCancelChime();
        return;
      }
      if (items.length === 0) return;

      if (this.input.isRepeated('up')) {
        this.subCursor = (this.subCursor + items.length - 1) % items.length;
        this.audio.sfx.playTunerTick(1.05);
      } else if (this.input.isRepeated('down')) {
        this.subCursor = (this.subCursor + 1) % items.length;
        this.audio.sfx.playTunerTick(0.95);
      } else if (this.input.isJustPressed('confirm')) {
        const picked = items[this.subCursor];
        if (picked) {
          this.executePackItem(member, picked.item);
        }
      }
      return;
    }

    // Root vertical cassette-deck buttons: STRIKE / TUNE / PACK / REACH
    if (this.input.isRepeated('up')) {
      this.cmdCursor = (this.cmdCursor + COMMANDS.length - 1) % COMMANDS.length;
      this.audio.sfx.playTunerTick(1.06);
    } else if (this.input.isRepeated('down')) {
      this.cmdCursor = (this.cmdCursor + 1) % COMMANDS.length;
      this.audio.sfx.playTunerTick(0.95);
    } else if (this.input.isJustPressed('confirm')) {
      const cmd = COMMANDS[this.cmdCursor];
      if (cmd === 'STRIKE') {
        this.subMenu = 'tuner';
        this.tunerBar.start(
          { speed: this.enemy.tier === 'boss' ? 1.08 : 0.96 },
          (res) => this.resolveStrike(member, res)
        );
      } else if (cmd === 'TUNE') {
        this.subMenu = 'tune';
        this.subCursor = 0;
        this.audio.sfx.playConfirmChime();
      } else if (cmd === 'PACK') {
        this.subMenu = 'pack';
        this.subCursor = 0;
        this.audio.sfx.playConfirmChime();
      } else if (cmd === 'REACH') {
        this.executeReach(member);
      }
    }
  }

  private resolveStrike(member: SavedPartyMember, res: TunerResult): void {
    this.subMenu = 'root';
    const weapon = getItemById(member.weapon);
    const totalAtk = member.atk + (weapon?.atk ?? 6);
    const raw = Math.max(8, totalAtk * 2.1 - this.enemy.def * 0.65);
    const dmg = Math.max(4, Math.round(raw * res.multiplier));

    this.enemyHp = Math.max(0, this.enemyHp - dmg);
    if (this.enemyHp <= 0) {
      this.audio.playSfx('enemy_defeated');
    }
    // Landing a clean strike also slightly rattles the enemy's frequency stability
    this.enemyStability = Math.min(100, this.enemyStability + (res.isCrit ? 10 : 5));
    this.enemyFlashTimer = 0.24;
    this.enemyShakeTimer = res.isCrit ? 0.34 : 0.18;
    this.screenShake = res.isCrit ? 6 : 2.5;

    this.actingMemberId = member.id;
    this.actingPose = 'attack';
    this.activeVfx = {
      sprite: 'sprites/party/battle/vfx_slash_arc.png',
      x: 228,
      y: 78,
      w: res.isCrit ? 72 : 54,
      h: res.isCrit ? 72 : 54,
      timer: 0.38,
      maxTimer: 0.38,
    };

    this.popups.push({
      x: 228,
      y: 52,
      text: res.isCrit ? `-${dmg} CRIT!` : `-${dmg}`,
      color: res.isCrit ? PALETTE.AMBER : PALETTE.WHITE,
      timer: 0.95,
    });

    this.resolveMessage = res.isCrit
      ? `${member.name} LOCKED ${res.frequencyMhz} MHz! 1.75x CRITICAL (${dmg} DMG)!`
      : `${member.name} STRUCK FOR ${dmg} DMG (${res.grade}).`;
    this.enterActionResolve(0.95);
  }

  private executeTuneSkill(
    member: SavedPartyMember,
    skill: { id: string; name: string; hzCost: number; effect: string }
  ): void {
    this.subMenu = 'root';
    member.hz = Math.max(0, member.hz - skill.hzCost);
    this.actingMemberId = member.id;
    this.actingPose = 'act';

    let clarityGain = 32;
    let dmg = 0;
    let healAmt = 0;

    if (skill.id === 'flashlight_reveal') {
      clarityGain = 35;
    } else if (skill.id === 'steady_voice') {
      clarityGain = 26;
      healAmt = 30;
    } else if (skill.id === 'brother_call') {
      clarityGain = 45;
      dmg = Math.round(member.atk * 1.4);
    } else if (skill.id === 'open_chord') {
      clarityGain = 32;
      dmg = Math.round(member.atk * 1.5);
    } else if (skill.id === 'basement_riff') {
      clarityGain = 24;
      dmg = Math.round(member.atk * 2.1);
    } else if (skill.id === 'four_part_harmony') {
      clarityGain = 55;
    }

    if (healAmt > 0) {
      this.audio.playSfx('skill_heal');
    } else if (skill.id === 'flashlight_reveal') {
      this.audio.playSfx('light_switch');
      this.audio.playSfx('enemy_telegraph');
    } else {
      this.audio.playSfx('enemy_telegraph');
      this.audio.playSfx('ui_confirm');
    }

    this.enemyStability = Math.min(100, this.enemyStability + clarityGain);
    if (dmg > 0) {
      this.enemyHp = Math.max(0, this.enemyHp - dmg);
      if (this.enemyHp <= 0) {
        this.audio.playSfx('enemy_defeated');
      }
      this.enemyFlashTimer = 0.22;
      this.enemyShakeTimer = 0.22;
      this.screenShake = 3;
      this.popups.push({
        x: 204,
        y: 56,
        text: `-${dmg}`,
        color: PALETTE.WHITE,
        timer: 0.9,
      });
    }
    if (healAmt > 0) {
      member.hp = Math.min(member.maxHp, member.hp + healAmt);
      this.popups.push({
        x: 90,
        y: 208,
        text: `+${healAmt} HP`,
        color: PALETTE.AMBER,
        timer: 0.9,
      });
    }

    this.popups.push({
      x: 244,
      y: 44,
      text: `+${clarityGain}% CLARITY`,
      color: PALETTE.CYAN,
      timer: 1.0,
    });

    this.activeVfx = {
      sprite:
        skill.id === 'flashlight_reveal'
          ? 'sprites/party/battle/vfx_camera_flash.png'
          : 'sprites/party/battle/vfx_sonic_wave.png',
      x: 228,
      y: 78,
      w: 68,
      h: 68,
      timer: 0.45,
      maxTimer: 0.45,
    };

    const readyNote =
      this.enemyStability >= STABILITY_RESONANCE_THRESHOLD ? ' READY FOR REACH!' : '';
    this.resolveMessage = `${member.name} USED ${skill.name}! CLARITY +${clarityGain}%.${readyNote}`;
    this.enterActionResolve(1.0);
  }

  private executePackItem(member: SavedPartyMember, item: CatalogItem): void {
    this.subMenu = 'root';
    if (!this.saves.removeItem(item.id, 1)) return;

    this.actingMemberId = member.id;
    this.actingPose = 'act';
    if (item.hp || item.hz) {
      this.audio.playSfx('skill_heal');
    } else {
      this.audio.playSfx('ui_confirm');
    }

    const parts: string[] = [];
    if (item.hp) {
      if (item.target === 'party') {
        for (const m of this.getParty()) {
          if (m.hp > 0) m.hp = Math.min(m.maxHp, m.hp + item.hp);
        }
        parts.push(`PARTY +${item.hp} HP`);
      } else {
        member.hp = Math.min(member.maxHp, member.hp + item.hp);
        parts.push(`+${item.hp} HP`);
      }
      this.popups.push({
        x: 96,
        y: 208,
        text: `+${item.hp} HP`,
        color: PALETTE.AMBER,
        timer: 0.9,
      });
    }
    if (item.hz) {
      member.hz = Math.min(member.maxHz, member.hz + item.hz);
      parts.push(`+${item.hz} HZ`);
      this.popups.push({
        x: 136,
        y: 208,
        text: `+${item.hz} HZ`,
        color: PALETTE.CYAN,
        timer: 0.9,
      });
    }
    if (parts.length === 0) {
      this.enemyStability = Math.min(100, this.enemyStability + 25);
      parts.push('+25% CLARITY');
    }

    this.resolveMessage = `${member.name} USED ${item.name}! (${parts.join(', ')})`;
    this.enterActionResolve(0.95);
  }

  private executeReach(member: SavedPartyMember): void {
    this.actingMemberId = member.id;
    this.actingPose = 'act';

    if (this.enemyStability >= STABILITY_RESONANCE_THRESHOLD) {
      this.pacified = true;
      this.audio.playSfx('enemy_pacified');
      this.activeVfx = {
        sprite: 'sprites/party/battle/vfx_sonic_wave.png',
        x: 228,
        y: 78,
        w: 76,
        h: 76,
        timer: 0.6,
        maxTimer: 0.6,
      };
      this.popups.push({
        x: 228,
        y: 44,
        text: 'RESONANCE SYNCED!',
        color: PALETTE.AMBER,
        timer: 1.1,
      });
      this.resolveMessage = `${member.name} REACHED THROUGH THE STATIC! ${this.enemy.name.toUpperCase()} QUIETED!`;
      this.enterActionResolve(1.1);
    } else {
      // Gently raises Stability so REACH always feels productive
      this.enemyStability = Math.min(100, this.enemyStability + 15);
      this.audio.playSfx('guard_brace');
      this.popups.push({
        x: 228,
        y: 48,
        text: '+15% CLARITY',
        color: PALETTE.CYAN,
        timer: 0.9,
      });
      this.resolveMessage = `SIGNAL TOO NOISY (${this.enemyStability}%). USE TUNE UNTIL AMBER ZONE (70%+)!`;
      this.enterActionResolve(1.0);
    }
  }

  private enterActionResolve(durationSec: number): void {
    this.state = 'ACTION_RESOLVE';
    this.resolveTimer = durationSec;
  }

  private updateActionResolve(dt: number): void {
    this.resolveTimer -= dt;
    if (this.resolveTimer <= 0 || this.input.isJustPressed('confirm')) {
      this.actingMemberId = null;
      if (this.enemyHp <= 0 || this.pacified) {
        this.enterVictory();
      } else {
        this.advanceTurnOrEnemyPhase();
      }
    }
  }

  private advanceTurnOrEnemyPhase(): void {
    const nextIdx = this.findNextLivingMember(this.activeMemberIdx + 1);
    if (nextIdx >= 0) {
      this.activeMemberIdx = nextIdx;
      this.state = 'PLAYER_CMD';
      this.subMenu = 'root';
      const next = this.getActiveMember();
      this.statusBanner = `${next?.name ?? 'SAM'}'S TURN — CHOOSE A SIGNAL COMMAND.`;
    } else {
      // All living party members acted -> Enemy Transmission -> Oscilloscope Dodge!
      this.state = 'ENEMY_TRANSMISSION';
      this.transmissionTimer = 1.05;
      this.audio.playSfx('enemy_telegraph');
      this.audio.playSfx('voice_static');
    }
  }

  private updateEnemyTransmission(dt: number): void {
    this.transmissionTimer -= dt;
    if (this.transmissionTimer <= 0 || this.input.isJustPressed('confirm')) {
      this.startOscilloscopeDodge();
    }
  }

  private startOscilloscopeDodge(): void {
    this.state = 'OSCILLOSCOPE_DODGE';
    this.arena.start(
      ARENA_BOUNDS,
      {
        pattern: this.enemy.oscilloscopePattern,
        durationSec: 5.0,
        baseDamage: Math.max(6, Math.round(this.enemy.atk * 0.8)),
        speedScale: this.enemy.tier === 'boss' ? 1.05 : 0.95,
      },
      {
        onPlayerHit: (dmg) => {
          const living = this.getParty().filter((m) => m.hp > 0);
          const victim = living[Math.floor(Math.random() * living.length)];
          if (!victim) return;
          const mitigated = Math.max(4, Math.round(dmg - victim.def * 0.25));
          victim.hp = Math.max(0, victim.hp - mitigated);
          this.hurtFlashByMember.set(victim.id, 0.35);
          this.screenShake = 5;
          this.popups.push({
            x: 100 + this.getParty().indexOf(victim) * 116,
            y: 214,
            text: `-${mitigated}`,
            color: PALETTE.CRIMSON,
            timer: 0.8,
          });
          if (this.isPartyDefeated()) {
            this.arena.stop();
            this.enterGameOver();
          }
        },
        onGraze: (hzGain) => {
          // Restore +2 HZ to living party members on wave graze!
          for (const m of this.getParty()) {
            if (m.hp > 0) {
              m.hz = Math.min(m.maxHz, m.hz + hzGain);
            }
          }
        },
        onFinish: (stats) => {
          if (this.isPartyDefeated()) {
            this.enterGameOver();
            return;
          }
          this.activeMemberIdx = this.findNextLivingMember(0);
          this.state = 'PLAYER_CMD';
          this.subMenu = 'root';
          const lead = this.getActiveMember();
          this.statusBanner =
            stats.hzGained > 0
              ? `GRAZED +${stats.hzGained} HZ! ${lead?.name ?? 'SAM'}'S TURN.`
              : `${lead?.name ?? 'SAM'}'S TURN — CHOOSE A SIGNAL COMMAND.`;
        },
      }
    );
  }

  private enterVictory(): void {
    this.state = 'VICTORY';
    this.audio.setBattleAmbienceDucking(false);
    void this.audio.playCue('BATTLE_VICTORY_FANFARE');
    const save = this.saves.getActiveSave();
    const expGain = this.pacified ? Math.round(this.enemy.exp * 1.15) : this.enemy.exp;
    const quartersGain = this.enemy.quarters;
    const dropId = this.enemy.tier === 'boss' ? 'battery_9v' : 'diner_coffee';
    const dropItem = getItemById(dropId);

    if (save) {
      save.quarters += quartersGain;
      this.saves.addItem(dropId, 1);
    }

    // Apply EXP & TUNED UP! level-ups using party.json growthPerLevel
    const party = this.getParty();
    const lead = party[0];
    const prevLv = lead?.lv ?? 1;
    let newLv = prevLv;
    let expRatio = 0.72;

    for (const m of party) {
      if (m.hp <= 0) m.hp = 1;
      m.exp += expGain;
      const growth = partyData.characters.find((c) => c.id === m.id)?.growthPerLevel;
      let needed = m.lv * 50;
      while (m.exp >= needed) {
        m.exp -= needed;
        m.lv += 1;
        if (growth) {
          m.maxHp += growth.hp;
          m.hp = m.maxHp;
          m.maxHz += growth.hz;
          m.hz = m.maxHz;
          m.atk += growth.atk;
          m.def += growth.def;
          m.spd += growth.spd;
        }
        needed = m.lv * 50;
      }
      if (m === lead) {
        newLv = m.lv;
        expRatio = newLv > prevLv ? 0.92 : Math.max(0.25, Math.min(0.95, m.exp / needed));
      }
    }

    const summary: VictorySummary = {
      enemyName: this.enemy.name,
      pacified: this.pacified,
      expGained: expGain,
      quartersGained: quartersGain,
      dropName: dropItem?.name,
      leadMemberId: lead?.id ?? 'sam',
      leadMemberName: lead?.name ?? 'SAM',
      prevLv,
      newLv,
      leveledUp: newLv > prevLv,
      expProgressRatio: expRatio,
    };

    const result: BattleVictoryResult = {
      enemyId: this.enemy.id,
      pacified: this.pacified,
    };

    this.overlay.showVictory(summary, {
      onVictoryContinue: () => this.callbacks?.onVictory(result),
      onRewind: () => this.callbacks?.onRewind(),
      onReturnTitle: () => this.callbacks?.onReturnTitle(),
    });
  }

  private enterGameOver(): void {
    this.state = 'SIGNAL_LOST';
    this.audio.setBattleAmbienceDucking(false);
    this.audio.stopTrack(0.35);
    this.overlay.showGameOver({
      onVictoryContinue: () =>
        this.callbacks?.onVictory({ enemyId: this.enemy.id, pacified: this.pacified }),
      onRewind: () => this.callbacks?.onRewind(),
      onReturnTitle: () => this.callbacks?.onReturnTitle(),
    });
  }

  // ============================================================================
  // RENDERING (Sheet 26, Sheet 27, Sheet 32)
  // ============================================================================

  public render(ctx: CanvasRenderingContext2D): void {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const shakeX = this.screenShake > 0 ? Math.round((Math.random() - 0.5) * this.screenShake) : 0;
    const shakeY = this.screenShake > 0 ? Math.round((Math.random() - 0.5) * this.screenShake) : 0;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. Monochrome perspective horizon grid (Sheet 27 upper stage)
    this.renderHorizonGrid(ctx);

    // 2. Top-left Enemy Signal Monitor (`CH-04 // CULVERT LEVIATHAN` + Stability bar)
    this.renderEnemyMonitor(ctx);

    // 3. Enemy sprite + VFX + Acting party pose
    this.renderEnemyAndVfx(ctx);

    // 4. Notched `[STATIC]: ...` Radio Speech Bubble
    this.renderStaticBubble(ctx);

    // 5. Center `FREQ: 104.2 MHz` Oscilloscope Frame (or TunerAttackBar / Submenu / Dodge Arena)
    this.renderOscilloscopeDeck(ctx);

    // 6. Right-side Vertical Cassette-Deck Command Keys (STRIKE / TUNE / PACK / REACH)
    this.renderCommandStack(ctx);

    // 7. Bottom Cassette-Shell Party Cards (Sam, Danny, etc.)
    this.renderPartyCards(ctx);

    // 8. Floating Damage / Clarity / Heal Popups
    for (const p of this.popups) {
      drawPixelText(ctx, p.text, p.x, p.y, {
        font: FONT_UI,
        size: 8,
        color: p.color,
        align: 'center',
        shadow: true,
      });
    }

    ctx.restore();

    // 9. Victory / Signal Lost Overlay
    this.overlay.render(ctx);

    drawScanlines(ctx, 0.05);
  }

  private renderHorizonGrid(ctx: CanvasRenderingContext2D): void {
    const horizonY = 74;
    const floorBottom = 123;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;

    // Horizontal receding perspective rows
    const rowYs = [74, 79, 85, 93, 103, 115, 123];
    for (const ry of rowYs) {
      ctx.beginPath();
      ctx.moveTo(0, ry + 0.5);
      ctx.lineTo(VIRTUAL_WIDTH, ry + 0.5);
      ctx.stroke();
    }

    // Converging perspective spokes toward vanishing point (240, 52)
    for (let i = -8; i <= 8; i++) {
      const topX = 240 + i * 24;
      const botX = 240 + i * 64;
      ctx.beginPath();
      ctx.moveTo(topX, horizonY);
      ctx.lineTo(botX, floorBottom);
      ctx.stroke();
    }
  }

  private renderEnemyMonitor(ctx: CanvasRenderingContext2D): void {
    const x = 6;
    const y = 6;
    const w = 194;
    const h = 32;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Left radio tower compartment
    ctx.strokeRect(x + 0.5, y + 0.5, 20, h - 1);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(x + 10, y + 7, 1, 18);
    ctx.fillRect(x + 8, y + 17, 5, 1);
    ctx.fillRect(x + 6, y + 23, 9, 1);
    ctx.fillStyle = PALETTE.CYAN;
    ctx.fillRect(x + 7, y + 7, 1, 5);
    ctx.fillRect(x + 13, y + 7, 1, 5);
    ctx.fillRect(x + 10, y + 5, 1, 2);

    // Header: CH-04 // ENEMY NAME
    drawPixelText(ctx, `${this.enemyChannel} // ${this.enemy.name.toUpperCase()}`.slice(0, 28), x + 25, y + 4, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.WHITE,
    });
    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(x + 22, y + 14, w - 24, 1);

    // STABILITY segmented bar (white -> Amber resonance zone at >= 70%)
    drawPixelText(ctx, 'STABILITY:', x + 25, y + 18, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.LIGHT_GRAY,
    });

    const barX = x + 78;
    const barY = y + 18;
    const segs = 16;
    const lit = Math.round((this.enemyStability / 100) * segs);
    for (let i = 0; i < segs; i++) {
      const inAmberZone = i >= Math.floor(segs * 0.7);
      if (i < lit) {
        ctx.fillStyle = inAmberZone ? PALETTE.AMBER : PALETTE.WHITE;
      } else {
        ctx.fillStyle = inAmberZone ? 'rgba(224, 145, 50, 0.25)' : PALETTE.SLATE;
      }
      ctx.fillRect(barX + i * 6, barY, 4, 7);
    }

    // Compact enemy HP indicator below monitor box
    const hpRatio = Math.max(0, this.enemyHp / Math.max(1, this.enemyMaxHp));
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(x, y + h + 2, 102, 8);
    ctx.fillStyle = PALETTE.SLATE;
    ctx.fillRect(x + 2, y + h + 4, 62, 4);
    ctx.fillStyle = hpRatio > 0.35 ? PALETTE.AMBER : PALETTE.CRIMSON;
    ctx.fillRect(x + 2, y + h + 4, Math.round(62 * hpRatio), 4);
    drawPixelText(ctx, `HP ${this.enemyHp}`, x + 68, y + h + 2, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.LIGHT_GRAY,
    });
  }

  private renderEnemyAndVfx(ctx: CanvasRenderingContext2D): void {
    const bob = Math.round(Math.sin(this.elapsed * 2.8) * 2);
    const hitOffset =
      this.enemyShakeTimer > 0 ? Math.round(Math.sin(this.elapsed * 65) * 4) : 0;

    const drawSize = this.enemy.tier === 'boss' ? 104 : 84;
    const ex = Math.round(226 - drawSize / 2 + hitOffset);
    const ey = Math.round(122 - drawSize + bob);

    // Subtle enemy shadow on horizon grid
    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.beginPath();
    ctx.ellipse(226, 118, drawSize * 0.36, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw enemy sprite quantized to Homebound's high-contrast 6-color + pinpoint palette (zero JPEG blur)
    const hideBlink = this.enemyFlashTimer > 0 && Math.floor(this.elapsed * 32) % 2 === 0;
    if (!hideBlink) {
      this.sprites.drawQuantized(ctx, this.enemy.sprite, ex, ey, drawSize, drawSize);
    }

    // Acting party member battle sprite pop-in during ACTION_RESOLVE
    if (this.actingMemberId) {
      const posePath = `sprites/party/battle/${this.actingMemberId}_${this.actingPose}.png`;
      this.sprites.drawQuantized(ctx, posePath, 76, 64, 52, 52);
    }

    // Combat VFX burst overlay (`vfx_slash_arc.png`, `vfx_sonic_wave.png`, etc.)
    if (this.activeVfx) {
      const v = this.activeVfx;
      const alpha = Math.min(1, (v.timer / v.maxTimer) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      this.sprites.draw(
        ctx,
        v.sprite,
        Math.round(v.x - v.w / 2),
        Math.round(v.y - v.h / 2),
        v.w,
        v.h
      );
      ctx.restore();
    }
  }

  private renderStaticBubble(ctx: CanvasRenderingContext2D): void {
    const showTransmission =
      this.state === 'ENEMY_TRANSMISSION' ||
      this.state === 'OSCILLOSCOPE_DODGE' ||
      this.state === 'PLAYER_CMD';
    if (!showTransmission) return;

    const bx = 304;
    const by = 22;
    const bw = 166;
    const bh = 32;

    // Notched octagonal 1-bit radio speech bubble (Sheet 27)
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(bx + 3, by, bw - 6, bh);
    ctx.fillRect(bx, by + 3, bw, bh - 6);

    ctx.strokeStyle =
      this.state === 'ENEMY_TRANSMISSION' ? PALETTE.AMBER : PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx + 4, by + 0.5);
    ctx.lineTo(bx + bw - 4, by + 0.5);
    ctx.lineTo(bx + bw - 0.5, by + 4);
    ctx.lineTo(bx + bw - 0.5, by + bh - 4);
    ctx.lineTo(bx + bw - 4, by + bh - 0.5);
    ctx.lineTo(bx + 14, by + bh - 0.5);
    // Tail pointing left toward enemy
    ctx.lineTo(bx + 2, by + bh + 6);
    ctx.lineTo(bx + 7, by + bh - 0.5);
    ctx.lineTo(bx + 4, by + bh - 0.5);
    ctx.lineTo(bx + 0.5, by + bh - 4);
    ctx.lineTo(bx + 0.5, by + 4);
    ctx.closePath();
    ctx.stroke();

    // Mini oscilloscope spike on top edge of bubble
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.beginPath();
    ctx.moveTo(bx + 18, by);
    ctx.lineTo(bx + 21, by - 4);
    ctx.lineTo(bx + 24, by + 3);
    ctx.lineTo(bx + 27, by);
    ctx.stroke();

    const raw = this.enemy.transmission.toUpperCase();
    const text = raw.startsWith('[STATIC]') ? raw : `[STATIC]: ${raw}`;
    const lineColor = this.state === 'ENEMY_TRANSMISSION' ? PALETTE.AMBER : PALETTE.WHITE;
    if (text.length <= 24) {
      drawPixelText(ctx, text, bx + 8, by + 11, {
        font: FONT_UI,
        size: 7,
        color: lineColor,
      });
    } else {
      const splitIdx = text.lastIndexOf(' ', 22);
      const cut = splitIdx > 8 ? splitIdx : 22;
      drawPixelText(ctx, text.slice(0, cut).trim(), bx + 8, by + 6, {
        font: FONT_UI,
        size: 7,
        color: lineColor,
      });
      drawPixelText(ctx, text.slice(cut).trim().slice(0, 24), bx + 8, by + 17, {
        font: FONT_UI,
        size: 7,
        color: lineColor,
      });
    }
  }

  private renderOscilloscopeDeck(ctx: CanvasRenderingContext2D): void {
    const f = SCOPE_FRAME;

    // When STRIKE Tuner Attack Bar is active, render TunerAttackBar right in the deck slot!
    if (this.state === 'PLAYER_CMD' && this.subMenu === 'tuner') {
      this.tunerBar.render(ctx, f.x, f.y, f.w, f.h);
      return;
    }

    // White beveled Oscilloscope frame matching Sheet 27
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(f.x + 1, f.y, f.w - 2, f.h);
    ctx.fillRect(f.x, f.y + 1, f.w, f.h - 2);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(f.x + 5, f.y + 5, f.w - 10, f.h - 10);
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(f.x + 6.5, f.y + 6.5, f.w - 13, f.h - 13);

    drawScrew(ctx, f.x + 2, f.y + 2);
    drawScrew(ctx, f.x + f.w - 3, f.y + 2);
    drawScrew(ctx, f.x + 2, f.y + f.h - 3);
    drawScrew(ctx, f.x + f.w - 3, f.y + f.h - 3);

    // Top-center `FREQ: 104.2 MHz` header notch
    const label =
      this.state === 'OSCILLOSCOPE_DODGE'
        ? `FREQ: 104.2 MHz // DODGE!`
        : 'FREQ: 104.2 MHz';
    ctx.font = `7px ${FONT_UI}`;
    const lw = Math.ceil(ctx.measureText(label).width) + 12;
    const lx = Math.floor(f.x + f.w / 2 - lw / 2);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(lx, f.y - 2, lw, 10);
    drawPixelText(ctx, label, f.x + f.w / 2, f.y - 1, {
      font: FONT_UI,
      size: 7,
      color: this.state === 'OSCILLOSCOPE_DODGE' ? PALETTE.AMBER : PALETTE.WHITE,
      align: 'center',
    });

    // Top & bottom oscilloscope ruler ticks
    ctx.fillStyle = PALETTE.MID_GRAY;
    for (let tx = f.x + 12; tx < f.x + f.w - 12; tx += 6) {
      const major = (tx - f.x) % 24 === 0;
      ctx.fillRect(tx, f.y + 8, 1, major ? 4 : 2);
      ctx.fillRect(tx, f.y + f.h - (major ? 12 : 10), 1, major ? 4 : 2);
    }

    // Content inside oscilloscope frame
    if (this.state === 'OSCILLOSCOPE_DODGE') {
      this.arena.render(ctx);
      return;
    }

    if (this.state === 'PLAYER_CMD' && this.subMenu === 'tune') {
      this.renderTuneSubmenu(ctx);
      return;
    }

    if (this.state === 'PLAYER_CMD' && this.subMenu === 'pack') {
      this.renderPackSubmenu(ctx);
      return;
    }

    // Idle / Action Resolve / Transmission live waveform + combat banner
    this.renderIdleOscilloscopeWave(ctx);

    const msg =
      this.state === 'ACTION_RESOLVE'
        ? this.resolveMessage
        : this.state === 'ENEMY_TRANSMISSION'
          ? `INCOMING WAVEFORM: ${this.enemy.oscilloscopePattern.replace(/_/g, ' ').toUpperCase()}!`
          : this.statusBanner;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(f.x + 10, f.y + f.h - 24, f.w - 20, 14);
    drawPixelText(ctx, msg.slice(0, 48), f.x + 14, f.y + f.h - 21, {
      font: FONT_UI,
      size: 7,
      color: this.state === 'ACTION_RESOLVE' ? PALETTE.AMBER : PALETTE.WHITE,
    });
  }

  private renderIdleOscilloscopeWave(ctx: CanvasRenderingContext2D): void {
    const b = ARENA_BOUNDS;
    const midY = b.y + 28;
    // Subtle cyan horizontal zero-axis guide
    ctx.fillStyle = 'rgba(54, 181, 204, 0.22)';
    ctx.fillRect(b.x + 4, midY, b.w - 8, 1);

    // Primary #36B5CC live oscilloscope waveform
    ctx.strokeStyle = PALETTE.CYAN;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = b.x + 4; x < b.x + b.w - 4; x += 2) {
      const t = (x - b.x) / b.w;
      const env = Math.sin(t * Math.PI);
      const wave =
        (Math.sin(t * 28 + this.elapsed * 5.2) * 11 +
          Math.sin(t * 72 - this.elapsed * 9.5) * 4) *
        env;
      const py = Math.round(midY + wave);
      if (x === b.x + 4) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();

    // Crisp 1px off-white phosphor core highlight
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Floating preview of the amber cassette soul on the wave (matching Sheet 27!)
    const bob = Math.round(Math.sin(this.elapsed * 3.8) * 2);
    this.sprites.draw(
      ctx,
      'sprites/party/battle/vfx_cassette_soul.png',
      Math.round(b.x + b.w / 2 - 9),
      Math.round(midY - 8 + bob),
      18,
      16
    );
  }

  private renderTuneSubmenu(ctx: CanvasRenderingContext2D): void {
    const member = this.getActiveMember();
    if (!member) return;
    const skills = this.getMemberTuneSkills(member.id);
    const x = ARENA_BOUNDS.x + 4;
    const y = ARENA_BOUNDS.y + 2;

    drawPixelText(ctx, `${member.name} // TUNE SKILLS   [X] BACK`, x, y, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.CYAN,
    });

    skills.forEach((sk, idx) => {
      const ry = y + 12 + idx * 16;
      const selected = idx === this.subCursor;
      const affordable = member.hz >= sk.hzCost;
      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(x, ry, ARENA_BOUNDS.w - 10, 14);
      }
      drawPixelText(ctx, `${selected ? '▶' : ' '} ${sk.name}`, x + 4, ry + 3, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : affordable ? PALETTE.WHITE : PALETTE.DIM_GRAY,
      });
      drawPixelText(ctx, `${sk.hzCost} HZ`, x + ARENA_BOUNDS.w - 16, ry + 3, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : affordable ? PALETTE.CYAN : PALETTE.CRIMSON,
        align: 'right',
      });
    });

    const cur = skills[this.subCursor];
    if (cur) {
      drawPixelText(ctx, cur.effect.toUpperCase().slice(0, 48), x + 2, y + 60, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.LIGHT_GRAY,
      });
    }
  }

  private renderPackSubmenu(ctx: CanvasRenderingContext2D): void {
    const items = this.getUsablePackItems();
    const x = ARENA_BOUNDS.x + 4;
    const y = ARENA_BOUNDS.y + 2;

    drawPixelText(ctx, `BACKPACK CONSUMABLES   [X] BACK`, x, y, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
    });

    if (items.length === 0) {
      drawPixelText(ctx, 'NO CONSUMABLE ITEMS IN PACK!', x + 40, y + 28, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.DIM_GRAY,
      });
      return;
    }

    items.slice(0, 3).forEach((entry, idx) => {
      const ry = y + 12 + idx * 16;
      const selected = idx === this.subCursor;
      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(x, ry, ARENA_BOUNDS.w - 10, 14);
      }
      this.sprites.draw(ctx, entry.item.icon, x + 4, ry + 1, 12, 12);
      drawPixelText(ctx, `${entry.item.name} x${entry.qty}`, x + 20, ry + 3, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : PALETTE.WHITE,
      });
      const stat = [
        entry.item.hp ? `+${entry.item.hp}HP` : '',
        entry.item.hz ? `+${entry.item.hz}HZ` : '',
      ]
        .filter(Boolean)
        .join(' ');
      drawPixelText(ctx, stat, x + ARENA_BOUNDS.w - 16, ry + 3, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : PALETTE.CYAN,
        align: 'right',
      });
    });

    const cur = items[this.subCursor];
    if (cur) {
      drawPixelText(ctx, cur.item.desc.toUpperCase().slice(0, 48), x + 2, y + 60, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.LIGHT_GRAY,
      });
    }
  }

  private renderCommandStack(ctx: CanvasRenderingContext2D): void {
    const x = 350;
    const y = 126;
    const w = 120;
    const btnH = 20;
    const gap = 3;
    const canReachSpare = this.enemyStability >= STABILITY_RESONANCE_THRESHOLD;

    const icons: Record<CommandId, string> = {
      STRIKE: '▶',
      TUNE: '⚡',
      PACK: '■',
      REACH: '◎',
    };

    COMMANDS.forEach((cmd, idx) => {
      const by = y + idx * (btnH + gap);
      const selected =
        this.state === 'PLAYER_CMD' && this.subMenu === 'root' && idx === this.cmdCursor;
      const pulseReach = cmd === 'REACH' && canReachSpare;

      if (selected) {
        // Left amber pointer triangle
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(x - 7, by + 6, 1, 7);
        ctx.fillRect(x - 6, by + 7, 1, 5);
        ctx.fillRect(x - 5, by + 8, 1, 3);
        ctx.fillRect(x - 4, by + 9, 1, 1);

        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(x + 1, by, w - 2, btnH);
        ctx.fillRect(x, by + 1, w, btnH - 2);
        ctx.strokeStyle = PALETTE.WHITE;
        ctx.strokeRect(x + 1.5, by + 1.5, w - 3, btnH - 3);

        drawPixelText(ctx, `${icons[cmd]} ${cmd}`, x + 12, by + 6, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
        });
      } else {
        ctx.fillStyle = PALETTE.BLACK;
        ctx.fillRect(x, by, w, btnH);
        ctx.strokeStyle = pulseReach ? PALETTE.CYAN : PALETTE.WHITE;
        ctx.strokeRect(x + 0.5, by + 0.5, w - 1, btnH - 1);

        drawPixelText(ctx, `${icons[cmd]} ${cmd}`, x + 12, by + 6, {
          font: FONT_UI,
          size: 8,
          color: pulseReach ? PALETTE.CYAN : PALETTE.WHITE,
        });
      }

      if (pulseReach) {
        drawPixelText(ctx, 'OK!', x + w - 8, by + 6, {
          font: FONT_UI,
          size: 7,
          color: selected ? PALETTE.BLACK : PALETTE.AMBER,
          align: 'right',
        });
      }
    });
  }

  private renderPartyCards(ctx: CanvasRenderingContext2D): void {
    const party = this.getParty();
    const totalW = VIRTUAL_WIDTH - 20;
    const gap = 6;
    const slots = Math.max(2, Math.min(4, party.length));
    const cardW = Math.floor((totalW - gap * (slots - 1)) / slots);
    const cardH = 44;
    const y = 221;

    for (let i = 0; i < slots; i++) {
      const cx = 10 + i * (cardW + gap);
      const member = party[i];
      if (!member) continue;

      const isActive =
        (this.state === 'PLAYER_CMD' || this.state === 'ACTION_RESOLVE') &&
        i === this.activeMemberIdx;
      const isHurt = this.hurtFlashByMember.has(member.id);

      // Cassette-shell card border
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(cx, y, cardW, cardH);
      ctx.strokeStyle = isHurt
        ? PALETTE.CRIMSON
        : isActive
          ? PALETTE.AMBER
          : PALETTE.WHITE;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx + 0.5, y + 0.5, cardW - 1, cardH - 1);
      if (isActive) {
        ctx.strokeRect(cx + 2.5, y + 2.5, cardW - 5, cardH - 5);
      }

      // 1-bit Portrait
      const pSize = 32;
      ctx.strokeStyle = PALETTE.WHITE;
      ctx.strokeRect(cx + 5.5, y + 5.5, pSize + 1, pSize + 1);
      this.sprites.draw(
        ctx,
        `sprites/prologue/chars/${member.id}_portrait.png`,
        cx + 6,
        y + 6,
        pSize,
        pSize
      );

      const infoX = cx + pSize + 12;
      const barW = Math.max(46, cardW - pSize - 20);

      // Name & LV
      drawPixelText(ctx, member.name, infoX, y + 5, {
        font: FONT_UI,
        size: 8,
        color: member.hp > 0 ? PALETTE.WHITE : PALETTE.CRIMSON,
      });
      drawPixelText(ctx, `LV.${member.lv}`, cx + cardW - 7, y + 6, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.MID_GRAY,
        align: 'right',
      });

      // Segmented Amber HP bar + numbers
      const hpRatio = Math.max(0, member.hp / Math.max(1, member.maxHp));
      const hpPips = 8;
      const hpLit = Math.round(hpRatio * hpPips);
      const pipStep = Math.floor(Math.min(barW, 56) / hpPips);
      drawPixelText(ctx, 'HP', infoX, y + 17, { font: FONT_UI, size: 6, color: PALETTE.AMBER });
      for (let p = 0; p < hpPips; p++) {
        ctx.fillStyle = p < hpLit ? PALETTE.AMBER : PALETTE.SLATE;
        ctx.fillRect(infoX + 14 + p * pipStep, y + 18, Math.max(2, pipStep - 2), 5);
      }
      drawPixelText(ctx, `${member.hp}/${member.maxHp}`, cx + cardW - 7, y + 17, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.AMBER,
        align: 'right',
      });

      // Segmented Cyan HZ bar + numbers
      const hzRatio = Math.max(0, member.hz / Math.max(1, member.maxHz));
      const hzLit = Math.round(hzRatio * hpPips);
      drawPixelText(ctx, 'HZ', infoX, y + 29, { font: FONT_UI, size: 6, color: PALETTE.CYAN });
      for (let p = 0; p < hpPips; p++) {
        ctx.fillStyle = p < hzLit ? PALETTE.CYAN : PALETTE.SLATE;
        ctx.fillRect(infoX + 14 + p * pipStep, y + 30, Math.max(2, pipStep - 2), 5);
      }
      drawPixelText(ctx, `${member.hz} HZ`, cx + cardW - 7, y + 29, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.CYAN,
        align: 'right',
      });
    }
  }
}
