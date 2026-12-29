import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import {
  FONT_DISPLAY,
  FONT_UI,
  PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  drawAnalogPanel,
  drawCassetteIcon,
  drawPixelText,
} from '../engine/Palette';
import { SpriteCache } from '../engine/SpriteCache';

export interface VictorySummary {
  enemyName: string;
  pacified: boolean;
  expGained: number;
  quartersGained: number;
  dropName?: string;
  leadMemberId: string;
  leadMemberName: string;
  prevLv: number;
  newLv: number;
  leveledUp: boolean;
  expProgressRatio: number; // 0..1
}

export interface SignalLostCallbacks {
  onVictoryContinue: () => void;
  onRewind: () => void;
  onReturnTitle: () => void;
}

/**
 * End-of-battle Victory (`STATIC QUIETED!`) & Game Over (`SIGNAL LOST`) overlays
 * matching `32_UI_Victory_and_Game_Over.jpg`.
 */
export class SignalLostOverlay {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly sprites: SpriteCache;

  private mode: 'hidden' | 'victory' | 'gameover' = 'hidden';
  private victoryData: VictorySummary | null = null;
  private callbacks: SignalLostCallbacks | null = null;
  private gameOverChoice = 0; // 0 = [<< REWIND], 1 = [TITLE]
  private elapsed = 0;

  constructor(input: InputManager, audio: AudioManager, sprites: SpriteCache) {
    this.input = input;
    this.audio = audio;
    this.sprites = sprites;
  }

  public isActive(): boolean {
    return this.mode !== 'hidden';
  }

  public showVictory(summary: VictorySummary, callbacks: SignalLostCallbacks): void {
    this.mode = 'victory';
    this.victoryData = summary;
    this.callbacks = callbacks;
    this.elapsed = 0;
    if (summary.leveledUp) {
      this.audio.playSfx('level_up');
    } else {
      this.audio.playSfx('ui_confirm');
    }
  }

  public showGameOver(callbacks: SignalLostCallbacks): void {
    this.mode = 'gameover';
    this.victoryData = null;
    this.callbacks = callbacks;
    this.gameOverChoice = 0;
    this.elapsed = 0;
    this.audio.playSfx('player_hurt');
    this.audio.sfx.playTapeRewind();
  }

  public hide(): void {
    this.mode = 'hidden';
    this.victoryData = null;
    this.callbacks = null;
  }

