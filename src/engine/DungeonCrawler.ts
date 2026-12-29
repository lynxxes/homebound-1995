import { AudioManager } from '../audio/AudioManager';
import { SaveManager } from './SaveManager';
import type { BattleLaunchSpec } from '../world/MapTypes';

/**
 * Grid cell codes for the DRF_06 Power-Line Causeway Substation Corridor:
 *   0 = walkable wet concrete corridor
 *   1 = 1-bit dithered concrete wall
 *   2 = chain-link substation fencing
 *   3 = sparking cyan high-voltage conduit wall
 *   4 = amber Cassette #03 supply alcove wall (interactable!)
 *   5 = crimson Storm Culvert Boss Bulkhead door into DRF_08
 */
const DUNGEON_GRID: readonly number[][] = [
  [1, 1, 1, 1, 1, 5, 1, 1, 1, 1, 1],
  [1, 3, 0, 0, 0, 0, 0, 0, 0, 3, 1],
  [1, 2, 0, 1, 2, 1, 2, 1, 0, 2, 1],
  [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1],
  [1, 0, 3, 1, 0, 3, 0, 1, 3, 0, 1],
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 4, 1],
  [1, 2, 1, 1, 0, 2, 0, 1, 1, 2, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 3, 1, 2, 0, 2, 1, 3, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
];

const MAP_H = DUNGEON_GRID.length;
const MAP_W = DUNGEON_GRID[0]!.length;

// 4 cardinal directions: 0=North(0,-1), 1=East(1,0), 2=South(0,1), 3=West(-1,0)
const DIR_DX = [0, 1, 0, -1] as const;
const DIR_DY = [-1, 0, 1, 0] as const;
const DIR_LABELS = ['N', 'E', 'S', 'W'] as const;
const DIR_ANGLES = [-Math.PI / 2, 0, Math.PI / 2, Math.PI] as const;

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

const ENCOUNTER_POOL = ['puddle_mimic', 'static_moth', 'drowned_mailbox'] as const;

export interface DungeonCrawlerCallbacks {
  onReachBossChamber: () => void;
  onExitToMap: () => void;
  onOpenDeck: () => void;
  onStartBattle: (spec: BattleLaunchSpec) => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
}

/**
 * First-Person 1-Bit DDA Raycasted Grid Dungeon Crawler (`src/engine/DungeonCrawler.ts`).
 *
 * Launches inside the `DRF_06` Power-Line Causeway substation corridor leading to the
 * `DRF_08` Culvert Leviathan boss chamber:
 * - DOOM / Shin Megami Tensei-style perspective DDA raycaster on a crisp 320x180 canvas
 * - 1-bit dithered concrete, chain-link, sparking `#36B5CC` high-voltage conduits,
 *   amber `#DF8A2E` Cassette #03 cache, and crimson `#D63333` DRF-08 boss bulkhead
 * - Distance fog-of-war smoothly dithering into `#060608` void
 * - Corner oscilloscope minimap + 4 large mobile-friendly nav buttons + WASD/Arrows
 * - Step-based Drift encounters launching our Oscilloscope Turn-Based Combat
 */
export class DungeonCrawler {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: DungeonCrawlerCallbacks;

  private active = false;
  private elapsed = 0;

  // Logical grid position + smooth visual interpolation (SMT/Etrian snap feel)
  private gridX = 5;
  private gridY = 9;
  private dirIdx = 0; // Facing North toward boss bulkhead

  private renderX = 5.5;
  private renderY = 9.5;
  private renderAngle = -Math.PI / 2;

