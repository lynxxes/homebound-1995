import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import {
  OAKHAVEN_DINER_STOCK,
  getItemById,
  type CatalogItem,
} from '../engine/ItemCatalog';
import {
  FONT_DISPLAY,
  FONT_UI,
  PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  drawAnalogPanel,
  drawPixelText,
} from '../engine/Palette';
import { SaveManager } from '../engine/SaveManager';
import { SpriteCache } from '../engine/SpriteCache';

type ShopTab = 'buy' | 'sell' | 'talk';
const SHOP_TABS: readonly ShopTab[] = ['buy', 'sell', 'talk'];

const DINER_TALK_TOPICS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: 'SYCAMORE CREEK STORM',
    body: "Radio says the creek's gonna crest before midnight, Sam. Keep your brother out of that culvert.",
  },
  {
    title: 'DANNY AT THE MUFFLER SHOP',
    body: "Danny swung by for burnt coffee at five. Said his wrists hurt from wrenching on tailpipes all afternoon.",
  },
  {
    title: 'THE CORNER PAYPHONE',
    body: "Don't ask me why that payphone hums when nobody calls. Drop a quarter—or just latch a tape—and you'll feel steadier.",
  },
];

/**
 * Oakhaven Diner Counter Shop Modal matching `30_UI_SaveDeck_Shop_and_EchoJukebox.jpg`
 * (`02 // PAWN & DINER COUNTER`) with BUY / SELL / TALK tabs and mechanical Wallet Odometer.
 */
export class ShopModal {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly sprites: SpriteCache;

  private active = false;
  private tab: ShopTab = 'buy';
  private cursor = 0;
  private onCloseCb: (() => void) | null = null;
  private feedback = '';
  private feedbackColor: string = PALETTE.CYAN;
  private feedbackTimer = 0;

