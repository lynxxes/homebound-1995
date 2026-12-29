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
 * Classic SMT First-Person Encounter Overlay (`src/battle/SmtBattleOverlay.ts`)
 * Visually aligned to `00_REF_SMT_03_Mobile_Encounter.jpg`:
 * - Top full-width bar: `<ZONE> // SIGNAL ENCOUNTER` + flashing Beacon Red oscilloscope waveform in brackets
 * - Center stage over live 3D corridor: centered 1-bit Signal enemy with live cyan static arcs + floor shadow
 * - Bottom dock: compact single-row party vitals strip (SAM & DANNY/MAYA HP in amber, SIG in cyan)
 *   above a clean, thumb-friendly 2x2 notched double-border command grid: STRIKE, TUNE (cyan), TAPE, FLEE
 */
export class SmtBattleOverlay {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SmtBattleCallbacks;

  private active = false;
  private elapsed = 0;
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
  private zoneHeaderEl!: HTMLElement;
  private redWaveCanvasEl!: HTMLCanvasElement;
  private enemyArcCanvasEl!: HTMLCanvasElement;
  private enemyNameEl!: HTMLElement;
  private enemyHpBarEl!: HTMLElement;
  private enemyClarityBarEl!: HTMLElement;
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
        <!-- Top Encounter Bar (Exact Match to 00_REF_SMT_03_Mobile_Encounter.jpg) -->
        <header class="smt-btl-topbar">
          <span class="smt-btl-zone-title" data-role="zone-title">THE DRIFT // SIGNAL ENCOUNTER</span>
          <div class="smt-btl-red-scope" aria-label="Encounter Static Waveform">
            <span class="scope-br tl"></span>
            <span class="scope-br tr"></span>
            <span class="scope-br bl"></span>
            <span class="scope-br br"></span>
            <canvas class="smt-btl-red-canvas" data-role="red-wave" width="112" height="24"></canvas>
          </div>
        </header>

        <!-- Center Stage: 1-Bit Enemy Materialized Directly Inside the Live 3D Corridor -->
        <div class="smt-btl-stage">
          <div class="smt-btl-enemy-pill">
            <strong class="smt-btl-enemy-name" data-role="enemy-name">STATIC MOTH</strong>
            <div class="smt-btl-mini-bars">
              <div class="smt-btl-track"><div class="smt-btl-fill amber" data-role="enemy-hp"></div></div>
              <div class="smt-btl-track"><div class="smt-btl-fill cyan" data-role="enemy-clarity"></div></div>
            </div>
          </div>

          <div class="smt-btl-enemy-wrap" data-role="enemy-wrap">
            <canvas class="smt-btl-arc-canvas" data-role="arc-canvas" width="280" height="120" aria-hidden="true"></canvas>
            <div class="smt-btl-tune-ripple" data-role="tune-ripple" aria-hidden="true"></div>
            <img class="smt-btl-enemy-img" data-role="enemy-img" alt="Signal Anomaly" />
            <div class="smt-btl-hit-banner hidden" data-role="hit-banner">WEAK POINT!</div>
          </div>
          <div class="smt-btl-shadow" aria-hidden="true"></div>
        </div>

        <!-- Bottom Combat Dock (Compact Single-Row Party Vitals + 2x2 Notched Command Grid) -->
        <footer class="smt-btl-dock">
          <div class="smt-btl-log" data-role="btl-log">Signal anomaly detected!</div>
          <div class="smt-btl-party-strip" data-role="party-strip"></div>
          <div class="smt-btl-commands" data-role="cmd-grid"></div>
        </footer>
      </div>
    `;

    this.shellEl = this.root.querySelector('[data-role="btl-shell"]')!;
    this.zoneHeaderEl = this.root.querySelector('[data-role="zone-title"]')!;
    this.redWaveCanvasEl = this.root.querySelector('[data-role="red-wave"]')!;
    this.enemyArcCanvasEl = this.root.querySelector('[data-role="arc-canvas"]')!;
    this.enemyNameEl = this.root.querySelector('[data-role="enemy-name"]')!;
    this.enemyHpBarEl = this.root.querySelector('[data-role="enemy-hp"]')!;
    this.enemyClarityBarEl = this.root.querySelector('[data-role="enemy-clarity"]')!;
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

  public startEncounter(spec: BattleLaunchSpec, zoneLabel = 'THE DRIFT'): void {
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

    const shortZone = zoneLabel.split('//')[0]?.trim().toUpperCase() || 'THE DRIFT';
    this.zoneHeaderEl.textContent = `${shortZone} // SIGNAL ENCOUNTER`;
    this.enemyNameEl.textContent = found.name.toUpperCase();
    this.enemySpriteImgEl.src = resolveAssetUrl(found.sprite);
    this.enemySpriteWrapEl.classList.remove('hit-shake', 'pacified', 'defeated');
    this.hitBannerEl.classList.add('hidden');

