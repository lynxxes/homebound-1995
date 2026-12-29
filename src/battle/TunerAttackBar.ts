import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import {
  FONT_UI,
  PALETTE,
  drawPixelText,
  drawScrew,
} from '../engine/Palette';

export type TunerGrade = 'CRIT' | 'GOOD' | 'GRAZE' | 'MISS';

export interface TunerResult {
  grade: TunerGrade;
  multiplier: number;
  frequencyMhz: number;
  isCrit: boolean;
}

/**
 * 88–108 MHz Radio Frequency Tuner attack-timing bar matching
 * `26_Battle_UI_Kit_Homebound_v2.jpg` Section 02.
 *
 * Pressing Confirm as the white needle crosses the Amber Sweet Spot deals
 * 1.75x critical damage!
 */
export class TunerAttackBar {
  private readonly input: InputManager;
  private readonly audio: AudioManager;

  private active = false;
  private resolved = false;
  private resolveTimer = 0;

  // Normalized 0..1 position across 88..108 MHz
  private needlePos = 0;
  private needleSpeed = 1.05; // traverses full bar in ~0.95s
  private sweetCenter = 0.62;
  private sweetHalfWidth = 0.085;
  private result: TunerResult | null = null;
  private onFinishCb: ((res: TunerResult) => void) | null = null;
  private tickBucket = -1;

  constructor(input: InputManager, audio: AudioManager) {
    this.input = input;
    this.audio = audio;
  }

  public isActive(): boolean {
    return this.active;
  }

  public start(
    options: { speed?: number; sweetWidthBonus?: number },
    onFinish: (res: TunerResult) => void
  ): void {
    this.active = true;
    this.resolved = false;
    this.resolveTimer = 0;
    this.needlePos = 0.02;
    this.needleSpeed = options.speed ?? 1.02;
    // Slight organic shift of the amber sweet spot between 96 and 104 MHz
    this.sweetCenter = 0.45 + Math.random() * 0.3;
    this.sweetHalfWidth = 0.082 + (options.sweetWidthBonus ?? 0);
    this.result = null;
    this.onFinishCb = onFinish;
    this.tickBucket = -1;
    this.audio.playSfx('ui_cursor', { pitch: 1.1 });
  }

  public update(dt: number): void {
    if (!this.active) return;

    if (this.resolved) {
      this.resolveTimer += dt;
      if (this.resolveTimer >= 0.36) {
        const res = this.result;
        const cb = this.onFinishCb;
        this.active = false;
        this.onFinishCb = null;
        if (res && cb) cb(res);
      }
      return;
    }

    this.needlePos += this.needleSpeed * dt;

    // Subtle radio dial ticks as needle sweeps past MHz markers
    const bucket = Math.floor(this.needlePos * 10);
    if (bucket !== this.tickBucket && bucket < 10) {
      this.tickBucket = bucket;
      this.audio.playSfx('ui_cursor', { pitch: 0.85 + bucket * 0.03 });
    }

    if (this.input.isJustPressed('confirm')) {
      this.lockNeedle();
      return;
    }

    // Needle ran off the right edge -> MISS
    if (this.needlePos >= 1.0) {
      this.needlePos = 1.0;
      this.resolved = true;
      this.result = {
        grade: 'MISS',
        multiplier: 0.45,
        frequencyMhz: 108.0,
        isCrit: false,
      };
      this.audio.playSfx('hit_miss');
    }
  }

  private lockNeedle(): void {
    const dist = Math.abs(this.needlePos - this.sweetCenter);
    const freq = Number((88 + this.needlePos * 20).toFixed(1));

    let grade: TunerGrade;
    let multiplier: number;
    let isCrit = false;

    this.audio.playSfx('attack_swing');

    if (dist <= this.sweetHalfWidth) {
      grade = 'CRIT';
      multiplier = 1.75;
      isCrit = true;
      this.audio.playSfx('hit_crit');
    } else if (dist <= this.sweetHalfWidth * 2.15) {
      grade = 'GOOD';
      multiplier = 1.15;
      this.audio.playSfx('hit_normal');
    } else {
      grade = 'GRAZE';
      multiplier = 0.7;
      this.audio.playSfx('hit_normal', { pitch: 0.86 });
    }

    this.resolved = true;
    this.result = { grade, multiplier, frequencyMhz: freq, isCrit };
  }

  public render(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    if (!this.active) return;

    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);

    // Metallic outer tuner shell
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(ix + 1, iy, iw - 2, ih);
    ctx.fillRect(ix, iy + 1, iw, ih - 2);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(ix + 6, iy + 5, iw - 12, ih - 10);

    drawScrew(ctx, ix + 3, iy + 3);
    drawScrew(ctx, ix + iw - 4, iy + 3);
    drawScrew(ctx, ix + 3, iy + ih - 4);
    drawScrew(ctx, ix + iw - 4, iy + ih - 4);

    // Right rotary TUNING knob & BAND switch (matching Sheet 26 Sec 02)
    const dialW = iw - 54;
    const dialX = ix + 10;
    const dialY = iy + 9;
    const dialH = ih - 28;

    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.strokeRect(dialX + 0.5, dialY + 0.5, dialW - 1, dialH - 1);

