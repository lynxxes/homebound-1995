import {
  HOMEBOUND_PALETTE,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  type ZoneTheme,
} from './Palette';
import type { Camera } from './Camera';

export type LightKind =
  | 'warm_lamp'
  | 'safe_lantern'
  | 'window_warm'
  | 'crt_flicker'
  | 'cool_signal'
  | 'beacon_danger';

export interface LightSource {
  x: number;
  y: number;
  radius: number;
  kind: LightKind;
  color?: string;
  phase?: number;
}

interface RainStreak {
  x: number;
  y: number;
  speed: number;
  len: number;
}

interface PuddleRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
}

interface DriftSpeck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  cyan: boolean;
  phase: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) return [223, 138, 46];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Global Atmospheric Lighting, Micro-Animated Beacons & 1px Weather Engine.
 *
 * - Subtle dark ambient zone veil (`rgba(6, 8, 14, 0.30 - 0.45)`)
 * - Soft additive radial light pools in world space for lamps, windows, safe-zone
 *   lanterns (`#DF8A2E`), flickering CRT TVs & walkie signals (`#36B5CC`), and
 *   distant radio tower beacons (`#D63333`)
 * - Crisp 1px diagonal rain + tiny expanding puddle ripples outdoors
 * - Subtle drifting 1px CRT static specks in The Drift
 */
export class LightingEngine {
  private readonly rain: RainStreak[] = [];
  private readonly ripples: PuddleRipple[] = [];
  private readonly specks: DriftSpeck[] = [];
  private rippleSpawnTimer = 0;

