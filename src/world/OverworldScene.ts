import type { BattleVictoryResult } from '../battle/BattleScene';
import prologueEventsData from '../data/dialogue/prologue_events.json';
import mercerHouseMap from '../data/maps/mercer_house.json';
import oakhavenTownMap from '../data/maps/oakhaven_town.json';
import outskirtsCulvertMap from '../data/maps/outskirts_culvert.json';
import { AudioManager, type AmbienceId } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import { SaveManager, type SaveSlotData } from '../engine/SaveManager';
import { SpriteCache } from '../engine/SpriteCache';
import type { TouchControlsMode } from '../input/TouchControls';
import { Camera, type RoomBounds } from '../render/Camera';
import {
  CharacterSprites,
  advanceCharacterAnim,
  createCharacterAnimState,
  resolveCharacterId,
  type ActiveEmote,
  type CharacterAnimState,
  type EmoteType,
} from '../render/CharacterSprites';
import { LightingEngine, type LightSource } from '../render/LightingEngine';
import {
  FONT_UI,
  HOMEBOUND_PALETTE,
  PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  drawPixelText,
  drawScanlines,
  getZoneTheme,
} from '../render/Palette';
import { TileAtlas } from '../render/TileAtlas';
import { DialogueBox } from '../ui/DialogueBox';
import { EndOfPrologueOverlay } from '../ui/EndOfPrologueOverlay';
import { PauseMenu } from '../ui/PauseMenu';
import { SaveDeckModal } from '../ui/SaveDeckModal';
import { ShopModal } from '../ui/ShopModal';
import type {
  BattleLaunchSpec,
  DialogueChoice,
  DialogueStep,
  FacingDir,
  MapNpcDef,
  MapRoamingEnemyDef,
  MapWarpDef,
  ScriptedEvent,
  TileMapData,
} from './MapTypes';
import { PartyFollower } from './PartyFollower';

const MAPS: Record<string, TileMapData> = {
  mercer_house: mercerHouseMap as TileMapData,
  oakhaven_town: oakhavenTownMap as TileMapData,
  outskirts_culvert: outskirtsCulvertMap as TileMapData,
};

const EVENTS: Record<string, ScriptedEvent> = (
  prologueEventsData as { events: Record<string, ScriptedEvent> }
).events;

/**
 * Distinct cozy interior rooms inside Mercer House separated by 250ms fade-to-black
 * transitions so adjacent rooms never awkwardly bleed onto the zoomed-in 15x9 viewport.
 */
const MERCER_ROOMS: Record<string, RoomBounds> = {
  living_kitchen: {
    id: 'living_kitchen',
    minTileX: 0,
    minTileY: 0,
    maxTileX: 14,
    maxTileY: 16,
    hudLabel: 'MERCER HOUSE // 1F',
  },
  danny_room: {
    id: 'danny_room',
    minTileX: 13,
    minTileY: 0,
    maxTileX: 21,
    maxTileY: 14,
    hudLabel: "DANNY'S ROOM // 2F",
  },
  sam_room: {
    id: 'sam_room',
    minTileX: 20,
    minTileY: 0,
    maxTileX: 28,
    maxTileY: 14,
    hudLabel: "SAM'S ROOM // 2F",
  },
};

interface RoamingEnemyRuntime {
  def: MapRoamingEnemyDef;
  baseX: number;
  baseY: number;
  x: number;
  y: number;
  phase: number;
}

interface RenderableEntity {
  sortY: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Playable 1:1 Pixel-Grid Overworld Scene (`VISUAL_STYLE_GUIDE.md`):
 * - Cozy uniform 2x zoomed camera (~15x9 tiles) with 250ms fade-to-black transitions
 * - Hand-authored 16x16 TileAtlas + true 2.5D walls + grounded scaled furniture
 * - 16x24 4-direction CharacterSprites with 4-frame walk cycles, idle breathing/blinking,
 *   foot-plant synced SfxSynth footsteps, EarthBound-style PartyFollower trail,
 *   and bouncing cutscene emote bubbles (`!`, `?`, `...`, `♪`, walkie-static)
 * - Atmospheric LightingEngine (ambient zone veils, additive light pools, 1px rain/ripples/Drift)
 * - Touch-aware HUD spacing (zero overlap with mobile DECK/FULL buttons)
 */
export class OverworldScene {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly sprites: SpriteCache;

  // Unified handmade 16-bit rendering subsystems
  private readonly camera = new Camera();
  private readonly tileAtlas = new TileAtlas();
  private readonly charSprites = new CharacterSprites();
  private readonly lighting = new LightingEngine();

  private readonly dialogue: DialogueBox;
  private readonly pauseMenu: PauseMenu;
  private readonly saveDeck: SaveDeckModal;
  private readonly shopModal: ShopModal;
  private readonly endPrologueOverlay: EndOfPrologueOverlay;
  private readonly partyTrail: PartyFollower;

  private currentMap: TileMapData = MAPS.mercer_house!;
  private playerX = 23 * 16 + 8;
  private playerY = 7 * 16 + 12;
  private playerFacing: FacingDir = 'down';
  private playerMoving = false;
  private playerSprinting = false;
  private readonly playerAnim: CharacterAnimState = createCharacterAnimState('down', 0);

  // Per-NPC persistent animation state (direction + idle breath/blink phase)
  private readonly npcAnims = new Map<string, CharacterAnimState>();
  // Active cutscene emote bubble above speaker
  private activeEmote: ActiveEmote | null = null;

  private roamingEnemies: RoamingEnemyRuntime[] = [];

  private warpCooldown = 0;
  private roomTransitionCooldown = 0;
  private interactCooldown = 0;
  private encounterGrace = 0;

  // Post-save transition timer for End of Prologue screen
  private pendingPrologueEndTimer: number | null = null;

  // Active ambient audio cue & AmbienceEngine tracking (prevents clobbering cutscene cues)
  private lastAmbientCueId: string | null = null;
  private lastAmbienceId: AmbienceId | null = null;
  private cueLockedByCutscene = false;

  private elapsed = 0;
  private scanlinesEnabled = true;
  private onReturnToTitleCb: () => void;
  private onStartBattleCb?: (spec: BattleLaunchSpec) => void;
  private getTouchControlsModeCb?: () => TouchControlsMode;
  private onCycleTouchControlsModeCb?: () => TouchControlsMode;
  private isTouchControlsVisibleCb?: () => boolean;

  constructor(
    input: InputManager,
    audio: AudioManager,
    saves: SaveManager,
    onReturnToTitle: () => void,
    options?: {
      sprites?: SpriteCache;
      onStartBattle?: (spec: BattleLaunchSpec) => void;
      getTouchControlsMode?: () => TouchControlsMode;
      onCycleTouchControlsMode?: () => TouchControlsMode;
      isTouchControlsVisible?: () => boolean;
    }
  ) {
    this.input = input;
    this.audio = audio;
    this.saves = saves;
    this.onReturnToTitleCb = onReturnToTitle;
    this.onStartBattleCb = options?.onStartBattle;
    this.getTouchControlsModeCb = options?.getTouchControlsMode;
    this.onCycleTouchControlsModeCb = options?.onCycleTouchControlsMode;
    this.isTouchControlsVisibleCb = options?.isTouchControlsVisible;

    this.sprites = options?.sprites ?? new SpriteCache();
    this.dialogue = new DialogueBox(input, audio, this.sprites);
    this.pauseMenu = new PauseMenu(input, audio, saves, this.sprites);
    this.saveDeck = new SaveDeckModal(input, audio, saves);
    this.shopModal = new ShopModal(input, audio, saves, this.sprites);
    this.endPrologueOverlay = new EndOfPrologueOverlay(input, audio, saves);
    this.partyTrail = new PartyFollower(18);
  }

