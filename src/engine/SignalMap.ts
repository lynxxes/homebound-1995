import { AudioManager } from '../audio/AudioManager';
import { resolveAssetUrl } from './AssetUrl';
import { SaveManager } from './SaveManager';

export interface SignalMapLandmark {
  id: string;
  roomId: string;
  name: string;
  shortLabel: string;
  /** Percentage coordinates (0..100) aligned directly over map_zone1_drift.jpg */
  xPct: number;
  yPct: number;
  signalStrength: string;
  description: string;
  accent: 'amber' | 'cyan' | 'danger';
  locked?: boolean;
}

const ZONE1_LANDMARKS: readonly SignalMapLandmark[] = [
  {
    id: 'DRF_01',
    roomId: 'DRF_01',
    name: 'DROWNED OUTSKIRTS',
    shortLabel: 'DROWNED OUTSKIRTS',
    xPct: 17,
    yPct: 37,
    signalStrength: 'MODERATE // 88.2 MHz',
    description: 'Half-submerged Oakhaven streets humming with Channel 3 snow.',
    accent: 'cyan',
  },
  {
    id: 'DRF_03',
    roomId: 'DRF_03',
    name: 'BUS STOP (SAFE)',
    shortLabel: 'BUS STOP (SAFE)',
    xPct: 13,
    yPct: 76,
    signalStrength: 'SAFE ZONE // CAMP LANTERN',
    description: 'Warm amber shelter. Rest to restore HP/SIG, talk to Maya, and save tapes.',
    accent: 'amber',
  },
  {
    id: 'DRF_04',
    roomId: 'DRF_04',
    name: 'SUNKEN SCHOOLYARD',
    shortLabel: 'SUNKEN SCHOOLYARD',
    xPct: 47,
    yPct: 52,
    signalStrength: 'WEAK // CASSETTE ECHO',
    description: 'Flooded blacktop and quiet bleachers. Faint shoegaze tape signal detected.',
    accent: 'amber',
  },
  {
    id: 'DRF_05',
    roomId: 'DRF_05',
    name: 'SERVICE STATION',
    shortLabel: 'SERVICE STATION',
    xPct: 64,
    yPct: 36,
    signalStrength: 'RINGING // 89.4 MHz',
    description: 'Fog-bound gas pumps and a wet metal payphone ringing off the hook.',
    accent: 'cyan',
  },
  {
    id: 'DRF_06',
    roomId: 'DRF_06',
    name: 'POWER-LINE CAUSEWAY',
    shortLabel: 'POWER-LINE CAUSEWAY',
    xPct: 82,
    yPct: 72,
    signalStrength: 'HIGH VOLTAGE // DUNGEON',
    description: 'Flooded steel pylons leading into the 1-bit substation corridor and Culvert Boss.',
    accent: 'amber',
  },
  {
    id: 'RADIO_TOWER',
    roomId: 'RADIO_TOWER',
    name: 'RADIO TOWER',
    shortLabel: 'RADIO TOWER',
    xPct: 86,
    yPct: 19,
    signalStrength: 'LOCKED // ACT II SIGNAL',
    description: 'Crimson broadcast mast piercing the storm clouds. Requires Act II frequency key.',
    accent: 'danger',
    locked: true,
  },
];

const SIGNAL_LINKS: ReadonlyArray<[string, string]> = [
  ['DRF_03', 'DRF_01'],
  ['DRF_03', 'DRF_04'],
  ['DRF_01', 'DRF_04'],
  ['DRF_04', 'DRF_05'],
  ['DRF_04', 'DRF_06'],
  ['DRF_05', 'DRF_06'],
  ['DRF_05', 'RADIO_TOWER'],
];

export interface SignalMapCallbacks {
  onTravelToRoom: (roomId: string) => void;
  onOpenDeck: () => void;
  onOpenSave: () => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
}

/**
 * Interactive Kingdom of Loathing-Style Zone 1 Signal Map (`src/engine/SignalMap.ts`).
 *
 * Matches `00_REF_UI_Mockup_Map_Layout.jpg`:
 * - Renders `map_zone1_drift.jpg` with dotted cyan SVG signal paths & 6 tappable pins
 * - Animated amber corner targeting brackets + callout card on active landmark
 * - Live oscilloscope header, party status bars, dynamic Active Objective, and [TRAVEL] CTA
 */