    this.logText = `[STATIC]: "${found.transmission}"`;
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

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    this.renderRedEncounterScope();
    this.renderCyanEnemyArcs();
  }

  private renderRedEncounterScope(): void {
    const ctx = this.redWaveCanvasEl.getContext('2d');
    if (!ctx) return;
    const w = this.redWaveCanvasEl.width;
    const h = this.redWaveCanvasEl.height;
    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, w, h);

    // Subtle red baseline
    ctx.fillStyle = 'rgba(214, 51, 51, 0.25)';
    ctx.fillRect(0, Math.floor(h / 2), w, 1);

    // Sharp flashing Beacon Red ECG static spike waveform (exact match to Mockup 3!)
    const flash = Math.sin(this.elapsed * 10) > -0.4;
    ctx.strokeStyle = flash ? '#D63333' : '#FF5A5A';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const mid = h / 2;
    for (let x = 0; x < w; x += 2) {
      const phase = (x * 0.24 + this.elapsed * 12) % (Math.PI * 2);
      let amp = Math.sin(phase) * 2.5;
      if (Math.abs(Math.sin(x * 0.11 + this.elapsed * 4.5)) > 0.86) {
        amp = (x % 4 === 0 ? -1 : 1) * (h * 0.42);
      }
      const y = mid + amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  private renderCyanEnemyArcs(): void {
    const ctx = this.enemyArcCanvasEl.getContext('2d');
    if (!ctx) return;
    const w = this.enemyArcCanvasEl.width;
    const h = this.enemyArcCanvasEl.height;
    ctx.clearRect(0, 0, w, h);

    // Horizontal crackling cyan oscilloscope wave behind the centered 1-bit enemy (exact Mockup 3 look!)
    ctx.strokeStyle = '#36B5CC';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    const mid = h / 2;
    for (let x = 0; x < w; x += 4) {
      const env = Math.sin((x / w) * Math.PI);
      const zig =
        Math.sin(x * 0.16 + this.elapsed * 11) * 14 +
        Math.cos(x * 0.37 - this.elapsed * 19) * 10;
      const y = mid + zig * env;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Subtle white inner lightning core
    ctx.strokeStyle = 'rgba(242, 240, 230, 0.72)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  private getParty(): SavedPartyMember[] {
    const save = this.saves.getActiveSave();
    return save?.party ?? [];
  }

  private refreshUi(): void {
    const hpPct = Math.max(
      0,
      Math.min(100, Math.round((this.enemyHp / Math.max(1, this.enemyMaxHp)) * 100))
    );
    const clPct = Math.max(
      0,
      Math.min(100, Math.round((this.enemyClarity / Math.max(1, this.enemyClarityMax)) * 100))
    );
    this.enemyHpBarEl.style.width = `${hpPct}%`;
    this.enemyClarityBarEl.style.width = `${clPct}%`;
    this.logEl.textContent = this.logText;

    // Compact single-row party vitals strip matching 00_REF_SMT_03_Mobile_Encounter.jpg:
    // SAM   HP 42/42 [amber bar]  SIG 18/20 [cyan bar]   |   DANNY   HP 55/55 [amber bar]  SIG 14/15 [cyan bar]
    const party = this.getParty();
    this.partyStripEl.innerHTML = party
      .slice(0, 2)
      .map((m) => {
        const hp = Math.max(0, m.hp);
        const hz = Math.max(0, m.hz);
        const hpW = Math.round((hp / Math.max(1, m.maxHp)) * 100);
        const hzW = Math.round((hz / Math.max(1, m.maxHz)) * 100);
        return `
          <div class="smt-vital-col ${hp <= 0 ? 'down' : ''}">
            <strong class="smt-vital-name">${m.name.toUpperCase()}</strong>
            <div class="smt-vital-metric">
              <div class="smt-vital-nums"><span class="amber">HP</span><span>${hp}/${m.maxHp}</span></div>
              <div class="smt-vital-bar"><span class="fill-amber" style="width:${hpW}%"></span></div>
            </div>
            <div class="smt-vital-metric">
              <div class="smt-vital-nums"><span class="cyan">SIG</span><span>${hz}/${m.maxHz}</span></div>
              <div class="smt-vital-bar"><span class="fill-cyan" style="width:${hzW}%"></span></div>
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
        <button type="button" class="smt-cmd-btn muted full-span" disabled>TRANSMITTING SIGNAL...</button>
      `;
      return;
    }

    if (this.phase === 'command') {
      const canSpare = this.enemyClarity >= this.enemyClarityMax;
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn" data-cmd="strike">STRIKE</button>
        <button type="button" class="smt-cmd-btn accent-cyan ${canSpare ? 'pulse-ready' : ''}" data-cmd="tune">${canSpare ? 'TUNE ★' : 'TUNE'}</button>
        <button type="button" class="smt-cmd-btn" data-cmd="tape">TAPE</button>
        <button type="button" class="smt-cmd-btn ${this.isBoss ? 'muted' : ''}" data-cmd="flee" ${this.isBoss ? 'disabled' : ''}>${this.isBoss ? 'LOCKED' : 'FLEE'}</button>
      `;
      this.commandGridEl.querySelector('[data-cmd="strike"]')?.addEventListener('click', () => this.doStrike());
      this.commandGridEl.querySelector('[data-cmd="tune"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cursor');
        this.phase = 'tune_menu';
        this.logText = 'SIGNAL NEGOTIATION — Match frequency to calm/spare or extract Shards.';
        this.refreshUi();
      });
      this.commandGridEl.querySelector('[data-cmd="tape"]')?.addEventListener('click', () => {
        this.audio.playSfx('ui_cursor');
        this.phase = 'tape_menu';
        this.logText = 'CASSETTE DECK — Trigger Tape skills or pack healing.';
        this.refreshUi();
      });
      this.commandGridEl.querySelector('[data-cmd="flee"]')?.addEventListener('click', () => this.doFlee());
      return;
    }

    if (this.phase === 'tune_menu') {
      const canSpare = this.enemyClarity >= this.enemyClarityMax;
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-cyan" data-tune="soothe">SOOTHE (+35%)</button>
        <button type="button" class="smt-cmd-btn" data-tune="question">QUESTION (¢)</button>
        <button type="button" class="smt-cmd-btn ${canSpare ? 'accent-amber pulse-ready' : 'accent-cyan'}" data-tune="match">${canSpare ? 'SPARE ★' : '89.4 MHz'}</button>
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
      this.commandGridEl.innerHTML = `
        <button type="button" class="smt-cmd-btn accent-amber" data-tape="riff">RIFF (10 SIG)</button>
        <button type="button" class="smt-cmd-btn accent-cyan" data-tape="heal">HEAL (${thermosQty})</button>
        <button type="button" class="smt-cmd-btn" data-tape="guard">SHIELD (+SIG)</button>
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
        <button type="button" class="smt-cmd-btn accent-amber full-span" data-end="continue">RETURN TO CORRIDOR</button>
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
        <button type="button" class="smt-cmd-btn accent-amber" data-defeat="rewind"><< REWIND</button>
        <button type="button" class="smt-cmd-btn accent-red" data-defeat="title">TITLE</button>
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
    if (isCrit || label.includes('HP') || label.includes('RIFF')) {
      this.enemySpriteWrapEl.classList.add('hit-shake');
    } else {
      const ripple = this.root.querySelector('[data-role="tune-ripple"]');
      if (ripple) {
        ripple.classList.remove('ripple-pulse');
        void (ripple as HTMLElement).offsetWidth;
        ripple.classList.add('ripple-pulse');
      }
    }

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
      ? `CRIT! Fractured ${this.enemy.name}'s static shell for ${raw} DMG!`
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
          ? `${this.enemy.name} stabilized! Choose [TUNE] -> [SPARE ★] to calm it!`
          : `Sam hums Danny's chord. ${this.enemy.name}'s static softens (+${gain}%).`;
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
      this.logText = `Extracted +${shards}¢ Memory Shards & +10 SIG charge!`;
      this.queueEnemyTurn();
      return;
    }

    const lead = this.getParty()[0];
    if (lead && lead.hz >= 6) {
      lead.hz -= 6;
      const gain = this.isBoss ? 38 : 58;
      this.enemyClarity = Math.min(this.enemyClarityMax, this.enemyClarity + gain);
      this.audio.playSfx('hit_crit');
      this.flashHit(`89.4 MHz LOCK! +${gain}%`, false);
      this.logText =
        this.enemyClarity >= this.enemyClarityMax
          ? `Frequency locked! Choose [TUNE] -> [SPARE ★] to pacify!`
          : `Walkie locks onto 89.4 MHz! Static distortion clears rapidly.`;
      this.queueEnemyTurn();
    } else {
      this.audio.playSfx('ui_error');
      this.logText = 'Need 6 SIG. Use [SOOTHE] or [QUESTION] to recharge!';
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
        this.logText = 'Need 10 SIG to trigger Tape Riff!';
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
      this.logText = `Cassette overdrive deals ${dmg} DMG & +25% TUNE!`;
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
      this.logText = `Shared ${usedName}! Party restored +45 HP / +15 SIG.`;
      this.queueEnemyTurn();
      return;
    }

    this.partyDefenseBuff = 2;
    for (const m of party) {
      if (m.hp > 0) m.hz = Math.min(m.maxHz, m.hz + 8);
    }
    this.audio.playSfx('guard_brace');
    this.logText = 'Analog Signal Shield raised! Damage halved & +8 SIG restored.';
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

      if (!this.getParty().some((m) => m.hp > 0)) {
        this.triggerDefeat();
        return;
      }

      this.logText = `${this.enemy.name} surges with static! ${target.name.toUpperCase()} takes ${dmg} DMG.`;
      this.phase = 'command';
      this.refreshUi();
    }, 500);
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
      ? `STATIC QUIETED! Calmed ${this.enemy.name} (+${this.enemy.exp} EXP, +${this.enemy.quarters}¢)`
      : `ANOMALY CLEARED! +${this.enemy.exp} EXP, +${this.enemy.quarters}¢ Shards.`;
    this.refreshUi();
  }

  private triggerDefeat(): void {
    this.phase = 'defeat';
    this.audio.playSfx('ui_error');
    this.logText = 'SIGNAL LOST — Tape snapped under heavy static. Rewind?';
    this.refreshUi();
  }
}
