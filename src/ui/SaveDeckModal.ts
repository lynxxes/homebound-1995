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
import { SaveManager, TAPE_SLOTS, type SaveSlotData, type TapeSlotId } from '../engine/SaveManager';

export type SaveDeckActionMode = 'rec' | 'load';

export interface SaveDeckCallbacks {
  onBeforeSave: () => void;
  onSaved: (slot: TapeSlotId, data: SaveSlotData) => void;
  onLoaded: (slot: TapeSlotId, data: SaveSlotData) => void;
  onClose: () => void;
}

/**
 * Corner Payphone / Camp Lantern Save Deck Modal matching
 * `30_UI_SaveDeck_Shop_and_EchoJukebox.jpg` (`01 // SAVE // CASSETTE DECK`).
 *
 * Allows switching between `[● REC]` (saves active overworld state & restores
 * party HP/HZ) and `[▶ LOAD]` across TAPE A / TAPE B / TAPE C.
 */
export class SaveDeckModal {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;

  private active = false;
  private slotIndex = 0;
  private mode: SaveDeckActionMode = 'rec';
  private callbacks: SaveDeckCallbacks | null = null;
  private notice = '';
  private noticeTimer = 0;
  private previousCueId: string | null = null;

  constructor(input: InputManager, audio: AudioManager, saves: SaveManager) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
  }

  public isActive(): boolean {
    return this.active;
  }

  public open(callbacks: SaveDeckCallbacks): void {
    this.active = true;
    this.callbacks = callbacks;
    this.mode = 'rec';
    const currentSlot = this.saves.getActiveSlot() ?? 'A';
    this.slotIndex = Math.max(0, TAPE_SLOTS.indexOf(currentSlot));
    this.notice = 'PAYPHONE READY — HP/HZ RESTORED ON REC';
    this.noticeTimer = 3.5;
    this.previousCueId = this.audio.getCurrentCueId();
    this.audio.sfx.playCassetteClunk();
    void this.audio.playCue('SAVE_DECK');
  }

  public close(): void {
    this.active = false;
    const prevCue = this.previousCueId;
    this.previousCueId = null;
    if (prevCue && prevCue !== 'SAVE_DECK') {
      void this.audio.playCue(prevCue);
    }
    const cb = this.callbacks;
    this.callbacks = null;
    cb?.onClose();
  }

  public update(dt: number): void {
    if (!this.active) return;
    if (this.noticeTimer > 0) {
      this.noticeTimer = Math.max(0, this.noticeTimer - dt);
    }

    if (this.input.isRepeated('up')) {
      this.slotIndex = (this.slotIndex + TAPE_SLOTS.length - 1) % TAPE_SLOTS.length;
      this.audio.playSfx('ui_cursor', { pitch: 1.05 });
    } else if (this.input.isRepeated('down')) {
      this.slotIndex = (this.slotIndex + 1) % TAPE_SLOTS.length;
      this.audio.playSfx('ui_cursor', { pitch: 0.95 });
    } else if (this.input.isJustPressed('left') || this.input.isJustPressed('right')) {
      this.mode = this.mode === 'rec' ? 'load' : 'rec';
      this.audio.playSfx('ui_cursor', { pitch: 1.12 });
    } else if (this.input.isJustPressed('confirm')) {
      this.executeSlotAction();
    } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
      this.audio.playSfx('ui_cancel');
      this.close();
    }
  }

  private executeSlotAction(): void {
    const slot = TAPE_SLOTS[this.slotIndex] ?? 'A';

    if (this.mode === 'rec') {
      this.callbacks?.onBeforeSave();
      this.saves.healActiveParty();
      const saved = this.saves.saveActiveToSlot(slot);
      this.audio.playSfx('tape_save');
      if (saved) {
        this.notice = this.saves.isUsingMemoryFallback()
          ? `TAPE ${slot} IN MEMORY (NO DISK)`
          : `SAVED TAPE ${slot} // HP FULL!`;
        this.noticeTimer = 3.0;
        this.callbacks?.onSaved(slot, saved);
      }
    } else {
      const loaded = this.saves.loadSlot(slot);
      if (!loaded) {
        this.audio.playSfx('ui_error');
        this.notice = `TAPE ${slot} IS EMPTY!`;
        this.noticeTimer = 2.4;
      } else {
        this.audio.playSfx('tape_load');
        const cb = this.callbacks;
        this.active = false;
        this.callbacks = null;
        cb?.onLoaded(slot, loaded);
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.76)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const panelW = 356;
    const panelH = 196;
    const panelX = Math.floor((VIRTUAL_WIDTH - panelW) / 2);
    const panelY = 36;

    drawAnalogPanel(ctx, panelX, panelY, panelW, panelH, {
      headerLabel: '01 // SAVE // CASSETTE DECK',
      borderWidth: 8,
    });

    const listX = panelX + 18;
    const listW = panelW - 36;
    const rowH = 38;
    const startY = panelY + 18;

    TAPE_SLOTS.forEach((slotId, idx) => {
      const data = this.saves.getSlot(slotId);
      const selected = idx === this.slotIndex;
      const ry = startY + idx * (rowH + 6);

      if (selected) {
        ctx.fillStyle = 'rgba(224, 145, 50, 0.14)';
        ctx.fillRect(listX, ry, listW, rowH);
        ctx.strokeStyle = PALETTE.AMBER;
        ctx.lineWidth = 1;
        ctx.strokeRect(listX + 0.5, ry + 0.5, listW - 1, rowH - 1);
      } else if (data) {
        ctx.strokeStyle = PALETTE.WHITE;
        ctx.lineWidth = 1;
        ctx.strokeRect(listX + 0.5, ry + 0.5, listW - 1, rowH - 1);
      } else {
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = PALETTE.DIM_GRAY;
        ctx.lineWidth = 1;
        ctx.strokeRect(listX + 0.5, ry + 0.5, listW - 1, rowH - 1);
        ctx.restore();
      }

      const accent = selected ? PALETTE.AMBER : data ? PALETTE.WHITE : PALETTE.DIM_GRAY;
      drawCassetteIcon(ctx, listX + 10, ry + 12, accent, !data);

      if (data) {
        drawPixelText(ctx, `TAPE ${slotId} — ${data.zoneName}`, listX + 38, ry + 8, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.AMBER : PALETTE.WHITE,
        });
        const lead = data.party[0];
        const info = lead
          ? `${data.act.toUpperCase()} // ${lead.name} LV.${lead.lv} // ${data.quarters}¢`
          : data.act.toUpperCase();
        drawPixelText(ctx, info, listX + 38, ry + 21, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.CYAN : PALETTE.MID_GRAY,
        });
        drawPixelText(ctx, SaveManager.formatPlaytime(data.playtimeSeconds), listX + listW - 10, ry + 8, {
          font: FONT_DISPLAY,
          size: 8,
          color: selected ? PALETTE.AMBER : PALETTE.WHITE,
          align: 'right',
        });
      } else {
        drawPixelText(ctx, `TAPE ${slotId} — [EMPTY SLOT]`, listX + 38, ry + 14, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.AMBER : PALETTE.DIM_GRAY,
        });
      }
    });

    // Bottom transport bar matching Sheet 30 (`[● REC]  [▶ LOAD]  ■ STOP`)
    const barY = panelY + panelH - 36;
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(panelX + 8, barY - 4, panelW - 16, 1);

    const drawTransportBtn = (bx: number, bw: number, label: string, active: boolean, recDot = false): void => {
      if (active) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(bx, barY + 2, bw, 18);
        if (recDot) {
          ctx.fillStyle = PALETTE.CRIMSON;
          ctx.fillRect(bx + 7, barY + 8, 5, 5);
        }
        drawPixelText(ctx, label, bx + (recDot ? 15 : bw / 2), barY + 7, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
          align: recDot ? 'left' : 'center',
        });
      } else {
        ctx.strokeStyle = PALETTE.LIGHT_GRAY;
        ctx.strokeRect(bx + 0.5, barY + 2.5, bw - 1, 17);
        drawPixelText(ctx, label, bx + bw / 2, barY + 7, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.WHITE,
          align: 'center',
        });
      }
    };

    drawTransportBtn(listX, 64, 'REC', this.mode === 'rec', true);
    drawTransportBtn(listX + 70, 68, '▶ LOAD', this.mode === 'load');

    if (this.noticeTimer > 0 && this.notice) {
      drawPixelText(ctx, this.notice.slice(0, 26), listX + listW, barY + 7, {
        font: FONT_UI,
        size: 7,
        color: PALETTE.CYAN,
        align: 'right',
      });
    } else {
      drawPixelText(ctx, '■ STOP [X]', listX + 146, barY + 7, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.MID_GRAY,
      });
      drawPixelText(ctx, '[◀/▶] MODE', listX + listW, barY + 7, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.MID_GRAY,
        align: 'right',
      });
    }

    // Subtle non-blocking warning if browser/iframe blocks localStorage
    if (this.saves.isUsingMemoryFallback()) {
      const warnY = panelY + panelH + 4;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(panelX + 18, warnY, panelW - 36, 13);
      ctx.strokeStyle = PALETTE.AMBER;
      ctx.strokeRect(panelX + 18.5, warnY + 0.5, panelW - 37, 12);
      drawPixelText(
        ctx,
        '! BROWSER BLOCKED STORAGE — SAVES KEPT FOR THIS SESSION ONLY',
        panelX + panelW / 2,
        warnY + 3,
        {
          font: FONT_UI,
          size: 6,
          color: PALETTE.AMBER,
          align: 'center',
        }
      );
    }
  }
}
