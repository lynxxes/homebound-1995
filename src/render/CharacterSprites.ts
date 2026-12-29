import type { FacingDir } from '../world/MapTypes';
import { HOMEBOUND_PALETTE } from './Palette';

const P = HOMEBOUND_PALETTE;

export type CharacterId =
  | 'sam'
  | 'danny'
  | 'maya'
  | 'vesper'
  | 'rivet'
  | 'mom'
  | 'dad'
  | 'marge'
  | 'travis'
  | 'gabe'
  | 'toby'
  | 'eli';

/** 4-frame walk cycle: 0=idle, 1=left-foot plant, 2=idle passing, 3=right-foot plant */
export type WalkFrame = 0 | 1 | 2 | 3;

export type EmoteType = '!' | '?' | '...' | 'note' | 'static';

export interface CharacterAnimState {
  facing: FacingDir;
  moving: boolean;
  sprinting: boolean;
  walkTimer: number;
  walkFrame: WalkFrame;
  idleTimer: number;
  phaseOffset: number;
}

export interface ActiveEmote {
  type: EmoteType;
  targetId: string;
  age: number;
  duration: number;
}

type PoseKey = 'idle0' | 'idle1' | 'blink' | 'stepL' | 'stepR';

const SPRITE_W = 24;
const SPRITE_H = 32;

const SKIN = P.HIGHLIGHT;
const SKIN_SHADE = '#D0CEC4';
const HAIR_DARK = '#161920';
const HAIR_MID = '#2C323D';
const HAIR_LIGHT = '#485060';
const CLOTH_LIGHT = '#B8BAC4';

export function createCharacterAnimState(
  facing: FacingDir = 'down',
  phaseOffset = 0
): CharacterAnimState {
  return {
    facing,
    moving: false,
    sprinting: false,
    walkTimer: 0,
    walkFrame: 0,
    idleTimer: phaseOffset,
    phaseOffset,
  };
}

/**
 * Advance a character's 4-frame walk cycle (7 fps walk, 11 fps sprint) or idle breathing/blinking.
 * Returns `true` ONLY on the two foot-plant frames (`walkFrame === 1` or `3`) for synced SfxSynth footsteps.
 */
export function advanceCharacterAnim(
  state: CharacterAnimState,
  moving: boolean,
  sprinting: boolean,
  dt: number
): boolean {
  state.moving = moving;
  state.sprinting = sprinting;

  if (!moving) {
    state.walkFrame = 0;
    state.walkTimer = 0;
    state.idleTimer += dt;
    return false;
  }

  state.idleTimer = state.phaseOffset;
  const fps = sprinting ? 11 : 7;
  const frameDuration = 1 / fps;

  if (state.walkFrame === 0 && state.walkTimer === 0) {
    state.walkFrame = 1;
    state.walkTimer = dt;
    return true;
  }

  state.walkTimer += dt;
  let planted = false;
  while (state.walkTimer >= frameDuration) {
    state.walkTimer -= frameDuration;
    state.walkFrame = ((state.walkFrame + 1) % 4) as WalkFrame;
    if (state.walkFrame === 1 || state.walkFrame === 3) {
      planted = true;
    }
  }
  return planted;
}

export function resolveCharacterId(idOrPath: string): CharacterId {
  const s = idOrPath.toLowerCase();
  if (s.includes('danny')) return 'danny';
  if (s.includes('maya')) return 'maya';
  if (s.includes('vesper')) return 'vesper';
  if (s.includes('rivet')) return 'rivet';
  if (s.includes('mom') || s.includes('diane')) return 'mom';
  if (s.includes('dad') || s.includes('arthur')) return 'dad';
  if (s.includes('marge') || s.includes('diner_clerk')) return 'marge';
  if (s.includes('travis')) return 'travis';
  if (s.includes('gabe')) return 'gabe';
  if (s.includes('toby') || s.includes('baseball_kid')) return 'toby';
  if (s.includes('eli') || s.includes('headphones_teen')) return 'eli';
  return 'sam';
}

function createOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

/**
 * Stamp a crisp 1px `#060608` silhouette outline around every opaque pixel inside a 24x32 canvas.
 */
function outlineSprite(src: HTMLCanvasElement): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const [out, octx] = createOffscreen(w, h);
  const sctx = src.getContext('2d')!;
  const sData = sctx.getImageData(0, 0, w, h).data;
  const outImg = octx.createImageData(w, h);
  const dData = outImg.data;

  const opaque = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return (sData[(y * w + x) * 4 + 3] ?? 0) > 20;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (opaque(x, y)) {
        dData[idx] = sData[idx] ?? 0;
        dData[idx + 1] = sData[idx + 1] ?? 0;
        dData[idx + 2] = sData[idx + 2] ?? 0;
        dData[idx + 3] = sData[idx + 3] ?? 255;
      } else if (
        opaque(x - 1, y) ||
        opaque(x + 1, y) ||
        opaque(x, y - 1) ||
        opaque(x, y + 1)
      ) {
        dData[idx] = 6;
        dData[idx + 1] = 6;
        dData[idx + 2] = 8;
        dData[idx + 3] = 255;
      }
    }
  }
  octx.putImageData(outImg, 0, 0);
  return out;
}

function mirrorHorizontal(src: HTMLCanvasElement): HTMLCanvasElement {
  const [out, ctx] = createOffscreen(src.width, src.height);
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return out;
}

interface HumanSpec {
  /** Top Y offset inside 24x32 canvas: taller adults = 1..2, teens = 3..4, 12yo Sam/Toby = 5..6 */
  headTopY: number;
  /** Torso width (10 for kids/slender, 12 for teens/adults) */
  torsoW: number;
  /** Torso height */
  torsoH: number;
  /** Leg length */
  legH: number;
  hairColor: string;
  hairHighlight: string;
  hairKind:
    | 'sam_messy'
    | 'danny_cap'
    | 'mom_long'
    | 'maya_wavy'
    | 'vesper_spiky'
    | 'dad_short'
    | 'marge_bun'
    | 'travis_slick'
    | 'gabe_beanie'
    | 'toby_cap'
    | 'eli_phones';
  outfitKind:
    | 'sam_leather'
    | 'danny_flannel'
    | 'mom_apron'
    | 'maya_autumn'
    | 'vesper_punk'
    | 'dad_shirt'
    | 'marge_diner'
    | 'travis_varsity'
    | 'gabe_parka'
    | 'toby_tee'
    | 'eli_hoodie';
  pantsColor: string;
  shoesColor: string;
  accentColor?: string;
}