  public update(dt: number): void {
    if (this.mode === 'hidden') return;
    this.elapsed += dt;

    // Brief lockout so final battle confirm doesn't accidentally skip screen
    if (this.elapsed < 0.35) return;

    if (this.mode === 'victory') {
      if (this.input.isJustPressed('confirm') || this.input.isJustPressed('cancel')) {
        this.audio.playSfx('ui_confirm');
        const cb = this.callbacks;
        this.hide();
        cb?.onVictoryContinue();
      }
      return;
    }

    // Game Over navigation: [<< REWIND] vs [TITLE]
    if (this.input.isJustPressed('left') || this.input.isJustPressed('right')) {
      this.gameOverChoice = this.gameOverChoice === 0 ? 1 : 0;
      this.audio.playSfx('ui_cursor', { pitch: 1.05 });
    } else if (this.input.isJustPressed('confirm')) {
      const cb = this.callbacks;
      const choice = this.gameOverChoice;
      this.hide();
      if (choice === 0) {
        this.audio.playSfx('tape_load');
        cb?.onRewind();
      } else {
        this.audio.playSfx('ui_cancel');
        cb?.onReturnTitle();
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (this.mode === 'hidden') return;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    if (this.mode === 'victory' && this.victoryData) {
      this.renderVictory(ctx, this.victoryData);
    } else if (this.mode === 'gameover') {
      this.renderGameOver(ctx);
    }
  }

  private renderVictory(ctx: CanvasRenderingContext2D, v: VictorySummary): void {
    const pw = 344;
    const ph = 214;
    const px = Math.floor((VIRTUAL_WIDTH - pw) / 2);
    const py = 28;

    drawAnalogPanel(ctx, px, py, pw, ph, {
      headerLabel: '01 // SIGNAL CLEARED // VICTORY',
      borderWidth: 8,
    });

    // Cyan radio tower icons flanking STATIC QUIETED!
    this.drawMiniTower(ctx, px + 36, py + 24);
    this.drawMiniTower(ctx, px + pw - 44, py + 24);

    drawPixelText(ctx, 'STATIC QUIETED!', VIRTUAL_WIDTH / 2, py + 22, {
      font: FONT_DISPLAY,
      size: 11,
      color: PALETTE.WHITE,
      align: 'center',
    });

    // Cassette + 104.2 MHz // SIGNAL CLEAR strip
    drawCassetteIcon(ctx, px + 76, py + 46, PALETTE.WHITE);
    const barX = px + 104;
    ctx.fillStyle = PALETTE.MID_GRAY;
    ctx.fillRect(barX, py + 52, 148, 1);
    for (let i = 0; i <= 24; i++) {
      ctx.fillRect(barX + i * 6, py + 48, 1, i % 4 === 0 ? 4 : 2);
    }
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(barX + 86, py + 45, 2, 9);

    drawPixelText(
      ctx,
      v.pacified ? '104.2 MHz // RESONANCE SPARED' : '104.2 MHz // SIGNAL CLEAR',
      barX + 74,
      py + 56,
      { font: FONT_UI, size: 7, color: PALETTE.CYAN, align: 'center' }
    );

    // [ REWARDS ] box
    const rewX = px + 22;
    const rewY = py + 74;
    const rewW = pw - 44;
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(rewX + 0.5, rewY + 6.5, rewW - 1, 28);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(VIRTUAL_WIDTH / 2 - 42, rewY, 84, 12);
    drawPixelText(ctx, '[ REWARDS ]', VIRTUAL_WIDTH / 2, rewY + 2, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
      align: 'center',
    });

    const dropLabel = v.dropName ? ` // DROP: ${v.dropName}` : '';
    drawPixelText(
      ctx,
      `EXP +${v.expGained} // QUARTERS +${v.quartersGained}¢${dropLabel}`,
      VIRTUAL_WIDTH / 2,
      rewY + 17,
      { font: FONT_UI, size: 7, color: PALETTE.AMBER, align: 'center' }
    );

    // Level-Up / Resonance Synced Card (Sheet 32 Sec 01)
    const lvX = px + 22;
    const lvY = py + 118;
    const lvW = pw - 44;
    const lvH = 54;
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(lvX + 0.5, lvY + 0.5, lvW - 1, lvH - 1);

    // Portrait
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(lvX + 8.5, lvY + 7.5, 39, 39);
    const portraitKey = `sprites/prologue/chars/${v.leadMemberId}_portrait.png`;
    this.sprites.draw(ctx, portraitKey, lvX + 9, lvY + 8, 38, 38);

    const titleLine = v.leveledUp
      ? `${v.leadMemberName} TUNED UP!`
      : `${v.leadMemberName} RESONANCE GAINED`;
    drawPixelText(ctx, titleLine, lvX + 56, lvY + 9, {
      font: FONT_UI,
      size: 8,
      color: v.leveledUp ? PALETTE.CYAN : PALETTE.AMBER,
    });

    const lvTag = v.leveledUp
      ? `LV ${String(v.prevLv).padStart(2, '0')} → ${String(v.newLv).padStart(2, '0')}`
      : `LV ${String(v.newLv).padStart(2, '0')}`;
    drawPixelText(ctx, lvTag, lvX + lvW - 10, lvY + 9, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
      align: 'right',
    });

    // Animated Cyan segmented EXP bar
    const fillAnim = Math.min(1, this.elapsed * 1.6);
    const barSegs = 22;
    const lit = Math.round(barSegs * v.expProgressRatio * fillAnim);
    for (let i = 0; i < barSegs; i++) {
      ctx.fillStyle = i < lit ? PALETTE.CYAN : PALETTE.SLATE;
      ctx.fillRect(lvX + 56 + i * 10, lvY + 24, 8, 10);
    }

    drawPixelText(ctx, 'RESONANCE SYNCED', lvX + 56, lvY + 39, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.MID_GRAY,
    });

