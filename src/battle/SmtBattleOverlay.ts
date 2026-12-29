import { AudioManager } from '../audio/AudioManager';
import bestiaryJson from '../data/bestiary.json';
import { resolveAssetUrl } from '../engine/AssetUrl';
import { SaveManager, type SavedPartyMember } from '../engine/SaveManager';
import type { BattleLaunchSpec } from '../world/MapTypes';

interface BestiaryEntry {
  id: string;
  name: string;
  tier: string;
  hp: number;
  atk: number;
  def: number;
  clarityMax: number;
  exp: number;
  quarters: number;
  sprite: string;
  transmission: string;
}

const BESTIARY = (bestiaryJson as { enemies: BestiaryEntry[] }).enemies;

export interface SmtBattleResult {
  enemyId: string;
  pacified: boolean;
  fled: boolean;
  expGained: number;
  quartersGained: number;
}

export interface SmtBattleCallbacks {
  onBattleEnd: (result: SmtBattleResult, spec: BattleLaunchSpec) => void;
  onRewind: () => void;
  onReturnTitle: () => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
}

type BattlePhase = 'command' | 'tune_menu' | 'tape_menu' | 'busy' | 'victory' | 'defeat';

/**
 * Classic SMT First-Person Turn-Based Battle Overlay (`src/battle/SmtBattleOverlay.ts`)
 *
 * Renders directly over the live 1-bit 3D corridor:
 * - Enemy 1-bit sprite materializes in center of corridor with CRT contrast & hit feedback
 * - 4 punchy bottom commands: [STRIKE], [TUNE] (SMT Signal Negotiation), [TAPE] (Cassette skills/items), [FLEE]
 * - Compact party status strip (SAM + DANNY / MAYA HP & SIG) visible ONLY during combat
 * - Crossfades battle OST via AudioManager (respecting Cassette #01-#03 overrides!)
 */
export class SmtBattleOverlay {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SmtBattleCallbacks;

  private active = false;
  private phase: BattlePhase = 'command';
  private spec: BattleLaunchSpec | null = null;
  private enemy: BestiaryEntry | null = null;
  private enemyHp = 50;
  private enemyMaxHp = 50;
  private enemyClarity = 0;
  private enemyClarityMax = 100;
  private isBoss = false;
  private partyDefenseBuff = 0;
  private logText = '';
  private busyTimer: number | null = null;

  // DOM refs
  private shellEl!: HTMLElement;
  private enemyNameEl!: HTMLElement;
  private enemyHpBarEl!: HTMLElement;
  private enemyClarityBarEl!: HTMLElement;
  private enemyTxEl!: HTMLElement;
  private enemySpriteWrapEl!: HTMLElement;
  private enemySpriteImgEl!: HTMLImageElement;
  private hitBannerEl!: HTMLElement;
  private logEl!: HTMLElement;
  private partyStripEl!: HTMLElement;
  private commandGridEl!: HTMLElement;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: SmtBattleCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="smt-btl-shell" data-role="btl-shell">
        <!-- Top Enemy Signal Readout -->
        <header class="smt-btl-top">
          <div class="smt-btl-enemy-head">
            <span class="smt-btl-ch">CH-04 // SIGNAL HOSTILE</span>
            <strong class="smt-btl-enemy-name" data-role="enemy-name">STATIC MOTH</strong>
          </div>
          <div class="smt-btl-bars">
            <div class="smt-btl-bar-row">
              <span class="amber">HP</span>
              <div class="smt-btl-track"><div class="smt-btl-fill amber" data-role="enemy-hp"></div></div>
            </div>
            <div class="smt-btl-bar-row">
              <span class="cyan">TUNE</span>
              <div class="smt-btl-track"><div class="smt-btl-fill cyan" data-role="enemy-clarity"></div></div>
            </div>
          </div>
          <div class="smt-btl-tx" data-role="enemy-tx">[STATIC]: "..."</div>
        </header>

