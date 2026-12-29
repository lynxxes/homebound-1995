import type { AmbienceId, SfxId, VoiceCharacter } from '../audio/AudioManager';
import type { BattleLaunchSpec } from '../world/MapTypes';

export type VnPortraitId = 'sam' | 'danny' | 'mom' | 'dad' | 'maya' | 'travis_gabe' | null;

export interface VnDialogueChoice {
  label: string;
  lines?: VnDialogueLine[];
  setFlag?: { key: string; value: boolean | number | string };
  giveItem?: { id: string; qty?: number; toast?: string };
  giveTape?: { cassetteId: string; title: string };
  recruitMember?: string;
  healParty?: boolean;
  goToRoom?: string;
  openMap?: boolean;
  openDungeon?: boolean;
  openSaveDeck?: boolean;
  startBattle?: BattleLaunchSpec;
  triggerActEnd?: boolean;
}

export interface VnDialogueLine {
  speaker?: string;
  portrait?: VnPortraitId;
  voice?: VoiceCharacter;
  text: string;
  sfx?: SfxId;
  cueId?: string;
  ambienceId?: AmbienceId;
  setFlag?: { key: string; value: boolean | number | string };
  giveItem?: { id: string; qty?: number; toast?: string };
  equipWeapon?: { memberId: string; weaponId: string };
  giveTape?: { cassetteId: string; title: string };
  recruitMember?: string;
  healParty?: boolean;
  goToRoom?: string;
  openMap?: boolean;
  openDungeon?: boolean;
  openSaveDeck?: boolean;
  startBattle?: BattleLaunchSpec;
  triggerActEnd?: boolean;
  choices?: VnDialogueChoice[];
}

export interface VnRoomAction {
  id: string;
  label: string;
  accent?: 'default' | 'amber' | 'cyan' | 'danger';
  /** Show action only if flag is truthy */
  showIfFlag?: string;
  /** Hide action once flag is truthy */
  hideIfFlag?: string;
  /** Navigate directly to another VN room */
  goToRoom?: string;
  /** Open the interactive Zone 1 Signal Map */
  openMap?: boolean;
  /** Launch the DRF_06 1-bit raycasted dungeon crawler */
  openDungeon?: boolean;
  /** Open Cassette Deck / Gear modal */
  openDeck?: boolean;
  /** Open 3-slot Save Deck modal */
  openSave?: boolean;
  /** Optional SFX when tapped */
  sfx?: SfxId;
  /** Scripted dialogue lines triggered by this action */
  lines?: VnDialogueLine[];
  /** Alternate dialogue if `altIfFlag` is set */
  altIfFlag?: string;
  altLines?: VnDialogueLine[];
}

export interface VnRoomDef {
  id: string;
  locLabel: string;
  subtitle: string;
  act: 'PROLOGUE' | 'ACT I';
  sceneImage: string;
  defaultPortrait?: VnPortraitId;
  cueId: string;
  ambienceId: AmbienceId;
  /** Shown once on first arrival if `introOnceFlag` isn't set yet */
  introOnceFlag?: string;
  introLines?: VnDialogueLine[];
  /** Ambient description shown in dialogue box while standing idle in the room */
  idleSpeaker?: string;
  idleText: string;
  actions: VnRoomAction[];
}

