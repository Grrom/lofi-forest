/** Test-only commands that put a duck or frog on land or in water, bypassing its random decision. */
import { hash, type DuckNpcState } from './duckNpc';
import {
  emitRipple,
  findNearbyWaterPoint,
  nearestLandSpot,
  tryHopOutOfWater,
  type FrogNpcState,
} from './frogNpc';

export function sendDuckToBank(duck: DuckNpcState): boolean {
  if (duck.bankSpots.length === 0 || duck.state === 'onBank' || duck.state === 'toBank') return false;
  const bank = duck.bankSpots[Math.floor(hash(duck.seed, duck.step, 9201) * duck.bankSpots.length)]!;
  duck.state = 'toBank';
  duck.targetX = bank.x;
  duck.targetY = bank.y;
  duck.step += 1;
  return true;
}

export function sendDuckToWater(duck: DuckNpcState): boolean {
  if (duck.state !== 'onBank' && duck.state !== 'toBank') return false;
  let nearest: { x: number; y: number } | null = null;
  let nearestDist = Infinity;
  for (const w of duck.waypoints) {
    const d = Math.hypot(w.x - duck.x, w.y - duck.y);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = w;
    }
  }
  const target = nearest ?? { x: duck.homeX, y: duck.homeY };
  duck.state = 'paddling';
  duck.targetX = target.x;
  duck.targetY = target.y;
  duck.step += 1;
  return true;
}

export function sendFrogToWater(npc: FrogNpcState, nowMs: number): boolean {
  if (npc.state === 'swimming') return false;
  npc.swimStep += 1;
  const waterPt = findNearbyWaterPoint(npc);
  if (!waterPt) return false;
  npc.x = waterPt.x;
  npc.y = waterPt.y;
  npc.goalX = waterPt.x;
  npc.goalY = waterPt.y;
  npc.hopsLeft = 0;
  npc.hopAllowWater = false;
  npc.altitude = 0;
  npc.state = 'swimming';
  npc.pose = 'swim';
  emitRipple(npc, nowMs, waterPt.x, waterPt.y);
  npc.stateEndsAtMs = nowMs + 999_999_000; // held open; sendFrogToLand ends it on demand
  return true;
}

export function sendFrogToLand(npc: FrogNpcState, nowMs: number): boolean {
  if (npc.state !== 'swimming') return false;
  // End the held-open swim so stepFrogNpc paddles to the bank edge and leaps cleanly onto dry land.
  npc.stateEndsAtMs = nowMs;
  const land = nearestLandSpot(npc);
  tryHopOutOfWater(npc, land, nowMs);
  return true;
}
