import partyData from '../data/party.json';
import zonesData from '../data/zones_and_world.json';

export type TapeSlotId = 'A' | 'B' | 'C';

export const TAPE_SLOTS: readonly TapeSlotId[] = ['A', 'B', 'C'];

export interface SavedPartyMember {
  id: string;
  name: string;
  fullName: string;
  lv: number;
  exp: number;
  hp: number;
  maxHp: number;
  hz: number;
  maxHz: number;
  atk: number;
  def: number;
  spd: number;
  weapon: string;
  armor: string;
  accessory: string;
}

export interface SaveSlotData {
  version: 1;
  slot: TapeSlotId;
  zoneId: string;
  mapId: string;
  zoneName: string;
  act: string;
  playerPos: {
    x: number;
    y: number;
    facing: 'down' | 'up' | 'left' | 'right';
  };
  party: SavedPartyMember[];
  quarters: number;
  inventory: Record<string, number>;
  lostTapes: string[];
  flags: Record<string, boolean | number | string>;
  playtimeSeconds: number;
  savedAt: string;
}

interface StoredSaveEnvelope {
  version: 1;
  slots: Record<TapeSlotId, SaveSlotData | null>;
}

const STORAGE_KEY = 'homebound_1995_save_slots_v1';
const STORAGE_PROBE_KEY = 'homebound_1995_storage_probe';

/**
 * 3-slot TAPE A / TAPE B / TAPE C localStorage serializer + playtime odometer,
 * hardened for sandboxed iframes (e.g., itch.io) with automatic in-memory fallback.
 */
export class SaveManager {
  private slots: Record<TapeSlotId, SaveSlotData | null> = {
    A: null,
    B: null,
    C: null,
  };

  private activeSlot: TapeSlotId | null = null;
  private activeSave: SaveSlotData | null = null;
  private odometerRunning = false;
  private odometerSeconds = 0;

  private persistentStorageAvailable = false;
  private readonly memoryFallback = new Map<string, string>();

  constructor() {
    this.persistentStorageAvailable = this.probeLocalStorage();
    this.hydrateFromStorage();
  }

  /**
   * Verify `localStorage` is actually readable & writable (many browsers block
   * iframe `localStorage` on itch.io with SecurityError or QuotaExceededError).
   */
  private probeLocalStorage(): boolean {
    try {
      const storage = window.localStorage;
      if (!storage) return false;
      storage.setItem(STORAGE_PROBE_KEY, '1');
      const val = storage.getItem(STORAGE_PROBE_KEY);
      storage.removeItem(STORAGE_PROBE_KEY);
      return val === '1';
    } catch {
      return false;
    }
  }

  public isPersistentStorageAvailable(): boolean {
    return this.persistentStorageAvailable;
  }

  public isUsingMemoryFallback(): boolean {
    return !this.persistentStorageAvailable;
  }

  private safeReadRaw(): string | null {
    if (this.persistentStorageAvailable) {
      try {
        return window.localStorage.getItem(STORAGE_KEY);
      } catch {
        this.persistentStorageAvailable = false;
      }
    }
    return this.memoryFallback.get(STORAGE_KEY) ?? null;
  }

  private safeWriteRaw(serialized: string): boolean {
    this.memoryFallback.set(STORAGE_KEY, serialized);
    if (this.persistentStorageAvailable) {
      try {
        window.localStorage.setItem(STORAGE_KEY, serialized);
        return true;
      } catch {
        this.persistentStorageAvailable = false;
        return false;
      }
    }
    return false;
  }

  private hydrateFromStorage(): void {
    try {
      const raw = this.safeReadRaw();
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<StoredSaveEnvelope>;
      if (parsed.version !== 1 || !parsed.slots) return;

      for (const slot of TAPE_SLOTS) {
        const candidate = parsed.slots[slot];
        if (this.isValidSaveSlot(candidate, slot)) {
          if (!candidate.mapId) {
            candidate.mapId = 'mercer_house';
          }
          this.slots[slot] = candidate;
        }
      }
    } catch {
      // Gracefully recover if storage is unavailable or corrupted
      this.slots = { A: null, B: null, C: null };
    }
  }

  private isValidSaveSlot(value: unknown, expectedSlot: TapeSlotId): value is SaveSlotData {
    if (!value || typeof value !== 'object') return false;
    const obj = value as Partial<SaveSlotData>;
    return (
      obj.version === 1 &&
      obj.slot === expectedSlot &&
      typeof obj.zoneId === 'string' &&
      typeof obj.zoneName === 'string' &&
      typeof obj.playtimeSeconds === 'number' &&
      Array.isArray(obj.party)
    );
  }

