/**
 * Procedural 1-Bit Bayer-Dithered 32x32 Architectural Textures (`src/render/SmtTextures.ts`)
 * Visually aligned to 00_REF_SMT_01_Exploration.jpg, 00_REF_SMT_02_Dialogue.jpg,
 * and 00_REF_SMT_03_Mobile_Encounter.jpg:
 *   - High-contrast 1-bit off-white ink (#F2F0E6) + void black (#060608) Bayer dithering
 *   - Restrained practical glow accents ONLY: Amber (#DF8A2E), Cyan (#36B5CC), Red (#D63333)
 *   - Zero generic checkerboards! Every wall has crisp architectural detail.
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
const SHADE: RGB = [52, 56, 64];
const MID: RGB = [122, 126, 130];
const BRIGHT: RGB = [194, 194, 188];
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

function bayerLit(x: number, y: number, level: number): boolean {
  return level * 16 > BAYER_4X4[y & 3]![x & 3]!;
}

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

  // 1: Mercer House 1995 Floral-Stripe Wallpaper + Crown Molding + Crisp Baseboard
  bank.set(
    TileTex.Wallpaper,
    makeTex((x, y) => {
      if (y === 0 || y === 3) return VOID;
      if (y <= 2) return INK; // crisp crown molding
      // Baseboard trim (y 26..31)
      if (y >= 26) {
        if (y === 26 || y === 28) return INK;
        if (y === 27 || y === 31) return VOID;
        return bayerLit(x, y, 0.45) ? BRIGHT : SHADE;
      }
      // Subtle 1-bit floral/vine vertical stripe motif matching 00_REF_SMT_02_Dialogue.jpg
      const col = x & 7;
      if (col === 0) return SHADE;
      if (col === 4 && (y % 6 === 1 || y % 6 === 2)) return VOID;
      if ((col === 3 || col === 5) && y % 6 === 2) return SHADE;
      // High-contrast Bayer-dithered off-white paper tone
      const shade = 0.68 - Math.abs(y - 14) * 0.012;
      return bayerLit(x, y, shade) ? INK : SHADE;
    })
  );

  // 2: Rain-streaked window with thick off-white sash frame & stormy night pane
  bank.set(
    TileTex.RainWindow,
    makeTex((x, y) => {
      // Thick interior wooden window casing & sill
      if (x <= 3 || x >= 28 || y <= 3 || y >= 25) {
        if (x === 3 || x === 28 || y === 3 || y === 25) return VOID;
        if (y === 26 || y === 27) return INK; // jutting windowsill
        if (x === 2 || x === 29 || y === 2) return INK;
        return bayerLit(x, y, 0.6) ? BRIGHT : SHADE;
      }
      // Crisp 1-bit window mullions (crossbar)
      if (x === 15 || x === 16 || y === 14 || y === 15) {
        return x === 15 || y === 14 ? INK : VOID;
      }
      // Stormy midnight sky + diagonal rain streaks hitting glass
      const streak = (x * 2 + y) % 8 === 0 && hash2d(x >> 1, y >> 2) > 95;
      if (streak) return INK;
      if ((x * 2 + y + 3) % 13 === 0) return CYAN;
      return bayerLit(x, y, 0.1) ? SHADE : VOID;
    })
  );

  // 3: Zenith Channel-3 CRT TV on Console Table (Glowing Cyan Screen + Rabbit Ears)
  bank.set(
    TileTex.CrtTv,
    makeTex((x, y) => {
      if (y < 7) {
        // Rabbit-ear V-antenna
        if (y >= 2 && (x === 11 + (7 - y) || x === 20 - (7 - y))) return INK;
        return bayerLit(x, y, 0.55) ? BRIGHT : SHADE;
      }
      // TV console casing
      if (y >= 7 && y <= 23 && x >= 4 && x <= 27) {
        if (x === 4 || x === 27 || y === 7 || y === 23) return INK;
        if (x === 5 || x === 26 || y === 8 || y === 22) return VOID;
        // Glowing cyan Channel-3 glass screen
        if (x >= 7 && x <= 21 && y >= 10 && y <= 20) {
          if (y % 2 === 0) return CYAN;
          return hash2d(x, y) > 110 ? INK : CYAN;
        }
        // Rotary knobs & speaker grille
        if (x >= 23 && x <= 24 && (y === 11 || y === 15)) return AMBER;
        if (x >= 23 && x <= 24 && y >= 18 && y <= 20) return y % 2 === 0 ? INK : VOID;
        return SHADE;
      }
      // Console stand & cyan floor spill
      if (y === 24) return INK;
      if (y > 24) {
        if (x >= 5 && x <= 26 && (x === 6 || x === 25)) return INK;
        return bayerLit(x, y, 0.32) ? CYAN : SURF;
      }
      return SURF;
    })
  );

  // 4: Warm Amber Table Lamp & Rotary Phone Side Table (matching 00_REF_SMT_02_Dialogue.jpg!)
  bank.set(
    TileTex.AmberLampWall,
    makeTex((x, y) => {
      if (y <= 2) return INK;
      if (y >= 26) return y === 26 ? INK : SHADE;
      // Lampshade trapezoid
      const halfW = 3 + Math.floor((y - 8) * 0.48);
      if (y >= 8 && y <= 16 && Math.abs(x - 16) <= halfW) {
        if (y === 8 || y === 16 || Math.abs(x - 16) === halfW) return VOID;
        return y <= 10 ? INK : AMBER;
      }
      // Warm dithered amber light pool on wallpaper
      const dx = x - 16;
      const dy = y - 13;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 13 && bayerLit(x, y, Math.max(0, 0.92 - d / 13))) return AMBER;
      // Ceramic base & wooden console table
      if (y >= 17 && y <= 21 && Math.abs(x - 16) <= 1) return INK;
      if (y >= 22 && y <= 25 && x >= 7 && x <= 25) {
        if (y === 22) return INK;
        return bayerLit(x, y, 0.45) ? MID : VOID;
      }
      return x % 8 === 0 ? SHADE : bayerLit(x, y, 0.62) ? INK : SHADE;
    })
  );

  // 5: 1-Bit Paneled Wooden Interior Door with Brass Doorknob
  bank.set(
    TileTex.WoodDoor,
    makeTex((x, y) => {
      if (x <= 3 || x >= 28 || y <= 2) {
        if (x === 3 || x === 28 || y === 2) return VOID;
        return bayerLit(x, y, 0.68) ? INK : SHADE;
      }
      const inUpper = x >= 8 && x <= 23 && y >= 6 && y <= 14;
      const inLower = x >= 8 && x <= 23 && y >= 18 && y <= 28;
      if (inUpper || inLower) {
        const isEdge = x === 8 || x === 23 || y === 6 || y === 14 || y === 18 || y === 28;
        if (isEdge) return VOID;
        return bayerLit(x, y, 0.52) ? BRIGHT : SHADE;
      }
      // Brass amber doorknob
      if (x >= 24 && x <= 26 && y >= 16 && y <= 18) return AMBER;
      return bayerLit(x, y, 0.72) ? INK : SHADE;
    })
  );

  // 6: Wooden Staircase (Step 4 & Step 9 highlighted in amber!)
  bank.set(
    TileTex.Staircase,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29) return INK;
      if (x === 3 || x === 28) return VOID;
      const stepIdx = Math.floor(y / 4);
      if (y % 4 === 0) return stepIdx === 3 || stepIdx === 6 ? AMBER : VOID;
      if (y % 4 === 1) return INK;
      if (x >= 9 && x <= 22) return bayerLit(x, y, 0.38) ? MID : SURF;
      return bayerLit(x, y, 0.64) ? BRIGHT : SHADE;
    })
  );

  // 7: Kitchen Cabinets & Ceramic Subway Backsplash
  bank.set(
    TileTex.KitchenCabinet,
    makeTex((x, y) => {
      if (y >= 2 && y <= 13) {
        if (y === 2 || y === 13 || x === 0 || x === 15 || x === 16 || x === 31) return VOID;
        if ((x === 13 || x === 18) && y >= 9 && y <= 11) return AMBER;
        return bayerLit(x, y, 0.66) ? INK : SHADE;
      }
      if (y >= 14 && y <= 20) {
        if (y === 17 || (x + (y >= 17 ? 4 : 0)) % 8 === 0) return SHADE;
        return INK;
      }
      if (y === 21) return VOID;
      if (y === 22) return AMBER;
      if (y === 26 || x === 15 || x === 16) return VOID;
      return bayerLit(x, y, 0.56) ? BRIGHT : SHADE;
    })
  );

  // 8: 1995 Admiral Refrigerator with Cyan/Amber Magnets
  bank.set(
    TileTex.Fridge,
    makeTex((x, y) => {
      if (x <= 3 || x >= 28 || y <= 2) return bayerLit(x, y, 0.45) ? MID : SURF;
      if (x === 4 || x === 27 || y === 3 || y === 30) return VOID;
      if (y === 12) return VOID;
      if (x === 7 && ((y >= 5 && y <= 10) || (y >= 15 && y <= 22))) return AMBER;
      if (x >= 14 && x <= 21 && y >= 15 && y <= 20) return CYAN;
      if (x >= 12 && x <= 17 && y >= 6 && y <= 9) return AMBER;
      return bayerLit(x, y, 0.85) ? INK : BRIGHT;
    })
  );

  // 9: Danny's Bedroom Band Poster Wall
  bank.set(
    TileTex.PosterWall,
    makeTex((x, y) => {
      if (y >= 26) return y === 26 ? INK : SHADE;
      const p1 = x >= 3 && x <= 13 && y >= 5 && y <= 18;
      const p2 = x >= 17 && x <= 28 && y >= 7 && y <= 21;
      if (p1) {
        if (x === 3 || x === 13 || y === 5 || y === 18) return VOID;
        if (y === 9 || y === 14) return AMBER;
        return bayerLit(x, y, 0.35) ? INK : VOID;
      }
      if (p2) {
        if (x === 17 || x === 28 || y === 7 || y === 21) return VOID;
        if (Math.abs(x - 22) + Math.abs(y - 14) <= 3) return CYAN;
        return bayerLit(x, y, 0.4) ? BRIGHT : VOID;
      }
      return bayerLit(x, y, 0.6) ? INK : SHADE;
    })
  );

  // 10: High-Contrast Chain-Link Fence (matching 00_REF_SMT_01_Exploration.jpg!)
  bank.set(
    TileTex.ChainLink,
    makeTex((x, y) => {
      // Concrete curb at base (y 27..31)
      if (y >= 27) return y === 27 ? INK : bayerLit(x, y, 0.6) ? BRIGHT : SHADE;
      // Top pipe rail & vertical steel fence posts
      if (y <= 3 || x <= 1 || x >= 30) return y === 1 || x === 1 || x === 30 ? INK : SHADE;
      // Crisp 1-bit diamond wire mesh over dark night sky
      const diagA = (x + y) % 5 === 0;
      const diagB = (x - y + 35) % 5 === 0;
      if (diagA || diagB) return INK;
      return VOID;
    })
  );

  // 11: Autumn Pine Woods & Sycamore Trunks (1-bit woodcut ink)
  bank.set(
    TileTex.PineWoods,
    makeTex((x, y) => {
      const trunk = (x >= 5 && x <= 8) || (x >= 21 && x <= 25);
      if (trunk && y >= 15) {
        if (x === 5 || x === 8 || x === 21 || x === 25) return INK;
        return y % 3 === 0 ? BRIGHT : VOID;
      }
      const bough1 = Math.abs(x - 7) <= ((y % 7) + 2) && y < 22;
      const bough2 = Math.abs(x - 23) <= (((y + 3) % 8) + 2) && y < 24;
      if (bough1 || bough2) {
        return bayerLit(x, y, 0.42) ? INK : VOID;
      }
      return VOID;
    })
  );

  // 12: Ribbed Culvert / Substation Concrete Tunnel Wall (matching 00_REF_SMT_03_Mobile_Encounter.jpg!)
  bank.set(
    TileTex.ConcreteWall,
    makeTex((x, y) => {
      // Structural concrete rib pilasters & overhead conduit pipes
      if (x <= 2 || x >= 29) {
        if (x === 2 || x === 29) return VOID;
        return INK;
      }
      // Horizontal form seams & rivet bolts
      if (y === 0 || y === 15 || y === 31) return VOID;
      if (y === 1 || y === 16) return INK;
      if ((x === 5 || x === 26) && (y === 6 || y === 11 || y === 21 || y === 26)) return VOID;
      // Overhead pipe brackets
      if (y >= 2 && y <= 4) return y === 3 ? INK : SHADE;
      // Crisp 1-bit Bayer-dithered weathered concrete
      const stain = ((x === 8 || x === 22) && y > 10) ? -0.18 : 0;
      const grain = ((hash2d(x >> 1, y >> 1) / 255) - 0.5) * 0.16;
      const tone = 0.64 + stain + grain - (y > 24 ? 0.18 : 0);
      return bayerLit(x, y, tone) ? INK : SHADE;
    })
  );

  // 13: Concrete Storm Culvert Arch Mouth (swirling cyan static water inside)
  bank.set(
    TileTex.CulvertArch,
    makeTex((x, y) => {
      const dx = x - 16;
      const dy = y - 19;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 11 && y >= 8) {
        if (y >= 24) return (x + y) % 3 === 0 ? CYAN : INK;
        if (dist > 9.4) return INK;
        return (x ^ y) % 7 === 0 ? CYAN : VOID;
      }
      if (y === 4 || y === 29) return INK;
      return bayerLit(x, y, 0.58) ? INK : SHADE;
    })
  );

  // 14: Bus Stop Shelter Cracked Glass with Warm Amber Glow
  bank.set(
    TileTex.BusShelterGlass,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29 || y <= 2 || y >= 29) return INK;
      if (x === 3 || x === 28 || y === 3 || y === 28) return VOID;
      if ((x === y && x >= 5 && x <= 14) || (x + y === 19 && x >= 6 && x <= 13)) return INK;
      if ((x * 2 + y) % 10 === 0) return AMBER;
      if ((x + y * 3) % 13 === 0) return CYAN;
      return bayerLit(x, y, 0.16) ? SHADE : SURF;
    })
  );

  // 15: Safe-Zone Camp Lantern Alcove (Warm Radiating Amber Halo)
  bank.set(
    TileTex.CampLanternWall,
    makeTex((x, y) => {
      if (x <= 2 || x >= 29 || y <= 2 || y >= 29) return INK;
      const inGlass = x >= 12 && x <= 20 && y >= 13 && y <= 22;
      if (x >= 11 && x <= 21 && (y === 12 || y === 23)) return INK;
      if (inGlass) {
        if (x === 12 || x === 20) return VOID;
        if (x >= 15 && x <= 17 && y >= 16 && y <= 19) return INK;
        return AMBER;
      }
      const dx = x - 16;
      const dy = y - 17;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 13 && bayerLit(x, y, Math.max(0, 1 - d / 13))) return AMBER;
      return SURF;
    })
  );

  // 16: Service Station Canopy & Corrugated Garage Door
  bank.set(
    TileTex.ServiceCanopy,
    makeTex((x, y) => {
      if (y >= 2 && y <= 7) {
        if (y === 2 || y === 7) return INK;
        return y === 4 || y === 5 ? AMBER : VOID;
      }
      if (y >= 10 && y <= 28 && x >= 4 && x <= 27) {
        if (x === 4 || x === 27 || y === 10 || y === 28) return INK;
        return y % 3 === 0 ? INK : SHADE;
      }
      return bayerLit(x, y, 0.5) ? BRIGHT : SURF;
    })
  );

  // 17: Glowing Wet Roadside Payphone Booth
  bank.set(
    TileTex.PayphoneWall,
    makeTex((x, y) => {
      if (x <= 5 || x >= 26) return bayerLit(x, y, 0.3) ? SHADE : SURF;
      if (x === 6 || x === 25 || y === 2 || y === 30) return INK;
      if (y >= 3 && y <= 6) return AMBER;
      if (x >= 10 && x <= 21 && y >= 10 && y <= 22) {
        if (x === 10 || x === 21 || y === 10 || y === 22) return INK;
        if (x >= 15 && x <= 19 && y >= 14 && y <= 18) return CYAN;
        if (x >= 12 && x <= 13 && y >= 12 && y <= 20) return INK;
        return VOID;
      }
      return bayerLit(x, y, 0.55) ? BRIGHT : SHADE;
    })
  );

  // 18: Utility Pole & Power-Line Pylon with Warm Streetlamp Glow (matching Mockup 1!)
  bank.set(
    TileTex.PowerPylon,
    makeTex((x, y) => {
      // Wooden utility pole + crossarm
      if (x >= 14 && x <= 17) return x === 14 || x === 17 ? INK : SHADE;
      if (y >= 4 && y <= 6 && x >= 6 && x <= 25) return y === 5 ? INK : SHADE;
      // Glowing streetlamp arm on right side (x 18..24, y 9..11)
      if (y === 9 && x >= 18 && x <= 24) return INK;
      if (y === 10 && x >= 22 && x <= 25) return AMBER;
      // Warm dithered amber streetlamp cone beneath bulb!
      const dx = x - 23;
      const dy = y - 11;
      if (dy > 0 && Math.abs(dx) < dy * 0.65 && dy < 16) {
        if (bayerLit(x, y, Math.max(0, 0.72 - dy / 19))) return AMBER;
      }
      // Subtle diagonal wire lines
      if (y === 3 && (x === 8 || x === 23)) return CYAN;
      return VOID;
    })
  );

  // 19: High-Voltage Sparking Cyan Conduit Panel
  bank.set(
    TileTex.VoltageConduit,
    makeTex((x, y) => {
      if (x === 0 || x === 31 || y === 0 || y === 31) return VOID;
      if (x === 1 || x === 30 || y === 1 || y === 30) return INK;
      if ((x >= 12 && x <= 14) || (x >= 17 && x <= 19)) {
        if (y >= 4 && y <= 27) return y % 2 === 0 ? CYAN : INK;
      }
      if (y === 8 || y === 23) return CYAN;
      return bayerLit(x, y, 0.5) ? BRIGHT : SHADE;
    })
  );

  // 20: Amber Cassette Supply Locker
  bank.set(
    TileTex.CassetteLocker,
    makeTex((x, y) => {
      if (x < 4 || x > 27 || y < 4 || y > 27) return bayerLit(x, y, 0.45) ? BRIGHT : SHADE;
      if (x === 4 || x === 27 || y === 4 || y === 27) return INK;
      if (y >= 11 && y <= 20 && x >= 8 && x <= 23) {
        if (y === 11 || y === 20 || x === 8 || x === 23) return INK;
        if ((x === 12 || x === 19) && y >= 14 && y <= 17) return VOID;
        return AMBER;
      }
      return SURF;
    })
  );

  // 21: Crimson DRF-08 Culvert Boss Bulkhead
  bank.set(
    TileTex.BossBulkhead,
    makeTex((x, y) => {
      if (x < 3 || x > 28 || y < 2) return bayerLit(x, y, 0.55) ? INK : SHADE;
      if (x === 3 || x === 28 || y === 2) return INK;
      if (y >= 5 && y <= 9 && x >= 9 && x <= 22) return RED;
      if (x === 15 || x === 16) return VOID;
      if ((x === 7 || x === 24) && y > 10) return INK;
      if (y >= 24 && (x + y) % 6 < 3) return RED;
      return bayerLit(x, y, 0.35) ? MID : SURF;
    })
  );

  // 22: Flooded Suburban House Lap Siding + Window (matching Mockup 1!)
  bank.set(
    TileTex.FloodedHouse,
    makeTex((x, y) => {
      if (x >= 9 && x <= 22 && y >= 6 && y <= 17) {
        if (x === 9 || x === 22 || y === 6 || y === 17 || x === 15 || y === 11) return INK;
        return (x + y) % 5 === 0 ? CYAN : VOID;
      }
      if (y >= 25) return y === 25 ? CYAN : bayerLit(x, y, 0.32) ? SHADE : VOID;
      return y % 3 === 0 ? VOID : bayerLit(x, y, 0.72) ? INK : BRIGHT;
    })
  );

  // 23: Sunken Schoolyard Weathered Brick Wall
  bank.set(
    TileTex.SchoolBrick,
    makeTex((x, y) => {
      const row = Math.floor(y / 4);
      const mortarH = y % 4 === 0;
      const mortarV = (x + (row % 2) * 4) % 8 === 0;
      if (mortarH || mortarV) return VOID;
      if (y >= 24) return bayerLit(x, y, 0.3) ? SHADE : VOID;
      return bayerLit(x, y, 0.68) ? INK : SHADE;
    })
  );

  // 24: Transition / Sector Exit Gate
  bank.set(
    TileTex.ExitGate,
    makeTex((x, y) => {
      if (x <= 3 || x >= 28 || y <= 2) return INK;
      if (x === 4 || x === 27 || y === 3) return CYAN;
      const cy = Math.abs(y - 16);
      if (x >= 11 && x <= 20 && Math.abs(x - 16) + cy <= 5) return CYAN;
      return bayerLit(x, y, 0.45) ? BRIGHT : SHADE;
    })
  );

  return bank;
}
