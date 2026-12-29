import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './Palette';

export type InputAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'cancel'
  | 'pause';

export interface PointerState {
  x: number;
  y: number;
  inside: boolean;
  clicked: boolean;
  moved: boolean;
}

const KEY_BINDINGS: Record<InputAction, readonly string[]> = {
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  confirm: ['KeyZ', 'Enter'],
  cancel: ['KeyX', 'ShiftLeft', 'ShiftRight'],
  pause: ['KeyC', 'Escape'],
};

const ALL_ACTIONS: readonly InputAction[] = [
  'up',
  'down',
  'left',
  'right',
  'confirm',
  'cancel',
  'pause',
];

const PREVENT_DEFAULT_CODES = new Set<string>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

/**
 * Unified keyboard, gamepad, touch D-pad, and canvas pointer input manager.
 *
 * Controls:
 *  - Arrow keys / WASD : Move / Navigate
 *  - Z / Enter         : Confirm
 *  - X / Shift         : Cancel / Run
 *  - C / Escape        : Pause / Eject
 */
export class InputManager {
  private readonly rawKeys = new Set<string>();
  private readonly prevRawKeys = new Set<string>();
  private readonly currentRawKeys = new Set<string>();
  private readonly touchActions = new Set<InputAction>();

  private readonly currentDown = new Set<InputAction>();
  private readonly prevDown = new Set<InputAction>();
  private readonly holdDuration = new Map<InputAction, number>();
  private readonly repeatFired = new Set<InputAction>();

  private rawAnyPressed = false;
  private frameAnyPressed = false;

  private readonly canvas: HTMLCanvasElement;
  private pointerX = -1;
  private pointerY = -1;
  private pointerInside = false;
  private pendingClick = false;
  private pendingMove = false;
  private framePointer: PointerState = {
    x: -1,
    y: -1,
    inside: false,
    clicked: false,
    moved: false,
  };

