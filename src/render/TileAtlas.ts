import type { MapPropDef, TileMapData } from '../world/MapTypes';
import { HOMEBOUND_PALETTE } from './Palette';

const P = HOMEBOUND_PALETTE;

// Undertale-inspired clean flat surface tokens
const FLAT = {
  LIVING_FLOOR: '#161920',
  KITCHEN_FLOOR: '#1D222B',
  BEDROOM_FLOOR: '#14171D',
  WALL_MATTE: '#282D37',
  WALL_TRIM: '#101218',
  RUG_BODY: '#1C2029',
  RUG_INNER: '#232833',
} as const;

function createOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

/**
 * Draw a crisp 1px `#060608` outline around all opaque pixels of a sprite canvas.
 */
function applyPixelOutline(src: HTMLCanvasElement, pad = 1): HTMLCanvasElement {
  const w = src.width + pad * 2;
  const h = src.height + pad * 2;
  const [out, octx] = createOffscreen(w, h);
  const sctx = src.getContext('2d')!;
  const sData = sctx.getImageData(0, 0, src.width, src.height);
  const dData = octx.createImageData(w, h);

  const sw = src.width;
  const sh = src.height;
  const srcPx = sData.data;
  const dstPx = dData.data;

  const isOpaque = (sx: number, sy: number): boolean => {
    if (sx < 0 || sy < 0 || sx >= sw || sy >= sh) return false;
    return (srcPx[(sy * sw + sx) * 4 + 3] ?? 0) > 20;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x - pad;
      const sy = y - pad;
      const di = (y * w + x) * 4;
      if (isOpaque(sx, sy)) {
        const si = (sy * sw + sx) * 4;
        dstPx[di] = srcPx[si] ?? 0;
        dstPx[di + 1] = srcPx[si + 1] ?? 0;
        dstPx[di + 2] = srcPx[si + 2] ?? 0;
        dstPx[di + 3] = srcPx[si + 3] ?? 255;
      } else if (
        isOpaque(sx - 1, sy) ||
        isOpaque(sx + 1, sy) ||
        isOpaque(sx, sy - 1) ||
        isOpaque(sx, sy + 1)
      ) {
        dstPx[di] = 6;
        dstPx[di + 1] = 6;
        dstPx[di + 2] = 8;
        dstPx[di + 3] = 255;
      }
    }
  }
  octx.putImageData(dData, 0, 0);
  return out;
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  footY: number,
  rx: number,
  ry: number
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(6, 6, 8, 0.50)';
  ctx.beginPath();
  ctx.ellipse(
    Math.round(cx),
    Math.round(footY - 1),
    Math.max(3, rx),
    Math.max(2, ry),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();
}

function drawGlintSpark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  color: string,
  elapsed: number,
  phase = 0
): void {
  const frame = Math.floor(elapsed * 4.5 + phase) % 4;
  const x = Math.round(cx);
  const y = Math.round(cy);
  if (frame === 0) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  } else if (frame === 1) {
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
    ctx.fillStyle = P.HIGHLIGHT;
    ctx.fillRect(x, y, 1, 1);
  } else if (frame === 2) {
    ctx.fillStyle = color;
    ctx.fillRect(x - 2, y, 5, 1);
    ctx.fillRect(x, y - 2, 1, 5);
    ctx.fillStyle = P.HIGHLIGHT;
    ctx.fillRect(x, y, 1, 1);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
  }
}

/**
 * Clean, Flat, Textureless Undertale-Style Tile & Prop Atlas (`VISUAL_STYLE_GUIDE.md`).
 *
 * - Interiors use calm solid-color flat floors (`#161920` living/wood, `#1D222B` kitchen with
 *   crisp 1px threshold strips, `#14171D` bedrooms), clean flat matte slate walls (`#282D37`)
 *   with solid `#060608` top caps & crisp 2px `#101218` baseboards, and unified neighbor-connected
 *   rectangular rugs with amber/charcoal borders & fringed ends (zero repeating grid noise).
 * - Preserves crisp 1:1 pixel furniture, grounded glinting pickups, flickering cyan CRT TV,
 *   warm pulsing amber lamps/lanterns, and 4 fps animated creek/puddle water.
 */
export class TileAtlas {
  private readonly staticTiles = new Map<string, HTMLCanvasElement>();
  private readonly waterFrames: HTMLCanvasElement[] = [];
  private readonly waterSparkleFrames: HTMLCanvasElement[] = [];
  private readonly puddleFrames: HTMLCanvasElement[] = [];
  private readonly propCache = new Map<string, HTMLCanvasElement>();

  constructor() {
    this.bakeStaticTiles();
    this.bakeAnimatedTiles();
    this.bakeStaticProps();
  }

  private bakeTile(key: string, paint: (ctx: CanvasRenderingContext2D) => void): void {
    const [c, ctx] = createOffscreen(16, 16);
    paint(ctx);
    this.staticTiles.set(key, c);
  }