export const VN_ROOMS: Record<string, VnRoomDef> = {
  // ==========================================================================
  // PROLOGUE — OAKHAVEN, NY (OCTOBER 14, 1995)
  // ==========================================================================

  OAK_01: {
    id: 'OAK_01',
    locLabel: 'MERCER HOUSE',
    subtitle: 'LIVING ROOM // OCT 14, 1995',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_01_living_room.jpg',
    defaultPortrait: 'danny',
    cueId: 'OAK_01_02_KITCHEN_LIVING',
    ambienceId: 'AMB_RAIN_INDOOR',
    introOnceFlag: 'vn_saw_oak01_intro',
    idleSpeaker: 'DANNY',
    idleText: 'Rain is hammering the porch glass. The Zenith CRT hums softly on Channel 3.',
    introLines: [
      {
        speaker: 'OCTOBER 14, 1995',
        portrait: null,
        voice: 'narrator',
        sfx: 'walkie_squelch_in',
        text: 'Oakhaven, New York. 8:42 PM. Heavy autumn rain rattles the living room window.',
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
                text: "Sounded like a chord progression buried under storm static. Grab your bat and flashlight upstairs first, then meet me out back.",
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
                text: "That's my brother. Check in with Mom in the kitchen or grab your gear upstairs whenever you're set.",
              },
            ],
          },
        ],
      },
    ],
    actions: [
      {
        id: 'inspect_tv',
        label: 'INSPECT TV',
        accent: 'cyan',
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
        id: 'talk_dad',
        label: 'TALK TO DAD',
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
            text: 'Yes, Dad. We’ll stick close to the fence.',
          },
        ],
      },
      {
        id: 'go_kitchen',
        label: 'KITCHEN',
        goToRoom: 'OAK_02',
        sfx: 'step_wood',
      },
      {
        id: 'go_upstairs',
        label: 'GO UPSTAIRS',
        goToRoom: 'OAK_03b',
        sfx: 'step_creak_loud',
      },
      {
        id: 'go_backyard',
        label: 'BACKYARD',
        accent: 'amber',
        goToRoom: 'OAK_05',
        sfx: 'door_open',
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
      {
        id: 'open_save',
        label: 'SAVE TAPE',
        openSave: true,
      },
    ],
  },

  OAK_02: {
    id: 'OAK_02',
    locLabel: 'MERCER KITCHEN',
    subtitle: '1F // COLD GREEN BEANS',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_02_kitchen.jpg',
    defaultPortrait: 'mom',
    cueId: 'OAK_01_02_KITCHEN_LIVING',
    ambienceId: 'AMB_RAIN_INDOOR',
    idleSpeaker: 'MOM',
    idleText: 'The kitchen smells of dish soap, rainwater, and leftover green beans cooling on the stove.',
    actions: [
      {
        id: 'talk_mom',
        label: 'TALK TO MOM',
        accent: 'amber',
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
            text: "Zip that jacket up before stepping outside, sweetheart. You're both soaked already just standing by the door.",
          },
        ],
      },
      {
        id: 'inspect_fridge',
        label: 'CHECK FRIDGE',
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
        id: 'back_living',
        label: 'LIVING ROOM',
        goToRoom: 'OAK_01',
        sfx: 'step_wood',
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
    ],
  },

  OAK_03b: {
    id: 'OAK_03b',
    locLabel: 'UPSTAIRS HALL',
    subtitle: '2F // STEP FOUR, STEP NINE',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_03b_upstairs_hallway.jpg',
    defaultPortrait: 'sam',
    cueId: 'OAK_03_UPSTAIRS_SAMS_ROOM',
    ambienceId: 'AMB_RAIN_INDOOR',
    idleSpeaker: 'INSPECT',
    idleText: 'Dim amber light leaks beneath two bedroom doors. The floorboards creak under your sneakers.',
    actions: [
      {
        id: 'check_stairs',
        label: 'STEPS 4 & 9',
        accent: 'amber',
        sfx: 'step_creak_loud',
        altIfFlag: 'vn_checked_steps_4_9',
        lines: [
          {
            speaker: 'STAIRCASE // STEP 4 & 9',
            portrait: 'sam',
            voice: 'narrator',
            sfx: 'step_creak_loud',
            setFlag: { key: 'vn_checked_steps_4_9', value: true },
            giveItem: { id: 'diner_coffee', qty: 1, toast: 'FOUND: SPARE QUARTERS & COFFEE' },
            text: "CREEEEAK. Every Mercer kid knows you skip Step 4 and Step 9 when sneaking out after midnight. Tucked by the loose riser is an emergency stash Danny hid last summer.",
          },
        ],
        altLines: [
          {
            speaker: 'STAIRCASE // STEP 4 & 9',
            portrait: null,
            voice: 'narrator',
            sfx: 'step_creak_loud',
            text: 'Step 4 groans. Step 9 answers back. Still the loudest alarm system in Oakhaven.',
          },
        ],
      },
      {
        id: 'go_sam_room',
        label: "SAM'S ROOM",
        goToRoom: 'OAK_03',
        sfx: 'door_open',
      },
      {
        id: 'go_danny_room',
        label: "DANNY'S ROOM",
        goToRoom: 'OAK_04',
        sfx: 'door_open',
      },
      {
        id: 'go_downstairs',
        label: 'DOWNSTAIRS',
        goToRoom: 'OAK_01',
        sfx: 'step_wood',
      },
    ],
  },

  OAK_03: {
    id: 'OAK_03',
    locLabel: "SAM'S ROOM",
    subtitle: '2F // BEDROOM & WALKIE DESK',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_03_sams_room.jpg',
    defaultPortrait: 'sam',
    cueId: 'OAK_03_UPSTAIRS_SAMS_ROOM',
    ambienceId: 'AMB_RAIN_INDOOR',
    idleSpeaker: 'SAM',
    idleText: 'Rain streaks your bedroom window. Your Little League bat leans in the corner beside your D-Cell flashlight.',
    actions: [
      {
        id: 'grab_bat',
        label: 'GRAB WOODEN BAT',
        accent: 'amber',
        hideIfFlag: 'has_bat',
        lines: [
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            setFlag: { key: 'has_bat', value: true },
            giveItem: { id: 'wooden_bat', qty: 1, toast: 'EQUIPPED: WOODEN BAT' },
            equipWeapon: { memberId: 'sam', weaponId: 'wooden_bat' },
            text: 'Got my taped-grip Louisville Slugger. Not heavy, just solid enough to knock static back.',
          },
        ],
      },
      {
        id: 'grab_flashlight',
        label: 'GRAB FLASHLIGHT',
        accent: 'cyan',
        hideIfFlag: 'has_flashlight',
        sfx: 'light_switch',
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
        id: 'check_walkie',
        label: 'CHECK WALKIE',
        sfx: 'walkie_squelch_in',
        lines: [
          {
            speaker: 'WALKIE-TALKIE // CH-95',
            portrait: 'sam',
            voice: 'static',
            sfx: 'walkie_squelch_out',
            text: 'KSSSHHT— "...Sam? Check Danny\'s deck before we head out back..." —BEEP.',
          },
        ],
      },
      {
        id: 'back_hall',
        label: 'UPSTAIRS HALL',
        goToRoom: 'OAK_03b',
        sfx: 'door_open',
      },
    ],
  },

  OAK_04: {
    id: 'OAK_04',
    locLabel: "DANNY'S ROOM",
    subtitle: '2F // STATIC LULLABY',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_04_dannys_room.jpg',
    defaultPortrait: 'danny',
    cueId: 'OAK_04_DANNYS_ROOM',
    ambienceId: 'AMB_RAIN_INDOOR',
    idleSpeaker: 'DANNY',
    idleText: "Band posters peel off the drywall. Danny's 4-track cassette deck spins slowly beside his beat-up electric guitar.",
    actions: [
      {
        id: 'talk_danny',
        label: 'TALK TO DANNY',
        accent: 'amber',
        altIfFlag: 'danny_joined',
        lines: [
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            recruitMember: 'danny',
            setFlag: { key: 'danny_joined', value: true },
            text: "Hey, kiddo. I mapped the interference spikes coming off Sycamore Creek. Stick with me—we'll check the backyard fence together.",
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: 'If those static shadows show up, use [TUNE] to calm their signal or nail the amber sweet-spot on [STRIKE].',
          },
        ],
        altLines: [
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "My tape deck's still recording clean. Ready to head out to the backyard whenever you are, Sam.",
          },
        ],
      },
      {
        id: 'check_tape_crate',
        label: 'CHECK TAPE CRATE',
        accent: 'cyan',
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
            text: "Buried in Danny's milk crate is a hand-labeled TDK Maxell tape: [CASSETTE #01: GARAGE DEMO '95]. You can load it into your Battle Cassette Deck anytime!",
          },
        ],
        altLines: [
          {
            speaker: 'CASSETTE CRATE',
            portrait: null,
            voice: 'narrator',
            text: "Smells like dusty magnetic tape and basement cedar. Cassette #01 is already safely in your jacket pocket.",
          },
        ],
      },
      {
        id: 'back_hall',
        label: 'UPSTAIRS HALL',
        goToRoom: 'OAK_03b',
        sfx: 'door_open',
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
    ],
  },

  OAK_05: {
    id: 'OAK_05',
    locLabel: 'BACKYARD',
    subtitle: 'OAKHAVEN // BACKYARD STATIC',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_05_backyard.jpg',
    defaultPortrait: 'danny',
    cueId: 'OAK_05_BACKYARD',
    ambienceId: 'AMB_RAIN_OUTDOOR',
    idleSpeaker: 'DANNY',
    idleText: 'Cold drizzle sweeps across the back lawn. Beyond the chain-link fence, Sycamore Creek roars louder than usual.',
    actions: [
      {
        id: 'confront_bullies',
        label: 'CONFRONT TRAVIS & GABE',
        accent: 'danger',
        hideIfFlag: 'vn_oak05_tutorial_cleared',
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
            text: "Stay behind me, Sam—wait, look at the static crackling around their sneakers! Hold your frequency and tune them down!",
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
        id: 'go_creek',
        label: 'CREEK TRAIL',
        accent: 'amber',
        goToRoom: 'OAK_06',
        sfx: 'step_mud',
      },
      {
        id: 'back_living',
        label: 'LIVING ROOM',
        goToRoom: 'OAK_01',
        sfx: 'door_open',
      },
      {
        id: 'open_save',
        label: 'SAVE TAPE',
        openSave: true,
      },
    ],
  },

  OAK_06: {
    id: 'OAK_06',
    locLabel: 'CREEK TRAIL',
    subtitle: 'OAKHAVEN // BLACK WATER RISING',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_06_creek_trail.jpg',
    defaultPortrait: 'danny',
    cueId: 'OAK_06_CREEK_ESCAPE',
    ambienceId: 'AMB_FLASH_FLOOD',
    idleSpeaker: 'DANNY',
    idleText: 'Muddy pine needles churn underfoot along the Sycamore Creek trail. Ahead through the trees, storm runoff roars out of the concrete culvert.',
    actions: [
      {
        id: 'go_culvert',
        label: 'SYCAMORE CULVERT',
        accent: 'danger',
        goToRoom: 'OAK_07',
        sfx: 'step_puddle',
      },
      {
        id: 'check_trail',
        label: 'SCAN STATIC TRAIL',
        sfx: 'walkie_squelch_in',
        lines: [
          {
            speaker: 'SAM',
            portrait: 'sam',
            voice: 'sam',
            text: "My walkie needle is pinned all the way to the right! The runoff isn't reflecting the streetlights—it's reflecting television snow.",
          },
        ],
      },
      {
        id: 'back_yard',
        label: 'BACKYARD',
        goToRoom: 'OAK_05',
        sfx: 'step_mud',
      },
      {
        id: 'open_save',
        label: 'SAVE TAPE',
        openSave: true,
      },
    ],
  },

  OAK_07: {
    id: 'OAK_07',
    locLabel: 'SYCAMORE CULVERT',
    subtitle: 'PROLOGUE CLIMAX // TAKE CARE',
    act: 'PROLOGUE',
    sceneImage: 'assets/vn/scene_oak_06_sycamore_creek.jpg',
    defaultPortrait: 'danny',
    cueId: 'OAK_06_CREEK_ESCAPE',
    ambienceId: 'AMB_FLASH_FLOOD',
    idleSpeaker: 'DANNY',
    idleText: 'A wall of black storm water surges out of the concrete culvert mouth. Cyan radio static arcs across the wet stones!',
    actions: [
      {
        id: 'culvert_climax',
        label: 'APPROACH CULVERT',
        accent: 'danger',
        lines: [
          {
            speaker: 'SYCAMORE CULVERT',
            portrait: 'sam',
            voice: 'static',
            sfx: 'walkie_squelch_in',
            cueId: 'OAK_07_CULVERT_SACRIFICE',
            ambienceId: 'AMB_FLASH_FLOOD',
            text: 'The flash flood explodes from the tunnel mouth. The embankment gives way beneath your sneakers—',
          },
          {
            speaker: 'DANNY',
            portrait: 'danny',
            voice: 'danny',
            text: "Sam! Grab my arm—no, it's pulling me under! Here—take my jacket! Keep the walkie tuned to 89.4!",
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
            goToRoom: 'DRF_01',
            text: 'White snow swallows the creek bank. When your eyes open again, Oakhaven is submerged under an endless midnight drizzle...',
          },
        ],
      },
      {
        id: 'back_trail',
        label: 'CREEK TRAIL',
        goToRoom: 'OAK_06',
        sfx: 'step_mud',
      },
    ],
  },

  // ==========================================================================
  // ACT I — THE DRIFT (ZONE 1: THE DROWNED OUTSKIRTS)
  // ==========================================================================

  DRF_01: {
    id: 'DRF_01',
    locLabel: 'DROWNED OUTSKIRTS',
    subtitle: 'ZONE 1 // THE DRIFT // CH-03',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_01_drowned_outskirts.jpg',
    defaultPortrait: 'sam',
    cueId: 'DRF_01_02_DROWNED_OUTSKIRTS',
    ambienceId: 'AMB_DRIFT_STATIC',
    introOnceFlag: 'vn_saw_drf01_intro',
    idleSpeaker: 'SAM',
    idleText: 'Half-submerged houses float in knee-deep static water. Your walkie-talkie crackles with a faint bearing toward the Bus Stop.',
    introLines: [
      {
        speaker: 'THE DRIFT // ZONE 1',
        portrait: 'sam',
        voice: 'narrator',
        sfx: 'walkie_squelch_in',
        setFlag: { key: 'zone1_map_unlocked', value: true },
        text: "You wake shivering on a cracked asphalt road. Danny's oversized jacket is wrapped around your shoulders. The Signal Map is now online!",
      },
      {
        speaker: 'SAM',
        portrait: 'sam',
        voice: 'sam',
        text: "Danny... are you out there? There's an amber bus-stop light glowing down the road. I should check the Signal Map.",
      },
    ],
    actions: [
      {
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
      {
        id: 'scan_puddle',
        label: 'SCAN STATIC WATER',
        accent: 'danger',
        lines: [
          {
            speaker: 'PUDDLE MIMIC',
            portrait: 'sam',
            voice: 'static',
            sfx: 'battle_start',
            text: 'Your reflection in the flooded street refuses to blink—then rises out of the water in a burst of white snow!',
            startBattle: {
              enemyId: 'puddle_mimic',
              cueId: 'BATTLE_ACT1_STANDARD',
              defeatedFlag: 'drf01_mimic_cleared',
            },
          },
        ],
      },
      {
        id: 'go_bus_stop',
        label: 'BUS STOP (SAFE)',
        accent: 'amber',
        goToRoom: 'DRF_03',
        sfx: 'step_puddle',
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
    ],
  },

  DRF_03: {
    id: 'DRF_03',
    locLabel: 'BUS STOP (SAFE)',
    subtitle: 'ZONE 1 // AMBER LAMP SAFE ZONE',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_03_bus_stop.jpg',
    defaultPortrait: 'maya',
    cueId: 'DRF_03_BUS_STOP_SAFE_ZONE',
    ambienceId: 'AMB_SAFE_LANTERN',
    idleSpeaker: 'MAYA',
    idleText: 'Warm amber glass shields the bench from the drizzle. A Camp Lantern keeps the Drift static safely at bay.',
    actions: [
      {
        id: 'talk_maya',
        label: 'TALK TO MAYA',
        accent: 'amber',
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
            text: "If your brother's broadcasting on 89.4 MHz, the signal's bouncing off the Flooded Service Station and down the Power-Line Causeway. I'm coming with you!",
          },
        ],
        altLines: [
          {
            speaker: 'MAYA',
            portrait: 'maya',
            voice: 'maya',
            text: "My sketchbook's synced to your Signal Map. Let's check the Schoolyard, answer the Service Station payphone, then push through the Causeway.",
          },
        ],
      },
      {
        id: 'rest_lantern',
        label: 'REST AT LANTERN',
        accent: 'amber',
        sfx: 'lantern_rest',
        lines: [
          {
            speaker: 'CAMP LANTERN',
            portrait: null,
            voice: 'narrator',
            healParty: true,
            sfx: 'lantern_rest',
            text: 'Warm kerosene light washes over the party. HP and Signal HZ fully restored!',
          },
        ],
      },
      {
        id: 'open_save',
        label: 'SAVE DECK',
        openSave: true,
      },
      {
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
    ],
  },

  DRF_04: {
    id: 'DRF_04',
    locLabel: 'SUNKEN SCHOOLYARD',
    subtitle: 'ZONE 1 // RECESS BELL AT DUSK',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_04_schoolyard.jpg',
    defaultPortrait: 'sam',
    cueId: 'DRF_04_SUNKEN_SCHOOLYARD',
    ambienceId: 'AMB_DRIFT_STATIC',
    idleSpeaker: 'INSPECT',
    idleText: 'Chain-link fencing surrounds a flooded blacktop. Swing chains sway in slow motion without any wind.',
    actions: [
      {
        id: 'search_bleachers',
        label: 'SEARCH BLEACHERS',
        accent: 'amber',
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
            text: "Wedged dry beneath the top aluminum bench is a faded shoegaze mixtape: [CASSETTE #02: RECESS SHOEGAZE '93]! Equip it in your Cassette Deck for battle music!",
          },
        ],
        altLines: [
          {
            speaker: 'SUNKEN BLEACHERS',
            portrait: null,
            voice: 'narrator',
            text: 'Only damp chalk drawings and rain puddles remain under the bleachers.',
          },
        ],
      },
      {
        id: 'investigate_bell',
        label: 'INSPECT BELL',
        accent: 'danger',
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
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
    ],
  },

  DRF_05: {
    id: 'DRF_05',
    locLabel: 'SERVICE STATION',
    subtitle: 'ZONE 1 // RINGING IN THE FOG',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_05_service_station.jpg',
    defaultPortrait: 'sam',
    cueId: 'DRF_05_SERVICE_STATION',
    ambienceId: 'AMB_PAYPHONE_FOG',
    idleSpeaker: 'PAYPHONE',
    idleText: 'Amber pump canopies glow through thick river fog. Beside the garage door, a wet metal payphone rings insistently.',
    actions: [
      {
        id: 'answer_payphone',
        label: 'ANSWER PAYPHONE',
        accent: 'cyan',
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
            text: "'Follow the humming pylons on the Power-Line Causeway! Watch out for the Leviathan nesting at the far bulkhead—' —CLICK.",
          },
        ],
        altLines: [
          {
            speaker: 'PAYPHONE',
            portrait: null,
            voice: 'static',
            text: 'Only a steady dial tone and distant rain echo inside the receiver now. You know where to go: the Power-Line Causeway.',
          },
        ],
      },
      {
        id: 'scavenge_station',
        label: 'CHECK MAILBOX',
        accent: 'danger',
        hideIfFlag: 'drf05_mailbox_cleared',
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
        id: 'open_save',
        label: 'SAVE AT PHONE',
        openSave: true,
      },
      {
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
    ],
  },

  DRF_06: {
    id: 'DRF_06',
    locLabel: 'POWER-LINE CAUSEWAY',
    subtitle: 'ZONE 1 // HIGH VOLTAGE DRIZZLE',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_06_power_line_causeway.jpg',
    defaultPortrait: 'sam',
    cueId: 'DRF_06_POWER_LINE_CAUSEWAY',
    ambienceId: 'AMB_HIGH_VOLTAGE',
    idleSpeaker: 'SAM',
    idleText: 'Massive steel pylons buzz overhead in the rain. A concrete substation corridor cuts straight toward the Storm Culvert Chamber.',
    actions: [
      {
        id: 'enter_dungeon',
        label: 'ENTER CORRIDOR',
        accent: 'amber',
        openDungeon: true,
        sfx: 'door_open',
      },
      {
        id: 'inspect_pylons',
        label: 'INSPECT PYLONS',
        lines: [
          {
            speaker: 'HIGH-VOLTAGE CORRIDOR',
            portrait: 'maya',
            voice: 'maya',
            text: "Stay sharp inside the substation tunnels, Sam. My meter picks up a hidden Cassette signal in the side alcove and a huge static spike behind the north bulkhead!",
          },
        ],
      },
      {
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
      {
        id: 'open_deck',
        label: 'CASSETTE DECK',
        openDeck: true,
      },
    ],
  },

  DRF_08: {
    id: 'DRF_08',
    locLabel: 'CULVERT CHAMBER',
    subtitle: 'ZONE 1 BOSS // UNDERTOW FEEDBACK',
    act: 'ACT I',
    sceneImage: 'assets/vn/scene_drf_08_culvert_boss_chamber.jpg',
    defaultPortrait: 'sam',
    cueId: 'DRF_06_POWER_LINE_CAUSEWAY',
    ambienceId: 'AMB_FLASH_FLOOD',
    idleSpeaker: 'CULVERT LEVIATHAN',
    idleText: 'Black storm water churns around rusted iron floodgates. A colossal tangled mass of cable, driftwood, and radio static coils in the dark.',
    actions: [
      {
        id: 'fight_boss',
        label: 'CONFRONT LEVIATHAN',
        accent: 'danger',
        hideIfFlag: 'culvert_leviathan_cleared',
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
            text: "Hold the frequency! Let's break through its static—or [TUNE] its signal into the amber zone and [REACH] Danny's echo!",
            startBattle: {
              enemyId: 'culvert_leviathan',
              cueId: 'BATTLE_BOSS_CULVERT_LEVIATHAN',
              defeatedFlag: 'culvert_leviathan_cleared',
              onDefeatEventId: 'vn_boss_defeated',
              onSpareEventId: 'vn_boss_spared',
            },
          },
        ],
      },
      {
        id: 'boss_cleared_echo',
        label: 'LISTEN TO SIGNAL',
        accent: 'amber',
        showIfFlag: 'culvert_leviathan_cleared',
        lines: [
          {
            speaker: 'DANNY // 89.4 MHz',
            portrait: 'danny',
            voice: 'danny',
            text: "The culvert water lies calm and clear. Through your walkie, Danny's guitar chord rings steady toward the northern Radio Tower. Signal locked for Act II!",
          },
        ],
      },
      {
        id: 'open_save',
        label: 'SAVE DECK',
        openSave: true,
      },
      {
        id: 'open_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      },
    ],
  },
};