  constructor(
    input: InputManager,
    audio: AudioManager,
    saves: SaveManager,
    sprites: SpriteCache
  ) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
    this.sprites = sprites;
  }

  public isActive(): boolean {
    return this.active;
  }

  public open(onClose: () => void): void {
    this.active = true;
    this.tab = 'buy';
    this.cursor = 0;
    this.onCloseCb = onClose;
    this.feedback = "MARGE: 'FRESH POT JUST BREWED, SAM.'";
    this.feedbackColor = PALETTE.CYAN;
    this.feedbackTimer = 3.2;
    this.audio.playSfx('ui_confirm');
  }

  public close(): void {
    this.active = false;
    const cb = this.onCloseCb;
    this.onCloseCb = null;
    cb?.();
  }

  private getBuyItems(): CatalogItem[] {
    const out: CatalogItem[] = [];
    for (const id of OAKHAVEN_DINER_STOCK) {
      const item = getItemById(id);
      if (item) out.push(item);
    }
    return out;
  }

  private getSellEntries(): Array<{ item: CatalogItem; qty: number; sellPrice: number }> {
    const save = this.saves.getActiveSave();
    if (!save) return [];
    const out: Array<{ item: CatalogItem; qty: number; sellPrice: number }> = [];
    for (const [id, qty] of Object.entries(save.inventory)) {
      if (qty <= 0) continue;
      const item = getItemById(id);
      if (!item || item.category === 'keyItem') continue;
      out.push({ item, qty, sellPrice: Math.max(5, Math.floor(item.price / 2)) });
    }
    return out;
  }

  private getListLength(): number {
    if (this.tab === 'buy') return this.getBuyItems().length;
    if (this.tab === 'sell') return this.getSellEntries().length;
    return DINER_TALK_TOPICS.length;
  }

  public update(dt: number): void {
    if (!this.active) return;
    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
    }

    // Left/Right switches BUY / SELL / TALK tabs
    if (this.input.isJustPressed('left')) {
      const idx = SHOP_TABS.indexOf(this.tab);
      this.tab = SHOP_TABS[(idx + SHOP_TABS.length - 1) % SHOP_TABS.length] ?? 'buy';
      this.cursor = 0;
      this.audio.playSfx('ui_cursor', { pitch: 1.12 });
      return;
    }
    if (this.input.isJustPressed('right')) {
      const idx = SHOP_TABS.indexOf(this.tab);
      this.tab = SHOP_TABS[(idx + 1) % SHOP_TABS.length] ?? 'buy';
      this.cursor = 0;
      this.audio.playSfx('ui_cursor', { pitch: 1.12 });
      return;
    }

    const len = this.getListLength();
    if (len > 0) {
      if (this.input.isRepeated('up')) {
        this.cursor = (this.cursor + len - 1) % len;
        this.audio.playSfx('ui_cursor', { pitch: 1.04 });
      } else if (this.input.isRepeated('down')) {
        this.cursor = (this.cursor + 1) % len;
        this.audio.playSfx('ui_cursor', { pitch: 0.96 });
      }
    }

    if (this.input.isJustPressed('confirm')) {
      this.confirmCurrent();
      return;
    }

    if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
      this.audio.playSfx('ui_cancel');
      this.close();
    }
  }

  private confirmCurrent(): void {
    const save = this.saves.getActiveSave();
    if (!save) return;

    if (this.tab === 'buy') {
      const items = this.getBuyItems();
      const item = items[this.cursor];
      if (!item) return;

      const price = item.price || 15;
      if (save.quarters < price) {
        this.audio.playSfx('ui_error');
        this.feedback = `NOT ENOUGH QUARTERS (${price}¢ NEEDED)`;
        this.feedbackColor = PALETTE.CRIMSON;
        this.feedbackTimer = 2.6;
        return;
      }

      save.quarters -= price;
      this.saves.addItem(item.id, 1);
      this.audio.playSfx('item_pickup');
      this.feedback = `BOUGHT ${item.name}! (OWNED: ${save.inventory[item.id] ?? 1})`;
      this.feedbackColor = PALETTE.AMBER;
      this.feedbackTimer = 2.8;
    } else if (this.tab === 'sell') {
      const entries = this.getSellEntries();
      const entry = entries[this.cursor];
      if (!entry) return;

      if (this.saves.removeItem(entry.item.id, 1)) {
        save.quarters += entry.sellPrice;
        this.audio.playSfx('ui_confirm');
        this.feedback = `SOLD ${entry.item.name} FOR +${entry.sellPrice}¢`;
        this.feedbackColor = PALETTE.CYAN;
        this.feedbackTimer = 2.6;
        const newLen = this.getSellEntries().length;
        if (this.cursor >= newLen) this.cursor = Math.max(0, newLen - 1);
      }
    } else {
      const topic = DINER_TALK_TOPICS[this.cursor];
      if (topic) {
        this.audio.playSfx('voice_maya');
        this.feedback = topic.body.toUpperCase();
        this.feedbackColor = PALETTE.WHITE;
        this.feedbackTimer = 5.0;
      }
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    const save = this.saves.getActiveSave();
    const quarters = save?.quarters ?? 0;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.76)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const panelW = 372;
    const panelH = 208;
    const panelX = Math.floor((VIRTUAL_WIDTH - panelW) / 2);
    const panelY = 30;

    drawAnalogPanel(ctx, panelX, panelY, panelW, panelH, {
      headerLabel: '02 // OAKHAVEN DINER COUNTER',
      borderWidth: 8,
    });

    const innerX = panelX + 16;
    const innerW = panelW - 32;
    const tabY = panelY + 14;
    const tabW = 96;

    // BUY / SELL / TALK tabs
    SHOP_TABS.forEach((t, idx) => {
      const tx = innerX + idx * (tabW + 6);
      const isSelected = t === this.tab;
      if (isSelected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(tx, tabY, tabW, 15);
        drawPixelText(ctx, `[ ${t.toUpperCase()} ]`, tx + tabW / 2, tabY + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
          align: 'center',
        });
      } else {
        ctx.strokeStyle = PALETTE.DIM_GRAY;
        ctx.strokeRect(tx + 0.5, tabY + 0.5, tabW - 1, 14);
        drawPixelText(ctx, `[ ${t.toUpperCase()} ]`, tx + tabW / 2, tabY + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.MID_GRAY,
          align: 'center',
        });
      }
    });

    // List container
    const listY = tabY + 18;
    const listH = 104;
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(innerX + 0.5, listY + 0.5, innerW - 1, listH - 1);

    if (this.tab === 'buy') {
      const items = this.getBuyItems();
      items.forEach((item, idx) => {
        const ry = listY + 5 + idx * 16;
        const selected = idx === this.cursor;
        const price = item.price || 15;
        const canAfford = quarters >= price;

        if (selected) {
          ctx.fillStyle = 'rgba(224, 145, 50, 0.18)';
          ctx.fillRect(innerX + 3, ry - 1, innerW - 6, 15);
          ctx.fillStyle = PALETTE.AMBER;
          ctx.fillRect(innerX + 6, ry + 2, 1, 7);
          ctx.fillRect(innerX + 7, ry + 3, 1, 5);
          ctx.fillRect(innerX + 8, ry + 4, 1, 3);
          ctx.fillRect(innerX + 9, ry + 5, 1, 1);
        }

        this.sprites.draw(ctx, item.icon, innerX + 14, ry, 13, 13);

        drawPixelText(ctx, item.name, innerX + 32, ry + 2, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.AMBER : canAfford ? PALETTE.WHITE : PALETTE.DIM_GRAY,
        });

        // Dotted leader line
        ctx.fillStyle = PALETTE.DARK_GRAY;
        for (let dx = innerX + 178; dx < innerX + innerW - 44; dx += 4) {
          ctx.fillRect(dx, ry + 7, 2, 1);
        }

        drawPixelText(ctx, `${price}¢`, innerX + innerW - 8, ry + 2, {
          font: FONT_UI,
          size: 8,
          color: canAfford ? (selected ? PALETTE.AMBER : PALETTE.WHITE) : PALETTE.CRIMSON,
          align: 'right',
        });
      });
    } else if (this.tab === 'sell') {
      const entries = this.getSellEntries();
      if (entries.length === 0) {
        drawPixelText(ctx, 'NO SELLABLE ITEMS IN BACKPACK', innerX + innerW / 2, listY + 44, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.DIM_GRAY,
          align: 'center',
        });
      } else {
        entries.slice(0, 6).forEach((entry, idx) => {
          const ry = listY + 5 + idx * 16;
          const selected = idx === this.cursor;
          if (selected) {
            ctx.fillStyle = 'rgba(224, 145, 50, 0.18)';
            ctx.fillRect(innerX + 3, ry - 1, innerW - 6, 15);
          }
          this.sprites.draw(ctx, entry.item.icon, innerX + 12, ry, 13, 13);
          drawPixelText(ctx, `${entry.item.name} x${entry.qty}`, innerX + 30, ry + 2, {
            font: FONT_UI,
            size: 8,
            color: selected ? PALETTE.AMBER : PALETTE.WHITE,
          });
          drawPixelText(ctx, `+${entry.sellPrice}¢`, innerX + innerW - 8, ry + 2, {
            font: FONT_UI,
            size: 8,
            color: PALETTE.CYAN,
            align: 'right',
          });
        });
      }
    } else {
      DINER_TALK_TOPICS.forEach((topic, idx) => {
        const ry = listY + 10 + idx * 28;
        const selected = idx === this.cursor;
        if (selected) {
          ctx.fillStyle = PALETTE.AMBER;
          ctx.fillRect(innerX + 6, ry, innerW - 12, 18);
          drawPixelText(ctx, `▶ ${topic.title}`, innerX + 12, ry + 5, {
            font: FONT_UI,
            size: 8,
            color: PALETTE.BLACK,
          });
        } else {
          ctx.strokeStyle = PALETTE.DARK_GRAY;
          ctx.strokeRect(innerX + 6.5, ry + 0.5, innerW - 13, 17);
          drawPixelText(ctx, `  ${topic.title}`, innerX + 12, ry + 5, {
            font: FONT_UI,
            size: 8,
            color: PALETTE.WHITE,
          });
        }
      });
    }

    // Description / feedback strip
    const descY = listY + listH + 5;
    let descText = this.feedback;
    let descColor = this.feedbackColor;
    if (this.feedbackTimer <= 0) {
      if (this.tab === 'buy') {
        const cur = this.getBuyItems()[this.cursor];
        descText = cur ? cur.desc.toUpperCase() : '';
        descColor = PALETTE.LIGHT_GRAY;
      } else if (this.tab === 'sell') {
        const cur = this.getSellEntries()[this.cursor];
        descText = cur ? cur.item.desc.toUpperCase() : 'PRESS [X] TO LEAVE COUNTER';
        descColor = PALETTE.LIGHT_GRAY;
      } else {
        descText = 'PRESS [Z] TO CHAT WITH MARGE';
        descColor = PALETTE.LIGHT_GRAY;
      }
    }
    drawPixelText(ctx, descText.slice(0, 48), innerX + 2, descY, {
      font: FONT_UI,
      size: 7,
      color: descColor,
    });
    if (descText.length > 48) {
      drawPixelText(ctx, descText.slice(48, 96), innerX + 2, descY + 9, {
        font: FONT_UI,
        size: 7,
        color: descColor,
      });
    }

    // Bottom mechanical WALLET ODOMETER bar matching Sheet 30
    const footY = panelY + panelH - 32;
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(panelX + 8, footY - 4, panelW - 16, 1);

    drawPixelText(ctx, 'WALLET ODOMETER', innerX + 2, footY + 6, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
    });

    // Rolling mechanical odometer drum (`045 ¢`)
    const drumX = innerX + 114;
    const drumY = footY + 2;
    const digits = String(Math.max(0, quarters)).padStart(3, '0');
    ctx.fillStyle = PALETTE.SLATE;
    ctx.fillRect(drumX, drumY, 64, 16);
    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(drumX + 0.5, drumY + 0.5, 63, 15);
    for (let i = 0; i < 3; i++) {
      const dx = drumX + 3 + i * 15;
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(dx, drumY + 2, 13, 12);
      drawPixelText(ctx, digits[i] ?? '0', dx + 6, drumY + 4, {
        font: FONT_DISPLAY,
        size: 8,
        color: PALETTE.WHITE,
        align: 'center',
      });
    }
    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(drumX + 49, drumY + 2, 12, 12);
    drawPixelText(ctx, '¢', drumX + 55, drumY + 4, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
      align: 'center',
    });

    drawPixelText(ctx, '[Z] SELECT  [X] EXIT', innerX + innerW, footY + 6, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.MID_GRAY,
      align: 'right',
    });
  }
}
