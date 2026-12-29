import { AudioManager } from '../audio/AudioManager';
import { InputManager } from '../engine/InputManager';
import {
  FONT_UI,
  PALETTE,
  drawPixelText,
} from '../engine/Palette';
import { SpriteCache } from '../engine/SpriteCache';
import {
  PatternLibrary,
  type ArenaBounds,
  type ArenaProjectile,
  type PatternName,
} from './PatternLibrary';

export interface DodgeStats {
  hitsTaken: number;
  grazes: number;
  hzGained: number;
}

export interface OscilloscopeArenaCallbacks {
  onPlayerHit: (damage: number) => void;
  onGraze: (hzGain: number) => void;
  onFinish: (stats: DodgeStats) => void;
}

/**
 * Real-time 60 FPS Oscilloscope Dodge Arena matching
 * `27_Battle_Screen_Mockup_Homebound_v2.jpg`:
 *  - Player pilots the glowing Amber Cassette icon (`vfx_cassette_soul.png`)
 *    inside the `FREQ: 104.2 MHz` oscilloscope window for 5 seconds.
 *  - Crisp white waveform projectiles spawned via PatternLibrary.
 *  - Grazing close to waves recovers +2 HZ with a cyan spark popup.
 */
export class OscilloscopeArena {
  private readonly input: InputManager;
  private readonly audio: AudioManager;
  private readonly sprites: SpriteCache;
  private readonly patterns = new PatternLibrary();

  private active = false;
  private duration = 5.0;
  private remaining = 0;
  private patternName: PatternName = 'culvert_surge';
  private baseDamage = 12;
  private speedScale = 1.0;

  private bounds: ArenaBounds = { x: 18, y: 136, w: 314, h: 72 };
  private playerX = 175;
  private playerY = 172;
  private invulnTimer = 0;

  private readonly projectiles: ArenaProjectile[] = [];
  private readonly grazePopups: Array<{ x: number; y: number; timer: number }> = [];
  private stats: DodgeStats = { hitsTaken: 0, grazes: 0, hzGained: 0 };
  private callbacks: OscilloscopeArenaCallbacks | null = null;
  private elapsed = 0;

  constructor(input: InputManager, audio: AudioManager, sprites: SpriteCache) {
    this.input = input;
    this.audio = audio;
    this.sprites = sprites;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getRemainingRatio(): number {
    if (!this.active || this.duration <= 0) return 0;
    return Math.max(0, Math.min(1, this.remaining / this.duration));
  }

  public start(
    bounds: ArenaBounds,
    options: {
      pattern: PatternName;
      durationSec?: number;
      baseDamage: number;
      speedScale?: number;
    },
    callbacks: OscilloscopeArenaCallbacks
  ): void {
    this.bounds = bounds;
    this.patternName = options.pattern;
    this.duration = options.durationSec ?? 5.0;
    this.remaining = this.duration;
    this.baseDamage = options.baseDamage;
    this.speedScale = options.speedScale ?? 1.0;

    this.playerX = bounds.x + bounds.w / 2;
    this.playerY = bounds.y + bounds.h / 2;
    this.invulnTimer = 0.35;
    this.projectiles.length = 0;
    this.grazePopups.length = 0;
    this.stats = { hitsTaken: 0, grazes: 0, hzGained: 0 };
    this.patterns.reset();
    this.callbacks = callbacks;
    this.active = true;
    this.elapsed = 0;
  }

  public stop(): void {
    this.active = false;
    this.projectiles.length = 0;
    this.callbacks = null;
  }

  public update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    this.remaining -= dt;
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    // 1. Move glowing Amber Cassette Soul inside oscilloscope bounds
    let dx = 0;
    let dy = 0;
    if (this.input.isDown('left')) dx -= 1;
    if (this.input.isDown('right')) dx += 1;
    if (this.input.isDown('up')) dy -= 1;
    if (this.input.isDown('down')) dy += 1;
    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.SQRT2;
      dx *= inv;
      dy *= inv;
    }

    if (this.input.isJustPressed('cancel')) {
      this.audio.playSfx('guard_brace');
    }
    const focusSlow = this.input.isDown('cancel') ? 0.62 : 1.0;
    const speed = 112 * focusSlow;
    const marginX = 10;
    const marginY = 8;

    this.playerX = Math.max(
      this.bounds.x + marginX,
      Math.min(this.bounds.x + this.bounds.w - marginX, this.playerX + dx * speed * dt)
    );
    this.playerY = Math.max(
      this.bounds.y + marginY,
      Math.min(this.bounds.y + this.bounds.h - marginY, this.playerY + dy * speed * dt)
    );

    // 2. Spawn & advance projectiles
    this.patterns.update(
      this.patternName,
      dt,
      this.bounds,
      this.playerX,
      this.playerY,
      this.projectiles,
      this.speedScale
    );

    // 3. Tight hitbox collision + generous Graze ring (+2 HZ)
    const hitRadius = 4.2;
    const grazeRadius = 14.5;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      const dist = Math.hypot(p.x - this.playerX, p.y - this.playerY);

      if (dist <= hitRadius + p.radius) {
        if (this.invulnTimer <= 0) {
          this.invulnTimer = 0.65;
          this.stats.hitsTaken++;
          this.audio.playSfx('player_hurt');
          this.callbacks?.onPlayerHit(this.baseDamage);
        }
        this.projectiles.splice(i, 1);
        continue;
      }