export const VN_POST_BATTLE_EVENTS: Record<string, VnDialogueLine[]> = {
  vn_oak05_post_battle: [
    {
      speaker: 'DANNY',
      portrait: 'danny',
      voice: 'danny',
      setFlag: { key: 'has_cassette_01', value: true },
      giveTape: {
        cassetteId: 'cassette_01_garage_demo',
        title: "Garage Demo '95",
      },
      text: "We broke the static! Look—Travis and Gabe bolted down the street, and the creek water's rising fast! Come on, to Sycamore Creek!",
    },
  ],
  vn_boss_defeated: [
    {
      speaker: 'CULVERT CHAMBER',
      portrait: 'sam',
      voice: 'narrator',
      sfx: 'enemy_defeated',
      text: 'The Culvert Leviathan dissolves into harmless white static snow, revealing the clear frequency corridor beyond the floodgates.',
    },
    {
      speaker: 'SAM',
      portrait: 'sam',
      voice: 'sam',
      triggerActEnd: true,
      text: "I hear you loud and clear now, Danny. Hold on—we're heading for the Radio Tower next!",
    },
  ],
  vn_boss_spared: [
    {
      speaker: 'CULVERT LEVIATHAN',
      portrait: 'danny',
      voice: 'danny',
      sfx: 'enemy_pacified',
      text: "The roaring feedback softens into Danny's lullaby chord. The tangled static bows gently beneath the water and parts the floodgates.",
    },
    {
      speaker: 'SAM',
      portrait: 'sam',
      voice: 'sam',
      triggerActEnd: true,
      text: "It was never a monster—it was holding onto Danny's last broadcast. Signal locked for the Radio Tower!",
    },
  ],
};
