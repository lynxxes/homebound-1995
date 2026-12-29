import cueSheetRaw from '../data/audio_cue_sheet.json';
import ostData from '../data/ost_tracks.json';
import { resolveEncodedAudioUrl } from '../engine/AssetUrl';
import type { SaveSlotData } from '../engine/SaveManager';
import { AmbienceEngine, type AmbienceId } from './AmbienceEngine';
import { SfxSynth, type SfxId } from './SfxSynth';

export type { AmbienceId } from './AmbienceEngine';
export type { SfxId, VoiceCharacter } from './SfxSynth';

const AUDIO_SETTINGS_KEY = 'homebound_1995_audio_settings_v1';

export interface AudioVolumeSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  muted: boolean;
}

export interface CueTrackDef {
  id: string;
  ostNumber: string;
  title: string;
  filename: string;
  category: string;
  loop: boolean;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
  leitmotif: string;
  cassetteItemId?: string;
}

export interface SceneCueDef {
  cueId: string;
  trackId: string;
  trigger: string;
  crossfadeMs: number;
  respectsCassetteOverride?: boolean;
}

export interface CassetteOverrideDef {
  slot: number;
  cassetteItemId: string;
  displayName: string;
  trackId: string;
  unlockedAt: string;
}

export interface AudioCueSheet {
  project: string;
  schemaVersion: string;
  discCoverage: string;
  audioBaseDir: string;
  sourceDriveFolder: string;
  defaultCrossfadeMs: number;
  defaultVolume: number;
  duckVolumeDuringDialogue: number;
  tracks: CueTrackDef[];
  sceneCues: SceneCueDef[];
  cassetteOverrides: CassetteOverrideDef[];
}

export interface OstTrackInfo {
  id: string;
  number: number;
  title: string;
  disc: string;
  usage: string;
  feel: string;
  file: string;
}

export type AudioPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing_file'
  | 'playing_preview'
  | 'missing';

interface DeckSlot {
  source: AudioBufferSourceNode | null;
  gain: GainNode;
  trackId: string | null;
}

export const AUDIO_CUE_SHEET: AudioCueSheet = cueSheetRaw as AudioCueSheet;
export const OST_TRACKS: readonly OstTrackInfo[] = ostData.tracks;

/**
 * HOMEBOUND (1995) — Web Audio API Cue-Driven Soundtrack, Procedural SFX & Ambience Engine
 *
 * Bus Graph:
 *   - Music Decks (A/B) -> duckGain (0.45 in dialogue) -> bgmGain (music) -> masterGain
 *   - SfxSynth (tape warmth + ±4% pitch jitter)        -> sfxGain         -> masterGain
 *   - AmbienceEngine (1.2s crossfades + battle duck)   -> ambienceGain    -> masterGain
 *   - masterGain -> analyser -> AudioContext.destination
 */
export class AudioManager {
  private readonly cueSheet: AudioCueSheet = AUDIO_CUE_SHEET;
  private readonly tracksById = new Map<string, CueTrackDef>();
  private readonly tracksByOstNum = new Map<string, CueTrackDef>();
  private readonly cuesById = new Map<string, SceneCueDef>();

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private sfxSynth: SfxSynth | null = null;
  private ambienceEngine: AmbienceEngine | null = null;

  private deckA: DeckSlot | null = null;
  private deckB: DeckSlot | null = null;
  private activeDeck: 'A' | 'B' = 'A';

  private readonly bufferCache = new Map<string, AudioBuffer | null>();

  private currentCueId: string | null = null;
  private currentCueTrack: CueTrackDef | null = null;
  private currentOstTrack: OstTrackInfo | null = null;
  private status: AudioPlaybackStatus = 'idle';

  private pendingCueId: string | null = null;
  private pendingTrackRequest: { id: string; allowSynthPreview: boolean } | null = null;
  private pendingAmbience: { id: AmbienceId; fadeSec: number } | null = null;
  private currentAmbienceId: AmbienceId = 'AMB_NONE';
  private battleAmbienceDucked = false;