      if (!p.grazed && dist <= grazeRadius + p.radius) {
        p.grazed = true;
        this.stats.grazes++;
        this.stats.hzGained += 2;
        this.grazePopups.push({ x: this.playerX, y: this.playerY - 10, timer: 0.55 });
        this.audio.playSfx('ui_cursor', { pitch: 1.45 });
        this.callbacks?.onGraze(2);
      }
    }

    // Update graze popups
    for (let i = this.grazePopups.length - 1; i >= 0; i--) {
      const gp = this.grazePopups[i];
      if (!gp) continue;
      gp.timer -= dt;
      gp.y -= 18 * dt;
      if (gp.timer <= 0) this.grazePopups.splice(i, 1);
    }

    // 4. Finish dodge window cleanly
    if (this.remaining <= 0) {
      const doneStats = { ...this.stats };
      const cb = this.callbacks;
      this.active = false;
      this.projectiles.length = 0;
      this.callbacks = null;
      cb?.onFinish(doneStats);
    }
  }

  public render(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;

    const b = this.bounds;
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.x, b.y, b.w, b.h);
    ctx.clip();

    // Subtle live background carrier waveform inside oscilloscope
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const midY = b.y + b.h / 2;
    for (let x = b.x; x <= b.x + b.w; x += 3) {
      const norm = (x - b.x) / b.w;
      const wave =
        Math.sin(norm * 24 + this.elapsed * 9) * 7 +
        Math.sin(norm * 55 - this.elapsed * 14) * 3;
      const py = midY + wave;
      if (x === b.x) ctx.moveTo(x, py);
      else ctx.lineTo(x, py);
    }
    ctx.stroke();

    // Render crisp white waveform projectiles
    for (const p of this.projectiles) {
      this.drawProjectile(ctx, p);
    }

    // Render glowing Amber Cassette Icon (`vfx_cassette_soul.png`)
    const blinkHide = this.invulnTimer > 0 && Math.floor(this.elapsed * 20) % 2 === 0;
    if (!blinkHide) {
      // Soft amber aura halo
      ctx.fillStyle = 'rgba(224, 145, 50, 0.22)';
      ctx.beginPath();
      ctx.arc(Math.round(this.playerX), Math.round(this.playerY), 10, 0, Math.PI * 2);
      ctx.fill();

      const drew = this.sprites.draw(
        ctx,
        'sprites/party/battle/vfx_cassette_soul.png',
        Math.round(this.playerX - 9),
        Math.round(this.playerY - 8),
        18,
        16
      );
      if (!drew) {
        ctx.fillStyle = PALETTE.AMBER;
        ctx.fillRect(Math.round(this.playerX - 7), Math.round(this.playerY - 5), 14, 10);
      }
    }

    // Cyan `+2 HZ` graze popups
    for (const gp of this.grazePopups) {
      drawPixelText(ctx, '+2 HZ', gp.x, gp.y, {
        font: FONT_UI,
        size: 7,
        color: PALETTE.CYAN,
        align: 'center',
        shadow: true,
      });
    }

    // Remaining dodge timer bar along bottom of oscilloscope
    const ratio = this.getRemainingRatio();
    ctx.fillStyle = PALETTE.SLATE;
    ctx.fillRect(b.x + 6, b.y + b.h - 4, b.w - 12, 2);
    ctx.fillStyle = PALETTE.CYAN;
    ctx.fillRect(b.x + 6, b.y + b.h - 4, Math.round((b.w - 12) * ratio), 2);

    ctx.restore();
  }

  private drawProjectile(ctx: CanvasRenderingContext2D, p: ArenaProjectile): void {
    const px = Math.round(p.x);
    const py = Math.round(p.y);

    if (p.shape === 'drop') {
      // Crisp white raindrop waveform needle
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px, py - 4, 2, 8);
      ctx.fillRect(px - 1, py + 1, 4, 3);
      ctx.fillStyle = PALETTE.CYAN;
      ctx.fillRect(px, py - 5, 1, 2);
    } else if (p.shape === 'bolt') {
      // Jagged white static shard
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px - 4, py - 1, 8, 2);
      ctx.fillRect(px - 2, py - 3, 4, 6);
      ctx.fillStyle = PALETTE.CYAN;
      ctx.fillRect(px - 1, py - 1, 2, 2);
    } else if (p.shape === 'envelope') {
      // Crisp 1-bit pixel envelope
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px - 5, py - 3, 10, 7);
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(px - 4, py - 2, 8, 5);
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px - 3, py - 1, 2, 1);
      ctx.fillRect(px - 1, py, 2, 1);
      ctx.fillRect(px + 1, py - 1, 2, 1);
    } else if (p.shape === 'surge_bar') {
      // Vertical frequency pulse bar
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px - 2, py - 6, 4, 12);
      ctx.fillStyle = PALETTE.CYAN;
      ctx.fillRect(px - 1, py - 4, 2, 8);
    } else {
      // `wave_orb`: glowing oscilloscope spike node
      ctx.fillStyle = PALETTE.WHITE;
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillRect(px - 5, py, 10, 1);
      ctx.fillRect(px, py - 5, 1, 10);
      ctx.fillStyle = PALETTE.BLACK;
      ctx.fillRect(px - 1, py - 1, 2, 2);
    }
  }
}
