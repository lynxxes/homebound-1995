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
  drawScanlines,
} from '../engine/Palette';
import { SaveManager } from '../engine/SaveManager';

export interface EndOfPrologueCallbacks {
  onKeepExploring: () => void;
  onReturnToTitle: () => void;
}

/**
 * Clean monochrome "END OF PROLOGUE — SIGNAL LOCKED FOR ACT I" screen
 * displayed after Culvert Leviathan's closing cutscene and Cassette Deck save prompt.
 */
export class EndOfPrologueOverlay {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;

  private active = false;
  private cursor = 0; // 0 = [ KEEP EXPLORING ], 1 = [ RETURN TO TITLE ]
  private elapsed = 0;
  private callbacks: EndOfPrologueCallbacks | null = null;

  constructor(input: InputManager, audio: AudioManager, saves: SaveManager) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
  }

  public isActive(): boolean {
    return this.active;
  }

  public open(callbacks: EndOfPrologueCallbacks): void {
    this.active = true;
    this.cursor = 0;
    this.elapsed = 0;
    this.callbacks = callbacks;
    this.audio.setAmbience('AMB_NONE', 1.2);
    this.audio.playSfx('walkie_squelch_out');
  }

  public close(): void {
    this.active = false;
    this.callbacks = null;
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    if (this.elapsed < 0.35) return;

    if (this.input.isJustPressed('left') || this.input.isJustPressed('right')) {
      this.cursor = this.cursor === 0 ? 1 : 0;
      this.audio.playSfx('ui_cursor', { pitch: 1.06 });
    } else if (this.input.isJustPressed('up') || this.input.isJustPressed('down')) {
      this.cursor = this.cursor === 0 ? 1 : 0;
      this.audio.playSfx('ui_cursor');
    } else if (this.input.isJustPressed('confirm')) {
      const cb = this.callbacks;
      const choice = this.cursor;
      this.close();
      if (choice === 0) {
        this.audio.playSfx('ui_confirm');
        cb?.onKeepExploring();
      } else {
        this.audio.sfx.playTapeRewind();
        cb?.onReturnToTitle();
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;

    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const pw = 396;
    const ph = 222;
    const px = Math.floor((VIRTUAL_WIDTH - pw) / 2);
    const py = 24;

    drawAnalogPanel(ctx, px, py, pw, ph, {
      headerLabel: 'CH-02 // PROLOGUE COMPLETE',
      borderWidth: 8,
    });

    // Animated monochrome carrier waveform across top
    const wy = py + 24;
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = px + 26; x <= px + pw - 26; x += 2) {
      const t = (x - (px + 26)) / (pw - 52);
      const env = Math.sin(t * Math.PI);
      const y = wy + Math.sin(t * 32 + this.elapsed * 4.5) * 6 * env;
      if (x === px + 26) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Main Monochrome Title
    drawPixelText(ctx, 'END OF PROLOGUE', VIRTUAL_WIDTH / 2, py + 42, {
      font: FONT_DISPLAY,
      size: 13,
      color: PALETTE.WHITE,
      align: 'center',
    });

    drawPixelText(ctx, 'SIGNAL LOCKED FOR ACT I', VIRTUAL_WIDTH / 2, py + 62, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.AMBER,
      align: 'center',
    });

    // Prologue Telemetry Summary Box
    const save = this.saves.getActiveSave();
    const boxX = px + 24;
    const boxY = py + 80;
    const boxW = pw - 48;
    const boxH = 74;

    ctx.fillStyle = PALETTE.PANEL_BG;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(boxX + 0.5, boxY + 0.5, boxW - 1, boxH - 1);

    const spared = Boolean(save?.flags.culvert_leviathan_spared);
    const outcomeText = spared ? 'RESONANCE SPARED (REACH)' : 'STATIC OVERCOME (STRIKE)';
    const lead = save?.party[0];
    const timeStr = SaveManager.formatPlaytime(this.saves.getPlaytimeSeconds());
    const tapesCount = save?.lostTapes.length ?? 0;
    const shardsCount =
      (save?.flags.found_bus_schedule ? 1 : 0) + (save?.flags.found_creek_map ? 1 : 0);

    drawCassetteIcon(ctx, boxX + 10, boxY + 10, PALETTE.AMBER);
    drawPixelText(ctx, `CULVERT OUTCOME: ${outcomeText}`, boxX + 38, boxY + 12, {
      font: FONT_UI,
      size: 7,
      color: spared ? PALETTE.CYAN : PALETTE.AMBER,
    });

    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(boxX + 10, boxY + 30, boxW - 20, 1);

    drawPixelText(
      ctx,
      `SAM LV.${lead?.lv ?? 1}   |   PLAYTIME ${timeStr}   |   WALLET ${save?.quarters ?? 0}¢`,
      boxX + 12,
      boxY + 38,
      { font: FONT_UI, size: 7, color: PALETTE.WHITE }
    );
    drawPixelText(
      ctx,
      `TAPES COLLECTED: ${tapesCount}   |   MEMORY SHARDS: ${shardsCount}   |   TAPE ${save?.slot ?? 'A'}`,
      boxX + 12,
      boxY + 53,
      { font: FONT_UI, size: 7, color: PALETTE.LIGHT_GRAY }
    );

    // Interactive Action Buttons: [ KEEP EXPLORING ]  [ RETURN TO TITLE ]
    const btnY = py + 168;
    const btnW = 148;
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

    drawBtn(leftX, '[ KEEP EXPLORING ]', this.cursor === 0);
    drawBtn(rightX, '[ RETURN TO TITLE ]', this.cursor === 1);

    drawPixelText(ctx, 'NEXT TRANSMISSION: ACT I — ROUTE 95 OVERPASS', VIRTUAL_WIDTH / 2, py + ph - 18, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.MID_GRAY,
      align: 'center',
    });

    drawScanlines(ctx, 0.05);
  }
}