  private persistToStorage(): boolean {
    try {
      const envelope: StoredSaveEnvelope = {
        version: 1,
        slots: this.slots,
      };
      return this.safeWriteRaw(JSON.stringify(envelope));
    } catch {
      this.persistentStorageAvailable = false;
      return false;
    }
  }

  /**
   * Build initial Prologue (Oakhaven 1995) tape data from `src/data/party.json`
   * and `src/data/zones_and_world.json`.
   */
  public buildInitialSave(slot: TapeSlotId): SaveSlotData {
    const startZone =
      zonesData.zones.find((z) => z.id === 'zone_00_oakhaven') ?? zonesData.zones[0];

    const startingParty: SavedPartyMember[] = partyData.characters
      .filter((c) => c.id === 'sam')
      .map((c) => ({
        id: c.id,
        name: c.name,
        fullName: c.fullName,
        lv: c.baseStats.lv,
        exp: 0,
        hp: c.baseStats.hp,
        maxHp: c.baseStats.hp,
        hz: c.baseStats.hz,
        maxHz: c.baseStats.hz,
        atk: c.baseStats.atk,
        def: c.baseStats.def,
        spd: c.baseStats.spd,
        weapon: c.startingGear.weapon,
        armor: c.startingGear.armor,
        accessory: c.startingGear.accessory,
      }));

    return {
      version: 1,
      slot,
      zoneId: startZone?.id ?? 'zone_00_oakhaven',
      mapId: 'mercer_house',
      zoneName: 'MERCER HOUSE',
      act: startZone?.act ?? 'Prologue',
      playerPos: { x: 23, y: 7, facing: 'down' },
      party: startingParty,
      quarters: 45,
      inventory: {
        bandage_roll: 1,
        blank_cassette_tape: 1,
      },
      lostTapes: [],
      flags: {
        prologue_started: true,
        october_14_1995: true,
        has_walkie: true,
      },
      playtimeSeconds: 0,
      savedAt: new Date().toISOString(),
    };
  }

  /**
   * Add Danny Mercer to the active party roster when he teams up with Sam.
   */
  public recruitMember(memberId: string): boolean {
    if (!this.activeSave) return false;
    if (this.activeSave.party.some((m) => m.id === memberId)) return false;
    const def = partyData.characters.find((c) => c.id === memberId);
    if (!def) return false;
    this.activeSave.party.push({
      id: def.id,
      name: def.name,
      fullName: def.fullName,
      lv: def.baseStats.lv,
      exp: 0,
      hp: def.baseStats.hp,
      maxHp: def.baseStats.hp,
      hz: def.baseStats.hz,
      maxHz: def.baseStats.hz,
      atk: def.baseStats.atk,
      def: def.baseStats.def,
      spd: def.baseStats.spd,
      weapon: def.startingGear.weapon,
      armor: def.startingGear.armor,
      accessory: def.startingGear.accessory,
    });
    return true;
  }

  public healActiveParty(): void {
    if (!this.activeSave) return;
    for (const m of this.activeSave.party) {
      m.hp = m.maxHp;
      m.hz = m.maxHz;
    }
  }

  public addItem(itemId: string, qty = 1): void {
    if (!this.activeSave) return;
    this.activeSave.inventory[itemId] = (this.activeSave.inventory[itemId] ?? 0) + qty;
  }

  public removeItem(itemId: string, qty = 1): boolean {
    if (!this.activeSave) return false;
    const cur = this.activeSave.inventory[itemId] ?? 0;
    if (cur < qty) return false;
    const next = cur - qty;
    if (next <= 0) {
      delete this.activeSave.inventory[itemId];
    } else {
      this.activeSave.inventory[itemId] = next;
    }
    return true;
  }

  public setFlag(key: string, value: boolean | number | string): void {
    if (!this.activeSave) return;
    this.activeSave.flags[key] = value;
  }

  public getFlag(key: string): boolean | number | string | undefined {
    return this.activeSave?.flags[key];
  }

  public saveActiveToSlot(slot: TapeSlotId): SaveSlotData | null {
    if (!this.activeSave) return null;
    this.activeSlot = slot;
    this.activeSave.slot = slot;
    this.activeSave.playtimeSeconds = Math.floor(this.odometerSeconds);
    this.activeSave.savedAt = new Date().toISOString();
    this.slots[slot] = structuredClone(this.activeSave);
    this.persistToStorage();
    return this.slots[slot];
  }

