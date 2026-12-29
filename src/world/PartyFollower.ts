import {
  advanceCharacterAnim,
  createCharacterAnimState,
  resolveCharacterId,
  type CharacterAnimState,
  type CharacterId,
} from '../render/CharacterSprites';
import type { FacingDir } from './MapTypes';

interface BreadcrumbSample {
  x: number;
  y: number;
  facing: FacingDir;
}

export interface ActivePartyFollower {
  id: string;
  charId: CharacterId;
  x: number;
  y: number;
  anim: CharacterAnimState;
}

/**
 * EarthBound / Mother 3-style ring-buffer party follower trail.
 *
 * Tracks a ring buffer of Sam's recent pixel positions & facing directions so
 * Danny (Prologue) and all future party members (Maya, Vesper, Rivet) walk
 * smoothly behind Sam in true 4 directions with synced 4-frame walk cycles,
 * and settle cleanly into idle breathing/blinking when Sam stops.
 */
export class PartyFollower {
  private readonly maxSamples = 180;
  private readonly trail: BreadcrumbSample[] = [];
  private readonly spacingPx: number;

  public members: ActivePartyFollower[] = [];

  // Convenience primary-follower properties (Danny / slot #1)
  public x = 0;
  public y = 0;
  public facing: FacingDir = 'down';
  public moving = false;
  public active = false;

  constructor(spacingPx = 18) {
    this.spacingPx = spacingPx;
  }

  /**
   * Synchronize active follower roster from the player's current party list
   * (excluding lead character `'sam'`). Preserves existing follower positions when unchanged.
   */
  public syncRoster(
    partyIds: readonly string[],
    leaderX: number,
    leaderY: number,
    leaderFacing: FacingDir
  ): void {
    const followerIds = partyIds.filter((id) => id !== 'sam');
    const sameOrder =
      followerIds.length === this.members.length &&
      followerIds.every((id, idx) => this.members[idx]?.id === id);

    this.active = followerIds.length > 0;
    if (sameOrder) return;

    const existing = new Map(this.members.map((m) => [m.id, m]));
    this.members = followerIds.map((id, idx) => {
      const prev = existing.get(id);
      if (prev) return prev;
      const dist = (idx + 1) * this.spacingPx;
      const ox = leaderFacing === 'left' ? dist : leaderFacing === 'right' ? -dist : 0;
      const oy = leaderFacing === 'up' ? dist : leaderFacing === 'down' ? -dist : 0;
      return {
        id,
        charId: resolveCharacterId(id),
        x: leaderX + ox,
        y: leaderY + oy,
        anim: createCharacterAnimState(leaderFacing, (idx + 1) * 0.9),
      };
    });

    if (this.trail.length === 0) {
      this.resetBehind(leaderX, leaderY, leaderFacing);
    } else {
      this.syncPrimaryFields();
    }
  }

  /**
   * Snap all active followers cleanly behind Sam (on map warp, room transition, or join).
   */
  public resetBehind(leaderX: number, leaderY: number, facing: FacingDir): void {
    this.trail.length = 0;
    const count = Math.max(1, this.members.length);
    const totalDist = count * this.spacingPx + 8;
    const dirX = facing === 'left' ? 1 : facing === 'right' ? -1 : 0;
    const dirY = facing === 'up' ? 1 : facing === 'down' ? -1 : 0;

    // Seed breadcrumb ring buffer backwards from farthest follower up to Sam
    for (let d = totalDist; d >= 0; d -= 2) {
      this.trail.push({
        x: leaderX + dirX * d,
        y: leaderY + dirY * d,
        facing,
      });
    }

    this.members.forEach((m, idx) => {
      const dist = (idx + 1) * this.spacingPx;
      m.x = leaderX + dirX * dist;
      m.y = leaderY + dirY * dist;
      m.anim.facing = facing;
      m.anim.moving = false;
      m.anim.walkFrame = 0;
      m.anim.walkTimer = 0;
    });

    this.syncPrimaryFields();
  }

  private sampleTrailAtDistance(distancePx: number): BreadcrumbSample | null {
    let accum = 0;
    for (let i = this.trail.length - 1; i > 0; i--) {
      const a = this.trail[i];
      const b = this.trail[i - 1];
      if (!a || !b) continue;
      const segLen = Math.hypot(a.x - b.x, a.y - b.y);
      if (accum + segLen >= distancePx) {
        const remain = distancePx - accum;
        const t = segLen > 0.001 ? remain / segLen : 0;
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          facing: b.facing,
        };
      }
      accum += segLen;
    }
    return this.trail[0] ?? null;
  }

  /**
   * Update breadcrumb trail & all follower positions + 4-direction walk/idle states.
   */
  public update(
    leaderX: number,
    leaderY: number,
    leaderFacing: FacingDir,
    leaderMoving: boolean,
    sprinting: boolean,
    dt: number
  ): void {
    if (!this.active || this.members.length === 0) return;

    const last = this.trail[this.trail.length - 1];
    if (!last) {
      this.resetBehind(leaderX, leaderY, leaderFacing);
      return;
    }

    const movedDist = Math.hypot(leaderX - last.x, leaderY - last.y);
    if (movedDist >= 1.25) {
      this.trail.push({ x: leaderX, y: leaderY, facing: leaderFacing });
      if (this.trail.length > this.maxSamples) {
        this.trail.shift();
      }
    }

    this.members.forEach((member, idx) => {
      const desired = this.sampleTrailAtDistance((idx + 1) * this.spacingPx);
      if (!desired) return;

      const dx = desired.x - member.x;
      const dy = desired.y - member.y;
      const dist = Math.hypot(dx, dy);

      if (dist > 0.45) {
        const lerp = Math.min(1, dt * (sprinting ? 20 : 15));
        member.x += dx * lerp;
        member.y += dy * lerp;

        if (Math.abs(dx) > Math.abs(dy) + 0.15) {
          member.anim.facing = dx < 0 ? 'left' : 'right';
        } else if (Math.abs(dy) > 0.15) {
          member.anim.facing = dy < 0 ? 'up' : 'down';
        } else {
          member.anim.facing = desired.facing;
        }
        advanceCharacterAnim(member.anim, true, sprinting, dt);
      } else {
        member.x = desired.x;
        member.y = desired.y;
        // When Sam stops completely, settle smoothly to idle
        advanceCharacterAnim(member.anim, leaderMoving && dist > 0.2, sprinting, dt);
      }
    });

    this.syncPrimaryFields();
  }

  private syncPrimaryFields(): void {
    const first = this.members[0];
    if (first) {
      this.x = first.x;
      this.y = first.y;
      this.facing = first.anim.facing;
      this.moving = first.anim.moving;
    }
  }
}