  private muted = false;
  private dialogueDucked = false;
  private masterVolume = 0.85;
  private bgmVolume = 0.85;
  private sfxVolume = 0.85;
  private ambienceVolume = 0.75;
  private memorySettingsFallback: string | null = null;

  // Equipped Cassette Jukebox Battle Override (null = Standard OST, 1 | 2 | 3 = Cassette #01-#03)
  private equippedCassetteSlot: number | null = null;

  // Procedural lo-fi preview loop handle (for Disc 2-5 Sound Test tracks not yet recorded)
  private previewTimer: number | null = null;
  private previewStep = 0;

  // Reusable analyser buffers
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private waveBins: Uint8Array<ArrayBuffer> | null = null;

  constructor() {
    for (const track of this.cueSheet.tracks) {
      this.tracksById.set(track.id, track);
      if (/^\d+$/.test(track.ostNumber)) {
        this.tracksByOstNum.set(track.ostNumber.padStart(3, '0'), track);
      }
    }
    for (const cue of this.cueSheet.sceneCues) {
      this.cuesById.set(cue.cueId, cue);
    }
    this.loadVolumeSettings();
  }

  private clampVol(v: number): number {
    return Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  }

  private loadVolumeSettings(): void {
    try {
      const raw = window.localStorage.getItem(AUDIO_SETTINGS_KEY) ?? this.memorySettingsFallback;
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AudioVolumeSettings>;
      if (typeof parsed.master === 'number') this.masterVolume = this.clampVol(parsed.master);
      if (typeof parsed.music === 'number') this.bgmVolume = this.clampVol(parsed.music);
      if (typeof parsed.sfx === 'number') this.sfxVolume = this.clampVol(parsed.sfx);
      if (typeof parsed.ambience === 'number') this.ambienceVolume = this.clampVol(parsed.ambience);
      if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
    } catch {
      // Safe fallback when iframe blocks localStorage
    }
  }