  public getSlot(slot: TapeSlotId): SaveSlotData | null {
    return this.slots[slot];
  }

  public listSlots(): Array<{ slot: TapeSlotId; data: SaveSlotData | null }> {
    return TAPE_SLOTS.map((slot) => ({ slot, data: this.slots[slot] }));
  }

  public hasAnySave(): boolean {
    return TAPE_SLOTS.some((slot) => this.slots[slot] !== null);
  }

  public getMostRecentSlot(): TapeSlotId | null {
    let latestSlot: TapeSlotId | null = null;
    let latestTime = -1;
    for (const slot of TAPE_SLOTS) {
      const data = this.slots[slot];
      if (!data) continue;
      const ts = Date.parse(data.savedAt) || 0;
      if (ts >= latestTime) {
        latestTime = ts;
        latestSlot = slot;
      }
    }
    return latestSlot;
  }

  /**
   * Record a brand-new tape into the chosen slot and start its playtime odometer.
   */
  public createNewTape(slot: TapeSlotId): SaveSlotData {
    const fresh = this.buildInitialSave(slot);
    this.slots[slot] = fresh;
    this.activeSlot = slot;
    this.activeSave = structuredClone(fresh);
    this.odometerSeconds = 0;
    this.odometerRunning = true;
    this.persistToStorage();
    return this.activeSave;
  }

  /**
   * Load an existing tape slot and resume its playtime odometer.
   */
  public loadSlot(slot: TapeSlotId): SaveSlotData | null {
    const existing = this.slots[slot];
    if (!existing) return null;
    this.activeSlot = slot;
    this.activeSave = structuredClone(existing);
    this.odometerSeconds = existing.playtimeSeconds;
    this.odometerRunning = true;
    return this.activeSave;
  }

  /**
   * Save the currently loaded tape back into its slot with updated playtime.
   */
  public saveActiveTape(): SaveSlotData | null {
    if (!this.activeSlot || !this.activeSave) return null;
    this.activeSave.playtimeSeconds = Math.floor(this.odometerSeconds);
    this.activeSave.savedAt = new Date().toISOString();
    this.slots[this.activeSlot] = structuredClone(this.activeSave);
    this.persistToStorage();
    return this.slots[this.activeSlot];
  }

  public saveToSlot(slot: TapeSlotId, data: SaveSlotData): SaveSlotData {
    const copy: SaveSlotData = {
      ...structuredClone(data),
      slot,
      savedAt: new Date().toISOString(),
    };
    this.slots[slot] = copy;
    this.persistToStorage();
    return copy;
  }

  public deleteSlot(slot: TapeSlotId): void {
    this.slots[slot] = null;
    if (this.activeSlot === slot) {
      this.activeSlot = null;
      this.activeSave = null;
      this.odometerRunning = false;
      this.odometerSeconds = 0;
    }
    this.persistToStorage();
  }

  public ejectActiveTape(): void {
    if (this.activeSlot && this.activeSave) {
      this.saveActiveTape();
    }
    this.odometerRunning = false;
    this.activeSlot = null;
    this.activeSave = null;
  }

  public getActiveSlot(): TapeSlotId | null {
    return this.activeSlot;
  }

  public getActiveSave(): SaveSlotData | null {
    return this.activeSave;
  }

  public startOdometer(startSeconds?: number): void {
    if (typeof startSeconds === 'number') {
      this.odometerSeconds = Math.max(0, startSeconds);
    }
    this.odometerRunning = true;
  }

  public pauseOdometer(): void {
    this.odometerRunning = false;
  }

  public isOdometerRunning(): boolean {
    return this.odometerRunning;
  }

  public tickOdometer(dt: number): void {
    if (!this.odometerRunning) return;
    this.odometerSeconds += dt;
    if (this.activeSave) {
      this.activeSave.playtimeSeconds = Math.floor(this.odometerSeconds);
    }
  }

  public getPlaytimeSeconds(): number {
    return Math.floor(this.odometerSeconds);
  }

  /**
   * Formats odometer seconds as `MM:SS` (e.g. `14:22`) or `HH:MM:SS` once >= 1 hour.
   */
  public static formatPlaytime(totalSeconds: number): string {
    const safe = Math.max(0, Math.floor(totalSeconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const seconds = safe % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(seconds).padStart(2, '0');
    if (hours > 0) {
      return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
  }
}
