import type { AudioManager } from '../audio/AudioManager';
import type { InputAction, InputManager } from '../engine/InputManager';

export type TouchControlsMode = 'auto' | 'on' | 'off';

const TOUCH_MODE_STORAGE_KEY = 'homebound_1995_touch_controls_mode_v1';
const DIR_ACTIONS: readonly InputAction[] = ['up', 'down', 'left', 'right'];

export interface TouchControlsOptions {
  appRoot: HTMLElement;
  container: HTMLElement;
  input: InputManager;
  audio: AudioManager;
  onLayoutChange?: () => void;
}

/**
 * HOMEBOUND (1995) — Multi-Touch Analog Cassette-Deck Mobile Controller
 *
 * Features:
 *  - Auto-shows on touch devices (`pointer: coarse` or first `touchstart`),
 *    auto-hides when a physical keyboard is used, and supports explicit
 *    `Auto / On / Off` mode (persisted safely with in-memory fallback).
 *  - Multi-touch safe (`pointerId` tracking):
 *      - Left: 4-way D-pad with smooth thumb-sliding across Up/Down/Left/Right
 *        (including diagonals) without lifting your thumb.
 *      - Right: `A` (Confirm / Interact / Battle Timing Hit) & `B` (Cancel / Sprint).
 *      - Top bar: compact `DECK` (Pause / Menu) and `FULL` (Fullscreen toggle).
 *  - Prevents iOS Safari double-tap zoom, long-press selection, and rubber-band scroll.
 *  - Immediately unlocks Web Audio (`AudioManager`, `SfxSynth`, `AmbienceEngine`)
 *    on the first touch anywhere on screen.
 */
export class TouchControls {
  private readonly appRoot: HTMLElement;
  private readonly container: HTMLElement;
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly onLayoutChange?: () => void;

  private mode: TouchControlsMode = 'auto';
  private coarsePointer = false;
  private seenTouch = false;
  private keyboardActive = false;
  private visible = false;

  // Individual pointerId tracking for rock-solid multi-touch
  private readonly dpadPointers = new Map<number, Set<InputAction>>();
  private readonly buttonPointers = new Map<number, { action: InputAction; el: HTMLElement }>();

  // DOM references
  private dpadEl: HTMLElement | null = null;
  private dpadPads = new Map<InputAction, HTMLElement>();
  private fullBtn: HTMLButtonElement | null = null;
  private readonly cleanupFns: Array<() => void> = [];

  constructor(options: TouchControlsOptions) {
    this.appRoot = options.appRoot;
    this.container = options.container;
    this.input = options.input;
    this.audio = options.audio;
    this.onLayoutChange = options.onLayoutChange;

    this.mode = this.loadPersistedMode();
    this.coarsePointer = this.detectCoarsePointer();

    this.buildDom();
    this.bindGlobalListeners();
    this.bindDpadListeners();
    this.bindButtonListeners();
    this.updateVisibility();
    this.syncFullscreenLabel();
  }

  private detectCoarsePointer(): boolean {
    if (typeof window === 'undefined') return false;
    const coarseMatch =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(hover: none) and (pointer: coarse)').matches);
    return coarseMatch || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  }

  private loadPersistedMode(): TouchControlsMode {
    try {
      const raw = window.localStorage.getItem(TOUCH_MODE_STORAGE_KEY);
      if (raw === 'auto' || raw === 'on' || raw === 'off') {
        return raw;
      }
    } catch {
      // Safe fallback when iframe blocks localStorage
    }
    return 'auto';
  }

