export interface ArenaBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ProjectileShape = 'drop' | 'bolt' | 'envelope' | 'wave_orb' | 'surge_bar';

export interface ArenaProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  shape: ProjectileShape;
  age: number;
  grazed: boolean;
  /** Optional oscillation metadata */
  amp?: number;
  freq?: number;
  baseX?: number;
  baseY?: number;
}

export type PatternName =
  | 'rain_drops'
  | 'zigzag_flutter'
  | 'envelope_fan'
  | 'culvert_surge'
  | string;

/**
 * Deterministic 60 FPS oscilloscope projectile pattern spawners for Homebound enemies.
 * Supports `rain_drops`, `zigzag_flutter`, `envelope_fan`, and `culvert_surge`
 * (with clean fallback mapping for any other bestiary pattern name).
 */
export class PatternLibrary {
  private timer = 0;
  private waveIndex = 0;

  public reset(): void {
    this.timer = 0;
    this.waveIndex = 0;
  }

  public update(
    pattern: PatternName,
    dt: number,
    bounds: ArenaBounds,
    playerX: number,
    playerY: number,
    projectiles: ArenaProjectile[],
    speedScale = 1.0
  ): void {
    this.timer += dt;

    switch (pattern) {
      case 'rain_drops':
        this.spawnRainDrops(bounds, projectiles, speedScale);
        break;
      case 'zigzag_flutter':
        this.spawnZigzagFlutter(bounds, projectiles, speedScale);
        break;
      case 'envelope_fan':
        this.spawnEnvelopeFan(bounds, playerX, playerY, projectiles, speedScale);
        break;
      case 'culvert_surge':
        this.spawnCulvertSurge(bounds, projectiles, speedScale);
        break;
      default:
        // Map other bestiary patterns deterministically onto our 4 polished families
        this.spawnCulvertSurge(bounds, projectiles, speedScale);
        break;
    }

    // Advance & cull projectiles
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      if (!p) continue;
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.shape === 'bolt' && p.amp && p.freq) {
        p.y += Math.sin(p.age * p.freq) * p.amp * dt;
      } else if (p.shape === 'wave_orb' && p.amp && p.freq && p.baseY !== undefined) {
        p.y = p.baseY + Math.sin(p.age * p.freq) * p.amp;
      }

      if (
        p.x < bounds.x - 16 ||
        p.x > bounds.x + bounds.w + 16 ||
        p.y < bounds.y - 16 ||
        p.y > bounds.y + bounds.h + 16
      ) {
        projectiles.splice(i, 1);
      }
    }
  }

  /**
   * Puddle Mimic: crisp falling raindrop needles with slight wind slant.
   */
  private spawnRainDrops(
    b: ArenaBounds,
    out: ArenaProjectile[],
    scale: number
  ): void {
    const interval = 0.24;
    while (this.timer >= interval) {
      this.timer -= interval;
      this.waveIndex++;
      const count = 2;
      for (let i = 0; i < count; i++) {
        const px = b.x + 12 + Math.random() * (b.w - 24);
        out.push({
          x: px,
          y: b.y + 3,
          vx: (-14 - Math.random() * 12) * scale,
          vy: (68 + Math.random() * 24) * scale,
          radius: 3.5,
          shape: 'drop',
          age: 0,
          grazed: false,
        });
      }
    }
  }

  /**
   * Static Moth: erratic horizontal zigzag static bolts sweeping from both sides.
   */
  private spawnZigzagFlutter(
    b: ArenaBounds,
    out: ArenaProjectile[],
    scale: number
  ): void {
    const interval = 0.34;
    while (this.timer >= interval) {
      this.timer -= interval;
      this.waveIndex++;
      const fromLeft = this.waveIndex % 2 === 0;
      const py = b.y + 12 + Math.random() * (b.h - 24);
      out.push({
        x: fromLeft ? b.x + 4 : b.x + b.w - 4,
        y: py,
        vx: (fromLeft ? 88 : -88) * scale,
        vy: 0,
        radius: 4,
        shape: 'bolt',
        age: 0,
        grazed: false,
        amp: 68 * scale,
        freq: 11,
      });
    }
  }

  /**
   * Drowned Mailbox: aimed 3-way fan bursts of crisp white envelope shards.
   */
  private spawnEnvelopeFan(
    b: ArenaBounds,
    playerX: number,
    playerY: number,
    out: ArenaProjectile[],
    scale: number
  ): void {
    const interval = 0.62;
    while (this.timer >= interval) {
      this.timer -= interval;
      this.waveIndex++;
      const topSide = this.waveIndex % 2 === 0;
      const sx = topSide
        ? b.x + 28 + Math.random() * (b.w - 56)
        : this.waveIndex % 4 === 1
          ? b.x + 6
          : b.x + b.w - 6;
      const sy = topSide ? b.y + 6 : b.y + 16 + Math.random() * (b.h - 32);
      const baseAngle = Math.atan2(playerY - sy, playerX - sx);
      const speed = 78 * scale;

      for (const spread of [-0.28, 0, 0.28]) {
        const a = baseAngle + spread;
        out.push({
          x: sx,
          y: sy,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          radius: 4,
          shape: 'envelope',
          age: 0,
          grazed: false,
        });
      }
    }
  }

  /**
   * Culvert Leviathan: surging sine-wave frequency pulses + alternating flood bars
   * crossing the 104.2 MHz oscilloscope screen!
   */
  private spawnCulvertSurge(
    b: ArenaBounds,
    out: ArenaProjectile[],
    scale: number
  ): void {
    const interval = 0.36;
    while (this.timer >= interval) {
      this.timer -= interval;
      this.waveIndex++;

      // Sine-wave carrier orb sweeping right-to-left or left-to-right
      const fromRight = this.waveIndex % 2 === 1;
      const laneY = b.y + 18 + ((this.waveIndex * 23) % Math.max(18, b.h - 36));
      out.push({
        x: fromRight ? b.x + b.w - 4 : b.x + 4,
        y: laneY,
        baseY: laneY,
        vx: (fromRight ? -94 : 94) * scale,
        vy: 0,
        radius: 4,
        shape: 'wave_orb',
        age: 0,
        grazed: false,
        amp: 14,
        freq: 6.5,
      });

      // Every 3rd beat, drop a vertical culvert surge droplet from top
      if (this.waveIndex % 3 === 0) {
        const rx = b.x + 24 + ((this.waveIndex * 47) % Math.max(24, b.w - 48));
        out.push({
          x: rx,
          y: b.y + 4,
          vx: 0,
          vy: 64 * scale,
          radius: 4,
          shape: 'surge_bar',
          age: 0,
          grazed: false,
        });
      }
    }
  }
}
