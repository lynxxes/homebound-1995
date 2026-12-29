/**
 * Moody Dark 64x64 Procedural 1-Bit Architectural Textures (`src/render/SmtTextures.ts`)
 *
 * Design Rule (Zero Checkerboards!):
 *   - 75%+ of every wall tile is calm, dark matte tones (#080A0D - #1B2028)
 *   - Sparse, razor-thin 1px off-white ink (#F2F0E6) linework for architectural silhouettes
 *   - Restrained practical light pools ONLY: Amber (#DF8A2E), Cyan (#36B5CC), Red (#D63333)
 *   - Character portraits and 1-bit Signal monsters pop cleanly against the moody backdrop!
 */

export const TEX_SIZE = 64;

export const enum TileTex {
  Empty = 0,
  // Mercer House Interior
  Wallpaper = 1,
  RainWindow = 2,
  CrtTv = 3,
  AmberLampWall = 4,
  WoodDoor = 5,
  Staircase = 6,
  KitchenCabinet = 7,
  Fridge = 8,
  PosterWall = 9,
  // Outdoors, Creek & The Drift
  ChainLink = 10,
  PineWoods = 11,
  ConcreteWall = 12,
  CulvertArch = 13,
  BusShelterGlass = 14,
  CampLanternWall = 15,
  ServiceCanopy = 16,
  PayphoneWall = 17,
  PowerPylon = 18,
  VoltageConduit = 19,
  CassetteLocker = 20,
  BossBulkhead = 21,
  FloodedHouse = 22,
  SchoolBrick = 23,
  ExitGate = 24,
}

type RGB = readonly [number, number, number];

const VOID: RGB = [6, 6, 8];
const DARK_0: RGB = [10, 12, 16];
const DARK_1: RGB = [16, 19, 25];
const DARK_2: RGB = [24, 29, 38];
const DARK_3: RGB = [38, 44, 56];
const LINE_DIM: RGB = [96, 102, 114];
const LINE_MID: RGB = [156, 160, 166];
const INK: RGB = [242, 240, 230];
const CYAN: RGB = [54, 181, 204];
const CYAN_DIM: RGB = [22, 72, 86];
const AMBER: RGB = [223, 138, 46];
const AMBER_DIM: RGB = [88, 52, 20];
const RED: RGB = [214, 51, 51];

export const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

function bayerLit(x: number, y: number, level: number): boolean {
  return level * 16 > BAYER_4X4[y & 3]![x & 3]!;
}

function makeTex(paint: (x: number, y: number) => RGB): ImageData {
  const data = new ImageData(TEX_SIZE, TEX_SIZE);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const [r, g, b] = paint(x, y);
      const idx = (y * TEX_SIZE + x) * 4;
      data.data[idx] = r;
      data.data[idx + 1] = g;
      data.data[idx + 2] = b;
      data.data[idx + 3] = 255;
    }
  }
  return data;
}

function hash2d(x: number, y: number): number {
  let n = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  n = (n ^ (n >>> 13)) * 1274126177;
  return (n ^ (n >>> 16)) & 255;
}