  constructor() {
    for (let i = 0; i < 64; i++) {
      this.rain.push({
        x: Math.random() * VIRTUAL_WIDTH,
        y: Math.random() * VIRTUAL_HEIGHT,
        speed: 145 + Math.random() * 65,
        len: 4 + Math.floor(Math.random() * 4),
      });
    }

    for (let i = 0; i < 34; i++) {
      this.specks.push({
        x: Math.random() * VIRTUAL_WIDTH,
        y: Math.random() * VIRTUAL_HEIGHT,
        vx: (Math.random() - 0.5) * 14,
        vy: -5 - Math.random() * 9,
        cyan: i % 3 === 0,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public update(dt: number, theme: ZoneTheme): void {
    const hasRain = theme.weather === 'rain' || theme.weather === 'drift_rain';
    const hasDrift = theme.weather === 'drift_rain' || theme.weather === 'drift_static';

    if (hasRain) {
      for (const drop of this.rain) {
        drop.x -= drop.speed * 0.24 * dt;
        drop.y += drop.speed * dt;
        if (drop.y > VIRTUAL_HEIGHT + 8) {
          drop.y = -6 - Math.random() * 14;
          drop.x = Math.random() * (VIRTUAL_WIDTH + 48);
        }
        if (drop.x < -8) {
          drop.x = VIRTUAL_WIDTH + 8;
        }
      }

      // Spawn tiny expanding 1px puddle ripples on outdoor wet ground
      this.rippleSpawnTimer -= dt;
      if (this.rippleSpawnTimer <= 0 && this.ripples.length < 18) {
        this.rippleSpawnTimer = 0.08 + Math.random() * 0.14;
        this.ripples.push({
          x: Math.floor(Math.random() * VIRTUAL_WIDTH),
          y: Math.floor(42 + Math.random() * (VIRTUAL_HEIGHT - 56)),
          age: 0,
          maxAge: 0.45 + Math.random() * 0.25,
        });
      }
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const r = this.ripples[i]!;
        r.age += dt;
        if (r.age >= r.maxAge) {
          this.ripples.splice(i, 1);
        }
      }
    }

    if (hasDrift) {
      for (const s of this.specks) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.y < -4) {
          s.y = VIRTUAL_HEIGHT + 4;
          s.x = Math.random() * VIRTUAL_WIDTH;
        }
        if (s.x < -4) s.x = VIRTUAL_WIDTH + 4;
        if (s.x > VIRTUAL_WIDTH + 4) s.x = -4;
      }
    }
  }

  /**
   * Render distant blinking crimson radio tower silhouette on outdoor maps
   * (world-anchored horizon detail behind HUD, before ambient veil).
   */
  public renderDistantTowerBeacon(
    ctx: CanvasRenderingContext2D,
    theme: ZoneTheme,
    elapsed: number
  ): void {
    if (!theme.showTowerBeacon) return;
    // Blink at retro 2 Hz (solid on for 0.35s, off for 0.65s)
    const blinkOn = Math.floor(elapsed * 2) % 3 === 0;
    const tx = VIRTUAL_WIDTH - 42;
    const ty = 26;

    ctx.save();
    ctx.fillStyle = HOMEBOUND_PALETTE.VOID;
    // Crisp 1px distant radio mast silhouette
    ctx.fillRect(tx, ty, 1, 20);
    ctx.fillRect(tx - 2, ty + 7, 5, 1);
    ctx.fillRect(tx - 3, ty + 13, 7, 1);
    ctx.fillRect(tx - 4, ty + 18, 9, 2);

    ctx.fillStyle = HOMEBOUND_PALETTE.ARCH_DARK;
    ctx.fillRect(tx - 1, ty + 4, 3, 1);

    // Blinking crimson beacon tip
    ctx.fillStyle = blinkOn ? theme.dangerAccent : HOMEBOUND_PALETTE.ACCENT_DANGER_DARK;
    ctx.fillRect(tx - 1, ty - 2, 3, 2);
    if (blinkOn) {
      const [r, g, b] = hexToRgb(theme.dangerAccent);
      const grad = ctx.createRadialGradient(tx, ty - 1, 1, tx, ty - 1, 16);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.55)`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(tx, ty - 1, 16, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Render dark ambient zone veil + additive radial light pools + 1px weather particles.
   */
  public renderAtmosphere(
    ctx: CanvasRenderingContext2D,
    camera: Camera,
    theme: ZoneTheme,
    lights: readonly LightSource[],
    elapsed: number
  ): void {
    // 1. Subtle dark ambient tint per zone (rgba(6, 8, 14, 0.30 - 0.45))
    const [ar, ag, ab] = theme.ambientRgb;
    ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${theme.ambientAlpha.toFixed(2)})`;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // 2. Soft additive radial light pools in world space (quantized pulse at ~5 fps for retro feel)
    const retroStep = Math.floor(elapsed * 5) / 5;
    camera.beginWorld(ctx);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const light of lights) {
      const phase = light.phase ?? light.x * 0.13 + light.y * 0.07;
      let hex = light.color ?? theme.warmAccent;
      let intensity = 0.28;
      let radiusScale = 1;

      if (light.kind === 'crt_flicker') {
        hex = light.color ?? theme.coolAccent;
        // Crisp 5 fps CRT snow flicker
        const f = Math.sin(retroStep * 17.3 + phase) * 0.5 + 0.5;
        intensity = 0.16 + f * 0.12;
        radiusScale = 0.92 + f * 0.14;
      } else if (light.kind === 'safe_lantern') {
        hex = light.color ?? theme.warmAccent;
        const p = Math.sin(retroStep * 3.1 + phase) * 0.5 + 0.5;
        intensity = 0.26 + p * 0.1;
        radiusScale = 0.94 + p * 0.12;
      } else if (light.kind === 'warm_lamp' || light.kind === 'window_warm') {
        hex = light.color ?? theme.warmAccent;
        const p = Math.sin(retroStep * 2.4 + phase) * 0.5 + 0.5;
        intensity = light.kind === 'window_warm' ? 0.18 + p * 0.05 : 0.22 + p * 0.08;
        radiusScale = 0.95 + p * 0.08;
      } else if (light.kind === 'cool_signal') {
        hex = light.color ?? theme.coolAccent;
        const p = Math.sin(retroStep * 4.5 + phase) * 0.5 + 0.5;
        intensity = 0.18 + p * 0.12;
        radiusScale = 0.92 + p * 0.12;
      } else if (light.kind === 'beacon_danger') {
        hex = light.color ?? theme.dangerAccent;
        const blink = Math.floor(elapsed * 2 + phase) % 3 === 0;
        intensity = blink ? 0.34 : 0.07;
        radiusScale = blink ? 1.08 : 0.65;
      }

      const [r, g, b] = hexToRgb(hex);
      const lx = Math.round(light.x);
      const ly = Math.round(light.y);
      const rad = Math.max(4, Math.round(light.radius * radiusScale));
      const grad = ctx.createRadialGradient(lx, ly, 1, lx, ly, rad);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${intensity.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(intensity * 0.36).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(lx, ly, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    camera.endWorld(ctx);

    // 3. Distant radio tower beacon on outdoor zones
    this.renderDistantTowerBeacon(ctx, theme, elapsed);

    // 4. Crisp 1px weather particles in native 480x270 screen space
    this.renderWeather(ctx, theme, elapsed);
  }

  private renderWeather(
    ctx: CanvasRenderingContext2D,
    theme: ZoneTheme,
    elapsed: number
  ): void {
    const hasRain = theme.weather === 'rain' || theme.weather === 'drift_rain';
    const hasDrift = theme.weather === 'drift_rain' || theme.weather === 'drift_static';

    if (hasRain) {
      // Crisp 1px stepped diagonal rain streaks (zero antialiasing smear)
      ctx.fillStyle = 'rgba(242, 240, 230, 0.22)';
      for (const drop of this.rain) {
        const bx = Math.round(drop.x);
        const by = Math.round(drop.y);
        for (let step = 0; step < drop.len; step++) {
          ctx.fillRect(bx - Math.floor(step * 0.35), by + step, 1, 1);
        }
      }

      // Tiny expanding 1px puddle ripples (quantized to 3 crisp pixel ring stages)
      ctx.fillStyle = 'rgba(122, 130, 146, 0.35)';
      for (const rip of this.ripples) {
        const progress = rip.age / rip.maxAge;
        const rx = Math.round(rip.x);
        const ry = Math.round(rip.y);
        if (progress < 0.33) {
          ctx.fillRect(rx - 1, ry, 3, 1);
        } else if (progress < 0.68) {
          ctx.fillRect(rx - 2, ry - 1, 5, 1);
          ctx.fillRect(rx - 2, ry + 1, 5, 1);
          ctx.fillRect(rx - 3, ry, 1, 1);
          ctx.fillRect(rx + 3, ry, 1, 1);
        } else {
          ctx.fillRect(rx - 3, ry - 1, 2, 1);
          ctx.fillRect(rx + 2, ry - 1, 2, 1);
          ctx.fillRect(rx - 3, ry + 1, 2, 1);
          ctx.fillRect(rx + 2, ry + 1, 2, 1);
        }
      }
    }

    if (hasDrift) {
      const flickerTick = Math.floor(elapsed * 5);
      for (let i = 0; i < this.specks.length; i++) {
        const s = this.specks[i]!;
        if ((flickerTick + i) % 5 === 0) continue; // subtle CRT shimmer
        ctx.fillStyle = s.cyan ? 'rgba(54, 181, 204, 0.38)' : 'rgba(242, 240, 230, 0.24)';
        ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
      }
    }
  }
}