  private persistMode(next: TouchControlsMode): void {
    try {
      window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, next);
    } catch {
      // Safe fallback in restricted iframes
    }
  }

  public getMode(): TouchControlsMode {
    return this.mode;
  }

  public setMode(next: TouchControlsMode): void {
    this.mode = next;
    this.persistMode(next);
    if (next === 'on') {
      this.keyboardActive = false;
    }
    this.updateVisibility();
  }

  public cycleMode(): TouchControlsMode {
    const order: readonly TouchControlsMode[] = ['auto', 'on', 'off'];
    const idx = order.indexOf(this.mode);
    const next = order[(idx + 1) % order.length] ?? 'auto';
    this.setMode(next);
    return next;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  private computeShouldShow(): boolean {
    if (this.mode === 'on') return true;
    if (this.mode === 'off') return false;
    if (this.keyboardActive) return false;
    return this.coarsePointer || this.seenTouch;
  }

  private updateVisibility(): void {
    const nextVisible = this.computeShouldShow();
    const changed = nextVisible !== this.visible;
    this.visible = nextVisible;

    this.appRoot.classList.toggle('touch-active', nextVisible);
    this.container.classList.toggle('visible', nextVisible);
    this.container.setAttribute('aria-hidden', nextVisible ? 'false' : 'true');

    if (!nextVisible) {
      this.releaseAllPointers();
    }

    if (changed) {
      this.onLayoutChange?.();
    }
  }

  private unlockAudioFromTouch(): void {
    this.audio.unlock();
    this.input.notifyUserGesture();
  }

  private buildDom(): void {
    this.container.innerHTML = `
      <div class="tc-topbar">
        <span class="tc-brand-tag" aria-hidden="true">CH-95 // DECK</span>
        <div class="tc-utility-group">
          <button type="button" class="tc-util-btn" data-touch-action="pause" aria-label="Pause Menu (Deck)">DECK</button>
          <button type="button" class="tc-util-btn" data-touch-util="fullscreen" aria-label="Toggle Fullscreen">FULL</button>
        </div>
      </div>
      <div class="tc-deck">
        <div class="tc-dpad-zone">
          <div class="tc-dpad" role="group" aria-label="Directional Pad">
            <div class="tc-dpad-pad tc-dpad-up" data-dpad-dir="up" aria-hidden="true">▲</div>
            <div class="tc-dpad-pad tc-dpad-left" data-dpad-dir="left" aria-hidden="true">◀</div>
            <div class="tc-dpad-center" aria-hidden="true"><span class="tc-pivot-led"></span></div>
            <div class="tc-dpad-pad tc-dpad-right" data-dpad-dir="right" aria-hidden="true">▶</div>
            <div class="tc-dpad-pad tc-dpad-down" data-dpad-dir="down" aria-hidden="true">▼</div>
          </div>
          <span class="tc-zone-label" aria-hidden="true">TUNE / MOVE</span>
        </div>
        <div class="tc-ab-zone">
          <div class="tc-ab-cluster" role="group" aria-label="Action Buttons">
            <button type="button" class="tc-action-btn tc-btn-b" data-touch-action="cancel" aria-label="B — Cancel or Sprint">
              <span class="tc-btn-letter">B</span>
              <span class="tc-btn-sub">RUN</span>
            </button>
            <button type="button" class="tc-action-btn tc-btn-a" data-touch-action="confirm" aria-label="A — Confirm or Strike">
              <span class="tc-btn-letter">A</span>
              <span class="tc-btn-sub">ACT</span>
            </button>
          </div>
          <span class="tc-zone-label" aria-hidden="true">PLAY / STOP</span>
        </div>
      </div>
    `;

    this.dpadEl = this.container.querySelector<HTMLElement>('.tc-dpad');
    this.fullBtn = this.container.querySelector<HTMLButtonElement>('[data-touch-util="fullscreen"]');
    this.dpadPads.clear();
    for (const dir of DIR_ACTIONS) {
      const pad = this.container.querySelector<HTMLElement>(`[data-dpad-dir="${dir}"]`);
      if (pad) this.dpadPads.set(dir, pad);
    }
  }

  private bindGlobalListeners(): void {
    // Immediate audio unlock + auto-show on first touch anywhere (iOS Safari compatible)
    const onGlobalTouchStart = (): void => {
      this.unlockAudioFromTouch();
      this.seenTouch = true;
      if (this.keyboardActive) {
        this.keyboardActive = false;
      }
      this.updateVisibility();
    };

    const onGlobalPointerDown = (e: PointerEvent): void => {
      this.unlockAudioFromTouch();
      if (e.pointerType === 'touch') {
        this.seenTouch = true;
        this.keyboardActive = false;
        this.updateVisibility();
      }
    };

    // Auto-hide touch controls when physical keyboard is used (in Auto mode)
    const onPhysicalKeyDown = (e: KeyboardEvent): void => {
      this.unlockAudioFromTouch();
      if (e.key && e.key !== 'Unidentified') {
        if (!this.keyboardActive) {
          this.keyboardActive = true;
          this.updateVisibility();
        }
      }
    };

    // Prevent accidental iOS Safari gesture/contextmenu/double-tap zoom on controls
    const preventControlGesture = (e: Event): void => {
      e.preventDefault();
    };

    const onBlurOrHide = (): void => {
      this.releaseAllPointers();
    };

    const onFullscreenChange = (): void => {
      this.syncFullscreenLabel();
      this.onLayoutChange?.();
    };

    const mediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;
    const onPointerMediaChange = (e: MediaQueryListEvent): void => {
      this.coarsePointer = e.matches || navigator.maxTouchPoints > 0;
      this.updateVisibility();
    };

    window.addEventListener('touchstart', onGlobalTouchStart, { passive: true });
    window.addEventListener('pointerdown', onGlobalPointerDown, { passive: true });
    window.addEventListener('keydown', onPhysicalKeyDown, { passive: true });
    window.addEventListener('blur', onBlurOrHide);
    document.addEventListener('visibilitychange', onBlurOrHide);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange as EventListener);
    this.container.addEventListener('contextmenu', preventControlGesture);
    this.container.addEventListener('touchmove', preventControlGesture, { passive: false });
    this.container.addEventListener('gesturestart', preventControlGesture);
    if (mediaQuery && mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', onPointerMediaChange);
    }

    this.cleanupFns.push(
      () => window.removeEventListener('touchstart', onGlobalTouchStart),
      () => window.removeEventListener('pointerdown', onGlobalPointerDown),
      () => window.removeEventListener('keydown', onPhysicalKeyDown),
      () => window.removeEventListener('blur', onBlurOrHide),
      () => document.removeEventListener('visibilitychange', onBlurOrHide),
      () => document.removeEventListener('fullscreenchange', onFullscreenChange),
      () => document.removeEventListener('webkitfullscreenchange', onFullscreenChange as EventListener),
      () => this.container.removeEventListener('contextmenu', preventControlGesture),
      () => this.container.removeEventListener('touchmove', preventControlGesture),
      () => this.container.removeEventListener('gesturestart', preventControlGesture),
      () => {
        if (mediaQuery && mediaQuery.removeEventListener) {
          mediaQuery.removeEventListener('change', onPointerMediaChange);
        }
      }
    );
  }

  private bindDpadListeners(): void {
    const dpad = this.dpadEl;
    if (!dpad) return;

    const computeDirs = (clientX: number, clientY: number): Set<InputAction> => {
      const rect = dpad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const deadzone = Math.max(8, rect.width * 0.11);
      const dirs = new Set<InputAction>();
      if (dist < deadzone) return dirs;

      const nx = dx / dist;
      const ny = dy / dist;
      // 0.38 cosine threshold allows smooth 4-way + comfortable diagonal thumb sliding
      if (ny < -0.38) dirs.add('up');
      if (ny > 0.38) dirs.add('down');
      if (nx < -0.38) dirs.add('left');
      if (nx > 0.38) dirs.add('right');
      return dirs;
    };

    const onPointerDown = (e: PointerEvent): void => {
      e.preventDefault();
      this.unlockAudioFromTouch();
      try {
        dpad.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
      this.dpadPointers.set(e.pointerId, computeDirs(e.clientX, e.clientY));
      this.recomputeVirtualActions();
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!this.dpadPointers.has(e.pointerId)) return;
      e.preventDefault();
      this.dpadPointers.set(e.pointerId, computeDirs(e.clientX, e.clientY));
      this.recomputeVirtualActions();
    };

    const onPointerUpOrCancel = (e: PointerEvent): void => {
      if (!this.dpadPointers.has(e.pointerId)) return;
      e.preventDefault();
      this.dpadPointers.delete(e.pointerId);
      this.recomputeVirtualActions();
    };

    // Prevent iOS Safari double-tap zoom / scroll on touchstart directly on the D-pad
    const onTouchStart = (e: TouchEvent): void => {
      e.preventDefault();
      this.unlockAudioFromTouch();
    };

    dpad.addEventListener('touchstart', onTouchStart, { passive: false });
    dpad.addEventListener('pointerdown', onPointerDown, { passive: false });
    dpad.addEventListener('pointermove', onPointerMove, { passive: false });
    dpad.addEventListener('pointerup', onPointerUpOrCancel, { passive: false });
    dpad.addEventListener('pointercancel', onPointerUpOrCancel, { passive: false });
    dpad.addEventListener('lostpointercapture', onPointerUpOrCancel);

    this.cleanupFns.push(
      () => dpad.removeEventListener('touchstart', onTouchStart),
      () => dpad.removeEventListener('pointerdown', onPointerDown),
      () => dpad.removeEventListener('pointermove', onPointerMove),
      () => dpad.removeEventListener('pointerup', onPointerUpOrCancel),
      () => dpad.removeEventListener('pointercancel', onPointerUpOrCancel),
      () => dpad.removeEventListener('lostpointercapture', onPointerUpOrCancel)
    );
  }

  private bindButtonListeners(): void {
    const actionButtons = this.container.querySelectorAll<HTMLElement>('[data-touch-action]');
    actionButtons.forEach((btn) => {
      const action = btn.dataset.touchAction as InputAction | undefined;
      if (!action) return;

      const onTouchStart = (e: TouchEvent): void => {
        e.preventDefault();
        this.unlockAudioFromTouch();
      };

      const onPointerDown = (e: PointerEvent): void => {
        e.preventDefault();
        this.unlockAudioFromTouch();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture unsupported
        }
        this.buttonPointers.set(e.pointerId, { action, el: btn });
        btn.classList.add('pressed');
        this.recomputeVirtualActions();
      };

      const onPointerEnd = (e: PointerEvent): void => {
        const entry = this.buttonPointers.get(e.pointerId);
        if (!entry) return;
        e.preventDefault();
        this.buttonPointers.delete(e.pointerId);
        // Only remove pressed visual if no other pointer is still holding this button
        const stillHeld = Array.from(this.buttonPointers.values()).some((b) => b.el === btn);
        if (!stillHeld) {
          btn.classList.remove('pressed');
        }
        this.recomputeVirtualActions();
      };

      btn.addEventListener('touchstart', onTouchStart, { passive: false });
      btn.addEventListener('pointerdown', onPointerDown, { passive: false });
      btn.addEventListener('pointerup', onPointerEnd, { passive: false });
      btn.addEventListener('pointercancel', onPointerEnd, { passive: false });
      btn.addEventListener('lostpointercapture', onPointerEnd);

      this.cleanupFns.push(
        () => btn.removeEventListener('touchstart', onTouchStart),
        () => btn.removeEventListener('pointerdown', onPointerDown),
        () => btn.removeEventListener('pointerup', onPointerEnd),
        () => btn.removeEventListener('pointercancel', onPointerEnd),
        () => btn.removeEventListener('lostpointercapture', onPointerEnd)
      );
    });

    // Fullscreen toggle utility button
    if (this.fullBtn) {
      const btn = this.fullBtn;
      const onTouchStart = (e: TouchEvent): void => {
        e.preventDefault();
        this.unlockAudioFromTouch();
      };
      const onPointerDown = (e: PointerEvent): void => {
        e.preventDefault();
        this.unlockAudioFromTouch();
        btn.classList.add('pressed');
        void this.toggleFullscreen();
      };
      const onPointerUp = (): void => {
        btn.classList.remove('pressed');
      };

      btn.addEventListener('touchstart', onTouchStart, { passive: false });
      btn.addEventListener('pointerdown', onPointerDown, { passive: false });
      btn.addEventListener('pointerup', onPointerUp);
      btn.addEventListener('pointercancel', onPointerUp);

      this.cleanupFns.push(
        () => btn.removeEventListener('touchstart', onTouchStart),
        () => btn.removeEventListener('pointerdown', onPointerDown),
        () => btn.removeEventListener('pointerup', onPointerUp),
        () => btn.removeEventListener('pointercancel', onPointerUp)
      );
    }
  }

  private async toggleFullscreen(): Promise<void> {
    this.audio.playSfx('light_switch');
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    try {
      const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (isFs) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else {
        if (root.requestFullscreen) await root.requestFullscreen();
        else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      }
    } catch {
      // Fullscreen may be unsupported (e.g., iOS Safari non-PWA); fail silently
    } finally {
      this.syncFullscreenLabel();
      this.onLayoutChange?.();
    }
  }

  private syncFullscreenLabel(): void {
    if (!this.fullBtn) return;
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    this.fullBtn.textContent = isFs ? 'EXIT' : 'FULL';
    this.fullBtn.classList.toggle('active-toggle', isFs);
  }

  private recomputeVirtualActions(): void {
    const active = new Set<InputAction>();
    for (const dirs of this.dpadPointers.values()) {
      for (const dir of dirs) active.add(dir);
    }
    for (const entry of this.buttonPointers.values()) {
      active.add(entry.action);
    }

    const allActions: readonly InputAction[] = [
      'up',
      'down',
      'left',
      'right',
      'confirm',
      'cancel',
      'pause',
    ];
    for (const action of allActions) {
      this.input.setVirtualAction(action, active.has(action));
    }

    // Update D-pad visual highlight for active directions
    for (const dir of DIR_ACTIONS) {
      const pad = this.dpadPads.get(dir);
      if (pad) {
        pad.classList.toggle('pressed', active.has(dir));
      }
    }
    if (this.dpadEl) {
      const anyDir = DIR_ACTIONS.some((d) => active.has(d));
      this.dpadEl.classList.toggle('engaged', anyDir);
    }
  }

  private releaseAllPointers(): void {
    this.dpadPointers.clear();
    for (const entry of this.buttonPointers.values()) {
      entry.el.classList.remove('pressed');
    }
    this.buttonPointers.clear();
    for (const pad of this.dpadPads.values()) {
      pad.classList.remove('pressed');
    }
    this.dpadEl?.classList.remove('engaged');
    this.input.clearVirtualActions();
  }

  public destroy(): void {
    this.releaseAllPointers();
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns.length = 0;
  }
}
