import type { AmbienceId, SfxId, VoiceCharacter } from '../audio/AudioManager';
import type { VnDialogueLine, VnPortraitId } from './vn_rooms';
import { TileTex } from '../render/SmtTextures';
import type { BattleLaunchSpec } from '../world/MapTypes';

export type CardinalDir = 0 | 1 | 2 | 3; // 0=N(0,-1), 1=E(1,0), 2=S(0,1), 3=W(-1,0)

export type SmtSurfaceKind = 'wood' | 'wet_asphalt' | 'mud_creek' | 'concrete';

export interface SmtPortal {
  targetMapId: string;
  targetX: number;
  targetY: number;
  targetDir: CardinalDir;
  sfx?: SfxId;
  /** Optional brief full-screen scene CG cut-in shown on transition */
  cutInScene?: string;
  cutInTitle?: string;
}

export interface SmtInteractable {
  id: string;
  /** Grid coordinates where this object/NPC/door sits (can be wall tile or walkable tile with billboard) */
  x: number;
  y: number;
  /** Prompt shown at bottom-center when player faces this tile (e.g. "TALK TO DANNY") */
  prompt: string;
  /** Accent color for minimap marker & prompt */
  kind: 'npc' | 'prop' | 'door' | 'lantern' | 'cassette' | 'boss';
  /** Optional in-world 1-bit billboard icon drawn in 3D space (if sitting on a walkable cell) */
  billboard?: {
    label: string;
    portrait?: VnPortraitId;
    glyph: 'person' | 'lantern' | 'tape' | 'tv' | 'boss' | 'phone';
    accent: 'ink' | 'cyan' | 'amber' | 'red';
  };
  /** Hide completely once flag is truthy */
  hideIfFlag?: string;
  /** Show only if flag is truthy */
  showIfFlag?: string;
  /** Optional direct transition */
  portal?: SmtPortal;
  /** Open Save Deck directly */
  openSave?: boolean;
  /** Open Signal Map directly */
  openMap?: boolean;
  /** Optional brief full-screen 1-bit CG cut-in when interacting */
  cutInScene?: string;
  cutInTitle?: string;
  sfx?: SfxId;
  lines?: VnDialogueLine[];
  altIfFlag?: string;
  altLines?: VnDialogueLine[];
  /** Custom action callback key for special transitions after dialogue */
  postDialoguePortal?: SmtPortal;
  /** Trigger battle right after dialogue if specified on line or directly */
  directBattle?: BattleLaunchSpec;
}

export interface SmtStepTrigger {
  id: string;
  x: number;
  y: number;
  onceFlag?: string;
  sfx?: SfxId;
  cueId?: string;
  cutInScene?: string;
  cutInTitle?: string;
  lines?: VnDialogueLine[];
  portal?: SmtPortal;
}

export interface SmtMapDef {
  id: string;
  /** Single-line location stamp shown under minimap (e.g. "MERCER HOUSE // 1F") */
  locStamp: string;
  subtitle: string;
  act: 'PROLOGUE' | 'ACT I';
  /** Whether outdoor skybox + distant blinking Radio Tower beacon + rain render */
  isOutdoor: boolean;
  /** Show rain streaks in 3D viewport */
  hasRain: boolean;
  /** Surface type for SfxSynth footsteps */
  surface: SmtSurfaceKind;
  /** Entire map is SAFE (radar reads SAFE, zero random encounters) */
  isSafeZone: boolean;
  /** Optional specific safe-zone tiles inside an otherwise unsafe map (e.g. Bus Stop shelter) */
  safeTiles?: Array<[number, number]>;
  cueId: string;
  ambienceId: AmbienceId;
  /** Optional establishing CG cut-in on first entry */
  firstEntryCutIn?: {
    flag: string;
    sceneImage: string;
    title: string;
  };
  /** Optional intro dialogue on first entry */
  introOnceFlag?: string;
  introLines?: VnDialogueLine[];
  /** Random encounter pool when stepping on unsafe tiles */
  encounterPool: string[];
  encounterCueId?: string;
  /** Default spawn position */
  spawnX: number;
  spawnY: number;
  spawnDir: CardinalDir;
  /** 2D wall grid using TileTex codes (0 = walkable) */
  grid: readonly number[][];
  interactables: SmtInteractable[];
  stepTriggers?: SmtStepTrigger[];
}

const E = TileTex.Empty;
const W = TileTex.Wallpaper;
const WIN = TileTex.RainWindow;
const TV = TileTex.CrtTv;
const LMP = TileTex.AmberLampWall;
const DR = TileTex.WoodDoor;
const STR = TileTex.Staircase;
const CAB = TileTex.KitchenCabinet;
const FRG = TileTex.Fridge;
const PST = TileTex.PosterWall;
const FNC = TileTex.ChainLink;
const PIN = TileTex.PineWoods;
const CON = TileTex.ConcreteWall;
const CLV = TileTex.CulvertArch;
const BUS = TileTex.BusShelterGlass;
const LNT = TileTex.CampLanternWall;
const SRV = TileTex.ServiceCanopy;
const PHN = TileTex.PayphoneWall;
const PYL = TileTex.PowerPylon;
const VLT = TileTex.VoltageConduit;
const CAS = TileTex.CassetteLocker;
const BSS = TileTex.BossBulkhead;
const HSE = TileTex.FloodedHouse;
const BRK = TileTex.SchoolBrick;
const EXT = TileTex.ExitGate;

