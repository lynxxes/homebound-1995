import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import {
  FONT_UI,
  PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  drawCassetteIcon,
  drawPixelText,
  drawScrew,
} from '../engine/Palette';
import { SpriteCache } from '../engine/SpriteCache';
import type { DialogueChoice, DialogueStep } from '../world/MapTypes';

export interface DialogueCallbacks {
  onApplyStepEffects: (step: DialogueStep) => void;
  onChoiceSelected: (choice: DialogueChoice) => void;
  onComplete: () => void;
}

/**
 * Overworld HUD & 1995 Cassette-Shell Dialogue Box matching
 * `28_UI_Overworld_Dialogue_and_HUD.jpg`:
 *  - Top-left: `LOC // <LOCATION>` with radio tower icon & cyan accent trim
 *  - Top-center: `[TAPE ACQUIRED: ...]` / `[ITEM ACQUIRED: ...]` cassette toast
 *  - Top-right: Quarters counter `045 ¢`
 *  - Bottom: Portrait + notched speaker tab + typewriter dialogue with voice blips
 *  - Portrait-free `[INSPECT]` box with cyan header tab
 *  - Floating branching `[CHOICE]` popup box
 */
export class DialogueBox {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly sprites: SpriteCache;

  private steps: DialogueStep[] = [];
  private stepIndex = 0;
  private callbacks: DialogueCallbacks | null = null;
  private active = false;

  // Typewriter state
  private charIndex = 0;
  private charTimer = 0;
  private readonly charsPerSec = 46;
  private blipCounter = 0;
  private elapsed = 0;

  // Choice popup state
  private choiceIndex = 0;

  // Top toast state (`[TAPE ACQUIRED: ...]`)
  private toastText = '';
  private toastTimer = 0;
  private toastAccent: 'amber' | 'cyan' = 'amber';

  constructor(input: InputManager, audio: AudioManager, sprites: SpriteCache) {
    this.input = input;
    this.audio = audio;
    this.sprites = sprites;
  }

  public isActive(): boolean {
    return this.active;
  }

  public showToast(text: string, accent: 'amber' | 'cyan' = 'amber', duration = 3.4): void {
    this.toastText = text;
    this.toastAccent = accent;
    this.toastTimer = duration;
  }

  public open(steps: DialogueStep[], callbacks: DialogueCallbacks): void {
    if (steps.length === 0) {
      callbacks.onComplete();
      return;
    }
    this.steps = steps;
    this.stepIndex = 0;
    this.callbacks = callbacks;
    this.active = true;
    this.audio.setDialogueDucking(true);
    this.beginStep();
  }

  public close(): void {
    this.active = false;
    this.steps = [];
    this.callbacks = null;
    this.audio.setDialogueDucking(false);
  }

  private getCurrentStep(): DialogueStep | undefined {
    return this.steps[this.stepIndex];
  }

  private beginStep(): void {
    this.charIndex = 0;
    this.charTimer = 0;
    this.blipCounter = 0;
    this.choiceIndex = 0;

    const step = this.getCurrentStep();
    if (!step) return;

    if (step.sfx) {
      if (step.sfx === 'clunk') this.audio.sfx.playCassetteClunk();
      else if (step.sfx === 'static') this.audio.sfx.playStaticBurst(0.14);
      else if (step.sfx === 'confirm') this.audio.playSfx('ui_confirm');
      else if (step.sfx === 'ping') this.audio.playSfx('enemy_telegraph');
      else if (step.sfx === 'rewind') this.audio.sfx.playTapeRewind();
      else this.audio.playSfx(step.sfx);
    }

    this.callbacks?.onApplyStepEffects(step);
  }

  public update(dt: number): void {
    this.elapsed += dt;
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
    }

    if (!this.active) return;
    const step = this.getCurrentStep();
    if (!step) {
      this.finishAll();
      return;
    }

    const totalChars = step.text.length;
    const finishedTyping = this.charIndex >= totalChars;