  private initMapActors(map: TileMapData): void {
    const ts = map.tileSize;
    this.roamingEnemies = (map.roamingEnemies ?? []).map((def, idx) => {
      const bx = def.tileX * ts + 8;
      const by = def.tileY * ts + 12;
      return {
        def,
        baseX: bx,
        baseY: by,
        x: bx,
        y: by,
        phase: idx * 1.9,
      };
    });

    this.npcAnims.clear();
    map.npcs.forEach((npc, idx) => {
      this.npcAnims.set(npc.id, createCharacterAnimState(npc.facing, idx * 0.73 + 0.4));
    });
  }

  private syncPartyTrailRoster(snapBehind = false): void {
    const save = this.saves.getActiveSave();
    const ids = save ? save.party.map((m) => m.id) : ['sam'];
    // Also honor legacy danny_joined flag if present
    if (save?.flags.danny_joined && !ids.includes('danny')) {
      ids.push('danny');
    }
    this.partyTrail.syncRoster(ids, this.playerX, this.playerY, this.playerFacing);
    if (snapBehind) {
      this.partyTrail.resetBehind(this.playerX, this.playerY, this.playerFacing);
    }
  }

  private resolveMercerRoomForTile(tx: number): RoomBounds {
    if (tx >= 20) return MERCER_ROOMS.sam_room!;
    if (tx >= 13) return MERCER_ROOMS.danny_room!;
    return MERCER_ROOMS.living_kitchen!;
  }

  private syncRoomBoundsForCurrentMap(snapCamera = false): void {
    if (this.currentMap.id === 'mercer_house') {
      const tx = Math.floor(this.playerX / this.currentMap.tileSize);
      this.camera.setRoomBounds(this.resolveMercerRoomForTile(tx));
    } else {
      this.camera.setRoomBounds(null);
    }
    if (snapCamera) {
      this.snapCamera();
    }
  }

  /**
   * Check whether Sam crossed an interior room doorway in Mercer House and trigger
   * a crisp 250ms fade-to-black transition between Sam's Room, Danny's Room, and 1F Living/Kitchen.
   */
  private checkInteriorRoomTransition(): boolean {
    if (this.currentMap.id !== 'mercer_house' || this.roomTransitionCooldown > 0) {
      return false;
    }
    const active = this.camera.getRoomBounds();
    if (!active) return false;

    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);

    let nextRoom: RoomBounds | null = null;
    let targetTileX = tx;
    let targetFacing: FacingDir = this.playerFacing;

    if (active.id === 'sam_room' && tx <= 20) {
      nextRoom = MERCER_ROOMS.danny_room!;
      targetTileX = 19;
      targetFacing = 'left';
    } else if (active.id === 'danny_room' && tx >= 20) {
      nextRoom = MERCER_ROOMS.sam_room!;
      targetTileX = 21;
      targetFacing = 'right';
    } else if (active.id === 'danny_room' && tx <= 13) {
      nextRoom = MERCER_ROOMS.living_kitchen!;
      targetTileX = 12;
      targetFacing = 'left';
    } else if (active.id === 'living_kitchen' && tx >= 13) {
      nextRoom = MERCER_ROOMS.danny_room!;
      targetTileX = 14;
      targetFacing = 'right';
    }

    if (!nextRoom) return false;

    this.roomTransitionCooldown = 0.35;
    this.playerMoving = false;
    this.audio.playSfx('door_open');
    const destRoom = nextRoom;
    const destX = targetTileX * ts + 8;

    this.camera.startFadeTransition(() => {
      this.playerX = destX;
      this.playerFacing = targetFacing;
      this.playerAnim.facing = targetFacing;
      this.camera.setRoomBounds(destRoom);
      this.partyTrail.resetBehind(this.playerX, this.playerY, this.playerFacing);
      this.snapCamera();
      this.syncAmbientCue();
    }, 0.25);
    return true;
  }

  /**
   * Resolve the Disc 1 soundtrack cue for Sam's current map and sub-region,
   * wiring all Prologue (OAK_01..OAK_06) and Zone 1 (DRF_01..DRF_06) scenes.
   */
  private resolveAmbientCueForPosition(): string {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);
    const ty = Math.floor(this.playerY / ts);

    if (this.currentMap.id === 'mercer_house') {
      if (tx >= 20) return 'OAK_03_UPSTAIRS_SAMS_ROOM';
      if (tx >= 13 && ty <= 10) return 'OAK_04_DANNYS_ROOM';
      return 'OAK_01_02_KITCHEN_LIVING';
    }

    if (this.currentMap.id === 'oakhaven_town') {
      if (tx >= 14 && tx <= 19 && ty >= 7 && ty <= 11) {
        return 'DRF_05_SERVICE_STATION';
      }
      if (tx >= 9 && tx <= 14 && ty >= 9 && ty <= 13) {
        return 'OAK_05_BACKYARD';
      }
      if (ty >= 17) {
        return 'DRF_04_SUNKEN_SCHOOLYARD';
      }
      return 'OAK_01_INTRO';
    }

    if (this.currentMap.id === 'outskirts_culvert') {
      if (tx <= 11 && ty >= 14) {
        return 'DRF_03_BUS_STOP_SAFE_ZONE';
      }
      if (ty <= 10 && tx >= 17) {
        return 'DRF_06_POWER_LINE_CAUSEWAY';
      }
      if (ty <= 10 && tx < 15 && !this.saves.getFlag('culvert_leviathan_cleared')) {
        return 'OAK_06_CREEK_ESCAPE';
      }
      return 'DRF_01_02_DROWNED_OUTSKIRTS';
    }