  private readonly onFirstGestureCallbacks: Array<() => void> = [];
  private gestureUnlocked = false;
  private readonly cleanupFns: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    for (const action of ALL_ACTIONS) {
      this.holdDuration.set(action, 0);
    }
    this.bindEvents();
  }

  public onFirstUserGesture(cb: () => void): void {
    if (this.gestureUnlocked) {
      cb();
      return;
    }
    this.onFirstGestureCallbacks.push(cb);
  }

  private fireFirstGesture(): void {
    if (this.gestureUnlocked) return;
    this.gestureUnlocked = true;
    for (const cb of this.onFirstGestureCallbacks) {
      cb();
    }
    this.onFirstGestureCallbacks.length = 0;
  }

  private bindEvents(): void {
    const onKeyDown = (e: KeyboardEvent): void => {
      this.fireFirstGesture();
      if (PREVENT_DEFAULT_CODES.has(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        this.rawAnyPressed = true;
      }
      this.rawKeys.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      this.rawKeys.delete(e.code);
    };

    const onBlur = (): void => {
      this.rawKeys.clear();
      this.touchActions.clear();
    };

    const mapPointer = (clientX: number, clientY: number): { x: number; y: number } => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: -1, y: -1 };
      }
      const x = Math.floor(((clientX - rect.left) / rect.width) * VIRTUAL_WIDTH);
      const y = Math.floor(((clientY - rect.top) / rect.height) * VIRTUAL_HEIGHT);
      return { x, y };
    };

    const onPointerMove = (e: PointerEvent): void => {
      const pos = mapPointer(e.clientX, e.clientY);
      this.pointerX = pos.x;
      this.pointerY = pos.y;
      this.pointerInside =
        pos.x >= 0 && pos.x < VIRTUAL_WIDTH && pos.y >= 0 && pos.y < VIRTUAL_HEIGHT;
      this.pendingMove = true;
    };

    const onPointerDown = (e: PointerEvent): void => {
      this.fireFirstGesture();
      this.canvas.focus({ preventScroll: true });
      const pos = mapPointer(e.clientX, e.clientY);
      this.pointerX = pos.x;
      this.pointerY = pos.y;
      this.pointerInside =
        pos.x >= 0 && pos.x < VIRTUAL_WIDTH && pos.y >= 0 && pos.y < VIRTUAL_HEIGHT;
      this.pendingClick = true;
      this.rawAnyPressed = true;
    };

    const onPointerLeave = (): void => {
      this.pointerInside = false;
    };

    const onTouchStartGlobal = (): void => {
      this.fireFirstGesture();
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('touchstart', onTouchStartGlobal, { passive: true });
    this.canvas.addEventListener('pointermove', onPointerMove);
    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointerleave', onPointerLeave);

    this.cleanupFns.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
      () => window.removeEventListener('touchstart', onTouchStartGlobal),
      () => this.canvas.removeEventListener('pointermove', onPointerMove),
      () => this.canvas.removeEventListener('pointerdown', onPointerDown),
      () => this.canvas.removeEventListener('pointerleave', onPointerLeave)
    );
  }

  /**
   * Explicitly trigger first-gesture unlock (used by TouchControls on iOS Safari).
   */
  public notifyUserGesture(): void {
    this.fireFirstGesture();
  }

  /**
   * Set or clear a virtual input action (driven by multi-touch TouchControls).
   */
  public setVirtualAction(action: InputAction, pressed: boolean): void {
    if (pressed) {
      if (!this.touchActions.has(action)) {
        this.rawAnyPressed = true;
      }
      this.touchActions.add(action);
    } else {
      this.touchActions.delete(action);
    }
  }

  public clearVirtualActions(): void {
    this.touchActions.clear();
  }

  public attachTouchControls(root: HTMLElement | null): void {
    if (!root) return;
    const buttons = root.querySelectorAll<HTMLButtonElement>('[data-action]');
    buttons.forEach((btn) => {
      const action = btn.dataset.action as InputAction | undefined;
      if (!action || !ALL_ACTIONS.includes(action)) return;

      const press = (e: Event): void => {
        e.preventDefault();
        this.fireFirstGesture();
        this.setVirtualAction(action, true);
        btn.classList.add('pressed');
      };

      const release = (e: Event): void => {
        e.preventDefault();
        this.setVirtualAction(action, false);
        btn.classList.remove('pressed');
      };

      btn.addEventListener('pointerdown', press);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);

      this.cleanupFns.push(
        () => btn.removeEventListener('pointerdown', press),
        () => btn.removeEventListener('pointerup', release),
        () => btn.removeEventListener('pointercancel', release),
        () => btn.removeEventListener('pointerleave', release)
      );
    });
  }

  private pollGamepad(): Set<InputAction> {
    const active = new Set<InputAction>();
    if (typeof navigator === 'undefined' || !navigator.getGamepads) {
      return active;
    }
    const pads = navigator.getGamepads();
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const deadzone = 0.45;
      const axisX = pad.axes[0] ?? 0;
      const axisY = pad.axes[1] ?? 0;

      if (axisY < -deadzone || pad.buttons[12]?.pressed) active.add('up');
      if (axisY > deadzone || pad.buttons[13]?.pressed) active.add('down');
      if (axisX < -deadzone || pad.buttons[14]?.pressed) active.add('left');
      if (axisX > deadzone || pad.buttons[15]?.pressed) active.add('right');
      if (pad.buttons[0]?.pressed) active.add('confirm');
      if (pad.buttons[1]?.pressed) active.add('cancel');
      if (pad.buttons[9]?.pressed || pad.buttons[2]?.pressed) active.add('pause');
    }
    return active;
  }

  /**
   * Snapshot current input state once per frame before scene update().
   */
  public update(dt: number): void {
    this.prevDown.clear();
    for (const a of this.currentDown) {
      this.prevDown.add(a);
    }
    this.currentDown.clear();
    this.repeatFired.clear();

    const gamepadActions = this.pollGamepad();

    for (const action of ALL_ACTIONS) {
      const keyboardDown = KEY_BINDINGS[action].some((code) => this.rawKeys.has(code));
      const down = keyboardDown || this.touchActions.has(action) || gamepadActions.has(action);
      if (down) {
        this.currentDown.add(action);
        const prevDur = this.holdDuration.get(action) ?? 0;
        const nextDur = prevDur + dt;
        this.holdDuration.set(action, nextDur);

        const initialDelay = 0.28;
        const repeatStep = 0.085;
        if (!this.prevDown.has(action)) {
          this.repeatFired.add(action);
        } else if (nextDur >= initialDelay) {
          const prevBucket = Math.floor((prevDur - initialDelay) / repeatStep);
          const nextBucket = Math.floor((nextDur - initialDelay) / repeatStep);
          if (nextBucket > prevBucket) {
            this.repeatFired.add(action);
          }
        }
      } else {
        this.holdDuration.set(action, 0);
      }
    }

    this.prevRawKeys.clear();
    for (const code of this.currentRawKeys) {
      this.prevRawKeys.add(code);
    }
    this.currentRawKeys.clear();
    for (const code of this.rawKeys) {
      this.currentRawKeys.add(code);
    }

    this.frameAnyPressed = this.rawAnyPressed;
    this.rawAnyPressed = false;

    this.framePointer = {
      x: this.pointerX,
      y: this.pointerY,
      inside: this.pointerInside,
      clicked: this.pendingClick,
      moved: this.pendingMove,
    };
    this.pendingClick = false;
    this.pendingMove = false;
  }

  public isCodeJustPressed(code: string): boolean {
    return this.currentRawKeys.has(code) && !this.prevRawKeys.has(code);
  }

  public isDown(action: InputAction): boolean {
    return this.currentDown.has(action);
  }

  public isJustPressed(action: InputAction): boolean {
    return this.currentDown.has(action) && !this.prevDown.has(action);
  }

  public isJustReleased(action: InputAction): boolean {
    return !this.currentDown.has(action) && this.prevDown.has(action);
  }

  public isRepeated(action: InputAction): boolean {
    return this.repeatFired.has(action);
  }

  public anyInputJustPressed(): boolean {
    return this.frameAnyPressed;
  }

  public getPointer(): Readonly<PointerState> {
    return this.framePointer;
  }

  public destroy(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns.length = 0;
  }
}