export function bakeSmtTextureBank(): Map<number, ImageData> {
  const bank = new Map<number, ImageData>();

  // 1: Mercer House Moody Dark Matte Wallpaper + Subtle 1px Vertical Pinstripes + Crisp Molding/Baseboard
  bank.set(
    TileTex.Wallpaper,
    makeTex((x, y) => {
      // Crown molding (y 0..4)
      if (y === 0 || y === 4) return VOID;
      if (y === 2) return LINE_MID;
      if (y <= 4) return DARK_2;
      // Wood baseboard (y 53..63)
      if (y >= 53) {
        if (y === 53) return INK;
        if (y === 54 || y === 63) return VOID;
        if (y === 57) return DARK_3;
        return DARK_1;
      }
      // Subtle dark vertical wallpaper pinstripes (zero noisy checkerboard!)
      if (x % 8 === 0) return DARK_2;
      if (x % 16 === 4 && y % 12 === 6) return DARK_3;
      return DARK_1;
    })
  );

  // 2: Rain-Streaked Window (Dark frame, crisp 1px white sill/mullions, stormy moonlit night pane)
  bank.set(
    TileTex.RainWindow,
    makeTex((x, y) => {
      // Wall around window
      const inFrame = x >= 8 && x <= 55 && y >= 7 && y <= 49;
      if (!inFrame) {
        if (y === 2) return LINE_MID;
        if (y === 53) return INK;
        if (y > 53) return DARK_1;
        return x % 8 === 0 ? DARK_2 : DARK_1;
      }
      // Window casing trim & jutting sill
      const onOuter = x === 8 || x === 55 || y === 7 || y === 49;
      const inCasing = x <= 11 || x >= 52 || y <= 10 || y >= 46;
      if (onOuter) return INK;
      if (y === 47 || y === 48) return LINE_MID; // crisp moonlit windowsill
      if (inCasing) return DARK_2;
      // Thin 1px window mullions
      if (x === 31 || y === 28) return LINE_MID;
      if (x === 32 || y === 29) return VOID;
      // Stormy midnight glass with soft moonlit upper edge & delicate diagonal 1px rain streaks
      const streak = (x * 2 + y) % 13 === 0 && hash2d(x >> 2, y >> 2) > 135;
      if (streak) return y < 28 ? INK : CYAN;
      if (y < 18 && bayerLit(x, y, 0.14)) return DARK_2;
      return VOID;
    })
  );

  // 3: Zenith Channel-3 CRT TV on Dark Console (Soft Radial Cyan Glow Pool!)
  bank.set(
    TileTex.CrtTv,
    makeTex((x, y) => {
      // Soft radial cyan glow spilling across dark wall behind TV
      const gdx = x - 30;
      const gdy = y - 32;
      const gd = Math.sqrt(gdx * gdx + gdy * gdy);

      // Rabbit-ear V-antenna (y 5..15)
      if (y >= 5 && y <= 15 && (x === 20 + (15 - y) || x === 42 - (15 - y))) return LINE_MID;

      // Dark wood TV cabinet (x 10..53, y 16..46)
      if (x >= 10 && x <= 53 && y >= 16 && y <= 46) {
        if (x === 10 || x === 53 || y === 16 || y === 46) return INK;
        if (x === 11 || x === 52 || y === 17 || y === 45) return VOID;
        // Glowing Cyan CRT glass tube (x 14..42, y 20..42)
        if (x >= 14 && x <= 42 && y >= 20 && y <= 42) {
          if (x === 14 || x === 42 || y === 20 || y === 42) return VOID;
          if (y % 2 === 0) return CYAN;
          return hash2d(x, y) > 155 ? INK : CYAN_DIM;
        }
        // Rotary channel dials & speaker vents on right bezel
        if (x >= 46 && x <= 49 && (y === 23 || y === 29)) return AMBER;
        if (x >= 45 && x <= 50 && y >= 35 && y <= 41 && y % 2 === 0) return LINE_DIM;
        return DARK_1;
      }

      // Console table underneath (y 47..63)
      if (y === 47) return INK;
      if (y > 47 && x >= 8 && x <= 55) {
        if (x === 11 || x === 52) return LINE_DIM;
        if (y === 53) return DARK_3;
        return DARK_0;
      }

      // Wall with baseboard & subtle radial cyan spill
      if (y === 53) return INK;
      if (y === 2) return LINE_MID;
      if (gd < 31 && bayerLit(x, y, Math.max(0, 0.38 - gd / 34))) return CYAN_DIM;
      return x % 8 === 0 ? DARK_2 : DARK_1;
    })
  );

  // 4: Warm Amber Table Lamp with Soft Radial Light Pool on Dark Wallpaper
  bank.set(
    TileTex.AmberLampWall,
    makeTex((x, y) => {
      const dx = x - 32;
      const dy = y - 27;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Lampshade trapezoid (y 17..31)
      const halfW = 5 + Math.floor((y - 17) * 0.42);
      if (y >= 17 && y <= 31 && Math.abs(x - 32) <= halfW) {
        if (y === 17 || y === 31 || Math.abs(x - 32) === halfW) return INK;
        return y <= 21 ? INK : AMBER;
      }
      // Lamp stem & ceramic base (y 32..43)
      if (y >= 32 && y <= 43 && Math.abs(x - 32) <= (y > 38 ? 3 : 1)) {
        return Math.abs(x - 32) === (y > 38 ? 3 : 1) ? LINE_MID : DARK_2;
      }
      // Side table (y 44..63, x 18..46)
      if (y >= 44 && x >= 18 && x <= 46) {
        if (y === 44) return INK;
        if (y <= 47) return DARK_2;
        if (x === 20 || x === 44) return DARK_3;
      }

      if (y === 2) return LINE_MID;
      if (y === 53) return INK;
      if (y > 53) return DARK_0;

      // Soft radial warm amber light falloff
      if (dist < 28 && bayerLit(x, y, Math.max(0, 0.56 - dist / 28))) {
        return dist < 16 ? AMBER : AMBER_DIM;
      }
      return x % 8 === 0 ? DARK_2 : DARK_1;
    })
  );

  // 5: Dark Paneled Wooden Interior Door with Crisp 1px Frame & Brass Doorknob
  bank.set(
    TileTex.WoodDoor,
    makeTex((x, y) => {
      // Wall outside frame
      if (x < 9 || x > 54 || y < 5) {
        if (y === 2) return LINE_MID;
        if (y === 53) return INK;
        return x % 8 === 0 ? DARK_2 : DARK_1;
      }
      // Door jamb trim
      if (x === 9 || x === 54 || y === 5) return INK;
      if (x <= 12 || x >= 51 || y <= 8) return DARK_2;
      if (x === 13 || x === 50 || y === 9) return VOID;
      // Recessed door panels
      const upPanel = x >= 18 && x <= 45 && y >= 14 && y <= 30;
      const loPanel = x >= 18 && x <= 45 && y >= 36 && y <= 57;
      if (upPanel || loPanel) {
        if (x === 18 || x === 45 || y === 14 || y === 30 || y === 36 || y === 57) return LINE_DIM;
        return DARK_0;
      }
      // Warm amber brass doorknob
      if (x >= 46 && x <= 48 && y >= 32 && y <= 35) return AMBER;
      return DARK_1;
    })
  );

  // 6: Dark Wood Staircase with Crisp Thin Horizontal Risers (Steps 4 & 9 Amber Accent!)
  bank.set(
    TileTex.Staircase,
    makeTex((x, y) => {
      if (x <= 5 || x >= 58) return x === 5 || x === 58 ? INK : DARK_2;
      if (x === 8 || x === 55) return LINE_DIM; // slender handrail
      const stepIdx = Math.floor(y / 8);
      if (y % 8 === 0) return stepIdx === 3 || stepIdx === 6 ? AMBER : LINE_MID;
      if (y % 8 === 1) return VOID;
      // Dark muted runner down middle
      if (x >= 18 && x <= 45) return DARK_1;
      return DARK_0;
    })
  );

  // 7: Moody Kitchen Cabinets & Subtle Subway Tile Backsplash
  bank.set(
    TileTex.KitchenCabinet,
    makeTex((x, y) => {
      if (y >= 4 && y <= 26) {
        if (y === 4 || y === 26 || x === 1 || x === 31 || x === 32 || x === 62) return LINE_MID;
        if ((x === 28 || x === 35) && y >= 18 && y <= 22) return AMBER;
        return DARK_1;
      }
      if (y >= 27 && y <= 41) {
        if (y % 7 === 0 || (x + ((y / 7) | 0) * 6) % 12 === 0) return DARK_3;
        return DARK_2;
      }
      if (y === 42) return INK; // crisp counter edge
      if (y === 43) return AMBER_DIM;
      if (y === 52 || x === 31) return LINE_DIM;
      return DARK_0;
    })
  );

  // 8: Dark Matte 1995 Admiral Refrigerator with Crisp Outline & Magnets
  bank.set(
    TileTex.Fridge,
    makeTex((x, y) => {
      if (x < 9 || x > 54 || y < 5) return DARK_1;
      if (x === 9 || x === 54 || y === 5 || y === 61) return INK;
      if (y === 24) return VOID; // freezer seal
      if (y === 25) return LINE_MID;
      // Chrome/amber handles
      if ((x === 14 || x === 15) && ((y >= 10 && y <= 20) || (y >= 30 && y <= 44))) return AMBER;
      // Cyan & amber fridge flyers
      if (x >= 28 && x <= 41 && y >= 31 && y <= 40) {
        return x === 28 || x === 41 || y === 31 || y === 40 ? INK : CYAN_DIM;
      }
      if (x >= 24 && x <= 33 && y >= 11 && y <= 17) return AMBER_DIM;
      return DARK_2;
    })
  );

  // 9: Danny's Bedroom Dark Poster Wall
  bank.set(
    TileTex.PosterWall,
    makeTex((x, y) => {
      if (y === 2) return LINE_MID;
      if (y === 53) return INK;
      if (y > 53) return DARK_0;
      const p1 = x >= 8 && x <= 27 && y >= 11 && y <= 36;
      const p2 = x >= 35 && x <= 56 && y >= 14 && y <= 41;
      if (p1) {
        if (x === 8 || x === 27 || y === 11 || y === 36) return LINE_MID;
        if (y === 19 || y === 28) return AMBER;
        return DARK_0;
      }
      if (p2) {
        if (x === 35 || x === 56 || y === 14 || y === 41) return LINE_MID;
        if (Math.abs(x - 45) + Math.abs(y - 27) <= 5) return CYAN_DIM;
        if (Math.abs(x - 45) + Math.abs(y - 27) === 6) return CYAN;
        return DARK_0;
      }
      return x % 8 === 0 ? DARK_2 : DARK_1;
    })
  );

  // 10: THIN 1px Chain-Link Fence Over Midnight Sky (Zero Thick White Blocks!)
  bank.set(
    TileTex.ChainLink,
    makeTex((x, y) => {
      // Concrete curb at base (y 55..63)
      if (y >= 55) {
        if (y === 55) return LINE_MID;
        return DARK_1;
      }
      // Slender steel top pipe rail & vertical fence posts
      if (y === 5 || y === 6) return y === 5 ? INK : DARK_3;
      if (x <= 2 || x >= 61) return x === 2 || x === 61 ? LINE_MID : DARK_2;
      if (y < 5) return VOID;
      // Razor-thin 1px diamond wire mesh (8px pitch -> >80% dark night void!)
      const diagA = (x + y) % 8 === 0;
      const diagB = (x - y + 64) % 8 === 0;
      if (diagA && diagB) return INK; // tiny glint at wire intersections
      if (diagA || diagB) return LINE_DIM;
      return VOID;
    })
  );

  // 11: Dark Moody Autumn Pine Woods Silhouette (Sparse 1px Rim Highlights)
  bank.set(
    TileTex.PineWoods,
    makeTex((x, y) => {
      const trunk1 = x >= 11 && x <= 16 && y >= 32;
      const trunk2 = x >= 44 && x <= 50 && y >= 30;
      if (trunk1 || trunk2) {
        if (x === 11 || x === 44) return LINE_DIM;
        return DARK_1;
      }
      // Layered dark conifer boughs with crisp faint moonlight rim on left edges
      const w1 = ((y % 11) + 4) * 1.1;
      const w2 = (((y + 5) % 12) + 4) * 1.1;
      const inB1 = y >= 6 && y < 44 && Math.abs(x - 14) <= w1;
      const inB2 = y >= 10 && y < 48 && Math.abs(x - 47) <= w2;
      if (inB1 || inB2) {
        const onRim =
          (inB1 && Math.abs(x - (14 - w1)) < 1.2) ||
          (inB2 && Math.abs(x - (47 - w2)) < 1.2);
        if (onRim) return LINE_MID;
        return DARK_0;
      }
      return VOID;
    })
  );

  // 12: Moody Dark Wet Ribbed Concrete Tunnel / Culvert Wall
  bank.set(
    TileTex.ConcreteWall,
    makeTex((x, y) => {
      // Concrete arch pilaster ribs on edges
      if (x <= 4 || x >= 59) {
        if (x === 4 || x === 59) return LINE_MID;
        return DARK_2;
      }
      // Overhead twin utility conduit pipes
      if (y === 5 || y === 9) return LINE_DIM;
      // Formwork seams & rivet dots
      if (y === 0 || y === 31 || y === 63) return VOID;
      if (y === 1 || y === 32) return LINE_DIM;
      if ((x === 9 || x === 54) && (y === 14 || y === 24 || y === 44 || y === 54)) return LINE_MID;
      // Subtle damp water stains
      if ((x === 17 || x === 45) && y > 16) return DARK_0;
      return hash2d(x >> 2, y >> 2) > 210 ? DARK_2 : DARK_1;
    })
  );

  // 13: Concrete Storm Culvert Arch Mouth (Dark Tunnel + Cyan Static Runoff)
  bank.set(
    TileTex.CulvertArch,
    makeTex((x, y) => {
      const dx = x - 32;
      const dy = y - 38;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 22 && y >= 16) {
        if (dist > 20.5) return INK;
        if (y >= 49) return (x + y) % 5 === 0 ? CYAN : DARK_0;
        return (x ^ y) % 15 === 0 ? CYAN_DIM : VOID;
      }
      if (y === 8 || y === 58) return LINE_MID;
      return DARK_1;
    })
  );

  // 14: Bus Stop Shelter Cracked Glass with Soft Amber Reflection
  bank.set(
    TileTex.BusShelterGlass,
    makeTex((x, y) => {
      if (x <= 3 || x >= 60 || y <= 3 || y >= 60) {
        if (x === 3 || x === 60 || y === 3 || y === 60) return INK;
        return DARK_2;
      }
      // Fine spiderweb glass crack
      if ((x === y && x >= 10 && x <= 26) || (x + y === 36 && x >= 12 && x <= 24)) return LINE_MID;
      if ((x * 2 + y) % 21 === 0) return AMBER_DIM;
      if ((x + y * 3) % 27 === 0) return CYAN_DIM;
      return DARK_0;
    })
  );

  // 15: Safe-Zone Camp Lantern Alcove (Warm Glowing Amber Lantern in Dark Shelter)
  bank.set(
    TileTex.CampLanternWall,
    makeTex((x, y) => {
      if (x <= 3 || x >= 60 || y <= 3 || y >= 60) return x === 3 || x === 60 ? INK : DARK_2;
      const inGlass = x >= 25 && x <= 39 && y >= 26 && y <= 44;
      if (x >= 23 && x <= 41 && (y === 25 || y === 45)) return INK;
      if (inGlass) {
        if (x === 25 || x === 39) return INK;
        if (x >= 30 && x <= 34 && y >= 32 && y <= 38) return INK;
        return AMBER;
      }
      const dx = x - 32;
      const dy = y - 35;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 26 && bayerLit(x, y, Math.max(0, 0.72 - d / 26))) {
        return d < 15 ? AMBER : AMBER_DIM;
      }
      return DARK_0;
    })
  );

  // 16: Flooded Service Station Canopy & Dark Corrugated Shutter
  bank.set(
    TileTex.ServiceCanopy,
    makeTex((x, y) => {
      if (y >= 4 && y <= 14) {
        if (y === 4 || y === 14) return INK;
        return y >= 8 && y <= 10 ? AMBER : DARK_1;
      }
      if (y >= 20 && y <= 58 && x >= 8 && x <= 55) {
        if (x === 8 || x === 55 || y === 20 || y === 58) return LINE_MID;
        return y % 5 === 0 ? DARK_3 : DARK_0;
      }
      return DARK_1;
    })
  );

  // 17: Wet Roadside Payphone Booth (Glowing Cyan Keypad & Warm Amber Sign)
  bank.set(
    TileTex.PayphoneWall,
    makeTex((x, y) => {
      if (x < 12 || x > 51) return DARK_0;
      if (x === 12 || x === 51 || y === 4 || y === 60) return INK;
      if (y >= 6 && y <= 12) return y === 9 ? INK : AMBER;
      if (x >= 20 && x <= 43 && y >= 20 && y <= 44) {
        if (x === 20 || x === 43 || y === 20 || y === 44) return LINE_MID;
        if (x >= 30 && x <= 39 && y >= 28 && y <= 37) return CYAN;
        if (x >= 23 && x <= 26 && y >= 24 && y <= 40) return INK;
        return DARK_1;
      }
      return DARK_1;
    })
  );

  // 18: Dark Utility Pole with Glowing Warm Amber Streetlamp Cone
  bank.set(
    TileTex.PowerPylon,
    makeTex((x, y) => {
      // Timber pole & crossarm
      if (x >= 29 && x <= 34) return x === 29 || x === 34 ? LINE_MID : DARK_1;
      if (y >= 9 && y <= 12 && x >= 14 && x <= 50) return y === 10 ? LINE_MID : DARK_2;
      // Streetlamp arm extending right
      if (y === 18 && x >= 35 && x <= 49) return LINE_MID;
      if (y >= 19 && y <= 21 && x >= 45 && x <= 51) return AMBER;
      // Soft dithered warm amber streetlamp cone
      const dx = x - 48;
      const dy = y - 22;
      if (dy > 0 && Math.abs(dx) < dy * 0.62 && dy < 32) {
        if (bayerLit(x, y, Math.max(0, 0.52 - dy / 34))) {
          return dy < 12 ? AMBER : AMBER_DIM;
        }
      }
      if (y === 8 && (x === 18 || x === 46)) return CYAN;
      return VOID;
    })
  );

  // 19: High-Voltage Sparking Cyan Conduit Wall
  bank.set(
    TileTex.VoltageConduit,
    makeTex((x, y) => {
      if (x === 0 || x === 63 || y === 0 || y === 63) return VOID;
      if (x === 2 || x === 61 || y === 2 || y === 61) return LINE_DIM;
      if ((x >= 26 && x <= 28) || (x >= 35 && x <= 37)) {
        if (y >= 8 && y <= 55) return y % 2 === 0 ? CYAN : INK;
      }
      if (y === 16 || y === 47) return CYAN_DIM;
      return DARK_1;
    })
  );

  // 20: Amber Cassette Supply Locker
  bank.set(
    TileTex.CassetteLocker,
    makeTex((x, y) => {
      if (x < 9 || x > 54 || y < 9 || y > 54) return DARK_1;
      if (x === 9 || x === 54 || y === 9 || y === 54) return INK;
      if (y >= 22 && y <= 41 && x >= 16 && x <= 47) {
        if (y === 22 || y === 41 || x === 16 || x === 47) return INK;
        if ((x >= 23 && x <= 26 || x >= 37 && x <= 40) && y >= 28 && y <= 34) return VOID;
        return AMBER;
      }
      return DARK_0;
    })
  );

  // 21: Crimson DRF-08 Culvert Boss Bulkhead
  bank.set(
    TileTex.BossBulkhead,
    makeTex((x, y) => {
      if (x < 6 || x > 57 || y < 4) return DARK_2;
      if (x === 6 || x === 57 || y === 4) return INK;
      if (y >= 10 && y <= 17 && x >= 18 && x <= 45) return RED;
      if (x === 31 || x === 32) return VOID;
      if ((x === 14 || x === 49) && y > 20) return LINE_MID;
      if (y >= 50 && (x + y) % 10 < 4) return RED;
      return DARK_1;
    })
  );

  // 22: Dark Suburban House Silhouette (Quiet Horizontal Clapboard + Dim Window)
  bank.set(
    TileTex.FloodedHouse,
    makeTex((x, y) => {
      if (x >= 18 && x <= 45 && y >= 13 && y <= 35) {
        if (x === 18 || x === 45 || y === 13 || y === 35 || x === 31 || y === 24) return LINE_MID;
        return (x + y) % 11 === 0 ? CYAN_DIM : VOID;
      }
      if (y >= 50) return y === 50 ? CYAN_DIM : DARK_0;
      return y % 6 === 0 ? DARK_2 : DARK_1;
    })
  );

  // 23: Sunken Schoolyard Dark Weathered Brick Wall
  bank.set(
    TileTex.SchoolBrick,
    makeTex((x, y) => {
      const row = Math.floor(y / 8);
      const mortarH = y % 8 === 0;
      const mortarV = (x + (row % 2) * 8) % 16 === 0;
      if (mortarH || mortarV) return DARK_0;
      if (y >= 48) return DARK_0;
      return hash2d(x >> 3, row) > 190 ? DARK_2 : DARK_1;
    })
  );

  // 24: Transition / Sector Exit Gate
  bank.set(
    TileTex.ExitGate,
    makeTex((x, y) => {
      if (x <= 6 || x >= 57 || y <= 4) return DARK_2;
      if (x === 7 || x === 56 || y === 5) return CYAN;
      const cy = Math.abs(y - 32);
      if (x >= 22 && x <= 41 && Math.abs(x - 32) + cy <= 10) {
        return Math.abs(x - 32) + cy >= 8 ? CYAN : CYAN_DIM;
      }
      return DARK_1;
    })
  );

  return bank;
}
