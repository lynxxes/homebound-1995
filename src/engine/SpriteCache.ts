import battleAtlasData from '../data/battle_atlas.json';
import prologueAtlasData from '../data/prologue_atlas.json';
import { resolveAssetUrl } from './AssetUrl';

interface AtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface AtlasSpec {
  image: string;
  version?: string;
  frames: Record<string, AtlasFrame>;
}

interface LoadedAtlas {
  spec: AtlasSpec;
  img: HTMLImageElement | null;
  ready: boolean;
}

const ATLAS_SPECS: readonly AtlasSpec[] = [
  prologueAtlasData as AtlasSpec,
  battleAtlasData as AtlasSpec,
];

// Homebound locked high-contrast battle palette (RGB tuples)
const QUANT_MONO: ReadonlyArray<[number, number, number]> = [
  [6, 6, 8],       // #060608 Void
  [27, 30, 37],    // #1B1E25 Deep Slate
  [72, 80, 96],    // #485060 Mid Architecture
  [122, 130, 146], // #7A8292 Light Architecture
  [242, 240, 230], // #F2F0E6 Warm Off-White Highlight
];

const ACCENT_AMBER: [number, number, number] = [223, 138, 46];   // #DF8A2E
const ACCENT_CYAN: [number, number, number] = [54, 181, 204];    // #36B5CC
const ACCENT_CRIMSON: [number, number, number] = [214, 51, 51];  // #D63333

/**
 * Unified pixel sprite loader, multi-atlas texture cache, and
 * high-contrast 6-color battle sprite quantizer (zero JPEG blur).
 */
export class SpriteCache {
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly loading = new Set<string>();
  private readonly failed = new Set<string>();
  private readonly quantizedCache = new Map<string, HTMLCanvasElement>();

  private readonly atlases: LoadedAtlas[] = [];
  private readonly frameLookup = new Map<string, { atlas: LoadedAtlas; frame: AtlasFrame }>();

  constructor() {
    for (const spec of ATLAS_SPECS) {
      const entry: LoadedAtlas = { spec, img: null, ready: false };
      this.atlases.push(entry);
      for (const [key, frame] of Object.entries(spec.frames)) {
        this.frameLookup.set(key, { atlas: entry, frame });
      }
      const img = new Image();
      img.onload = () => {
        entry.img = img;
        entry.ready = true;
      };
      const suffix = spec.version ? `?v=${encodeURIComponent(spec.version)}` : '';
      img.src = resolveAssetUrl(`${spec.image}${suffix}`);
    }
  }

