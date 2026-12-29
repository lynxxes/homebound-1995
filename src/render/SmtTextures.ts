/**
 * Procedural 1-Bit Dithered 32x32 Environmental Textures (`src/render/SmtTextures.ts`)
 * Strict Homebound (1995) Palette:
 *   Void       : #060608 (6, 6, 8)
 *   Dark Surf  : #0E1014 (14, 16, 20)
 *   1-Bit Ink  : #F2F0E6 (242, 240, 230)
 *   Cyan       : #36B5CC (54, 181, 204)
 *   Amber      : #DF8A2E (223, 138, 46)
 *   Beacon Red : #D63333 (214, 51, 51)
 */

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
const SURF: RGB = [14, 16, 20];
const DARK_MID: RGB = [30, 34, 42];
const MID: RGB = [62, 68, 78];
const LIGHT_MID: RGB = [128, 132, 136];
const INK: RGB = [242, 240, 230];
const CYAN: RGB = [54, 181, 204];
const AMBER: RGB = [223, 138, 46];
const RED: RGB = [214, 51, 51];

export const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

function makeTex(paint: (x: number, y: number) => RGB): ImageData {
  const data = new ImageData(32, 32);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const [r, g, b] = paint(x, y);
      const idx = (y * 32 + x) * 4;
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

  // 1: Mercer House wallpaper with crown molding + wood baseboard (vertical subtle stripes, no checkerboard)
  bank.set(
    TileTex.Wallpaper,
    makeTex((x, y) => {
      if (y <= 2) return y === 2 ? VOID : LIGHT_MID; // crown molding
      if (y >= 26) {
        if (y === 26) return INK;
        if (y === 27 || y === 31) return VOID;
        return x % 4 === 0 ? DARK_MID : MID; // paneled baseboard
      }
      // Subtle 1995 vertical wallpaper damask lines
      if (x % 8 === 0) return LIGHT_MID;
      if (x % 8 === 4 && (y % 6 === 2 || y % 6 === 3)) return MID;
      return (x + y) % 5 === 0 ? DARK_MID : SURF;
    })
  );

  // 2: Rain-streaked living room / bedroom window with sash mullions & curtain edges
  bank.set(
    TileTex.RainWindow,
    makeTex((x, y) => {
      // Curtains on far left & right
      if (x <= 4 || x >= 27) {
        if (x === 4 || x === 27) return INK;
        return x % 2 === 0 ? MID : DARK_MID;
      }
      // Sill & header frame
      if (y <= 3 || y >= 26) {
        if (y === 3 || y === 26) return INK;
        return y >= 28 ? DARK_MID : SURF;
      }
      // Mullion crossbars
      if (x === 15 || x === 16 || y === 14 || y === 15) return INK;
      // Dark stormy glass with diagonal 1-bit raindrop streaks & faint moonlight reflection
      const streak = (x * 2 + y) % 9 === 0 && hash2d(x >> 1, y >> 2) > 95;
      if (streak) return CYAN;
      if ((x + y * 2) % 13 === 0) return LIGHT_MID;
      return VOID;
    })
  );

  // 3: Zenith Channel-3 CRT TV on wooden console cabinet (glowing cyan screen)
  bank.set(
    TileTex.CrtTv,
    makeTex((x, y) => {
      // Wallpaper above TV
      if (y < 7) return x % 8 === 0 ? LIGHT_MID : SURF;
      // Rabbit-ear antenna
      if (y >= 2 && y <= 7 && (x === 11 + (7 - y) || x === 20 - (7 - y))) return INK;
      // Wooden TV cabinet casing (y 7..23, x 5..26)
      if (y >= 7 && y <= 23 && x >= 5 && x <= 26) {
        if (x === 5 || x === 26 || y === 7 || y === 23) return INK;
        // Glowing CRT screen (x 7..21, y 9..21)
        if (x >= 7 && x <= 21 && y >= 9 && y <= 21) {
          if (x === 7 || x === 21 || y === 9 || y === 21) return VOID;
          if (y % 2 === 0) return CYAN;
          return hash2d(x, y) > 120 ? INK : CYAN;
        }
        // Rotary tuner knobs on right bezel
        if (x >= 23 && x <= 24 && (y === 11 || y === 15)) return AMBER;
        if (x >= 23 && x <= 24 && y >= 18 && y <= 21) return y % 2 === 0 ? LIGHT_MID : VOID;
        return DARK_MID;
      }
      // Console table underneath (y 24..31)
      if (y === 24) return INK;
      if (y > 24 && x >= 4 && x <= 27) {
        if (x === 6 || x === 25) return LIGHT_MID;
        return y === 28 ? VOID : DARK_MID;
      }
      return SURF;
    })
  );

  // 4: Warm amber table lamp against Mercer wallpaper
  bank.set(
    TileTex.AmberLampWall,
    makeTex((x, y) => {
      if (y <= 2) return LIGHT_MID;
      if (y >= 26) return y === 26 ? INK : DARK_MID;
      // Lampshade trapezoid (y 8..16)
      const halfW = 3 + Math.floor((y - 8) * 0.5);
      if (y >= 8 && y <= 16 && Math.abs(x - 16) <= halfW) {
        if (y === 8 || y === 16 || Math.abs(x - 16) === halfW) return INK;
        return (x + y) % 3 === 0 ? INK : AMBER;
      }
      // Warm radial dither halo around lamp
      const dx = x - 16;
      const dy = y - 13;
      const d2 = dx * dx + dy * dy;
      if (d2 < 88 && BAYER_4X4[y & 3]![x & 3]! < 8 - d2 / 14) return AMBER;
      // Lamp stem & end table
      if (y >= 17 && y <= 22 && (x === 15 || x === 16)) return INK;
      if (y >= 22 && y <= 25 && x >= 11 && x <= 21) return y === 22 ? INK : MID;
      return x % 8 === 0 ? LIGHT_MID : SURF;
    })
  );

  // 5: Interior wooden paneled door with brass (amber) doorknob
  bank.set(
    TileTex.WoodDoor,
    makeTex((x, y) => {
      // Door jamb trim
      if (x <= 3 || x >= 28 || y <= 2) {
        if (x === 3 || x === 28 || y === 2) return INK;
        return x % 8 === 0 ? LIGHT_MID : SURF;
      }
      // Recessed door panels
      const inUpperPanel = x >= 8 && x <= 23 && y >= 6 && y <= 14;
      const inLowerPanel = x >= 8 && x <= 23 && y >= 18 && y <= 28;
      if (inUpperPanel || inLowerPanel) {
        const edge =
          x === 8 || x === 23 || y === 6 || y === 14 || y === 18 || y === 28;
        if (edge) return LIGHT_MID;
        return VOID;
      }
      // Brass doorknob
      if (x >= 24 && x <= 26 && y >= 16 && y <= 18) return AMBER;
      return DARK_MID;
    })
  );

  // 6: Wooden carpeted staircase ascending/descending (Step 4 & Step 9 highlights!)
  bank.set(
    TileTex.Staircase,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29) return INK; // banister walls
      if (x === 4 || x === 27) return LIGHT_MID; // handrail posts
      // Horizontal stair risers growing narrower toward top
      const stepIdx = Math.floor(y / 4);
      const riserEdge = y % 4 === 0;
      if (riserEdge) return stepIdx === 3 || stepIdx === 6 ? AMBER : INK;
      // Carpet runner down center
      if (x >= 9 && x <= 22) {
        return y % 4 === 1 ? MID : DARK_MID;
      }
      return y % 4 === 1 ? LIGHT_MID : SURF;
    })
  );

  // 7: Kitchen cabinets & tiled backsplash
  bank.set(
    TileTex.KitchenCabinet,
    makeTex((x, y) => {
      // Upper cabinets (y 2..13)
      if (y >= 2 && y <= 13) {
        if (y === 2 || y === 13 || x === 0 || x === 15 || x === 16 || x === 31) return INK;
        if ((x === 13 || x === 18) && y >= 9 && y <= 11) return AMBER; // pulls
        return DARK_MID;
      }
      // Backsplash ceramic subway lines (y 14..20)
      if (y >= 14 && y <= 20) {
        if (y === 17 || (x + (y >= 17 ? 4 : 0)) % 8 === 0) return MID;
        return LIGHT_MID;
      }
      // Countertop + lower drawers
      if (y === 21) return INK;
      if (y === 22) return AMBER;
      if (y === 26 || x === 15 || x === 16) return INK;
      return SURF;
    })
  );

  // 8: 1995 Admiral refrigerator with magnets & Little League flyer
  bank.set(
    TileTex.Fridge,
    makeTex((x, y) => {
      if (x <= 3 || x >= 28 || y <= 2) return SURF;
      if (x === 4 || x === 27 || y === 3 || y === 30) return INK;
      if (y === 12) return VOID; // freezer seam
      // Chrome handles
      if (x === 7 && ((y >= 5 && y <= 10) || (y >= 15 && y <= 22))) return AMBER;
      // Magnetized flyers
      if (x >= 14 && x <= 21 && y >= 15 && y <= 20) return CYAN;
      if (x >= 12 && x <= 17 && y >= 6 && y <= 9) return AMBER;
      return LIGHT_MID;
    })
  );

  // 9: Danny's bedroom poster wall (garage rock band flyers & guitar rack)
  bank.set(
    TileTex.PosterWall,
    makeTex((x, y) => {
      if (y >= 26) return y === 26 ? INK : DARK_MID;
      // Two framed posters
      const p1 = x >= 3 && x <= 13 && y >= 5 && y <= 18;
      const p2 = x >= 17 && x <= 28 && y >= 7 && y <= 21;
      if (p1) {
        if (x === 3 || x === 13 || y === 5 || y === 18) return INK;
        if (y === 9 || y === 14) return AMBER;
        return (x + y) % 3 === 0 ? LIGHT_MID : VOID;
      }
      if (p2) {
        if (x === 17 || x === 28 || y === 7 || y === 21) return INK;
        if (Math.abs(x - 22) + Math.abs(y - 14) <= 3) return CYAN;
        return (x * 3 + y) % 5 === 0 ? INK : DARK_MID;
      }
      return SURF;
    })
  );

  // 10: Chain-link backyard / schoolyard / substation fencing
  bank.set(
    TileTex.ChainLink,
    makeTex((x, y) => {
      // Top steel bar & corner posts
      if (y <= 2 || x <= 1 || x >= 30) return INK;
      if (y === 3 || y === 29) return LIGHT_MID;
      // Crisp 1-bit diamond wire mesh
      const wireA = (x + y) % 6 === 0;
      const wireB = (x - y + 36) % 6 === 0;
      if (wireA || wireB) return LIGHT_MID;
      // Stormy night silhouette behind fence
      return VOID;
    })
  );

  // 11: Dense autumn pine woods & dark sycamore trunks
  bank.set(
    TileTex.PineWoods,
    makeTex((x, y) => {
      // Vertical bark trunks
      const trunk = (x >= 5 && x <= 8) || (x >= 21 && x <= 25);
      if (trunk && y >= 14) {
        if (x === 5 || x === 8 || x === 21 || x === 25) return INK;
        return y % 3 === 0 ? MID : DARK_MID;
      }
      // Layered jagged pine boughs
      const bough1 = Math.abs(x - 7) <= ((y % 7) + 2) && y < 22;
      const bough2 = Math.abs(x - 23) <= (((y + 3) % 8) + 2) && y < 24;
      if (bough1 || bough2) {
        const edge = hash2d(x, y) > 195;
        return edge ? INK : (x + y) % 3 === 0 ? MID : DARK_MID;
      }
      return VOID;
    })
  );

  // 12: Weathered wet concrete wall (culvert / substation / Drift curbs)
  bank.set(
    TileTex.ConcreteWall,
    makeTex((x, y) => {
      // Horizontal form-tie seams & vertical joint
      if (y === 0 || y === 15 || y === 31) return VOID;
      if (y === 1 || y === 16) return LIGHT_MID;
      if ((y < 15 && x === 16) || (y >= 15 && x === 0)) return VOID;
      // Water stain streaks running vertically
      if ((x === 6 || x === 22) && y > 6) return DARK_MID;
      // Tie bolts
      if ((x === 8 || x === 24) && (y === 7 || y === 23)) return INK;
      const grain = hash2d(x, y);
      if (grain > 215) return INK;
      if (grain > 130) return MID;
      return DARK_MID;
    })
  );

  // 13: Concrete Storm Culvert tunnel arch (roaring static water inside!)
  bank.set(
    TileTex.CulvertArch,
    makeTex((x, y) => {
      const dx = x - 16;
      const dy = y - 19;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 11 && y >= 8) {
        // Tunnel opening filled with swirling cyan static runoff
        if (y >= 24) return (x + y) % 3 === 0 ? CYAN : INK;
        if (dist > 9.5) return INK;
        return (x ^ y) % 7 === 0 ? CYAN : VOID;
      }
      // Concrete wingwall
      if (y === 4 || y === 29) return LIGHT_MID;
      return hash2d(x, y) > 150 ? MID : DARK_MID;
    })
  );

  // 14: Cracked Bus Stop shelter glass with warm amber glow
  bank.set(
    TileTex.BusShelterGlass,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29 || y <= 2 || y >= 29) return INK;
      if (y === 3 || x === 3 || x === 28) return MID;
      // Spiderweb crack in upper-left glass
      if ((x === y && x >= 5 && x <= 14) || (x + y === 19 && x >= 6 && x <= 13)) return INK;
      // Warm amber reflection streaks on glass
      if ((x * 2 + y) % 11 === 0) return AMBER;
      if ((x + y * 3) % 13 === 0) return CYAN;
      return SURF;
    })
  );

  // 15: Safe-Zone Camp Lantern alcove (glowing amber kerosene lamp)
  bank.set(
    TileTex.CampLanternWall,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29 || y <= 2 || y >= 29) return INK;
      // Lantern silhouette centered at (16, 17)
      const inGlass = x >= 12 && x <= 20 && y >= 13 && y <= 22;
      if (x >= 11 && x <= 21 && (y === 12 || y === 23)) return INK;
      if (inGlass) {
        if (x === 12 || x === 20) return INK;
        if (x >= 15 && x <= 17 && y >= 16 && y <= 19) return INK; // white-hot wick
        return AMBER;
      }
      // Warm radiating amber halo
      const dx = x - 16;
      const dy = y - 17;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 13 && BAYER_4X4[y & 3]![x & 3]! < 14 - d) return AMBER;
      return SURF;
    })
  );

  // 16: Flooded Service Station canopy & garage fascia
  bank.set(
    TileTex.ServiceCanopy,
    makeTex((x, y) => {
      // Top neon amber canopy stripe
      if (y >= 2 && y <= 7) {
        if (y === 2 || y === 7) return INK;
        return y === 4 || y === 5 ? AMBER : DARK_MID;
      }
      // Corrugated steel garage shutter below
      if (y >= 10 && y <= 28 && x >= 4 && x <= 27) {
        if (x === 4 || x === 27 || y === 10 || y === 28) return INK;
        return y % 3 === 0 ? LIGHT_MID : DARK_MID;
      }
      return SURF;
    })
  );

  // 17: Glowing wet roadside Payphone booth (cyan handset + amber header)
  bank.set(
    TileTex.PayphoneWall,
    makeTex((x, y) => {
      if (x <= 5 || x >= 26) return SURF;
      if (x === 6 || x === 25 || y === 2 || y === 30) return INK;
      if (y >= 3 && y <= 6) return AMBER; // "PHONE" backlit sign
      // Payphone steel box & cyan keypad glow
      if (x >= 10 && x <= 21 && y >= 10 && y <= 22) {
        if (x === 10 || x === 21 || y === 10 || y === 22) return INK;
        if (x >= 15 && x <= 19 && y >= 14 && y <= 18) return CYAN;
        if (x >= 12 && x <= 13 && y >= 12 && y <= 20) return INK; // handset
        return DARK_MID;
      }
      return MID;
    })
  );

  // 18: Steel Power-Line Pylon lattice truss
  bank.set(
    TileTex.PowerPylon,
    makeTex((x, y) => {
      // Heavy X-braced steel lattice against storm sky
      if (x <= 2 || x >= 29 || y === 0 || y === 15 || y === 31) return INK;
      const diagA = Math.abs((x % 16) - (y % 16)) <= 1;
      const diagB = Math.abs((x % 16) + (y % 16) - 15) <= 1;
      if (diagA || diagB) return LIGHT_MID;
      // Insulator discs glowing cyan
      if ((y === 5 || y === 6) && (x === 8 || x === 23)) return CYAN;
      return VOID;
    })
  );

  // 19: High-voltage sparking cyan conduit panel
  bank.set(
    TileTex.VoltageConduit,
    makeTex((x, y) => {
      if (x === 0 || x === 31 || y === 0 || y === 31) return VOID;
      if (x === 1 || x === 30 || y === 1 || y === 30) return LIGHT_MID;
      // Vertical twin cyan busbars
      if ((x >= 12 && x <= 14) || (x >= 17 && x <= 19)) {
        if (y >= 4 && y <= 27) return y % 2 === 0 ? CYAN : INK;
      }
      if (y === 8 || y === 23) return CYAN;
      return hash2d(x, y) > 190 ? MID : DARK_MID;
    })
  );

  // 20: Amber Cassette Supply Locker / Crate
  bank.set(
    TileTex.CassetteLocker,
    makeTex((x, y) => {
      if (x < 4 || x > 27 || y < 4 || y > 27) return DARK_MID;
      if (x === 4 || x === 27 || y === 4 || y === 27) return INK;
      // Oversized 1-bit cassette icon on locker door
      if (y >= 11 && y <= 20 && x >= 8 && x <= 23) {
        if (y === 11 || y === 20 || x === 8 || x === 23) return INK;
        if ((x === 12 || x === 19) && y >= 14 && y <= 17) return VOID;
        return AMBER;
      }
      return SURF;
    })
  );

  // 21: Crimson DRF-08 Storm Culvert Boss Bulkhead
  bank.set(
    TileTex.BossBulkhead,
    makeTex((x, y) => {
      if (x < 3 || x > 28 || y < 2) return MID;
      if (x === 3 || x === 28 || y === 2) return INK;
      // Flashing red warning header bar
      if (y >= 5 && y <= 9 && x >= 9 && x <= 22) return RED;
      // Heavy double floodgate seam & hazard chevrons
      if (x === 15 || x === 16) return VOID;
      if ((x === 7 || x === 24) && y > 10) return INK;
      if (y >= 24 && ((x + y) % 6 < 3)) return RED;
      return y % 4 === 0 ? DARK_MID : SURF;
    })
  );

  // 22: Flooded suburban house siding (Drift Outskirts)
  bank.set(
    TileTex.FloodedHouse,
    makeTex((x, y) => {
      // Dark window with faint static glow
      if (x >= 10 && x <= 21 && y >= 7 && y <= 17) {
        if (x === 10 || x === 21 || y === 7 || y === 17 || x === 15 || y === 12) return INK;
        return (x + y) % 4 === 0 ? CYAN : VOID;
      }
      // Horizontal lap siding + high-water mark at y=24
      if (y >= 24) return y === 24 ? CYAN : DARK_MID;
      return y % 4 === 0 ? VOID : MID;
    })
  );

  // 23: Sunken Schoolyard weathered brick wall
  bank.set(
    TileTex.SchoolBrick,
    makeTex((x, y) => {
      const row = Math.floor(y / 4);
      const mortarH = y % 4 === 0;
      const mortarV = (x + (row % 2) * 4) % 8 === 0;
      if (mortarH || mortarV) return VOID;
      if (y >= 24) return DARK_MID; // floodwater stain
      return hash2d(x >> 2, row) > 155 ? LIGHT_MID : MID;
    })
  );

  // 24: Exit / Transition Gate with cyan directional chevrons
  bank.set(
    TileTex.ExitGate,
    makeTex((x, y) => {
      if (x <= 3 || x >= 28 || y <= 2) return INK;
      if (x === 4 || x === 27 || y === 3) return CYAN;
      // Glowing exit arrow in center
      const cy = Math.abs(y - 16);
      if (x >= 11 && x <= 20 && Math.abs(x - 16) + cy <= 5) return CYAN;
      if (y % 5 === 0) return LIGHT_MID;
      return DARK_MID;
    })
  );

  return bank;
}
