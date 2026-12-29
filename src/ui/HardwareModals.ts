import { AUDIO_CUE_SHEET, AudioManager } from '../audio/AudioManager';
import { getItemById } from '../engine/ItemCatalog';
import {
  SaveManager,
  TAPE_SLOTS,
  type SaveSlotData,
  type TapeSlotId,
} from '../engine/SaveManager';

export interface HardwareModalsCallbacks {
  onLoadedTape: (save: SaveSlotData) => void;
  onReturnToTitle: () => void;
  onStateChanged: () => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
  onOpenMap?: () => void;
  isDpadEnabled?: () => boolean;
  onToggleDpad?: (enabled: boolean) => void;
}

type DeckTab = 'tapes' | 'pack' | 'audio';

/**
 * Touch-First 1-Bit Analog Hardware Modals (`src/ui/HardwareModals.ts`):
 * - Cassette Deck Modal: Battle Cassette Jukebox (#01-#03), Pack/Party Healing, Audio Sliders
 * - 3-Slot Save Deck Modal: TAPE A / TAPE B / TAPE C [REC] & [LOAD] + iframe storage notice
 * - End of Zone 1 / Act I Demo Celebration Modal
 */
export class HardwareModals {
  private readonly modalRoot: HTMLElement;
  private readonly toastRoot: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: HardwareModalsCallbacks;

  private activeKind: 'none' | 'deck' | 'save' | 'act_end' = 'none';
  private deckTab: DeckTab = 'tapes';
  private toastTimer: number | null = null;

  constructor(
    modalRoot: HTMLElement,
    toastRoot: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: HardwareModalsCallbacks
  ) {
    this.modalRoot = modalRoot;
    this.toastRoot = toastRoot;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
  }

  public isOpen(): boolean {
    return this.activeKind !== 'none';
  }

  public close(): void {
    if (this.activeKind === 'save') {
      this.audio.playSfx('ui_cancel');
    }
    this.activeKind = 'none';
    this.modalRoot.classList.remove('open');
    this.modalRoot.innerHTML = '';
  }