  private saveVolumeSettings(): void {
    const serialized = JSON.stringify({
      master: this.masterVolume,
      music: this.bgmVolume,
      sfx: this.sfxVolume,
      ambience: this.ambienceVolume,
      muted: this.muted,
    } satisfies AudioVolumeSettings);
    this.memorySettingsFallback = serialized;
    try {
      window.localStorage.setItem(AUDIO_SETTINGS_KEY, serialized);
    } catch {
      // Gracefully keep in-memory settings in restricted iframes
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterVolume;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;

    const bgm = ctx.createGain();
    bgm.gain.value = this.bgmVolume;

    const duck = ctx.createGain();
    duck.gain.value = this.dialogueDucked ? this.cueSheet.duckVolumeDuringDialogue : 1.0;

    const gainA = ctx.createGain();
    const gainB = ctx.createGain();
    gainA.gain.value = 0;
    gainB.gain.value = 0;

    gainA.connect(duck);
    gainB.connect(duck);
    duck.connect(bgm);
    bgm.connect(master);
    master.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = master;
    this.bgmGain = bgm;
    this.duckGain = duck;
    this.analyser = analyser;
    this.deckA = { source: null, gain: gainA, trackId: null };
    this.deckB = { source: null, gain: gainB, trackId: null };
    this.sfxSynth = new SfxSynth(ctx, master, this.sfxVolume);
    this.ambienceEngine = new AmbienceEngine(ctx, master, this.ambienceVolume);
    if (this.battleAmbienceDucked) {
      this.ambienceEngine.setBattleDucking(true);
    }
    this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.waveBins = new Uint8Array(new ArrayBuffer(analyser.fftSize));

    return ctx;
  }

  /**
   * Unlock AudioContext on first user interaction and immediately start any queued cue, track, or ambience bed.
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        this.flushPendingRequests();
      }).catch(() => undefined);
    } else {
      this.flushPendingRequests();
    }
  }

  private flushPendingRequests(): void {
    if (this.pendingAmbience && this.ambienceEngine) {
      const amb = this.pendingAmbience;
      this.pendingAmbience = null;
      this.ambienceEngine.setAmbience(amb.id, amb.fadeSec);
    } else {
      this.ambienceEngine?.flushPending();
    }

    if (this.pendingCueId) {
      const cueId = this.pendingCueId;
      this.pendingCueId = null;
      void this.playCue(cueId);
      return;
    }
    if (this.pendingTrackRequest) {
      const req = this.pendingTrackRequest;
      this.pendingTrackRequest = null;
      void this.playTrack(req.id, { allowSynthPreview: req.allowSynthPreview });
    }
  }

  public get sfx(): SfxSynth {
    this.ensureContext();
    if (!this.sfxSynth) {
      throw new Error('Web Audio API is unavailable in this environment.');
    }
    return this.sfxSynth;
  }

  public playSfx(id: SfxId, opts?: { pitch?: number }): void {
    if (!this.ensureContext() || !this.sfxSynth) return;
    this.sfxSynth.play(id, opts);
  }

  public setAmbience(id: AmbienceId, crossfadeSec = 1.2): void {
    this.currentAmbienceId = id;
    const ctx = this.ensureContext();
    if (!ctx || !this.ambienceEngine) return;
    if (ctx.state === 'suspended') {
      this.pendingAmbience = { id, fadeSec: crossfadeSec };
      return;
    }
    this.pendingAmbience = null;
    this.ambienceEngine.setAmbience(id, crossfadeSec);
  }

  public getCurrentAmbience(): AmbienceId {
    return this.currentAmbienceId;
  }

  public setBattleAmbienceDucking(active: boolean): void {
    this.battleAmbienceDucked = active;
    this.ambienceEngine?.setBattleDucking(active);
  }

  public hasAudioSupport(): boolean {
    return this.ensureContext() !== null;
  }

  /**
   * Build URL-encoded path for a cue track inside `public/assets/music/`
   * relative to `import.meta.env.BASE_URL` and `document.baseURI`.
   */
  public getTrackUrl(track: CueTrackDef): string {
    return resolveEncodedAudioUrl(this.cueSheet.audioBaseDir, track.filename);
  }

  /**
   * Resolve dynamic Title Screen music based on latest save progress.
   */
  public static resolveTitleCue(latestSave: SaveSlotData | null): string {
    if (!latestSave) return 'MAIN_MENU';
    const act = (latestSave.act || '').toLowerCase();
    const flags = latestSave.flags;

    if (
      act.includes('act iv') ||
      act.includes('post-game') ||
      act.includes('epilogue') ||
      Boolean(flags.story_cleared) ||
      Boolean(flags.act4_reached)
    ) {
      return 'MAIN_MENU_ENDGAME';
    }
    if (
      act.includes('act iii') ||
      Boolean(flags.radio_tower_passed) ||
      Boolean(flags.act3_reached)
    ) {
      return 'MAIN_MENU_CORRUPTED';
    }
    return 'MAIN_MENU';
  }

  /**
   * Smoothly duck BGM to `0.45` (from `audio_cue_sheet.json`) during dialogue.
   */
  public setDialogueDucking(active: boolean): void {
    if (this.dialogueDucked === active) return;
    this.dialogueDucked = active;
    if (!this.ctx || !this.duckGain) return;

    const now = this.ctx.currentTime;
    const target = active ? this.cueSheet.duckVolumeDuringDialogue : 1.0;
    const rampSec = active ? 0.18 : 0.28;
    this.duckGain.gain.cancelScheduledValues(now);
    this.duckGain.gain.setValueAtTime(this.duckGain.gain.value, now);
    this.duckGain.gain.linearRampToValueAtTime(target, now + rampSec);
  }

  public isDialogueDucked(): boolean {
    return this.dialogueDucked;
  }

  // ============================================================================
  // CASSETTE JUKEBOX BATTLE OVERRIDES (Slots #01–#03)
  // ============================================================================

  public getCassetteOverrides(): readonly CassetteOverrideDef[] {
    return this.cueSheet.cassetteOverrides;
  }

  public getEquippedCassetteSlot(): number | null {
    return this.equippedCassetteSlot;
  }

  public setEquippedCassetteSlot(slot: number | null): void {
    if (slot === null) {
      this.equippedCassetteSlot = null;
      return;
    }
    const exists = this.cueSheet.cassetteOverrides.some((c) => c.slot === slot);
    this.equippedCassetteSlot = exists ? slot : null;
  }

  /**
   * Check whether a Cassette Override slot (#01-#03) is unlocked in the active save.
   */
  public isCassetteUnlocked(slot: number, save: SaveSlotData | null): boolean {
    if (!save) return false;
    const def = this.cueSheet.cassetteOverrides.find((c) => c.slot === slot);
    if (!def) return false;

    if (save.flags[def.cassetteItemId] || (save.inventory[def.cassetteItemId] ?? 0) > 0) {
      return true;
    }
    if (slot === 1) {
      return (
        Boolean(save.flags.has_garage_tape) ||
        save.lostTapes.some((t) => /garage demo/i.test(t))
      );
    }
    if (slot === 2) {
      return (
        Boolean(save.flags.has_recess_shoegaze_tape) ||
        Boolean(save.flags.found_lost_tape_01) ||
        save.lostTapes.some((t) => /recess shoegaze|lost tape #01/i.test(t))
      );
    }
    if (slot === 3) {
      return (
        Boolean(save.flags.has_creekside_drone_tape) ||
        Boolean(save.flags.culvert_leviathan_cleared) ||
        save.lostTapes.some((t) => /creekside drone/i.test(t))
      );
    }
    return false;
  }

  /**
   * Sync equipped Cassette Override slot from SaveSlotData flags (e.g., on tape load).
   */
  public syncCassetteFromSave(save: SaveSlotData | null): void {
    if (!save) {
      this.equippedCassetteSlot = null;
      return;
    }
    const savedSlot = Number(save.flags.equipped_cassette_slot ?? 0);
    if (savedSlot >= 1 && savedSlot <= 3 && this.isCassetteUnlocked(savedSlot, save)) {
      this.equippedCassetteSlot = savedSlot;
    } else {
      this.equippedCassetteSlot = null;
    }
  }

  // ============================================================================
  // PRIMARY CUE PLAYBACK (`playCue`)
  // ============================================================================

  /**
   * Play a named scene cue from `src/data/audio_cue_sheet.json` with per-cue
   * crossfade, per-track volume, URL-encoded MP3 loading, one-shot `loop: false`
   * cutscene handling, and Cassette Jukebox override support.
   */
  public async playCue(cueId: string): Promise<AudioPlaybackStatus> {
    const cue = this.cuesById.get(cueId);
    if (!cue) {
      return this.status;
    }

    // Resolve Cassette Override when cue allows it and a slot is equipped
    let resolvedTrackId = cue.trackId;
    if (cue.respectsCassetteOverride && this.equippedCassetteSlot !== null) {
      const override = this.cueSheet.cassetteOverrides.find(
        (c) => c.slot === this.equippedCassetteSlot
      );
      if (override) {
        resolvedTrackId = override.trackId;
      }
    }

    const track = this.tracksById.get(resolvedTrackId);
    if (!track) {
      return this.status;
    }

    // Avoid restarting the exact same looping track if it is already playing cleanly
    if (
      this.currentCueTrack?.id === track.id &&
      track.loop &&
      this.status === 'playing_file'
    ) {
      this.currentCueId = cueId;
      return this.status;
    }

    this.currentCueId = cueId;
    this.currentCueTrack = track;
    this.pendingTrackRequest = null;

    const ctx = this.ensureContext();
    if (!ctx) {
      this.status = 'missing';
      return this.status;
    }

    // Wait for first user gesture if AudioContext is still locked by browser policy
    if (ctx.state === 'suspended') {
      this.pendingCueId = cueId;
      return this.status;
    }

    this.stopSynthPreview();
    this.status = 'loading';

    const buffer = await this.loadCueBuffer(track);
    // Abort if another cue superseded this load
    if (this.currentCueTrack?.id !== track.id) {
      return this.status;
    }

    const crossfadeSec = Math.max(
      0.05,
      (cue.crossfadeMs ?? track.fadeInMs ?? this.cueSheet.defaultCrossfadeMs) / 1000
    );

    if (!buffer) {
      this.fadeOutDecks(crossfadeSec * 0.5);
      this.status = 'missing';
      return this.status;
    }

    const trackVol = track.volume ?? this.cueSheet.defaultVolume;
    this.crossfadeToBuffer(buffer, track.id, crossfadeSec, track.loop, trackVol);
    this.status = 'playing_file';
    return this.status;
  }

  private async loadCueBuffer(track: CueTrackDef): Promise<AudioBuffer | null> {
    if (this.bufferCache.has(track.id)) {
      return this.bufferCache.get(track.id) ?? null;
    }
    const ctx = this.ensureContext();
    if (!ctx) return null;

    const url = this.getTrackUrl(track);
    try {
      const res = await fetch(url);
      if (!res.ok) {
        this.bufferCache.set(track.id, null);
        return null;
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        this.bufferCache.set(track.id, null);
        return null;
      }
      const arrayBuf = await res.arrayBuffer();
      if (arrayBuf.byteLength < 64) {
        this.bufferCache.set(track.id, null);
        return null;
      }
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      this.bufferCache.set(track.id, decoded);
      return decoded;
    } catch {
      this.bufferCache.set(track.id, null);
      return null;
    }
  }

  /**
   * Direct cue-track playback by cue track ID (used by Pause Menu TAPES preview
   * and Sound Test for real Disc 1 MP3 tracks).
   */
  public async playCueTrackById(trackId: string, fadeSec = 0.45): Promise<AudioPlaybackStatus> {
    const track = this.tracksById.get(trackId);
    if (!track) return this.status;

    const ctx = this.ensureContext();
    if (!ctx) return this.status;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    this.stopSynthPreview();
    this.currentCueTrack = track;
    this.status = 'loading';

    const buffer = await this.loadCueBuffer(track);
    if (this.currentCueTrack?.id !== track.id) return this.status;

    if (!buffer) {
      this.status = 'missing';
      return this.status;
    }

    this.crossfadeToBuffer(
      buffer,
      track.id,
      fadeSec,
      track.loop,
      track.volume ?? this.cueSheet.defaultVolume
    );
    this.status = 'playing_file';
    return this.status;
  }

  // ============================================================================
  // SOUND TEST TRACK API (`playTrack` by 001..100 OST ID)
  // ============================================================================

  public getTrackById(idOrNum: string | number): OstTrackInfo | undefined {
    const id = typeof idOrNum === 'number' ? String(idOrNum).padStart(3, '0') : idOrNum;
    return OST_TRACKS.find((t) => t.id === id);
  }

  public getCurrentCueId(): string | null {
    return this.currentCueId;
  }

  public getCurrentCueTrack(): CueTrackDef | null {
    return this.currentCueTrack;
  }

  public getCurrentTrack(): OstTrackInfo | null {
    return this.currentOstTrack;
  }

  public getStatus(): AudioPlaybackStatus {
    return this.status;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.015
      );
    }
    this.saveVolumeSettings();
    return this.muted;
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = this.clampVol(vol);
    if (this.masterVolume > 0 && this.muted) {
      this.muted = false;
    }
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
    this.saveVolumeSettings();
  }

