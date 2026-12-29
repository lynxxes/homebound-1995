import type { AmbienceId, SfxId, VoiceCharacter } from '../audio/AudioManager';

export type FacingDir = 'down' | 'up' | 'left' | 'right';

export interface MapPropDef {
  id: string;
  sprite: string; // relative path under assets/
  /** Bottom-center pixel or tile coordinate (tileX * 16) */
  tileX: number;
  tileY: number;
  /** Optional explicit width/height override in virtual pixels */
  drawW?: number;
  drawH?: number;
  /** Optional solid tile footprint (in tiles, relative to floor) */
  solid?: { x: number; y: number; w: number; h: number };
  /** Optional interaction box (in tiles) */
  interact?: { x: number; y: number; w: number; h: number; eventId: string };
  /** Optional warm glow halo (e.g. streetlamp, CRT, window) */
  glow?: { offsetX: number; offsetY: number; radius: number; color: string };
  /** Hide prop once a story flag is set (e.g. picked up bat/flashlight) */
  hideIfFlag?: string;
  /** Sort layer offset in pixels */
  sortOffsetY?: number;
}

export interface MapNpcDef {
  id: string;
  name: string;
  sprite: string;
  portrait?: string;
  voice?: VoiceCharacter | number;
  tileX: number;
  tileY: number;
  facing: FacingDir;
  eventId: string;
  hideIfFlag?: string;
  showIfFlag?: string;
}

export interface MapWarpDef {
  id: string;
  x: number; // tile x
  y: number; // tile y
  w: number; // tiles
  h: number; // tiles
  targetMap: string;
  targetX: number; // tile x
  targetY: number; // tile y
  targetFacing: FacingDir;
  label?: string;
  /** If true, shows a subtle amber floor indicator arrow */
  showArrow?: 'up' | 'down' | 'left' | 'right';
}

export interface MapInteractZoneDef {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  eventId: string;
  /** If true, triggers automatically when the player steps into this tile box */
  autoTrigger?: boolean;
  /** Skip autoTrigger once this flag is truthy */
  onceFlag?: string;
}

export interface MapRoamingEnemyDef {
  id: string;
  enemyId: string;
  name: string;
  sprite: string;
  tileX: number;
  tileY: number;
  patrolAxis: 'x' | 'y';
  patrolRangePx: number;
  speed: number;
  hideIfFlag: string;
}

export interface TileMapData {
  id: string;
  name: string;
  hudLocation: string;
  width: number;
  height: number;
  tileSize: number;
  tilesetPath: string; // e.g. "sprites/prologue/tiles/interior"
  ambientRain?: boolean;
  nightTint?: number;
  spawn: {
    x: number;
    y: number;
    facing: FacingDir;
  };
  /** 2D array [row][col] of tile filenames (without .png), or "" for void */
  ground: string[][];
  /** Optional 2D array [row][col] of overlay tile filenames (fences, rugs, doors) */
  deco?: string[][];
  /** 2D array [row][col] of 0 (walkable) or 1 (blocked) */
  collisions: number[][];
  props: MapPropDef[];
  npcs: MapNpcDef[];
  warps: MapWarpDef[];
  interactZones: MapInteractZoneDef[];
  roamingEnemies?: MapRoamingEnemyDef[];
}

export interface BattleLaunchSpec {
  enemyId: string;
  cueId?: string;
  onDefeatEventId?: string;
  onSpareEventId?: string;
  defeatedFlag?: string;
}

export interface DialogueChoice {
  label: string;
  nextEventId?: string;
  setFlag?: { key: string; value: boolean | number | string };
  incFlag?: { key: string; delta: number };
  giveItem?: { id: string; qty?: number; toast?: string };
  giveTape?: { id: string; title: string };
  openModal?: 'shop' | 'save';
  startBattle?: BattleLaunchSpec;
}

export interface DialogueStep {
  /** Omit speaker for portrait-free [INSPECT] box */
  speaker?: string;
  portrait?: string;
  voice?: VoiceCharacter | number;
  inspect?: boolean;
  text: string;
  choices?: DialogueChoice[];
  setFlag?: { key: string; value: boolean | number | string };
  incFlag?: { key: string; delta: number };
  giveItem?: { id: string; qty?: number; toast?: string };
  equipWeapon?: { memberId: string; weaponId: string };
  giveTape?: { id: string; title: string };
  healParty?: boolean;
  joinDanny?: boolean;
  openModal?: 'shop' | 'save';
  startBattle?: BattleLaunchSpec;
  triggerPrologueEnd?: boolean;
  cueId?: string;
  ambienceId?: AmbienceId;
  sfx?: SfxId | 'clunk' | 'static' | 'confirm' | 'ping' | 'rewind';
  emote?: '!' | '?' | '...' | 'note' | 'static';
}

export interface ScriptedEvent {
  id: string;
  /** Optional conditional branch: if flag is truthy, jump to altEventId */
  ifFlag?: string;
  altEventId?: string;
  steps: DialogueStep[];
}
