import { AudioManager } from '../audio/AudioManager';
import {
  SMT_MAPS,
  resolveLegacyMapId,
  type CardinalDir,
  type SmtInteractable,
  type SmtMapDef,
  type SmtPortal,
  type SmtStepTrigger,
} from '../data/smt_maps';
import type { VnDialogueLine, VnPortraitId } from '../data/vn_rooms';
import { BAYER_4X4, TileTex, bakeSmtTextureBank } from '../render/SmtTextures';
import type { BattleLaunchSpec } from '../world/MapTypes';
import { resolveVnAssetUrl } from './AssetUrl';
import { SaveManager } from './SaveManager';

const DIR_DX = [0, 1, 0, -1] as const;
const DIR_DY = [-1, 0, 1, 0] as const;
const DIR_ANGLES = [-Math.PI / 2, 0, Math.PI / 2, Math.PI] as const;
const DIR_NAMES = ['N', 'E', 'S', 'W'] as const;

const PORTRAIT_FILENAMES: Record<Exclude<VnPortraitId, null>, string> = {
  sam: 'portrait_sam.png',
  danny: 'portrait_danny.png',
  mom: 'portrait_mom.png',
  dad: 'portrait_dad.png',
  maya: 'portrait_maya.png',
  travis_gabe: 'portrait_travis_gabe.png',
};

const DPAD_PREF_KEY = 'homebound_smt_dpad_v1';

export interface SmtEngineCallbacks {
  onOpenDeck: () => void;
  onOpenSave: () => void;
  onOpenMap: () => void;
  onStartDialogue: (opts: {
    lines: VnDialogueLine[];
    cutInScene?: string;
    cutInTitle?: string;
    onComplete?: () => void;
  }) => void;
  onShowCutInOnly: (sceneImage: string, title: string, onDone?: () => void) => void;
  onStartBattle: (spec: BattleLaunchSpec) => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
  isBlockedByOverlay: () => boolean;
}

interface MoveAnim {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startAngle: number;
  endAngle: number;
  t: number;
  duration: number;
  isStep: boolean;
}

/**
 * Full-Screen 1-Bit First-Person 3D Grid Dungeon Crawler (`src/engine/SmtDungeonEngine.ts`)
 * Inspired by Shin Megami Tensei: Strange Journey & Soul Hackers.
 *
 * - 100% full-bleed viewport canvas (zero permanent sidebar)
 * - Crisp 140ms interpolated grid steps & 90° turns + Q/E strafing
 * - Procedural 1-bit dithered 32x32 textures, outdoor blinking Radio Tower skybox,
 *   live 1-bit rain streaks, Z-buffered 3D NPC/prop billboards, Bayer fog-of-war
 * - Translucent floating HUD: Top-Left auto-map + location stamp, Top-Right Signal Threat
 *   Radar + [DECK] button, Bottom-Center contextual interaction prompt
 * - Mobile-first direct touch gestures (tap center/edges, swipe left/right/down) + optional
 *   translucent thumb D-pad toggle stored in [DECK]
 */
export class SmtDungeonEngine {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SmtEngineCallbacks;

  private active = false;
  private elapsed = 0;

  private mapDef: SmtMapDef = SMT_MAPS.OAK_1F!;
  private gridX = 3;
  private gridY = 5;
  private dirIdx: CardinalDir = 0;

  private renderX = 3.5;
  private renderY = 5.5;
  private renderAngle = DIR_ANGLES[0];
  private anim: MoveAnim | null = null;

  // Auto-mapping visited tile memory per mapId
  private readonly visitedByMap = new Map<string, Set<string>>();

  // Step-based SMT encounter tension (0..100)
  private encounterTension = 0;
  private stepsSinceBattle = 0;
  private encounterThreshold = 82;

  // Visual overlays / effects
  private glitchTimer = 0;
  private overlayDim = false;
  private dpadEnabled = false;

  // Pre-baked 32x32 wall textures & cached transparent PNG billboards
  private readonly textures: Map<number, ImageData>;
  private readonly billboardImages = new Map<string, HTMLImageElement>();

  // Dynamic raycaster resolution buffers
  private zBuffer = new Float32Array(384);

  // DOM references
  private viewportEl!: HTMLElement;
  private canvasEl!: HTMLCanvasElement;
  private minimapCanvasEl!: HTMLCanvasElement;
  private locStampEl!: HTMLElement;
  private radarCanvasEl!: HTMLCanvasElement;
  private radarLabelEl!: HTMLElement;
  private radarBoxEl!: HTMLElement;
  private promptBtnEl!: HTMLButtonElement;
  private dpadEl!: HTMLElement;
  private fadeEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private touchStart: { x: number; y: number; time: number } | null = null;

  private keyHandler: (e: KeyboardEvent) => void;
  private resizeHandler: () => void;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: SmtEngineCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
    this.textures = bakeSmtTextureBank();

    try {
      this.dpadEnabled = window.localStorage.getItem(DPAD_PREF_KEY) === 'on';
    } catch {
      this.dpadEnabled = false;
    }

    this.buildDom();
    this.preloadBillboardPortraits();
    this.resizeCanvas();

    this.resizeHandler = () => this.resizeCanvas();
    window.addEventListener('resize', this.resizeHandler);