        <!-- Center Stage: 1-Bit Enemy Materialized Directly in the Live 3D Corridor -->
        <div class="smt-btl-stage">
          <div class="smt-btl-enemy-wrap" data-role="enemy-wrap">
            <img class="smt-btl-enemy-img" data-role="enemy-img" alt="Enemy Anomaly" />
            <div class="smt-btl-hit-banner hidden" data-role="hit-banner">WEAK POINT!</div>
          </div>
        </div>

        <!-- Bottom Combat Dock (Party Strip + Combat Log + 4 SMT Commands) -->
        <footer class="smt-btl-dock">
          <div class="smt-btl-party-strip" data-role="party-strip"></div>
          <div class="smt-btl-log" data-role="btl-log">Signal anomaly detected!</div>
          <div class="smt-btl-commands" data-role="cmd-grid"></div>
        </footer>
      </div>
    `;

    this.shellEl = this.root.querySelector('[data-role="btl-shell"]')!;
    this.enemyNameEl = this.root.querySelector('[data-role="enemy-name"]')!;
    this.enemyHpBarEl = this.root.querySelector('[data-role="enemy-hp"]')!;
    this.enemyClarityBarEl = this.root.querySelector('[data-role="enemy-clarity"]')!;
    this.enemyTxEl = this.root.querySelector('[data-role="enemy-tx"]')!;
    this.enemySpriteWrapEl = this.root.querySelector('[data-role="enemy-wrap"]')!;
    this.enemySpriteImgEl = this.root.querySelector('[data-role="enemy-img"]')!;
    this.hitBannerEl = this.root.querySelector('[data-role="hit-banner"]')!;
    this.logEl = this.root.querySelector('[data-role="btl-log"]')!;
    this.partyStripEl = this.root.querySelector('[data-role="party-strip"]')!;
    this.commandGridEl = this.root.querySelector('[data-role="cmd-grid"]')!;
  }

  public isOpen(): boolean {
    return this.active;
  }

  public startEncounter(spec: BattleLaunchSpec): void {
    const found = BESTIARY.find((e) => e.id === spec.enemyId) ?? BESTIARY[0]!;
    this.spec = spec;
    this.enemy = found;
    this.isBoss = found.tier === 'boss' || found.id === 'culvert_leviathan';
    this.enemyMaxHp = found.hp;
    this.enemyHp = found.hp;
    this.enemyClarityMax = found.clarityMax || 100;
    this.enemyClarity = 0;
    this.partyDefenseBuff = 0;
    this.phase = 'command';
    this.active = true;

    this.root.classList.add('open');
    this.audio.setBattleAmbienceDucking(true);
    void this.audio.playCue(spec.cueId ?? 'BATTLE_ACT1_STANDARD');

    this.enemyNameEl.textContent = found.name.toUpperCase();
    this.enemyTxEl.textContent = `[STATIC]: "${found.transmission}"`;
    this.enemySpriteImgEl.src = resolveAssetUrl(found.sprite);
    this.enemySpriteWrapEl.classList.remove('hit-shake', 'pacified', 'defeated');
    this.hitBannerEl.classList.add('hidden');

    this.logText = `${found.name.toUpperCase()} materializes in the corridor! Choose your command.`;
    this.refreshUi();
  }

  public close(): void {
    if (this.busyTimer !== null) {
      window.clearTimeout(this.busyTimer);
      this.busyTimer = null;
    }
    this.active = false;
    this.root.classList.remove('open');
    this.audio.setBattleAmbienceDucking(false);
  }

  private getParty(): SavedPartyMember[] {
    const save = this.saves.getActiveSave();
    return save?.party ?? [];
  }

  private refreshUi(): void {
    const hpPct = Math.max(0, Math.min(100, Math.round((this.enemyHp / Math.max(1, this.enemyMaxHp)) * 100)));
    const clPct = Math.max(
      0,
      Math.min(100, Math.round((this.enemyClarity / Math.max(1, this.enemyClarityMax)) * 100))
    );
    this.enemyHpBarEl.style.width = `${hpPct}%`;
    this.enemyClarityBarEl.style.width = `${clPct}%`;
    this.logEl.textContent = this.logText;

    // Compact party strip visible ONLY during combat
    const party = this.getParty();
    this.partyStripEl.innerHTML = party
      .slice(0, 3)
      .map((m) => {
        const hp = Math.max(0, m.hp);
        const hz = Math.max(0, m.hz);
        const low = hp > 0 && hp <= Math.floor(m.maxHp * 0.28);
        return `
          <div class="smt-btl-member ${hp <= 0 ? 'down' : low ? 'low' : ''}">
            <div class="smt-btl-m-head">
              <strong>${m.name.toUpperCase()}</strong>
              <span>LV.${m.lv}</span>
            </div>
            <div class="smt-btl-m-stats">
              <span class="amber">HP ${hp}/${m.maxHp}</span>
              <span class="cyan">SIG ${hz}/${m.maxHz}</span>
            </div>
          </div>
        `;
      })
      .join('');

    this.renderCommands();
  }

  private renderCommands(): void {
    if (this.phase === 'busy') {
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn muted" disabled>[ TRANSMITTING SIGNAL... ]</button>
      `;
      return;
    }

    if (this.phase === 'command') {
      const canSpare = this.enemyClarity >= this.enemyClarityMax;
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-amber" data-cmd="strike">STRIKE</button>
        <button type="button" class="smt-cmd-btn accent-cyan ${canSpare ? 'pulse-ready' : ''}" data-cmd="tune">${canSpare ? 'TUNE ★' : 'TUNE'}</button>
        <button type="button" class="smt-cmd-btn" data-cmd="tape">TAPE</button>
        <button type="button" class="smt-cmd-btn ${this.isBoss ? 'muted' : ''}" data-cmd="flee" ${this.isBoss ? 'disabled' : ''}>${this.isBoss ? 'LOCKED' : 'FLEE'}</button>
      `;
      this.commandGridEl.querySelector('[data-cmd="strike"]')?.addEventListener('click', () => this.doStrike());
      this.commandGridEl.querySelector('[data-cmd="tune"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cursor');
        this.phase = 'tune_menu';
        this.logText = 'SIGNAL NEGOTIATION — Match the anomaly frequency to calm or spare it.';
        this.refreshUi();
      });
      this.commandGridEl.querySelector('[data-cmd="tape"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cursor');
        this.phase = 'tape_menu';
        this.logText = 'CASSETTE DECK — Trigger a Tape Resonance skill or pack supply.';
        this.refreshUi();
      });
      this.commandGridEl.querySelector('[data-cmd="flee"]')?.addEventListener('click', () => this.doFlee());
      return;
    }

    if (this.phase === 'tune_menu') {
      const canSpare = this.enemyClarity >= this.enemyClarityMax;
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-cyan" data-tune="soothe">SOOTHE (+35%)</button>
        <button type="button" class="smt-cmd-btn" data-tune="question">QUESTION (SHARDS)</button>
        <button type="button" class="smt-cmd-btn ${canSpare ? 'accent-amber pulse-ready' : 'accent-cyan'}" data-tune="match">${canSpare ? 'SPARE SIGNAL ★' : 'MATCH 89.4 MHz'}</button>
        <button type="button" class="smt-cmd-btn" data-tune="back">◀ BACK</button>
      `;
      this.commandGridEl.querySelector('[data-tune="soothe"]')?.addEventListener('click', () => this.doTune('soothe'));
      this.commandGridEl.querySelector('[data-tune="question"]')?.addEventListener('click', () => this.doTune('question'));
      this.commandGridEl.querySelector('[data-tune="match"]')?.addEventListener('click', () => this.doTune('match'));
      this.commandGridEl.querySelector('[data-tune="back"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cancel');
        this.phase = 'command';
        this.refreshUi();
      });
      return;
    }

    if (this.phase === 'tape_menu') {
      const save = this.saves.getActiveSave();
      const thermosQty = (save?.inventory.warm_thermos ?? 0) + (save?.inventory.diner_coffee ?? 0);
      const batteryQty = save?.inventory.battery_9v ?? 0;

      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-amber" data-tape="riff">TAPE RIFF (10 SIG)</button>
        <button type="button" class="smt-cmd-btn accent-cyan" data-tape="heal">HEAL PACK (${thermosQty})</button>
        <button type="button" class="smt-cmd-btn" data-tape="guard">SIGNAL SHIELD ${batteryQty > 0 ? '(+BAT)' : ''}</button>
        <button type="button" class="smt-cmd-btn" data-tape="back">◀ BACK</button>
      `;
      this.commandGridEl.querySelector('[data-tape="riff"]')?.addEventListener('click', () => this.doTapeAction('riff'));
      this.commandGridEl.querySelector('[data-tape="heal"]')?.addEventListener('click', () => this.doTapeAction('heal'));
      this.commandGridEl.querySelector('[data-tape="guard"]')?.addEventListener('click', () => this.doTapeAction('guard'));
      this.commandGridEl.querySelector('[data-tape="back"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cancel');
        this.phase = 'command';
        this.refreshUi();
      });
      return;
    }

    if (this.phase === 'victory') {
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-amber full-span" data-end="continue">[ RETURN TO CORRIDOR ]</button>
      `;
      this.commandGridEl.querySelector('[data-end="continue"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_confirm');
        const spec = this.spec!;
        const enemy = this.enemy!;
        const pacified = this.enemyClarity >= this.enemyClarityMax && this.enemyHp > 0;
        this.close();
        this.cb.onBattleEnd(
          {
            enemyId: enemy.id,
            pacified,
            fled: false,
            expGained: enemy.exp,
            quartersGained: enemy.quarters,
          },
          spec
        );
      });
      return;
    }

    if (this.phase === 'defeat') {
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-amber" data-defeat="rewind">[ << REWIND TAPE ]</button>
        <button type="button" class="smt-cmd-btn accent-red" data-defeat="title">[ RETURN TO TITLE ]</button>
      `;
      this.commandGridEl.querySelector('[data-defeat="rewind"]')?.addEventListener('click', () => {
        this.audio.playSfx('tape_load');
        this.close();
        this.cb.onRewind();
      });
      this.commandGridEl.querySelector('[data-defeat="title"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cancel');
        this.close();
        this.cb.onReturnTitle();
      });
    }
  }

  private flashHit(label: string, isCrit: boolean): void {
    this.enemySpriteWrapEl.classList.remove('hit-shake');
    void this.enemySpriteWrapEl.offsetWidth;
    this.enemySpriteWrapEl.classList.add('hit-shake');

    this.hitBannerEl.textContent = label;
    this.hitBannerEl.classList.remove('hidden', 'crit', 'cyan');
    this.hitBannerEl.classList.add(isCrit ? 'crit' : 'cyan');
    window.setTimeout(() => this.hitBannerEl.classList.add('hidden'), 650);
  }

  private doStrike(): void {
    if (!this.enemy || this.phase !== 'command') return;
    const party = this.getParty().filter((m) => m.hp > 0);
    const totalAtk = party.reduce((sum, m) => sum + m.atk, 10);
    const hasBat = Boolean(this.saves.getFlag('has_bat'));
    const isCrit = Math.random() < (hasBat ? 0.42 : 0.24);

    const raw = Math.max(8, Math.round(totalAtk * (isCrit ? 1.55 : 0.95) - this.enemy.def * 0.6));
    this.enemyHp = Math.max(0, this.enemyHp - raw);

    this.audio.playSfx(isCrit ? 'hit_crit' : 'hit_normal');
    this.flashHit(isCrit ? `WEAK POINT! -${raw}` : `-${raw} HP`, isCrit);

    if (this.enemyHp <= 0) {
      this.completeVictory(false);
      return;
    }

    this.logText = isCrit
      ? `CRIT! Sam's swing fractures ${this.enemy.name}'s static shell for ${raw} DMG!`
      : `Party strikes ${this.enemy.name} for ${raw} DMG!`;
    this.queueEnemyTurn();
  }

  private doTune(action: 'soothe' | 'question' | 'match'): void {
    if (!this.enemy || this.phase !== 'tune_menu') return;

    if (action === 'match' && this.enemyClarity >= this.enemyClarityMax) {
      this.audio.playSfx('enemy_pacified');
      this.enemySpriteWrapEl.classList.add('pacified');
      this.flashHit('SIGNAL HARMONIZED!', false);
      this.completeVictory(true);
      return;
    }

    if (action === 'soothe') {
      const gain = this.isBoss ? 28 : 42;
      this.enemyClarity = Math.min(this.enemyClarityMax, this.enemyClarity + gain);
      this.audio.playSfx('skill_heal');
      this.flashHit(`TUNE +${gain}%`, false);
      this.logText =
        this.enemyClarity >= this.enemyClarityMax
          ? `${this.enemy.name}'s waveform stabilizes! Select [TUNE] -> [SPARE SIGNAL ★] to pacify it!`
          : `Sam hums Danny's chord through the walkie. ${this.enemy.name}'s distortion drops!`;
      this.queueEnemyTurn();
      return;
    }

    if (action === 'question') {
      const shards = 6 + Math.floor(Math.random() * 8);
      const save = this.saves.getActiveSave();
      if (save) {
        save.quarters += shards;
        for (const m of save.party) {
          if (m.hp > 0) m.hz = Math.min(m.maxHz, m.hz + 10);
        }
      }
      this.enemyClarity = Math.min(this.enemyClarityMax, this.enemyClarity + 22);
      this.audio.playSfx('item_pickup');
      this.flashHit(`+${shards}¢  +10 SIG`, false);
      this.logText = `You broadcast a bearing query. Extracted +${shards}¢ Memory Shards & +10 SIG charge!`;
      this.queueEnemyTurn();
      return;
    }

    // Match 89.4 MHz (higher clarity jump, costs 6 SIG on lead)
    const lead = this.getParty()[0];
    if (lead && lead.hz >= 6) {
      lead.hz -= 6;
      const gain = this.isBoss ? 38 : 58;
      this.enemyClarity = Math.min(this.enemyClarityMax, this.enemyClarity + gain);
      this.audio.playSfx('hit_crit');
      this.flashHit(`89.4 MHz LOCK! +${gain}%`, false);
      this.logText =
        this.enemyClarity >= this.enemyClarityMax
          ? `Frequency locked! ${this.enemy.name} resonates calmly—choose [TUNE] -> [SPARE SIGNAL ★]!`
          : `Walkie-talkie locks onto 89.4 MHz! ${this.enemy.name}'s static clears rapidly.`;
      this.queueEnemyTurn();
    } else {
      this.audio.playSfx('ui_error');
      this.logText = 'Not enough Signal (need 6 SIG). Try [SOOTHE] or [QUESTION] to recharge!';
      this.refreshUi();
    }
  }

  private doTapeAction(action: 'riff' | 'heal' | 'guard'): void {
    if (!this.enemy || this.phase !== 'tape_menu') return;
    const party = this.getParty();
    const lead = party[0];

    if (action === 'riff') {
      if (!lead || lead.hz < 10) {
        this.audio.playSfx('ui_error');
        this.logText = 'Need 10 SIG to play a Cassette Resonance Riff!';
        this.refreshUi();
        return;
      }
      lead.hz -= 10;
      const dmg = Math.round(18 + party.length * 9);
      this.enemyHp = Math.max(0, this.enemyHp - dmg);
      this.enemyClarity = Math.min(this.enemyClarityMax, this.enemyClarity + 25);
      this.audio.playSfx('cassette_equip');
      this.flashHit(`TAPE RIFF! -${dmg}`, true);
      if (this.enemyHp <= 0) {
        this.completeVictory(false);
        return;
      }
      this.logText = `Cassette overdrive blasts analog warmth across the corridor: ${dmg} DMG & +25% TUNE!`;
      this.queueEnemyTurn();
      return;
    }

    if (action === 'heal') {
      const save = this.saves.getActiveSave();
      let usedName = '';
      if (save && (save.inventory.warm_thermos ?? 0) > 0) {
        this.saves.removeItem('warm_thermos', 1);
        usedName = 'WARM THERMOS';
      } else if (save && (save.inventory.diner_coffee ?? 0) > 0) {
        this.saves.removeItem('diner_coffee', 1);
        usedName = 'DINER COFFEE';
      }

      if (!usedName) {
        this.audio.playSfx('ui_error');
        this.logText = 'No Thermos or Coffee left in pack!';
        this.refreshUi();
        return;
      }

      for (const m of party) {
        if (m.hp > 0) {
          m.hp = Math.min(m.maxHp, m.hp + 45);
          m.hz = Math.min(m.maxHz, m.hz + 15);
        }
      }
      this.audio.playSfx('skill_heal');
      this.logText = `Shared ${usedName}! Party recovered +45 HP and +15 SIG.`;
      this.queueEnemyTurn();
      return;
    }

    // Signal Shield (reduces incoming enemy hit by 55% + restores 8 SIG)
    this.partyDefenseBuff = 2;
    for (const m of party) {
      if (m.hp > 0) m.hz = Math.min(m.maxHz, m.hz + 8);
    }
    this.audio.playSfx('guard_brace');
    this.logText = 'Raised analog Signal Shield! Incoming damage halved and +8 SIG restored.';
    this.queueEnemyTurn();
  }

  private doFlee(): void {
    if (this.isBoss || !this.spec || !this.enemy) return;
    this.audio.playSfx('ui_cancel');
    const spec = this.spec;
    const enemy = this.enemy;
    this.close();
    this.cb.onShowToast('BROKE SIGNAL & RETREATED', 'cyan');
    this.cb.onBattleEnd(
      {
        enemyId: enemy.id,
        pacified: false,
        fled: true,
        expGained: 0,
        quartersGained: 0,
      },
      spec
    );
  }

  private queueEnemyTurn(): void {
    this.phase = 'busy';
    this.refreshUi();

    this.busyTimer = window.setTimeout(() => {
      this.busyTimer = null;
      if (!this.active || !this.enemy) return;

      const alive = this.getParty().filter((m) => m.hp > 0);
      if (alive.length === 0) {
        this.triggerDefeat();
        return;
      }

      const target = alive[Math.floor(Math.random() * alive.length)]!;
      const shieldMult = this.partyDefenseBuff > 0 ? 0.45 : 1.0;
      if (this.partyDefenseBuff > 0) this.partyDefenseBuff--;

      const dmg = Math.max(
        3,
        Math.round((this.enemy.atk - target.def * 0.4 + Math.random() * 4) * shieldMult)
      );
      target.hp = Math.max(0, target.hp - dmg);
      this.audio.playSfx('player_hurt');

      this.shellEl.classList.remove('hurt-flash');
      void this.shellEl.offsetWidth;
      this.shellEl.classList.add('hurt-flash');

      const stillAlive = this.getParty().some((m) => m.hp > 0);
      if (!stillAlive) {
        this.triggerDefeat();
        return;
      }

      this.logText = `${this.enemy.name} surges with white noise! ${target.name.toUpperCase()} takes ${dmg} DMG.`;
      this.phase = 'command';
      this.refreshUi();
    }, 520);
  }

  private completeVictory(pacified: boolean): void {
    if (!this.enemy) return;
    this.phase = 'victory';
    this.audio.playSfx(pacified ? 'enemy_pacified' : 'enemy_defeated');
    void this.audio.playCue('BATTLE_VICTORY_FANFARE');

    const save = this.saves.getActiveSave();
    if (save) {
      save.quarters += this.enemy.quarters;
      for (const m of save.party) {
        if (m.hp > 0) {
          m.exp += this.enemy.exp;
          if (m.exp >= m.lv * 40) {
            m.lv += 1;
            m.maxHp += 12;
            m.hp = m.maxHp;
            m.maxHz += 5;
            m.hz = m.maxHz;
            m.atk += 3;
            m.def += 2;
            this.audio.playSfx('level_up');
          }
        }
      }
    }

    this.logText = pacified
      ? `STATIC QUIETED! ${this.enemy.name.toUpperCase()} calmed harmlessly. (+${this.enemy.exp} EXP, +${this.enemy.quarters}¢)`
      : `ANOMALY CLEARED! +${this.enemy.exp} EXP, +${this.enemy.quarters}¢ Memory Shards.`;
    this.refreshUi();
  }

  private triggerDefeat(): void {
    this.phase = 'defeat';
    this.audio.playSfx('ui_error');
    this.logText = 'SIGNAL LOST — Tape snapped under heavy static interference. Rewind to last checkpoint?';
    this.refreshUi();
  }
}