    return 'OAK_01_INTRO';
  }

  /**
   * Resolve the procedural AmbienceEngine bed for Sam's current map and sub-region,
   * independently crossfading over 1.2s alongside the MP3 soundtrack.
   */
  private resolveAmbienceForPosition(): AmbienceId {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);
    const ty = Math.floor(this.playerY / ts);

    if (this.currentMap.id === 'mercer_house') {
      return 'AMB_RAIN_INDOOR';
    }

    if (this.currentMap.id === 'oakhaven_town') {
      if (tx >= 14 && tx <= 19 && ty >= 7 && ty <= 11) {
        return 'AMB_PAYPHONE_FOG';
      }
      if (ty >= 17) {
        return 'AMB_DRIFT_STATIC';
      }
      return 'AMB_RAIN_OUTDOOR';
    }

    if (this.currentMap.id === 'outskirts_culvert') {
      if (tx <= 11 && ty >= 14) {
        return 'AMB_SAFE_LANTERN';
      }
      if (ty <= 10 && tx >= 17) {
        return 'AMB_HIGH_VOLTAGE';
      }
      if (ty <= 10 && tx < 15 && !this.saves.getFlag('culvert_leviathan_cleared')) {
        return 'AMB_FLASH_FLOOD';
      }
      return 'AMB_DRIFT_STATIC';
    }

    return 'AMB_RAIN_OUTDOOR';
  }

  private syncAmbientCue(force = false): void {
    if (this.cueLockedByCutscene && !force) return;
    const nextCue = this.resolveAmbientCueForPosition();
    if (force || nextCue !== this.lastAmbientCueId || this.audio.getCurrentCueId() !== nextCue) {
      this.lastAmbientCueId = nextCue;
      void this.audio.playCue(nextCue);
    }

    const nextAmb = this.resolveAmbienceForPosition();
    if (force || nextAmb !== this.lastAmbienceId || this.audio.getCurrentAmbience() !== nextAmb) {
      this.lastAmbienceId = nextAmb;
      this.audio.setAmbience(nextAmb, 1.2);
    }
  }

  /**
   * Hydrate the overworld from an active SaveSlotData (called from TitleScreen).
   */
  public loadFromSave(save: SaveSlotData, isFreshNewTape: boolean): void {
    const map = MAPS[save.mapId] ?? MAPS.mercer_house!;
    this.currentMap = map;
    this.initMapActors(map);
    this.playerX = save.playerPos.x * map.tileSize + 8;
    this.playerY = save.playerPos.y * map.tileSize + 12;
    this.playerFacing = save.playerPos.facing;
    this.playerAnim.facing = this.playerFacing;
    this.playerMoving = false;
    this.playerSprinting = false;
    this.activeEmote = null;

    this.camera.startFadeIn(0.25);
    this.warpCooldown = 0.4;
    this.roomTransitionCooldown = 0.35;
    this.interactCooldown = 0.25;
    this.encounterGrace = 0.8;
    this.pendingPrologueEndTimer = null;
    this.cueLockedByCutscene = false;
    this.lastAmbientCueId = null;
    this.lastAmbienceId = null;

    this.dialogue.close();
    this.endPrologueOverlay.close();
    this.syncPartyTrailRoster(true);

    this.audio.setBattleAmbienceDucking(false);
    this.audio.syncCassetteFromSave(save);
    this.syncRoomBoundsForCurrentMap(true);

    if (isFreshNewTape && !save.flags.saw_wakeup_intro) {
      this.saves.setFlag('saw_wakeup_intro', true);
      this.lastAmbienceId = 'AMB_RAIN_INDOOR';
      this.audio.setAmbience('AMB_RAIN_INDOOR', 1.2);
      this.triggerEvent('prologue_wakeup');
    } else {
      this.syncAmbientCue(true);
    }
  }

  /**
   * Called by main.ts after BattleScene finishes in Victory (defeat or REACH spare).
   */
  public onBattleCompleted(result: BattleVictoryResult, spec: BattleLaunchSpec): void {
    this.encounterGrace = 1.25;
    this.interactCooldown = 0.25;
    this.cueLockedByCutscene = false;
    this.audio.setBattleAmbienceDucking(false);

    if (spec.defeatedFlag) {
      this.saves.setFlag(spec.defeatedFlag, true);
    }

    const followUpEventId =
      result.pacified && spec.onSpareEventId
        ? spec.onSpareEventId
        : !result.pacified && spec.onDefeatEventId
          ? spec.onDefeatEventId
          : spec.onDefeatEventId;

    if (followUpEventId) {
      this.triggerEvent(followUpEventId);
    } else {
      this.syncAmbientCue(true);
    }
  }

  public syncPlayerToSave(): void {
    const save = this.saves.getActiveSave();
    if (!save) return;
    save.mapId = this.currentMap.id;
    save.zoneName = this.currentMap.hudLocation;
    save.playerPos = {
      x: Math.max(0, Math.min(this.currentMap.width - 1, Math.floor(this.playerX / 16))),
      y: Math.max(0, Math.min(this.currentMap.height - 1, Math.floor(this.playerY / 16))),
      facing: this.playerFacing,
    };
  }

  private snapCamera(): void {
    this.camera.snapTo(
      this.playerX,
      this.playerY,
      this.currentMap.width,
      this.currentMap.height,
      this.currentMap.tileSize
    );
  }

  public update(dt: number): void {
    this.elapsed += dt;
    this.saves.tickOdometer(dt);

    if (this.warpCooldown > 0) this.warpCooldown = Math.max(0, this.warpCooldown - dt);
    if (this.roomTransitionCooldown > 0) {
      this.roomTransitionCooldown = Math.max(0, this.roomTransitionCooldown - dt);
    }
    if (this.interactCooldown > 0) this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    if (this.encounterGrace > 0) this.encounterGrace = Math.max(0, this.encounterGrace - dt);

    // Update active cutscene emote bubble timer
    if (this.activeEmote) {
      this.activeEmote.age += dt;
      if (this.activeEmote.age >= this.activeEmote.duration) {
        this.activeEmote = null;
      }
    }

    // Update weather & ambient particles continuously
    const theme = getZoneTheme(this.currentMap.id);
    this.lighting.update(dt, theme);

    // Advance subtle NPC idle breathing/blinking cycles
    for (const anim of this.npcAnims.values()) {
      advanceCharacterAnim(anim, false, false, dt);
    }

    // Delayed transition into EndOfPrologueOverlay right after post-boss tape save
    if (this.pendingPrologueEndTimer !== null) {
      this.pendingPrologueEndTimer -= dt;
      if (this.pendingPrologueEndTimer <= 0) {
        this.pendingPrologueEndTimer = null;
        if (this.saveDeck.isActive()) {
          this.saveDeck.close();
        }
        this.openEndOfPrologue();
        return;
      }
    }

    // 1. 250ms fade-to-black transition (map warps & distinct Mercer House room transitions)
    if (this.camera.updateFade(dt)) {
      advanceCharacterAnim(this.playerAnim, false, false, dt);
      return;
    }

    // 2. End of Prologue screen
    if (this.endPrologueOverlay.isActive()) {
      this.endPrologueOverlay.update(dt);
      return;
    }

    // 3. Active modal overlays block overworld movement
    if (this.saveDeck.isActive()) {
      this.saveDeck.update(dt);
      if (!this.saveDeck.isActive()) this.interactCooldown = 0.22;
      return;
    }
    if (this.shopModal.isActive()) {
      this.shopModal.update(dt);
      if (!this.shopModal.isActive()) this.interactCooldown = 0.22;
      return;
    }
    if (this.pauseMenu.isActive()) {
      this.pauseMenu.update(dt);
      if (!this.pauseMenu.isActive()) this.interactCooldown = 0.22;
      return;
    }

    const wasDialogueOpen = this.dialogue.isActive();
    this.dialogue.update(dt);
    if (wasDialogueOpen) {
      // Keep Sam & followers gently breathing while dialogue plays
      advanceCharacterAnim(this.playerAnim, false, false, dt);
      for (const f of this.partyTrail.members) {
        advanceCharacterAnim(f.anim, false, false, dt);
      }
      if (!this.dialogue.isActive()) {
        this.interactCooldown = 0.22;
        this.activeEmote = null;
      }
      return;
    }

    // 4. Open Pause Menu on C / Esc / DECK
    if (this.input.isJustPressed('pause')) {
      this.syncPlayerToSave();
      this.pauseMenu.open({
        getCurrentMapId: () => this.currentMap.id,
        onReturnToTitle: () => {
          this.syncPlayerToSave();
          this.saves.ejectActiveTape();
          this.onReturnToTitleCb();
        },
        onClose: () => {
          this.interactCooldown = 0.22;
        },
        onToggleScanlines: () => {
          this.scanlinesEnabled = !this.scanlinesEnabled;
          return this.scanlinesEnabled;
        },
        isScanlinesEnabled: () => this.scanlinesEnabled,
        getTouchControlsMode: () => this.getTouchControlsModeCb?.() ?? 'auto',
        onCycleTouchControlsMode: () => this.onCycleTouchControlsModeCb?.() ?? 'auto',
      });
      return;
    }

    // 5. Player movement (Arrow / WASD / Mobile D-Pad; hold X / Shift / B to sprint)
    this.updatePlayerMovement(dt);

    // 6. Update EarthBound-style PartyFollower trail (Danny, Maya, Vesper, Rivet)
    this.syncPartyTrailRoster(false);
    this.partyTrail.update(
      this.playerX,
      this.playerY,
      this.playerFacing,
      this.playerMoving,
      this.playerSprinting,
      dt
    );

    // 7. Interior doorway fade transitions (Mercer House distinct rooms)
    if (this.checkInteriorRoomTransition()) {
      return;
    }

    // 8. Update patrolling roaming enemies & proximity encounter check
    if (this.updateRoamingEnemies(dt)) {
      return;
    }

    // 9. Smooth integer-snapped cozy camera follow
    this.camera.follow(
      this.playerX,
      this.playerY,
      this.currentMap.width,
      this.currentMap.height,
      this.currentMap.tileSize,
      dt
    );

    // 10. Auto-trigger story zones (e.g. Storm Culvert boss mouth climax)
    if (this.checkAutoTriggers()) {
      return;
    }

    // 11. Interaction on Z / Enter / A
    if (this.interactCooldown <= 0 && this.input.isJustPressed('confirm')) {
      this.tryInteract();
    }

    // 12. Warp door collision check
    if (this.warpCooldown <= 0) {
      this.checkWarpTrigger();
    }
  }

  private updateRoamingEnemies(dt: number): boolean {
    for (const roam of this.roamingEnemies) {
      if (this.saves.getFlag(roam.def.hideIfFlag)) continue;
      const angularSpeed = roam.def.speed / Math.max(10, roam.def.patrolRangePx);
      roam.phase += dt * angularSpeed;
      const offset = Math.sin(roam.phase) * roam.def.patrolRangePx;
      if (roam.def.patrolAxis === 'x') {
        roam.x = roam.baseX + offset;
        roam.y = roam.baseY;
      } else {
        roam.x = roam.baseX;
        roam.y = roam.baseY + offset;
      }

      if (this.encounterGrace <= 0 && this.onStartBattleCb) {
        const dist = Math.hypot(this.playerX - roam.x, this.playerY - roam.y);
        if (dist <= 13) {
          this.syncPlayerToSave();
          this.audio.sfx.playStaticBurst(0.14);
          this.onStartBattleCb({
            enemyId: roam.def.enemyId,
            defeatedFlag: roam.def.hideIfFlag,
          });
          return true;
        }
      }
    }
    return false;
  }

  private checkAutoTriggers(): boolean {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);
    const ty = Math.floor(this.playerY / ts);

    for (const z of this.currentMap.interactZones) {
      if (!z.autoTrigger) continue;
      if (z.onceFlag && this.saves.getFlag(z.onceFlag)) continue;
      if (tx >= z.x && tx < z.x + z.w && ty >= z.y && ty < z.y + z.h) {
        this.triggerEvent(z.eventId);
        return true;
      }
    }
    return false;
  }

  private updatePlayerMovement(dt: number): void {
    let dx = 0;
    let dy = 0;
    if (this.input.isDown('left')) dx -= 1;
    if (this.input.isDown('right')) dx += 1;
    if (this.input.isDown('up')) dy -= 1;
    if (this.input.isDown('down')) dy += 1;

    if (dx === 0 && dy === 0) {
      this.playerMoving = false;
      this.playerSprinting = false;
      advanceCharacterAnim(this.playerAnim, false, false, dt);
      return;
    }

    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    if (Math.abs(dx) >= Math.abs(dy)) {
      this.playerFacing = dx < 0 ? 'left' : 'right';
    } else {
      this.playerFacing = dy < 0 ? 'up' : 'down';
    }
    this.playerAnim.facing = this.playerFacing;

    const running = this.input.isDown('cancel');
    this.playerSprinting = running;
    const speed = running ? 96 : 64;
    const stepX = dx * speed * dt;
    const stepY = dy * speed * dt;

    const prevX = this.playerX;
    const prevY = this.playerY;

    const nextX = this.playerX + stepX;
    if (!this.isBlockedAt(nextX, this.playerY)) {
      this.playerX = nextX;
    }

    const nextY = this.playerY + stepY;
    if (!this.isBlockedAt(this.playerX, nextY)) {
      this.playerY = nextY;
    }

    const moved = Math.hypot(this.playerX - prevX, this.playerY - prevY) > 0.05;
    this.playerMoving = moved;

    // Advance 4-frame walk cycle (7 fps walk / 11 fps sprint) & fire footstep SFX
    // strictly on the two foot-plant frames (frame 1 & frame 3)!
    const footPlanted = advanceCharacterAnim(this.playerAnim, moved, running, dt);
    if (footPlanted) {
      this.playSurfaceFootstep();
    }
    this.syncAmbientCue();
  }

  private playSurfaceFootstep(): void {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);
    const ty = Math.floor(this.playerY / ts);
    const ground = this.currentMap.ground[ty]?.[tx] ?? '';
    const deco = this.currentMap.deco?.[ty]?.[tx] ?? '';

    if (
      deco === 'stairs' ||
      (this.currentMap.id === 'mercer_house' && tx >= 6 && tx <= 9 && ty >= 3 && ty <= 6)
    ) {
      this.audio.playSfx('step_creak_loud');
      return;
    }

    if (deco.startsWith('puddle') || ground.startsWith('water')) {
      this.audio.playSfx('step_puddle');
      return;
    }

    if (
      ground.includes('wood') ||
      ground.includes('bridge') ||
      ground.includes('rug') ||
      ground.includes('carpet') ||
      ground.includes('kitchen')
    ) {
      this.audio.playSfx('step_wood');
      return;
    }

    if (
      ground.includes('asphalt') ||
      ground.includes('road') ||
      ground.includes('sidewalk')
    ) {
      this.audio.playSfx('step_wet_pavement');
      return;
    }

    this.audio.playSfx('step_mud');
  }

  private isBlockedAt(px: number, py: number): boolean {
    const halfW = 5;
    const halfH = 4;
    const corners: Array<[number, number]> = [
      [px - halfW, py - halfH],
      [px + halfW, py - halfH],
      [px - halfW, py + halfH],
      [px + halfW, py + halfH],
    ];

    for (const [cx, cy] of corners) {
      if (this.isPointSolid(cx, cy)) return true;
    }
    return false;
  }

  private isPointSolid(px: number, py: number): boolean {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(px / ts);
    const ty = Math.floor(py / ts);

    if (tx < 0 || ty < 0 || tx >= this.currentMap.width || ty >= this.currentMap.height) {
      return true;
    }
    if ((this.currentMap.collisions[ty]?.[tx] ?? 1) !== 0) {
      return true;
    }

    for (const prop of this.currentMap.props) {
      if (prop.hideIfFlag && this.saves.getFlag(prop.hideIfFlag)) continue;
      const s = prop.solid;
      if (!s) continue;
      if (tx >= s.x && tx < s.x + s.w && ty >= s.y && ty < s.y + s.h) {
        return true;
      }
    }

    for (const npc of this.getVisibleNpcs()) {
      const nx = npc.tileX * ts + 8;
      const ny = npc.tileY * ts + 10;
      if (Math.abs(px - nx) < 8 && Math.abs(py - ny) < 7) {
        return true;
      }
    }

    return false;
  }

  private getVisibleNpcs(): MapNpcDef[] {
    return this.currentMap.npcs.filter((npc) => {
      if (npc.hideIfFlag && this.saves.getFlag(npc.hideIfFlag)) return false;
      if (npc.showIfFlag && !this.saves.getFlag(npc.showIfFlag)) return false;
      return true;
    });
  }

  private checkWarpTrigger(): void {
    const ts = this.currentMap.tileSize;
    const tx = Math.floor(this.playerX / ts);
    const ty = Math.floor(this.playerY / ts);

    for (const warp of this.currentMap.warps) {
      if (tx >= warp.x && tx < warp.x + warp.w && ty >= warp.y && ty < warp.y + warp.h) {
        this.audio.playSfx('door_open');
        this.playerMoving = false;
        this.camera.startFadeTransition(() => {
          this.completeWarp(warp);
        }, 0.25);
        return;
      }
    }
  }

  private completeWarp(warp: MapWarpDef): void {
    const target = MAPS[warp.targetMap];
    if (!target) return;
    this.currentMap = target;
    this.initMapActors(target);
    this.playerX = warp.targetX * target.tileSize + 8;
    this.playerY = warp.targetY * target.tileSize + 12;
    this.playerFacing = warp.targetFacing;
    this.playerAnim.facing = warp.targetFacing;
    this.warpCooldown = 0.45;
    this.roomTransitionCooldown = 0.35;
    this.encounterGrace = 0.8;
    this.cueLockedByCutscene = false;
    this.activeEmote = null;
    this.syncPartyTrailRoster(true);
    this.syncRoomBoundsForCurrentMap(true);
    this.syncPlayerToSave();
    this.syncAmbientCue(true);
  }

  private findNearbyInteractEvent(): {
    eventId: string;
    x: number;
    y: number;
    label: string;
    npcId?: string;
  } | null {
    const ts = this.currentMap.tileSize;
    const dirX = this.playerFacing === 'left' ? -14 : this.playerFacing === 'right' ? 14 : 0;
    const dirY = this.playerFacing === 'up' ? -14 : this.playerFacing === 'down' ? 14 : 0;
    const probeX = this.playerX + dirX;
    const probeY = this.playerY + dirY;

    // 1. Check nearby NPCs first
    let bestNpc: { npc: MapNpcDef; dist: number } | null = null;
    for (const npc of this.getVisibleNpcs()) {
      const nx = npc.tileX * ts + 8;
      const ny = npc.tileY * ts + 10;
      const dist = Math.min(
        Math.hypot(probeX - nx, probeY - ny),
        Math.hypot(this.playerX - nx, this.playerY - ny)
      );
      if (dist <= 22 && (!bestNpc || dist < bestNpc.dist)) {
        bestNpc = { npc, dist };
      }
    }
    if (bestNpc) {
      return {
        eventId: bestNpc.npc.eventId,
        x: bestNpc.npc.tileX * ts + 8,
        y: bestNpc.npc.tileY * ts - 14,
        label: bestNpc.npc.name,
        npcId: bestNpc.npc.id,
      };
    }

    // 2. Check prop interaction boxes
    const ptx = Math.floor(probeX / ts);
    const pty = Math.floor(probeY / ts);
    const stx = Math.floor(this.playerX / ts);
    const sty = Math.floor(this.playerY / ts);

    for (const prop of this.currentMap.props) {
      if (prop.hideIfFlag && this.saves.getFlag(prop.hideIfFlag)) continue;
      const box = prop.interact;
      if (!box) continue;
      const hitProbe =
        ptx >= box.x && ptx < box.x + box.w && pty >= box.y && pty < box.y + box.h;
      const hitSelf =
        stx >= box.x && stx < box.x + box.w && sty >= box.y && sty < box.y + box.h;
      if (hitProbe || hitSelf) {
        return {
          eventId: box.eventId,
          x: prop.tileX * ts + 8,
          y: prop.tileY * ts - 14,
          label: 'CHECK',
        };
      }
    }

    // 3. Check dedicated interact zones
    for (const z of this.currentMap.interactZones) {
      const hitProbe = ptx >= z.x && ptx < z.x + z.w && pty >= z.y && pty < z.y + z.h;
      const hitSelf = stx >= z.x && stx < z.x + z.w && sty >= z.y && sty < z.y + z.h;
      if (hitProbe || hitSelf) {
        return {
          eventId: z.eventId,
          x: (z.x + z.w / 2) * ts,
          y: z.y * ts - 6,
          label: 'CHECK',
        };
      }
    }

    return null;
  }

  private turnNpcTowardPlayer(npcId: string): void {
    const npc = this.currentMap.npcs.find((n) => n.id === npcId);
    const anim = this.npcAnims.get(npcId);
    if (!npc || !anim) return;
    const nx = npc.tileX * this.currentMap.tileSize + 8;
    const ny = npc.tileY * this.currentMap.tileSize + 12;
    const dx = this.playerX - nx;
    const dy = this.playerY - ny;
    if (Math.abs(dx) >= Math.abs(dy)) {
      anim.facing = dx < 0 ? 'left' : 'right';
    } else {
      anim.facing = dy < 0 ? 'up' : 'down';
    }
  }

  private tryInteract(): void {
    const target = this.findNearbyInteractEvent();
    if (!target) return;
    if (target.npcId) {
      this.turnNpcTowardPlayer(target.npcId);
    }
    this.triggerEvent(target.eventId);
  }

  /**
   * Pick a contextual pixel emote bubble (`!`, `?`, `...`, `♪`, walkie-static) for a dialogue beat
   * and attach it to the speaking character (Sam, Danny/follower, or visible NPC).
   */
  private triggerCutsceneEmoteForStep(step: DialogueStep): void {
    const speaker = (step.speaker ?? '').toUpperCase();
    const text = step.text;
    let type: EmoteType | null = step.emote ?? null;

    if (!type) {
      if (
        step.voice === 'static' ||
        speaker.includes('STATIC') ||
        speaker.includes('WALKIE') ||
        speaker.includes('RADIO') ||
        text.includes('[STATIC]') ||
        step.sfx === 'walkie_squelch_in' ||
        step.sfx === 'static'
      ) {
        type = 'static';
      } else if (
        step.giveTape ||
        /\b(guitar|tape|cassette|song|chord|melody|tune|demo)\b/i.test(text)
      ) {
        type = 'note';
      } else if (text.includes('!')) {
        type = '!';
      } else if (text.includes('?')) {
        type = '?';
      } else if (text.includes('...')) {
        type = '...';
      }
    }

    if (!type) {
      this.activeEmote = null;
      return;
    }

    // Resolve target actor id for the emote bubble
    let targetId = 'sam';
    if (speaker && !speaker.includes('SAM')) {
      const matchingNpc = this.getVisibleNpcs().find(
        (n) => n.name.toUpperCase() === speaker || speaker.includes(n.name.toUpperCase())
      );
      if (matchingNpc) {
        targetId = matchingNpc.id;
      } else if (speaker.includes('DANNY') && this.partyTrail.members.some((m) => m.id === 'danny')) {
        targetId = 'follower:danny';
      } else if (speaker.includes('MAYA') && this.partyTrail.members.some((m) => m.id === 'maya')) {
        targetId = 'follower:maya';
      } else if (speaker.includes('VESPER') && this.partyTrail.members.some((m) => m.id === 'vesper')) {
        targetId = 'follower:vesper';
      } else if (speaker.includes('RIVET') && this.partyTrail.members.some((m) => m.id === 'rivet')) {
        targetId = 'follower:rivet';
      }
    }

    this.activeEmote = {
      type,
      targetId,
      age: 0,
      duration: 2.2,
    };
  }

  private triggerEvent(eventId: string): void {
    const ev = EVENTS[eventId];
    if (!ev) return;

    if (ev.ifFlag && ev.altEventId && this.saves.getFlag(ev.ifFlag)) {
      this.triggerEvent(ev.altEventId);
      return;
    }

    let pendingModal: 'shop' | 'save' | null = null;
    let pendingBattle: BattleLaunchSpec | null = null;
    let pendingPrologueEnd = false;

    this.dialogue.open(ev.steps, {
      onApplyStepEffects: (step: DialogueStep) => {
        this.triggerCutsceneEmoteForStep(step);

        if (step.cueId) {
          this.cueLockedByCutscene = true;
          this.lastAmbientCueId = step.cueId;
          void this.audio.playCue(step.cueId);
        }
        if (step.ambienceId) {
          this.cueLockedByCutscene = true;
          this.lastAmbienceId = step.ambienceId;
          this.audio.setAmbience(step.ambienceId, 1.2);
        }
        if (step.setFlag) {
          this.saves.setFlag(step.setFlag.key, step.setFlag.value);
        }
        if (step.incFlag) {
          const prev = Number(this.saves.getFlag(step.incFlag.key) ?? 0);
          this.saves.setFlag(step.incFlag.key, prev + step.incFlag.delta);
        }
        if (step.giveItem) {
          this.saves.addItem(step.giveItem.id, step.giveItem.qty ?? 1);
          if (!step.sfx) {
            this.audio.playSfx(
              step.giveItem.id === 'd_cell_flashlight' ? 'light_switch' : 'item_pickup'
            );
          }
          if (step.giveItem.toast) {
            this.dialogue.showToast(step.giveItem.toast, 'cyan');
          }
        }
        if (step.equipWeapon) {
          const save = this.saves.getActiveSave();
          const m = save?.party.find((p) => p.id === step.equipWeapon?.memberId);
          if (m) m.weapon = step.equipWeapon.weaponId;
        }
        if (step.giveTape) {
          const save = this.saves.getActiveSave();
          if (save && !save.lostTapes.includes(step.giveTape.title)) {
            save.lostTapes.push(step.giveTape.title);
          }
          this.audio.playSfx('cassette_unlock');
          this.dialogue.showToast(`TAPE ACQUIRED: ${step.giveTape.title}`, 'amber');
        }
        if (step.healParty) {
          this.saves.healActiveParty();
          this.audio.playSfx('lantern_rest');
        }
        if (step.joinDanny) {
          this.saves.recruitMember('danny');
          this.syncPartyTrailRoster(true);
          this.audio.playSfx('item_pickup');
          this.dialogue.showToast('DANNY JOINED THE PARTY!', 'amber');
        }
        if (step.openModal) {
          pendingModal = step.openModal;
        }
        if (step.startBattle) {
          pendingBattle = step.startBattle;
        }
        if (step.triggerPrologueEnd) {
          pendingPrologueEnd = true;
        }
      },
      onChoiceSelected: (choice: DialogueChoice) => {
        if (choice.setFlag) {
          this.saves.setFlag(choice.setFlag.key, choice.setFlag.value);
        }
        if (choice.incFlag) {
          const prev = Number(this.saves.getFlag(choice.incFlag.key) ?? 0);
          this.saves.setFlag(choice.incFlag.key, prev + choice.incFlag.delta);
        }
        if (choice.giveItem) {
          this.saves.addItem(choice.giveItem.id, choice.giveItem.qty ?? 1);
          this.audio.playSfx('item_pickup');
          if (choice.giveItem.toast) {
            this.dialogue.showToast(choice.giveItem.toast, 'cyan');
          }
        }
        if (choice.giveTape) {
          const save = this.saves.getActiveSave();
          if (save && !save.lostTapes.includes(choice.giveTape.title)) {
            save.lostTapes.push(choice.giveTape.title);
          }
          this.audio.playSfx('cassette_unlock');
          this.dialogue.showToast(`TAPE ACQUIRED: ${choice.giveTape.title}`, 'amber');
        }
        if (choice.startBattle && this.onStartBattleCb) {
          this.syncPlayerToSave();
          this.onStartBattleCb(choice.startBattle);
          return;
        }
        if (choice.openModal) {
          this.openOverworldModal(choice.openModal);
          return;
        }
        if (choice.nextEventId) {
          this.triggerEvent(choice.nextEventId);
        }
      },
      onComplete: () => {
        this.activeEmote = null;
        if (pendingBattle && this.onStartBattleCb) {
          this.syncPlayerToSave();
          this.onStartBattleCb(pendingBattle);
          return;
        }
        if (pendingPrologueEnd) {
          this.openPostBossSaveThenEnding();
          return;
        }
        if (pendingModal) {
          this.openOverworldModal(pendingModal);
          return;
        }
        this.cueLockedByCutscene = false;
      },
    });
  }

  private openPostBossSaveThenEnding(): void {
    this.saveDeck.open({
      onBeforeSave: () => {
        this.syncPlayerToSave();
      },
      onSaved: (slot) => {
        this.dialogue.showToast(`SAVED TO TAPE ${slot} // ACT I LOCKED`, 'amber');
        this.pendingPrologueEndTimer = 0.9;
      },
      onLoaded: (_slot, loadedData) => {
        this.pendingPrologueEndTimer = null;
        this.loadFromSave(loadedData, false);
      },
      onClose: () => {
        this.pendingPrologueEndTimer = null;
        this.openEndOfPrologue();
      },
    });
  }

  private openEndOfPrologue(): void {
    this.endPrologueOverlay.open({
      onKeepExploring: () => {
        this.interactCooldown = 0.25;
        this.encounterGrace = 1.0;
        this.cueLockedByCutscene = false;
        this.syncAmbientCue(true);
      },
      onReturnToTitle: () => {
        this.syncPlayerToSave();
        this.saves.ejectActiveTape();
        this.onReturnToTitleCb();
      },
    });
  }

  private openOverworldModal(kind: 'shop' | 'save'): void {
    if (kind === 'shop') {
      this.shopModal.open(() => undefined);
    } else {
      this.saveDeck.open({
        onBeforeSave: () => {
          this.syncPlayerToSave();
        },
        onSaved: (slot) => {
          this.dialogue.showToast(`SAVED TO TAPE ${slot} // HP RESTORED`, 'amber');
        },
        onLoaded: (_slot, loadedData) => {
          this.loadFromSave(loadedData, false);
          this.dialogue.showToast(`LOADED TAPE ${loadedData.slot}`, 'cyan');
        },
        onClose: () => undefined,
      });
    }
  }

  // ============================================================================
  // RENDERING (Cozy 2x Pixel World + Atmospheric Lighting + Native 1x HUD/Modals)
  // ============================================================================

  public render(ctx: CanvasRenderingContext2D): void {
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = HOMEBOUND_PALETTE.VOID;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    if (this.endPrologueOverlay.isActive()) {
      this.endPrologueOverlay.render(ctx);
      return;
    }

    const theme = getZoneTheme(this.currentMap.id);

    // 1. Enter cozy 2x zoomed world space (~15x9 visible 16x16 tiles)
    const { ix: camIx, iy: camIy } = this.camera.beginWorld(ctx);

    const lights = this.collectWorldLights();
    this.renderTileLayers(ctx, camIx, camIy, lights);
    this.renderWarpArrows(ctx);
    this.renderYSortedEntities(ctx);
    this.renderActiveEmote(ctx);

    this.camera.endWorld(ctx);

    // 2. Atmospheric darkness veil, additive radial light pools, tower beacon, & 1px weather
    this.lighting.renderAtmosphere(ctx, this.camera, theme, lights, this.elapsed);

    // 3. Crisp native-1x nearby interact prompt (projected cleanly from world space)
    this.renderNearbyPrompt(ctx);

    // 4. Touch-aware HUD, Dialogue, and Analog Modals at crisp native 480x270
    const quarters = this.saves.getActiveSave()?.quarters ?? 0;
    const modalOpen =
      this.pauseMenu.isActive() || this.saveDeck.isActive() || this.shopModal.isActive();
    const touchVisible = Boolean(this.isTouchControlsVisibleCb?.());
    const hudLabel = this.camera.getRoomBounds()?.hudLabel ?? this.currentMap.hudLocation;

    if (!modalOpen) {
      this.dialogue.renderHud(ctx, hudLabel, quarters, true, touchVisible);
    }

    this.dialogue.renderDialogue(ctx);

    this.saveDeck.render(ctx);
    this.shopModal.render(ctx);
    this.pauseMenu.render(ctx);

    // 5. Crisp 250ms fade-to-black overlay
    this.camera.renderFade(ctx);

    if (this.scanlinesEnabled) {
      drawScanlines(ctx, 0.045);
    }
  }

  private isTileInActiveRoom(col: number, row: number): boolean {
    const room = this.camera.getRoomBounds();
    if (!room) return true;
    return (
      col >= room.minTileX &&
      col < room.maxTileX &&
      row >= room.minTileY &&
      row < room.maxTileY
    );
  }

  private collectWorldLights(): LightSource[] {
    const ts = this.currentMap.tileSize;
    const lights: LightSource[] = [];

    for (const prop of this.currentMap.props) {
      if (!prop.glow) continue;
      if (prop.hideIfFlag && this.saves.getFlag(prop.hideIfFlag)) continue;
      if (!this.isTileInActiveRoom(prop.tileX, prop.tileY)) continue;

      const gx = prop.tileX * ts + 8 + prop.glow.offsetX;
      const gy = prop.tileY * ts + 10 + prop.glow.offsetY;

      let kind: LightSource['kind'] = 'warm_lamp';
      if (prop.id.includes('crt_tv')) kind = 'crt_flicker';
      else if (prop.id.includes('camp_lantern')) kind = 'safe_lantern';
      else if (
        prop.id.includes('payphone') ||
        prop.id.includes('culvert') ||
        prop.id.includes('flashlight') ||
        prop.id.includes('battery')
      ) {
        kind = 'cool_signal';
      }

      lights.push({
        x: gx,
        y: gy,
        radius: Math.max(16, Math.round(prop.glow.radius * 0.9)),
        kind,
        phase: prop.tileX * 0.7 + prop.tileY * 0.3,
      });
    }

    return lights;
  }

  private renderTileLayers(
    ctx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    lights: LightSource[]
  ): void {
    const map = this.currentMap;
    const ts = map.tileSize;
    const room = this.camera.getRoomBounds();

    const startCol = Math.max(room ? room.minTileX : 0, Math.floor(camX / ts) - 1);
    const endCol = Math.min(
      room ? room.maxTileX - 1 : map.width - 1,
      Math.ceil((camX + this.camera.viewWidth) / ts) + 1
    );
    const startRow = Math.max(room ? room.minTileY : 0, Math.floor(camY / ts) - 1);
    const endRow = Math.min(
      room ? room.maxTileY - 1 : map.height - 1,
      Math.ceil((camY + this.camera.viewHeight) / ts) + 1
    );

    for (let r = startRow; r <= endRow; r++) {
      const groundRow = map.ground[r];
      const decoRow = map.deco?.[r];
      for (let c = startCol; c <= endCol; c++) {
        const gTile = groundRow?.[c];
        if (gTile) {
          this.tileAtlas.drawTile(ctx, map, r, c, gTile, c * ts, r * ts, this.elapsed);
        }
        const dTile = decoRow?.[c];
        if (dTile) {
          this.tileAtlas.drawTile(ctx, map, r, c, dTile, c * ts, r * ts, this.elapsed);
          if (dTile === 'window_warm') {
            lights.push({
              x: c * ts + 8,
              y: r * ts + 14,
              radius: 30,
              kind: 'window_warm',
              phase: c * 0.9,
            });
          }
        }
      }
    }

    // Subtle interior doorway arrows inside Mercer House so room exits read cleanly
    if (this.currentMap.id === 'mercer_house' && room) {
      const bob = Math.round(Math.sin(this.elapsed * 4.5) * 1);
      ctx.fillStyle = PALETTE.AMBER;
      if (room.id === 'sam_room') {
        const ax = 20 * ts + 10 + bob;
        const ay = 11 * ts + 8;
        ctx.fillRect(ax - 2, ay, 1, 1);
        ctx.fillRect(ax - 1, ay - 1, 1, 3);
        ctx.fillRect(ax, ay - 2, 1, 5);
      } else if (room.id === 'danny_room') {
        const lx = 13 * ts + 10 + bob;
        const rx = 20 * ts + 5 - bob;
        const ay = 11 * ts + 8;
        ctx.fillRect(lx - 2, ay, 1, 1);
        ctx.fillRect(lx - 1, ay - 1, 1, 3);
        ctx.fillRect(lx, ay - 2, 1, 5);

        ctx.fillRect(rx + 2, ay, 1, 1);
        ctx.fillRect(rx + 1, ay - 1, 1, 3);
        ctx.fillRect(rx, ay - 2, 1, 5);
      } else if (room.id === 'living_kitchen') {
        const rx = 13 * ts + 5 - bob;
        const ay = 11 * ts + 8;
        ctx.fillRect(rx + 2, ay, 1, 1);
        ctx.fillRect(rx + 1, ay - 1, 1, 3);
        ctx.fillRect(rx, ay - 2, 1, 5);
      }
    }
  }

  private renderWarpArrows(ctx: CanvasRenderingContext2D): void {
    const ts = this.currentMap.tileSize;
    const bob = Math.round(Math.sin(this.elapsed * 4.5) * 1.5);
    for (const warp of this.currentMap.warps) {
      if (!warp.showArrow) continue;
      if (!this.isTileInActiveRoom(warp.x, warp.y)) continue;
      const cx = Math.round((warp.x + warp.w / 2) * ts);
      const cy = Math.round((warp.y + warp.h / 2) * ts);
      ctx.fillStyle = PALETTE.AMBER;
      if (warp.showArrow === 'down') {
        const y = cy + bob;
        ctx.fillRect(cx - 3, y - 1, 7, 1);
        ctx.fillRect(cx - 2, y, 5, 1);
        ctx.fillRect(cx - 1, y + 1, 3, 1);
        ctx.fillRect(cx, y + 2, 1, 1);
      } else if (warp.showArrow === 'up') {
        const y = cy + bob;
        ctx.fillRect(cx, y - 2, 1, 1);
        ctx.fillRect(cx - 1, y - 1, 3, 1);
        ctx.fillRect(cx - 2, y, 5, 1);
        ctx.fillRect(cx - 3, y + 1, 7, 1);
      } else if (warp.showArrow === 'right') {
        const x = cx + bob;
        ctx.fillRect(x - 1, cy - 3, 1, 7);
        ctx.fillRect(x, cy - 2, 1, 5);
        ctx.fillRect(x + 1, cy - 1, 1, 3);
        ctx.fillRect(x + 2, cy, 1, 1);
      }
    }
  }

  private renderYSortedEntities(ctx: CanvasRenderingContext2D): void {
    const ts = this.currentMap.tileSize;
    const list: RenderableEntity[] = [];

    // 1. Hand-authored 1:1 Pixel-Grid Props & Buildings
    for (const prop of this.currentMap.props) {
      if (prop.hideIfFlag && this.saves.getFlag(prop.hideIfFlag)) continue;
      if (!this.isTileInActiveRoom(prop.tileX, prop.tileY)) continue;
      const anchorX = prop.tileX * ts + 8;
      const anchorY = prop.tileY * ts + 14;
      list.push({
        sortY: anchorY + (prop.sortOffsetY ?? 0),
        draw: (c) => this.tileAtlas.drawProp(c, prop, anchorX, anchorY, this.elapsed),
      });
    }

    // 2. NPCs (16x24 pixel-perfect sprites with idle breathing & blinking)
    for (const npc of this.getVisibleNpcs()) {
      if (!this.isTileInActiveRoom(npc.tileX, npc.tileY)) continue;
      const nx = npc.tileX * ts + 8;
      const ny = npc.tileY * ts + 14;
      const charId = resolveCharacterId(`${npc.id}_${npc.sprite}`);
      const anim = this.npcAnims.get(npc.id) ?? createCharacterAnimState(npc.facing, 0);
      list.push({
        sortY: ny,
        draw: (c) => this.charSprites.drawCharacter(c, charId, anim, nx, ny),
      });
    }

    // 3. Roaming Enemies (quantized high-contrast 1px-outlined sprites)
    for (const roam of this.roamingEnemies) {
      if (this.saves.getFlag(roam.def.hideIfFlag)) continue;
      const rx = Math.round(roam.x);
      const ry = Math.round(roam.y);
      const bob = Math.round(Math.sin(this.elapsed * 5 + roam.phase) * 1.5);
      list.push({
        sortY: ry,
        draw: (c) => {
          c.fillStyle = 'rgba(6, 6, 8, 0.56)';
          c.beginPath();
          c.ellipse(rx, ry - 1, 7, 2.5, 0, 0, Math.PI * 2);
          c.fill();
          this.sprites.drawQuantized(c, roam.def.sprite, rx - 11, ry - 22 + bob, 22, 22);
          if (Math.floor(this.elapsed * 4 + roam.phase) % 2 === 0) {
            c.fillStyle = PALETTE.CRIMSON;
            c.fillRect(rx - 1, ry - 25 + bob, 2, 2);
          }
        },
      });
    }

    // 4. EarthBound-style Party Followers (Danny, Maya, Vesper, Rivet)
    for (const follower of this.partyTrail.members) {
      const fx = Math.round(follower.x);
      const fy = Math.round(follower.y);
      list.push({
        sortY: fy,
        draw: (c) =>
          this.charSprites.drawCharacter(c, follower.charId, follower.anim, fx, fy),
      });
    }

    // 5. Lead Player (Sam Mercer — 4-direction 16x24 sprite)
    const px = Math.round(this.playerX);
    const py = Math.round(this.playerY);
    list.push({
      sortY: py,
      draw: (c) => this.charSprites.drawCharacter(c, 'sam', this.playerAnim, px, py),
    });

    list.sort((a, b) => a.sortY - b.sortY);
    for (const item of list) {
      item.draw(ctx);
    }
  }

  private renderActiveEmote(ctx: CanvasRenderingContext2D): void {
    if (!this.activeEmote) return;
    const { targetId, type, age } = this.activeEmote;

    let headX = this.playerX;
    let headY = this.playerY - 26;

    if (targetId.startsWith('follower:')) {
      const fid = targetId.slice('follower:'.length);
      const follower = this.partyTrail.members.find((m) => m.id === fid);
      if (follower) {
        headX = follower.x;
        headY = follower.y - 30;
      }
    } else if (targetId !== 'sam') {
      const npc = this.getVisibleNpcs().find((n) => n.id === targetId);
      if (npc && this.isTileInActiveRoom(npc.tileX, npc.tileY)) {
        headX = npc.tileX * this.currentMap.tileSize + 8;
        headY = npc.tileY * this.currentMap.tileSize - 16;
      }
    }

    this.charSprites.drawEmoteBubble(ctx, type, headX, headY, age);
  }

  private renderNearbyPrompt(ctx: CanvasRenderingContext2D): void {
    if (
      this.dialogue.isActive() ||
      this.pauseMenu.isActive() ||
      this.saveDeck.isActive() ||
      this.shopModal.isActive() ||
      this.endPrologueOverlay.isActive() ||
      this.camera.isFading()
    ) {
      return;
    }

    const nearby = this.findNearbyInteractEvent();
    if (!nearby) return;

    const touchVisible = Boolean(this.isTouchControlsVisibleCb?.());
    const keyTag = touchVisible ? '[A]' : '[Z]';
    const bob = Math.round(Math.sin(this.elapsed * 5.5) * 2);
    const label = `${keyTag} ${nearby.label}`;
    const projected = this.camera.worldToScreen(nearby.x, nearby.y);

    ctx.font = `7px ${FONT_UI}`;
    const w = Math.ceil(ctx.measureText(label).width) + 10;
    const x = Math.max(6, Math.min(VIRTUAL_WIDTH - w - 6, Math.round(projected.sx - w / 2)));
    const y = Math.max(28, Math.min(VIRTUAL_HEIGHT - 22, Math.round(projected.sy - 16 + bob)));

    ctx.fillStyle = 'rgba(6, 6, 8, 0.92)';
    ctx.fillRect(x, y, w, 13);
    ctx.strokeStyle = PALETTE.AMBER;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 12);
    drawPixelText(ctx, label, x + w / 2, y + 3, {
      font: FONT_UI,
      size: 7,
      color: PALETTE.AMBER,
      align: 'center',
    });
  }
}