const HUMAN_SPECS: Record<Exclude<CharacterId, 'rivet'>, HumanSpec> = {
  // Sam (12yo): Shorter height, messy dark bangs, pale expressive face, oversized dark leather jacket
  // with subtle amber collar/zipper detail, jeans, white sneakers.
  sam: {
    headTopY: 6,
    torsoW: 10,
    torsoH: 8,
    legH: 6,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'sam_messy',
    outfitKind: 'sam_leather',
    pantsColor: P.FLOOR_LIGHT,
    shoesColor: P.HIGHLIGHT,
    accentColor: P.ACCENT_WARM,
  },
  // Danny (17yo): Noticeably taller than Sam, signature baseball cap (clear brim in all 4 dirs),
  // open flannel/jacket over lighter tee, dark pants.
  danny: {
    headTopY: 1,
    torsoW: 12,
    torsoH: 10,
    legH: 8,
    hairColor: HAIR_MID,
    hairHighlight: HAIR_LIGHT,
    hairKind: 'danny_cap',
    outfitKind: 'danny_flannel',
    pantsColor: P.FLOOR_DEEP,
    shoesColor: P.ARCH_LIGHT,
    accentColor: P.ACCENT_WARM,
  },
  // Mom (Diane): Adult height, distinct shoulder-length dark hair framing face,
  // light sweater/apron over dark slacks.
  mom: {
    headTopY: 2,
    torsoW: 10,
    torsoH: 10,
    legH: 7,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'mom_long',
    outfitKind: 'mom_apron',
    pantsColor: P.FLOOR_DEEP,
    shoesColor: P.ARCH_DARK,
    accentColor: P.HIGHLIGHT,
  },
  // Maya: Wavy shoulder-length hair, messenger bag/sketchbook, cozy autumn jacket.
  maya: {
    headTopY: 4,
    torsoW: 10,
    torsoH: 9,
    legH: 6,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'maya_wavy',
    outfitKind: 'maya_autumn',
    pantsColor: P.FLOOR_MID,
    shoesColor: P.ARCH_DARK,
    accentColor: P.ACCENT_WARM,
  },
  // Vesper: Spiky punk hair, vest/jacket with bright cyan accent.
  vesper: {
    headTopY: 3,
    torsoW: 10,
    torsoH: 9,
    legH: 7,
    hairColor: HAIR_DARK,
    hairHighlight: P.ACCENT_COOL,
    hairKind: 'vesper_spiky',
    outfitKind: 'vesper_punk',
    pantsColor: P.FLOOR_DEEP,
    shoesColor: P.ARCH_MID,
    accentColor: P.ACCENT_COOL,
  },
  // Dad (Arthur): Adult height, short parted hair, dark collared shirt & slacks.
  dad: {
    headTopY: 1,
    torsoW: 12,
    torsoH: 10,
    legH: 8,
    hairColor: HAIR_MID,
    hairHighlight: HAIR_LIGHT,
    hairKind: 'dad_short',
    outfitKind: 'dad_shirt',
    pantsColor: P.FLOOR_MID,
    shoesColor: P.FLOOR_DEEP,
  },
  // Marge (Oakhaven Diner clerk): High retro bun, crisp white diner apron & amber tag.
  marge: {
    headTopY: 3,
    torsoW: 10,
    torsoH: 9,
    legH: 7,
    hairColor: HAIR_LIGHT,
    hairHighlight: P.ARCH_LIGHT,
    hairKind: 'marge_bun',
    outfitKind: 'marge_diner',
    pantsColor: P.FLOOR_MID,
    shoesColor: P.HIGHLIGHT,
    accentColor: P.ACCENT_WARM,
  },
  // Travis: Tall broad letterman jacket with white sleeves & crimson accent.
  travis: {
    headTopY: 1,
    torsoW: 12,
    torsoH: 10,
    legH: 8,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'travis_slick',
    outfitKind: 'travis_varsity',
    pantsColor: P.FLOOR_DEEP,
    shoesColor: P.HIGHLIGHT,
    accentColor: P.ACCENT_DANGER,
  },
  // Gabe: Knit beanie & hooded parka.
  gabe: {
    headTopY: 3,
    torsoW: 12,
    torsoH: 9,
    legH: 7,
    hairColor: HAIR_MID,
    hairHighlight: HAIR_LIGHT,
    hairKind: 'gabe_beanie',
    outfitKind: 'gabe_parka',
    pantsColor: P.FLOOR_MID,
    shoesColor: P.FLOOR_DEEP,
  },
  // Toby: Kid height, red baseball cap, striped tee.
  toby: {
    headTopY: 6,
    torsoW: 10,
    torsoH: 8,
    legH: 6,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'toby_cap',
    outfitKind: 'toby_tee',
    pantsColor: P.ARCH_DARK,
    shoesColor: P.HIGHLIGHT,
    accentColor: P.ACCENT_DANGER,
  },
  // Eli: Over-ear cyan Walkman headphones & dark oversized hoodie.
  eli: {
    headTopY: 4,
    torsoW: 10,
    torsoH: 9,
    legH: 6,
    hairColor: HAIR_DARK,
    hairHighlight: HAIR_MID,
    hairKind: 'eli_phones',
    outfitKind: 'eli_hoodie',
    pantsColor: P.FLOOR_MID,
    shoesColor: P.ARCH_LIGHT,
    accentColor: P.ACCENT_COOL,
  },
};

/**
 * High-Detail EarthBound/Undertale-Proportion (`24x32`) Character Sprite Engine.
 *
 * Every character has an unmistakable silhouette, height, hair/headgear, outfit,
 * and expressive face in all 4 directions (`down`, `up`, `left`, `right`) with
 * 4-frame walk cycles, idle breathing/blinking, ground shadows, and 150ms emote bubbles.
 */
export class CharacterSprites {
  private readonly cache = new Map<string, HTMLCanvasElement>();

