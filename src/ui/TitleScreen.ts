import { AudioManager, OST_TRACKS, type OstTrackInfo } from '../audio/AudioManager';
import { resolveAssetUrl } from '../engine/AssetUrl';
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
  drawReelSpool,
  drawScanlines,
} from '../engine/Palette';
import { SaveManager, TAPE_SLOTS, type SaveSlotData, type TapeSlotId } from '../engine/SaveManager';
import { SFX_CATALOG } from '../engine/SfxSynth';

type TitleMode = 'main' | 'new_tape' | 'continue' | 'sound_test' | 'tape_loaded';
type SoundTestTab = 'ost' | 'sfx';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAIN_MENU_ITEMS = ['NEW TAPE', 'CONTINUE', 'SOUND TEST'] as const;

const TWINKLE_STARS: ReadonlyArray<{ x: number; y: number; phase: number; speed: number }> = [
  { x: 109, y: 24, phase: 0.2, speed: 1.8 },
  { x: 149, y: 19, phase: 1.4, speed: 2.3 },
  { x: 185, y: 25, phase: 2.8, speed: 1.5 },
  { x: 229, y: 18, phase: 0.9, speed: 2.1 },
  { x: 278, y: 22, phase: 3.4, speed: 1.9 },
  { x: 311, y: 19, phase: 4.1, speed: 2.5 },
  { x: 344, y: 28, phase: 1.7, speed: 1.4 },
  { x: 367, y: 42, phase: 5.0, speed: 2.0 },
  { x: 112, y: 66, phase: 2.2, speed: 1.6 },
  { x: 121, y: 97, phase: 3.9, speed: 2.2 },
  { x: 247, y: 106, phase: 0.6, speed: 1.7 },
  { x: 365, y: 78, phase: 4.6, speed: 2.4 },
  { x: 382, y: 105, phase: 1.1, speed: 1.9 },
  { x: 96, y: 116, phase: 2.9, speed: 1.5 },
];