export class SignalMap {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SignalMapCallbacks;

  private active = false;
  private selectedId = 'DRF_04';
  private oscPhase = 0;

  private pinsLayerEl!: HTMLElement;
  private calloutEl!: HTMLElement;
  private partyBoxEl!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private tapeEl!: HTMLElement;
  private travelBtnEl!: HTMLButtonElement;
  private oscCanvasEl!: HTMLCanvasElement;
  private descEl!: HTMLElement;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: SignalMapCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
    this.buildDom();
  }

  private buildDom(): void {
    const landmarkMap = new Map(ZONE1_LANDMARKS.map((l) => [l.id, l]));
    const linesSvg = SIGNAL_LINKS.map(([aId, bId]) => {
      const a = landmarkMap.get(aId)!;
      const b = landmarkMap.get(bId)!;
      return `<line x1="${a.xPct}" y1="${a.yPct}" x2="${b.xPct}" y2="${b.yPct}" class="sm-signal-line" />`;
    }).join('');

    this.root.innerHTML = `
      <div class="vn-shell sm-shell">
        <header class="vn-sys-header">
          <span class="vn-sys-title">HOMEBOUND // v1.04 // SIGNAL NETWORK</span>
          <span class="vn-sys-sub">[ CH-03 // OVERWORLD MAP ]</span>
        </header>

        <header class="vn-mobile-topbar">
          <div class="vn-mobile-loc">THE DRIFT // ZONE 1 MAP</div>
          <div class="vn-mobile-stats">
            <button type="button" class="vn-mini-btn" data-action="deck">DECK</button>
            <button type="button" class="vn-mini-btn amber" data-action="save">SAVE</button>
          </div>
        </header>

        <div class="vn-main-grid">
          <section class="vn-left-col sm-map-col">
            <div class="sm-map-header">
              <div class="sm-map-title">[ THE DRIFT — ZONE 1 ]</div>
              <div class="sm-map-sub">TAP LANDMARK TO TRAVEL // SECTOR 03-A</div>
            </div>

            <div class="sm-viewport">
              <img class="sm-bg-img" src="${resolveAssetUrl('assets/vn/map_zone1_drift.jpg')}" alt="Zone 1 Signal Map" />
              <svg class="sm-svg-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                ${linesSvg}
              </svg>
              <div class="sm-pins-layer" data-role="pins-layer"></div>
              <div class="sm-callout" data-role="callout"></div>
              <div class="vn-scanlines" aria-hidden="true"></div>
            </div>

            <!-- Mobile Selected Landmark Summary + Desktop Coordinates Footer -->
            <div class="sm-desc-bar" data-role="desc-bar"></div>
            <div class="sm-coord-footer">
              <span>LAT 41°22'N // LON 73°05'W</span>
              <span>FREQUENCY CH-03 // 100% SIGNAL SCAN</span>
            </div>
          </section>

          <aside class="vn-sidebar">
            <div class="vn-card sm-osc-card">
              <div class="sm-card-head">SIGNAL MAP // CH-03</div>
              <div class="vn-osc-frame">
                <canvas class="vn-osc-canvas" data-role="osc-canvas" width="180" height="42"></canvas>
                <span class="vn-rec-led"></span>
              </div>
            </div>

            <div class="vn-card vn-party-card">
              <div class="sm-card-head">PARTY STATUS</div>
              <div data-role="party-box"></div>
            </div>

            <div class="vn-card sm-obj-card">
              <div class="sm-card-head">ACTIVE OBJECTIVE</div>
              <div class="sm-obj-body" data-role="objective"></div>
            </div>

            <div class="sm-now-playing" data-role="tape-label">NOW PLAYING: CHANNEL 3</div>

            <div class="vn-actions-block">
              <div class="vn-actions-grid sm-actions-grid">
                <button type="button" class="vn-action-btn accent-amber sm-travel-btn" data-action="travel">[ TRAVEL → ]</button>
                <button type="button" class="vn-action-btn" data-action="camp">[ CAMP LANTERN ]</button>
                <button type="button" class="vn-action-btn" data-action="deck">[ GEAR &amp; TAPES ]</button>
                <button type="button" class="vn-action-btn" data-action="save">[ SAVE DECK ]</button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;

    this.pinsLayerEl = this.root.querySelector('[data-role="pins-layer"]')!;
    this.calloutEl = this.root.querySelector('[data-role="callout"]')!;
    this.partyBoxEl = this.root.querySelector('[data-role="party-box"]')!;
    this.objectiveEl = this.root.querySelector('[data-role="objective"]')!;
    this.tapeEl = this.root.querySelector('[data-role="tape-label"]')!;
    this.oscCanvasEl = this.root.querySelector('[data-role="osc-canvas"]')!;
    this.descEl = this.root.querySelector('[data-role="desc-bar"]')!;
    this.travelBtnEl = this.root.querySelector('[data-action="travel"]')!;

    this.travelBtnEl.addEventListener('click', () => this.travelSelected());
    this.root.querySelector('[data-action="camp"]')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('ui_confirm');
      this.cb.onTravelToRoom('DRF_03');
    });
    this.root.querySelectorAll('[data-action="deck"]').forEach((b) =>
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('ui_confirm');
        this.cb.onOpenDeck();
      })
    );
    this.root.querySelectorAll('[data-action="save"]').forEach((b) =>
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('ui_confirm');
        this.cb.onOpenSave();
      })
    );

    this.renderPins();
  }

  public show(currentRoomId?: string): void {
    this.active = true;
    this.root.classList.add('active');
    if (currentRoomId && ZONE1_LANDMARKS.some((l) => l.id === currentRoomId)) {
      this.selectedId = currentRoomId;
    } else if (!ZONE1_LANDMARKS.some((l) => l.id === this.selectedId)) {
      this.selectedId = 'DRF_03';
    }
    void this.audio.playCue('DRF_01_02_DROWNED_OUTSKIRTS');
    this.audio.setAmbience('AMB_DRIFT_STATIC', 1.2);
    this.refreshState();
  }

  public hide(): void {
    this.active = false;
    this.root.classList.remove('active');
  }

  public isActive(): boolean {
    return this.active;
  }

  public selectLandmark(id: string): void {
    const lm = ZONE1_LANDMARKS.find((l) => l.id === id);
    if (!lm) return;
    const wasSelected = this.selectedId === id;
    this.selectedId = id;
    this.audio.unlock();

    if (lm.locked) {
      this.audio.playSfx('ui_error');
      this.cb.onShowToast('RADIO TOWER LOCKED — CLEAR ZONE 1 FIRST', 'cyan');
    } else if (wasSelected) {
      // Second tap on already-selected pin travels immediately!
      this.travelSelected();
      return;
    } else {
      this.audio.playSfx('ui_cursor', { pitch: 1.06 });
    }
    this.refreshState();
  }

  public travelSelected(): void {
    const lm = ZONE1_LANDMARKS.find((l) => l.id === this.selectedId);
    if (!lm) return;
    this.audio.unlock();
    if (lm.locked) {
      this.audio.playSfx('ui_error');
      this.cb.onShowToast('SIGNAL ENCRYPTED — ACT II TOWER LOCKED', 'cyan');
      return;
    }
    this.audio.playSfx('ui_confirm');
    this.cb.onTravelToRoom(lm.roomId);
  }

  private renderPins(): void {
    this.pinsLayerEl.innerHTML = '';
    for (const lm of ZONE1_LANDMARKS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sm-pin pin-${lm.accent}${lm.locked ? ' is-locked' : ''}`;
      btn.dataset.id = lm.id;
      btn.style.left = `${lm.xPct}%`;
      btn.style.top = `${lm.yPct}%`;
      btn.setAttribute('aria-label', `${lm.name} (${lm.signalStrength})`);
      btn.innerHTML = `
        <span class="sm-pin-reticle" aria-hidden="true">
          <i class="b tl"></i><i class="b tr"></i><i class="b bl"></i><i class="b br"></i>
        </span>
        <span class="sm-pin-dot"></span>
        <span class="sm-pin-tag">${lm.shortLabel}</span>
      `;
      btn.addEventListener('click', () => this.selectLandmark(lm.id));
      this.pinsLayerEl.appendChild(btn);
    }
  }

  private refreshState(): void {
    const current = ZONE1_LANDMARKS.find((l) => l.id === this.selectedId) ?? ZONE1_LANDMARKS[0]!;

    // Update pin active states
    const pinEls = this.pinsLayerEl.querySelectorAll<HTMLButtonElement>('.sm-pin');
    pinEls.forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === current.id);
    });

    // Position crisp callout card cleanly near selected landmark
    const calloutX = Math.max(22, Math.min(76, current.xPct));
    const calloutY = current.yPct > 62 ? current.yPct - 18 : current.yPct + 16;
    this.calloutEl.style.left = `${calloutX}%`;
    this.calloutEl.style.top = `${calloutY}%`;
    this.calloutEl.innerHTML = `
      <div class="sm-callout-title">▶ ${current.name}</div>
      <div class="sm-callout-sig">EST. SIGNAL: ${current.signalStrength}</div>
    `;

    this.descEl.innerHTML = `<strong>${current.name}:</strong> ${current.description}`;
    this.travelBtnEl.textContent = current.locked ? '[ SIGNAL LOCKED ]' : `[ TRAVEL → ${current.shortLabel} ]`;
    this.travelBtnEl.classList.toggle('is-locked', Boolean(current.locked));

    // Active Objective based on story flags
    let objTitle = "TUNE TO DANNY'S SIGNAL";
    let objSub = 'FREQ: 89.4 MHz // VISIT BUS STOP (SAFE)';
    if (this.saves.getFlag('culvert_leviathan_cleared')) {
      objTitle = 'ZONE 1 SIGNAL LOCKED!';
      objSub = 'CULVERT CLEARED // RADIO TOWER AWAITS IN ACT II';
    } else if (this.saves.getFlag('vn_answered_drf05_payphone')) {
      objTitle = 'ENTER POWER-LINE CAUSEWAY';
      objSub = 'LOC: DRF-06 // PUSH TO CULVERT BOSS CHAMBER';
    } else if (this.saves.getFlag('maya_joined')) {
      objTitle = 'ANSWER SERVICE STATION PHONE';
      objSub = 'FREQ: 89.4 MHz // CHECK SCHOOLYARD & SERVICE STATION';
    }
    this.objectiveEl.innerHTML = `
      <div class="sm-obj-main">${objTitle}</div>
      <div class="sm-obj-sub">${objSub}</div>
    `;

    // Party status bars
    const save = this.saves.getActiveSave();
    const party = save?.party ?? [];
    const buildBars = (pct: number, cls: 'amber' | 'cyan'): string => {
      const lit = Math.round((pct / 100) * 8);
      let html = '';
      for (let i = 0; i < 8; i++) {
        html += `<span class="vn-seg ${i < lit ? `lit-${cls}` : ''}"></span>`;
      }
      return html;
    };
    this.partyBoxEl.innerHTML = party
      .map((m) => {
        const hp = Math.round((m.hp / Math.max(1, m.maxHp)) * 100);
        const hz = Math.round((m.hz / Math.max(1, m.maxHz)) * 100);
        return `
          <div class="sm-party-row">
            <span class="sm-party-name">${m.name.toUpperCase()}</span>
            <span class="sm-party-bars">
              <span class="vn-meter-lbl amber">HP</span>
              <span class="vn-seg-bar">${buildBars(hp, 'amber')}</span>
              <span class="vn-meter-lbl cyan">SIG</span>
              <span class="vn-seg-bar">${buildBars(hz, 'cyan')}</span>
            </span>
          </div>
        `;
      })
      .join('');
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.saves.tickOdometer(dt);
    this.oscPhase += dt;

    const track = this.audio.getCurrentTrack();
    const label = track ? track.title.split('(')[0]!.trim().toUpperCase() : 'CHANNEL 3';
    this.tapeEl.textContent = `NOW PLAYING: ${label}`;

    // Render live cyan oscilloscope
    const ctx = this.oscCanvasEl.getContext('2d');
    if (!ctx) return;
    const w = this.oscCanvasEl.width;
    const h = this.oscCanvasEl.height;
    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(54, 181, 204, 0.2)';
    ctx.fillRect(0, Math.floor(h / 2), w, 1);

    ctx.strokeStyle = '#36B5CC';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 3) {
      const t = x / w;
      const env = Math.sin(t * Math.PI);
      const amp =
        (Math.sin(t * 36 + this.oscPhase * 7.2) * 12 +
          Math.sin(t * 88 - this.oscPhase * 12) * 5) *
        env;
      const y = h / 2 + amp;
      if (x === 0) ctx.moveTo(x, Math.round(y));
      else ctx.lineTo(x, Math.round(y));
    }
    ctx.stroke();
  }
}