export const SMT_MAPS: Record<string, SmtMapDef> = {
  // ==========================================================================
  // 1. MERCER HOUSE // 1F (Living Room OAK_01 + Kitchen OAK_02) — SAFE
  // ==========================================================================
  OAK_1F: {
    id: 'OAK_1F',
    locStamp: 'MERCER HOUSE // 1F',
    subtitle: 'LIVING ROOM & KITCHEN // OCT 14, 1995',
    act: 'PROLOGUE',
    isOutdoor: false,
    hasRain: false,
    surface: 'wood',
    isSafeZone: true,
    cueId: 'OAK_01_02_KITCHEN_LIVING',
    ambienceId: 'AMB_RAIN_INDOOR',
    firstEntryCutIn: {
      flag: 'smt_cg_oak_01',
      sceneImage: 'assets/vn/scene_oak_01_living_room.jpg',
      title: 'OAKHAVEN, NY // OCTOBER 14, 1995 — 8:42 PM',
    },
    introOnceFlag: 'vn_saw_oak01_intro',
    introLines: [
      {
        speaker: 'OCTOBER 14, 1995',
        portrait: null,
        voice: 'narrator' as VoiceCharacter,
        sfx: 'walkie_squelch_in',
        text: 'Oakhaven, New York. 8:42 PM. Heavy autumn rain rattles the living room glass while Channel 3 hums with cyan static.',
      },
      {
        speaker: 'DANNY',
        portrait: 'danny',
        voice: 'danny',
        text: "You hear that on Channel 3, Sam? Grab your jacket. Something's bleeding through the radio band tonight.",
        choices: [
          {
            label: "'WHAT WAS IT?'",
            lines: [
              {
                speaker: 'DANNY',
                portrait: 'danny',
                voice: 'danny',
                text: "Sounded like a chord progression buried under storm static. Head upstairs for your bat and flashlight, check in with Mom in the kitchen, then meet me through the back door.",
              },
            ],
          },
          {
            label: "'I'M READY. LET'S GO.'",
            lines: [
              {
                speaker: 'DANNY',
                portrait: 'danny',
                voice: 'danny',
                text: "That's my brother. Talk to Dad or Mom if you want supplies, check upstairs for your gear, then step out the back door to the yard.",
              },
            ],
          },
        ],
      },
    ],
    encounterPool: [],
    spawnX: 3,
    spawnY: 5,
    spawnDir: 0, // Facing North straight toward the Zenith CH-03 CRT TV & Danny
    // 10x8 Mercer House 1F: West = Living Room, East = Kitchen, North-Center = Stairs to 2F, South-East = Back Door
    grid: [
      [W,   WIN, TV,  LMP, W,   STR, W,   CAB, FRG, CAB],
      [WIN, E,   E,   E,   W,   E,   W,   E,   E,   CAB],
      [W,   E,   E,   E,   E,   E,   E,   E,   E,   WIN],
      [LMP, E,   E,   E,   W,   E,   W,   E,   E,   CAB],
      [WIN, E,   E,   E,   W,   E,   W,   E,   E,   CAB],
      [W,   E,   E,   E,   E,   E,   W,   E,   E,   DR ],
      [W,   W,   LMP, W,   W,   W,   W,   WIN, W,   W  ],
    ],
    interactables: [
      {
        id: 'oak1f_tv',
        x: 2,
        y: 0,
        prompt: 'INSPECT CH-03 CRT TV',
        kind: 'prop',
        cutInScene: 'assets/vn/scene_oak_01_living_room.jpg',
        cutInTitle: 'ZENITH CRT // CHANNEL 3 — 89.4 MHz',
        sfx: 'walkie_squelch_in',
        lines: [
          {
            speaker: 'ZENITH CRT // CH-03',
            portrait: 'sam',
            voice: 'static',
            text: 'Pale cyan snow flickers across the glass. Beneath the hiss, a faint 89.4 MHz tone pulses in 4/4 time.',
          },
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            text: "My walkie-talkie's LED blinks in sync with the television static. That never happens during regular storms.",
          },
        ],
      },
      {
        id: 'oak1f_danny',
        x: 3,
        y: 2,
        prompt: 'TALK TO DANNY',
        kind: 'npc',
        hideIfFlag: 'danny_joined',
        billboard: {
          label: 'DANNY',
          portrait: 'danny',
          glyph: 'person',
          accent: 'amber',
        },
        lines: [
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "The stairs up to our rooms are right through the center archway. Grab your Wooden Bat and check my milk crate upstairs—I left our demo tape in there.",
          },
        ],
      },
      {
        id: 'oak1f_dad',
        x: 1,
        y: 4,
        prompt: 'TALK TO DAD',
        kind: 'npc',
        billboard: {
          label: 'DAD',
          portrait: 'dad',
          glyph: 'person',
          accent: 'ink',
        },
        lines: [
          {
            speaker: 'DAD',
            portrait: 'dad',
            voice: 'danny',
            text: "Keep the screen door latched if you boys go outside. Static's already knocking out half the county lines—don't make me come haul you off the creek bank.",
          },
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            text: "Yes, Dad. We'll stick close to the fence.",
          },
        ],
      },
      {
        id: 'oak1f_mom',
        x: 8,
        y: 2,
        prompt: 'TALK TO MOM',
        kind: 'npc',
        cutInScene: 'assets/vn/scene_oak_02_kitchen.jpg',
        cutInTitle: 'MERCER KITCHEN // 1F',
        billboard: {
          label: 'MOM',
          portrait: 'mom',
          glyph: 'person',
          accent: 'amber',
        },
        altIfFlag: 'vn_mom_gave_thermos',
        lines: [
          {
            speaker: 'MOM',
            portrait: 'mom',
            voice: 'maya',
            text: "Don't wander down by Sycamore Creek tonight, Sam. The storm culvert floods fast when the rain comes sideways like this.",
          },
          {
            speaker: 'MOM',
            portrait: 'mom',
            voice: 'maya',
            giveItem: { id: 'warm_thermos', qty: 1, toast: 'ITEM: WARM THERMOS' },
            setFlag: { key: 'vn_mom_gave_thermos', value: true },
            text: "Here—take this hot thermos just in case the power goes out. And keep an eye on Danny.",
          },
        ],
        altLines: [
          {
            speaker: 'MOM',
            portrait: 'mom',
            voice: 'maya',
            healParty: true,
            sfx: 'skill_heal',
            text: "Zip that jacket up before stepping outside, sweetheart. Here—top off your thermos. (Party HP & SIG restored!)",
          },
        ],
      },
      {
        id: 'oak1f_fridge',
        x: 8,
        y: 0,
        prompt: 'INSPECT ADMIRAL FRIDGE',
        kind: 'prop',
        lines: [
          {
            speaker: 'ADMIRAL FRIDGE',
            portrait: null,
            voice: 'narrator',
            text: "A 60Hz compressor hums steadily. Magnetized to the door: Sam's Little League schedule and a flyer for Danny's garage band.",
          },
        ],
      },
      {
        id: 'oak1f_stairs_up',
        x: 5,
        y: 0,
        prompt: 'CLIMB STAIRS TO 2F',
        kind: 'door',
        portal: {
          targetMapId: 'OAK_2F',
          targetX: 5,
          targetY: 5,
          targetDir: 0,
          sfx: 'step_creak_loud',
          cutInScene: 'assets/vn/scene_oak_03b_upstairs_hallway.jpg',
          cutInTitle: 'MERCER HOUSE // 2F HALLWAY',
        },
      },
      {
        id: 'oak1f_back_door',
        x: 9,
        y: 5,
        prompt: 'OPEN BACKYARD DOOR',
        kind: 'door',
        portal: {
          targetMapId: 'OAK_EXT',
          targetX: 2,
          targetY: 9,
          targetDir: 0,
          sfx: 'door_open',
          cutInScene: 'assets/vn/scene_oak_05_backyard.jpg',
          cutInTitle: 'OAKHAVEN // BACKYARD STATIC',
        },
      },
    ],
  },

  // ==========================================================================
  // 2. MERCER HOUSE // 2F (Hallway OAK_03b + Sam's Room OAK_03 + Danny's Room OAK_04)
  // ==========================================================================
  OAK_2F: {
    id: 'OAK_2F',
    locStamp: 'MERCER HOUSE // 2F',
    subtitle: "HALLWAY, SAM'S ROOM & DANNY'S ROOM",
    act: 'PROLOGUE',
    isOutdoor: false,
    hasRain: false,
    surface: 'wood',
    isSafeZone: true,
    cueId: 'OAK_03_UPSTAIRS_SAMS_ROOM',
    ambienceId: 'AMB_RAIN_INDOOR',
    encounterPool: [],
    spawnX: 5,
    spawnY: 5,
    spawnDir: 0,
    // 11x7 Upstairs: West = Sam's Room, Center = Hallway & Stairs down, East = Danny's Room
    grid: [
      [W,   WIN, LMP, W,   W,   WIN, W,   W,   PST, WIN, PST],
      [WIN, E,   E,   E,   W,   E,   W,   E,   E,   E,   PST],
      [W,   E,   E,   E,   E,   E,   E,   E,   E,   E,   CAS],
      [LMP, E,   E,   E,   W,   E,   W,   E,   E,   E,   PST],
      [W,   W,   W,   W,   W,   E,   W,   W,   LMP, W,   W  ],
      [W,   W,   W,   W,   W,   E,   W,   W,   W,   W,   W  ],
      [W,   W,   W,   W,   W,   STR, W,   W,   W,   W,   W  ],
    ],
    stepTriggers: [
      {
        id: 'step_4_and_9',
        x: 5,
        y: 3,
        onceFlag: 'vn_checked_steps_4_9',
        sfx: 'step_creak_loud',
        lines: [
          {
            speaker: 'HALLWAY // STEP 4 & 9',
            portrait: 'sam',
            voice: 'narrator',
            sfx: 'step_creak_loud',
            setFlag: { key: 'vn_checked_steps_4_9', value: true },
            giveItem: { id: 'diner_coffee', qty: 1, toast: 'FOUND: SPARE COFFEE & QUARTERS' },
            text: "CREEEEAK! Every Mercer kid knows you skip Step 4 and Step 9 after midnight. Tucked under the loose floorboard is Danny's emergency coffee thermos!",
          },
        ],
      },
      {
        id: 'enter_danny_room_music',
        x: 7,
        y: 2,
        cueId: 'OAK_04_DANNYS_ROOM',
      },
      {
        id: 'enter_sam_room_music',
        x: 3,
        y: 2,
        cueId: 'OAK_03_UPSTAIRS_SAMS_ROOM',
      },
    ],
    interactables: [
      {
        id: 'oak2f_bat',
        x: 1,
        y: 1,
        prompt: 'GRAB WOODEN BAT',
        kind: 'prop',
        hideIfFlag: 'has_bat',
        cutInScene: 'assets/vn/scene_oak_03_sams_room.jpg',
        cutInTitle: "SAM'S ROOM // GEAR CHECK",
        billboard: {
          label: 'BAT',
          glyph: 'tape',
          accent: 'amber',
        },
        lines: [
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            setFlag: { key: 'has_bat', value: true },
            giveItem: { id: 'wooden_bat', qty: 1, toast: 'EQUIPPED: WOODEN BAT' },
            equipWeapon: { memberId: 'sam', weaponId: 'wooden_bat' },
            text: 'Got my taped-grip Louisville Slugger. Solid enough to knock static back.',
          },
        ],
      },
      {
        id: 'oak2f_flashlight',
        x: 1,
        y: 3,
        prompt: 'GRAB D-CELL FLASHLIGHT',
        kind: 'prop',
        hideIfFlag: 'has_flashlight',
        sfx: 'light_switch',
        billboard: {
          label: 'LIGHT',
          glyph: 'lantern',
          accent: 'cyan',
        },
        lines: [
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            sfx: 'light_switch',
            setFlag: { key: 'has_flashlight', value: true },
            giveItem: { id: 'd_cell_flashlight', qty: 1, toast: 'ITEM: D-CELL FLASHLIGHT' },
            text: 'Click. Heavy aluminum D-Cell beam cuts straight through the dark bedroom.',
          },
        ],
      },
      {
        id: 'oak2f_danny',
        x: 8,
        y: 1,
        prompt: 'TALK TO DANNY',
        kind: 'npc',
        cutInScene: 'assets/vn/scene_oak_04_dannys_room.jpg',
        cutInTitle: "DANNY'S ROOM // STATIC LULLABY",
        billboard: {
          label: 'DANNY',
          portrait: 'danny',
          glyph: 'person',
          accent: 'amber',
        },
        altIfFlag: 'danny_joined',
        lines: [
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            recruitMember: 'danny',
            setFlag: { key: 'danny_joined', value: true },
            text: "Hey, kiddo. I mapped the interference spikes coming off Sycamore Creek. Stick with me—we'll check the backyard fence together!",
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "Don't forget to grab Cassette #01 from the milk crate on the east wall. Then let's head downstairs and out the back door.",
          },
        ],
        altLines: [
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "My 4-track deck's loaded. Whenever you're set, let's head downstairs and out to the backyard.",
          },
        ],
      },
      {
        id: 'oak2f_cassette_01',
        x: 10,
        y: 2,
        prompt: 'SEARCH TAPE CRATE',
        kind: 'cassette',
        altIfFlag: 'has_cassette_01',
        lines: [
          {
            speaker: 'CASSETTE CRATE',
            portrait: 'sam',
            voice: 'narrator',
            setFlag: { key: 'has_cassette_01', value: true },
            giveTape: {
              cassetteId: 'cassette_01_garage_demo',
              title: "Garage Demo '95",
            },
            text: "Buried in Danny's milk crate is a hand-labeled TDK Maxell tape: [CASSETTE #01: GARAGE DEMO '95]! Equip it inside [DECK] to override battle music.",
          },
        ],
        altLines: [
          {
            speaker: 'CASSETTE CRATE',
            portrait: null,
            voice: 'narrator',
            text: 'Smells like dusty magnetic tape and basement cedar. Cassette #01 is safely in your deck.',
          },
        ],
      },
      {
        id: 'oak2f_stairs_down',
        x: 5,
        y: 6,
        prompt: 'GO DOWNSTAIRS TO 1F',
        kind: 'door',
        portal: {
          targetMapId: 'OAK_1F',
          targetX: 5,
          targetY: 1,
          targetDir: 2,
          sfx: 'step_wood',
        },
      },
    ],
  },

  // ==========================================================================
  // 3. OAKHAVEN // BACKYARD & SYCAMORE CREEK (OAK_05, OAK_06, OAK_07)
  // ==========================================================================
  OAK_EXT: {
    id: 'OAK_EXT',
    locStamp: 'OAKHAVEN // BACKYARD & CREEK',
    subtitle: 'OAK_05 BACKYARD -> OAK_06 TRAIL -> OAK_07 CULVERT',
    act: 'PROLOGUE',
    isOutdoor: true,
    hasRain: true,
    surface: 'mud_creek',
    isSafeZone: false,
    safeTiles: [
      [1, 8],
      [2, 8],
      [3, 8],
      [1, 9],
      [2, 9],
      [3, 9],
    ],
    cueId: 'OAK_05_BACKYARD',
    ambienceId: 'AMB_RAIN_OUTDOOR',
    encounterPool: ['static_moth', 'puddle_mimic'],
    encounterCueId: 'BATTLE_ACT1_STANDARD',
    spawnX: 2,
    spawnY: 9,
    spawnDir: 0,
    // 9x11: South = Backyard (Safe), Middle = Chain-link Gate & Pine Creek Trail (Unsafe), North = Sycamore Culvert Arch
    grid: [
      [PIN, PIN, PIN, CON, CLV, CON, PIN, PIN, PIN],
      [PIN, PIN, CON, E,   E,   E,   CON, PIN, PIN],
      [PIN, E,   E,   E,   PIN, E,   E,   E,   PIN],
      [PIN, E,   PIN, E,   E,   E,   PIN, E,   PIN],
      [PIN, E,   E,   E,   PIN, E,   E,   E,   PIN],
      [FNC, FNC, FNC, E,   FNC, FNC, FNC, FNC, FNC],
      [FNC, E,   E,   E,   E,   E,   FNC, PIN, PIN],
      [FNC, E,   E,   E,   E,   E,   FNC, PIN, PIN],
      [FNC, E,   E,   E,   E,   E,   FNC, PIN, PIN],
      [HSE, E,   E,   E,   HSE, HSE, FNC, PIN, PIN],
      [HSE, HSE, DR,  HSE, HSE, HSE, FNC, PIN, PIN],
    ],
    stepTriggers: [
      {
        id: 'enter_creek_trail_cg',
        x: 3,
        y: 5,
        onceFlag: 'smt_saw_creek_trail',
        cueId: 'OAK_06_CREEK_ESCAPE',
        cutInScene: 'assets/vn/scene_oak_06_creek_trail.jpg',
        cutInTitle: 'SYCAMORE CREEK TRAIL // BLACK WATER RISING',
        lines: [
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            ambienceId: 'AMB_FLASH_FLOOD',
            text: "My walkie needle is pinned all the way to the right! The runoff isn't reflecting the streetlights—it's reflecting television snow.",
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "Watch the Signal Radar at the top-right—the static is getting thick along the trail. Follow the trees north to the concrete culvert!",
          },
        ],
      },
    ],
    interactables: [
      {
        id: 'oakext_bullies',
        x: 3,
        y: 6,
        prompt: 'CONFRONT TRAVIS & GABE',
        kind: 'boss',
        hideIfFlag: 'vn_oak05_tutorial_cleared',
        billboard: {
          label: 'TRAVIS & GABE',
          portrait: 'travis_gabe',
          glyph: 'person',
          accent: 'red',
        },
        lines: [
          {
            speaker: 'TRAVIS & GABE',
            portrait: 'travis_gabe',
            voice: 'vesper',
            sfx: 'walkie_squelch_in',
            text: "Well, well—Mercer brothers out in the rain with a toy radio! Hand over that tape deck before we toss it in Sycamore Creek!",
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            recruitMember: 'danny',
            setFlag: { key: 'danny_joined', value: true },
            text: "Stay behind me, Sam—look at the static crackling around their sneakers! Use [STRIKE] or [TUNE] to calm the interference!",
            startBattle: {
              enemyId: 'static_moth',
              cueId: 'BATTLE_TUTORIAL_BULLIES',
              defeatedFlag: 'vn_oak05_tutorial_cleared',
              onDefeatEventId: 'vn_oak05_post_battle',
              onSpareEventId: 'vn_oak05_post_battle',
            },
          },
        ],
      },
      {
        id: 'oakext_culvert_climax',
        x: 4,
        y: 0,
        prompt: 'APPROACH SYCAMORE CULVERT',
        kind: 'boss',
        cutInScene: 'assets/vn/scene_oak_06_sycamore_creek.jpg',
        cutInTitle: 'SYCAMORE CULVERT // PROLOGUE CLIMAX',
        lines: [
          {
            speaker: 'SYCAMORE CULVERT',
            portrait: 'sam',
            voice: 'static',
            sfx: 'walkie_squelch_in',
            cueId: 'OAK_07_CULVERT_SACRIFICE',
            ambienceId: 'AMB_FLASH_FLOOD',
            text: 'A wall of black storm water explodes from the concrete tunnel mouth. The muddy embankment collapses beneath your sneakers—',
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "Sam! Grab my arm—no, the undertow's pulling me under! Here—take my jacket! Keep your walkie tuned to 89.4!",
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "Take care of the jacket, kiddo. Don't stop listening—I'll find you on the other side of the static!",
          },
          {
            speaker: 'SIGNAL LOST // CH-03',
            portrait: null,
            voice: 'narrator',
            setFlag: { key: 'prologue_crossed_to_drift', value: true },
            text: 'White television snow swallows Sycamore Creek. When your eyes open again, Oakhaven is submerged under an endless midnight drizzle...',
          },
        ],
        postDialoguePortal: {
          targetMapId: 'DRF_01',
          targetX: 4,
          targetY: 8,
          targetDir: 0,
          sfx: 'walkie_squelch_out',
          cutInScene: 'assets/vn/scene_drf_01_drowned_outskirts.jpg',
          cutInTitle: 'ZONE 1 // THE DRIFT — DROWNED OUTSKIRTS',
        },
      },
      {
        id: 'oakext_back_inside',
        x: 2,
        y: 10,
        prompt: 'ENTER MERCER HOUSE 1F',
        kind: 'door',
        portal: {
          targetMapId: 'OAK_1F',
          targetX: 8,
          targetY: 5,
          targetDir: 3,
          sfx: 'door_open',
        },
      },
    ],
  },

  // ==========================================================================
  // 4. THE DRIFT // OUTSKIRTS & BUS STOP SAFE ZONE (DRF_01 + DRF_03)
  // ==========================================================================
  DRF_01: {
    id: 'DRF_01',
    locStamp: 'THE DRIFT // OUTSKIRTS & BUS STOP',
    subtitle: 'ZONE 1 // DROWNED STREET & SAFE LANTERN',
    act: 'ACT I',
    isOutdoor: true,
    hasRain: true,
    surface: 'wet_asphalt',
    isSafeZone: false,
    // Bus Stop shelter alcove on the west-center is SAFE!
    safeTiles: [
      [1, 3],
      [2, 3],
      [1, 4],
      [2, 4],
      [3, 4],
    ],
    cueId: 'DRF_01_02_DROWNED_OUTSKIRTS',
    ambienceId: 'AMB_DRIFT_STATIC',
    introOnceFlag: 'vn_saw_drf01_intro',
    introLines: [
      {
        speaker: 'THE DRIFT // ZONE 1',
        portrait: 'sam',
        voice: 'narrator',
        sfx: 'walkie_squelch_in',
        setFlag: { key: 'zone1_map_unlocked', value: true },
        text: "You wake shivering on a cracked asphalt road. Danny's oversized jacket is wrapped around your shoulders. The Signal Map is now online inside [DECK]!",
      },
      {
        speaker: 'SAM',
        portrait: 'sam',
        voice: 'sam',
        text: "Danny... are you out there? There's a warm amber Bus Stop shelter just up the road on the left, and a red radio tower blinking far to the north.",
      },
    ],
    encounterPool: ['puddle_mimic', 'static_moth'],
    encounterCueId: 'BATTLE_ACT1_STANDARD',
    spawnX: 4,
    spawnY: 8,
    spawnDir: 0,
    // 10x10: South = Drowned Outskirts road, West-Mid = Bus Stop Safe Zone (Glass + Camp Lantern), North = Schoolyard Gate, East = Service Station Road
    grid: [
      [HSE, HSE, FNC, CON, EXT, CON, FNC, HSE, HSE, HSE],
      [HSE, E,   E,   E,   E,   E,   E,   E,   E,   HSE],
      [BUS, BUS, BUS, E,   E,   E,   CON, E,   E,   HSE],
      [LNT, E,   E,   E,   E,   E,   E,   E,   E,   EXT],
      [BUS, E,   E,   E,   E,   E,   CON, E,   E,   HSE],
      [BUS, BUS, BUS, E,   E,   E,   HSE, HSE, E,   HSE],
      [HSE, E,   E,   E,   E,   E,   E,   E,   E,   HSE],
      [HSE, E,   HSE, E,   E,   E,   HSE, E,   HSE, HSE],
      [HSE, E,   E,   E,   E,   E,   E,   E,   E,   HSE],
      [HSE, HSE, HSE, CON, CON, CON, HSE, HSE, HSE, HSE],
    ],
    stepTriggers: [
      {
        id: 'enter_bus_stop_safe',
        x: 2,
        y: 4,
        onceFlag: 'smt_saw_bus_stop_cg',
        cueId: 'DRF_03_BUS_STOP_SAFE_ZONE',
        cutInScene: 'assets/vn/scene_drf_03_bus_stop.jpg',
        cutInTitle: 'BUS STOP (SAFE) // AMBER CAMP LANTERN',
      },
    ],
    interactables: [
      {
        id: 'drf01_maya',
        x: 1,
        y: 4,
        prompt: 'TALK TO MAYA',
        kind: 'npc',
        cutInScene: 'assets/vn/scene_drf_03_bus_stop.jpg',
        cutInTitle: 'BUS STOP SAFE ZONE // MAYA',
        billboard: {
          label: 'MAYA',
          portrait: 'maya',
          glyph: 'person',
          accent: 'amber',
        },
        altIfFlag: 'maya_joined',
        lines: [
          {
            speaker: 'MAYA',
            portrait: 'maya',
            voice: 'maya',
            cueId: 'CHARACTER_MAYA_MOMENTS',
            text: "Hey—you're real! Not a static echo. I'm Maya. I've been sketching every frequency tower in Sector 03-A from this bus stop.",
          },
          {
            speaker: 'MAYA',
            portrait: 'maya',
            voice: 'maya',
            recruitMember: 'maya',
            setFlag: { key: 'maya_joined', value: true },
            text: "If your brother's broadcasting on 89.4 MHz, the signal's bouncing off the Flooded Service Station to the east and down the Power-Line Causeway. I'm coming with you!",
          },
        ],
        altLines: [
          {
            speaker: 'MAYA',
            portrait: 'maya',
            voice: 'maya',
            text: "North gate leads to the Sunken Schoolyard, and the east road reaches the Flooded Service Station. You can also fast-travel via the Signal Map in [DECK]!",
          },
        ],
      },
      {
        id: 'drf01_lantern',
        x: 0,
        y: 3,
        prompt: 'REST & SAVE AT CAMP LANTERN',
        kind: 'lantern',
        sfx: 'lantern_rest',
        lines: [
          {
            speaker: 'CAMP LANTERN // SAFE ZONE',
            portrait: null,
            voice: 'narrator',
            healParty: true,
            sfx: 'lantern_rest',
            openSaveDeck: true,
            text: 'Warm kerosene light drives back the Drift static. Party HP and Signal fully restored! Opening Cassette Save Deck...',
          },
        ],
      },
      {
        id: 'drf01_north_schoolyard',
        x: 4,
        y: 0,
        prompt: 'ENTER SUNKEN SCHOOLYARD',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_04',
          targetX: 4,
          targetY: 7,
          targetDir: 0,
          sfx: 'door_open',
          cutInScene: 'assets/vn/scene_drf_04_schoolyard.jpg',
          cutInTitle: 'ZONE 1 // SUNKEN SCHOOLYARD',
        },
      },
      {
        id: 'drf01_east_station',
        x: 9,
        y: 3,
        prompt: 'HEAD TO SERVICE STATION',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_05',
          targetX: 1,
          targetY: 4,
          targetDir: 1,
          sfx: 'step_puddle',
          cutInScene: 'assets/vn/scene_drf_05_service_station.jpg',
          cutInTitle: 'ZONE 1 // FLOODED SERVICE STATION',
        },
      },
    ],
  },

  // ==========================================================================
  // 5. THE DRIFT // SUNKEN SCHOOLYARD (DRF_04)
  // ==========================================================================
  DRF_04: {
    id: 'DRF_04',
    locStamp: 'THE DRIFT // SUNKEN SCHOOLYARD',
    subtitle: 'ZONE 1 // RECESS BELL AT DUSK',
    act: 'ACT I',
    isOutdoor: true,
    hasRain: true,
    surface: 'wet_asphalt',
    isSafeZone: false,
    cueId: 'DRF_04_SUNKEN_SCHOOLYARD',
    ambienceId: 'AMB_DRIFT_STATIC',
    encounterPool: ['static_moth', 'puddle_mimic', 'drowned_mailbox'],
    encounterCueId: 'BATTLE_ACT1_STANDARD',
    spawnX: 4,
    spawnY: 7,
    spawnDir: 0,
    grid: [
      [BRK, BRK, BRK, BRK, BRK, BRK, CAS, BRK, BRK],
      [FNC, E,   E,   E,   E,   E,   E,   E,   FNC],
      [FNC, E,   FNC, FNC, E,   FNC, FNC, E,   FNC],
      [FNC, E,   E,   E,   E,   E,   E,   E,   FNC],
      [FNC, E,   BRK, E,   E,   E,   BRK, E,   EXT],
      [FNC, E,   E,   E,   FNC, E,   E,   E,   FNC],
      [FNC, E,   E,   E,   E,   E,   E,   E,   FNC],
      [FNC, E,   FNC, E,   E,   E,   FNC, E,   FNC],
      [FNC, FNC, FNC, FNC, EXT, FNC, FNC, FNC, FNC],
    ],
    interactables: [
      {
        id: 'drf04_cassette_02',
        x: 6,
        y: 0,
        prompt: 'SEARCH BLEACHERS LOCKER',
        kind: 'cassette',
        altIfFlag: 'has_cassette_02',
        lines: [
          {
            speaker: 'SUNKEN BLEACHERS',
            portrait: 'sam',
            voice: 'narrator',
            setFlag: { key: 'has_cassette_02', value: true },
            giveTape: {
              cassetteId: 'cassette_02_recess_shoegaze',
              title: "Recess Shoegaze '93",
            },
            text: "Wedged dry beneath the top aluminum bench is a faded mixtape: [CASSETTE #02: RECESS SHOEGAZE '93]! Equip it in [DECK] for battle music!",
          },
        ],
        altLines: [
          {
            speaker: 'SUNKEN BLEACHERS',
            portrait: null,
            voice: 'narrator',
            text: 'Only damp chalk drawings and puddles remain under the bleachers.',
          },
        ],
      },
      {
        id: 'drf04_bell',
        x: 4,
        y: 3,
        prompt: 'INSPECT RECESS BELL',
        kind: 'boss',
        hideIfFlag: 'drf04_moth_cleared',
        billboard: {
          label: 'STATIC BELL',
          glyph: 'boss',
          accent: 'red',
        },
        lines: [
          {
            speaker: 'STATIC MOTH',
            portrait: 'sam',
            voice: 'static',
            sfx: 'battle_start',
            text: 'The rusted recess bell rings once in reverse—scattering phosphor-white moths out of the belfry!',
            startBattle: {
              enemyId: 'static_moth',
              cueId: 'BATTLE_ACT1_STANDARD',
              defeatedFlag: 'drf04_moth_cleared',
            },
          },
        ],
      },
      {
        id: 'drf04_back_outskirts',
        x: 4,
        y: 8,
        prompt: 'RETURN TO OUTSKIRTS',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_01',
          targetX: 4,
          targetY: 1,
          targetDir: 2,
          sfx: 'step_puddle',
        },
      },
      {
        id: 'drf04_east_station',
        x: 8,
        y: 4,
        prompt: 'SHORTCUT TO SERVICE STATION',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_05',
          targetX: 4,
          targetY: 1,
          targetDir: 2,
          sfx: 'step_puddle',
          cutInScene: 'assets/vn/scene_drf_05_service_station.jpg',
          cutInTitle: 'ZONE 1 // FLOODED SERVICE STATION',
        },
      },
    ],
  },

  // ==========================================================================
  // 6. THE DRIFT // FLOODED SERVICE STATION (DRF_05)
  // ==========================================================================
  DRF_05: {
    id: 'DRF_05',
    locStamp: 'THE DRIFT // SERVICE STATION',
    subtitle: 'ZONE 1 // RINGING PAYPHONE IN THE FOG',
    act: 'ACT I',
    isOutdoor: true,
    hasRain: true,
    surface: 'wet_asphalt',
    isSafeZone: false,
    safeTiles: [
      [4, 2],
      [5, 2],
    ],
    cueId: 'DRF_05_SERVICE_STATION',
    ambienceId: 'AMB_PAYPHONE_FOG',
    encounterPool: ['drowned_mailbox', 'puddle_mimic', 'static_moth'],
    encounterCueId: 'BATTLE_ACT1_STANDARD',
    spawnX: 1,
    spawnY: 4,
    spawnDir: 1,
    grid: [
      [SRV, SRV, SRV, CON, EXT, CON, SRV, SRV, SRV],
      [SRV, E,   E,   E,   E,   E,   E,   E,   SRV],
      [SRV, E,   CON, E,   E,   E,   CON, E,   PHN],
      [SRV, E,   E,   E,   E,   E,   E,   E,   SRV],
      [EXT, E,   E,   E,   CON, E,   E,   E,   EXT],
      [FNC, E,   CON, E,   E,   E,   CON, E,   FNC],
      [FNC, E,   E,   E,   E,   E,   E,   E,   FNC],
      [FNC, FNC, FNC, FNC, FNC, FNC, FNC, FNC, FNC],
    ],
    interactables: [
      {
        id: 'drf05_payphone',
        x: 8,
        y: 2,
        prompt: 'ANSWER RINGING PAYPHONE',
        kind: 'lantern',
        sfx: 'walkie_squelch_in',
        altIfFlag: 'vn_answered_drf05_payphone',
        lines: [
          {
            speaker: 'PAYPHONE // 89.4 MHz',
            portrait: 'danny',
            voice: 'static',
            sfx: 'walkie_squelch_in',
            text: "KSSSHH— '...Sam?! Don't hang up! The current dragged me past the Causeway substation into the Culvert Chamber...'",
          },
          {
            speaker: 'DANNY (STATIC)',
            portrait: 'danny',
            voice: 'danny',
            setFlag: { key: 'vn_answered_drf05_payphone', value: true },
            giveItem: { id: 'battery_9v', qty: 1, toast: 'FOUND: 9V BATTERY + CAUSEWAY CODE' },
            sfx: 'walkie_squelch_out',
            openSaveDeck: true,
            text: "'Head east through the Power-Line Causeway! Watch out for the Leviathan nesting at the far bulkhead—' —CLICK. (Tape Save Deck ready!)",
          },
        ],
        altLines: [
          {
            speaker: 'ROADSIDE PAYPHONE',
            portrait: null,
            voice: 'static',
            openSaveDeck: true,
            text: 'Steady dial tone and rain echo in the receiver. Recording tape checkpoint...',
          },
        ],
      },
      {
        id: 'drf05_mailbox',
        x: 4,
        y: 6,
        prompt: 'INSPECT DROWNED MAILBOX',
        kind: 'boss',
        hideIfFlag: 'drf05_mailbox_cleared',
        billboard: {
          label: 'MAILBOX',
          glyph: 'boss',
          accent: 'red',
        },
        lines: [
          {
            speaker: 'DROWNED MAILBOX',
            portrait: 'sam',
            voice: 'static',
            sfx: 'battle_start',
            text: 'The rusted roadside mailbox snaps open with a metallic screech, firing static-charged envelopes!',
            startBattle: {
              enemyId: 'drowned_mailbox',
              cueId: 'BATTLE_ACT1_STANDARD',
              defeatedFlag: 'drf05_mailbox_cleared',
            },
          },
        ],
      },
      {
        id: 'drf05_west_outskirts',
        x: 0,
        y: 4,
        prompt: 'RETURN TO OUTSKIRTS',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_01',
          targetX: 8,
          targetY: 3,
          targetDir: 3,
          sfx: 'step_puddle',
        },
      },
      {
        id: 'drf05_north_schoolyard',
        x: 4,
        y: 0,
        prompt: 'PATH TO SUNKEN SCHOOLYARD',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_04',
          targetX: 7,
          targetY: 4,
          targetDir: 3,
          sfx: 'step_puddle',
        },
      },
      {
        id: 'drf05_east_causeway',
        x: 8,
        y: 4,
        prompt: 'ENTER POWER-LINE CAUSEWAY',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_06',
          targetX: 5,
          targetY: 9,
          targetDir: 0,
          sfx: 'door_open',
          cutInScene: 'assets/vn/scene_drf_06_power_line_causeway.jpg',
          cutInTitle: 'ZONE 1 // POWER-LINE CAUSEWAY',
        },
      },
    ],
  },

  // ==========================================================================
  // 7. THE DRIFT // POWER-LINE CAUSEWAY & CULVERT BOSS CHAMBER (DRF_06 + DRF_08)
  // ==========================================================================
  DRF_06: {
    id: 'DRF_06',
    locStamp: 'THE DRIFT // CAUSEWAY',
    subtitle: 'HIGH-VOLTAGE CORRIDOR -> DRF-08 BOSS BULKHEAD',
    act: 'ACT I',
    isOutdoor: true,
    hasRain: true,
    surface: 'concrete',
    isSafeZone: false,
    safeTiles: [
      [5, 9],
      [5, 1],
    ],
    cueId: 'DRF_06_POWER_LINE_CAUSEWAY',
    ambienceId: 'AMB_HIGH_VOLTAGE',
    encounterPool: ['puddle_mimic', 'static_moth', 'drowned_mailbox'],
    encounterCueId: 'BATTLE_ACT1_STANDARD',
    spawnX: 5,
    spawnY: 9,
    spawnDir: 0,
    grid: [
      [CON, CON, PYL, CON, CON, BSS, CON, CON, PYL, CON, CON],
      [CON, VLT, E,   E,   E,   E,   E,   E,   E,   VLT, CON],
      [PYL, FNC, E,   CON, FNC, PYL, FNC, CON, E,   FNC, PYL],
      [CON, E,   E,   CON, E,   E,   E,   CON, E,   E,   CON],
      [CON, E,   VLT, CON, E,   VLT, E,   CON, VLT, E,   CON],
      [CON, E,   E,   E,   E,   CON, E,   E,   E,   CAS, CON],
      [PYL, FNC, CON, CON, E,   FNC, E,   CON, CON, FNC, PYL],
      [CON, E,   E,   E,   E,   E,   E,   E,   E,   E,   CON],
      [CON, E,   VLT, CON, FNC, E,   FNC, CON, VLT, E,   CON],
      [CON, E,   E,   E,   E,   E,   E,   E,   E,   E,   CON],
      [CON, CON, CON, CON, CON, EXT, CON, CON, CON, CON, CON],
    ],
    interactables: [
      {
        id: 'drf06_cassette_03',
        x: 9,
        y: 5,
        prompt: 'OPEN AMBER BREAKER LOCKER',
        kind: 'cassette',
        altIfFlag: 'has_cassette_03',
        lines: [
          {
            speaker: 'SUBSTATION LOCKER',
            portrait: 'sam',
            voice: 'narrator',
            setFlag: { key: 'has_cassette_03', value: true },
            giveTape: {
              cassetteId: 'cassette_03_creekside_drone',
              title: 'Creekside Drone',
            },
            text: "Found [CASSETTE #03: CREEKSIDE DRONE] sealed inside a dry breaker box! Equip it anytime in [DECK] to override battle music.",
          },
        ],
        altLines: [
          {
            speaker: 'SUBSTATION LOCKER',
            portrait: null,
            voice: 'narrator',
            text: 'The amber locker is empty. Cassette #03 is already in your jacket pocket.',
          },
        ],
      },
      {
        id: 'drf06_boss_bulkhead',
        x: 5,
        y: 0,
        prompt: 'BREACH CULVERT BOSS BULKHEAD',
        kind: 'boss',
        cutInScene: 'assets/vn/scene_drf_08_culvert_boss_chamber.jpg',
        cutInTitle: 'DRF-08 // STORM CULVERT BOSS CHAMBER',
        altIfFlag: 'culvert_leviathan_cleared',
        lines: [
          {
            speaker: 'CULVERT LEVIATHAN',
            portrait: null,
            voice: 'static',
            sfx: 'battle_start',
            text: '[STATIC]: "...89.4 MHz... CANNOT RETURN... STAY UNDER THE WATER..."',
          },
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            text: "Hold the frequency! Break through its static with [STRIKE]—or use [TUNE] to match 89.4 MHz and calm Danny's echo!",
            startBattle: {
              enemyId: 'culvert_leviathan',
              cueId: 'BATTLE_BOSS_CULVERT_LEVIATHAN',
              defeatedFlag: 'culvert_leviathan_cleared',
              onDefeatEventId: 'vn_boss_defeated',
              onSpareEventId: 'vn_boss_spared',
            },
          },
        ],
        altLines: [
          {
            speaker: 'DANNY // 89.4 MHz',
            portrait: 'danny',
            voice: 'danny',
            triggerActEnd: true,
            text: "The culvert water lies calm and clear. Through your walkie, Danny's guitar chord rings steady toward the northern Radio Tower. Signal locked for Act II!",
          },
        ],
      },
      {
        id: 'drf06_south_station',
        x: 5,
        y: 10,
        prompt: 'EXIT TO SERVICE STATION',
        kind: 'door',
        portal: {
          targetMapId: 'DRF_05',
          targetX: 7,
          targetY: 4,
          targetDir: 3,
          sfx: 'door_open',
        },
      },
    ],
  },
};

/** Map legacy room/map IDs cleanly to the new SMT 3D map IDs */
export function resolveLegacyMapId(id: string | undefined): string {
  if (!id) return 'OAK_1F';
  if (SMT_MAPS[id]) return id;
  switch (id) {
    case 'mercer_house':
    case 'OAK_01':
    case 'OAK_02':
      return 'OAK_1F';
    case 'OAK_03':
    case 'OAK_03b':
    case 'OAK_04':
      return 'OAK_2F';
    case 'oakhaven_town':
    case 'OAK_05':
    case 'OAK_06':
    case 'OAK_07':
      return 'OAK_EXT';
    case 'outskirts_culvert':
    case 'DRF_03':
      return 'DRF_01';
    case 'DRF_08':
      return 'DRF_06';
    default:
      return 'OAK_1F';
  }
}