function pointInRect(px: number, py: number, r: Rect): boolean {
  return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 2))}..`;
}

/**
 * HOMEBOUND (1995) Main Title Screen matching `31_UI_Main_Title_Screen.jpg`
 * with working NEW TAPE, CONTINUE (3-slot Tape Deck), and SOUND TEST (Echo Deck) menus.
 */
export class TitleScreen {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;

  private mode: TitleMode = 'main';
  private elapsed = 0;
  private staticFlash = 0;

  // Main menu state
  private mainIndex = 0;

  // Save deck state (shared by NEW TAPE and CONTINUE)
  private slotIndex = 0;
  private confirmAction: { type: 'overwrite' | 'erase'; slot: TapeSlotId } | null = null;
  private deckNotice = '';
  private deckNoticeTimer = 0;

  // Sound test state
  private soundTab: SoundTestTab = 'ost';
  private ostIndex = 0;
  private ostScroll = 0;
  private sfxIndex = 0;
  private sfxScroll = 0;
  private reelAngle = 0;
  private soundElapsed = 0;
  private lastSfxPulse = 0;
  private eqSmoothed = [0, 0, 0, 0, 0];

  // Loaded tape preview state
  private saveToastTimer = 0;
  private manifestAssetCount = 179;

  // Backdrop image loaded from sliced UI sheet 31
  private bgImage: HTMLImageElement | null = null;
  private bgReady = false;

  // Track interactive pointer hitboxes updated on render
  private mainItemRects: Rect[] = [];
  private slotRects: Rect[] = [];

  private readonly onStartGame?: (save: SaveSlotData, isNewTape: boolean) => void;

  constructor(
    input: InputManager,
    audio: AudioManager,
    saves: SaveManager,
    onStartGame?: (save: SaveSlotData, isNewTape: boolean) => void
  ) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
    this.onStartGame = onStartGame;

    this.loadTitleArtwork();
    this.loadManifestStats();

    // Unlock Web Audio on first user gesture and play dynamic Title Screen cue
    // (MAIN_MENU / MAIN_MENU_CORRUPTED / MAIN_MENU_ENDGAME based on save progress)
    this.input.onFirstUserGesture(() => {
      this.audio.unlock();
      this.audio.setBattleAmbienceDucking(false);
      this.audio.setAmbience('AMB_NONE', 1.2);
      if (this.mode === 'main') {
        void this.audio.playCue(this.resolveTitleCueId());
      } else if (this.mode === 'new_tape' || this.mode === 'continue') {
        void this.audio.playCue('SAVE_DECK');
      }
    });
  }

  private resolveTitleCueId(): string {
    const recentSlot = this.saves.getMostRecentSlot();
    const latestSave = recentSlot ? this.saves.getSlot(recentSlot) : null;
    return AudioManager.resolveTitleCue(latestSave);
  }

  public resetToMain(): void {
    this.mode = 'main';
    this.confirmAction = null;
    this.staticFlash = 0.14;
    this.mainIndex = this.saves.hasAnySave() ? 1 : 0;
    this.audio.setDialogueDucking(false);
    this.audio.setBattleAmbienceDucking(false);
    this.audio.setAmbience('AMB_NONE', 1.2);
    void this.audio.playCue(this.resolveTitleCueId());
  }

  private loadTitleArtwork(): void {
    const img = new Image();
    img.onload = () => {
      this.bgImage = img;
      this.bgReady = true;
    };
    img.onerror = () => {
      this.bgReady = false;
    };
    img.src = resolveAssetUrl('sprites/ui/31_ui_main_title_screen.png');
  }

  private loadManifestStats(): void {
    void fetch(resolveAssetUrl('asset_manifest.json'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: Record<string, unknown[]> | null) => {
        if (!data || typeof data !== 'object') return;
        let total = 0;
        for (const list of Object.values(data)) {
          if (Array.isArray(list)) total += list.length;
        }
        if (total > 0) this.manifestAssetCount = total;
      })
      .catch(() => undefined);
  }

  public getMode(): TitleMode {
    return this.mode;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    if (this.staticFlash > 0) {
      this.staticFlash = Math.max(0, this.staticFlash - dt);
    }
    if (this.deckNoticeTimer > 0) {
      this.deckNoticeTimer = Math.max(0, this.deckNoticeTimer - dt);
      if (this.deckNoticeTimer === 0) this.deckNotice = '';
    }
    if (this.saveToastTimer > 0) {
      this.saveToastTimer = Math.max(0, this.saveToastTimer - dt);
    }
    if (this.lastSfxPulse > 0) {
      this.lastSfxPulse = Math.max(0, this.lastSfxPulse - dt * 2.4);
    }

    // Tick active tape playtime odometer while loaded
    this.saves.tickOdometer(dt);

    switch (this.mode) {
      case 'main':
        this.updateMainMenu();
        break;
      case 'new_tape':
      case 'continue':
        this.updateTapeDeck();
        break;
      case 'sound_test':
        this.updateSoundTest(dt);
        break;
      case 'tape_loaded':
        this.updateTapeLoaded();
        break;
    }
  }

  private triggerModeSwitch(next: TitleMode, withStatic = false): void {
    this.mode = next;
    this.confirmAction = null;
    if (withStatic) {
      this.staticFlash = 0.14;
    }
  }

  private updateMainMenu(): void {
    if (this.input.isRepeated('up')) {
      this.mainIndex = (this.mainIndex + MAIN_MENU_ITEMS.length - 1) % MAIN_MENU_ITEMS.length;
      this.audio.sfx.playTunerTick(1.06);
    } else if (this.input.isRepeated('down')) {
      this.mainIndex = (this.mainIndex + 1) % MAIN_MENU_ITEMS.length;
      this.audio.sfx.playTunerTick(0.95);
    }

    // Pointer hover & click support for menu rows
    const ptr = this.input.getPointer();
    if (ptr.inside && (ptr.moved || ptr.clicked)) {
      for (let i = 0; i < this.mainItemRects.length; i++) {
        const rect = this.mainItemRects[i];
        if (rect && pointInRect(ptr.x, ptr.y, rect)) {
          if (this.mainIndex !== i) {
            this.mainIndex = i;
            this.audio.sfx.playTunerTick(1.0);
          }
          if (ptr.clicked) {
            this.activateMainItem(i);
            return;
          }
        }
      }
    }

    if (this.input.isJustPressed('confirm')) {
      this.activateMainItem(this.mainIndex);
    }
  }

  private activateMainItem(index: number): void {
    const choice = MAIN_MENU_ITEMS[index];
    if (choice === 'NEW TAPE') {
      this.audio.sfx.playCassetteClunk();
      this.audio.sfx.playConfirmChime();
      // Default to first empty slot if available
      const firstEmpty = TAPE_SLOTS.findIndex((s) => this.saves.getSlot(s) === null);
      this.slotIndex = firstEmpty >= 0 ? firstEmpty : 0;
      this.deckNotice = 'SELECT A CASSETTE SLOT TO RECORD';
      this.deckNoticeTimer = 3.0;
      this.triggerModeSwitch('new_tape', true);
      void this.audio.playCue('SAVE_DECK');
    } else if (choice === 'CONTINUE') {
      this.audio.sfx.playCassetteClunk();
      const recent = this.saves.getMostRecentSlot();
      this.slotIndex = recent ? TAPE_SLOTS.indexOf(recent) : 0;
      this.deckNotice = this.saves.hasAnySave()
        ? 'SELECT A RECORDED TAPE TO LOAD'
        : 'NO RECORDED TAPES — CHOOSE NEW TAPE';
      this.deckNoticeTimer = 3.5;
      this.triggerModeSwitch('continue', true);
      void this.audio.playCue('SAVE_DECK');
    } else if (choice === 'SOUND TEST') {
      this.audio.sfx.playStaticBurst(0.11);
      this.audio.sfx.playConfirmChime();
      this.triggerModeSwitch('sound_test', true);
    }
  }

  private updateTapeDeck(): void {
    // Handle inline overwrite/erase confirmation dialog first
    if (this.confirmAction) {
      if (this.input.isJustPressed('confirm')) {
        const { type, slot } = this.confirmAction;
        this.confirmAction = null;
        if (type === 'overwrite') {
          const fresh = this.saves.createNewTape(slot);
          this.audio.sfx.playCassetteClunk();
          this.audio.sfx.playConfirmChime();
          if (this.onStartGame) {
            this.onStartGame(fresh, true);
          } else {
            this.triggerModeSwitch('tape_loaded', true);
          }
        } else {
          this.saves.deleteSlot(slot);
          this.audio.sfx.playTapeRewind();
          this.deckNotice = `TAPE ${slot} ERASED`;
          this.deckNoticeTimer = 2.5;
        }
      } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
        this.confirmAction = null;
        this.audio.sfx.playCancelChime();
      }
      return;
    }

    if (this.input.isRepeated('up')) {
      this.slotIndex = (this.slotIndex + TAPE_SLOTS.length - 1) % TAPE_SLOTS.length;
      this.audio.sfx.playTunerTick(1.05);
    } else if (this.input.isRepeated('down')) {
      this.slotIndex = (this.slotIndex + 1) % TAPE_SLOTS.length;
      this.audio.sfx.playTunerTick(0.95);
    }

    const ptr = this.input.getPointer();
    if (ptr.inside && (ptr.moved || ptr.clicked)) {
      for (let i = 0; i < this.slotRects.length; i++) {
        const rect = this.slotRects[i];
        if (rect && pointInRect(ptr.x, ptr.y, rect)) {
          if (this.slotIndex !== i) {
            this.slotIndex = i;
            this.audio.sfx.playTunerTick(1.0);
          }
          if (ptr.clicked) {
            this.confirmTapeSlot();
            return;
          }
        }
      }
    }

    if (this.input.isJustPressed('confirm')) {
      this.confirmTapeSlot();
      return;
    }

    // Press C/Esc on an occupied slot in CONTINUE mode to erase it
    if (this.mode === 'continue' && this.input.isJustPressed('pause')) {
      const slot = TAPE_SLOTS[this.slotIndex] ?? 'A';
      if (this.saves.getSlot(slot)) {
        this.confirmAction = { type: 'erase', slot };
        this.audio.sfx.playStaticBurst(0.08);
        return;
      }
    }

    if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
      this.audio.sfx.playCancelChime();
      this.triggerModeSwitch('main', false);
      void this.audio.playCue(this.resolveTitleCueId());
    }
  }

  private confirmTapeSlot(): void {
    const slot = TAPE_SLOTS[this.slotIndex] ?? 'A';
    const existing = this.saves.getSlot(slot);

    if (this.mode === 'new_tape') {
      if (existing) {
        this.confirmAction = { type: 'overwrite', slot };
        this.audio.playSfx('ui_error');
      } else {
        const fresh = this.saves.createNewTape(slot);
        this.audio.playSfx('tape_save');
        if (this.onStartGame) {
          this.onStartGame(fresh, true);
        } else {
          this.triggerModeSwitch('tape_loaded', true);
        }
      }
    } else {
      // CONTINUE mode
      if (!existing) {
        this.audio.playSfx('ui_error');
        this.deckNotice = `TAPE ${slot} IS EMPTY — USE NEW TAPE`;
        this.deckNoticeTimer = 2.5;
      } else {
        const loaded = this.saves.loadSlot(slot);
        this.audio.playSfx('tape_load');
        if (loaded && this.onStartGame) {
          this.onStartGame(loaded, false);
        } else {
          this.triggerModeSwitch('tape_loaded', true);
        }
      }
    }
  }

  private updateSoundTest(dt: number): void {
    const isPlayingAudio =
      this.audio.getStatus() === 'playing_file' ||
      this.audio.getStatus() === 'playing_preview';

    if (isPlayingAudio) {
      this.reelAngle += dt * 3.1;
      this.soundElapsed += dt;
    }

    // Smooth Cyan EQ bars from real Web Audio AnalyserNode
    const liveBars = this.audio.getFrequencyBars(5);
    for (let i = 0; i < 5; i++) {
      const target = Math.max(
        liveBars[i] ?? 0,
        this.lastSfxPulse * (0.45 + 0.55 * Math.sin(this.elapsed * 22 + i * 1.1) ** 2)
      );
      const prev = this.eqSmoothed[i] ?? 0;
      this.eqSmoothed[i] = target > prev ? target : Math.max(0, prev - dt * 2.4);
    }

    // Switch between OST DECK and SFX SYNTH tabs
    if (this.input.isJustPressed('left') || this.input.isJustPressed('right')) {
      this.soundTab = this.soundTab === 'ost' ? 'sfx' : 'ost';
      this.audio.sfx.playTunerTick(1.15);
    }

    const visibleRows = 7;

    if (this.soundTab === 'ost') {
      if (this.input.isRepeated('up')) {
        this.ostIndex = (this.ostIndex + OST_TRACKS.length - 1) % OST_TRACKS.length;
        this.audio.sfx.playTunerTick(1.04);
      } else if (this.input.isRepeated('down')) {
        this.ostIndex = (this.ostIndex + 1) % OST_TRACKS.length;
        this.audio.sfx.playTunerTick(0.96);
      }

      if (this.ostIndex < this.ostScroll) {
        this.ostScroll = this.ostIndex;
      } else if (this.ostIndex >= this.ostScroll + visibleRows) {
        this.ostScroll = this.ostIndex - visibleRows + 1;
      }

      if (this.input.isJustPressed('confirm')) {
        const track = OST_TRACKS[this.ostIndex];
        if (track) {
          this.audio.sfx.playCassetteClunk();
          this.soundElapsed = 0;
          void this.audio.playTrack(track.id, {
            fadeSec: 0.35,
            loop: true,
            allowSynthPreview: true,
          });
        }
      }
    } else {
      if (this.input.isRepeated('up')) {
        this.sfxIndex = (this.sfxIndex + SFX_CATALOG.length - 1) % SFX_CATALOG.length;
        this.audio.sfx.playTunerTick(1.04);
      } else if (this.input.isRepeated('down')) {
        this.sfxIndex = (this.sfxIndex + 1) % SFX_CATALOG.length;
        this.audio.sfx.playTunerTick(0.96);
      }

      if (this.sfxIndex < this.sfxScroll) {
        this.sfxScroll = this.sfxIndex;
      } else if (this.sfxIndex >= this.sfxScroll + visibleRows) {
        this.sfxScroll = this.sfxIndex - visibleRows + 1;
      }

      if (this.input.isJustPressed('confirm')) {
        const entry = SFX_CATALOG[this.sfxIndex];
        if (entry) {
          entry.trigger(this.audio.sfx);
          this.lastSfxPulse = 1;
          this.reelAngle += 0.65;
        }
      }
    }

    // Pause / C stops active track playback
    if (this.input.isJustPressed('pause')) {
      this.audio.stopTrack(0.2);
      this.audio.sfx.playCassetteClunk();
      this.soundElapsed = 0;
    }

    // Cancel / X returns to main title screen
    if (this.input.isJustPressed('cancel')) {
      this.audio.sfx.playCancelChime();
      this.triggerModeSwitch('main', true);
      void this.audio.playCue(this.resolveTitleCueId());
    }
  }

  private updateTapeLoaded(): void {
    if (this.input.isJustPressed('confirm')) {
      this.saves.saveActiveTape();
      this.audio.sfx.playCassetteClunk();
      this.audio.sfx.playConfirmChime();
      this.saveToastTimer = 2.2;
    } else if (this.input.isJustPressed('cancel') || this.input.isJustPressed('pause')) {
      this.saves.ejectActiveTape();
      this.audio.sfx.playTapeRewind();
      this.triggerModeSwitch('main', true);
      void this.audio.playCue(this.resolveTitleCueId());
    }
  }

  // ============================================================================
  // RENDERING
  // ============================================================================

  public render(ctx: CanvasRenderingContext2D): void {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PALETTE.BLACK;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Always draw the Route 95 Overpass Title Screen backdrop
    this.renderBackdrop(ctx);

    if (this.mode === 'main') {
      this.renderMainMenuBox(ctx);
      this.renderPressStartFooter(ctx);
    } else {
      // Dim backdrop behind modal decks
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

      if (this.mode === 'new_tape' || this.mode === 'continue') {
        this.renderTapeDeckModal(ctx);
      } else if (this.mode === 'sound_test') {
        this.renderSoundTestModal(ctx);
      } else if (this.mode === 'tape_loaded') {
        this.renderTapeLoadedScreen(ctx);
      }
    }

    // Brief analog channel-switch static burst overlay
    if (this.staticFlash > 0) {
      this.renderStaticGlitch(ctx, this.staticFlash / 0.14);
    }

    // Subtle 1995 CRT scanline texture
    drawScanlines(ctx, 0.06);
  }

  private renderBackdrop(ctx: CanvasRenderingContext2D): void {
    if (this.bgReady && this.bgImage) {
      ctx.drawImage(this.bgImage, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

      // Cleanly mask baked-in static waveform, subtitle, menu box & footer
      // so live animated pixels render cleanly with zero ghosting
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(108, 72, 264, 24); // waveform + subtitle band
      ctx.fillRect(170, 189, 140, 81); // menu box + footer
      ctx.fillRect(130, 250, 220, 20); // full footer strip
    } else {
      this.renderProceduralOverpassFallback(ctx);
    }

    // 1. Twinkling single-pixel night stars
    for (const star of TWINKLE_STARS) {
      const lum = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.elapsed * star.speed + star.phase));
      ctx.fillStyle = `rgba(255, 255, 255, ${lum.toFixed(2)})`;
      ctx.fillRect(star.x, star.y, 1, 1);
    }

    // 2. Subtle streetlamp fluorescent hum flicker over the lamp cone
    const lampFlicker =
      Math.sin(this.elapsed * 37) > 0.96 ? 0.1 : Math.sin(this.elapsed * 4.2) * 0.025 + 0.025;
    if (lampFlicker > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${lampFlicker.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(182, 114);
      ctx.lineTo(199, 146);
      ctx.lineTo(171, 146);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Live blinking Crimson (#D63838) radio tower beacon at exact (336, 99)
    const beaconCycle = (this.elapsed * 1.15) % 1;
    const beaconOn = beaconCycle < 0.58;
    if (beaconOn) {
      const pulse = 0.55 + 0.45 * Math.sin((beaconCycle / 0.58) * Math.PI);
      ctx.fillStyle = `rgba(214, 56, 56, ${(0.28 * pulse).toFixed(2)})`;
      ctx.fillRect(334, 97, 5, 5);
      ctx.fillStyle = `rgba(214, 56, 56, ${(0.65 * pulse).toFixed(2)})`;
      ctx.fillRect(335, 98, 3, 3);
      ctx.fillStyle = PALETTE.CRIMSON;
      ctx.fillRect(336, 99, 1, 1);
    } else {
      ctx.fillStyle = PALETTE.CRIMSON_DARK;
      ctx.fillRect(336, 99, 1, 1);
    }

    // 4. Live animated white horizontal waveform under HOMEBOUND logo
    this.renderTitleWaveform(ctx, 240, 79);

    // 5. Amber subtitle: ((•)) 1995 // SIGNAL DETECTED ((•)) with pixel signal arcs
    const sigPulse = Math.floor(this.elapsed * 2) % 2 === 0;
    drawPixelText(ctx, '1995 // SIGNAL DETECTED', 240, 88, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.AMBER,
      align: 'center',
      baseline: 'top',
    });

    const drawSignalIcon = (cx: number, cy: number, outer: boolean): void => {
      ctx.fillStyle = PALETTE.AMBER;
      // Center 2x2 dot
      ctx.fillRect(cx, cy, 2, 2);
      // Inner arcs
      ctx.fillRect(cx - 2, cy - 1, 1, 4);
      ctx.fillRect(cx + 3, cy - 1, 1, 4);
      // Outer pulsing arcs
      if (outer) {
        ctx.fillStyle = PALETTE.AMBER_DARK;
        ctx.fillRect(cx - 4, cy - 2, 1, 6);
        ctx.fillRect(cx + 5, cy - 2, 1, 6);
      }
    };
    drawSignalIcon(166, 91, sigPulse);
    drawSignalIcon(312, 91, sigPulse);
  }

  private renderTitleWaveform(ctx: CanvasRenderingContext2D, centerX: number, centerY: number): void {
    const wave = this.audio.getWaveformSamples(24);
    const hasLiveSignal = wave.some((v) => Math.abs(v) > 0.03);

    // Outer dashed carrier rails
    ctx.fillStyle = PALETTE.MID_GRAY;
    ctx.fillRect(centerX - 118, centerY, 22, 1);
    ctx.fillRect(centerX + 96, centerY, 22, 1);

    // Left & right jagged heartbeat spikes
    ctx.fillStyle = PALETTE.WHITE;
    const drawSpike = (startX: number, phaseOffset: number): void => {
      const amp = 3 + Math.sin(this.elapsed * 3.2 + phaseOffset) * 1.4;
      const pts: Array<[number, number]> = [
        [0, 0],
        [4, 0],
        [7, -Math.round(amp * 0.7)],
        [10, Math.round(amp * 0.6)],
        [14, -Math.round(amp * 1.3)],
        [18, Math.round(amp * 1.1)],
        [22, -Math.round(amp * 0.5)],
        [26, 0],
        [30, 0],
      ];
      ctx.strokeStyle = PALETTE.WHITE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach(([dx, dy], idx) => {
        const px = startX + dx + 0.5;
        const py = centerY + dy + 0.5;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    };

    drawSpike(centerX - 96, 0);
    drawSpike(centerX + 66, Math.PI * 0.7);

    // Center vertical equalizer bars (23 crisp 1px bars)
    const barCount = 23;
    const span = 64;
    for (let i = 0; i < barCount; i++) {
      const norm = (i / (barCount - 1)) * 2 - 1; // -1..1
      const envelope = Math.exp(-norm * norm * 3.2);
      const liveBoost = hasLiveSignal ? Math.abs(wave[i % wave.length] ?? 0) * 6 : 0;
      const idleWave = 0.55 + 0.45 * Math.sin(this.elapsed * 5.2 + i * 0.65);
      const halfH = Math.max(1, Math.round((1 + 5.5 * envelope * idleWave + liveBoost * envelope)));
      const bx = Math.round(centerX - span / 2 + (i / (barCount - 1)) * span);
      ctx.fillStyle = i === 11 ? PALETTE.WHITE : PALETTE.LIGHT_GRAY;
      ctx.fillRect(bx, centerY - halfH, 1, halfH * 2 + 1);
    }
  }

  private renderProceduralOverpassFallback(ctx: CanvasRenderingContext2D): void {
    // Crisp fallback title logo + silhouette highway if image hasn't loaded yet
    drawPixelText(ctx, 'HOMEBOUND', 240, 44, {
      font: FONT_DISPLAY,
      size: 24,
      color: PALETTE.WHITE,
      align: 'center',
      shadow: true,
      shadowColor: PALETTE.DARK_GRAY,
    });

    // Simple horizon hills & overpass deck
    ctx.fillStyle = PALETTE.SLATE;
    ctx.fillRect(0, 148, VIRTUAL_WIDTH, 60);
    ctx.fillStyle = PALETTE.LIGHT_GRAY;
    ctx.fillRect(72, 142, 336, 4);
    ctx.fillStyle = PALETTE.MID_GRAY;
    ctx.fillRect(72, 148, 336, 12);
    // Tower silhouette at x=336
    ctx.strokeStyle = PALETTE.DIM_GRAY;
    ctx.beginPath();
    ctx.moveTo(336, 100);
    ctx.lineTo(328, 148);
    ctx.moveTo(336, 100);
    ctx.lineTo(344, 148);
    ctx.stroke();
  }

  private renderMainMenuBox(ctx: CanvasRenderingContext2D): void {
    const boxW = 132;
    const boxH = 58;
    const boxX = Math.floor((VIRTUAL_WIDTH - boxW) / 2); // 174
    const boxY = 191;

    drawAnalogPanel(ctx, boxX, boxY, boxW, boxH, {
      sideNotches: true,
      borderWidth: 8,
    });

    const innerX = boxX + 11;
    const innerW = boxW - 22;
    const rowH = 14;
    const startY = boxY + 8;

    const hasSaves = this.saves.hasAnySave();
    this.mainItemRects = [];

    MAIN_MENU_ITEMS.forEach((label, idx) => {
      const ry = startY + idx * rowH;
      const selected = idx === this.mainIndex;
      this.mainItemRects.push({ x: innerX, y: ry, w: innerW, h: rowH });

      if (selected) {
        // Amber (#E09132) pill bar matching Sheet 31
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(innerX + 1, ry, innerW - 2, rowH - 1);
        ctx.fillRect(innerX, ry + 1, innerW, rowH - 3);

        // Crisp black right-pointing triangle arrow
        const ax = innerX + 6;
        const ay = ry + 3;
        ctx.fillStyle = PALETTE.BLACK;
        ctx.fillRect(ax, ay, 1, 7);
        ctx.fillRect(ax + 1, ay + 1, 1, 5);
        ctx.fillRect(ax + 2, ay + 2, 1, 3);
        ctx.fillRect(ax + 3, ay + 3, 1, 1);

        drawPixelText(ctx, label, innerX + 16, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
          align: 'left',
        });
      } else {
        const textColor =
          label === 'CONTINUE' && !hasSaves ? PALETTE.MID_GRAY : PALETTE.WHITE;
        drawPixelText(ctx, label, boxX + boxW / 2, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: textColor,
          align: 'center',
        });
      }
    });
  }

  private renderPressStartFooter(ctx: CanvasRenderingContext2D): void {
    const y = 256;
    const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 2.8);
    ctx.save();
    ctx.globalAlpha = pulse;

    drawPixelText(ctx, 'PRESS START // CH-95', 240, y, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
      align: 'center',
    });

    // Small animated flanking equalizer bars matching Sheet 31 bottom strip
    const drawMiniTicks = (baseX: number): void => {
      for (let i = 0; i < 6; i++) {
        const h = 1 + Math.round(2.5 * (0.5 + 0.5 * Math.sin(this.elapsed * 5 + i * 1.1)));
        ctx.fillStyle = i % 2 === 0 ? PALETTE.LIGHT_GRAY : PALETTE.DIM_GRAY;
        ctx.fillRect(baseX + i * 2, y + 4 - Math.floor(h / 2), 1, h);
      }
    };
    drawMiniTicks(167);
    drawMiniTicks(302);
    ctx.restore();
  }

  // ============================================================================
  // TAPE DECK MODAL (NEW TAPE / CONTINUE)
  // ============================================================================

  private renderTapeDeckModal(ctx: CanvasRenderingContext2D): void {
    const panelW = 356;
    const panelH = 194;
    const panelX = Math.floor((VIRTUAL_WIDTH - panelW) / 2);
    const panelY = 38;

    const header =
      this.mode === 'new_tape'
        ? '01 // NEW TAPE // RECORD SLOT'
        : '01 // SAVE // CASSETTE DECK';

    drawAnalogPanel(ctx, panelX, panelY, panelW, panelH, {
      headerLabel: header,
      borderWidth: 8,
    });

    const listX = panelX + 18;
    const listW = panelW - 36;
    const rowH = 38;
    const startY = panelY + 18;
    this.slotRects = [];

    TAPE_SLOTS.forEach((slotId, idx) => {
      const data = this.saves.getSlot(slotId);
      const selected = idx === this.slotIndex;
      const ry = startY + idx * (rowH + 6);
      this.slotRects.push({ x: listX, y: ry, w: listW, h: rowH });

      // Row frame
      if (selected) {
        ctx.fillStyle = 'rgba(224, 145, 50, 0.12)';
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

      // Cassette icon
      const accent = selected ? PALETTE.AMBER : data ? PALETTE.WHITE : PALETTE.DIM_GRAY;
      drawCassetteIcon(ctx, listX + 10, ry + 12, accent, !data);

      if (data) {
        const title = `TAPE ${slotId} — ${data.zoneName}`;
        drawPixelText(ctx, title, listX + 38, ry + 8, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.AMBER : PALETTE.WHITE,
        });

        const lead = data.party[0];
        const partySummary = lead
          ? `${data.act.toUpperCase()} // ${lead.name} LV.${lead.lv} // ${data.quarters}¢`
          : data.act.toUpperCase();
        drawPixelText(ctx, partySummary, listX + 38, ry + 21, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.CYAN : PALETTE.MID_GRAY,
        });

        // Right-aligned playtime odometer (MM:SS)
        const timeStr = SaveManager.formatPlaytime(data.playtimeSeconds);
        drawPixelText(ctx, timeStr, listX + listW - 10, ry + 8, {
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

    if (this.confirmAction) {
      const prompt =
        this.confirmAction.type === 'overwrite'
          ? `OVERWRITE TAPE ${this.confirmAction.slot}?   [Z] REC   [X] CANCEL`
          : `ERASE TAPE ${this.confirmAction.slot}?   [Z] ERASE   [X] CANCEL`;
      ctx.fillStyle = PALETTE.CRIMSON_DARK;
      ctx.fillRect(listX, barY + 2, listW, 20);
      ctx.strokeStyle = PALETTE.CRIMSON;
      ctx.strokeRect(listX + 0.5, barY + 2.5, listW - 1, 19);
      drawPixelText(ctx, prompt, panelX + panelW / 2, barY + 8, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
        align: 'center',
      });
      return;
    }

    // Action badge button
    const isRec = this.mode === 'new_tape';
    const btnX = listX;
    const btnY = barY + 2;
    ctx.fillStyle = isRec ? PALETTE.AMBER : PALETTE.WHITE;
    ctx.fillRect(btnX, btnY, 72, 18);
    drawPixelText(ctx, isRec ? '● REC [Z]' : '▶ LOAD [Z]', btnX + 36, btnY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.BLACK,
      align: 'center',
    });

    // Back button
    ctx.strokeStyle = PALETTE.LIGHT_GRAY;
    ctx.strokeRect(btnX + 78.5, btnY + 0.5, 68, 17);
    drawPixelText(ctx, '■ BACK [X]', btnX + 112, btnY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
      align: 'center',
    });

    // Erase hint or live status notice on right
    const selectedSlot = TAPE_SLOTS[this.slotIndex] ?? 'A';
    const hasSelectedSave = this.saves.getSlot(selectedSlot) !== null;
    const rightText = this.deckNotice
      ? this.deckNotice
      : this.mode === 'continue' && hasSelectedSave
        ? '[C] ERASE SLOT'
        : 'TAPE DECK // CH-95';

    drawPixelText(ctx, truncateText(rightText, 24), listX + listW, btnY + 5, {
      font: FONT_UI,
      size: 8,
      color: this.deckNotice ? PALETTE.CYAN : PALETTE.MID_GRAY,
      align: 'right',
    });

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

  // ============================================================================
  // SOUND TEST MODAL (03 // SOUND TEST // ECHO DECK)
  // ============================================================================

  private renderSoundTestModal(ctx: CanvasRenderingContext2D): void {
    const panelW = 432;
    const panelH = 224;
    const panelX = Math.floor((VIRTUAL_WIDTH - panelW) / 2); // 24
    const panelY = 23;

    drawAnalogPanel(ctx, panelX, panelY, panelW, panelH, {
      headerLabel: '03 // SOUND TEST // ECHO DECK',
      borderWidth: 8,
    });

    // Tab bar (`[ OST DECK ]` vs `[ SFX SYNTH ]`)
    const tabY = panelY + 13;
    const drawTab = (tx: number, tw: number, label: string, active: boolean): void => {
      if (active) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(tx, tabY, tw, 14);
        drawPixelText(ctx, label, tx + tw / 2, tabY + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.BLACK,
          align: 'center',
        });
      } else {
        ctx.strokeStyle = PALETTE.DIM_GRAY;
        ctx.strokeRect(tx + 0.5, tabY + 0.5, tw - 1, 13);
        drawPixelText(ctx, label, tx + tw / 2, tabY + 3, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.MID_GRAY,
          align: 'center',
        });
      }
    };

    drawTab(panelX + 16, 108, 'OST DECK (100)', this.soundTab === 'ost');
    drawTab(panelX + 128, 108, `SFX SYNTH (${SFX_CATALOG.length})`, this.soundTab === 'sfx');

    drawPixelText(ctx, '[◀/▶] TAB   [C] STOP   [X] BACK', panelX + panelW - 16, tabY + 3, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.MID_GRAY,
      align: 'right',
    });

    // Left column: Reel-to-Reel Tape Deck + Track Counter
    const leftX = panelX + 16;
    const deckY = tabY + 20;
    const leftW = 94;
    const deckH = 114;

    ctx.strokeStyle = PALETTE.DARK_GRAY;
    ctx.strokeRect(leftX + 0.5, deckY + 0.5, leftW - 1, deckH - 1);

    const status = this.audio.getStatus();
    const playing = status === 'playing_file' || status === 'playing_preview';

    drawReelSpool(ctx, leftX + 26, deckY + 30, 17, this.reelAngle, playing);
    drawReelSpool(ctx, leftX + 68, deckY + 30, 17, this.reelAngle * 1.15, playing);

    // Tape path line connecting the spools down to the cassette icon
    ctx.strokeStyle = playing ? PALETTE.CYAN : PALETTE.DIM_GRAY;
    ctx.beginPath();
    ctx.moveTo(leftX + 26, deckY + 48);
    ctx.lineTo(leftX + 37, deckY + 62);
    ctx.lineTo(leftX + 57, deckY + 62);
    ctx.lineTo(leftX + 68, deckY + 48);
    ctx.stroke();

    drawCassetteIcon(ctx, leftX + 37, deckY + 60, playing ? PALETTE.AMBER : PALETTE.WHITE);

    // Counter & state label
    drawPixelText(ctx, SaveManager.formatPlaytime(this.soundElapsed), leftX + 8, deckY + 84, {
      font: FONT_UI,
      size: 8,
      color: playing ? PALETTE.CYAN : PALETTE.LIGHT_GRAY,
    });
    drawPixelText(ctx, playing ? 'PLAY' : 'READY', leftX + leftW - 8, deckY + 84, {
      font: FONT_UI,
      size: 8,
      color: playing ? PALETTE.AMBER : PALETTE.MID_GRAY,
      align: 'right',
    });

    const deckModeTag =
      status === 'playing_file'
        ? 'MP3 LOOP'
        : status === 'playing_preview'
          ? 'SYNTH LOOP'
          : 'CH-95 DECK';
    drawPixelText(ctx, deckModeTag, leftX + leftW / 2, deckY + 98, {
      font: FONT_UI,
      size: 8,
      color: status === 'playing_file' ? PALETTE.CYAN : PALETTE.DIM_GRAY,
      align: 'center',
    });

    // Center column: Scrollable Track / SFX List
    const listX = leftX + leftW + 8;
    const listW = 186;
    const listH = deckH;

    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(listX + 0.5, deckY + 0.5, listW - 1, listH - 1);

    const visibleRows = 7;
    const rowH = 15;

    if (this.soundTab === 'ost') {
      const currentTrackId = this.audio.getCurrentTrack()?.id;
      for (let i = 0; i < visibleRows; i++) {
        const idx = this.ostScroll + i;
        const track: OstTrackInfo | undefined = OST_TRACKS[idx];
        if (!track) continue;

        const ry = deckY + 4 + i * rowH;
        const selected = idx === this.ostIndex;
        const isCurrent = playing && currentTrackId === track.id;

        if (selected) {
          ctx.fillStyle = PALETTE.AMBER;
          ctx.fillRect(listX + 3, ry, listW - 6, rowH - 1);
        }

        const prefix = selected ? '▶' : isCurrent ? '♪' : ' ';
        const line = `${prefix}${track.id}. ${truncateText(track.title.toUpperCase(), 20)}`;
        drawPixelText(ctx, line, listX + 6, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.BLACK : isCurrent ? PALETTE.CYAN : PALETTE.WHITE,
        });
      }
    } else {
      for (let i = 0; i < visibleRows; i++) {
        const idx = this.sfxScroll + i;
        const entry = SFX_CATALOG[idx];
        if (!entry) continue;

        const ry = deckY + 4 + i * rowH;
        const selected = idx === this.sfxIndex;

        if (selected) {
          ctx.fillStyle = PALETTE.AMBER;
          ctx.fillRect(listX + 3, ry, listW - 6, rowH - 1);
        }

        const num = String(idx + 1).padStart(2, '0');
        const prefix = selected ? '▶' : ' ';
        const line = `${prefix}${num}. ${truncateText(entry.label, 19)}`;
        drawPixelText(ctx, line, listX + 6, ry + 3, {
          font: FONT_UI,
          size: 8,
          color: selected ? PALETTE.BLACK : PALETTE.WHITE,
        });
      }
    }

    // Right column: Cyan Frequency Equalizer + Oscilloscope Wave (Sheet 30)
    const eqX = listX + listW + 8;
    const eqW = panelX + panelW - 16 - eqX;
    const eqH = 82;

    ctx.strokeStyle = PALETTE.DARK_GRAY;
    ctx.strokeRect(eqX + 0.5, deckY + 0.5, eqW - 1, eqH - 1);

    drawPixelText(ctx, 'FREQ EQUALIZER', eqX + 5, deckY + 4, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.LIGHT_GRAY,
    });

    // 5-band segmented Cyan LED bars
    const barW = 11;
    const barGap = 4;
    const barBaseY = deckY + 56;
    const maxSegs = 9;
    for (let i = 0; i < 5; i++) {
      const bx = eqX + 6 + i * (barW + barGap);
      const val = this.eqSmoothed[i] ?? 0;
      const litSegs = Math.round(val * maxSegs);
      for (let s = 0; s < maxSegs; s++) {
        const sy = barBaseY - s * 4;
        ctx.fillStyle = s < litSegs ? PALETTE.CYAN : PALETTE.SLATE;
        ctx.fillRect(bx, sy, barW, 3);
      }
    }

    // Mini Cyan Oscilloscope waveform below equalizer
    const oscX = eqX + 6;
    const oscY = deckY + 70;
    const oscW = eqW - 12;
    const wave = this.audio.getWaveformSamples(24);
    ctx.strokeStyle = PALETTE.CYAN;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < wave.length; i++) {
      const wx = oscX + (i / (wave.length - 1)) * oscW;
      const sample = wave[i] ?? 0;
      const idle =
        playing || this.lastSfxPulse > 0.05
          ? Math.sin(this.elapsed * 14 + i * 0.55) * 0.18
          : 0;
      const wy = oscY + Math.max(-8, Math.min(8, (sample + idle) * 14));
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();

    // Amber `[ PLAY TRACK ]` / `[ PLAY SFX ]` button below EQ
    const playBtnY = deckY + eqH + 6;
    ctx.fillStyle = PALETTE.AMBER;
    ctx.fillRect(eqX, playBtnY, eqW, 18);
    drawPixelText(
      ctx,
      this.soundTab === 'ost' ? '[ PLAY TRACK ]' : '[ PLAY SFX ]',
      eqX + eqW / 2,
      playBtnY + 5,
      {
        font: FONT_UI,
        size: 8,
        color: PALETTE.BLACK,
        align: 'center',
      }
    );

    // Clean EQ band legend below button
    const shortBands = ['60', '250', '1K', '4K', '16K'];
    for (let i = 0; i < 5; i++) {
      const bx = eqX + 6 + i * (barW + barGap) + Math.floor(barW / 2);
      drawPixelText(ctx, shortBands[i] ?? '', bx, playBtnY + 21, {
        font: FONT_UI,
        size: 6,
        color: PALETTE.MID_GRAY,
        align: 'center',
      });
    }

    // Bottom info banner showing selected track metadata or SFX description
    const infoY = deckY + deckH + 10;
    ctx.fillStyle = PALETTE.PANEL_BG;
    ctx.fillRect(leftX, infoY, panelW - 32, 42);
    ctx.strokeStyle = PALETTE.DARK_GRAY;
    ctx.strokeRect(leftX + 0.5, infoY + 0.5, panelW - 33, 41);

    if (this.soundTab === 'ost') {
      const track = OST_TRACKS[this.ostIndex];
      if (track) {
        const cleanUsage = track.usage.replace(/`/g, '');
        drawPixelText(
          ctx,
          `${track.id} // ${truncateText(track.title.toUpperCase(), 48)}`,
          leftX + 8,
          infoY + 5,
          { font: FONT_UI, size: 8, color: PALETTE.AMBER }
        );
        drawPixelText(
          ctx,
          truncateText(`${track.feel || '1995 OST'} | ${cleanUsage}`, 60),
          leftX + 8,
          infoY + 17,
          { font: FONT_UI, size: 8, color: PALETTE.LIGHT_GRAY }
        );

        const activeMp3 = this.audio.getCurrentCueTrack()?.filename;
        const fileNote =
          status === 'playing_file' && this.audio.getCurrentTrack()?.id === track.id
            ? `PLAYING: public/assets/music/${activeMp3 ?? track.file}`
            : status === 'playing_preview' && this.audio.getCurrentTrack()?.id === track.id
              ? `SYNTH PREVIEW — READY FOR ${track.file}`
              : `DISC ${track.disc.slice(0, 6).toUpperCase()}  [Z] PLAY`;
        drawPixelText(ctx, truncateText(fileNote, 62), leftX + 8, infoY + 29, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.CYAN,
        });
      }
    } else {
      const entry = SFX_CATALOG[this.sfxIndex];
      if (entry) {
        drawPixelText(ctx, `SFX // ${entry.label}`, leftX + 8, infoY + 6, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.AMBER,
        });
        drawPixelText(ctx, entry.description.toUpperCase(), leftX + 8, infoY + 19, {
          font: FONT_UI,
          size: 8,
          color: PALETTE.LIGHT_GRAY,
        });
        drawPixelText(
          ctx,
          'PROCEDURAL WEB AUDIO SYNTH — PRESS [Z] OR [ENTER] TO TRIGGER',
          leftX + 8,
          infoY + 30,
          { font: FONT_UI, size: 8, color: PALETTE.CYAN }
        );
      }
    }
  }

  // ============================================================================
  // LOADED TAPE PROLOGUE READY SCREEN
  // ============================================================================

  private renderTapeLoadedScreen(ctx: CanvasRenderingContext2D): void {
    const save: SaveSlotData | null = this.saves.getActiveSave();
    const panelW = 392;
    const panelH = 200;
    const panelX = Math.floor((VIRTUAL_WIDTH - panelW) / 2);
    const panelY = 35;

    const slotLabel = save ? `TAPE ${save.slot} // ${save.zoneName}` : 'TAPE LOADED';
    drawAnalogPanel(ctx, panelX, panelY, panelW, panelH, {
      headerLabel: slotLabel,
      borderWidth: 8,
    });

    if (!save) return;

    const innerX = panelX + 18;
    const innerW = panelW - 36;

    // Header status line + live playtime odometer
    drawPixelText(ctx, `${save.act.toUpperCase()} — OCTOBER 14, 1995`, innerX, panelY + 16, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.AMBER,
    });
    drawPixelText(
      ctx,
      `TIME ${SaveManager.formatPlaytime(this.saves.getPlaytimeSeconds())}`,
      innerX + innerW,
      panelY + 16,
      { font: FONT_DISPLAY, size: 8, color: PALETTE.CYAN, align: 'right' }
    );

    ctx.fillStyle = PALETTE.DARK_GRAY;
    ctx.fillRect(innerX, panelY + 29, innerW, 1);

    // Active Party Cards (from src/data/party.json)
    save.party.forEach((member, idx) => {
      const cy = panelY + 36 + idx * 34;
      ctx.strokeStyle = idx === 0 ? PALETTE.AMBER : PALETTE.LIGHT_GRAY;
      ctx.strokeRect(innerX + 0.5, cy + 0.5, innerW - 1, 28);

      drawPixelText(ctx, `${member.name}  LV.${member.lv}`, innerX + 8, cy + 5, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.WHITE,
      });
      drawPixelText(
        ctx,
        `HP ${member.hp}/${member.maxHp}`,
        innerX + 128,
        cy + 5,
        { font: FONT_UI, size: 8, color: PALETTE.AMBER }
      );
      drawPixelText(
        ctx,
        `HZ ${member.hz}/${member.maxHz}`,
        innerX + 234,
        cy + 5,
        { font: FONT_UI, size: 8, color: PALETTE.CYAN }
      );

      drawPixelText(
        ctx,
        `GEAR: ${member.weapon.replace(/_/g, ' ').toUpperCase()}`,
        innerX + 8,
        cy + 16,
        { font: FONT_UI, size: 8, color: PALETTE.MID_GRAY }
      );
    });

    // Engine status summary box
    const boxY = panelY + 110;
    ctx.fillStyle = PALETTE.PANEL_BG;
    ctx.fillRect(innerX, boxY, innerW, 44);
    ctx.strokeStyle = PALETTE.DARK_GRAY;
    ctx.strokeRect(innerX + 0.5, boxY + 0.5, innerW - 1, 43);

    drawPixelText(ctx, 'MILESTONE 1 CORE ENGINE ONLINE', innerX + 8, boxY + 6, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.CYAN,
    });
    drawPixelText(
      ctx,
      `ASSETS: ${this.manifestAssetCount} SLICED PNGS  |  WALLET: ${save.quarters}¢`,
      innerX + 8,
      boxY + 18,
      { font: FONT_UI, size: 8, color: PALETTE.LIGHT_GRAY }
    );
    drawPixelText(
      ctx,
      'NEXT MILESTONE: ZONE_00_OAKHAVEN OVERWORLD',
      innerX + 8,
      boxY + 30,
      { font: FONT_UI, size: 8, color: PALETTE.MID_GRAY }
    );

    // Bottom save / eject controls
    const btnY = panelY + panelH - 32;
    ctx.fillStyle = PALETTE.AMBER;
    ctx.fillRect(innerX, btnY, 122, 18);
    drawPixelText(ctx, '● SAVE TAPE [Z]', innerX + 61, btnY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.BLACK,
      align: 'center',
    });

    ctx.strokeStyle = PALETTE.WHITE;
    ctx.strokeRect(innerX + 130.5, btnY + 0.5, 134, 17);
    drawPixelText(ctx, '⏏ EJECT TO TITLE [X]', innerX + 197, btnY + 5, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
      align: 'center',
    });

    if (this.saveToastTimer > 0) {
      drawPixelText(ctx, 'SAVED!', innerX + innerW, btnY + 5, {
        font: FONT_UI,
        size: 8,
        color: PALETTE.CYAN,
        align: 'right',
      });
    }
  }

  private renderStaticGlitch(ctx: CanvasRenderingContext2D, intensity: number): void {
    const bands = Math.ceil(16 * intensity);
    for (let i = 0; i < bands; i++) {
      const y = Math.floor(Math.random() * VIRTUAL_HEIGHT);
      const h = 1 + Math.floor(Math.random() * 3);
      const alpha = (0.12 + Math.random() * 0.28) * intensity;
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.fillRect(0, y, VIRTUAL_WIDTH, h);
    }
  }
}
