import { HOMEBOUND_PALETTE, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './Palette';

export const OVERWORLD_ZOOM = 2;
/** World viewport visible through the 2x zoomed camera on 480x270 (240x135 px = 15 x ~8.5 tiles) */
export const VIEW_WORLD_WIDTH = VIRTUAL_WIDTH / OVERWORLD_ZOOM;
export const VIEW_WORLD_HEIGHT = VIRTUAL_HEIGHT / OVERWORLD_ZOOM;

export interface RoomBounds {
  id: string;
  /** Inclusive start tile X */
  minTileX: number;
  /** Inclusive start tile Y */
  minTileY: number;
  /** Exclusive end tile X */
  maxTileX: number;
  /** Exclusive end tile Y */
  maxTileY: number;
  /** Optional HUD sub-location label override */
  hudLabel?: string;
}

interface FadeTransition {
  phase: 'out' | 'in';
  elapsed: number;
  durationSec: number;
  onMidpoint: (() => void) | null;
}

/**
 * Global Cozy RPG Camera & Pixel-Integrity Controller.
 *
 * - Uniform 2x integer zoom across all overworld maps (~15x9 visible 16x16 tiles)
 *   so interiors, furniture, and 16x24 characters feel cozy and grounded.
 * - Strict `imageSmoothingEnabled = false` and integer `Math.round()` snapping
 *   on every frame so pixels never blur or shimmer.
 * - Supports active room-bounds clamping + crisp 250ms fade-to-black transitions
 *   between distinct rooms and map warps.
 */
export class Camera {
  public x = 0;
  public y = 0;
  public readonly zoom = OVERWORLD_ZOOM;
  public readonly viewWidth = VIEW_WORLD_WIDTH;
  public readonly viewHeight = VIEW_WORLD_HEIGHT;

  private activeRoom: RoomBounds | null = null;
  private fade: FadeTransition | null = null;

  public setRoomBounds(bounds: RoomBounds | null): void {
    this.activeRoom = bounds;
  }

  public getRoomBounds(): RoomBounds | null {
    return this.activeRoom;
  }

  public isFading(): boolean {
    return this.fade !== null;
  }

  /**
   * Trigger a crisp fade-to-black transition (default 250ms out + 250ms in).
   */
  public startFadeTransition(onMidpoint: () => void, durationSec = 0.25): void {
    this.fade = {
      phase: 'out',
      elapsed: 0,
      durationSec: Math.max(0.08, durationSec),
      onMidpoint,
    };
  }

  /**
   * Start a fade-in from pure `#060608` (e.g. after loading a save tape).
   */
  public startFadeIn(durationSec = 0.25): void {
    this.fade = {
      phase: 'in',
      elapsed: 0,
      durationSec: Math.max(0.08, durationSec),
      onMidpoint: null,
    };
  }

  public updateFade(dt: number): boolean {
    if (!this.fade) return false;
    this.fade.elapsed += dt;
    if (this.fade.phase === 'out') {
      if (this.fade.elapsed >= this.fade.durationSec) {
        const cb = this.fade.onMidpoint;
        this.fade.onMidpoint = null;
        this.fade.phase = 'in';
        this.fade.elapsed = 0;
        cb?.();
      }
    } else if (this.fade.elapsed >= this.fade.durationSec) {
      this.fade = null;
    }
    return true;
  }

  public getFadeAlpha(): number {
    if (!this.fade) return 0;
    const t = Math.max(0, Math.min(1, this.fade.elapsed / this.fade.durationSec));
    return this.fade.phase === 'out' ? t : 1 - t;
  }

  private computeClampedTarget(
    focusX: number,
    focusY: number,
    mapWidthTiles: number,
    mapHeightTiles: number,
    tileSize: number
  ): { tx: number; ty: number } {
    const minWorldX = this.activeRoom ? this.activeRoom.minTileX * tileSize : 0;
    const maxWorldX = this.activeRoom
      ? this.activeRoom.maxTileX * tileSize
      : mapWidthTiles * tileSize;
    const minWorldY = this.activeRoom ? this.activeRoom.minTileY * tileSize : 0;
    const maxWorldY = this.activeRoom
      ? this.activeRoom.maxTileY * tileSize
      : mapHeightTiles * tileSize;

    const spanW = maxWorldX - minWorldX;
    const spanH = maxWorldY - minWorldY;

    let tx: number;
    if (spanW <= this.viewWidth) {
      tx = minWorldX + (spanW - this.viewWidth) / 2;
    } else {
      tx = Math.max(minWorldX, Math.min(maxWorldX - this.viewWidth, focusX - this.viewWidth / 2));
    }

    let ty: number;
    if (spanH <= this.viewHeight) {
      ty = minWorldY + (spanH - this.viewHeight) / 2;
    } else {
      ty = Math.max(
        minWorldY,
        Math.min(maxWorldY - this.viewHeight, focusY - this.viewHeight / 2)
      );
    }

    return { tx, ty };
  }

  public snapTo(
    focusX: number,
    focusY: number,
    mapWidthTiles: number,
    mapHeightTiles: number,
    tileSize: number
  ): void {
    const { tx, ty } = this.computeClampedTarget(
      focusX,
      focusY,
      mapWidthTiles,
      mapHeightTiles,
      tileSize
    );
    this.x = Math.round(tx);
    this.y = Math.round(ty);
  }

  public follow(
    focusX: number,
    focusY: number,
    mapWidthTiles: number,
    mapHeightTiles: number,
    tileSize: number,
    dt: number
  ): void {
    const { tx, ty } = this.computeClampedTarget(
      focusX,
      focusY,
      mapWidthTiles,
      mapHeightTiles,
      tileSize
    );
    const lerp = Math.min(1, dt * 9.5);
    this.x += (tx - this.x) * lerp;
    this.y += (ty - this.y) * lerp;
    if (Math.abs(tx - this.x) < 0.15) this.x = tx;
    if (Math.abs(ty - this.y) < 0.15) this.y = ty;
  }

  public getSnappedOffset(): { ix: number; iy: number } {
    return {
      ix: Math.round(this.x),
      iy: Math.round(this.y),
    };
  }

  /**
   * Enter integer-snapped 2x world space (strictly disables smoothing).
   */
  public beginWorld(ctx: CanvasRenderingContext2D): { ix: number; iy: number } {
    ctx.imageSmoothingEnabled = false;
    const snapped = this.getSnappedOffset();
    ctx.save();
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-snapped.ix, -snapped.iy);
    return snapped;
  }

  /**
   * Restore native 1x (480x270) screen space for crisp HUD/dialogue rendering.
   */
  public endWorld(ctx: CanvasRenderingContext2D): void {
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
  }

  public worldToScreen(wx: number, wy: number): { sx: number; sy: number } {
    const { ix, iy } = this.getSnappedOffset();
    return {
      sx: Math.round((wx - ix) * this.zoom),
      sy: Math.round((wy - iy) * this.zoom),
    };
  }

  public renderFade(ctx: CanvasRenderingContext2D): void {
    const alpha = this.getFadeAlpha();
    if (alpha <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = HOMEBOUND_PALETTE.VOID;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    ctx.restore();
  }
}