  public getMusicVolume(): number {
    return this.bgmVolume;
  }

  public setMusicVolume(vol: number): void {
    this.bgmVolume = this.clampVol(vol);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(this.bgmVolume, this.ctx.currentTime, 0.02);
    }
    this.saveVolumeSettings();
  }

  public setBgmVolume(vol: number): void {
    this.setMusicVolume(vol);
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public setSfxVolume(vol: number): void {
    this.sfxVolume = this.clampVol(vol);
    this.sfxSynth?.setVolume(this.sfxVolume);
    this.saveVolumeSettings();
  }

  public getAmbienceVolume(): number {
    return this.ambienceVolume;
  }

  public setAmbienceVolume(vol: number): void {
    this.ambienceVolume = this.clampVol(vol);
    this.ambienceEngine?.setVolume(this.ambienceVolume);
    this.saveVolumeSettings();
  }

  /**
   * Play a numbered OST track (001–100) for Sound Test.
   * Uses the real Disc 1 MP3 from `public/assets/music/` when present in
   * `audio_cue_sheet.json`, falling back gracefully to synth preview for unrecorded tracks.
   */
  public async playTrack(
    idOrNum: string | number,
    options: { fadeSec?: number; loop?: boolean; allowSynthPreview?: boolean } = {}
  ): Promise<AudioPlaybackStatus> {
    const { fadeSec = 0.5, loop, allowSynthPreview = false } = options;
    const ostTrack = this.getTrackById(idOrNum);
    if (!ostTrack) return this.status;

    const ctx = this.ensureContext();
    if (!ctx) {
      this.currentOstTrack = ostTrack;
      this.status = 'missing';
      return this.status;
    }

    if (ctx.state === 'suspended') {
      this.pendingTrackRequest = { id: ostTrack.id, allowSynthPreview };
      this.currentOstTrack = ostTrack;
      return this.status;
    }

    this.stopSynthPreview();
    this.currentOstTrack = ostTrack;
    this.currentCueId = null;

    // Check if this OST number maps to one of our 23 synced Disc 1 MP3s!
    const disc1Track = this.tracksByOstNum.get(ostTrack.id);
    if (disc1Track) {
      this.currentCueTrack = disc1Track;
      this.status = 'loading';
      const buffer = await this.loadCueBuffer(disc1Track);
      if (this.currentOstTrack?.id !== ostTrack.id) return this.status;

      if (buffer) {
        this.crossfadeToBuffer(
          buffer,
          disc1Track.id,
          fadeSec,
          loop ?? disc1Track.loop,
          disc1Track.volume ?? this.cueSheet.defaultVolume
        );
        this.status = 'playing_file';
        return this.status;
      }
    }

    // Track not yet recorded (Disc 2–5): graceful synth preview or quiet fallback
    this.currentCueTrack = null;
    this.fadeOutDecks(fadeSec * 0.5);
    if (allowSynthPreview) {
      this.startSynthPreview(ostTrack);
      this.status = 'playing_preview';
    } else {
      this.status = 'missing';
    }
    return this.status;
  }

  // ============================================================================
  // DUAL-DECK CROSSFADER & PROCEDURAL FALLBACK
  // ============================================================================

  private crossfadeToBuffer(
    buffer: AudioBuffer,
    trackId: string,
    fadeSec: number,
    loop: boolean,
    targetVolume: number
  ): void {
    if (!this.ctx || !this.deckA || !this.deckB) return;
    const now = this.ctx.currentTime;

    const outgoing = this.activeDeck === 'A' ? this.deckA : this.deckB;
    const incoming = this.activeDeck === 'A' ? this.deckB : this.deckA;
    this.activeDeck = this.activeDeck === 'A' ? 'B' : 'A';

    if (outgoing.source) {
      const prevSrc = outgoing.source;
      outgoing.gain.gain.cancelScheduledValues(now);
      outgoing.gain.gain.setValueAtTime(outgoing.gain.gain.value, now);
      outgoing.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
      outgoing.source = null;
      outgoing.trackId = null;
      window.setTimeout(() => {
        try {
          prevSrc.stop();
          prevSrc.disconnect();
        } catch {
          // already stopped
        }
      }, Math.ceil((fadeSec + 0.08) * 1000));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(incoming.gain);

    src.onended = () => {
      if (!loop && incoming.source === src) {
        incoming.source = null;
        incoming.trackId = null;
        if (this.currentCueTrack?.id === trackId) {
          this.status = 'idle';
        }
      }
    };

    incoming.gain.gain.cancelScheduledValues(now);
    incoming.gain.gain.setValueAtTime(0, now);
    incoming.gain.gain.linearRampToValueAtTime(targetVolume, now + fadeSec);
    incoming.source = src;
    incoming.trackId = trackId;
    src.start(now);
  }

  private fadeOutDecks(fadeSec: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const deck of [this.deckA, this.deckB]) {
      if (!deck || !deck.source) continue;
      const src = deck.source;
      deck.source = null;
      deck.trackId = null;
      deck.gain.gain.cancelScheduledValues(now);
      deck.gain.gain.setValueAtTime(deck.gain.gain.value, now);
      deck.gain.gain.linearRampToValueAtTime(0, now + fadeSec);
      window.setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // already stopped
        }
      }, Math.ceil((fadeSec + 0.08) * 1000));
    }
  }

  public stopTrack(fadeSec = 0.25): void {
    this.pendingCueId = null;
    this.pendingTrackRequest = null;
    this.currentCueId = null;
    this.currentCueTrack = null;
    this.stopSynthPreview();
    this.fadeOutDecks(fadeSec);
    this.status = 'idle';
  }

  private startSynthPreview(track: OstTrackInfo): void {
    if (!this.ctx || !this.duckGain) return;
    this.stopSynthPreview();
    this.previewStep = 0;

    const bpmMatch = track.feel.match(/(\d+)\s*BPM/i);
    const bpm = bpmMatch ? Math.max(60, Math.min(165, Number(bpmMatch[1]))) : 84;
    const stepMs = Math.round((60 / bpm / 2) * 1000);

    const isMinor = /minor/i.test(track.feel);
    const rootMidi = 50 + (track.number % 7) * 2;
    const scale = isMinor ? [0, 2, 3, 5, 7, 8, 10, 12] : [0, 2, 4, 7, 9, 11, 12, 14];
    const pattern = [
      0,
      2,
      4,
      (track.number % 3) + 4,
      2,
      5,
      4,
      (track.number % 2) + 1,
    ];
    const midiToHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

    const playNote = (): void => {
      if (!this.ctx || !this.duckGain || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const idx = this.previewStep % pattern.length;
      const degree = pattern[idx] ?? 0;
      const semi = scale[degree % scale.length] ?? 0;
      const freq = midiToHz(rootMidi + semi);

      const osc = this.ctx.createOscillator();
      const harm = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();

      osc.type = 'triangle';
      harm.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.detune.setValueAtTime(Math.sin(this.previewStep * 0.7) * 4, now);
      harm.frequency.setValueAtTime(freq * 2, now);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);

      const harmGain = this.ctx.createGain();
      harmGain.gain.value = 0.16;

      const noteDur = (stepMs / 1000) * 1.45;
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.16, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, now + noteDur);

      osc.connect(lp);
      harm.connect(harmGain).connect(lp);
      lp.connect(env).connect(this.duckGain);

      osc.start(now);
      harm.start(now);
      osc.stop(now + noteDur + 0.02);
      harm.stop(now + noteDur + 0.02);

      this.previewStep++;
    };

    playNote();
    this.previewTimer = window.setInterval(playNote, stepMs);
  }

  private stopSynthPreview(): void {
    if (this.previewTimer !== null) {
      window.clearInterval(this.previewTimer);
      this.previewTimer = null;
    }
  }

  public getFrequencyBars(barCount = 5): number[] {
    const out = new Array<number>(barCount).fill(0);
    if (!this.analyser || !this.freqBins) return out;

    this.analyser.getByteFrequencyData(this.freqBins);
    const binLen = Math.min(this.freqBins.length, 40);
    const step = Math.max(1, Math.floor(binLen / barCount));

    for (let i = 0; i < barCount; i++) {
      let sum = 0;
      for (let j = 0; j < step; j++) {
        sum += this.freqBins[i * step + j] ?? 0;
      }
      out[i] = Math.min(1, sum / (step * 210));
    }
    return out;
  }

  public getWaveformSamples(sampleCount = 32): number[] {
    const out = new Array<number>(sampleCount).fill(0);
    if (!this.analyser || !this.waveBins) return out;

    this.analyser.getByteTimeDomainData(this.waveBins);
    const step = Math.max(1, Math.floor(this.waveBins.length / sampleCount));
    for (let i = 0; i < sampleCount; i++) {
      const raw = this.waveBins[i * step] ?? 128;
      out[i] = (raw - 128) / 128;
    }
    return out;
  }
}
