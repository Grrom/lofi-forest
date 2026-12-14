// How long each player has been sitting or standing quietly. Birds trust the ones who stay put.
// Wall-clock based, and keyed by position because NPC player samples carry no identity.

import type { NpcPlayerSample } from './types';

const SAME_SPOT_PX = 4;
const MOVING_ACTIONS = new Set(['walk', 'run', 'jump', 'runjump', 'swim']);

export function isMoving(p: NpcPlayerSample): boolean {
  return p.speed >= 1 || MOVING_ACTIONS.has(p.action);
}

export class StillnessTracker {
  private spots: Array<{ x: number; y: number; sinceMs: number }> = [];

  /** The same players, each stamped with how long they have been still. */
  public update(players: readonly NpcPlayerSample[], nowMs: number): NpcPlayerSample[] {
    const next: Array<{ x: number; y: number; sinceMs: number }> = [];
    const stamped = players.map((p) => {
      if (isMoving(p)) return { ...p, stillMs: 0 };
      const before = this.spots.find((s) => Math.hypot(s.x - p.x, s.y - p.y) <= SAME_SPOT_PX);
      const sinceMs = before?.sinceMs ?? nowMs;
      next.push({ x: p.x, y: p.y, sinceMs });
      return { ...p, stillMs: nowMs - sinceMs };
    });
    this.spots = next;
    return stamped;
  }
}
