import { AudioManager } from '../audio/AudioManager';
import { resolveVnAssetUrl } from '../engine/AssetUrl';

const TITLE_LINE_1 = 'OCTOBER 14, 1995 // 6:42 PM';
const TITLE_LINE_2 = 'OAKHAVEN, NEW YORK';

const INTRO_BEATS: readonly { text: string; sfx?: 'walkie_squelch_in' | 'ui_cursor' }[] = [
  {
    text: 'Autumn rain hammers the living room glass. Outside, sycamore branches scrape against the eaves.',
  },
  {
    text: 'Down the hall, Mom is wrapping cold green beans beside the steady 60Hz hum of the Admiral fridge.',
  },
  {
    sfx: 'walkie_squelch_in',
    text: 'Then Channel 3 snaps from white snow into a low, impossible hum—vibrating straight through the floorboards.',
  },
  {
    text: '89.4 MHz. Rolling in through the storm from Sycamore Creek. On the coffee table, your walkie-talkie blinks awake.',
  },
];

/**
 * Cinematic Cold-Open Intro Sequence (`src/ui/ColdOpenIntro.ts`)
 *
 * Plays on New Game before handing over first-person control:
 * 1. Black #060608 title card + Rain & 60Hz hum + monospace typewriter stamp:
 *    OCTOBER 14, 1995 // 6:42 PM / OAKHAVEN, NEW YORK
 * 2. Full-bleed `scene_oak_01_living_room.jpg` with slow Ken Burns pan/zoom + live 1-bit rain canvas
 *    + Prologue OST swell + 4 atmospheric lines
 * 3. Horizontal CRT-static wipe dissolving seamlessly into live 3D Mercer House 1F
 * 4. Tiny unobtrusive [SKIP] button in the bottom-right corner
 */
export class ColdOpenIntro {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;

  private active = false;
  private phase: 'idle' | 'title_card' | 'establishing' | 'wipe' = 'idle';
  private elapsed = 0;
  private beatIdx = 0;
  private shownChars = 0;
  private charAccum = 0;
  private onFinishCb: (() => void) | null = null;

  // DOM refs
  private shellEl!: HTMLElement;
  private titleStageEl!: HTMLElement;
  private stamp1El!: HTMLElement;
  private stamp2El!: HTMLElement;
  private titleHintEl!: HTMLElement;
  private sceneStageEl!: HTMLElement;
  private sceneImgEl!: HTMLImageElement;
  private rainCanvasEl!: HTMLCanvasElement;
  private captionTextEl!: HTMLElement;
  private captionHintEl!: HTMLElement;
  private wipeEl!: HTMLElement;