    this.keyHandler = (e: KeyboardEvent) => {
      if (!this.active || this.cb.isBlockedByOverlay()) return;
      const k = e.key;
      if (k === 'ArrowUp' || k === 'w' || k === 'W') {
        e.preventDefault();
        this.stepForward(1);
      } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
        e.preventDefault();
        this.stepForward(-1);
      } else if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
        e.preventDefault();
        this.turn(-1);
      } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
        e.preventDefault();
        this.turn(1);
      } else if (k === 'q' || k === 'Q') {
        e.preventDefault();
        this.strafe(-1);
      } else if (k === 'e' || k === 'E') {
        e.preventDefault();
        // If facing an interactable, E interacts (matching prompt `[TAP / E]`), otherwise strafes right!
        if (this.getFacingInteractable()) {
          this.interactAhead();
        } else {
          this.strafe(1);
        }
      } else if (k === ' ' || k === 'Enter' || k === 'z' || k === 'Z') {
        e.preventDefault();
        this.interactAhead();
      } else if (k === 'Tab' || k === 'm' || k === 'M' || k === 'c' || k === 'C' || k === 'Escape') {
        e.preventDefault();
        this.audio.unlock();
        this.audio.playSfx('ui_confirm');
        this.cb.onOpenDeck();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="smt-shell" data-role="smt-viewport">
        <canvas class="smt-canvas" data-role="smt-canvas"></canvas>
        <div class="smt-scanlines" aria-hidden="true"></div>
        <div class="smt-vignette" aria-hidden="true"></div>
        <div class="smt-fade" data-role="smt-fade" aria-hidden="true"></div>

        <!-- Minimal Translucent Floating Exploration HUD (Exact Match to 00_REF_SMT_01 & 02) -->
        <div class="smt-hud" data-role="smt-hud">
          <!-- Top-Left: Single-line zone header ABOVE crisp 1-bit square grid auto-map -->
          <div class="smt-hud-tl">
            <div class="smt-loc-stamp" data-role="smt-loc-stamp">MERCER HOUSE // 1F</div>
            <div class="smt-minimap-frame">
              <canvas class="smt-minimap" data-role="smt-minimap" width="96" height="96"></canvas>
            </div>
          </div>

          <!-- Top-Right: Wide thin glowing Oscilloscope Signal Threat Radar + 1-Bit Cassette [DECK] icon -->
          <div class="smt-hud-tr">
            <div class="smt-radar-box is-safe" data-role="smt-radar-box" aria-label="Signal Threat Radar">
              <canvas class="smt-radar-canvas" data-role="smt-radar-canvas" width="128" height="26"></canvas>
              <span class="smt-radar-label" data-role="smt-radar-label">SAFE</span>
            </div>
            <button type="button" class="smt-deck-btn" data-action="deck" aria-label="Open Cassette Deck Menu">
              <svg class="smt-cassette-svg" viewBox="0 0 36 24" width="32" height="22" aria-hidden="true">
                <rect x="1" y="1" width="34" height="22" fill="#060608" stroke="#F2F0E6" stroke-width="2" />
                <rect x="5" y="4" width="26" height="10" fill="#F2F0E6" />
                <circle cx="11" cy="9" r="3" fill="#060608" />
                <circle cx="25" cy="9" r="3" fill="#060608" />
                <rect x="15" y="7" width="6" height="4" fill="#060608" />
                <polygon points="8,22 11,17 25,17 28,22" fill="#0E1014" stroke="#F2F0E6" stroke-width="1.5" />
              </svg>
              <span class="smt-deck-lbl">[DECK]</span>
            </button>
          </div>

          <!-- Bottom-Center: Floating contextual interaction prompt (Exploration only) -->
          <button type="button" class="smt-prompt-pill hidden" data-role="smt-prompt">[TAP / E] INTERACT</button>

          <!-- Optional Translucent Thumb D-Pad (toggled inside [DECK]) -->
          <div class="smt-dpad ${this.dpadEnabled ? 'visible' : ''}" data-role="smt-dpad" aria-label="Optional Touch D-Pad">
            <button type="button" class="smt-dpad-btn up" data-dpad="up" aria-label="Step Forward">▲</button>
            <button type="button" class="smt-dpad-btn left" data-dpad="left" aria-label="Turn Left">↺</button>
            <button type="button" class="smt-dpad-btn right" data-dpad="right" aria-label="Turn Right">↻</button>
            <button type="button" class="smt-dpad-btn down" data-dpad="down" aria-label="Step Back">▼</button>
          </div>
        </div>
      </div>
    `;

    this.viewportEl = this.root.querySelector('[data-role="smt-viewport"]')!;
    this.canvasEl = this.root.querySelector('[data-role="smt-canvas"]')!;
    this.minimapCanvasEl = this.root.querySelector('[data-role="smt-minimap"]')!;
    this.locStampEl = this.root.querySelector('[data-role="smt-loc-stamp"]')!;
    this.radarCanvasEl = this.root.querySelector('[data-role="smt-radar-canvas"]')!;
    this.radarLabelEl = this.root.querySelector('[data-role="smt-radar-label"]')!;
    this.radarBoxEl = this.root.querySelector('[data-role="smt-radar-box"]')!;
    this.promptBtnEl = this.root.querySelector('[data-role="smt-prompt"]')!;
    this.dpadEl = this.root.querySelector('[data-role="smt-dpad"]')!;
    this.fadeEl = this.root.querySelector('[data-role="smt-fade"]')!;
    this.hudEl = this.root.querySelector('[data-role="smt-hud"]')!;

    // [DECK] button
    this.root.querySelector('[data-action="deck"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.playSfx('ui_confirm');
      this.cb.onOpenDeck();
    });

    // Floating bottom-center interaction prompt pill
    this.promptBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.interactAhead();
    });

    // Optional thumb D-pad buttons
    this.dpadEl.querySelectorAll<HTMLButtonElement>('[data-dpad]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.active || this.cb.isBlockedByOverlay()) return;
        const dir = btn.dataset.dpad;
        if (dir === 'up') this.stepForward(1);
        else if (dir === 'down') this.stepForward(-1);
        else if (dir === 'left') this.turn(-1);
        else if (dir === 'right') this.turn(1);
      });
    });

    // Direct touch & pointer navigation on the 3D canvas:
    // Swipe left/right -> turn 90°, swipe down -> step back,
    // Tap left/right edges -> turn 90°, tap upper/center -> interact (if facing object) or step forward!
    this.canvasEl.addEventListener('pointerdown', (e) => {
      if (!this.active || this.cb.isBlockedByOverlay()) return;
      this.audio.unlock();
      this.touchStart = { x: e.clientX, y: e.clientY, time: performance.now() };
    });

    this.canvasEl.addEventListener('pointerup', (e) => {
      if (!this.active || this.cb.isBlockedByOverlay() || !this.touchStart) return;
      const start = this.touchStart;
      this.touchStart = null;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const SWIPE_MIN = 34;

      if (absX >= SWIPE_MIN || absY >= SWIPE_MIN) {
        if (absX > absY) {
          // Swipe left/right turns 90°
          this.turn(dx > 0 ? 1 : -1);
        } else if (dy > SWIPE_MIN) {
          // Swipe down steps backward
          this.stepForward(-1);
        } else {
          // Swipe up steps forward
          this.stepForward(1);
        }
        return;
      }

      // Clean tap on viewport
      const rect = this.canvasEl.getBoundingClientRect();
      const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
      const ry = (e.clientY - rect.top) / Math.max(1, rect.height);

      if (rx < 0.24) {
        this.turn(-1);
      } else if (rx > 0.76) {
        this.turn(1);
      } else if (ry > 0.8) {
        this.stepForward(-1);
      } else {
        // Center / upper tap: interact if facing an NPC/prop/door, else step forward!
        if (this.getFacingInteractable()) {
          this.interactAhead();
        } else {
          this.stepForward(1);
        }
      }
    });
  }

  private preloadBillboardPortraits(): void {
    for (const [id, file] of Object.entries(PORTRAIT_FILENAMES)) {
      const img = new Image();
      img.decoding = 'async';
      img.src = resolveVnAssetUrl(file);
      this.billboardImages.set(id, img);
    }
  }

  private resizeCanvas(): void {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const aspect = vw / Math.max(1, vh);

    // Crisp low-res 1-bit pixel density matched to viewport aspect ratio (zero distortion!)
    let rw: number;
    let rh: number;
    if (aspect >= 1) {
      rw = 352;
      rh = Math.max(160, Math.min(260, Math.round(rw / aspect)));
    } else {
      rw = 216;
      rh = Math.max(240, Math.min(420, Math.round(rw / aspect)));
    }

    if (this.canvasEl.width !== rw || this.canvasEl.height !== rh) {
      this.canvasEl.width = rw;
      this.canvasEl.height = rh;
      this.zBuffer = new Float32Array(rw);
    }
  }

  public show(): void {
    this.active = true;
    this.root.classList.add('active');
    this.resizeCanvas();
  }

  public hide(): void {
    this.active = false;
    this.root.classList.remove('active');
  }

  public isActive(): boolean {
    return this.active;
  }

  public isDpadEnabled(): boolean {
    return this.dpadEnabled;
  }

  public setDpadEnabled(enabled: boolean): void {
    this.dpadEnabled = enabled;
    this.dpadEl.classList.toggle('visible', enabled);
    try {
      window.localStorage.setItem(DPAD_PREF_KEY, enabled ? 'on' : 'off');
    } catch {
      // Ignore iframe storage blocks
    }
  }

  /** Control exploration HUD visibility across explore / dialogue / battle states (matching Mockups 1-3) */
  public setOverlayState(mode: 'explore' | 'dialogue' | 'battle'): void {
    this.overlayDim = mode === 'battle';
    this.viewportEl.classList.toggle('is-dimmed', mode === 'dialogue');
    this.viewportEl.classList.toggle('is-battle', mode === 'battle');
    this.hudEl.classList.toggle('hud-dialogue', mode === 'dialogue');
    this.hudEl.classList.toggle('hud-hidden', mode === 'battle');
  }

  public triggerGlitchFlash(duration = 0.28): void {
    this.glitchTimer = duration;
  }

  public getCurrentMapId(): string {
    return this.mapDef.id;
  }

  public getCurrentMap(): SmtMapDef {
    return this.mapDef;
  }

  public getPlayerGridState(): { mapId: string; x: number; y: number; dir: CardinalDir } {
    return { mapId: this.mapDef.id, x: this.gridX, y: this.gridY, dir: this.dirIdx };
  }

  /** Enter a connected 3D map at spawn or custom coordinates */
  public enterMap(
    rawMapId: string,
    opts?: {
      x?: number;
      y?: number;
      dir?: CardinalDir;
      fade?: boolean;
      skipIntro?: boolean;
      cutInScene?: string;
      cutInTitle?: string;
    }
  ): void {
    const mapId = resolveLegacyMapId(rawMapId);
    const def = SMT_MAPS[mapId] ?? SMT_MAPS.OAK_1F!;

    const applyMap = (): void => {
      this.mapDef = def;
      this.gridX = opts?.x ?? def.spawnX;
      this.gridY = opts?.y ?? def.spawnY;
      this.dirIdx = opts?.dir ?? def.spawnDir;
      this.renderX = this.gridX + 0.5;
      this.renderY = this.gridY + 0.5;
      this.renderAngle = DIR_ANGLES[this.dirIdx];
      this.anim = null;

      // Reset encounter gauge gracefully on entering safe zones
      if (this.isTileSafe(this.gridX, this.gridY)) {
        this.encounterTension = 0;
      } else {
        this.encounterTension = Math.min(this.encounterTension, 25);
      }
      this.stepsSinceBattle = 0;
      this.encounterThreshold = 78 + Math.floor(Math.random() * 20);

      // Persist active map location into save state
      const activeSave = this.saves.getActiveSave();
      if (activeSave) {
        activeSave.mapId = def.id;
        activeSave.zoneName = def.locStamp;
        activeSave.playerPos.x = this.gridX;
        activeSave.playerPos.y = this.gridY;
      }

      this.markVisited(this.gridX, this.gridY);
      this.locStampEl.textContent = def.locStamp;
      this.refreshPromptAndRadar();

      // Sync Disc 1 soundtrack & procedural ambience bed
      void this.audio.playCue(def.cueId);
      this.audio.setAmbience(def.ambienceId, 1.1);

      // Optional establishing cut-in or first-time intro dialogue
      const shouldShowIntro =
        !opts?.skipIntro &&
        def.introLines &&
        def.introLines.length > 0 &&
        (!def.introOnceFlag || !this.saves.getFlag(def.introOnceFlag));

      const firstCg =
        !opts?.skipIntro &&
        def.firstEntryCutIn &&
        !this.saves.getFlag(def.firstEntryCutIn.flag)
          ? def.firstEntryCutIn
          : null;

      if (shouldShowIntro) {
        if (def.introOnceFlag) this.saves.setFlag(def.introOnceFlag, true);
        if (firstCg) this.saves.setFlag(firstCg.flag, true);
        this.cb.onStartDialogue({
          lines: def.introLines!,
          cutInScene: opts?.cutInScene ?? firstCg?.sceneImage,
          cutInTitle: opts?.cutInTitle ?? firstCg?.title,
        });
      } else if (opts?.cutInScene) {
        this.cb.onShowCutInOnly(opts.cutInScene, opts.cutInTitle ?? def.locStamp);
      } else if (firstCg) {
        this.saves.setFlag(firstCg.flag, true);
        this.cb.onShowCutInOnly(firstCg.sceneImage, firstCg.title);
      }
    };

    if (opts?.fade) {
      this.fadeEl.classList.add('opaque');
      window.setTimeout(() => {
        applyMap();
        window.setTimeout(() => {
          this.fadeEl.classList.remove('opaque');
        }, 120);
      }, 150);
    } else {
      applyMap();
    }
  }

  private getVisitedSet(): Set<string> {
    let set = this.visitedByMap.get(this.mapDef.id);
    if (!set) {
      set = new Set<string>();
      this.visitedByMap.set(this.mapDef.id, set);
    }
    return set;
  }

  private markVisited(x: number, y: number): void {
    const visited = this.getVisitedSet();
    visited.add(`${x},${y}`);
    // Reveal immediate 1-tile sight radius (cardinals + front-left/front-right) on auto-map
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        visited.add(`${x + dx},${y + dy}`);
      }
    }
  }

  private cellAt(x: number, y: number): number {
    const grid = this.mapDef.grid;
    if (y < 0 || y >= grid.length) return TileTex.ConcreteWall;
    const row = grid[y]!;
    if (x < 0 || x >= row.length) return TileTex.ConcreteWall;
    return row[x] ?? TileTex.ConcreteWall;
  }

  private isTileSafe(x: number, y: number): boolean {
    if (this.mapDef.isSafeZone) return true;
    if (this.mapDef.safeTiles) {
      return this.mapDef.safeTiles.some(([sx, sy]) => sx === x && sy === y);
    }
    return false;
  }

  private getActiveInteractables(): SmtInteractable[] {
    return this.mapDef.interactables.filter((it) => {
      if (it.hideIfFlag && this.saves.getFlag(it.hideIfFlag)) return false;
      if (it.showIfFlag && !this.saves.getFlag(it.showIfFlag)) return false;
      return true;
    });
  }

  private getInteractableAt(x: number, y: number): SmtInteractable | undefined {
    return this.getActiveInteractables().find((it) => it.x === x && it.y === y);
  }

  public getFacingInteractable(): SmtInteractable | undefined {
    const tx = this.gridX + DIR_DX[this.dirIdx]!;
    const ty = this.gridY + DIR_DY[this.dirIdx]!;
    return this.getInteractableAt(tx, ty);
  }

  // ==========================================================================
  // MOVEMENT & INTERACTION (140ms SMT Snap Interpolation)
  // ==========================================================================

  public turn(delta: -1 | 1): void {
    if (!this.active || this.anim || this.cb.isBlockedByOverlay()) return;
    this.audio.unlock();
    this.audio.playSfx('ui_cursor', { pitch: delta > 0 ? 1.05 : 0.94 });

    const startAngle = this.renderAngle;
    this.dirIdx = ((this.dirIdx + delta + 4) % 4) as CardinalDir;
    const endAngle = startAngle + (delta * Math.PI) / 2;

    this.anim = {
      startX: this.renderX,
      startY: this.renderY,
      endX: this.renderX,
      endY: this.renderY,
      startAngle,
      endAngle,
      t: 0,
      duration: 0.135,
      isStep: false,
    };
    this.refreshPromptAndRadar();
  }

  public stepForward(sign: 1 | -1): void {
    const dx = DIR_DX[this.dirIdx]! * sign;
    const dy = DIR_DY[this.dirIdx]! * sign;
    this.moveBy(dx, dy, sign === 1);
  }

  public strafe(side: -1 | 1): void {
    const strafeDir = ((this.dirIdx + side + 4) % 4) as CardinalDir;
    this.moveBy(DIR_DX[strafeDir]!, DIR_DY[strafeDir]!, false);
  }

  private moveBy(dx: number, dy: number, allowPortalBump: boolean): void {
    if (!this.active || this.anim || this.cb.isBlockedByOverlay()) return;
    this.audio.unlock();

    const nx = this.gridX + dx;
    const ny = this.gridY + dy;

    // If bumping straight into a door portal or billboard NPC while pressing forward, interact cleanly!
    const targetInteractable = this.getInteractableAt(nx, ny);
    const cell = this.cellAt(nx, ny);

    if (cell !== TileTex.Empty || targetInteractable?.billboard) {
      if (allowPortalBump && targetInteractable?.portal) {
        this.triggerInteractable(targetInteractable);
        return;
      }
      this.audio.playSfx('guard_brace');
      return;
    }

    const startX = this.renderX;
    const startY = this.renderY;
    this.gridX = nx;
    this.gridY = ny;
    this.markVisited(nx, ny);
    this.playFootstepSfx(nx, ny);

    const activeSave = this.saves.getActiveSave();
    if (activeSave) {
      activeSave.playerPos.x = nx;
      activeSave.playerPos.y = ny;
    }

    this.anim = {
      startX,
      startY,
      endX: nx + 0.5,
      endY: ny + 0.5,
      startAngle: this.renderAngle,
      endAngle: this.renderAngle,
      t: 0,
      duration: 0.145,
      isStep: true,
    };

    // Update safe-zone music if stepping in/out of Bus Stop sanctuary
    if (this.mapDef.id === 'DRF_01') {
      const inBusStop = this.isTileSafe(nx, ny);
      if (inBusStop) {
        this.audio.setAmbience('AMB_SAFE_LANTERN', 0.9);
      } else {
        this.audio.setAmbience('AMB_DRIFT_STATIC', 0.9);
      }
    }

    // Check step triggers first (Step 4 & 9 creak, Creek Trail CG, music shift)
    const triggeredStory = this.checkStepTriggers(nx, ny);
    this.refreshPromptAndRadar();

    if (triggeredStory) return;

    // Step-based SMT Random Encounter Gauge on unsafe tiles
    if (this.isTileSafe(nx, ny)) {
      this.encounterTension = Math.max(0, this.encounterTension - 28);
      this.refreshPromptAndRadar();
      return;
    }

    if (this.mapDef.encounterPool.length > 0) {
      this.stepsSinceBattle++;
      const gain = 14 + Math.floor(Math.random() * 14);
      this.encounterTension = Math.min(100, this.encounterTension + gain);
      this.refreshPromptAndRadar();

      if (this.stepsSinceBattle >= 4 && this.encounterTension >= this.encounterThreshold) {
        this.triggerRandomEncounter();
      }
    }
  }

  private playFootstepSfx(x: number, y: number): void {
    switch (this.mapDef.surface) {
      case 'wood':
        this.audio.playSfx('step_wood');
        break;
      case 'mud_creek':
        this.audio.playSfx((x + y) % 2 === 0 ? 'step_mud' : 'step_puddle');
        break;
      case 'wet_asphalt':
      case 'concrete':
      default:
        this.audio.playSfx((x + y) % 2 === 0 ? 'step_puddle' : 'step_wet_pavement');
        break;
    }
  }

  private checkStepTriggers(x: number, y: number): boolean {
    const triggers = this.mapDef.stepTriggers;
    if (!triggers) return false;
    for (const trig of triggers) {
      if (trig.x !== x || trig.y !== y) continue;
      if (trig.onceFlag && this.saves.getFlag(trig.onceFlag)) continue;
      return this.executeStepTrigger(trig);
    }
    return false;
  }

  private executeStepTrigger(trig: SmtStepTrigger): boolean {
    if (trig.onceFlag) this.saves.setFlag(trig.onceFlag, true);
    if (trig.sfx) this.audio.playSfx(trig.sfx);
    if (trig.cueId) void this.audio.playCue(trig.cueId);

    if (trig.lines && trig.lines.length > 0) {
      this.cb.onStartDialogue({
        lines: trig.lines,
        cutInScene: trig.cutInScene,
        cutInTitle: trig.cutInTitle,
        onComplete: trig.portal ? () => this.followPortal(trig.portal!) : undefined,
      });
      return true;
    }
    if (trig.cutInScene) {
      this.cb.onShowCutInOnly(
        trig.cutInScene,
        trig.cutInTitle ?? this.mapDef.locStamp,
        trig.portal ? () => this.followPortal(trig.portal!) : undefined
      );
      return true;
    }
    if (trig.portal) {
      this.followPortal(trig.portal);
      return true;
    }
    return false;
  }

  public interactAhead(): void {
    if (!this.active || this.anim || this.cb.isBlockedByOverlay()) return;
    const it = this.getFacingInteractable();
    if (!it) return;
    this.triggerInteractable(it);
  }

  private triggerInteractable(it: SmtInteractable): void {
    this.audio.unlock();
    if (it.sfx) this.audio.playSfx(it.sfx);

    if (it.portal) {
      this.followPortal(it.portal);
      return;
    }
    if (it.openSave) {
      this.cb.onOpenSave();
      return;
    }
    if (it.openMap) {
      this.cb.onOpenMap();
      return;
    }

    const useAlt = Boolean(it.altIfFlag && this.saves.getFlag(it.altIfFlag));
    const lines = useAlt ? it.altLines ?? it.lines : it.lines;

    if (lines && lines.length > 0) {
      this.cb.onStartDialogue({
        lines,
        cutInScene: useAlt ? undefined : it.cutInScene,
        cutInTitle: useAlt ? undefined : it.cutInTitle,
        onComplete: () => {
          this.refreshPromptAndRadar();
          if (it.postDialoguePortal) {
            this.followPortal(it.postDialoguePortal);
          } else if (it.directBattle) {
            this.cb.onStartBattle(it.directBattle);
          }
        },
      });
      return;
    }

    if (it.directBattle) {
      this.cb.onStartBattle(it.directBattle);
    }
  }

  private followPortal(portal: SmtPortal): void {
    if (portal.sfx) this.audio.playSfx(portal.sfx);
    this.enterMap(portal.targetMapId, {
      x: portal.targetX,
      y: portal.targetY,
      dir: portal.targetDir,
      fade: true,
      cutInScene: portal.cutInScene,
      cutInTitle: portal.cutInTitle,
    });
  }

  /** Trigger a seamless SMT random encounter directly over the live 3D corridor */
  public triggerRandomEncounter(forcedEnemyId?: string): void {
    const pool =
      this.mapDef.encounterPool.length > 0
        ? this.mapDef.encounterPool
        : ['puddle_mimic', 'static_moth', 'drowned_mailbox'];
    const enemyId = forcedEnemyId ?? pool[Math.floor(Math.random() * pool.length)]!;

    this.encounterTension = 0;
    this.stepsSinceBattle = 0;
    this.encounterThreshold = 76 + Math.floor(Math.random() * 22);
    this.refreshPromptAndRadar();

    this.audio.playSfx('battle_start');
    this.triggerGlitchFlash(0.32);

    window.setTimeout(() => {
      if (!this.active) return;
      this.cb.onStartBattle({
        enemyId,
        cueId: this.mapDef.encounterCueId ?? 'BATTLE_ACT1_STANDARD',
      });
    }, 240);
  }

  public refreshPromptAndRadar(): void {
    const facing = this.getFacingInteractable();
    if (facing) {
      this.promptBtnEl.textContent = `[TAP / E] ${facing.prompt}`;
      this.promptBtnEl.classList.remove('hidden', 'accent-amber', 'accent-cyan', 'accent-red');
      if (facing.kind === 'boss') this.promptBtnEl.classList.add('accent-red');
      else if (facing.kind === 'npc' || facing.kind === 'lantern' || facing.kind === 'cassette') {
        this.promptBtnEl.classList.add('accent-amber');
      } else {
        this.promptBtnEl.classList.add('accent-cyan');
      }
    } else {
      this.promptBtnEl.classList.add('hidden');
    }

    const safe = this.isTileSafe(this.gridX, this.gridY);
    this.radarBoxEl.classList.remove('is-safe', 'is-low', 'is-amber', 'is-red');
    if (safe) {
      this.radarBoxEl.classList.add('is-safe');
      this.radarLabelEl.textContent = 'SAFE';
    } else if (this.encounterTension >= 70) {
      this.radarBoxEl.classList.add('is-red');
      this.radarLabelEl.textContent = 'STATIC!';
    } else if (this.encounterTension >= 40) {
      this.radarBoxEl.classList.add('is-amber');
      this.radarLabelEl.textContent = 'SIGNAL';
    } else {
      this.radarBoxEl.classList.add('is-low');
      this.radarLabelEl.textContent = 'CLEAR';
    }
  }

  // ==========================================================================
  // 60 FPS UPDATE + 1-BIT DDA RAYCASTER + BILLBOARDS + RAIN + HUD RENDERERS
  // ==========================================================================

  public update(dt: number): void {
    if (!this.active) return;
    this.saves.tickOdometer(dt);
    this.elapsed += dt;
    if (this.glitchTimer > 0) this.glitchTimer = Math.max(0, this.glitchTimer - dt);

    if (this.anim) {
      this.anim.t += dt / this.anim.duration;
      const clamped = Math.min(1, this.anim.t);
      // Smooth ease-out quadratic (crisp Strange Journey / Etrian snap)
      const ease = clamped * (2 - clamped);
      this.renderX = this.anim.startX + (this.anim.endX - this.anim.startX) * ease;
      this.renderY = this.anim.startY + (this.anim.endY - this.anim.startY) * ease;
      this.renderAngle =
        this.anim.startAngle + (this.anim.endAngle - this.anim.startAngle) * ease;

      if (this.anim.t >= 1) {
        this.renderX = this.gridX + 0.5;
        this.renderY = this.gridY + 0.5;
        this.renderAngle = DIR_ANGLES[this.dirIdx];
        this.anim = null;
      }
    }

    this.render3DScene();
    if (!this.overlayDim) {
      this.renderMinimap();
      this.renderSignalRadar();
    }
  }

  private render3DScene(): void {
    const ctx = this.canvasEl.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    const W = this.canvasEl.width;
    const H = this.canvasEl.height;
    const frame = ctx.createImageData(W, H);
    const out = frame.data;

    const bobPx =
      this.anim && this.anim.isStep
        ? Math.round(Math.sin(Math.min(1, this.anim.t) * Math.PI) * 3.5)
        : 0;
    const horizon = Math.floor(H * 0.5) + bobPx;
    const isOutdoor = this.mapDef.isOutdoor;
    const rippleShift = Math.floor(this.elapsed * 5);

    // 1. Skybox / Ceiling & Floor with 1-bit Bayer dithering toward #060608
    for (let y = 0; y < H; y++) {
      const distH = Math.abs(y - horizon);
      const normDist = Math.min(1, distH / Math.max(1, H * 0.52));
      const isFloor = y >= horizon;

      for (let x = 0; x < W; x++) {
        const bayer = BAYER_4X4[y & 3]![x & 3]! / 16;
        const idx = (y * W + x) * 4;

        if (!isFloor) {
          if (isOutdoor) {
            // Stormy 1-bit midnight sky with faint cloud band dithering
            const cloud = Math.sin(x * 0.04 + this.renderAngle * 2.5) * 0.14 + 0.22;
            const lit = normDist > 0.28 && normDist * 0.65 + cloud > bayer + 0.36;
            out[idx] = lit ? 22 : 6;
            out[idx + 1] = lit ? 26 : 6;
            out[idx + 2] = lit ? 34 : 8;
          } else {
            // Mercer House plaster ceiling gently fading into shadow
            if (normDist > bayer * 0.9 + 0.14) {
              out[idx] = 16;
              out[idx + 1] = 18;
              out[idx + 2] = 24;
            } else {
              out[idx] = 6;
              out[idx + 1] = 6;
              out[idx + 2] = 8;
            }
          }
        } else {
          // Floor: Indoor warm wood floorboards OR outdoor wet asphalt road with dashed centerline & puddle reflections
          if (normDist > bayer * 0.8 + 0.06) {
            if (!isOutdoor) {
              const plank = y % 7 === 0 || (x + y * 2) % 29 === 0;
              const lit = normDist > bayer * 1.15;
              out[idx] = plank ? 12 : lit ? 34 : 20;
              out[idx + 1] = plank ? 13 : lit ? 36 : 22;
              out[idx + 2] = plank ? 16 : lit ? 42 : 27;
            } else {
              // Perspective-feel wet asphalt, dashed center stripe, and subtle amber/cyan puddle shimmer (Mockup 1!)
              const centerDist = Math.abs(x - W * 0.5) / Math.max(1, W * 0.5);
              const dashStripe = centerDist < 0.018 && ((y + rippleShift * 2) % 20 < 10) && normDist > 0.2;
              const curbStripe = centerDist > 0.72 && centerDist < 0.76 && normDist > 0.28;
              const puddleWave = Math.sin(x * 0.09 + y * 0.14) + Math.cos(x * 0.05 - y * 0.11);
              const inPuddle = puddleWave > 0.92 && normDist > 0.26;
              if (dashStripe || curbStripe) {
                out[idx] = 242;
                out[idx + 1] = 240;
                out[idx + 2] = 230;
              } else if (inPuddle) {
                const isAmberReflect = x < W * 0.48 && (x + y + rippleShift) % 5 === 0;
                const isCyanReflect = x >= W * 0.48 && (x + y + rippleShift) % 6 === 0;
                if (isAmberReflect) {
                  out[idx] = 223;
                  out[idx + 1] = 138;
                  out[idx + 2] = 46;
                } else if (isCyanReflect) {
                  out[idx] = 54;
                  out[idx + 1] = 181;
                  out[idx + 2] = 204;
                } else {
                  out[idx] = 10;
                  out[idx + 1] = 12;
                  out[idx + 2] = 16;
                }
              } else {
                const litAsphalt = normDist * 0.65 > bayer;
                out[idx] = litAsphalt ? 58 : 16;
                out[idx + 1] = litAsphalt ? 62 : 18;
                out[idx + 2] = litAsphalt ? 70 : 24;
              }
            }
          } else {
            out[idx] = 6;
            out[idx + 1] = 6;
            out[idx + 2] = 8;
          }
        }
        out[idx + 3] = 255;
      }
    }

    // 2. DDA Raycasting for every pixel column
    const dirX = Math.cos(this.renderAngle);
    const dirY = Math.sin(this.renderAngle);
    const fovScale = W >= H ? 0.66 : 0.56;
    const planeX = -dirY * fovScale;
    const planeY = dirX * fovScale;
    const animTick = Math.floor(this.elapsed * 7);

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
        sideDistX = (mapX + 1 - this.renderX) * deltaDistX;
      }
      if (rayDirY < 0) {
        stepY = -1;
        sideDistY = (this.renderY - mapY) * deltaDistY;
      } else {
        stepY = 1;
        sideDistY = (mapY + 1 - this.renderY) * deltaDistY;
      }

      let hit = 0;
      let side = 0;
      let guard = 0;
      while (hit === 0 && guard < 24) {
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

      if (hit === 0) {
        this.zBuffer[col] = 99;
        continue;
      }

      const perpDist = Math.max(0.16, side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY);
      this.zBuffer[col] = perpDist;

      const wallScale = W >= H ? H : H * 0.72;
      const lineH = Math.floor(wallScale / perpDist);
      const drawStart = Math.max(0, Math.floor(-lineH / 2 + horizon));
      const drawEnd = Math.min(H - 1, Math.floor(lineH / 2 + horizon));

      let wallX =
        side === 0
          ? this.renderY + perpDist * rayDirY
          : this.renderX + perpDist * rayDirX;
      wallX -= Math.floor(wallX);
      const texX = Math.max(0, Math.min(31, Math.floor(wallX * 32)));
      const tex = this.textures.get(hit) ?? this.textures.get(TileTex.ConcreteWall)!;
      const texPx = tex.data;

      const maxViewDist = isOutdoor ? 7.2 : 7.8;
      const vis = Math.max(0, 1 - perpDist / maxViewDist);
      const sideShade = side === 1 ? 0.84 : 1.0;

      for (let y = drawStart; y <= drawEnd; y++) {
        const bayer = BAYER_4X4[y & 3]![col & 3]! / 16;
        const idx = (y * W + col) * 4;

        // Bayer 1-bit fog-of-war fade into #060608
        if (vis * sideShade < bayer * 0.82) {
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

        // Animated Channel-3 CRT snow flicker on Zenith TV
        if (hit === TileTex.CrtTv && texX >= 8 && texX <= 20 && texY >= 10 && texY <= 20) {
          const snow = ((texX * 17 + texY * 31 + animTick * 13) ^ (col + y)) & 7;
          if (snow === 0) {
            r = 242;
            g = 240;
            b = 230;
          } else if (snow < 5) {
            r = 54;
            g = 181;
            b = 204;
          } else {
            r = 14;
            g = 48;
            b = 58;
          }
        }

        // Animated cyan arcs on High-Voltage Conduits
        if (hit === TileTex.VoltageConduit && (texX + texY + animTick * 3) % 27 === 0) {
          r = 54;
          g = 181;
          b = 204;
        }

        // Pulsing beacon on Boss Bulkhead
        if (hit === TileTex.BossBulkhead && r > 180 && g < 80 && animTick % 4 === 0) {
          r = 242;
          g = 90;
          b = 90;
        }

        out[idx] = r;
        out[idx + 1] = g;
        out[idx + 2] = b;
      }
    }

    ctx.putImageData(frame, 0, 0);

    // 3. Distant Blinking Crimson Radio Tower Beacon in Outdoor Skybox (North horizon, Mockup 1!)
    if (isOutdoor) {
      this.renderRadioTowerSkybox(ctx, W, horizon);
    }

    // 4. Depth-Buffered 3D Billboards (Exploration only — keep live 3D room/corridor clean behind Dialogue portraits & Battle enemies!)
    if (!this.viewportEl.classList.contains('is-battle') && !this.viewportEl.classList.contains('is-dimmed')) {
      this.renderBillboards(ctx, W, H, horizon, dirX, dirY, planeX, planeY);
    }

    // 5. Subtle Diagonal 1-Bit Rain Streaks (Outdoors)
    if (this.mapDef.hasRain) {
      this.renderRainLayer(ctx, W, H);
    }

    // 6. Brief 1-Bit Static Glitch Flash when an SMT Random Encounter triggers!
    if (this.glitchTimer > 0) {
      this.renderGlitchFlash(ctx, W, H);
    }
  }

  private renderRadioTowerSkybox(
    ctx: CanvasRenderingContext2D,
    W: number,
    horizon: number
  ): void {
    // Tall latticed broadcast mast visible across the storm horizon
    let diff = -Math.PI / 2 - this.renderAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 1.05) return;

    const screenX = Math.round(W * 0.5 + (diff / 1.05) * (W * 0.58));
    const col = Math.max(0, Math.min(W - 1, screenX));
    if (this.zBuffer[col]! < 1.3) return;

    const topY = Math.max(8, horizon - Math.round(horizon * 0.72));
    const baseY = horizon - 2;
    const height = Math.max(24, baseY - topY);

    ctx.strokeStyle = 'rgba(242, 240, 230, 0.36)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Tapered tower silhouette + spire
    ctx.moveTo(screenX, topY);
    ctx.lineTo(screenX, topY + 10);
    ctx.moveTo(screenX - 1, topY + 10);
    ctx.lineTo(screenX - 9, baseY);
    ctx.moveTo(screenX + 1, topY + 10);
    ctx.lineTo(screenX + 9, baseY);
    // Lattice cross-braces
    for (let i = 1; i <= 5; i++) {
      const ly = topY + 10 + Math.round(((height - 10) * i) / 5);
      const hw = Math.round(1 + (8 * i) / 5);
      ctx.moveTo(screenX - hw, ly);
      ctx.lineTo(screenX + hw, ly);
    }
    ctx.stroke();

    // Glowing Crimson #D63333 Radio Tower Beacon with radial dither halo
    const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 3.8);
    ctx.fillStyle = `rgba(214, 51, 51, ${(0.28 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(screenX, topY, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#D63333';
    ctx.fillRect(screenX - 1, topY - 1, 3, 3);
    ctx.fillStyle = '#F2F0E6';
    ctx.fillRect(screenX, topY, 1, 1);
  }

  private renderBillboards(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    horizon: number,
    dirX: number,
    dirY: number,
    planeX: number,
    planeY: number
  ): void {
    const sprites = this.getActiveInteractables()
      .filter((it) => Boolean(it.billboard))
      .map((it) => {
        const sx = it.x + 0.5 - this.renderX;
        const sy = it.y + 0.5 - this.renderY;
        return { it, sx, sy, dist2: sx * sx + sy * sy };
      })
      .sort((a, b) => b.dist2 - a.dist2);

    const invDet = 1.0 / (planeX * dirY - dirX * planeY);
    const wallScale = W >= H ? H : H * 0.72;

    for (const s of sprites) {
      const transformX = invDet * (dirY * s.sx - dirX * s.sy);
      const transformY = invDet * (-planeY * s.sx + planeX * s.sy);
      if (transformY <= 0.25 || transformY > 6.5) continue;

      const screenX = Math.floor((W / 2) * (1 + transformX / transformY));
      const spriteH = Math.abs(Math.floor((wallScale * 0.86) / transformY));
      const spriteW = Math.floor(spriteH * 0.64);
      const drawStartY = Math.floor(horizon - spriteH * 0.44);
      const drawStartX = Math.floor(screenX - spriteW / 2);

      const centerCol = Math.max(0, Math.min(W - 1, screenX));
      if (transformY >= (this.zBuffer[centerCol] ?? 99)) continue;

      const bb = s.it.billboard!;
      const bob = Math.round(Math.sin(this.elapsed * 2.8 + s.it.x) * 1.2);
      const img = bb.portrait ? this.billboardImages.get(bb.portrait) : undefined;

      let visStart = Math.max(0, drawStartX);
      let visEnd = Math.min(W - 1, drawStartX + spriteW);
      while (visStart <= visEnd && transformY >= (this.zBuffer[visStart] ?? 99)) visStart++;
      while (visEnd >= visStart && transformY >= (this.zBuffer[visEnd] ?? 99)) visEnd--;
      if (visEnd <= visStart) continue;

      ctx.save();
      ctx.beginPath();
      ctx.rect(visStart, 0, visEnd - visStart + 1, H);
      ctx.clip();

      if (img && img.complete && img.naturalWidth > 0) {
        const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        const pw = Math.round(spriteH * aspect);
        const px = Math.round(screenX - pw / 2);
        const py = Math.round(drawStartY + bob);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, px, py, pw, spriteH);
      } else {
        const accentHex =
          bb.accent === 'red'
            ? '#D63333'
            : bb.accent === 'cyan'
              ? '#36B5CC'
              : bb.accent === 'amber'
                ? '#DF8A2E'
                : '#F2F0E6';
        const boxW = Math.max(12, Math.round(spriteW * 0.65));
        const boxH = Math.max(12, Math.round(spriteH * 0.42));
        const bx = Math.round(screenX - boxW / 2);
        const by = Math.round(horizon - boxH / 2 + bob * 2);

        ctx.fillStyle = '#060608';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeStyle = accentHex;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
        ctx.fillStyle = accentHex;
        ctx.fillRect(screenX - 2, by + Math.floor(boxH / 2) - 2, 4, 4);
      }

      if (transformY < 3.6) {
        const tagY = Math.max(14, drawStartY - 8 + bob);
        ctx.font = 'bold 7px "Silkscreen", monospace';
        ctx.textAlign = 'center';
        const tw = Math.ceil(ctx.measureText(bb.label).width) + 6;
        ctx.fillStyle = 'rgba(6, 6, 8, 0.85)';
        ctx.fillRect(Math.round(screenX - tw / 2), tagY - 7, tw, 9);
        ctx.fillStyle =
          bb.accent === 'red'
            ? '#D63333'
            : bb.accent === 'cyan'
              ? '#36B5CC'
              : bb.accent === 'amber'
                ? '#DF8A2E'
                : '#F2F0E6';
        ctx.fillText(bb.label, screenX, tagY);
      }

      ctx.restore();
    }
  }

  private renderRainLayer(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    ctx.strokeStyle = 'rgba(242, 240, 230, 0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const dropCount = 38;
    const t = this.elapsed * 220;
    for (let i = 0; i < dropCount; i++) {
      const rx = ((i * 67 + t * 0.38) % (W + 24)) - 12;
      const ry = (i * 43 + t) % (H + 24) - 12;
      ctx.moveTo(Math.round(rx), Math.round(ry));
      ctx.lineTo(Math.round(rx - 4), Math.round(ry + 11));
    }
    ctx.stroke();
  }

  private renderGlitchFlash(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const bands = 14;
    for (let i = 0; i < bands; i++) {
      const y = Math.floor(Math.random() * H);
      const bh = 2 + Math.floor(Math.random() * 12);
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(54, 181, 204, 0.72)' : i % 3 === 1 ? 'rgba(242, 240, 230, 0.85)' : 'rgba(6, 6, 8, 0.9)';
      ctx.fillRect(0, y, W, bh);
    }
  }

  // ==========================================================================
  // TOP-LEFT AUTO-MAPPING 1-BIT SQUARE GRID MINIMAP (Exact Match to Mockup 1 & 2)
  // ==========================================================================

  private renderMinimap(): void {
    const ctx = this.minimapCanvasEl.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    const cw = this.minimapCanvasEl.width;
    const ch = this.minimapCanvasEl.height;
    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, cw, ch);

    const grid = this.mapDef.grid;
    const mapH = grid.length;
    const mapW = grid[0]?.length ?? 1;
    const cell = Math.max(6, Math.min(8, Math.floor((cw - 4) / Math.max(mapW, mapH))));
    const ox = Math.floor((cw - mapW * cell) / 2);
    const oy = Math.floor((ch - mapH * cell) / 2);

    // Subtle 1-bit blueprint gridlines across entire minimap box (matching Mockup 1 & 2!)
    ctx.strokeStyle = 'rgba(242, 240, 230, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = ox; x <= ox + mapW * cell; x += cell) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, ch);
    }
    for (let y = oy; y <= oy + mapH * cell; y += cell) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(cw, y + 0.5);
    }
    ctx.stroke();

    const visited = this.getVisitedSet();
    const activeInteractables = this.getActiveInteractables();
    const blink = Math.floor(this.elapsed * 3) % 2 === 0;

    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const key = `${x},${y}`;
        if (!visited.has(key)) continue;

        const c = this.cellAt(x, y);
        const px = ox + x * cell;
        const py = oy + y * cell;

        if (c === TileTex.Empty) {
          // Explored walkable tiles rendered in crisp off-white #F2F0E6 (exact Mockup 1 look!)
          ctx.fillStyle = '#F2F0E6';
          ctx.fillRect(px + 1, py + 1, cell - 1, cell - 1);
        } else if (c === TileTex.BossBulkhead) {
          ctx.fillStyle = blink ? '#D63333' : '#7A1A1A';
          ctx.fillRect(px + 1, py + 1, cell - 1, cell - 1);
        } else if (c === TileTex.WoodDoor || c === TileTex.Staircase || c === TileTex.ExitGate) {
          ctx.fillStyle = '#36B5CC';
          ctx.fillRect(px + 1, py + 1, cell - 1, cell - 1);
        } else if (c === TileTex.CampLanternWall || c === TileTex.CassetteLocker || c === TileTex.PayphoneWall) {
          ctx.fillStyle = '#DF8A2E';
          ctx.fillRect(px + 1, py + 1, cell - 1, cell - 1);
        } else {
          // Crisp outlined wall boundary
          ctx.strokeStyle = 'rgba(242, 240, 230, 0.55)';
          ctx.strokeRect(px + 0.5, py + 0.5, cell, cell);
        }
      }
    }

    // Mark visible NPCs / Lanterns / Bosses / Doors cleanly inside explored tiles
    for (const it of activeInteractables) {
      if (!visited.has(`${it.x},${it.y}`)) continue;
      const px = ox + it.x * cell;
      const py = oy + it.y * cell;
      if (it.kind === 'npc') ctx.fillStyle = '#36B5CC';
      else if (it.kind === 'lantern' || it.kind === 'cassette') ctx.fillStyle = '#DF8A2E';
      else if (it.kind === 'boss') ctx.fillStyle = blink ? '#D63333' : '#060608';
      else continue;
      ctx.fillRect(px + 2, py + 2, Math.max(2, cell - 3), Math.max(2, cell - 3));
    }

    // Crisp black directional player chevron on the white explored tile (exact Mockup 1 & 2!)
    const pcx = ox + this.gridX * cell + Math.floor(cell / 2) + 0.5;
    const pcy = oy + this.gridY * cell + Math.floor(cell / 2) + 0.5;
    const r = Math.max(2, Math.floor(cell * 0.36));
    ctx.fillStyle = '#060608';
    ctx.beginPath();
    if (this.dirIdx === 0) {
      ctx.moveTo(pcx, pcy - r);
      ctx.lineTo(pcx - r, pcy + r);
      ctx.lineTo(pcx + r, pcy + r);
    } else if (this.dirIdx === 1) {
      ctx.moveTo(pcx + r, pcy);
      ctx.lineTo(pcx - r, pcy - r);
      ctx.lineTo(pcx - r, pcy + r);
    } else if (this.dirIdx === 2) {
      ctx.moveTo(pcx, pcy + r);
      ctx.lineTo(pcx - r, pcy - r);
      ctx.lineTo(pcx + r, pcy - r);
    } else {
      ctx.moveTo(pcx - r, pcy);
      ctx.lineTo(pcx + r, pcy - r);
      ctx.lineTo(pcx + r, pcy + r);
    }
    ctx.closePath();
    ctx.fill();

    // Subtle compass marker in bottom-right corner
    ctx.fillStyle = '#36B5CC';
    ctx.font = 'bold 7px "Silkscreen", monospace';
    ctx.fillText(DIR_NAMES[this.dirIdx]!, cw - 9, ch - 3);
  }

  // ==========================================================================
  // TOP-RIGHT SIGNAL THREAT RADAR OSCILLOSCOPE (Exact Match to Mockup 1!)
  // ==========================================================================

  private renderSignalRadar(): void {
    const ctx = this.radarCanvasEl.getContext('2d');
    if (!ctx) return;
    const w = this.radarCanvasEl.width;
    const h = this.radarCanvasEl.height;

    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, w, h);

    const safe = this.isTileSafe(this.gridX, this.gridY);
    const tension = safe ? 0 : this.encounterTension / 100;

    // Center reference line
    ctx.fillStyle = 'rgba(242, 240, 230, 0.14)';
    ctx.fillRect(0, Math.floor(h / 2), w, 1);

    // Glows Cyan (SAFE / low) -> Amber (rising) -> Red (critical)
    const stroke = safe
      ? '#36B5CC'
      : tension >= 0.7
        ? '#D63333'
        : tension >= 0.35
          ? '#DF8A2E'
          : '#36B5CC';

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.beginPath();

    const mid = h / 2;
    for (let x = 0; x < w; x += 2) {
      let y = mid;
      if (safe) {
        y = mid + Math.sin(x * 0.11 + this.elapsed * 2.4) * 1.6;
      } else {
        // Jagged analog ECG / radio static spikes matching Mockup 1!
        const carrier = Math.sin(x * 0.28 + this.elapsed * (5 + tension * 8));
        const spike = Math.sin(x * 0.73 - this.elapsed * 14) * Math.cos(x * 0.19 + this.elapsed * 4);
        const amp = 3.5 + tension * (h * 0.36);
        y = mid + (carrier * 0.45 + spike * 0.85) * amp;
      }
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