  private toAtlasKey(relativePath: string): string {
    return relativePath.replace(/^(\.\/|\/)?assets\//, '').replace(/^(\.\/|\/)+/, '');
  }

  public getSize(relativePath: string): { w: number; h: number } | null {
    const key = this.toAtlasKey(relativePath);
    const hit = this.frameLookup.get(key);
    if (hit) {
      return { w: hit.frame.w, h: hit.frame.h };
    }
    const img = this.get(relativePath);
    return img ? { w: img.width, h: img.height } : null;
  }

  /**
   * Draw a sprite from the packed atlases (or fallback standalone image).
   */
  public draw(
    ctx: CanvasRenderingContext2D,
    relativePath: string,
    dx: number,
    dy: number,
    dw?: number,
    dh?: number
  ): boolean {
    const key = this.toAtlasKey(relativePath);
    const hit = this.frameLookup.get(key);
    if (hit) {
      if (!hit.atlas.ready || !hit.atlas.img) return false;
      const f = hit.frame;
      ctx.drawImage(
        hit.atlas.img,
        f.x,
        f.y,
        f.w,
        f.h,
        Math.round(dx),
        Math.round(dy),
        Math.round(dw ?? f.w),
        Math.round(dh ?? f.h)
      );
      return true;
    }

    const img = this.get(relativePath);
    if (!img) return false;
    ctx.drawImage(
      img,
      Math.round(dx),
      Math.round(dy),
      Math.round(dw ?? img.width),
      Math.round(dh ?? img.height)
    );
    return true;
  }

  /**
   * Draw a battle/enemy sprite quantized onto Homebound's locked high-contrast
   * 6-color + pinpoint-accent palette with a crisp 1px `#060608` silhouette outline
   * so ZERO JPEG compression artifacts or blurry gradients appear on screen.
   */
  public drawQuantized(
    ctx: CanvasRenderingContext2D,
    relativePath: string,
    dx: number,
    dy: number,
    dw: number,
    dh: number
  ): boolean {
    const tw = Math.max(8, Math.round(dw));
    const th = Math.max(8, Math.round(dh));
    const cacheKey = `${this.toAtlasKey(relativePath)}@${tw}x${th}`;
    let baked = this.quantizedCache.get(cacheKey);

    if (!baked) {
      const key = this.toAtlasKey(relativePath);
      const hit = this.frameLookup.get(key);
      let srcImg: HTMLImageElement | null = null;
      let sx = 0;
      let sy = 0;
      let sw = 0;
      let sh = 0;

      if (hit) {
        if (!hit.atlas.ready || !hit.atlas.img) return false;
        srcImg = hit.atlas.img;
        sx = hit.frame.x;
        sy = hit.frame.y;
        sw = hit.frame.w;
        sh = hit.frame.h;
      } else {
        const img = this.get(relativePath);
        if (!img) return false;
        srcImg = img;
        sw = img.width;
        sh = img.height;
      }

      // Downsample onto a crisp pixel grid (half-res for chunky 2x 16-bit pixels on large bosses!)
      const gridW = tw >= 64 ? Math.round(tw / 2) : tw;
      const gridH = th >= 64 ? Math.round(th / 2) : th;
      const canvas = document.createElement('canvas');
      canvas.width = gridW;
      canvas.height = gridH;
      const gctx = canvas.getContext('2d');
      if (!gctx) return false;
      gctx.imageSmoothingEnabled = false;
      gctx.drawImage(srcImg, sx, sy, sw, sh, 1, 1, gridW - 2, gridH - 2);

      const imgData = gctx.getImageData(0, 0, gridW, gridH);
      const px = imgData.data;

      // Pass 1: Quantize every opaque pixel to locked monochrome + pinpoint accents
      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3] ?? 0;
        if (a < 95) {
          px[i + 3] = 0;
          continue;
        }
        const r = px[i] ?? 0;
        const g = px[i + 1] ?? 0;
        const b = px[i + 2] ?? 0;

        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;

        let chosen: [number, number, number];
        if (sat > 52) {
          // Preserve intentional pinpoint accents (Amber / Cyan / Crimson)
          if (b > r + 24 && g > r + 10) {
            chosen = ACCENT_CYAN;
          } else if (r > g + 36 && r > b + 36 && g < 110) {
            chosen = ACCENT_CRIMSON;
          } else if (r > b + 32 && g > b + 12) {
            chosen = ACCENT_AMBER;
          } else {
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            chosen = this.pickMonoShade(lum);
          }
        } else {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          chosen = this.pickMonoShade(lum);
        }

        px[i] = chosen[0];
        px[i + 1] = chosen[1];
        px[i + 2] = chosen[2];
        px[i + 3] = 255;
      }

      // Pass 2: Stamp crisp 1px #060608 outline around opaque silhouette
      const copy = new Uint8ClampedArray(px);
      const isSolid = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= gridW || y >= gridH) return false;
        return (copy[(y * gridW + x) * 4 + 3] ?? 0) > 128;
      };
      for (let y = 0; y < gridH; y++) {
        for (let x = 0; x < gridW; x++) {
          const idx = (y * gridW + x) * 4;
          if ((copy[idx + 3] ?? 0) === 0) {
            if (isSolid(x - 1, y) || isSolid(x + 1, y) || isSolid(x, y - 1) || isSolid(x, y + 1)) {
              px[idx] = 6;
              px[idx + 1] = 6;
              px[idx + 2] = 8;
              px[idx + 3] = 255;
            }
          }
        }
      }

      gctx.putImageData(imgData, 0, 0);
      baked = canvas;
      this.quantizedCache.set(cacheKey, baked);
    }

    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(baked, Math.round(dx), Math.round(dy), tw, th);
    ctx.imageSmoothingEnabled = prevSmooth;
    return true;
  }

  private pickMonoShade(lum: number): [number, number, number] {
    if (lum < 34) return QUANT_MONO[0]!;
    if (lum < 78) return QUANT_MONO[1]!;
    if (lum < 128) return QUANT_MONO[2]!;
    if (lum < 185) return QUANT_MONO[3]!;
    return QUANT_MONO[4]!;
  }

  public get(relativePath: string): HTMLImageElement | null {
    const resolvedUrl = resolveAssetUrl(relativePath);

    const existing = this.images.get(resolvedUrl);
    if (existing) return existing;
    if (this.loading.has(resolvedUrl) || this.failed.has(resolvedUrl)) {
      return null;
    }

    this.loading.add(resolvedUrl);
    const img = new Image();
    img.onload = () => {
      this.loading.delete(resolvedUrl);
      this.images.set(resolvedUrl, img);
    };
    img.onerror = () => {
      this.loading.delete(resolvedUrl);
      this.failed.add(resolvedUrl);
    };
    img.src = resolvedUrl;
    return null;
  }

  public preload(paths: readonly string[]): void {
    for (const p of paths) {
      if (this.frameLookup.has(this.toAtlasKey(p))) continue;
      this.get(p);
    }
  }
}
