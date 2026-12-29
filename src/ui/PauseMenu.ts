import partyData from '../data/party.json';
import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import { getItemById } from '../engine/ItemCatalog';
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
import { SaveManager, type SavedPartyMember } from '../engine/SaveManager';
import { SpriteCache } from '../engine/SpriteCache';
import type { TouchControlsMode } from '../input/TouchControls';

type PauseTab = 'STATUS' | 'PACK' | 'TUNES' | 'TAPES' | 'MAP' | 'SYSTEM';
const PAUSE_TABS: readonly PauseTab[] = ['STATUS', 'PACK', 'TUNES', 'TAPES', 'MAP', 'SYSTEM'];

const PORTRAIT_BY_ID: Record<string, string> = {
  sam: 'sprites/prologue/chars/sam_portrait.png',
  danny: 'sprites/prologue/chars/danny_portrait.png',
};

export interface PauseMenuCallbacks {
  getCurrentMapId: () => string;
  onReturnToTitle: () => void;
  onClose: () => void;
  onToggleScanlines: () => boolean;
  isScanlinesEnabled: () => boolean;
  getTouchControlsMode?: () => TouchControlsMode;
  onCycleTouchControlsMode?: () => TouchControlsMode;
}

/**
 * Cassette-deck Pause Menu matching `29_UI_Pause_Menu_Inventory_Status.jpg`:
 *  - Left vertical nav: STATUS, PACK, TUNES, TAPES, MAP, SYSTEM + TIME & CASH odometer
 *  - Top-right: Active party cassette cards (portrait, LV, HP, segmented Cyan HZ bar)
 *  - Main panel: 2-column Backpack Inventory (with USE/EQUIP), Status details, Tunes,
 *    Cassette Jukebox Battle Overrides (#01-#03), Oakhaven schematic Map, and System toggles.
 */
export class PauseMenu {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly sprites: SpriteCache;

  private active = false;
  private navIndex = 1; // Default highlight PACK like Sheet 29
  private focusPane: 'nav' | 'content' = 'nav';
  private contentIndex = 0;
  private callbacks: PauseMenuCallbacks | null = null;
  private toast = '';
  private toastTimer = 0;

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

  public open(callbacks: PauseMenuCallbacks): void {
    this.active = true;
    this.callbacks = callbacks;
    this.focusPane = 'nav';
    this.contentIndex = 0;
    this.toast = '';
    this.toastTimer = 0;
    this.audio.sfx.playCassetteClunk();
  }

  public close(): void {
    this.active = false;
    const cb = this.callbacks;
    this.callbacks = null;
    cb?.onClose();
  }

  private getCurrentTab(): PauseTab {
    return PAUSE_TABS[this.navIndex] ?? 'PACK';
  }

  private getPackEntries(): Array<{ id: string; qty: number }> {
    const save = this.saves.getActiveSave();
    if (!save) return [];
    return Object.entries(save.inventory)
      .filter(([, qty]) => qty > 0)
      .map(([id, qty]) => ({ id, qty }));
  }

  public update(dt: number): void {
    if (!this.active) return;
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
    }