    if (!finishedTyping) {
      this.charTimer += dt * this.charsPerSec;
      while (this.charTimer >= 1 && this.charIndex < totalChars) {
        this.charTimer -= 1;
        const ch = step.text[this.charIndex] ?? '';
        this.charIndex++;
        // Trigger character/syllable voice blips only on letters/digits (skipping spaces & punctuation)
        if (/[A-Za-z0-9]/.test(ch)) {
          this.blipCounter++;
          if (this.blipCounter % 2 === 1) {
            const isStaticLine =
              step.voice === 'static' ||
              step.speaker?.toUpperCase() === 'STATIC' ||
              step.text.trimStart().startsWith('[STATIC]');
            if (isStaticLine) {
              this.audio.playSfx('voice_static');
            } else if (step.inspect || !step.speaker) {
              this.audio.playSfx('voice_narrator');
            } else {
              this.audio.sfx.playVoiceBlip(step.voice ?? 'sam');
            }
          }
        }
      }

      // Pressing confirm or cancel while typing skips straight to full line
      if (this.input.isJustPressed('confirm') || this.input.isJustPressed('cancel')) {
        this.charIndex = totalChars;
      }
      return;
    }

    // Line finished typing — handle choices if present
    if (step.choices && step.choices.length > 0) {
      if (this.input.isRepeated('up')) {
        this.choiceIndex = (this.choiceIndex + step.choices.length - 1) % step.choices.length;
        this.audio.playSfx('ui_cursor', { pitch: 1.06 });
      } else if (this.input.isRepeated('down')) {
        this.choiceIndex = (this.choiceIndex + 1) % step.choices.length;
        this.audio.playSfx('ui_cursor', { pitch: 0.95 });
      } else if (this.input.isJustPressed('confirm')) {
        const picked = step.choices[this.choiceIndex];
        this.audio.playSfx('ui_confirm');
        const cb = this.callbacks;
        if (picked && cb) {
          // If choice branches to another event, modal, or battle, close dialogue first and delegate cleanly
          if (picked.nextEventId || picked.openModal || picked.startBattle) {
            this.active = false;
            this.steps = [];
            this.callbacks = null;
            this.audio.setDialogueDucking(false);
            cb.onChoiceSelected(picked);
            return;
          }
          cb.onChoiceSelected(picked);
          this.advanceStep();
        }
      } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
        this.audio.playSfx('ui_cancel');
        this.finishAll();
      }
      return;
    }

    // Standard advance on confirm/cancel
    if (this.input.isJustPressed('confirm') || this.input.isJustPressed('cancel')) {
      this.audio.playSfx('ui_cursor', { pitch: 1.1 });
      this.advanceStep();
    }
  }

  private advanceStep(): void {
    this.stepIndex++;
    if (this.stepIndex >= this.steps.length) {
      this.finishAll();
    } else {
      this.beginStep();
    }
  }

  private finishAll(): void {
    const cb = this.callbacks;
    this.active = false;
    this.steps = [];
    this.callbacks = null;
    this.audio.setDialogueDucking(false);
    cb?.onComplete();
  }

  // ============================================================================
  // RENDERING: TOP OVERWORLD HUD (Sheet 28 Section 01)
  // ============================================================================

  public renderHud(
    ctx: CanvasRenderingContext2D,
    locationLabel: string,
    quarters: number,
    showControlsHint = true,
    touchControlsVisible = false
  ): void {
    // 1. Top-left Location Capsule (`LOC // OAKHAVEN`)
    const locText = `LOC // ${locationLabel.toUpperCase()}`;
    ctx.font = `8px ${FONT_UI}`;
    const locW = Math.min(204, Math.ceil(ctx.measureText(locText).width) + 32);
    const hudY = 6;
    const hudH = 18;
    this.drawHudCapsule(ctx, 6, hudY, locW, hudH, true);

    // Mini pixel radio tower icon inside left capsule
    const tx = 14;
    const ty = hudY + 4;
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(tx + 2, ty + 1, 1, 9);
    ctx.fillRect(tx + 1, ty + 5, 3, 1);
    ctx.fillRect(tx, ty + 8, 5, 1);
    ctx.fillStyle = PALETTE.CYAN;
    ctx.fillRect(tx, ty + 1, 1, 3);
    ctx.fillRect(tx + 4, ty + 1, 1, 3);
    ctx.fillRect(tx + 2, ty, 1, 1);

    drawPixelText(ctx, locText, 24, hudY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
    });

    // 2. Quarters Capsule (`045 ¢`)
    // When mobile touch controls are visible, dock Quarters neatly beside LOC on the left
    // so the top-right mobile DECK / FULL touch buttons have zero overlap.
    const coinText = `${String(Math.max(0, quarters)).padStart(3, '0')} ¢`;
    const coinW = 58;
    const coinX = touchControlsVisible ? Math.min(VIRTUAL_WIDTH - coinW - 140, 6 + locW + 6) : VIRTUAL_WIDTH - coinW - 6;
    this.drawHudCapsule(ctx, coinX, hudY, coinW, hudH, false);

    // Mini silver quarter icon
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(coinX + 7, hudY + 5, 6, 8);
    ctx.fillRect(coinX + 6, hudY + 6, 8, 6);
    ctx.fillStyle = PALETTE.MID_GRAY;
    ctx.fillRect(coinX + 8, hudY + 6, 4, 6);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(coinX + 8, hudY + 6, 2, 2);

    drawPixelText(ctx, coinText, coinX + coinW - 7, hudY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
      align: 'right',
    });

    // 3. Top-center `[TAPE ACQUIRED: ...]` / `[ITEM ACQUIRED: ...]` Toast
    if (this.toastTimer > 0 && this.toastText) {
      const slideIn = Math.min(1, (3.4 - this.toastTimer) * 7);
      const fadeOut = Math.min(1, this.toastTimer * 2.5);
      const alpha = Math.max(0, Math.min(1, slideIn * fadeOut));
      ctx.save();
      ctx.globalAlpha = alpha;

      const label = `[${this.toastText.toUpperCase()}]`;
      ctx.font = `8px ${FONT_UI}`;
      const tw = Math.min(280, Math.ceil(ctx.measureText(label).width) + 34);
      const txBox = Math.floor((VIRTUAL_WIDTH - tw) / 2);
      const tyBox = Math.round(28 - (1 - slideIn) * 8);

      this.drawHudCapsule(ctx, txBox, tyBox, tw, 20, false);
      drawCassetteIcon(
        ctx,
        txBox + 6,
        tyBox + 3,
        this.toastAccent === 'amber' ? PALETTE.AMBER : PALETTE.CYAN
      );
      drawPixelText(ctx, label, txBox + 30, tyBox + 6, {
        font: FONT_UI,
        size: 8,
        color: this.toastAccent === 'amber' ? PALETTE.AMBER : PALETTE.CYAN,
      });

      ctx.restore();
    }

    // Subtle bottom-right keyboard control badge (automatically hidden whenever touch controls are active!)
    if (showControlsHint && !touchControlsVisible && !this.active) {
      ctx.fillStyle = 'rgba(6, 6, 8, 0.82)';
      ctx.fillRect(VIRTUAL_WIDTH - 166, VIRTUAL_HEIGHT - 14, 162, 11);
      drawPixelText(ctx, '[Z] TALK/CHECK   [C] MENU', VIRTUAL_WIDTH - 8, VIRTUAL_HEIGHT - 12, {
        font: FONT_UI,
        size: 7,
        color: PALETTE.LIGHT_GRAY,
        align: 'right',
      });
    }
  }

  private drawHudCapsule(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    cyanAccents: boolean
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
    ctx.fillRect(ix + 1, iy, iw - 2, ih);
    ctx.fillRect(ix, iy + 1, iw, ih - 2);

    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.strokeRect(ix + 0.5, iy + 0.5, iw - 1, ih - 1);

    // 4 tiny corner rivets
    ctx.fillStyle = PALETTE.LIGHT_GRAY;
    ctx.fillRect(ix + 2, iy + 2, 1, 1);
    ctx.fillRect(ix + iw - 3, iy + 2, 1, 1);
    ctx.fillRect(ix + 2, iy + ih - 3, 1, 1);
    ctx.fillRect(ix + iw - 3, iy + ih - 3, 1, 1);

    if (cyanAccents) {
      ctx.fillStyle = PALETTE.CYAN;
      ctx.fillRect(ix + 10, iy + ih - 2, 22, 1);
      ctx.fillRect(ix + iw - 28, iy + ih - 2, 18, 1);
    }
  }

  // ============================================================================
  // RENDERING: DIALOGUE BOX, [INSPECT] BOX & CHOICE POPUP (Sheet 28 Sec 02-04)
  // ============================================================================

  public renderDialogue(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    const step = this.getCurrentStep();
    if (!step) return;

    const visibleText = step.text.slice(0, this.charIndex);
    const finishedTyping = this.charIndex >= step.text.length;
    const isInspect = Boolean(step.inspect || (!step.speaker && !step.portrait));

    if (isInspect) {
      this.renderInspectBox(ctx, visibleText, finishedTyping && !step.choices);
    } else {
      this.renderSpeakerBox(ctx, step, visibleText, finishedTyping && !step.choices);
    }

    if (finishedTyping && step.choices && step.choices.length > 0) {
      this.renderChoicesPopup(ctx, step.choices);
    }
  }

  private renderSpeakerBox(
    ctx: CanvasRenderingContext2D,
    step: DialogueStep,
    visibleText: string,
    showAdvance: boolean
  ): void {
    const boxY = VIRTUAL_HEIGHT - 74;
    const boxH = 66;
    const portraitSize = 62;
    const hasPortrait = Boolean(step.portrait);
    const leftX = 10;

    // 1. Left 1-bit Speaker Portrait Box
    if (hasPortrait && step.portrait) {
      this.drawNotchedShell(ctx, leftX, boxY + 2, portraitSize, portraitSize);
      const drew = this.sprites.draw(
        ctx,
        step.portrait,
        leftX + 6,
        boxY + 8,
        portraitSize - 12,
        portraitSize - 12
      );
      if (!drew) {
        ctx.fillStyle = PALETTE.SLATE;
        ctx.fillRect(leftX + 7, boxY + 9, portraitSize - 14, portraitSize - 14);
      }
    }

    // 2. Right Dialogue Text Box
    const textBoxX = hasPortrait ? leftX + portraitSize + 4 : leftX;
    const textBoxW = VIRTUAL_WIDTH - textBoxX - 10;
    this.drawNotchedShell(ctx, textBoxX, boxY + 6, textBoxW, boxH - 4);

    // 3. Top-left Speaker Tab (`SAM`, `DANNY`, `MOM`, etc.)
    if (step.speaker) {
      const name = step.speaker.toUpperCase();
      ctx.font = `8px ${FONT_UI}`;
      const tabW = Math.max(46, Math.ceil(ctx.measureText(name).width) + 16);
      const tabX = textBoxX + 8;
      const tabY = boxY - 2;

      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(tabX + 1, tabY, tabW - 2, 13);
      ctx.fillRect(tabX, tabY + 1, tabW, 11);
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(tabX + 2, tabY + 2, tabW - 4, 9);
      drawPixelText(ctx, name, tabX + 8, tabY + 3, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
      });
    }

    // 4. Word-wrapped typewriter text
    this.drawWrappedText(ctx, visibleText, textBoxX + 12, boxY + 18, textBoxW - 26, 12);

    // 5. Blinking Amber advance triangle
    if (showAdvance && Math.floor(this.elapsed * 3.2) % 2 === 0) {
      this.drawAmberTriangle(ctx, textBoxX + textBoxW - 14, boxY + boxH - 12);
    }
  }

  private renderInspectBox(
    ctx: CanvasRenderingContext2D,
    visibleText: string,
    showAdvance: boolean
  ): void {
    const boxX = 12;
    const boxW = VIRTUAL_WIDTH - 24;
    const boxH = 54;
    const boxY = VIRTUAL_HEIGHT - boxH - 10;

    this.drawNotchedShell(ctx, boxX, boxY, boxW, boxH);

    // Cyan `[INSPECT]` top-left tab matching Sheet 28 Section 03
    const tabX = boxX + 8;
    const tabY = boxY - 7;
    const tabW = 68;
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(tabX + 1, tabY, tabW - 2, 13);
    ctx.fillRect(tabX, tabY + 1, tabW, 11);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(tabX + 2, tabY + 2, tabW - 4, 9);
    drawPixelText(ctx, '[INSPECT]', tabX + 6, tabY + 3, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
    });

    this.drawWrappedText(ctx, visibleText, boxX + 12, boxY + 13, boxW - 26, 12);

    if (showAdvance && Math.floor(this.elapsed * 3.2) % 2 === 0) {
      this.drawAmberTriangle(ctx, boxX + boxW - 14, boxY + boxH - 14);
    }
  }

  private renderChoicesPopup(ctx: CanvasRenderingContext2D, choices: DialogueChoice[]): void {
    ctx.font = `8px ${FONT_UI}`;
    let maxW = 130;
    for (const c of choices) {
      maxW = Math.max(maxW, Math.ceil(ctx.measureText(c.label.toUpperCase()).width) + 34);
    }
    const popW = Math.min(260, maxW);
    const rowH = 16;
    const popH = choices.length * rowH + 14;
    const popX = VIRTUAL_WIDTH - popW - 12;
    const popY = VIRTUAL_HEIGHT - 82 - popH;

    this.drawNotchedShell(ctx, popX, popY, popW, popH);

    choices.forEach((choice, idx) => {
      const ry = popY + 7 + idx * rowH;
      const selected = idx === this.choiceIndex;
      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(popX + 6, ry, popW - 12, rowH - 2);
        // Black arrow
        ctx.fillStyle = PALETTE.BLACK;
        ctx.fillRect(popX + 10, ry + 3, 1, 7);
        ctx.fillRect(popX + 11, ry + 4, 1, 5);
        ctx.fillRect(popX + 12, ry + 5, 1, 3);
        ctx.fillRect(popX + 13, ry + 6, 1, 1);

        drawPixelText(ctx, choice.label.toUpperCase(), popX + 19, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
        });
      } else {
        drawPixelText(ctx, choice.label.toUpperCase(), popX + 19, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.WHITE,
        });
      }
    });
  }

  private drawNotchedShell(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);

    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(ix - 1, iy - 1, iw + 2, ih + 2);

    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(ix + 1, iy, iw - 2, ih);
    ctx.fillRect(ix, iy + 1, iw, ih - 2);

    ctx.fillStyle = PALETTE.MID_GRAY;
    ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);

    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(ix + 4, iy + 4, iw - 8, ih - 8);

    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.strokeRect(ix + 5.5, iy + 5.5, iw - 11, ih - 11);

    drawScrew(ctx, ix + 2, iy + 2);
    drawScrew(ctx, ix + iw - 3, iy + 2);
    drawScrew(ctx, ix + 2, iy + ih - 3);
    drawScrew(ctx, ix + iw - 3, iy + ih - 3);
  }

  private drawAmberTriangle(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.fillStyle = PALETTE.AMBER;
    ctx.fillRect(x, y, 1, 7);
    ctx.fillRect(x + 1, y + 1, 1, 5);
    ctx.fillRect(x + 2, y + 2, 1, 3);
    ctx.fillRect(x + 3, y + 3, 1, 1);
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number
  ): void {
    ctx.font = `8px ${FONT_UI}`;
    const words = text.split(' ');
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);

    lines.slice(0, 4).forEach((line, idx) => {
      drawPixelText(ctx, line, x, y + idx * lineHeight, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
      });
    });
  }
}