  private bakeStaticTiles(): void {
    // --- CLEAN FLAT UNDERTALE-STYLE INTERIORS ---

    // Living room / wood floor: single flat dark charcoal (#161920)
    this.bakeTile('wood_flat', (c) => {
      c.fillStyle = FLAT.LIVING_FLOOR;
      c.fillRect(0, 0, 16, 16);
    });

    // Kitchen floor: single flat slightly lighter slate (#1D222B)
    this.bakeTile('kitchen_flat', (c) => {
      c.fillStyle = FLAT.KITCHEN_FLOOR;
      c.fillRect(0, 0, 16, 16);
    });

    // Bedroom floor: single flat deep charcoal (#14171D)
    this.bakeTile('carpet_dark', (c) => {
      c.fillStyle = FLAT.BEDROOM_FLOOR;
      c.fillRect(0, 0, 16, 16);
    });

    // 2.5D Wall Top Cap: solid #060608 with clean 1px bottom architectural lip
    this.bakeTile('wall_cap', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 15, 16, 1);
    });

    // Vertical room divider wall cap: solid #060608 with clean 1px edge framing
    this.bakeTile('wall_divider', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 0, 1, 16);
      c.fillRect(15, 0, 1, 16);
    });

    // Clean flat matte slate upper wall (#282D37) — zero busy stripes
    this.bakeTile('wall_matte_upper', (c) => {
      c.fillStyle = FLAT.WALL_MATTE;
      c.fillRect(0, 0, 16, 16);
      // Clean 1px top ceiling shadow line
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 0, 16, 1);
      c.fillStyle = '#333946';
      c.fillRect(0, 1, 16, 1);
    });

    // Clean flat matte slate lower wall (#282D37) with crisp 2px baseboard (#101218)
    this.bakeTile('wall_matte_lower', (c) => {
      c.fillStyle = FLAT.WALL_MATTE;
      c.fillRect(0, 0, 16, 16);
      // Subtle 1px trim above baseboard
      c.fillStyle = '#20252E';
      c.fillRect(0, 12, 16, 1);
      // Crisp 2px baseboard line (#101218) + 1px floor contact shadow
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 13, 16, 2);
      c.fillStyle = P.VOID;
      c.fillRect(0, 15, 16, 1);
    });

    // Warm mullioned interior window (preserves cozy amber glow!)
    this.bakeTile('window_warm', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(1, 1, 14, 14);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(2, 2, 12, 12);
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(3, 3, 10, 9);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(4, 4, 3, 7);
      c.fillRect(9, 4, 3, 7);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(4, 4, 1, 2);
      c.fillRect(9, 4, 1, 2);
      c.fillStyle = P.VOID;
      c.fillRect(7, 3, 2, 9);
      c.fillRect(3, 7, 10, 1);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(1, 13, 14, 2);
      c.fillStyle = P.VOID;
      c.fillRect(1, 15, 14, 1);
    });

    // Framed open doorway
    this.bakeTile('door_open', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 0, 2, 16);
      c.fillRect(13, 0, 2, 16);
      c.fillRect(1, 0, 14, 2);
      c.fillStyle = FLAT.LIVING_FLOOR;
      c.fillRect(3, 2, 10, 14);
    });

    // Clean wooden staircase
    this.bakeTile('stairs', (c) => {
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 0, 16, 16);
      for (let y = 0; y < 16; y += 4) {
        c.fillStyle = FLAT.WALL_MATTE;
        c.fillRect(2, y, 12, 3);
        c.fillStyle = P.VOID;
        c.fillRect(2, y + 3, 12, 1);
      }
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 0, 1, 16);
      c.fillRect(14, 0, 1, 16);
    });

    // --- CLEAN FLAT OUTDOOR & DRIFT SURFACES ---

    // Flat wet dark asphalt
    this.bakeTile('asphalt', (c) => {
      c.fillStyle = FLAT.LIVING_FLOOR;
      c.fillRect(0, 0, 16, 16);
    });

    // Flat road with crisp muted center dash
    this.bakeTile('road_h', (c) => {
      c.fillStyle = FLAT.LIVING_FLOOR;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(3, 7, 10, 2);
    });

    this.bakeTile('road_v', (c) => {
      c.fillStyle = FLAT.LIVING_FLOOR;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, 3, 2, 10);
    });

    // Clean flat sidewalks
    this.bakeTile('sidewalk_plain', (c) => {
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = FLAT.KITCHEN_FLOOR;
      c.fillRect(15, 0, 1, 16);
    });

    this.bakeTile('sidewalk_top', (c) => {
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = P.VOID;
      c.fillRect(0, 0, 16, 1);
      c.fillStyle = FLAT.WALL_MATTE;
      c.fillRect(0, 1, 16, 1);
    });

    this.bakeTile('sidewalk_curb', (c) => {
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(0, 0, 16, 13);
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(0, 13, 16, 2);
      c.fillStyle = P.VOID;
      c.fillRect(0, 15, 16, 1);
    });

    // Calm flat night grass (only minimal tufts on dedicated tuft tiles)
    const bakeGrass = (key: string, tuft: number) => {
      this.bakeTile(key, (c) => {
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(0, 0, 16, 16);
        if (tuft === 1) {
          c.fillStyle = P.FLOOR_LIGHT;
          c.fillRect(5, 6, 1, 2);
          c.fillRect(7, 7, 1, 1);
        } else if (tuft === 2) {
          c.fillStyle = P.FLOOR_LIGHT;
          c.fillRect(10, 10, 1, 2);
          c.fillRect(12, 11, 1, 1);
        }
      });
    };
    bakeGrass('grass_plain', 0);
    bakeGrass('grass_0', 0);
    bakeGrass('grass_1', 1);
    bakeGrass('grass_tuft0', 1);
    bakeGrass('grass_tuft1', 2);

    // Clean flat damp dirt trail
    const bakeDirt = (key: string, edge: 'none' | 'h' | 'v') => {
      this.bakeTile(key, (c) => {
        c.fillStyle = FLAT.KITCHEN_FLOOR;
        c.fillRect(0, 0, 16, 16);
        if (edge === 'h') {
          c.fillStyle = P.FLOOR_DEEP;
          c.fillRect(0, 0, 16, 1);
          c.fillRect(0, 15, 16, 1);
        } else if (edge === 'v') {
          c.fillStyle = P.FLOOR_DEEP;
          c.fillRect(0, 0, 1, 16);
          c.fillRect(15, 0, 1, 16);
        }
      });
    };
    bakeDirt('dirt_0', 'none');
    bakeDirt('dirt_1', 'none');
    bakeDirt('dirt_mid', 'none');
    bakeDirt('dirt_h', 'h');
    bakeDirt('dirt_v', 'v');

    // Clean wooden creek footbridge
    this.bakeTile('bridge_h', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 0, 16, 16);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 1, 16, 2);
      c.fillRect(0, 13, 16, 2);
      c.fillStyle = FLAT.WALL_MATTE;
      c.fillRect(0, 3, 16, 10);
      c.fillStyle = FLAT.WALL_TRIM;
      c.fillRect(7, 3, 1, 10);
      c.fillRect(15, 3, 1, 10);
    });

    // Clean stratified dark cliff embankment
    const bakeCliff = (key: string, alt: boolean) => {
      this.bakeTile(key, (c) => {
        c.fillStyle = P.FLOOR_DEEP;
        c.fillRect(0, 0, 16, 16);
        c.fillStyle = FLAT.WALL_MATTE;
        c.fillRect(0, 0, 16, 10);
        c.fillStyle = P.ARCH_MID;
        c.fillRect(0, 0, 16, 2);
        c.fillStyle = P.VOID;
        c.fillRect(0, 10, 16, 2);
        c.fillRect(alt ? 5 : 10, 2, 1, 8);
      });
    };
    bakeCliff('cliff_0', false);
    bakeCliff('cliff_1', true);

    // Picket fence & chain-link fence overlays
    this.bakeTile('picket_fence', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 6, 16, 9);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 8, 16, 2);
      c.fillRect(0, 12, 16, 2);
      for (let x = 1; x < 16; x += 4) {
        c.fillStyle = P.VOID;
        c.fillRect(x - 1, 4, 4, 11);
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(x, 5, 2, 9);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(x, 5, 1, 2);
      }
    });

    this.bakeTile('chain_fence', (c) => {
      c.fillStyle = P.VOID;
      c.fillRect(0, 2, 2, 14);
      c.fillRect(14, 2, 2, 14);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 3, 16, 1);
      c.fillRect(0, 14, 16, 1);
      c.fillStyle = P.ARCH_DARK;
      for (let y = 4; y < 14; y += 2) {
        for (let x = y % 4 === 0 ? 2 : 3; x < 14; x += 2) {
          c.fillRect(x, y, 1, 1);
        }
      }
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(0, 2, 1, 13);
      c.fillRect(15, 2, 1, 13);
    });
  }

  private bakeAnimatedTiles(): void {
    // 4-frame scrolling dark creek water (4 fps)
    for (let f = 0; f < 4; f++) {
      const [c1, ctx1] = createOffscreen(16, 16);
      ctx1.fillStyle = P.VOID;
      ctx1.fillRect(0, 0, 16, 16);
      ctx1.fillStyle = P.FLOOR_DEEP;
      ctx1.fillRect(0, 1, 16, 14);
      ctx1.fillStyle = FLAT.WALL_MATTE;
      const sx = f * 4;
      ctx1.fillRect((2 + sx) % 16, 4, 4, 1);
      ctx1.fillRect((10 + sx) % 16, 11, 5, 1);
      ctx1.fillStyle = P.ACCENT_COOL_DARK;
      ctx1.fillRect((6 + sx) % 16, 8, 3, 1);
      this.waterFrames.push(c1);

      const [c2, ctx2] = createOffscreen(16, 16);
      ctx2.drawImage(c1, 0, 0);
      ctx2.fillStyle = P.ACCENT_COOL;
      ctx2.fillRect((3 + sx) % 15, 4, 2, 1);
      ctx2.fillRect((11 + sx) % 15, 11, 1, 1);
      this.waterSparkleFrames.push(c2);

      // Animated puddle overlay with expanding 1px rain ripple
      const [cp, ctxp] = createOffscreen(16, 16);
      ctxp.fillStyle = 'rgba(6, 6, 8, 0.70)';
      ctxp.fillRect(3, 5, 10, 6);
      ctxp.fillRect(2, 6, 12, 4);
      ctxp.fillStyle = P.FLOOR_DEEP;
      ctxp.fillRect(4, 6, 8, 4);
      ctxp.fillStyle = f % 2 === 0 ? P.ACCENT_COOL_DARK : P.ARCH_MID;
      if (f === 0) {
        ctxp.fillRect(7, 7, 2, 1);
      } else if (f === 1) {
        ctxp.fillRect(6, 6, 4, 1);
        ctxp.fillRect(6, 9, 4, 1);
        ctxp.fillRect(5, 7, 1, 2);
        ctxp.fillRect(10, 7, 1, 2);
      } else if (f === 2) {
        ctxp.fillRect(5, 6, 2, 1);
        ctxp.fillRect(9, 6, 2, 1);
        ctxp.fillRect(5, 9, 2, 1);
        ctxp.fillRect(9, 9, 2, 1);
      } else {
        ctxp.fillRect(5, 8, 2, 1);
      }
      this.puddleFrames.push(cp);
    }
  }

  private hasRugAt(map: TileMapData, r: number, c: number): boolean {
    if (r < 0 || c < 0 || r >= map.height || c >= map.width) return false;
    return map.ground[r]?.[c] === 'rug' || map.deco?.[r]?.[c] === 'rug';
  }

  /**
   * Render a contiguous block of `rug` tiles as ONE unified flat rectangular rug
   * with a clean amber/charcoal outer border and fringed ends (never a repeating grid).
   */
  private drawConnectedRugTile(
    ctx: CanvasRenderingContext2D,
    map: TileMapData,
    row: number,
    col: number,
    dx: number,
    dy: number
  ): void {
    const n = this.hasRugAt(map, row - 1, col);
    const s = this.hasRugAt(map, row + 1, col);
    const w = this.hasRugAt(map, row, col - 1);
    const e = this.hasRugAt(map, row, col + 1);

    // Base floor peek underneath outer edges & fringes
    ctx.fillStyle = FLAT.LIVING_FLOOR;
    ctx.fillRect(dx, dy, 16, 16);

    // Compute inset rug rectangle for this tile
    const left = w ? 0 : 2;
    const right = e ? 16 : 14;
    const top = n ? 0 : 1;
    const bottom = s ? 16 : 15;
    const rw = right - left;
    const rh = bottom - top;

    // Flat charcoal rug body (calm, zero noisy internal tiles!)
    ctx.fillStyle = FLAT.RUG_BODY;
    ctx.fillRect(dx + left, dy + top, rw, rh);

    // Clean inner charcoal accent field
    const inLeft = w ? 0 : 5;
    const inRight = e ? 16 : 11;
    const inTop = n ? 0 : 4;
    const inBottom = s ? 16 : 12;
    if (inRight > inLeft && inBottom > inTop) {
      ctx.fillStyle = FLAT.RUG_INNER;
      ctx.fillRect(dx + inLeft, dy + inTop, inRight - inLeft, inBottom - inTop);
    }

    // Crisp outer dark border (#060608) + clean 1px amber border (#DF8A2E) along perimeter only
    if (!n) {
      ctx.fillStyle = P.VOID;
      ctx.fillRect(dx + left, dy + top, rw, 1);
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(dx + (w ? 0 : 3), dy + top + 1, rw - (w ? 0 : 1) - (e ? 0 : 1), 1);
    }
    if (!s) {
      ctx.fillStyle = P.VOID;
      ctx.fillRect(dx + left, dy + bottom - 1, rw, 1);
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(dx + (w ? 0 : 3), dy + bottom - 2, rw - (w ? 0 : 1) - (e ? 0 : 1), 1);
    }
    if (!w) {
      ctx.fillStyle = P.VOID;
      ctx.fillRect(dx + left, dy + top, 1, rh);
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(dx + left + 1, dy + (n ? 0 : 2), 1, rh - (n ? 0 : 1) - (s ? 0 : 1));
      // Fringed left tassels
      ctx.fillStyle = P.ARCH_LIGHT;
      const startY = n ? 1 : 3;
      const endY = s ? 15 : 13;
      for (let fy = startY; fy <= endY; fy += 3) {
        ctx.fillRect(dx, dy + fy, 2, 1);
      }
    }
    if (!e) {
      ctx.fillStyle = P.VOID;
      ctx.fillRect(dx + right - 1, dy + top, 1, rh);
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(dx + right - 2, dy + (n ? 0 : 2), 1, rh - (n ? 0 : 1) - (s ? 0 : 1));
      // Fringed right tassels
      ctx.fillStyle = P.ARCH_LIGHT;
      const startY = n ? 1 : 3;
      const endY = s ? 15 : 13;
      for (let fy = startY; fy <= endY; fy += 3) {
        ctx.fillRect(dx + 14, dy + fy, 2, 1);
      }
    }
  }

  /**
   * Render a single 16x16 ground or deco tile at pixel position (dx, dy) with:
   * - Clean flat Undertale-style surfaces
   * - Crisp 1px kitchen-to-living-room threshold strips
   * - Connected flat rectangular rugs with amber borders & fringes
   * - Flat matte slate 2.5D walls with solid `#060608` top caps & crisp 2px `#101218` baseboards
   */
  public drawTile(
    ctx: CanvasRenderingContext2D,
    map: TileMapData,
    row: number,
    col: number,
    tileName: string,
    dx: number,
    dy: number,
    elapsed: number
  ): void {
    const waterFrame = Math.floor(elapsed * 4) % 4;

    if (tileName === 'water_mid') {
      ctx.drawImage(this.waterFrames[waterFrame]!, dx, dy);
      return;
    }
    if (tileName === 'water_sparkle') {
      ctx.drawImage(this.waterSparkleFrames[(waterFrame + col) % 4]!, dx, dy);
      return;
    }
    if (tileName === 'puddle_0' || tileName === 'puddle_1') {
      const idx = (waterFrame + (tileName === 'puddle_1' ? 2 : 0)) % 4;
      ctx.drawImage(this.puddleFrames[idx]!, dx, dy);
      return;
    }

    // Unified connected flat rectangular rug!
    if (tileName === 'rug') {
      this.drawConnectedRugTile(ctx, map, row, col, dx, dy);
      return;
    }

    // Clean flat living/wood floor (#161920) with rare subtle 1px accent & wall-drop shadow
    if (tileName === 'wood_h' || tileName === 'wood_v') {
      ctx.drawImage(this.staticTiles.get('wood_flat')!, dx, dy);
      const north = map.ground[row - 1]?.[col] ?? '';
      if (north.startsWith('wall_')) {
        ctx.fillStyle = 'rgba(6, 6, 8, 0.35)';
        ctx.fillRect(dx, dy, 16, 2);
      } else if ((row * 7 + col * 13) % 9 === 0) {
        // Ultra-subtle occasional 1px floor sheen (no repeating grid!)
        ctx.fillStyle = '#1C2029';
        ctx.fillRect(dx + 3, dy + 8, 6, 1);
      }
      return;
    }

    // Clean flat kitchen floor (#1D222B) with crisp 1px threshold strip separating from living room
    if (tileName === 'kitchen_tile') {
      ctx.drawImage(this.staticTiles.get('kitchen_flat')!, dx, dy);
      const north = map.ground[row - 1]?.[col] ?? '';
      const south = map.ground[row + 1]?.[col] ?? '';
      const west = map.ground[row]?.[col - 1] ?? '';
      const east = map.ground[row]?.[col + 1] ?? '';
      const isOtherFloor = (t: string) =>
        t !== '' && t !== 'kitchen_tile' && !t.startsWith('wall_');

      if (north.startsWith('wall_')) {
        ctx.fillStyle = 'rgba(6, 6, 8, 0.35)';
        ctx.fillRect(dx, dy, 16, 2);
      } else if (isOtherFloor(north)) {
        ctx.fillStyle = P.VOID;
        ctx.fillRect(dx, dy, 16, 1);
        ctx.fillStyle = P.ARCH_DARK;
        ctx.fillRect(dx, dy + 1, 16, 1);
      }
      if (isOtherFloor(south)) {
        ctx.fillStyle = P.ARCH_DARK;
        ctx.fillRect(dx, dy + 14, 16, 1);
        ctx.fillStyle = P.VOID;
        ctx.fillRect(dx, dy + 15, 16, 1);
      }
      if (isOtherFloor(west)) {
        ctx.fillStyle = P.VOID;
        ctx.fillRect(dx, dy, 1, 16);
        ctx.fillStyle = P.ARCH_DARK;
        ctx.fillRect(dx + 1, dy, 1, 16);
      }
      if (isOtherFloor(east)) {
        ctx.fillStyle = P.ARCH_DARK;
        ctx.fillRect(dx + 14, dy, 1, 16);
        ctx.fillStyle = P.VOID;
        ctx.fillRect(dx + 15, dy, 1, 16);
      }
      return;
    }

    // Automatic clean flat matte slate 2.5D walls (#282D37) + #060608 top caps + 2px #101218 baseboard
    if (tileName.startsWith('wall_')) {
      const north = map.ground[row - 1]?.[col] ?? '';
      const south = map.ground[row + 1]?.[col] ?? '';
      const west = map.ground[row]?.[col - 1] ?? '';
      const east = map.ground[row]?.[col + 1] ?? '';
      const isNorthWall = north.startsWith('wall_');
      const isSouthWall = south.startsWith('wall_');
      const isWestWall = west.startsWith('wall_');
      const isEastWall = east.startsWith('wall_');

      // Vertical room divider column: solid #060608 top cap
      if (!isWestWall && !isEastWall && (isNorthWall || isSouthWall)) {
        ctx.drawImage(this.staticTiles.get('wall_divider')!, dx, dy);
        return;
      }

      // Outer/top wall cap row: solid #060608 cap
      if (!isNorthWall || row === 0) {
        ctx.drawImage(this.staticTiles.get('wall_cap')!, dx, dy);
        return;
      }

      // Front wall face: clean flat matte slate (#282D37), zero busy stripes!
      const key = isSouthWall ? 'wall_matte_upper' : 'wall_matte_lower';
      ctx.drawImage(this.staticTiles.get(key)!, dx, dy);
      return;
    }

    const staticTile = this.staticTiles.get(tileName);
    if (staticTile) {
      ctx.drawImage(staticTile, dx, dy);
      return;
    }

    ctx.fillStyle = FLAT.BEDROOM_FLOOR;
    ctx.fillRect(dx, dy, 16, 16);
  }

  // ============================================================================
  // HAND-AUTHORED 1:1 PIXEL-GRID PROPS & PROPERLY SCALED FURNITURE
  // ============================================================================

  private bakeProp(
    key: string,
    w: number,
    h: number,
    paint: (ctx: CanvasRenderingContext2D) => void
  ): void {
    const [raw, ctx] = createOffscreen(w, h);
    paint(ctx);
    this.propCache.set(key, applyPixelOutline(raw, 1));
  }

  private bakeStaticProps(): void {
    // Bed (26x36 px — clearly taller than Sam!)
    const bakeBed = (key: string, quiltTone: string, trimTone: string) => {
      this.bakeProp(key, 26, 36, (c) => {
        // Headboard
        c.fillStyle = P.ARCH_MID;
        c.fillRect(1, 0, 24, 6);
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(2, 1, 22, 4);
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(2, 1, 22, 1);
        // Mattress & crisp off-white pillow
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(2, 6, 22, 26);
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(4, 12, 18, 1);
        // Clean flat quilt
        c.fillStyle = quiltTone;
        c.fillRect(2, 14, 22, 18);
        c.fillStyle = trimTone;
        c.fillRect(2, 14, 22, 3);
        // Footboard & legs
        c.fillStyle = P.ARCH_MID;
        c.fillRect(1, 32, 24, 2);
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(2, 34, 3, 2);
        c.fillRect(21, 34, 3, 2);
      });
    };
    bakeBed('bed', P.ARCH_DARK, P.ACCENT_WARM_DARK);
    bakeBed('bed_blue', P.ARCH_DARK, P.ACCENT_COOL_DARK);

    // 2x wide cozy sofa (46x22 px)
    this.bakeProp('sofa', 46, 22, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(2, 1, 42, 9);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, 2, 12, 7);
      c.fillRect(17, 2, 12, 7);
      c.fillRect(30, 2, 12, 7);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(5, 2, 10, 1);
      c.fillRect(18, 2, 10, 1);
      c.fillRect(31, 2, 10, 1);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, 10, 38, 7);
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(16, 10, 1, 7);
      c.fillRect(29, 10, 1, 7);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(0, 6, 4, 13);
      c.fillRect(42, 6, 4, 13);
      c.fillStyle = P.FLOOR_MID;
      c.fillRect(3, 17, 40, 3);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(4, 20, 3, 2);
      c.fillRect(39, 20, 3, 2);
    });

    // Kitchen stove (30x22 px)
    this.bakeProp('kitchen_stove', 30, 22, (c) => {
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(0, 2, 30, 19);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 0, 30, 3);
      c.fillStyle = P.VOID;
      c.fillRect(4, 4, 5, 3);
      c.fillRect(12, 4, 5, 3);
      c.fillRect(20, 4, 5, 3);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(3, 10, 24, 9);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(6, 12, 18, 5);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(5, 10, 20, 1);
    });

    // Tall Admiral refrigerator (18x34 px)
    this.bakeProp('fridge', 18, 34, (c) => {
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(1, 1, 16, 32);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(2, 2, 13, 1);
      c.fillRect(2, 2, 1, 30);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 12, 16, 1);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(14, 5, 2, 5);
      c.fillRect(14, 15, 2, 8);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(5, 15, 3, 4);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(9, 17, 3, 3);
    });

    // Dining table with two tucked chairs (32x24 px)
    this.bakeProp('dining_table', 32, 24, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(5, 0, 7, 5);
      c.fillRect(20, 0, 7, 5);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 4, 30, 12);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(2, 5, 28, 1);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 15, 30, 2);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(22, 8, 3, 3);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(23, 8, 1, 1);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(3, 17, 3, 7);
      c.fillRect(26, 17, 3, 7);
    });

    // Bookshelf (30x30 px)
    this.bakeProp('bookshelf', 30, 30, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(0, 0, 30, 30);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(2, 3, 26, 6);
      c.fillRect(2, 12, 26, 6);
      c.fillRect(2, 21, 26, 6);
      const colors = [P.ARCH_MID, P.ARCH_LIGHT, P.ACCENT_WARM_DARK, P.ACCENT_COOL_DARK, P.ARCH_MID];
      for (let shelf = 0; shelf < 3; shelf++) {
        const sy = 4 + shelf * 9;
        for (let bx = 3; bx < 26; bx += 3) {
          c.fillStyle = colors[(bx + shelf) % colors.length]!;
          c.fillRect(bx, sy, 2, 5);
        }
      }
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(1, 1, 28, 1);
    });

    // Marshall guitar amp (16x18 px)
    this.bakeProp('marshall_amp', 16, 18, (c) => {
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(0, 1, 16, 17);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(2, 5, 12, 11);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(2, 2, 12, 2);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(5, 7, 6, 1);
    });

    // Electric guitar on stand (14x26 px)
    this.bakeProp('guitar_electric', 14, 26, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(3, 22, 2, 4);
      c.fillRect(9, 22, 2, 4);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(6, 0, 2, 13);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(5, 0, 4, 3);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(3, 13, 8, 9);
      c.fillRect(2, 15, 10, 6);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(5, 15, 4, 5);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(4, 18, 2, 1);
    });

    // Milk crate full of cassettes (16x15 px)
    this.bakeProp('crate', 16, 15, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 3, 14, 12);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(3, 1, 2, 4);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(6, 0, 2, 5);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(9, 1, 2, 4);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(12, 2, 2, 3);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(3, 6, 4, 3);
      c.fillRect(9, 6, 4, 3);
      c.fillRect(3, 10, 4, 3);
      c.fillRect(9, 10, 4, 3);
    });

    // Grounded nightstand with D-Cell Flashlight resting on top
    this.bakeProp('pickup_flashlight', 14, 16, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 5, 12, 11);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 4, 14, 2);
      c.fillStyle = P.FLOOR_MID;
      c.fillRect(3, 8, 8, 4);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(3, 2, 7, 2);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(10, 1, 2, 4);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(11, 2, 1, 2);
    });

    // Grounded wooden baseball bat leaning in bedroom corner
    this.bakeProp('pickup_bat', 12, 22, (c) => {
      c.fillStyle = P.ACCENT_WARM_DARK;
      for (let i = 0; i < 16; i++) {
        const bx = 2 + Math.floor(i * 0.45);
        const by = 4 + i;
        const bw = i < 6 ? 3 : 2;
        c.fillRect(bx, by, bw, 2);
      }
      c.fillStyle = P.ACCENT_WARM;
      for (let i = 0; i < 10; i++) {
        const bx = 2 + Math.floor(i * 0.45);
        const by = 4 + i;
        c.fillRect(bx, by, 2, 1);
      }
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(7, 17, 2, 4);
    });

    // Grounded amber Lost Tape cassette sitting on stump
    this.bakeProp('pickup_tape', 12, 9, (c) => {
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(0, 1, 12, 8);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(1, 2, 10, 6);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(2, 3, 8, 3);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(3, 4, 2, 1);
      c.fillRect(7, 4, 2, 1);
    });

    // --- OUTDOOR BUILDINGS & PROPS ---

    this.bakeProp('mercer_house', 112, 98, (c) => {
      for (let y = 0; y < 28; y++) {
        const inset = Math.max(0, 26 - y);
        c.fillStyle = FLAT.WALL_MATTE;
        c.fillRect(inset, y, 112 - inset * 2, 1);
      }
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(0, 27, 112, 3);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(82, 4, 12, 18);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(80, 3, 16, 2);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(4, 30, 104, 68);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, 30, 4, 68);
      c.fillRect(104, 30, 4, 68);

      const drawHouseWin = (wx: number, wy: number, lit: boolean) => {
        c.fillStyle = P.VOID;
        c.fillRect(wx, wy, 16, 18);
        c.fillStyle = lit ? P.ACCENT_WARM_DARK : P.FLOOR_DEEP;
        c.fillRect(wx + 2, wy + 2, 12, 14);
        if (lit) {
          c.fillStyle = P.ACCENT_WARM;
          c.fillRect(wx + 3, wy + 3, 4, 11);
          c.fillRect(wx + 9, wy + 3, 4, 11);
          c.fillStyle = P.HIGHLIGHT;
          c.fillRect(wx + 4, wy + 4, 2, 3);
        }
        c.fillStyle = P.ARCH_LIGHT;
        c.fillRect(wx - 1, wy + 17, 18, 2);
      };
      drawHouseWin(16, 38, false);
      drawHouseWin(48, 38, true);
      drawHouseWin(80, 38, true);
      drawHouseWin(16, 66, true);
      drawHouseWin(80, 66, true);

      c.fillStyle = P.ARCH_MID;
      c.fillRect(42, 62, 28, 4);
      c.fillStyle = P.VOID;
      c.fillRect(48, 66, 16, 32);
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(50, 68, 12, 28);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(52, 71, 8, 8);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(44, 66, 2, 30);
      c.fillRect(66, 66, 2, 30);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(44, 94, 24, 4);
    });

    this.bakeProp('oakhaven_diner', 96, 82, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(22, 0, 52, 16);
      c.fillStyle = P.VOID;
      c.fillRect(24, 2, 48, 12);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(26, 4, 44, 8);
      c.fillStyle = P.VOID;
      c.fillRect(30, 6, 4, 4);
      c.fillRect(38, 6, 2, 4);
      c.fillRect(44, 6, 4, 4);
      c.fillRect(52, 6, 4, 4);
      c.fillRect(60, 6, 4, 4);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(2, 16, 92, 6);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 22, 96, 7);
      for (let x = 2; x < 94; x += 8) {
        c.fillStyle = P.ACCENT_DANGER_DARK;
        c.fillRect(x, 22, 4, 7);
      }
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(2, 29, 92, 53);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(2, 64, 92, 18);

      const drawBoothWin = (wx: number) => {
        c.fillStyle = P.VOID;
        c.fillRect(wx, 34, 26, 26);
        c.fillStyle = P.ACCENT_WARM_DARK;
        c.fillRect(wx + 2, 36, 22, 22);
        c.fillStyle = P.ACCENT_WARM;
        c.fillRect(wx + 3, 37, 20, 14);
        c.fillStyle = P.HIGHLIGHT;
        c.fillRect(wx + 5, 39, 14, 3);
      };
      drawBoothWin(6);
      drawBoothWin(64);

      c.fillStyle = P.VOID;
      c.fillRect(38, 36, 20, 46);
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(41, 39, 14, 24);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(43, 41, 10, 16);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(53, 56, 2, 6);
    });

    this.bakeProp('payphone', 16, 28, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(6, 18, 4, 10);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 0, 14, 20);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(2, 1, 12, 4);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(4, 2, 8, 1);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(3, 6, 10, 12);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(5, 8, 6, 7);
      c.fillStyle = P.VOID;
      c.fillRect(4, 8, 2, 6);
    });

    this.bakeProp('streetlamp', 14, 40, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(5, 6, 3, 34);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(6, 6, 1, 32);
      c.fillRect(4, 36, 5, 4);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(4, 2, 7, 3);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(6, 5, 5, 4);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(7, 6, 3, 2);
    });

    this.bakeProp('utility_pole', 16, 44, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(6, 2, 4, 42);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(7, 2, 1, 41);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(0, 7, 16, 3);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(1, 5, 2, 2);
      c.fillRect(13, 5, 2, 2);
    });

    this.bakeProp('mailbox', 10, 18, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(4, 8, 2, 10);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 2, 8, 7);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(2, 3, 6, 2);
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(8, 3, 2, 4);
    });

    this.bakeProp('sedan', 46, 22, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(10, 1, 24, 8);
      c.fillStyle = P.FLOOR_DEEP;
      c.fillRect(12, 3, 9, 5);
      c.fillRect(23, 3, 9, 5);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 9, 44, 10);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(2, 10, 42, 2);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(1, 12, 2, 3);
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(43, 12, 2, 3);
      c.fillStyle = P.VOID;
      c.fillRect(7, 16, 8, 6);
      c.fillRect(31, 16, 8, 6);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(9, 18, 4, 2);
      c.fillRect(33, 18, 4, 2);
    });

    this.bakeProp('stop_sign', 12, 28, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(5, 11, 2, 17);
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(2, 1, 8, 10);
      c.fillRect(1, 3, 10, 6);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(3, 5, 6, 2);
    });

    this.bakeProp('bench', 28, 16, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 2, 26, 3);
      c.fillRect(1, 6, 26, 3);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(0, 10, 28, 3);
      c.fillStyle = P.FLOOR_LIGHT;
      c.fillRect(3, 13, 2, 3);
      c.fillRect(23, 13, 2, 3);
    });

    this.bakeProp('trashcan', 12, 16, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 2, 10, 14);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(0, 1, 12, 2);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(3, 5, 1, 9);
      c.fillRect(6, 5, 1, 9);
      c.fillRect(9, 5, 1, 9);
    });

    this.bakeProp('hydrant', 10, 14, (c) => {
      c.fillStyle = P.ACCENT_DANGER_DARK;
      c.fillRect(2, 3, 6, 11);
      c.fillStyle = P.ACCENT_DANGER;
      c.fillRect(3, 1, 4, 3);
      c.fillRect(1, 5, 8, 2);
    });

    this.bakeProp('bush', 18, 14, (c) => {
      c.fillStyle = P.FLOOR_MID;
      c.fillRect(2, 4, 14, 9);
      c.fillRect(4, 1, 10, 12);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(4, 3, 5, 4);
      c.fillRect(10, 5, 4, 3);
    });

    const bakePine = (key: string, variant: number) => {
      this.bakeProp(key, 28, 40, (c) => {
        c.fillStyle = P.ARCH_DARK;
        c.fillRect(11, 28, 6, 12);
        c.fillStyle = P.FLOOR_MID;
        c.fillRect(14, 28, 3, 12);
        const drawTier = (topY: number, height: number, maxHalf: number) => {
          for (let dy = 0; dy < height; dy++) {
            const half = Math.max(1, Math.round(((dy + 1) / height) * maxHalf));
            c.fillStyle = dy < height - 3 ? P.FLOOR_MID : P.FLOOR_DEEP;
            c.fillRect(14 - half, topY + dy, half * 2, 1);
            c.fillStyle = P.ARCH_DARK;
            c.fillRect(14 - half + 1, topY + dy, Math.max(1, half - 1), 1);
          }
        };
        drawTier(1, 11, 7 + variant);
        drawTier(9, 12, 10);
        drawTier(18, 13, 13);
      });
    };
    bakePine('tree_pine', 0);
    bakePine('outskirts_pine_a', 0);
    bakePine('outskirts_pine_b', 1);

    this.bakeProp('tree_bare', 26, 36, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(11, 16, 4, 20);
      c.fillRect(10, 32, 6, 4);
      c.fillRect(5, 8, 7, 2);
      c.fillRect(3, 5, 4, 3);
      c.fillRect(14, 10, 7, 2);
      c.fillRect(18, 5, 4, 5);
      c.fillRect(11, 4, 3, 12);
    });

    this.bakeProp('storm_culvert_mouth', 64, 52, (c) => {
      c.fillStyle = P.ARCH_MID;
      c.fillRect(2, 4, 60, 46);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(0, 2, 64, 4);
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(2, 8, 60, 42);
      for (let y = 0; y < 34; y++) {
        const half = y < 14 ? Math.round(Math.sqrt(1 - Math.pow((14 - y) / 14, 2)) * 20) : 20;
        c.fillStyle = P.VOID;
        c.fillRect(32 - half, 16 + y, half * 2, 1);
      }
      c.fillStyle = P.ARCH_MID;
      c.fillRect(20, 18, 2, 30);
      c.fillRect(28, 16, 2, 18);
      c.fillRect(36, 16, 2, 32);
      c.fillRect(44, 18, 2, 30);
      c.fillStyle = P.ACCENT_COOL_DARK;
      c.fillRect(16, 46, 32, 3);
      c.fillStyle = P.ACCENT_COOL;
      c.fillRect(24, 47, 14, 1);
    });

    this.bakeProp('outskirts_barrel', 14, 18, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 2, 12, 16);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(2, 1, 10, 2);
      c.fillRect(1, 6, 12, 2);
      c.fillRect(1, 12, 12, 2);
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(3, 8, 4, 3);
    });

    this.bakeProp('outskirts_rocks', 16, 12, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(1, 4, 10, 8);
      c.fillRect(7, 2, 8, 10);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(2, 5, 6, 3);
      c.fillRect(9, 3, 4, 3);
    });

    this.bakeProp('outskirts_sign', 16, 22, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(7, 10, 2, 12);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 2, 14, 9);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(3, 4, 10, 1);
      c.fillRect(3, 7, 7, 1);
    });

    this.bakeProp('outskirts_stump', 16, 13, (c) => {
      c.fillStyle = P.ARCH_DARK;
      c.fillRect(2, 4, 12, 9);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(3, 1, 10, 4);
      c.fillStyle = P.ARCH_LIGHT;
      c.fillRect(5, 2, 6, 2);
    });

    this.bakeProp('cardboard_box', 16, 14, (c) => {
      c.fillStyle = P.ACCENT_WARM_DARK;
      c.fillRect(1, 3, 14, 11);
      c.fillStyle = P.ARCH_MID;
      c.fillRect(1, 2, 14, 3);
      c.fillStyle = P.ACCENT_WARM;
      c.fillRect(7, 2, 2, 11);
      c.fillStyle = P.HIGHLIGHT;
      c.fillRect(3, 6, 3, 2);
    });
  }

  private resolvePropKey(prop: MapPropDef): string {
    if (prop.id === 'pickup_flashlight_prop') return 'pickup_flashlight';
    if (prop.id === 'pickup_bat_prop') return 'pickup_bat';
    if (prop.id === 'pickup_lost_tape_01') return 'pickup_tape';
    const match = prop.sprite.match(/([^/]+)\.png$/);
    return match?.[1] ?? prop.id;
  }

  public drawProp(
    ctx: CanvasRenderingContext2D,
    prop: MapPropDef,
    anchorX: number,
    anchorY: number,
    elapsed: number
  ): void {
    const key = this.resolvePropKey(prop);
    const ix = Math.round(anchorX);
    const iy = Math.round(anchorY);

    // Animated 1995 Zenith CRT TV with flickering cyan snow (5 fps)
    if (key === 'crt_tv') {
      drawGroundShadow(ctx, ix, iy, 12, 3);
      const x = ix - 12;
      const y = iy - 22;
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x + 8, y - 5, 1, 6);
      ctx.fillRect(x + 15, y - 5, 1, 6);
      ctx.fillStyle = P.ARCH_LIGHT;
      ctx.fillRect(x + 7, y - 5, 1, 5);
      ctx.fillRect(x + 16, y - 5, 1, 5);
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x - 1, y - 1, 26, 23);
      ctx.fillStyle = P.ARCH_DARK;
      ctx.fillRect(x, y, 24, 21);
      ctx.fillStyle = P.ARCH_MID;
      ctx.fillRect(x + 1, y + 1, 22, 1);
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x + 2, y + 3, 15, 14);
      const tick = Math.floor(elapsed * 5);
      ctx.fillStyle = tick % 2 === 0 ? P.ACCENT_COOL_DARK : P.FLOOR_LIGHT;
      ctx.fillRect(x + 3, y + 4, 13, 12);
      const scanY = y + 4 + (tick % 12);
      ctx.fillStyle = P.ACCENT_COOL;
      ctx.fillRect(x + 3, scanY, 13, 2);
      ctx.fillStyle = P.HIGHLIGHT;
      for (let s = 0; s < 5; s++) {
        const sx = x + 4 + ((tick * 7 + s * 5) % 11);
        const sy = y + 5 + ((tick * 3 + s * 4) % 10);
        ctx.fillRect(sx, sy, 1, 1);
      }
      ctx.fillStyle = P.ARCH_LIGHT;
      ctx.fillRect(x + 19, y + 4, 3, 3);
      ctx.fillRect(x + 19, y + 9, 3, 3);
      ctx.fillStyle = P.ACCENT_DANGER;
      ctx.fillRect(x + 20, y + 15, 2, 1);
      return;
    }

    // Standing floor lamp with warm amber shade (4 fps)
    if (key === 'lamp') {
      drawGroundShadow(ctx, ix, iy, 6, 2);
      const x = ix - 6;
      const y = iy - 26;
      const pulse = Math.floor(elapsed * 4) % 2 === 0;
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x + 2, y + 10, 8, 16);
      ctx.fillStyle = P.ARCH_MID;
      ctx.fillRect(x + 5, y + 10, 2, 14);
      ctx.fillRect(x + 2, y + 23, 8, 3);
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x, y, 12, 11);
      ctx.fillStyle = pulse ? P.ACCENT_WARM : P.ACCENT_WARM_DARK;
      ctx.fillRect(x + 1, y + 1, 10, 9);
      ctx.fillStyle = P.HIGHLIGHT;
      ctx.fillRect(x + 4, y + 2, 4, 6);
      return;
    }

    // Safe-Zone Camp Lantern (5 fps flame)
    if (key === 'camp_lantern') {
      drawGroundShadow(ctx, ix, iy, 7, 2);
      const x = ix - 6;
      const y = iy - 16;
      const frame = Math.floor(elapsed * 5) % 3;
      ctx.fillStyle = P.VOID;
      ctx.fillRect(x + 1, y, 10, 16);
      ctx.fillStyle = P.ARCH_MID;
      cRect(ctx, x + 3, y + 1, 6, 2);
      cRect(ctx, x + 2, y + 12, 8, 3);
      ctx.fillStyle = P.ACCENT_WARM_DARK;
      ctx.fillRect(x + 3, y + 4, 6, 8);
      ctx.fillStyle = P.ACCENT_WARM;
      ctx.fillRect(x + 4, y + 5, 4, 6);
      ctx.fillStyle = P.HIGHLIGHT;
      ctx.fillRect(x + 5, y + (frame === 1 ? 5 : 6), 2, frame === 2 ? 4 : 3);
      return;
    }

    const sprite = this.propCache.get(key);
    if (sprite) {
      const shadowRx = Math.min(28, Math.max(5, Math.round(sprite.width * 0.42)));
      const shadowRy = Math.min(6, Math.max(2, Math.round(sprite.height * 0.08)));
      if (key !== 'pickup_tape') {
        drawGroundShadow(ctx, ix, iy, shadowRx, shadowRy);
      }

      const dx = Math.round(ix - sprite.width / 2);
      const dy = Math.round(iy - sprite.height);
      ctx.drawImage(sprite, dx, dy);

      if (key === 'pickup_flashlight') {
        drawGlintSpark(ctx, ix + 3, iy - 13, P.ACCENT_COOL, elapsed, 0.5);
      } else if (key === 'pickup_bat') {
        drawGlintSpark(ctx, ix - 2, iy - 16, P.ACCENT_WARM, elapsed, 1.2);
      } else if (key === 'pickup_tape') {
        drawGlintSpark(ctx, ix + 2, iy - 8, P.ACCENT_WARM, elapsed, 0.2);
      } else if (key === 'cardboard_box' && prop.glow) {
        const isCool = prop.glow.color.includes('198');
        drawGlintSpark(
          ctx,
          ix + 4,
          iy - 12,
          isCool ? P.ACCENT_COOL : P.ACCENT_WARM,
          elapsed,
          prop.tileX
        );
      }
    }
  }
}

function cRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.fillRect(x, y, w, h);
}