  constructor(container: HTMLElement, audio: AudioManager) {
    this.root = container;
    this.audio = audio;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="cold-open-shell" data-role="co-shell">
        <!-- Phase 1: Black Monospace Title Card -->
        <div class="cold-open-title-stage" data-role="co-title-stage">
          <div class="cold-open-stamp-1" data-role="co-stamp-1"></div>
          <div class="cold-open-stamp-2" data-role="co-stamp-2"></div>
          <div class="cold-open-continue hidden" data-role="co-title-hint">TAP / [SPACE] ▶</div>
        </div>

        <!-- Phase 2: Full-Bleed Establishing Scene + Slow Zoom/Pan + Live 1-Bit Rain -->
        <div class="cold-open-scene-stage hidden" data-role="co-scene-stage">
          <div class="cold-open-art-wrap">
            <img class="cold-open-art" data-role="co-art" alt="Mercer House Living Room — October 14, 1995" />
          </div>
          <canvas class="cold-open-rain" data-role="co-rain" width="360" height="202" aria-hidden="true"></canvas>
          <div class="cold-open-caption-box">
            <div class="cold-open-caption-text" data-role="co-caption"></div>
            <div class="cold-open-caption-foot" data-role="co-caption-hint">TAP / [SPACE] ▶</div>
          </div>
        </div>

        <!-- Phase 3: Brief Horizontal CRT Static Wipe -->
        <div class="cold-open-crt-wipe hidden" data-role="co-wipe" aria-hidden="true"></div>

        <!-- Subtle Scanlines + Unobtrusive Bottom-Right [SKIP] -->
        <div class="smt-scanlines" aria-hidden="true"></div>
        <button type="button" class="cold-open-skip" data-action="skip">[SKIP]</button>
      </div>
    `;

    this.shellEl = this.root.querySelector('[data-role="co-shell"]')!;
    this.titleStageEl = this.root.querySelector('[data-role="co-title-stage"]')!;
    this.stamp1El = this.root.querySelector('[data-role="co-stamp-1"]')!;
    this.stamp2El = this.root.querySelector('[data-role="co-stamp-2"]')!;
    this.titleHintEl = this.root.querySelector('[data-role="co-title-hint"]')!;
    this.sceneStageEl = this.root.querySelector('[data-role="co-scene-stage"]')!;
    this.sceneImgEl = this.root.querySelector('[data-role="co-art"]')!;
    this.rainCanvasEl = this.root.querySelector('[data-role="co-rain"]')!;
    this.captionTextEl = this.root.querySelector('[data-role="co-caption"]')!;
    this.captionHintEl = this.root.querySelector('[data-role="co-caption-hint"]')!;
    this.wipeEl = this.root.querySelector('[data-role="co-wipe"]')!;

    this.root.querySelector('[data-action="skip"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.playSfx('ui_cancel');
      this.triggerWipeAndFinish();
    });

    this.shellEl.addEventListener('click', (e) => {
      if (!this.active) return;
      if ((e.target as HTMLElement)?.closest('[data-action="skip"]')) return;
      this.handleAdvance();
    });
  }

  public isOpen(): boolean {
    return this.active;
  }

  public start(onFinish: () => void): void {
    this.active = true;
    this.phase = 'title_card';
    this.elapsed = 0;
    this.beatIdx = 0;
    this.shownChars = 0;
    this.charAccum = 0;
    this.onFinishCb = onFinish;

    this.root.classList.add('open');
    this.titleStageEl.classList.remove('hidden', 'fade-out');
    this.sceneStageEl.classList.add('hidden');
    this.wipeEl.classList.add('hidden');
    this.titleHintEl.classList.add('hidden');
    this.stamp1El.textContent = '';
    this.stamp2El.textContent = '';

    // Preload establishing living room scene cleanly via resolveVnAssetUrl
    this.sceneImgEl.src = resolveVnAssetUrl('scene_oak_01_living_room.jpg');

    // Start moody indoor rain & 60Hz house hum immediately
    this.audio.stopTrack(0.35);
    this.audio.setAmbience('AMB_RAIN_INDOOR', 1.2);
  }

  private enterEstablishingPhase(): void {
    this.phase = 'establishing';
    this.beatIdx = 0;
    this.shownChars = 0;
    this.charAccum = 0;

    this.titleStageEl.classList.add('hidden');
    this.sceneStageEl.classList.remove('hidden');
    this.sceneImgEl.classList.remove('pan-active');
    void this.sceneImgEl.offsetWidth;
    this.sceneImgEl.classList.add('pan-active');

    // Swell the Prologue track via AudioManager
    void this.audio.playCue('OAK_01_02_KITCHEN_LIVING');
    this.startCurrentBeat();
  }

  private startCurrentBeat(): void {
    const beat = INTRO_BEATS[this.beatIdx];
    if (!beat) {
      this.triggerWipeAndFinish();
      return;
    }
    this.shownChars = 0;
    this.charAccum = 0;
    this.captionTextEl.textContent = '';
    this.captionHintEl.classList.add('dim');
    if (beat.sfx) this.audio.playSfx(beat.sfx);
  }

  private triggerWipeAndFinish(): void {
    if (this.phase === 'wipe') return;
    this.phase = 'wipe';
    this.audio.playSfx('walkie_squelch_in');
    this.wipeEl.classList.remove('hidden');

    const cb = this.onFinishCb;
    this.onFinishCb = null;

    // Brief horizontal CRT-static wipe (300ms) dissolving directly into live 3D Mercer House 1F!
    window.setTimeout(() => {
      cb?.();
      window.setTimeout(() => {
        this.close();
      }, 150);
    }, 260);
  }

  public close(): void {
    this.active = false;
    this.phase = 'idle';
    this.root.classList.remove('open');
    this.wipeEl.classList.add('hidden');
  }

  public handleAdvance(): void {
    if (!this.active || this.phase === 'wipe') return;
    this.audio.unlock();

    if (this.phase === 'title_card') {
      const totalTitleChars = TITLE_LINE_1.length + TITLE_LINE_2.length;
      if (this.shownChars < totalTitleChars) {
        this.shownChars = totalTitleChars;
        this.stamp1El.textContent = TITLE_LINE_1;
        this.stamp2El.textContent = TITLE_LINE_2;
        this.titleHintEl.classList.remove('hidden');
        return;
      }
      this.audio.playSfx('ui_cursor');
      this.enterEstablishingPhase();
      return;
    }

    if (this.phase === 'establishing') {
      const beat = INTRO_BEATS[this.beatIdx];
      if (!beat) {
        this.triggerWipeAndFinish();
        return;
      }
      if (this.shownChars < beat.text.length) {
        this.shownChars = beat.text.length;
        this.captionTextEl.textContent = beat.text;
        this.captionHintEl.classList.remove('dim');
        return;
      }
      this.audio.playSfx('ui_cursor');
      this.beatIdx++;
      if (this.beatIdx >= INTRO_BEATS.length) {
        this.triggerWipeAndFinish();
      } else {
        this.startCurrentBeat();
      }
    }
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;

    if (this.phase === 'title_card') {
      const total = TITLE_LINE_1.length + TITLE_LINE_2.length;
      if (this.shownChars < total) {
        this.charAccum += dt * 28;
        while (this.charAccum >= 1 && this.shownChars < total) {
          this.charAccum -= 1;
          this.shownChars++;
          if (this.shownChars % 2 === 1) {
            this.audio.sfx.playVoiceBlip('narrator');
          }
        }
        const n1 = Math.min(TITLE_LINE_1.length, this.shownChars);
        const n2 = Math.max(0, this.shownChars - TITLE_LINE_1.length);
        this.stamp1El.textContent = TITLE_LINE_1.slice(0, n1);
        this.stamp2El.textContent = TITLE_LINE_2.slice(0, n2);
        if (this.shownChars >= total) {
          this.titleHintEl.classList.remove('hidden');
        }
      }
      return;
    }

    if (this.phase === 'establishing') {
      const beat = INTRO_BEATS[this.beatIdx];
      if (beat && this.shownChars < beat.text.length) {
        this.charAccum += dt * 48;
        while (this.charAccum >= 1 && this.shownChars < beat.text.length) {
          this.charAccum -= 1;
          this.shownChars++;
          const ch = beat.text[this.shownChars - 1] ?? '';
          if (this.shownChars % 3 === 1 && /[a-zA-Z0-9]/.test(ch)) {
            this.audio.sfx.playVoiceBlip('narrator');
          }
        }
        this.captionTextEl.textContent = beat.text.slice(0, this.shownChars);
        if (this.shownChars >= beat.text.length) {
          this.captionHintEl.classList.remove('dim');
        }
      }
      this.renderRainOverlay();
    }
  }

  private renderRainOverlay(): void {
    const ctx = this.rainCanvasEl.getContext('2d');
    if (!ctx) return;
    const W = this.rainCanvasEl.width;
    const H = this.rainCanvasEl.height;
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(242, 240, 230, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const t = this.elapsed * 210;
    for (let i = 0; i < 42; i++) {
      const x = ((i * 59 + t * 0.4) % (W + 24)) - 12;
      const y = (i * 37 + t) % (H + 24) - 12;
      ctx.moveTo(Math.round(x), Math.round(y));
      ctx.lineTo(Math.round(x - 4), Math.round(y + 11));
    }
    ctx.stroke();
  }
}