    if (this.focusPane === 'nav') {
      if (this.input.isRepeated('up')) {
        this.navIndex = (this.navIndex + PAUSE_TABS.length - 1) % PAUSE_TABS.length;
        this.contentIndex = 0;
        this.audio.playSfx('ui_cursor', { pitch: 1.05 });
      } else if (this.input.isRepeated('down')) {
        this.navIndex = (this.navIndex + 1) % PAUSE_TABS.length;
        this.contentIndex = 0;
        this.audio.playSfx('ui_cursor', { pitch: 0.95 });
      } else if (this.input.isJustPressed('confirm') || this.input.isJustPressed('right')) {
        const tab = this.getCurrentTab();
        if (tab === 'PACK' || tab === 'SYSTEM' || tab === 'STATUS' || tab === 'TAPES') {
          this.focusPane = 'content';
          this.contentIndex = 0;
          this.audio.playSfx('ui_confirm');
        } else {
          this.audio.playSfx('ui_cursor', { pitch: 1.1 });
        }
      } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
        this.audio.playSfx('ui_cancel');
        this.close();
      }
      return;
    }

    // Content pane navigation
    const tab = this.getCurrentTab();
    const isSystemSliderRow = tab === 'SYSTEM' && this.contentIndex <= 3;
    if (this.input.isJustPressed('cancel') || (!isSystemSliderRow && this.input.isJustPressed('left'))) {
      this.focusPane = 'nav';
      this.audio.playSfx('ui_cancel');
      return;
    }
    if (this.input.isJustPressed('pause')) {
      this.audio.playSfx('ui_cancel');
      this.close();
      return;
    }

    if (tab === 'PACK') {
      const items = this.getPackEntries();
      if (items.length === 0) {
        this.focusPane = 'nav';
        return;
      }
      if (this.input.isRepeated('up')) {
        this.contentIndex = (this.contentIndex + items.length - 1) % items.length;
        this.audio.playSfx('ui_cursor', { pitch: 1.05 });
      } else if (this.input.isRepeated('down')) {
        this.contentIndex = (this.contentIndex + 1) % items.length;
        this.audio.playSfx('ui_cursor', { pitch: 0.95 });
      } else if (this.input.isJustPressed('confirm')) {
        this.useOrEquipPackItem(items[this.contentIndex]?.id);
      }
    } else if (tab === 'STATUS') {
      const partyLen = this.saves.getActiveSave()?.party.length ?? 1;
      if (this.input.isRepeated('up') || this.input.isRepeated('down')) {
        this.contentIndex = (this.contentIndex + 1) % Math.max(1, partyLen);
        this.audio.playSfx('ui_cursor');
      }
    } else if (tab === 'TAPES') {
      const overrides = this.audio.getCassetteOverrides();
      const totalRows = overrides.length + 1; // Row 0 = Standard OST, Rows 1..3 = Cassette #01-#03
      if (this.input.isRepeated('up')) {
        this.contentIndex = (this.contentIndex + totalRows - 1) % totalRows;
        this.audio.playSfx('ui_cursor', { pitch: 1.05 });
      } else if (this.input.isRepeated('down')) {
        this.contentIndex = (this.contentIndex + 1) % totalRows;
        this.audio.playSfx('ui_cursor', { pitch: 0.95 });
      } else if (this.input.isJustPressed('confirm')) {
        const save = this.saves.getActiveSave();
        if (this.contentIndex === 0) {
          this.audio.setEquippedCassetteSlot(null);
          if (save) save.flags.equipped_cassette_slot = 0;
          this.audio.playSfx('cassette_equip');
          this.toast = 'BATTLE BGM: STANDARD OST RESTORED';
          this.toastTimer = 2.4;
        } else {
          const def = overrides[this.contentIndex - 1];
          if (def) {
            if (this.audio.isCassetteUnlocked(def.slot, save)) {
              this.audio.setEquippedCassetteSlot(def.slot);
              if (save) save.flags.equipped_cassette_slot = def.slot;
              this.audio.playSfx('cassette_equip');
              this.toast = `BATTLE BGM: CASSETTE #0${def.slot} EQUIPPED!`;
              this.toastTimer = 2.6;
            } else {
              this.audio.playSfx('ui_error');
              this.toast = `LOCKED — UNLOCKS AT ${def.unlockedAt}`;
              this.toastTimer = 2.6;
            }
          }
        }
      }
    } else if (tab === 'SYSTEM') {
      const sysCount = 7;
      if (this.input.isRepeated('up')) {
        this.contentIndex = (this.contentIndex + sysCount - 1) % sysCount;
        this.audio.playSfx('ui_cursor', { pitch: 1.05 });
      } else if (this.input.isRepeated('down')) {
        this.contentIndex = (this.contentIndex + 1) % sysCount;
        this.audio.playSfx('ui_cursor', { pitch: 0.95 });
      } else if (this.contentIndex <= 3) {
        const delta = this.input.isRepeated('left')
          ? -0.1
          : this.input.isRepeated('right')
            ? 0.1
            : 0;
        if (delta !== 0) {
          if (this.contentIndex === 0) {
            const next = Math.max(0, Math.min(1, this.audio.getMasterVolume() + delta));
            this.audio.setMasterVolume(next);
            this.toast = `MASTER VOLUME: ${Math.round(this.audio.getMasterVolume() * 100)}%`;
          } else if (this.contentIndex === 1) {
            const next = Math.max(0, Math.min(1, this.audio.getMusicVolume() + delta));
            this.audio.setMusicVolume(next);
            this.toast = `MUSIC VOLUME: ${Math.round(this.audio.getMusicVolume() * 100)}%`;
          } else if (this.contentIndex === 2) {
            const next = Math.max(0, Math.min(1, this.audio.getSfxVolume() + delta));
            this.audio.setSfxVolume(next);
            this.toast = `SFX VOLUME: ${Math.round(this.audio.getSfxVolume() * 100)}%`;
          } else {
            const next = Math.max(0, Math.min(1, this.audio.getAmbienceVolume() + delta));
            this.audio.setAmbienceVolume(next);
            this.toast = `AMBIENCE VOLUME: ${Math.round(this.audio.getAmbienceVolume() * 100)}%`;
          }
          this.audio.playSfx('ui_cursor', { pitch: delta > 0 ? 1.08 : 0.92 });
          this.toastTimer = 2.0;
        } else if (this.input.isJustPressed('confirm') && this.contentIndex === 0) {
          const muted = this.audio.toggleMute();
          this.toast = muted ? 'MASTER AUDIO MUTED' : 'MASTER AUDIO UNMUTED';
          this.toastTimer = 2.0;
        }
      } else if (this.contentIndex === 4 && (this.input.isJustPressed('confirm') || this.input.isJustPressed('right'))) {
        const nextMode = this.callbacks?.onCycleTouchControlsMode?.() ?? 'auto';
        this.audio.playSfx('light_switch');
        this.toast = `TOUCH CONTROLS: ${nextMode.toUpperCase()}`;
        this.toastTimer = 2.2;
      } else if (this.input.isJustPressed('confirm')) {
        if (this.contentIndex === 5) {
          const on = this.callbacks?.onToggleScanlines() ?? true;
          this.audio.playSfx('light_switch');
          this.toast = on ? 'CRT SCANLINES: ON' : 'CRT SCANLINES: OFF';
          this.toastTimer = 2.0;
        } else if (this.contentIndex === 6) {
          this.audio.sfx.playTapeRewind();
          const cb = this.callbacks;
          this.active = false;
          this.callbacks = null;
          cb?.onReturnToTitle();
        }
      }
    }
  }

  private useOrEquipPackItem(itemId: string | undefined): void {
    if (!itemId) return;
    const save = this.saves.getActiveSave();
    const item = getItemById(itemId);
    if (!save || !item) return;

    const sam = save.party[0];
    if (!sam) return;

    if (item.category === 'consumable' && (item.hp || item.hz)) {
      if (item.target === 'party') {
        for (const m of save.party) {
          if (item.hp) m.hp = Math.min(m.maxHp, m.hp + item.hp);
          if (item.hz) m.hz = Math.min(m.maxHz, m.hz + item.hz);
        }
      } else {
        if (item.hp) sam.hp = Math.min(sam.maxHp, sam.hp + item.hp);
        if (item.hz) sam.hz = Math.min(sam.maxHz, sam.hz + item.hz);
      }
      this.saves.removeItem(item.id, 1);
      this.audio.playSfx('skill_heal');
      this.toast = `USED ${item.name}!`;
      this.toastTimer = 2.2;
      const remaining = this.getPackEntries().length;
      if (this.contentIndex >= remaining) {
        this.contentIndex = Math.max(0, remaining - 1);
      }
    } else if (item.category === 'weapon' && (!item.user || item.user === 'sam')) {
      sam.weapon = item.id;
      this.audio.playSfx('ui_confirm');
      this.toast = `SAM EQUIPPED ${item.name}!`;
      this.toastTimer = 2.2;
    } else {
      this.audio.playSfx('ui_cursor', { pitch: 0.9 });
      this.toast = `${item.name} — KEY / UTILITY ITEM`;
      this.toastTimer = 2.0;
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    const save = this.saves.getActiveSave();
    if (!save) return;

    // Pitch-black full-screen cassette deck backdrop (Sheet 29)
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // 1. Top Header Bar (`HOMEBOUND (1995) • PAUSE MENU // PACK`)
    const tab = this.getCurrentTab();
    drawAnalogPanel(ctx, 6, 4, VIRTUAL_WIDTH - 12, 22, { borderWidth: 6 });
    drawPixelText(ctx, `HOMEBOUND (1995) • PAUSE MENU // ${tab}`, 16, 11, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
    });
    drawCassetteIcon(ctx, VIRTUAL_WIDTH - 36, 8, PALETTE.AMBER);

    // 2. Left Navigation Column (x=6, y=30, w=116, h=234)
    drawAnalogPanel(ctx, 6, 30, 116, 234, { borderWidth: 6 });

    PAUSE_TABS.forEach((label, idx) => {
      const by = 40 + idx * 24;
      const selected = idx === this.navIndex;
      const isNavFocused = this.focusPane === 'nav';

      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(16, by, 96, 19);
        ctx.strokeStyle = isNavFocused ? PALETTE.WHITE : PALETTE.AMBER;
        ctx.strokeRect(16.5, by + 0.5, 95, 18);
        drawPixelText(ctx, `▶ ${label}`, 24, by + 5, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
        });
      } else {
        ctx.strokeStyle = PALETTE.LIGHT_GRAY;
        ctx.strokeRect(16.5, by + 0.5, 95, 18);
        drawPixelText(ctx, `  ${label}`, 24, by + 5, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.WHITE,
        });
      }
    });

    // Bottom TIME & CASH mechanical odometers in left sidebar
    const odoY = 194;
    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(14, odoY - 5, 100, 1);

    drawPixelText(ctx, 'TIME', 16, odoY + 4, { font: FONT_UI, size: 7, color: PALETTE.MID_GRAY });
    drawPixelText(ctx, SaveManager.formatPlaytime(this.saves.getPlaytimeSeconds()), 112, odoY + 4, {
      font: FONT_DISPLAY,
      size: 7,
      color: PALETTE.WHITE,
      align: 'right',
    });

    drawPixelText(ctx, 'CASH', 16, odoY + 20, { font: FONT_UI, size: 7, color: PALETTE.MID_GRAY });
    drawPixelText(ctx, `${String(save.quarters).padStart(4, '0')}¢`, 112, odoY + 20, {
      font: FONT_DISPLAY,
      size: 7,
      color: PALETTE.CYAN,
      align: 'right',
    });

    drawPixelText(ctx, `DECK ${save.slot} // [X] BACK`, 64, 246, {
      font: FONT_UI,
      size: 6,
      color: PALETTE.MID_GRAY,
      align: 'center',
    });

    // 3. Top-Right Party Cassette Cards Strip (x=126, y=30, w=348, h=66)
    this.renderPartyStrip(ctx, save.party, 126, 30, 348, 66);

    // 4. Right Main Content Panel (x=126, y=100, w=348, h=116)
    drawAnalogPanel(ctx, 126, 100, 348, 116, { borderWidth: 6 });

    // 5. Bottom Description / Status Footer Panel (x=126, y=220, w=348, h=44)
    drawAnalogPanel(ctx, 126, 220, 348, 44, { borderWidth: 6 });

    if (tab === 'PACK') {
      this.renderPackTab(ctx);
    } else if (tab === 'STATUS') {
      this.renderStatusTab(ctx, save.party);
    } else if (tab === 'TUNES') {
      this.renderTunesTab(ctx, save.party);
    } else if (tab === 'TAPES') {
      this.renderTapesTab(ctx, save.lostTapes);
    } else if (tab === 'MAP') {
      this.renderMapTab(ctx);
    } else {
      this.renderSystemTab(ctx);
    }
  }

  private renderPartyStrip(
    ctx: CanvasRenderingContext2D,
    party: SavedPartyMember[],
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    const slotCount = 2; // Prologue party up to Sam & Danny (expandable to 4)
    const gap = 6;
    const cardW = Math.floor((w - gap * (slotCount - 1)) / slotCount);

    for (let i = 0; i < slotCount; i++) {
      const cx = x + i * (cardW + gap);
      const member = party[i];
      drawAnalogPanel(ctx, cx, y, cardW, h, { borderWidth: 5 });

      if (!member) {
        drawPixelText(ctx, '[EMPTY DECK SLOT]', cx + cardW / 2, y + 28, {
          font: FONT_UI,
          size: 7,
          color: PALETTE.DIM_GRAY,
          align: 'center',
        });
        continue;
      }

      // 1-bit portrait
      const pPath = PORTRAIT_BY_ID[member.id];
      ctx.strokeStyle = PALETTE.WHITE;
      ctx.strokeRect(cx + 9.5, y + 9.5, 41, 41);
      if (pPath) {
        this.sprites.draw(ctx, pPath, cx + 10, y + 10, 40, 40);
      }

      // Name, LV, HP (Amber), HZ (Cyan + segmented pips)
      const infoX = cx + 56;
      drawPixelText(ctx, member.name, infoX, y + 10, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
      });
      drawPixelText(ctx, `LV ${member.lv}`, cx + cardW - 10, y + 10, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.LIGHT_GRAY,
        align: 'right',
      });

      drawPixelText(ctx, `${member.hp}/${member.maxHp} HP`, infoX, y + 22, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.AMBER,
      });

      // Segmented Cyan HZ bar
      const pips = 8;
      const filled = Math.round((member.hz / Math.max(1, member.maxHz)) * pips);
      for (let p = 0; p < pips; p++) {
        ctx.fillStyle = p < filled ? PALETTE.CYAN : PALETTE.SLATE;
        ctx.fillRect(infoX + p * 8, y + 34, 6, 5);
      }

      drawPixelText(ctx, `${member.hz} HZ`, infoX, y + 43, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.CYAN,
      });
    }
  }

  private renderPackTab(ctx: CanvasRenderingContext2D): void {
    const entries = this.getPackEntries();
    drawPixelText(
      ctx,
      `BACKPACK INVENTORY // ITEMS ${String(entries.length).padStart(2, '0')}/20`,
      138,
      106,
      { font: FONT_UI, size: 7, color: PALETTE.LIGHT_GRAY }
    );
    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(136, 117, 328, 1);

    if (entries.length === 0) {
      drawPixelText(ctx, 'BACKPACK IS EMPTY', 300, 152, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.DIM_GRAY,
        align: 'center',
      });
    } else {
      // 2-column layout matching Sheet 29
      const colW = 158;
      entries.slice(0, 8).forEach((entry, idx) => {
        const col = Math.floor(idx / 4);
        const row = idx % 4;
        const ix = 138 + col * (colW + 10);
        const iy = 122 + row * 21;
        const selected = this.focusPane === 'content' && idx === this.contentIndex;
        const item = getItemById(entry.id);
        const name = item?.name ?? entry.id.toUpperCase();

        if (selected) {
          ctx.fillStyle = PALETTE.AMBER;
          ctx.fillRect(ix, iy, colW, 17);
        }

        if (item) {
          this.sprites.draw(ctx, item.icon, ix + 4, iy + 2, 13, 13);
        }

        const qtyStr = entry.qty > 1 ? ` x${entry.qty}` : '';
        drawPixelText(ctx, `${name}${qtyStr}`.slice(0, 17), ix + 21, iy + 4, {
          font: FONT_UI,
          size: 7,
          color: selected ? PALETTE.BLACK : PALETTE.WHITE,
        });
      });
    }

    // Bottom Item Description panel
    const activeEntry = entries[this.contentIndex];
    const activeItem = activeEntry ? getItemById(activeEntry.id) : undefined;
    drawPixelText(ctx, 'ITEM DESCRIPTION', 138, 226, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
    });

    const footerLine =
      this.toastTimer > 0 && this.toast
        ? this.toast
        : activeItem
          ? activeItem.desc.toUpperCase()
          : 'PRESS [Z] TO BROWSE & USE ITEMS';
    drawPixelText(ctx, footerLine.slice(0, 48), 138, 238, {
      font: FONT_UI,
      size: 7,
      color: this.toastTimer > 0 ? PALETTE.CYAN : PALETTE.WHITE,
    });
    if (footerLine.length > 48) {
      drawPixelText(ctx, footerLine.slice(48, 96), 138, 248, {
        font: FONT_UI,
        size: 7,
        color: PALETTE.LIGHT_GRAY,
      });
    }
  }

  private renderStatusTab(ctx: CanvasRenderingContext2D, party: SavedPartyMember[]): void {
    const member = party[this.contentIndex % Math.max(1, party.length)] ?? party[0];
    if (!member) return;

    drawPixelText(ctx, `STATUS // ${member.fullName.toUpperCase()}`, 138, 108, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.AMBER,
    });

    drawPixelText(
      ctx,
      `LV ${member.lv}   ATK ${member.atk}   DEF ${member.def}   SPD ${member.spd}`,
      138,
      126,
      { font: FONT_UI, size: 8, color: PALETTE.WHITE }
    );

    const wName = getItemById(member.weapon)?.name ?? member.weapon.toUpperCase();
    const aName = getItemById(member.armor)?.name ?? member.armor.toUpperCase();
    const accName = getItemById(member.accessory)?.name ?? member.accessory.toUpperCase();

    drawPixelText(ctx, `WEAPON:    ${wName}`, 138, 146, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
    });
    drawPixelText(ctx, `ARMOR:     ${aName}`, 138, 162, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
    });
    drawPixelText(ctx, `ACCESSORY: ${accName}`, 138, 178, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
    });

    drawPixelText(
      ctx,
      party.length > 1 ? '[▲/▼] SWITCH PARTY MEMBER' : 'SAM MERCER — SIGNAL SEEKER',
      138,
      238,
      { font: FONT_UI, size: 8, color: PALETTE.CYAN }
    );
  }

  private renderTunesTab(ctx: CanvasRenderingContext2D, party: SavedPartyMember[]): void {
    drawPixelText(ctx, 'RESONANCE TUNE SKILLS', 138, 108, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
    });

    let y = 124;
    for (const member of party) {
      const def = partyData.characters.find((c) => c.id === member.id);
      if (!def) continue;
      for (const skill of def.tuneSkills.slice(0, 2)) {
        if (y > 198) break;
        drawPixelText(ctx, `${member.name}: ${skill.name}`, 138, y, {
          font: FONT_UI,
          size: 7,
          color: PALETTE.AMBER,
        });
        drawPixelText(ctx, `${skill.hzCost} HZ`, 458, y, {
          font: FONT_UI,
          size: 7,
          color: PALETTE.CYAN,
          align: 'right',
        });
        drawPixelText(ctx, skill.effect.toUpperCase().slice(0, 48), 138, y + 9, {
          font: FONT_UI,
          size: 7,
          color: PALETTE.LIGHT_GRAY,
        });
        y += 22;
      }
    }

    drawPixelText(ctx, 'TUNE SKILLS SPEND HZ TO RAISE ENEMY CLARITY IN BATTLE.', 138, 238, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.MID_GRAY,
    });
  }

  private renderTapesTab(ctx: CanvasRenderingContext2D, lostTapes: string[]): void {
    const save = this.saves.getActiveSave();
    const overrides = this.audio.getCassetteOverrides();
    const equippedSlot = this.audio.getEquippedCassetteSlot();

    drawPixelText(
      ctx,
      `CASSETTE JUKEBOX OVERRIDES // TAPES (${lostTapes.length})`,
      138,
      106,
      {
        font: FONT_UI,
        size: 7,
        color: PALETTE.AMBER,
      }
    );
    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(136, 117, 328, 1);

    const rows: Array<{
      slot: number | null;
      label: string;
      unlocked: boolean;
      unlockedAt: string;
    }> = [
      {
        slot: null,
        label: 'DEFAULT — STANDARD BATTLE OST',
        unlocked: true,
        unlockedAt: 'DEFAULT',
      },
      ...overrides.map((c) => ({
        slot: c.slot,
        label: `#0${c.slot} — ${c.displayName.toUpperCase()}`,
        unlocked: this.audio.isCassetteUnlocked(c.slot, save),
        unlockedAt: c.unlockedAt,
      })),
    ];

    rows.forEach((row, idx) => {
      const ry = 122 + idx * 21;
      const selected = this.focusPane === 'content' && idx === this.contentIndex;
      const isEquipped = equippedSlot === row.slot;

      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(138, ry, 324, 18);
      } else {
        ctx.strokeStyle = isEquipped ? PALETTE.CYAN : PALETTE.DARK_GRAY;
        ctx.strokeRect(138.5, ry + 0.5, 323, 17);
      }

      const iconColor = selected
        ? PALETTE.BLACK
        : !row.unlocked
          ? PALETTE.DIM_GRAY
          : isEquipped
            ? PALETTE.CYAN
            : PALETTE.AMBER;
      drawCassetteIcon(ctx, 142, ry + 2, iconColor, !row.unlocked);

      drawPixelText(ctx, row.label.slice(0, 30), 168, ry + 5, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : row.unlocked ? PALETTE.WHITE : PALETTE.DIM_GRAY,
      });

      const badge = !row.unlocked ? '[LOCKED]' : isEquipped ? '[EQUIPPED]' : '[READY]';
      drawPixelText(ctx, badge, 456, ry + 5, {
        font: FONT_UI,
        size: 7,
        color: selected
          ? PALETTE.BLACK
          : !row.unlocked
            ? PALETTE.DIM_GRAY
            : isEquipped
              ? PALETTE.CYAN
              : PALETTE.LIGHT_GRAY,
        align: 'right',
      });
    });

    const footerMsg =
      this.toastTimer > 0 && this.toast
        ? this.toast
        : this.focusPane === 'content'
          ? '[Z] EQUIP BATTLE OVERRIDE   [X] BACK TO MENU'
          : 'PRESS [Z] TO EQUIP UNLOCKED CASSETTE BATTLE OVERRIDES (#01-#03)';
    drawPixelText(ctx, footerMsg.slice(0, 54), 138, 232, {
      font: FONT_UI,
      size: 7,
      color: this.toastTimer > 0 ? PALETTE.CYAN : PALETTE.WHITE,
    });
    const activeLabel =
      equippedSlot === null
        ? 'ACTIVE BATTLE BGM: STANDARD ACT I OST'
        : `ACTIVE BATTLE BGM: CASSETTE #0${equippedSlot} OVERRIDE`;
    drawPixelText(ctx, activeLabel, 138, 245, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
    });
  }

  private renderMapTab(ctx: CanvasRenderingContext2D): void {
    const mapId = this.callbacks?.getCurrentMapId() ?? 'mercer_house';
    drawPixelText(ctx, 'OAKHAVEN, NY (1995) // SECTOR RADAR', 138, 108, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
    });

    // Schematic pixel mini-map of Oakhaven
    ctx.strokeStyle = PALETTE.DARK_GRAY;
    ctx.strokeRect(142.5, 122.5, 316, 82);

    // Road line
    ctx.fillStyle = PALETTE.SLATE;
    ctx.fillRect(146, 174, 308, 12);

    const drawNode = (nx: number, ny: number, nw: number, nh: number, label: string, active: boolean): void => {
      ctx.fillStyle = active ? 'rgba(224, 145, 50, 0.28)' : PALETTE.PANEL_BG;
      ctx.fillRect(nx, ny, nw, nh);
      ctx.strokeStyle = active ? PALETTE.AMBER : PALETTE.LIGHT_GRAY;
      ctx.strokeRect(nx + 0.5, ny + 0.5, nw - 1, nh - 1);
      drawPixelText(ctx, label, nx + nw / 2, ny + Math.floor(nh / 2) - 4, {
        font: FONT_UI,
        size: 7,
        color: active ? PALETTE.AMBER : PALETTE.WHITE,
        align: 'center',
      });
    };

    drawNode(154, 134, 88, 32, 'MERCER HOUSE', mapId === 'mercer_house');
    drawNode(254, 126, 62, 22, 'OUTSKIRTS ▲', mapId === 'outskirts_culvert');
    drawNode(256, 154, 58, 18, 'PAYPHONE', mapId === 'oakhaven_town');
    drawNode(332, 134, 114, 32, 'OAKHAVEN DINER', mapId === 'oakhaven_town');

    const statusLine =
      mapId === 'mercer_house'
        ? 'CURRENT LOCATION: MERCER HOUSE INTERIOR'
        : mapId === 'outskirts_culvert'
          ? 'CURRENT LOCATION: OUTSKIRTS & STORM CULVERT'
          : 'CURRENT LOCATION: OAKHAVEN MAIN STREET (PAYPHONE & DINER)';
    drawPixelText(ctx, statusLine, 138, 238, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
    });
  }

  private renderSystemTab(ctx: CanvasRenderingContext2D): void {
    drawPixelText(ctx, 'AUDIO MIXER & SYSTEM DECK', 138, 105, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
    });

    const scanOn = this.callbacks?.isScanlinesEnabled() ?? true;
    const touchMode = (this.callbacks?.getTouchControlsMode?.() ?? 'auto').toUpperCase();
    const sliders: Array<{ label: string; value: number; muted?: boolean }> = [
      {
        label: 'MASTER',
        value: this.audio.isMuted() ? 0 : this.audio.getMasterVolume(),
        muted: this.audio.isMuted(),
      },
      { label: 'MUSIC', value: this.audio.getMusicVolume() },
      { label: 'SFX', value: this.audio.getSfxVolume() },
      { label: 'AMBIENCE', value: this.audio.getAmbienceVolume() },
    ];

    const rowStep = 13;
    const rowH = 12;
    const startY = 116;

    // 4 interactive analog volume slider rows (indices 0..3)
    sliders.forEach((slider, idx) => {
      const ry = startY + idx * rowStep;
      const selected = this.focusPane === 'content' && idx === this.contentIndex;

      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(138, ry, 324, rowH);
      } else {
        ctx.strokeStyle = PALETTE.DARK_GRAY;
        ctx.strokeRect(138.5, ry + 0.5, 323, rowH - 1);
      }

      drawPixelText(ctx, `${selected ? '▶' : ' '} ${slider.label}`, 144, ry + 2, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : PALETTE.WHITE,
      });

      // 10-segment tactile mixer meter
      const barX = 244;
      const segs = 10;
      const lit = Math.round(slider.value * segs);
      for (let s = 0; s < segs; s++) {
        ctx.fillStyle =
          s < lit
            ? selected
              ? PALETTE.BLACK
              : idx === 0
                ? PALETTE.AMBER
                : PALETTE.CYAN
            : selected
              ? 'rgba(0, 0, 0, 0.25)'
              : PALETTE.SLATE;
        ctx.fillRect(barX + s * 14, ry + 3, 11, 6);
      }

      const pctText = slider.muted ? 'MUTE' : `${Math.round(slider.value * 100)}%`;
      drawPixelText(ctx, pctText, 456, ry + 2, {
        font: FONT_UI,
        size: 7,
        color: selected ? PALETTE.BLACK : slider.muted ? PALETTE.CRIMSON : PALETTE.CYAN,
        align: 'right',
      });
    });

    // Bottom 3 system action rows (indices 4..6)
    const actions = [
      { label: `TOUCH CONTROLS: ${touchMode}`, danger: false, accent: true },
      { label: `CRT SCANLINES: ${scanOn ? 'ON' : 'OFF'}`, danger: false, accent: false },
      { label: 'EJECT TAPE & RETURN TO TITLE', danger: true, accent: false },
    ];
    actions.forEach((act, offset) => {
      const idx = 4 + offset;
      const ry = startY + idx * rowStep;
      const selected = this.focusPane === 'content' && idx === this.contentIndex;

      if (selected) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(138, ry, 324, rowH);
        drawPixelText(ctx, `▶ ${act.label}`, 144, ry + 2, {
          font: FONT_UI,
          size: 7,
          color: PALETTE.BLACK,
        });
      } else {
        ctx.strokeStyle = PALETTE.DARK_GRAY;
        ctx.strokeRect(138.5, ry + 0.5, 323, rowH - 1);
        drawPixelText(ctx, `  ${act.label}`, 144, ry + 2, {
          font: FONT_UI,
          size: 7,
          color: act.danger ? PALETTE.CRIMSON : act.accent ? PALETTE.CYAN : PALETTE.WHITE,
        });
      }
    });

    const msg =
      this.toastTimer > 0 && this.toast
        ? this.toast
        : this.focusPane === 'content' && this.contentIndex <= 3
          ? '[◀/▶] ADJUST VOLUME   [Z] MUTE MASTER   [X] BACK'
          : this.focusPane === 'content' && this.contentIndex === 4
            ? '[Z] CYCLE TOUCH CONTROLS (AUTO / ON / OFF)   [X] BACK'
            : 'ARROWS/WASD: MOVE  |  Z/ENTER: ACT  |  X/SHIFT: RUN  |  C/ESC: MENU';
    drawPixelText(ctx, msg.slice(0, 56), 138, 238, {
      font: FONT_UI,
      size: 7,
      color: this.toastTimer > 0 ? PALETTE.CYAN : PALETTE.LIGHT_GRAY,
    });
  }
}