  public showToast(text: string, accent: 'amber' | 'cyan' = 'amber'): void {
    this.toastRoot.innerHTML = `
      <div class="vn-toast accent-${accent}">
        <span class="vn-toast-dot"></span>
        <span>[${text.toUpperCase()}]</span>
      </div>
    `;
    this.toastRoot.classList.add('visible');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastRoot.classList.remove('visible');
      this.toastTimer = null;
    }, 3200);
  }

  public openDeck(initialTab: DeckTab = 'tapes'): void {
    this.activeKind = 'deck';
    this.deckTab = initialTab;
    this.modalRoot.classList.add('open');
    this.renderDeck();
  }

  public openSaveDeck(): void {
    this.activeKind = 'save';
    this.modalRoot.classList.add('open');
    void this.audio.playCue('SAVE_DECK');
    this.renderSaveDeck();
  }

  public openActEnd(): void {
    this.activeKind = 'act_end';
    this.modalRoot.classList.add('open');
    this.modalRoot.innerHTML = `
      <div class="hw-modal-backdrop">
        <div class="hw-modal">
          <div class="hw-modal-head">
            <span>SIGNAL LOCKED // END OF ZONE 1 DEMO</span>
          </div>
          <div class="hw-modal-body hw-act-end-body">
            <p class="hw-lead">THE CULVERT FLOODGATES ARE CLEAR.</p>
            <p>Danny's 89.4 MHz signal rings steady from the northern Radio Tower. Your tape is ready for Act II.</p>
            <div class="hw-btn-row">
              <button type="button" class="vn-action-btn accent-amber" data-act="save">[ SAVE TAPE ]</button>
              <button type="button" class="vn-action-btn accent-cyan" data-act="keep">[ KEEP EXPLORING ]</button>
              <button type="button" class="vn-action-btn" data-act="title">[ RETURN TO TITLE ]</button>
            </div>
          </div>
        </div>
      </div>
    `;
    this.modalRoot.querySelector('[data-act="save"]')?.addEventListener('click', () => {
      this.audio.playSfx('ui_confirm');
      this.openSaveDeck();
    });
    this.modalRoot.querySelector('[data-act="keep"]')?.addEventListener('click', () => {
      this.audio.playSfx('ui_confirm');
      this.close();
    });
    this.modalRoot.querySelector('[data-act="title"]')?.addEventListener('click', () => {
      this.audio.playSfx('ui_cancel');
      this.close();
      this.cb.onReturnToTitle();
    });
  }

  private renderDeck(): void {
    const save = this.saves.getActiveSave();
    const equippedSlot = this.audio.getEquippedCassetteSlot();

    let bodyHtml = '';
    if (this.deckTab === 'tapes') {
      const overrides = AUDIO_CUE_SHEET.cassetteOverrides;
      const cards = overrides
        .map((c) => {
          const unlocked =
            Boolean(save?.inventory[c.cassetteItemId]) ||
            Boolean(save?.flags[`has_cassette_0${c.slot}`]);
          const equipped = equippedSlot === c.slot;
          return `
            <div class="hw-list-row ${equipped ? 'active-row' : ''}">
              <div class="hw-row-info">
                <strong>${c.displayName.toUpperCase()}</strong>
                <span>${unlocked ? `UNLOCKED (${c.unlockedAt})` : `LOCKED — FIND AT ${c.unlockedAt}`}</span>
              </div>
              <button type="button" class="vn-mini-btn ${equipped ? 'amber' : 'cyan'}" data-equip-slot="${c.slot}" ${unlocked ? '' : 'disabled'}>
                ${equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : 'LOCKED'}
              </button>
            </div>
          `;
        })
        .join('');

      bodyHtml = `
        <p class="hw-hint">Equip any collected Lost Cassette to override standard Drift battle music:</p>
        <div class="hw-list">
          <div class="hw-list-row ${equippedSlot === null ? 'active-row' : ''}">
            <div class="hw-row-info">
              <strong>DEFAULT BATTLE OST (PUDDLE REFLECTION)</strong>
              <span>Standard Act I Drift encounter theme</span>
            </div>
            <button type="button" class="vn-mini-btn ${equippedSlot === null ? 'amber' : ''}" data-equip-slot="default">
              ${equippedSlot === null ? 'ACTIVE' : 'SELECT'}
            </button>
          </div>
          ${cards}
        </div>
      `;
    } else if (this.deckTab === 'pack') {
      const party = save?.party ?? [];
      const invEntries = Object.entries(save?.inventory ?? {}).filter(([, qty]) => qty > 0);
      const consumables = invEntries
        .map(([id, qty]) => ({ item: getItemById(id), qty }))
        .filter((e) => e.item && e.item.category === 'consumable');

      const partyHtml = party
        .map(
          (m) => `
          <div class="hw-list-row">
            <div class="hw-row-info">
              <strong>${m.name.toUpperCase()} // LV.${m.lv}</strong>
              <span>HP ${m.hp}/${m.maxHp} • SIG ${m.hz}/${m.maxHz} • ATK ${m.atk} DEF ${m.def}</span>
            </div>
          </div>
        `
        )
        .join('');

      const itemHtml =
        consumables.length > 0
          ? consumables
              .map(
                ({ item, qty }) => `
            <div class="hw-list-row">
              <div class="hw-row-info">
                <strong>${item!.name.toUpperCase()} ×${qty}</strong>
                <span>${item!.desc}</span>
              </div>
              <button type="button" class="vn-mini-btn amber" data-use-item="${item!.id}">USE</button>
            </div>
          `
              )
              .join('')
          : '<p class="hw-hint">No consumable healing items in pack. Rest at the Bus Stop Camp Lantern to restore full HP/SIG.</p>';

      bodyHtml = `
        <div class="hw-subhead">ACTIVE PARTY (${save?.quarters ?? 0} ¢)</div>
        <div class="hw-list">${partyHtml}</div>
        <div class="hw-subhead">PACK SUPPLIES</div>
        <div class="hw-list">${itemHtml}</div>
      `;
    } else {
      const slider = (id: 'master' | 'music' | 'sfx' | 'ambience', label: string, val: number) => `
        <label class="hw-slider-row">
          <span>${label}</span>
          <input type="range" min="0" max="100" value="${Math.round(val * 100)}" data-vol="${id}" />
          <strong>${Math.round(val * 100)}%</strong>
        </label>
      `;
      const dpadOn = Boolean(this.cb.isDpadEnabled?.());
      bodyHtml = `
        <div class="hw-sliders">
          ${slider('master', 'MASTER VOLUME', this.audio.getMasterVolume())}
          ${slider('music', 'DISC 1 MUSIC', this.audio.getMusicVolume())}
          ${slider('sfx', 'RETRO SFX', this.audio.getSfxVolume())}
          ${slider('ambience', 'AMBIENCE BED', this.audio.getAmbienceVolume())}
        </div>
        <div class="hw-list" style="margin-top:12px;">
          <div class="hw-list-row">
            <div class="hw-row-info">
              <strong>THUMB D-PAD OVERLAY</strong>
              <span>Optional translucent on-screen directional pad</span>
            </div>
            <button type="button" class="vn-mini-btn ${dpadOn ? 'amber' : 'cyan'}" data-act="toggle-dpad">
              ${dpadOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
        <div class="hw-btn-row" style="margin-top:14px;">
          <button type="button" class="vn-action-btn accent-cyan" data-act="open-map">[ SIGNAL MAP ]</button>
          <button type="button" class="vn-action-btn accent-amber" data-act="open-save">[ SAVE DECK ]</button>
          <button type="button" class="vn-action-btn accent-danger" data-act="return-title">[ EJECT TAPE &amp; TITLE ]</button>
        </div>
      `;
    }

    this.modalRoot.innerHTML = `
      <div class="hw-modal-backdrop" data-close="backdrop">
        <div class="hw-modal">
          <div class="hw-modal-head">
            <span>CASSETTE DECK // SYSTEM</span>
            <button type="button" class="vn-mini-btn" data-close="btn">CLOSE [X]</button>
          </div>
          <div class="hw-tabs">
            <button type="button" class="hw-tab ${this.deckTab === 'tapes' ? 'active' : ''}" data-tab="tapes">TAPES</button>
            <button type="button" class="hw-tab ${this.deckTab === 'pack' ? 'active' : ''}" data-tab="pack">PARTY</button>
            <button type="button" class="hw-tab ${this.deckTab === 'audio' ? 'active' : ''}" data-tab="audio">SYS</button>
            <button type="button" class="hw-tab" data-act="open-map">MAP</button>
            <button type="button" class="hw-tab" data-act="open-save">SAVE</button>
          </div>
          <div class="hw-modal-body">${bodyHtml}</div>
        </div>
      </div>
    `;

    this.bindCommonClose();
    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.playSfx('ui_cursor');
        this.deckTab = btn.dataset.tab as DeckTab;
        this.renderDeck();
      });
    });

    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-equip-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.equipSlot!;
        const slot = val === 'default' ? null : Number(val);
        this.audio.setEquippedCassetteSlot(slot);
        this.saves.setFlag('equipped_cassette_slot', slot ?? 0);
        this.audio.playSfx('cassette_equip');
        this.cb.onShowToast(
          slot ? `LOADED BATTLE CASSETTE #0${slot}!` : 'RESTORED DEFAULT BATTLE OST',
          'amber'
        );
        this.renderDeck();
      });
    });

    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-use-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const itemId = btn.dataset.useItem!;
        const item = getItemById(itemId);
        const activeSave = this.saves.getActiveSave();
        if (!item || !activeSave || !this.saves.removeItem(itemId, 1)) return;
        for (const m of activeSave.party) {
          if (item.hp) m.hp = Math.min(m.maxHp, m.hp + item.hp);
          if (item.hz) m.hz = Math.min(m.maxHz, m.hz + item.hz);
        }
        this.audio.playSfx('skill_heal');
        this.cb.onShowToast(`USED ${item.name.toUpperCase()}`, 'cyan');
        this.cb.onStateChanged();
        this.renderDeck();
      });
    });

    this.modalRoot.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const bus = inp.dataset.vol as 'master' | 'music' | 'sfx' | 'ambience';
        const v = Number(inp.value) / 100;
        if (bus === 'master') this.audio.setMasterVolume(v);
        else if (bus === 'music') this.audio.setMusicVolume(v);
        else if (bus === 'sfx') this.audio.setSfxVolume(v);
        else this.audio.setAmbienceVolume(v);
        const strong = inp.parentElement?.querySelector('strong');
        if (strong) strong.textContent = `${inp.value}%`;
      });
    });

    this.modalRoot.querySelector('[data-act="toggle-dpad"]')?.addEventListener('click', () => {
      const next = !Boolean(this.cb.isDpadEnabled?.());
      this.cb.onToggleDpad?.(next);
      this.audio.playSfx('ui_confirm');
      this.cb.onShowToast(`THUMB D-PAD: ${next ? 'ENABLED' : 'HIDDEN'}`, 'cyan');
      this.renderDeck();
    });

    this.modalRoot.querySelectorAll('[data-act="open-map"]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.audio.playSfx('ui_confirm');
        this.close();
        this.cb.onOpenMap?.();
      })
    );

    this.modalRoot.querySelectorAll('[data-act="open-save"]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.audio.playSfx('ui_confirm');
        this.openSaveDeck();
      })
    );

    this.modalRoot.querySelector('[data-act="return-title"]')?.addEventListener('click', () => {
      this.audio.playSfx('tape_load');
      this.saves.ejectActiveTape();
      this.close();
      this.cb.onReturnToTitle();
    });
  }

  private renderSaveDeck(): void {
    const warn = this.saves.isUsingMemoryFallback()
      ? '<div class="hw-warn">BROWSER IFRAME STORAGE BLOCKED — SESSION MEMORY FALLBACK ACTIVE.</div>'
      : '';

    const slotsHtml = TAPE_SLOTS.map((slotId: TapeSlotId) => {
      const data = this.saves.getSlot(slotId);
      const lead = data?.party[0];
      const info = data
        ? `${data.zoneName.toUpperCase()} • LV.${lead?.lv ?? 1} • ${SaveManager.formatPlaytime(data.playtimeSeconds)}`
        : '[ EMPTY CASSETTE SLOT ]';
      return `
        <div class="hw-list-row">
          <div class="hw-row-info">
            <strong>TAPE ${slotId}</strong>
            <span>${info}</span>
          </div>
          <div class="hw-slot-btns">
            <button type="button" class="vn-mini-btn amber" data-save-slot="${slotId}">[REC]</button>
            <button type="button" class="vn-mini-btn cyan" data-load-slot="${slotId}" ${data ? '' : 'disabled'}>[LOAD]</button>
          </div>
        </div>
      `;
    }).join('');

    this.modalRoot.innerHTML = `
      <div class="hw-modal-backdrop" data-close="backdrop">
        <div class="hw-modal">
          <div class="hw-modal-head">
            <span>CASSETTE SAVE DECK // TAPE A-C</span>
            <button type="button" class="vn-mini-btn" data-close="btn">CLOSE [X]</button>
          </div>
          <div class="hw-modal-body">
            ${warn}
            <div class="hw-list">${slotsHtml}</div>
          </div>
        </div>
      </div>
    `;

    this.bindCommonClose();
    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-save-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.saveSlot as TapeSlotId;
        this.saves.healActiveParty();
        this.saves.saveActiveToSlot(slot);
        this.audio.playSfx('tape_save');
        this.cb.onShowToast(`SAVED TO TAPE ${slot} // HP RESTORED`, 'amber');
        this.cb.onStateChanged();
        this.renderSaveDeck();
      });
    });

    this.modalRoot.querySelectorAll<HTMLButtonElement>('[data-load-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.loadSlot as TapeSlotId;
        const loaded = this.saves.loadSlot(slot);
        if (!loaded) return;
        this.audio.playSfx('tape_load');
        this.close();
        this.cb.onLoadedTape(loaded);
      });
    });
  }

  private bindCommonClose(): void {
    this.modalRoot.querySelector('[data-close="btn"]')?.addEventListener('click', () => {
      this.audio.playSfx('ui_cancel');
      this.close();
    });
    this.modalRoot.querySelector('[data-close="backdrop"]')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        this.audio.playSfx('ui_cancel');
        this.close();
      }
    });
  }
}