    const knobCx = ix + iw - 24;
    const knobCy = iy + 28;
    drawPixelText(ctx, 'TUNING', knobCx, iy + 9, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.BLACK,
      align: 'center',
    });
    // White bezel background on right side for knob
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(dialX + dialW + 3, iy + 5, 39, ih - 10);
    drawPixelText(ctx, 'TUNING', knobCx, iy + 9, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.BLACK,
      align: 'center',
    });
    ctx.strokeStyle = PALETTE.BLACK;
    ctx.beginPath();
    ctx.arc(knobCx, knobCy, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(knobCx, knobCy, 7, 0, Math.PI * 2);
    ctx.stroke();
    const angle = -2.2 + this.needlePos * 4.4;
    ctx.beginPath();
    ctx.moveTo(knobCx, knobCy);
    ctx.lineTo(knobCx + Math.cos(angle) * 8, knobCy + Math.sin(angle) * 8);
    ctx.stroke();

    drawPixelText(ctx, 'BAND', knobCx, iy + 44, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.BLACK,
      align: 'center',
    });
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(knobCx - 7, iy + 53, 14, 10);
    ctx.fillStyle = PALETTE.LIGHT_GRAY;
    ctx.fillRect(knobCx - 5, iy + 55, 5, 6);

    // Frequency scale labels: 88, 92, 96, 100, 104, 108
    const trackX = dialX + 10;
    const trackW = dialW - 20;
    const trackMidY = dialY + 26;
    const freqs = [88, 92, 96, 100, 104, 108];

    freqs.forEach((f, idx) => {
      const fx = Math.round(trackX + (idx / (freqs.length - 1)) * trackW);
      drawPixelText(ctx, String(f), fx, dialY + 6, {
        font: FONT_UI,
        size: 7,
        color: PALETTE.WHITE,
        align: 'center',
      });
    });

    // Ruler tick marks
    ctx.fillStyle = PALETTE.LIGHT_GRAY;
    for (let i = 0; i <= 40; i++) {
      const tx = Math.round(trackX + (i / 40) * trackW);
      const major = i % 8 === 0;
      ctx.fillRect(tx, trackMidY - (major ? 6 : 3), 1, major ? 6 : 3);
    }

    // Center horizontal carrier wire
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(trackX, trackMidY, trackW, 2);

    // Amber SWEET SPOT band with retro crosshatch
    const swLeft = Math.round(trackX + Math.max(0, this.sweetCenter - this.sweetHalfWidth) * trackW);
    const swRight = Math.round(trackX + Math.min(1, this.sweetCenter + this.sweetHalfWidth) * trackW);
    const swW = Math.max(10, swRight - swLeft);

    ctx.fillStyle = 'rgba(224, 145, 50, 0.34)';
    ctx.fillRect(swLeft, trackMidY - 5, swW, 18);
    ctx.strokeStyle = PALETTE.AMBER;
    ctx.strokeRect(swLeft + 0.5, trackMidY - 4.5, swW - 1, 17);

    // Diagonal hatch ticks inside sweet spot
    ctx.fillStyle = PALETTE.AMBER;
    ctx.fillRect(swLeft, trackMidY, swW, 2);
    drawPixelText(ctx, 'SWEET SPOT', swLeft + swW / 2, trackMidY + 4, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.AMBER,
      align: 'center',
    });

    drawPixelText(ctx, 'MHz/kHz', trackX, trackMidY + 5, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.MID_GRAY,
    });

    // Moving white vertical tuning needle with subtle drop glow
    const nx = Math.round(trackX + this.needlePos * trackW);
    const inSweet = Math.abs(this.needlePos - this.sweetCenter) <= this.sweetHalfWidth;

    ctx.fillStyle = inSweet ? PALETTE.AMBER : PALETTE.CYAN;
    ctx.fillRect(nx - 2, dialY + 14, 5, 29);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(nx - 1, dialY + 13, 3, 31);
    // Needle base pointer
    ctx.fillRect(nx - 2, dialY + 44, 5, 4);

    // Bottom tuner footer strip
    const footY = iy + ih - 14;
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(ix + 6, footY - 3, dialW + 4, 12);

    // Tuning Peak amber LED
    ctx.fillStyle = inSweet || this.result?.isCrit ? PALETTE.AMBER : PALETTE.DARK_GRAY;
    ctx.fillRect(ix + 11, footY, 5, 5);

    const statusText = this.resolved && this.result
      ? this.result.isCrit
        ? `TUNING PEAK! ${this.result.frequencyMhz} MHz (1.75x CRIT!)`
        : `${this.result.grade} // ${this.result.frequencyMhz} MHz`
      : 'ATTACK TIMING BAR // PRESS [Z] ON SWEET SPOT';

    drawPixelText(ctx, statusText, ix + 20, footY - 1, {
      font: FONT_UI,
      size: 7,
      color: this.result?.isCrit ? PALETTE.AMBER_DARK : PALETTE.BLACK,
    });
  }
}