  private getFrameCanvas(charId: CharacterId, facing: FacingDir, pose: PoseKey): HTMLCanvasElement {
    const key = `${charId}:${facing}:${pose}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    if (facing === 'right') {
      const leftCanvas = this.getFrameCanvas(charId, 'left', pose);
      const mirrored = mirrorHorizontal(leftCanvas);
      this.cache.set(key, mirrored);
      return mirrored;
    }

    const [raw, c] = createOffscreen(SPRITE_W, SPRITE_H);

    if (charId === 'rivet') {
      this.paintRivet(c, facing, pose);
    } else {
      const spec = HUMAN_SPECS[charId];
      if (facing === 'down') this.paintHumanFront(c, spec, pose);
      else if (facing === 'up') this.paintHumanBack(c, spec, pose);
      else this.paintHumanSideLeft(c, spec, pose);
    }

    const outlined = outlineSprite(raw);
    this.cache.set(key, outlined);
    return outlined;
  }

  // ============================================================================
  // RIVET — UNMISTAKABLE BOXY 1980s BOOMBOX HEAD + AMBER CASSETTE CHEST
  // ============================================================================

  private paintRivet(
    c: CanvasRenderingContext2D,
    facing: 'down' | 'up' | 'left',
    pose: PoseKey
  ): void {
    const stepBob = pose === 'stepL' || pose === 'stepR' ? -1 : 0;
    const breathY = pose === 'idle1' ? 1 : 0;
    const headY = 4 + stepBob;
    const torsoY = headY + 10 + breathY;
    const legY = torsoY + 10 - breathY;

    // Telescoping silver radio antenna poking diagonally from boombox head
    c.fillStyle = P.HIGHLIGHT;
    if (facing === 'left') {
      c.fillRect(14, headY - 3, 1, 3);
      c.fillRect(15, headY - 4, 2, 1);
    } else {
      c.fillRect(16, headY - 3, 1, 3);
      c.fillRect(17, headY - 4, 2, 1);
    }
    // Carry handle across top of boombox head
    c.fillStyle = P.ARCH_LIGHT;
    c.fillRect(8, headY - 2, 8, 1);
    c.fillRect(8, headY - 1, 1, 1);
    c.fillRect(15, headY - 1, 1, 1);

    if (facing === 'down') {
      // Boxy 1980s boombox head (14x9)
      c.fillStyle = P.ARCH_MID;
      c.fillRect(5, headY, 14, 9);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(5, headY, 14, 1);
      // Twin circular speaker grilles left & right!
      const drawSpeaker = (sx: number) => {
        c.fillStyle = P.VOID;
        c.fillRect(sx, headY + 2, 4, 5);
        c.fillRect(sx - 1, headY + 3, 6, 3);
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(sx + 1, headY + 3, 2, 3);
        c.fillStyle = P.ACCENT_COOL;
        if (pose !== 'blink') {
          c.fillRect(sx + 1, headY + 4, 2, 1);
        }
      };
      drawSpeaker(6);
      drawSpeaker(14);
      // Center equalizer strip
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(11, headY + 2, 2, 5);
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(11, headY + 3, 2, 1);

      // Heavy boxy torso with glowing amber cassette deck chest!
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(6, torsoY, 12, 10);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, torsoY + 1, 10, 8);
      // Glowing amber cassette window
      c.fillStyle = P.VOID;
      c.fillRect(8, torsoY + 2, 8, 5);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(9, torsoY + 3, 6, 3);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(10, torsoY + 4, 1, 1);
      c.fillRect(13, torsoY + 4, 1, 1);

      // Mechanical arms
      const lArmY = torsoY + (pose === 'stepL' ? 2 : pose === 'stepR' ? 0 : 1);
      const rArmY = torsoY + (pose === 'stepR' ? 2 : pose === 'stepL' ? 0 : 1);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, lArmY, 2, 7);
      c.fillRect(18, rArmY, 2, 7);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(4, lArmY + 6, 2, 2);
      c.fillRect(18, rArmY + 6, 2, 2);

      // Heavy mechanical legs & boots
      const lH = pose === 'stepL' ? 6 : pose === 'stepR' ? 4 : 5;
      const rH = pose === 'stepR' ? 6 : pose === 'stepL' ? 4 : 5;
      c.fillStyle = P.FLOOR_MID;
      c.fillRect(7, legY, 3, lH);
      c.fillRect(14, legY, 3, rH);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, legY + lH, 3, 2);
      c.fillRect(14, legY + rH, 3, 2);
    } else if (facing === 'up') {
      // Rear of boombox head (battery panel + vents)
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(5, headY, 14, 9);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, headY + 2, 10, 5);
      c.fillStyle = P.VOID;
      c.fillRect(8, headY + 3, 8, 1);
      c.fillRect(8, headY + 5, 8, 1);

      c.fillStyle = P.ARCH_DARK;
      c.fillRect(6, torsoY, 12, 10);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(8, torsoY + 2, 8, 6);
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(10, torsoY + 3, 4, 2);

      const lArmY = torsoY + (pose === 'stepL' ? 0 : pose === 'stepR' ? 2 : 1);
      const rArmY = torsoY + (pose === 'stepR' ? 0 : pose === 'stepL' ? 2 : 1);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, lArmY, 2, 7);
      c.fillRect(18, rArmY, 2, 7);

      const lH = pose === 'stepL' ? 4 : pose === 'stepR' ? 6 : 5;
      const rH = pose === 'stepR' ? 4 : pose === 'stepL' ? 6 : 5;
      c.fillStyle = P.FLOOR_MID;
      c.fillRect(7, legY, 3, lH);
      c.fillRect(14, legY, 3, rH);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, legY + lH, 3, 2);
      c.fillRect(14, legY + rH, 3, 2);
    } else {
      // Side profile facing LEFT (boxy boombox speaker edge + glowing amber chest side)
      c.fillStyle = P.ARCH_MID;
      c.fillRect(6, headY, 11, 9);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(6, headY, 11, 1);
      // Forward speaker cone & cyan LED
      c.fillStyle = P.VOID;
      c.fillRect(6, headY + 2, 3, 5);
      c.fillStyle = P.ACCENT_COOL;
      if (pose !== 'blink') c.fillRect(6, headY + 4, 2, 1);
      // Side volume dial
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(11, headY + 3, 3, 3);

      // Torso with glowing amber cassette face visible on front edge
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(7, torsoY, 10, 10);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(7, torsoY + 3, 2, 3);

      // Back & front legs
      if (pose === 'stepL') {
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(13, legY, 3, 5);
        c.fillStyle = P.FLOOR_MID;
        c.fillRect(7, legY, 3, 5);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(5, legY + 5, 5, 2);
        c.fillRect(13, legY + 5, 4, 2);
      } else if (pose === 'stepR') {
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(7, legY, 3, 5);
        c.fillStyle = P.FLOOR_MID;
        c.fillRect(12, legY, 3, 5);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(6, legY + 5, 4, 2);
        c.fillRect(12, legY + 5, 5, 2);
      } else {
        c.fillStyle = P.FLOOR_MID;
        c.fillRect(9, legY, 5, 5);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(8, legY + 5, 6, 2);
      }

      // Swinging mechanical arm
      const ax = pose === 'stepL' ? 12 : pose === 'stepR' ? 8 : 10;
      c.fillStyle = P.ARCH_MID;
      c.fillRect(ax, torsoY + 1, 3, 7);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(ax, torsoY + 7, 3, 2);
    }
  }

  // ============================================================================
  // HUMAN FRONT PROFILE (DOWN) — EXPRESSIVE FACE, DISTINCT HAIR/HAT & OUTFIT
  // ============================================================================

  private paintHumanFront(c: CanvasRenderingContext2D, s: HumanSpec, pose: PoseKey): void {
    const stepBob = pose === 'stepL' || pose === 'stepR' ? -1 : 0;
    const breathY = pose === 'idle1' ? 1 : 0;
    const headY = s.headTopY + stepBob;
    const faceY = headY + 4;
    const torsoY = headY + 11 + breathY;
    const legY = torsoY + s.torsoH - breathY;
    const tx = Math.floor((SPRITE_W - s.torsoW) / 2);

    // 1. Hair behind face (shoulder-length Mom & wavy Maya)
    if (s.hairKind === 'mom_long') {
      c.fillStyle = s.hairColor;
      c.fillRect(5, headY + 2, 14, 12);
      c.fillStyle = s.hairHighlight;
      c.fillRect(6, headY + 4, 1, 8);
      c.fillRect(17, headY + 4, 1, 8);
    } else if (s.hairKind === 'maya_wavy') {
      c.fillStyle = s.hairColor;
      c.fillRect(5, headY + 2, 14, 11);
      c.fillRect(4, headY + 7, 2, 5);
      c.fillRect(18, headY + 7, 2, 5);
    }

    // 2. Expressive Pale Face (10x7) with ears & subtle chin shading
    c.fillStyle = SKIN;
    c.fillRect(7, faceY, 10, 7);
    c.fillRect(6, faceY + 2, 12, 3); // ears
    c.fillStyle = SKIN_SHADE;
    c.fillRect(7, faceY + 6, 10, 1);

    // Expressive eyes (2px tall) or crisp closed blink line
    if (pose === 'blink') {
      c.fillStyle = P.VOID;
      c.fillRect(8, faceY + 4, 3, 1);
      c.fillRect(13, faceY + 4, 3, 1);
    } else {
      c.fillStyle = P.VOID;
      c.fillRect(9, faceY + 3, 2, 2);
      c.fillRect(13, faceY + 3, 2, 2);
      // Tiny lively eye shine pixel
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(9, faceY + 3, 1, 1);
      c.fillRect(13, faceY + 3, 1, 1);
    }

    // 3. Signature Hair & Headgear (Front)
    this.paintHairFront(c, s, headY);

    // 4. Distinct Outfit Torso & Swinging Arms
    this.paintOutfitFront(c, s, tx, torsoY, pose);

    // 5. Alternating Stride Legs & Shoes
    const leftLegH = pose === 'stepL' ? s.legH + 1 : pose === 'stepR' ? s.legH - 2 : s.legH;
    const rightLegH = pose === 'stepR' ? s.legH + 1 : pose === 'stepL' ? s.legH - 2 : s.legH;
    const lx = tx + 1;
    const rx = tx + s.torsoW - 4;

    c.fillStyle = s.pantsColor;
    c.fillRect(lx, legY, 3, Math.max(2, leftLegH));
    c.fillRect(rx, legY, 3, Math.max(2, rightLegH));
    // Crisp shoes/sneakers
    c.fillStyle = s.shoesColor;
    c.fillRect(lx, legY + Math.max(2, leftLegH), 3, 2);
    c.fillRect(rx, legY + Math.max(2, rightLegH), 3, 2);
  }

  private paintHairFront(c: CanvasRenderingContext2D, s: HumanSpec, headY: number): void {
    c.fillStyle = s.hairColor;
    switch (s.hairKind) {
      case 'sam_messy':
        // Full messy dark shaggy bangs swooping across forehead
        c.fillRect(6, headY, 12, 4);
        c.fillRect(5, headY + 1, 14, 4);
        c.fillRect(6, headY + 4, 3, 2); // left messy bang
        c.fillRect(10, headY + 4, 2, 2); // center choppy lock
        c.fillRect(14, headY + 4, 4, 2); // right messy bang
        c.fillRect(5, headY + 5, 2, 3); // sideburns
        c.fillRect(17, headY + 5, 2, 3);
        c.fillStyle = s.hairHighlight;
        c.fillRect(8, headY + 1, 4, 1);
        c.fillRect(13, headY + 2, 3, 1);
        break;

      case 'danny_cap':
        // Signature baseball cap with unmistakable curved visor brim!
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(6, headY, 12, 4);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(7, headY + 1, 10, 2);
        // Amber cap patch
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(11, headY + 1, 2, 2);
        // Prominent curved baseball cap brim shading brow
        c.fillStyle = P.VOID;
        c.fillRect(5, headY + 4, 14, 2);
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(6, headY + 4, 12, 1);
        // Tousled hair tufts peeking below cap sides
        c.fillStyle = s.hairColor;
        c.fillRect(5, headY + 5, 2, 3);
        c.fillRect(17, headY + 5, 2, 3);
        break;

      case 'mom_long':
        // Soft parted dark hair framing Diane's face cleanly
        c.fillRect(6, headY, 12, 4);
        c.fillRect(5, headY + 2, 3, 5);
        c.fillRect(16, headY + 2, 3, 5);
        c.fillStyle = s.hairHighlight;
        c.fillRect(8, headY + 1, 3, 1);
        c.fillRect(13, headY + 1, 3, 1);
        break;

      case 'maya_wavy':
        // Wavy dark hair + warm amber hairclip
        c.fillRect(6, headY, 12, 4);
        c.fillRect(5, headY + 2, 3, 6);
        c.fillRect(16, headY + 2, 3, 6);
        c.fillRect(9, headY + 3, 3, 2);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(15, headY + 3, 2, 2);
        break;

      case 'vesper_spiky':
        // Dramatic spiky punk hair + bright cyan streak
        c.fillRect(6, headY + 1, 12, 4);
        c.fillRect(5, headY - 1, 3, 3);
        c.fillRect(9, headY - 2, 3, 4);
        c.fillRect(13, headY - 2, 3, 4);
        c.fillRect(17, headY, 2, 3);
        c.fillStyle = P.ACCENT_COOL;
        c.fillRect(13, headY - 1, 2, 5);
        c.fillRect(15, headY + 2, 2, 2);
        break;

      case 'dad_short':
        c.fillRect(6, headY, 12, 4);
        c.fillRect(6, headY + 4, 2, 2);
        c.fillRect(16, headY + 4, 2, 2);
        c.fillStyle = s.hairHighlight;
        c.fillRect(8, headY + 1, 5, 1);
        break;

      case 'marge_bun':
        // Retro diner beehive bun
        c.fillRect(8, headY - 2, 8, 3);
        c.fillRect(6, headY + 1, 12, 4);
        c.fillRect(5, headY + 3, 2, 3);
        c.fillRect(17, headY + 3, 2, 3);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(8, headY, 8, 1); // waitress headband
        break;

      case 'travis_slick':
        c.fillRect(6, headY, 12, 4);
        c.fillRect(7, headY - 1, 10, 2);
        c.fillStyle = s.hairHighlight;
        c.fillRect(9, headY, 6, 1);
        break;

      case 'gabe_beanie':
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(6, headY - 1, 12, 5);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(5, headY + 3, 14, 2);
        break;

      case 'toby_cap':
        // Kid red baseball cap
        c.fillStyle = P.ACCENT_DANGER;
        c.fillRect(6, headY, 12, 4);
        c.fillRect(5, headY + 3, 14, 2);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(10, headY + 1, 4, 2);
        break;

      case 'eli_phones':
        c.fillRect(6, headY + 1, 12, 4);
        c.fillRect(6, headY + 4, 3, 2);
        c.fillRect(15, headY + 4, 3, 2);
        // Over-ear 1995 Walkman headphones with cyan cups!
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(6, headY - 1, 12, 1);
        c.fillStyle = P.ACCENT_COOL;
        c.fillRect(4, headY + 4, 2, 5);
        c.fillRect(18, headY + 4, 2, 5);
        break;
    }
  }

  private paintOutfitFront(
    c: CanvasRenderingContext2D,
    s: HumanSpec,
    tx: number,
    torsoY: number,
    pose: PoseKey
  ): void {
    const tw = s.torsoW;
    const th = s.torsoH;
    const lArmY = torsoY + (pose === 'stepL' ? 2 : pose === 'stepR' ? 0 : 1);
    const rArmY = torsoY + (pose === 'stepR' ? 2 : pose === 'stepL' ? 0 : 1);

    const drawSleeves = (sleeveColor: string) => {
      c.fillStyle = sleeveColor;
      c.fillRect(tx - 2, lArmY, 2, th - 2);
      c.fillRect(tx + tw, rArmY, 2, th - 2);
      c.fillStyle = SKIN;
      c.fillRect(tx - 2, lArmY + th - 3, 2, 2);
      c.fillRect(tx + tw, rArmY + th - 3, 2, 2);
    };

    switch (s.outfitKind) {
      case 'sam_leather':
        // Oversized dark leather jacket with amber collar & vertical zipper!
        c.fillStyle = P.FLOOR_MID;
        c.fillRect(tx - 1, torsoY, tw + 2, th);
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx, torsoY + 1, tw, th - 2);
        // Distinct amber collar + center zipper trim
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(tx + 2, torsoY, tw - 4, 2);
        c.fillRect(tx + Math.floor(tw / 2) - 1, torsoY + 2, 2, th - 2);
        // Subtle off-white tee peek at neck
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + Math.floor(tw / 2) - 1, torsoY, 2, 1);
        drawSleeves(P.FLOOR_MID);
        break;

      case 'danny_flannel':
        // Open dark flannel jacket over lighter off-white tee!
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx, torsoY, tw, th);
        // Crisp lighter tee down center
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 3, torsoY, tw - 6, th);
        // Subtle plaid pockets on open flannel panels
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx + 1, torsoY + 2, 2, 3);
        c.fillRect(tx + tw - 3, torsoY + 2, 2, 3);
        // Amber guitar pick lanyard/collar accent
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(tx + 5, torsoY + 2, 2, 2);
        drawSleeves(P.ARCH_DARK);
        break;

      case 'mom_apron':
        // Light cozy sweater + crisp off-white kitchen apron!
        c.fillStyle = CLOTH_LIGHT;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 2, torsoY + 2, tw - 4, th - 2);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx + 1, torsoY + 5, tw - 2, 1); // apron waist tie
        drawSleeves(CLOTH_LIGHT);
        break;

      case 'maya_autumn':
        // Cozy autumn jacket + diagonal crossbody messenger bag strap & hip pouch!
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(tx + 1, torsoY, tw - 2, 2); // cozy scarf
        // Diagonal messenger bag strap
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(tx + 1, torsoY + 2, 2, 2);
        c.fillRect(tx + 3, torsoY + 4, 2, 2);
        c.fillRect(tx + 5, torsoY + 6, 2, 2);
        // Sketchbook messenger satchel at right hip
        c.fillStyle = P.ACCENT_WARM_DARK;
        c.fillRect(tx + tw - 2, torsoY + 5, 4, 5);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(tx + tw - 1, torsoY + 6, 2, 2);
        drawSleeves(P.ARCH_MID);
        break;

      case 'vesper_punk':
        // Dark leather punk vest with bright cyan lapels & trim!
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 3, torsoY + 1, tw - 6, th - 2);
        c.fillStyle = P.ACCENT_COOL;
        c.fillRect(tx + 1, torsoY, 2, 5);
        c.fillRect(tx + tw - 3, torsoY, 2, 5);
        c.fillRect(tx, torsoY + th - 2, tw, 1);
        drawSleeves(P.FLOOR_MID);
        break;

      case 'dad_shirt':
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 4, torsoY, 4, 2);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx + 1, torsoY + 3, 3, 3);
        c.fillRect(tx + tw - 4, torsoY + 3, 3, 3);
        drawSleeves(P.ARCH_DARK);
        break;

      case 'marge_diner':
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 1, torsoY + 2, tw - 2, th - 2);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(tx + 2, torsoY + 3, 3, 2); // name badge
        drawSleeves(P.ARCH_DARK);
        break;

      case 'travis_varsity':
        // Letterman jacket: dark body, bright white sleeves, crimson stripe
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.ACCENT_DANGER;
        c.fillRect(tx, torsoY + th - 2, tw, 2);
        c.fillRect(tx + 2, torsoY + 2, 3, 3); // varsity letter patch
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx + 5, torsoY, 2, th - 2);
        drawSleeves(P.HIGHLIGHT);
        break;

      case 'gabe_parka':
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx + 5, torsoY, 2, th);
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(tx + 1, torsoY, tw - 2, 2);
        drawSleeves(P.ARCH_MID);
        break;

      case 'toby_tee':
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(tx, torsoY, tw, th);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(tx, torsoY + 2, tw, 2);
        c.fillRect(tx, torsoY + 6, tw, 1);
        drawSleeves(P.HIGHLIGHT);
        break;

      case 'eli_hoodie':
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(tx - 1, torsoY, tw + 2, th);
        c.fillStyle = P.FLOOR_LIGHT;
        c.fillRect(tx + 2, torsoY + 4, tw - 4, 3); // hoodie pocket
        c.fillStyle = P.ACCENT_COOL;
        c.fillRect(tx + 4, torsoY + 1, 1, 3);
        c.fillRect(tx + tw - 5, torsoY + 1, 1, 3);
        drawSleeves(P.ARCH_DARK);
        break;
    }
  }

  // ============================================================================
  // HUMAN BACK PROFILE (UP) — FULL BACK HAIR, CAP STRAP, BACKPACK/JACKET
  // ============================================================================

  private paintHumanBack(c: CanvasRenderingContext2D, s: HumanSpec, pose: PoseKey): void {
    const stepBob = pose === 'stepL' || pose === 'stepR' ? -1 : 0;
    const breathY = pose === 'idle1' ? 1 : 0;
    const headY = s.headTopY + stepBob;
    const torsoY = headY + 11 + breathY;
    const legY = torsoY + s.torsoH - breathY;
    const tx = Math.floor((SPRITE_W - s.torsoW) / 2);

    // Full back of head/hair (no eyes/face!)
    c.fillStyle = s.hairColor;
    c.fillRect(6, headY, 12, 10);
    c.fillRect(5, headY + 2, 14, 7);

    if (s.hairKind === 'sam_messy') {
      c.fillRect(5, headY + 8, 3, 2);
      c.fillRect(10, headY + 8, 4, 2);
      c.fillRect(16, headY + 8, 3, 2);
      c.fillStyle = s.hairHighlight;
      c.fillRect(8, headY + 2, 6, 1);
    } else if (s.hairKind === 'danny_cap') {
      // Baseball cap crown + back plastic strap opening + cap brim peaking at edges
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(6, headY, 12, 6);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, headY + 1, 10, 3);
      // Cap back snapback cutout showing hair
      c.fillStyle = s.hairColor;
      c.fillRect(9, headY + 5, 6, 4);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(9, headY + 5, 6, 1); // snapback strap
    } else if (s.hairKind === 'mom_long' || s.hairKind === 'maya_wavy') {
      // Flowing shoulder-length back hair down onto upper back
      c.fillRect(5, headY + 4, 14, 10);
      if (s.hairKind === 'maya_wavy') {
        c.fillRect(4, headY + 9, 16, 4);
      }
      c.fillStyle = s.hairHighlight;
      c.fillRect(8, headY + 3, 2, 7);
      c.fillRect(14, headY + 3, 2, 7);
    } else if (s.hairKind === 'vesper_spiky') {
      c.fillRect(5, headY - 1, 3, 3);
      c.fillRect(9, headY - 2, 3, 4);
      c.fillRect(13, headY - 2, 3, 4);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(10, headY, 3, 6);
    } else if (s.hairKind === 'marge_bun') {
      c.fillRect(8, headY - 2, 8, 4);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(7, headY + 2, 10, 1);
    } else if (s.hairKind === 'toby_cap') {
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(6, headY, 12, 6);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(9, headY + 5, 6, 1);
    } else if (s.hairKind === 'gabe_beanie') {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(6, headY - 1, 12, 6);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(5, headY + 4, 14, 2);
    } else if (s.hairKind === 'eli_phones') {
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(6, headY - 1, 12, 1);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(4, headY + 4, 2, 5);
      c.fillRect(18, headY + 4, 2, 5);
    }

    // Back torso + jacket/pack details
    const torsoBase =
      s.outfitKind === 'sam_leather'
        ? P.FLOOR_MID
        : s.outfitKind === 'mom_apron'
          ? CLOTH_LIGHT
          : s.outfitKind === 'toby_tee'
            ? P.HIGHLIGHT
            : s.outfitKind === 'maya_autumn' || s.outfitKind === 'travis_varsity' || s.outfitKind === 'gabe_parka'
              ? P.ARCH_MID
              : P.ARCH_DARK;
    c.fillStyle = torsoBase;
    c.fillRect(tx, torsoY, s.torsoW, s.torsoH);

    if (s.outfitKind === 'sam_leather') {
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(tx + 2, torsoY, s.torsoW - 4, 2); // amber collar
      // Sam's cassette backpack on back
      c.fillStyle = P.ARCH_MID;
      c.fillRect(tx + 1, torsoY + 2, s.torsoW - 2, 6);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(tx + 3, torsoY + 3, s.torsoW - 6, 1);
    } else if (s.outfitKind === 'danny_flannel') {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(tx + 1, torsoY + 2, s.torsoW - 2, 1);
      c.fillRect(tx + 1, torsoY + 6, s.torsoW - 2, 1);
    } else if (s.outfitKind === 'mom_apron') {
      // Apron bow tied neatly in back
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(tx + 2, torsoY + 5, s.torsoW - 4, 2);
      c.fillRect(tx + 4, torsoY + 7, 2, 2);
    } else if (s.outfitKind === 'maya_autumn') {
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(tx + 2, torsoY + 2, s.torsoW - 4, 6);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(tx + 3, torsoY + 3, s.torsoW - 6, 2);
    } else if (s.outfitKind === 'vesper_punk') {
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(tx + 2, torsoY + 2, s.torsoW - 4, 2);
      c.fillRect(tx + 3, torsoY + 5, s.torsoW - 6, 1);
    } else if (s.outfitKind === 'travis_varsity') {
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(tx, torsoY + s.torsoH - 2, s.torsoW, 2);
    }

    // Back swinging arms
    const lArmY = torsoY + (pose === 'stepL' ? 0 : pose === 'stepR' ? 2 : 1);
    const rArmY = torsoY + (pose === 'stepR' ? 0 : pose === 'stepL' ? 2 : 1);
    c.fillStyle = s.outfitKind === 'travis_varsity' ? P.HIGHLIGHT : torsoBase;
    c.fillRect(tx - 2, lArmY, 2, s.torsoH - 2);
    c.fillRect(tx + s.torsoW, rArmY, 2, s.torsoH - 2);

    // Back alternating legs & heels
    const leftLegH = pose === 'stepL' ? s.legH - 2 : pose === 'stepR' ? s.legH + 1 : s.legH;
    const rightLegH = pose === 'stepR' ? s.legH - 2 : pose === 'stepL' ? s.legH + 1 : s.legH;
    const lx = tx + 1;
    const rx = tx + s.torsoW - 4;
    c.fillStyle = s.pantsColor;
    c.fillRect(lx, legY, 3, Math.max(2, leftLegH));
    c.fillRect(rx, legY, 3, Math.max(2, rightLegH));
    c.fillStyle = s.shoesColor;
    c.fillRect(lx, legY + Math.max(2, leftLegH), 3, 2);
    c.fillRect(rx, legY + Math.max(2, rightLegH), 3, 2);
  }

  // ============================================================================
  // HUMAN SIDE PROFILE (LEFT — MIRRORED EXACTLY FOR RIGHT)
  // ============================================================================

  private paintHumanSideLeft(c: CanvasRenderingContext2D, s: HumanSpec, pose: PoseKey): void {
    const stepBob = pose === 'stepL' || pose === 'stepR' ? -1 : 0;
    const breathY = pose === 'idle1' ? 1 : 0;
    const headY = s.headTopY + stepBob;
    const faceY = headY + 4;
    const torsoY = headY + 11 + breathY;
    const legY = torsoY + s.torsoH - breathY;

    // 1. Back leg behind torso during stride
    if (pose === 'stepL') {
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(12, legY, 3, s.legH);
      c.fillStyle = s.shoesColor;
      c.fillRect(12, legY + s.legH, 4, 2);
    } else if (pose === 'stepR') {
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(7, legY, 3, s.legH);
      c.fillStyle = s.shoesColor;
      c.fillRect(5, legY + s.legH, 4, 2);
    }

    // 2. Side Profile Head & Face (facing LEFT)
    c.fillStyle = SKIN;
    c.fillRect(7, faceY, 7, 7);
    c.fillRect(6, faceY + 2, 1, 3); // crisp side-profile nose
    c.fillStyle = SKIN_SHADE;
    c.fillRect(7, faceY + 6, 7, 1);

    // Expressive profile eye (or blink)
    if (pose === 'blink') {
      c.fillStyle = P.VOID;
      c.fillRect(8, faceY + 4, 2, 1);
    } else {
      c.fillStyle = P.VOID;
      c.fillRect(8, faceY + 3, 2, 2);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(8, faceY + 3, 1, 1);
    }

    // 3. Signature Side Hair / Cap Brim (facing LEFT)
    c.fillStyle = s.hairColor;
    if (s.hairKind === 'sam_messy') {
      c.fillRect(7, headY, 10, 5);
      c.fillRect(11, headY + 4, 6, 6);
      c.fillRect(6, headY + 2, 4, 3); // messy forward bangs over brow
      c.fillStyle = s.hairHighlight;
      c.fillRect(9, headY + 1, 5, 1);
    } else if (s.hairKind === 'danny_cap') {
      // Unmistakable forward-pointing baseball cap bill!
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(7, headY, 10, 5);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(8, headY + 1, 8, 2);
      c.fillStyle = P.VOID;
      c.fillRect(3, headY + 4, 13, 2); // prominent left-pointing cap brim
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(4, headY + 4, 11, 1);
      // Hair peeking at back of cap
      c.fillStyle = s.hairColor;
      c.fillRect(13, headY + 5, 4, 4);
    } else if (s.hairKind === 'mom_long' || s.hairKind === 'maya_wavy') {
      c.fillRect(7, headY, 10, 5);
      c.fillRect(11, headY + 4, 7, 10);
      if (s.hairKind === 'maya_wavy') {
        c.fillRect(13, headY + 10, 6, 4);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(10, headY + 3, 2, 2);
      }
      c.fillStyle = s.hairHighlight;
      c.fillRect(13, headY + 5, 2, 6);
    } else if (s.hairKind === 'vesper_spiky') {
      c.fillRect(7, headY + 1, 10, 4);
      c.fillRect(6, headY - 1, 3, 3);
      c.fillRect(10, headY - 2, 3, 4);
      c.fillRect(14, headY - 1, 3, 4);
      c.fillRect(12, headY + 4, 5, 5);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(9, headY - 1, 2, 5);
    } else if (s.hairKind === 'toby_cap') {
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(7, headY, 10, 4);
      c.fillRect(3, headY + 3, 13, 2); // red forward cap bill
      c.fillStyle = s.hairColor;
      c.fillRect(13, headY + 5, 4, 3);
    } else if (s.hairKind === 'marge_bun') {
      c.fillRect(7, headY + 1, 10, 4);
      c.fillRect(14, headY - 1, 5, 5); // rear bun
      c.fillRect(12, headY + 4, 5, 5);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(8, headY + 1, 8, 1);
    } else if (s.hairKind === 'gabe_beanie') {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(7, headY - 1, 10, 5);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(6, headY + 3, 11, 2);
    } else if (s.hairKind === 'eli_phones') {
      c.fillRect(7, headY + 1, 10, 4);
      c.fillRect(12, headY + 4, 5, 4);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(11, headY + 4, 3, 5); // side headphone cup
    } else {
      c.fillRect(7, headY, 10, 4);
      c.fillRect(12, headY + 4, 5, 5);
    }

    // 4. Side Torso + Backpack / Bag / Jacket Details
    const torsoBase =
      s.outfitKind === 'sam_leather'
        ? P.FLOOR_MID
        : s.outfitKind === 'mom_apron'
          ? CLOTH_LIGHT
          : s.outfitKind === 'toby_tee'
            ? P.HIGHLIGHT
            : s.outfitKind === 'maya_autumn' || s.outfitKind === 'travis_varsity' || s.outfitKind === 'gabe_parka'
              ? P.ARCH_MID
              : P.ARCH_DARK;

    // Backpack sticking off back (right edge when facing left)
    if (s.outfitKind === 'sam_leather') {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(15, torsoY + 1, 3, 6);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(16, torsoY + 2, 1, 2);
    }

    c.fillStyle = torsoBase;
    c.fillRect(8, torsoY, 8, s.torsoH);

    if (s.outfitKind === 'sam_leather') {
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(8, torsoY, 3, 2); // amber collar
      c.fillRect(8, torsoY + 2, 1, s.torsoH - 2); // amber zipper edge
    } else if (s.outfitKind === 'danny_flannel') {
      // Lighter off-white tee peeking at front edge under open flannel
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(8, torsoY, 2, s.torsoH);
    } else if (s.outfitKind === 'mom_apron' || s.outfitKind === 'marge_diner') {
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(8, torsoY + 2, 4, s.torsoH - 2);
    } else if (s.outfitKind === 'maya_autumn') {
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(8, torsoY, 7, 2);
      // Messenger satchel hanging cleanly at hip
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(10, torsoY + 5, 5, 5);
    } else if (s.outfitKind === 'vesper_punk') {
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(8, torsoY, 2, 5);
      c.fillRect(8, torsoY + s.torsoH - 2, 8, 1);
    } else if (s.outfitKind === 'travis_varsity') {
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(8, torsoY + s.torsoH - 2, 8, 2);
    }

    // 5. Front Leg & Shoe
    if (pose === 'stepL') {
      c.fillStyle = s.pantsColor;
      c.fillRect(8, legY, 3, s.legH);
      c.fillStyle = s.shoesColor;
      c.fillRect(5, legY + s.legH, 5, 2);
    } else if (pose === 'stepR') {
      c.fillStyle = s.pantsColor;
      c.fillRect(12, legY, 3, s.legH);
      c.fillStyle = s.shoesColor;
      c.fillRect(11, legY + s.legH, 5, 2);
    } else {
      c.fillStyle = s.pantsColor;
      c.fillRect(9, legY, 5, s.legH);
      c.fillStyle = s.shoesColor;
      c.fillRect(8, legY + s.legH, 6, 2);
    }

    // 6. Swinging Side Arm
    const armX = pose === 'stepL' ? 12 : pose === 'stepR' ? 8 : 10;
    c.fillStyle = s.outfitKind === 'travis_varsity' ? P.HIGHLIGHT : torsoBase;
    c.fillRect(armX, torsoY + 1, 3, s.torsoH - 2);
    c.fillStyle = SKIN;
    c.fillRect(armX, torsoY + s.torsoH - 1, 3, 2);
  }

  /**
   * Draw a crisp 24x32 EarthBound/Undertale-proportion character with oval ground shadow.
   */
  public drawCharacter(
    ctx: CanvasRenderingContext2D,
    charId: CharacterId,
    state: CharacterAnimState,
    footX: number,
    footY: number
  ): void {
    const ix = Math.round(footX);
    const iy = Math.round(footY);

    // Soft dark oval ground shadow under feet
    ctx.save();
    ctx.fillStyle = 'rgba(6, 6, 8, 0.54)';
    ctx.beginPath();
    ctx.ellipse(ix, iy - 1, 7, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    let pose: PoseKey = 'idle0';
    if (state.moving) {
      if (state.walkFrame === 1) pose = 'stepL';
      else if (state.walkFrame === 3) pose = 'stepR';
      else pose = 'idle0';
    } else {
      const blinkCycle = state.idleTimer % 3.8;
      if (state.facing !== 'up' && blinkCycle > 3.64) {
        pose = 'blink';
      } else {
        pose = Math.floor(state.idleTimer * 1.1) % 2 === 1 ? 'idle1' : 'idle0';
      }
    }

    const frame = this.getFrameCanvas(charId, state.facing, pose);
    ctx.drawImage(frame, ix - Math.floor(SPRITE_W / 2), iy - SPRITE_H + 1);
  }

  /**
   * Draw a crisp pixel cutscene emote bubble (`!`, `?`, `...`, `♪`, walkie-static)
   * with a snappy 150ms vertical pop bounce above the speaker's head.
   */
  public drawEmoteBubble(
    ctx: CanvasRenderingContext2D,
    type: EmoteType,
    headCenterX: number,
    headTopY: number,
    ageSec: number
  ): void {
    let bounceOffset = 0;
    if (ageSec < 0.15) {
      const t = ageSec / 0.15;
      bounceOffset = Math.round(Math.sin(t * Math.PI) * -5);
    }

    const bw = 13;
    const bh = 11;
    const x = Math.round(headCenterX - bw / 2);
    const y = Math.round(headTopY - bh - 3 + bounceOffset);

    ctx.fillStyle = P.VOID;
    ctx.fillRect(x, y - 1, bw, bh + 2);
    ctx.fillRect(x - 1, y, bw + 2, bh);
    ctx.fillRect(x + 5, y + bh + 1, 3, 2);
    ctx.fillRect(x + 6, y + bh + 3, 1, 1);

    ctx.fillStyle = P.HIGHLIGHT;
    ctx.fillRect(x, y, bw, bh);
    ctx.fillRect(x + 6, y + bh, 1, 2);

    if (type === '!') {
      ctx.fillStyle = P.ACCENT_DANGER;
      ctx.fillRect(x + 6, y + 2, 2, 5);
      ctx.fillRect(x + 6, y + 8, 2, 2);
    } else if (type === '?') {
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(x + 4, y + 2, 5, 1);
      ctx.fillRect(x + 8, y + 3, 1, 2);
      ctx.fillRect(x + 6, y + 5, 2, 1);
      ctx.fillRect(x + 6, y + 6, 1, 1);
      ctx.fillRect(x + 6, y + 8, 1, 2);
    } else if (type === '...') {
      const pulseDot = Math.floor(ageSec * 4) % 3;
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === pulseDot ? P.ACCENT_WARM : P.VOID;
        ctx.fillRect(x + 3 + i * 3, y + 5, 2, 2);
      }
    } else if (type === 'note') {
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(x + 6, y + 2, 1, 6);
      ctx.fillRect(x + 7, y + 2, 3, 2);
      ctx.fillRect(x + 4, y + 6, 3, 3);
    } else if (type === 'static') {
      const alt = Math.floor(ageSec * 6) % 2 === 0;
      ctx.fillStyle = alt ? P.ACCENT_COOL : P.ARCH_DARK;
      ctx.fillRect(x + 2, y + 5, 2, 1);
      ctx.fillRect(x + 4, y + 3, 1, 3);
      ctx.fillRect(x + 5, y + 2, 1, 7);
      ctx.fillRect(x + 6, y + 5, 1, 3);
      ctx.fillRect(x + 7, y + 3, 1, 4);
      ctx.fillRect(x + 8, y + 5, 3, 1);
    }
  }
}