    // Footer prompt
    if (Math.floor(this.elapsed * 2.5) % 2 === 0 || this.elapsed < 0.5) {
      drawPixelText(ctx, '▶ [PRESS Z TO CONTINUE]', VIRTUAL_WIDTH / 2, py + ph - 22, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
        align: 'center',
      });
    }
  }

  private renderGameOver(ctx: CanvasRenderingContext2D): void {
    const pw = 340;
    const ph = 212;
    const px = Math.floor((VIRTUAL_WIDTH - pw) / 2);
    const py = 29;

    drawAnalogPanel(ctx, px, py, pw, ph, {
      headerLabel: '02 // SIGNAL LOST // GAME OVER',
      borderWidth: 8,
    });

    // Flatline 0.0 Hz horizontal line
    const midLineY = py + 62;
    ctx.fillStyle = PALETTE.LIGHT_GRAY;
    ctx.fillRect(px + 12, midLineY, pw - 24, 1);
    drawPixelText(ctx, '0.0 Hz // FLATLINE', px + 18, midLineY + 4, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.MID_GRAY,
    });

    // Snapped pixel cassette graphic in center
    this.drawSnappedCassette(ctx, VIRTUAL_WIDTH / 2, py + 58);

    // SIGNAL LOST title + Amber subtitle
    drawPixelText(ctx, 'SIGNAL LOST', VIRTUAL_WIDTH / 2, py + 114, {
      font: FONT_DISPLAY,
      size: 13,
      color: PALETTE.WHITE,
      align: 'center',
    });
    drawPixelText(ctx, 'The frequency faded out... rewind?', VIRTUAL_WIDTH / 2, py + 134, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.AMBER,
      align: 'center',
    });

    // [<< REWIND] and [TITLE] buttons
    const btnY = py + 154;
    const btnW = 112;
    const btnH = 22;
    const leftX = VIRTUAL_WIDTH / 2 - btnW - 8;
    const rightX = VIRTUAL_WIDTH / 2 + 8;

    const drawBtn = (bx: number, label: string, selected: boolean): void => {
      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(bx, btnY, btnW, btnH);
        ctx.strokeStyle = PALETTE.WHITE;
        ctx.strokeRect(bx + 0.5, btnY + 0.5, btnW - 1, btnH - 1);
        drawPixelText(ctx, label, bx + btnW / 2, btnY + 7, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
          align: 'center',
        });
      } else {
        ctx.strokeStyle = PALETTE.WHITE;
        ctx.strokeRect(bx + 0.5, btnY + 0.5, btnW - 1, btnH - 1);
        drawPixelText(ctx, label, bx + btnW / 2, btnY + 7, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.WHITE,
          align: 'center',
        });
      }
    };

    drawBtn(leftX, '[<< REWIND]', this.gameOverChoice === 0);
    drawBtn(rightX, '[TITLE]', this.gameOverChoice === 1);

    drawPixelText(ctx, 'SYSTEM HALT // TRACK TERMINATED // 0dB', VIRTUAL_WIDTH / 2, py + ph - 20, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.MID_GRAY,
      align: 'center',
    });
  }

  private drawMiniTower(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.fillStyle = PALETTE.CYAN;
    ctx.fillRect(x + 3, y, 2, 12);
    ctx.fillRect(x + 1, y + 8, 6, 1);
    ctx.fillRect(x, y + 11, 8, 1);
    ctx.fillRect(x, y + 1, 1, 4);
    ctx.fillRect(x + 7, y + 1, 1, 4);
  }

  private drawSnappedCassette(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    // Left half tilted slightly down-left
    ctx.save();
    ctx.translate(cx - 18, cy);
    ctx.rotate(-0.18);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(-18, -14, 34, 28);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(-15, -11, 28, 22);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(-10, -5, 10, 10);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(-7, -2, 4, 4);
    ctx.restore();

    // Right half cracked & tilted down-right
    ctx.save();
    ctx.translate(cx + 18, cy + 2);
    ctx.rotate(0.22);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(-16, -14, 34, 28);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(-13, -11, 28, 22);
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(0, -5, 10, 10);
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(3, -2, 4, 4);
    ctx.restore();

    // Unspooled magnetic ribbon loops below
    ctx.strokeStyle = PALETTE.MID_GRAY;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 16);
    ctx.bezierCurveTo(cx - 32, cy + 36, cx + 10, cy + 44, cx + 22, cy + 22);
    ctx.bezierCurveTo(cx + 36, cy + 36, cx - 18, cy + 46, cx + 4, cy + 28);
    ctx.stroke();
  }
}