  private anim: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    startAngle: number;
    endAngle: number;
    t: number;
    duration: number;
  } | null = null;

  private readonly visited = new Set<string>();
  private stepsUntilEncounter = 5;

  // Pre-baked 32x32 procedural 1-bit wall textures
  private readonly textures = new Map<number, ImageData>();

  // DOM refs
  private canvasEl!: HTMLCanvasElement;
  private statusLogEl!: HTMLElement;
  private compassEl!: HTMLElement;
  private mobileCompassEl!: HTMLElement;
  private partyBoxEl!: HTMLElement;
  private keyHandler: (e: KeyboardEvent) => void;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: DungeonCrawlerCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;

    this.bakeTextures();
    this.buildDom();

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.active) return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        this.step(1);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        this.step(-1);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        this.turn(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        this.turn(1);
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="vn-shell dc-shell">
        <header class="vn-sys-header">
          <span class="vn-sys-title">HOMEBOUND // DRF-06 // POWER-LINE CAUSEWAY CORRIDOR</span>
          <span class="vn-sys-sub" data-role="compass">BEARING: N // SECTOR [5, 9]</span>
        </header>

        <header class="vn-mobile-topbar">
          <div class="vn-mobile-loc" data-role="m-compass">DRF-06 // N [5,9]</div>
          <div class="vn-mobile-stats">
            <button type="button" class="vn-mini-btn" data-action="deck">DECK</button>
            <button type="button" class="vn-mini-btn cyan" data-action="exit-map">MAP</button>
          </div>
        </header>

        <div class="vn-main-grid">
          <section class="vn-left-col">
            <div class="vn-viewport dc-viewport">
              <canvas class="dc-canvas" data-role="dc-canvas" width="320" height="180"></canvas>
              <div class="vn-scanlines" aria-hidden="true"></div>
            </div>

            <div class="vn-dialogue-panel dc-log-panel">
              <div class="vn-speaker-row">
                <div class="vn-speaker-tab">SUBSTATION CORRIDOR // CH-06</div>
                <span class="vn-tap-hint">WASD / BUTTONS</span>
              </div>
              <div class="vn-dialogue-text" data-role="dc-log">
                High-voltage rain hums overhead. Follow the conduit corridor north to the Culvert Boss Bulkhead—or check the eastern alcove for a Cassette signal.
              </div>
            </div>
          </section>

          <aside class="vn-sidebar">
            <div class="vn-loc-plate">
              <span class="vn-corner-tri tl"></span>
              <span class="vn-loc-plate-text">LOC // CAUSEWAY TUNNEL</span>
              <span class="vn-corner-tri tr"></span>
            </div>

            <div class="vn-card vn-party-card" data-role="party-box"></div>

            <div class="vn-actions-block">
              <div class="vn-section-rule"><span>CORRIDOR NAVIGATION</span></div>
              <div class="dc-nav-grid">
                <button type="button" class="vn-action-btn accent-amber dc-nav-btn" data-nav="forward">[↑ STEP]</button>
                <button type="button" class="vn-action-btn dc-nav-btn" data-nav="back">[↓ BACK]</button>
                <button type="button" class="vn-action-btn accent-cyan dc-nav-btn" data-nav="left">[↺ TURN L]</button>
                <button type="button" class="vn-action-btn accent-cyan dc-nav-btn" data-nav="right">[↻ TURN R]</button>
                <button type="button" class="vn-action-btn" data-action="deck">[CASSETTE DECK]</button>
                <button type="button" class="vn-action-btn" data-action="exit-map">[EXIT TO MAP]</button>
              </div>
            </div>

            <footer class="vn-sidebar-footer">
              <span>60Hz HIGH-VOLTAGE CORRIDOR</span>
              <span class="vn-tower-glyph">⚡</span>
            </footer>
          </aside>
        </div>
      </div>
    `;

    this.canvasEl = this.root.querySelector('[data-role="dc-canvas"]')!;
    this.statusLogEl = this.root.querySelector('[data-role="dc-log"]')!;
    this.compassEl = this.root.querySelector('[data-role="compass"]')!;
    this.mobileCompassEl = this.root.querySelector('[data-role="m-compass"]')!;
    this.partyBoxEl = this.root.querySelector('[data-role="party-box"]')!;

    this.root.querySelector('[data-nav="forward"]')?.addEventListener('click', () => this.step(1));
    this.root.querySelector('[data-nav="back"]')?.addEventListener('click', () => this.step(-1));
    this.root.querySelector('[data-nav="left"]')?.addEventListener('click', () => this.turn(-1));
    this.root.querySelector('[data-nav="right"]')?.addEventListener('click', () => this.turn(1));
    this.root.querySelectorAll('[data-action="deck"]').forEach((b) =>
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('ui_confirm');
        this.cb.onOpenDeck();
      })
    );
    this.root.querySelectorAll('[data-action="exit-map"]').forEach((b) =>
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('ui_cancel');
        this.cb.onExitToMap();
      })
    );
  }

  public enter(resetPosition = false): void {
    this.active = true;
    this.root.classList.add('active');
    if (resetPosition) {
      this.gridX = 5;
      this.gridY = 9;
      this.dirIdx = 0;
      this.renderX = this.gridX + 0.5;
      this.renderY = this.gridY + 0.5;
      this.renderAngle = DIR_ANGLES[0];
      this.anim = null;
      this.stepsUntilEncounter = 5;
      this.visited.clear();
    }
    this.markVisited(this.gridX, this.gridY);
    void this.audio.playCue('DRF_06_POWER_LINE_CAUSEWAY');
    this.audio.setAmbience('AMB_HIGH_VOLTAGE', 1.0);
    this.refreshHud();
  }

  public hide(): void {
    this.active = false;
    this.root.classList.remove('active');
  }

  public isActive(): boolean {
    return this.active;
  }

  private markVisited(x: number, y: number): void {
    this.visited.add(`${x},${y}`);
    // Reveal immediate adjacent corridor tiles on the oscilloscope minimap
    for (let d = 0; d < 4; d++) {
      this.visited.add(`${x + DIR_DX[d]!},${y + DIR_DY[d]!}`);
    }
  }

  private cellAt(x: number, y: number): number {
    if (y < 0 || y >= MAP_H || x < 0 || x >= MAP_W) return 1;
    return DUNGEON_GRID[y]![x] ?? 1;
  }

  public turn(delta: -1 | 1): void {
    if (!this.active || this.anim) return;
    this.audio.unlock();
    this.audio.playSfx('ui_cursor', { pitch: delta > 0 ? 1.05 : 0.94 });

    const startAngle = this.renderAngle;
    this.dirIdx = (this.dirIdx + delta + 4) % 4;
    const endAngle = startAngle + (delta * Math.PI) / 2;

    this.anim = {
      startX: this.renderX,
      startY: this.renderY,
      endX: this.renderX,
      endY: this.renderY,
      startAngle,
      endAngle,
      t: 0,
      duration: 0.16,
    };
    this.refreshHud();
  }

  public step(forwardSign: 1 | -1): void {
    if (!this.active || this.anim) return;
    this.audio.unlock();

    const nx = this.gridX + DIR_DX[this.dirIdx]! * forwardSign;
    const ny = this.gridY + DIR_DY[this.dirIdx]! * forwardSign;
    const targetCell = this.cellAt(nx, ny);

    // Check special interactable walls directly ahead!
    if (targetCell === 4) {
      this.handleCassetteCacheInteract();
      return;
    }
    if (targetCell === 5) {
      this.audio.playSfx('door_open');
      this.setLog('Heavy rusted floodgates groan open—entering the DRF-08 Culvert Boss Chamber!');
      this.cb.onReachBossChamber();
      return;
    }
    if (targetCell !== 0) {
      this.audio.playSfx('guard_brace');
      this.setLog(
        targetCell === 3
          ? 'Cyan arcs snap across the wet high-voltage conduit. No way through here.'
          : 'Blocked by damp concrete and rusted substation chain-link.'
      );
      return;
    }

    const startX = this.renderX;
    const startY = this.renderY;
    this.gridX = nx;
    this.gridY = ny;
    this.markVisited(nx, ny);
    this.audio.playSfx((nx + ny) % 2 === 0 ? 'step_puddle' : 'step_wet_pavement');

    this.anim = {
      startX,
      startY,
      endX: nx + 0.5,
      endY: ny + 0.5,
      startAngle: this.renderAngle,
      endAngle: this.renderAngle,
      t: 0,
      duration: 0.18,
    };

    // Contextual hints when approaching key landmarks
    if (nx === 8 && ny === 5 && !this.saves.getFlag('has_cassette_03')) {
      this.setLog('Amber tape-signal peaking right in front of you! Step forward into the glowing locker to grab Cassette #03.');
    } else if (nx === 5 && ny === 1) {
      this.setLog('The crimson DRF-08 Culvert Boss Bulkhead looms ahead! Face North and press [↑ STEP] to enter.');
    } else {
      this.setLog(`Moved ${forwardSign > 0 ? 'forward' : 'back'} to Sector [${nx}, ${ny}]. High-voltage lines hum above.`);
    }

    this.refreshHud();

    // Random Drift encounters inside the corridor (never on the entrance or directly in front of boss door)
    if (!(nx === 5 && ny >= 8) && !(nx === 5 && ny <= 1)) {
      this.stepsUntilEncounter--;
      if (this.stepsUntilEncounter <= 0) {
        this.stepsUntilEncounter = 5 + Math.floor(Math.random() * 4);
        const enemyId = ENCOUNTER_POOL[Math.floor(Math.random() * ENCOUNTER_POOL.length)]!;
        this.audio.playSfx('battle_start');
        this.setLog('STATIC SPIKE DETECTED! A Drift anomaly drops from the power lines!');
        window.setTimeout(() => {
          if (!this.active) return;
          this.cb.onStartBattle({
            enemyId,
            cueId: 'BATTLE_ACT1_STANDARD',
          });
        }, 260);
      }
    }
  }

  private handleCassetteCacheInteract(): void {
    if (this.saves.getFlag('has_cassette_03')) {
      this.audio.playSfx('ui_cursor');
      this.setLog('The amber substation locker is empty. Cassette #03: Creekside Drone is already in your deck.');
      return;
    }
    this.saves.setFlag('has_cassette_03', true);
    this.saves.addItem('cassette_03_creekside_drone', 1);
    const save = this.saves.getActiveSave();
    if (save && !save.lostTapes.includes('Creekside Drone')) {
      save.lostTapes.push('Creekside Drone');
    }
    this.audio.playSfx('cassette_unlock');
    this.cb.onShowToast('TAPE ACQUIRED: CASSETTE #03 CREEKSIDE DRONE', 'amber');
    this.setLog('Found [CASSETTE #03: CREEKSIDE DRONE] sealed in a dry breaker box! Equip it anytime in your Cassette Deck.');
  }

  private setLog(text: string): void {
    this.statusLogEl.textContent = text;
  }

  private refreshHud(): void {
    const dir = DIR_LABELS[this.dirIdx]!;
    this.compassEl.textContent = `BEARING: ${dir} // SECTOR [${this.gridX}, ${this.gridY}]`;
    this.mobileCompassEl.textContent = `DRF-06 // ${dir} [${this.gridX},${this.gridY}]`;

    const save = this.saves.getActiveSave();
    const party = save?.party ?? [];
    const buildBars = (pct: number, cls: 'amber' | 'cyan'): string => {
      const lit = Math.round((pct / 100) * 10);
      let html = '';
      for (let i = 0; i < 10; i++) {
        html += `<span class="vn-seg ${i < lit ? `lit-${cls}` : ''}"></span>`;
      }
      return html;
    };
    this.partyBoxEl.innerHTML = party
      .slice(0, 3)
      .map((m) => {
        const mh = Math.round((m.hp / Math.max(1, m.maxHp)) * 100);
        const ms = Math.round((m.hz / Math.max(1, m.maxHz)) * 100);
        return `
          <div class="vn-member-block">
            <div class="vn-member-head"><span>${m.name.toUpperCase()}</span><span class="vn-member-lv">LV.${m.lv}</span></div>
            <div class="vn-meter-row"><span class="vn-meter-lbl amber">HP</span><div class="vn-seg-bar">${buildBars(mh, 'amber')}</div><span class="vn-meter-val">${mh}%</span></div>
            <div class="vn-meter-row"><span class="vn-meter-lbl cyan">SIG</span><div class="vn-seg-bar">${buildBars(ms, 'cyan')}</div><span class="vn-meter-val">${ms}%</span></div>
          </div>
        `;
      })
      .join('');
  }

  // ============================================================================
  // PROCEDURAL 1-BIT DITHERED WALL TEXTURES (32x32)
  // ============================================================================

  private bakeTextures(): void {
    const makeTex = (paint: (x: number, y: number) => [number, number, number]) => {
      const data = new ImageData(32, 32);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const [r, g, b] = paint(x, y);
          const idx = (y * 32 + x) * 4;
          data.data[idx] = r;
          data.data[idx + 1] = g;
          data.data[idx + 2] = b;
          data.data[idx + 3] = 255;
        }
      }
      return data;
    };

    // 1: Weathered 1-bit concrete tunnel blocks
    this.textures.set(
      1,
      makeTex((x, y) => {
        const mortar = y === 0 || y === 15 || y === 31 || (y < 15 ? x === 0 || x === 16 : x === 8 || x === 24);
        if (mortar) return [6, 6, 8];
        const grain = ((x * 13 + y * 29) ^ (x * y)) & 15;
        const lit = grain > BAYER_4X4[y & 3]![x & 3]! - 3;
        return lit ? [210, 212, 206] : [40, 44, 54];
      })
    );

    // 2: Chain-link substation fencing over dark rain void
    this.textures.set(
      2,
      makeTex((x, y) => {
        if (x <= 1 || x >= 30 || y <= 1 || y >= 30) return [196, 200, 208];
        const diagA = (x + y) % 6 === 0;
        const diagB = (x - y + 36) % 6 === 0;
        if (diagA || diagB) return [242, 240, 230];
        return [12, 14, 20];
      })
    );

    // 3: High-voltage conduit panel with cyan (#36B5CC) electrical strips
    this.textures.set(
      3,
      makeTex((x, y) => {
        if (x === 0 || x === 31 || y === 0 || y === 31) return [6, 6, 8];
        if ((x >= 13 && x <= 18) && (y >= 4 && y <= 27)) {
          return (x + y) % 2 === 0 ? [54, 181, 204] : [242, 240, 230];
        }
        if (y === 8 || y === 23) return [54, 181, 204];
        return (x ^ y) % 4 === 0 ? [72, 80, 96] : [20, 23, 29];
      })
    );

    // 4: Amber (#DF8A2E) Cassette #03 supply locker
    this.textures.set(
      4,
      makeTex((x, y) => {
        if (x < 4 || x > 27 || y < 4 || y > 27) return [32, 36, 46];
        if (x === 4 || x === 27 || y === 4 || y === 27) return [242, 240, 230];
        if (y >= 11 && y <= 20 && x >= 8 && x <= 23) {
          return (x === 12 || x === 19) && y >= 14 && y <= 17 ? [6, 6, 8] : [223, 138, 46];
        }
        return [20, 23, 29];
      })
    );

    // 5: Crimson (#D63333) Storm Culvert Boss Bulkhead into DRF_08
    this.textures.set(
      5,
      makeTex((x, y) => {
        if (x < 3 || x > 28 || y < 3) return [48, 54, 66];
        if (y >= 5 && y <= 9 && x >= 11 && x <= 20) return [214, 51, 51]; // crimson warning beacon bar
        if (x === 15 || x === 16) return [6, 6, 8]; // double blast-door seam
        if ((x === 7 || x === 24) && y > 10) return [242, 240, 230]; // door struts
        return (y % 4 === 0) ? [214, 51, 51] : [24, 28, 36];
      })
    );
  }

  // ============================================================================
  // UPDATE & 1-BIT DDA RAYCASTER RENDERER (320x180)
  // ============================================================================

  public update(dt: number): void {
    if (!this.active) return;
    this.saves.tickOdometer(dt);
    this.elapsed += dt;

    if (this.anim) {
      this.anim.t += dt / this.anim.duration;
      const eased = Math.min(1, this.anim.t);
      const smooth = eased * (2 - eased);
      this.renderX = this.anim.startX + (this.anim.endX - this.anim.startX) * smooth;
      this.renderY = this.anim.startY + (this.anim.endY - this.anim.startY) * smooth;
      this.renderAngle =
        this.anim.startAngle + (this.anim.endAngle - this.anim.startAngle) * smooth;
      if (this.anim.t >= 1) {
        this.renderX = this.gridX + 0.5;
        this.renderY = this.gridY + 0.5;
        this.renderAngle = DIR_ANGLES[this.dirIdx]!;
        this.anim = null;
      }
    }

    this.renderRaycastFrame();
  }

  private renderRaycastFrame(): void {
    const ctx = this.canvasEl.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    const W = this.canvasEl.width;
    const H = this.canvasEl.height;
    const frame = ctx.createImageData(W, H);
    const out = frame.data;

    // Subtle vertical head-bob while stepping forward/backward
    const bobPx =
      this.anim && (this.anim.startX !== this.anim.endX || this.anim.startY !== this.anim.endY)
        ? Math.round(Math.sin(Math.min(1, this.anim.t) * Math.PI) * 4)
        : 0;
    const horizon = Math.floor(H / 2) + bobPx;

    // 1. Paint dithered dark ceiling & wet reflective corridor floor with fog-of-war to #060608
    for (let y = 0; y < H; y++) {
      const distFromHorizon = Math.abs(y - horizon);
      const fog = Math.max(0, Math.min(1, distFromHorizon / (H * 0.55)));
      const isFloor = y >= horizon;
      for (let x = 0; x < W; x++) {
        const bayer = BAYER_4X4[y & 3]![x & 3]! / 16;
        const idx = (y * W + x) * 4;
        if (fog > bayer * 1.15) {
          if (isFloor) {
            // Wet reflective corridor slate
            const ripple = (x + y + Math.floor(this.elapsed * 4)) % 19 === 0;
            out[idx] = ripple ? 42 : 22;
            out[idx + 1] = ripple ? 56 : 26;
            out[idx + 2] = ripple ? 68 : 34;
          } else {
            // Dark storm ceiling girders
            out[idx] = 16;
            out[idx + 1] = 19;
            out[idx + 2] = 25;
          }
        } else {
          out[idx] = 6;
          out[idx + 1] = 6;
          out[idx + 2] = 8;
        }
        out[idx + 3] = 255;
      }
    }

    // 2. Cast 1 ray per pixel column using DDA (Digital Differential Analyzer)
    const dirX = Math.cos(this.renderAngle);
    const dirY = Math.sin(this.renderAngle);
    const fovScale = 0.66;
    const planeX = -dirY * fovScale;
    const planeY = dirX * fovScale;
    const sparkTick = Math.floor(this.elapsed * 6);

    for (let col = 0; col < W; col++) {
      const camX = (2 * col) / W - 1;
      const rayDirX = dirX + planeX * camX;
      const rayDirY = dirY + planeY * camX;

      let mapX = Math.floor(this.renderX);
      let mapY = Math.floor(this.renderY);

      const deltaDistX = rayDirX === 0 ? 1e10 : Math.abs(1 / rayDirX);
      const deltaDistY = rayDirY === 0 ? 1e10 : Math.abs(1 / rayDirY);

      let stepX = 0;
      let stepY = 0;
      let sideDistX = 0;
      let sideDistY = 0;

      if (rayDirX < 0) {
        stepX = -1;
        sideDistX = (this.renderX - mapX) * deltaDistX;
      } else {
        stepX = 1;
        sideDistX = (mapX + 1.0 - this.renderX) * deltaDistX;
      }
      if (rayDirY < 0) {
        stepY = -1;
        sideDistY = (this.renderY - mapY) * deltaDistY;
      } else {
        stepY = 1;
        sideDistY = (mapY + 1.0 - this.renderY) * deltaDistY;
      }

      let hit = 0;
      let side = 0;
      let guard = 0;
      while (hit === 0 && guard < 22) {
        guard++;
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }
        hit = this.cellAt(mapX, mapY);
      }
      if (hit === 0) continue;

      const perpDist = Math.max(0.18, side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY);
      const lineH = Math.floor(H / perpDist);
      const drawStart = Math.max(0, Math.floor(-lineH / 2 + horizon));
      const drawEnd = Math.min(H - 1, Math.floor(lineH / 2 + horizon));

      let wallX =
        side === 0
          ? this.renderY + perpDist * rayDirY
          : this.renderX + perpDist * rayDirX;
      wallX -= Math.floor(wallX);
      const texX = Math.max(0, Math.min(31, Math.floor(wallX * 32)));
      const tex = this.textures.get(hit) ?? this.textures.get(1)!;
      const texPx = tex.data;

      // Distance fog-of-war smoothly dithering toward #060608 void
      const maxViewDist = 6.2;
      const vis = Math.max(0, 1 - perpDist / maxViewDist);
      const sideDim = side === 1 ? 0.78 : 1.0;

      for (let y = drawStart; y <= drawEnd; y++) {
        const bayer = BAYER_4X4[y & 3]![col & 3]! / 16;
        const idx = (y * W + col) * 4;

        // Hard 1-bit distance fog-of-war cutoff into pure #060608
        if (vis * sideDim < bayer * 0.92) {
          out[idx] = 6;
          out[idx + 1] = 6;
          out[idx + 2] = 8;
          continue;
        }

        const d = y - horizon + lineH / 2;
        const texY = Math.max(0, Math.min(31, Math.floor((d * 32) / Math.max(1, lineH))));
        const ti = (texY * 32 + texX) * 4;

        let r = texPx[ti] ?? 242;
        let g = texPx[ti + 1] ?? 240;
        let b = texPx[ti + 2] ?? 230;

        // Animated cyan electrical arcs on high-voltage conduit panels (type 3)
        if (hit === 3 && ((texX + texY + sparkTick * 3) % 29 === 0) && vis > 0.35) {
          r = 54;
          g = 181;
          b = 204;
        }

        // Dim looted Cassette #03 cache slightly once picked up
        if (hit === 4 && this.saves.getFlag('has_cassette_03') && r > 180 && g > 100 && b < 80) {
          r = 56;
          g = 62;
          b = 74;
        }

        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
      }
    }

    ctx.putImageData(frame, 0, 0);

    // 3. Crisp corner Oscilloscope Minimap (top-right inside raycaster viewport)
    this.renderMinimap(ctx, W);
  }

  private renderMinimap(ctx: CanvasRenderingContext2D, W: number): void {
    const cell = 5;
    const mw = MAP_W * cell;
    const mh = MAP_H * cell;
    const ox = W - mw - 8;
    const oy = 8;

    ctx.fillStyle = 'rgba(6, 6, 8, 0.88)';
    ctx.fillRect(ox - 3, oy - 3, mw + 6, mh + 6);
    ctx.strokeStyle = '#36B5CC';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 2.5, oy - 2.5, mw + 5, mh + 5);

    const blink = Math.floor(this.elapsed * 3) % 2 === 0;
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const key = `${x},${y}`;
        const c = this.cellAt(x, y);
        const px = ox + x * cell;
        const py = oy + y * cell;

        if (c === 5) {
          ctx.fillStyle = blink ? '#D63333' : '#631616';
          ctx.fillRect(px, py, cell - 1, cell - 1);
          continue;
        }
        if (c === 4 && !this.saves.getFlag('has_cassette_03')) {
          ctx.fillStyle = '#DF8A2E';
          ctx.fillRect(px, py, cell - 1, cell - 1);
          continue;
        }
        if (!this.visited.has(key)) continue;

        if (c === 0) {
          ctx.fillStyle = '#22262E';
          ctx.fillRect(px, py, cell - 1, cell - 1);
        } else {
          ctx.fillStyle = c === 3 ? '#36B5CC' : '#7A8292';
          ctx.fillRect(px, py, cell - 1, cell - 1);
        }
      }
    }

    // Player position & facing indicator
    const plx = ox + this.gridX * cell + 2;
    const ply = oy + this.gridY * cell + 2;
    ctx.fillStyle = '#F2F0E6';
    ctx.fillRect(plx - 1, ply - 1, 3, 3);
    ctx.fillStyle = '#DF8A2E';
    ctx.fillRect(plx + DIR_DX[this.dirIdx]! * 2, ply + DIR_DY[this.dirIdx]! * 2, 1, 1);
  }
}
