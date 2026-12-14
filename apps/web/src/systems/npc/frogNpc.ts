// Pure, Pixi-free Frog NPC behavior & habitat spawning. Frogs come out when the ground is wet: they sit by the water and
// the puddles, croak now and then, hop from spot to spot, and spring away from anyone who walks up. Dry weather sends them
// back to dozing by the shore. They never vanish. Wall-clock driven (nowMs), like the other NPCs.

import { TILE_SIZE } from '@lofi/shared';
import { collectPuddleSites } from '../../engine/puddles';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { makeStandable, pathIsStandable, type StandableFn } from './standable';
import type { NpcWorldContext } from './types';

export type FrogBehaviorState = 'sitting' | 'croaking' | 'hopping' | 'swimming';
export type FrogPose = 'sit' | 'croak' | 'crouch' | 'leap' | 'swim';

export interface FrogSpot {
  x: number;
  y: number;
}

export interface FrogNpcState {
  id: string;
  kind: 'frog';
  seed: number;
  homeX: number;
  homeY: number;
  /** Shore and puddle spots this frog likes to hop between. */
  spots: readonly FrogSpot[];
  /** Ground-plane position, for Y-sorting. */
  x: number;
  y: number;
  /** Height above the ground in px, during a hop. */
  altitude: number;
  facing: 'left' | 'right';
  state: FrogBehaviorState;
  stateEndsAtMs: number;
  /** The hop in progress: where it started, where it is heading, when it left the ground, and how many remain. */
  hopFromX: number;
  hopFromY: number;
  hopToX: number;
  hopToY: number;
  hopStartMs: number;
  hopDurationMs: number;
  hopsLeft: number;
  /** The place the whole journey is heading for (the hops are legs of it). */
  goalX: number;
  goalY: number;
  /** 1 while the ground is wet and the frog is lively, 0 while it is dry and the frog is dozing. */
  activity: number;
  pose: FrogPose;
  /** Whether a spot is dry land a frog can sit on (never water, walls or trees). */
  canStand: StandableFn;
  /** Whether a point is open water the frog can enter for a swim break. */
  canSwim: (x: number, y: number) => boolean;
}

const ROAM_RADIUS_PX = 60;
const HOP_LENGTH_PX = 20;
const HOP_MS = 380;
const FLEE_HOP_MS = 280;
const CROUCH_MS = 140;
const FLEE_RADIUS_PX = 34;
const FLEE_PLAYER_SPEED = 14;
const HOP_HEIGHT_PX = 7;
/** Probability of a sitting frog choosing to hop into nearby water on each decision tick. */
const SWIM_PROB = 0.06;
/** How fast a frog glides through water once swimming, same idea as a duck's paddle speed. */
const SWIM_PX_PER_S = 9;

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export interface SpawnFrogsOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

const isWater = (gid: number) => gid === GID.WATER_0 || gid === GID.WATER_1;

/**
 * Deterministically spawns frogs on the shore (dry ground touching water) and beside the places puddles gather.
 * They are all tucked away until the ground gets wet.
 */
export function spawnFrogsForMap(map: ParsedTiledMap, options: SpawnFrogsOptions = {}): FrogNpcState[] {
  if (options.isInterior) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const maxCount = options.maxCount ?? Math.max(4, Math.min(10, Math.round((map.width * map.height) / 260)));
  const minSpacing = options.minSpacingPx ?? 72;
  const nowMs = options.nowMs ?? Date.now();

  const canStand = makeStandable(map);

  // Build canSwim closure: checks that the tile at (x,y) is water
  const canSwim = (x: number, y: number): boolean => {
    const tx = Math.floor(x / tw);
    const ty = Math.floor(y / th);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    return isWater(map.ground[ty * map.width + tx] ?? 0);
  };

  const candidates: Array<{ x: number; y: number; score: number }> = [];
  const nearWater = (tx: number, ty: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx, y = ty + dy;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        if (isWater(map.ground[y * map.width + x] ?? 0)) return true;
      }
    }
    return false;
  };
  for (let ty = 1; ty < map.height - 1; ty++) {
    for (let tx = 1; tx < map.width - 1; tx++) {
      const idx = ty * map.width + tx;
      if (isWater(map.ground[idx] ?? 0) || (map.entities[idx] ?? 0) !== 0 || (map.canopy[idx] ?? 0) !== 0) continue;
      if (!nearWater(tx, ty)) continue;
      const x = tx * tw + tw * (0.3 + hash(tx, ty, 6101) * 0.4), y = ty * th + th * (0.4 + hash(tx, ty, 6103) * 0.4);
      if (!canStand(x, y)) continue;
      candidates.push({ x, y, score: 3 + hash(tx, ty, 6105) * 2 });
    }
  }
  const puddleSpots: FrogSpot[] = collectPuddleSites(map).map((p) => ({ x: p.x, y: p.y }));
  for (const p of puddleSpots) {
    if (canStand(p.x, p.y + 4)) candidates.push({ x: p.x, y: p.y + 4, score: 2 + hash(Math.round(p.x), Math.round(p.y), 6107) * 2 });
  }
  const shoreSpots: FrogSpot[] = candidates.filter((c) => c.score >= 3).map((c) => ({ x: c.x, y: c.y }));

  candidates.sort((a, b) => b.score - a.score);
  const chosen: FrogNpcState[] = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    if (chosen.some((o) => Math.hypot(o.homeX - c.x, o.homeY - c.y) < minSpacing)) continue;
    const i = chosen.length;
    const seed = i + 1;
    const spots = [...puddleSpots, ...shoreSpots]
      .filter((s) => Math.hypot(s.x - c.x, s.y - c.y) <= ROAM_RADIUS_PX)
      .slice(0, 10);
    if (spots.length === 0) spots.push({ x: c.x, y: c.y });
    chosen.push({
      id: `frog_${i}`,
      kind: 'frog',
      seed,
      homeX: c.x,
      homeY: c.y,
      spots,
      x: c.x,
      y: c.y,
      altitude: 0,
      facing: hash(seed, 7, 6109) < 0.5 ? 'right' : 'left',
      state: 'sitting',
      stateEndsAtMs: nowMs + Math.round(hash(seed, 3, 6110) * 3000),
      hopFromX: c.x,
      hopFromY: c.y,
      hopToX: c.x,
      hopToY: c.y,
      hopStartMs: nowMs,
      hopDurationMs: HOP_MS,
      hopsLeft: 0,
      goalX: c.x,
      goalY: c.y,
      activity: 0,
      pose: 'sit',
      canStand,
      canSwim,
    });
  }
  return chosen;
}

/** How lively frogs are (0..1): they perk up as the ground gets wet and doze as it dries; never indoors. */
export function frogTargetActivity(ctx: NpcWorldContext): number {
  if (ctx.isInterior) return 0;
  const damp = Math.max(0, Math.min(1, ((ctx.soak ?? 0) - 0.12) / 0.2));
  return ctx.isRaining ? Math.max(damp, 0.7) : damp;
}

function startJourney(npc: FrogNpcState, goalX: number, goalY: number, nowMs: number, durationMs: number, allowWater = false): void {
  npc.goalX = goalX;
  npc.goalY = goalY;
  npc.hopsLeft = Math.max(1, Math.ceil(Math.hypot(goalX - npc.x, goalY - npc.y) / HOP_LENGTH_PX));
  if (!startHop(npc, nowMs, durationMs, allowWater)) settle(npc, nowMs);
}

/** Stop where it is and sit for a bit (a hop that would have landed in water or a wall ends the journey). */
function settle(npc: FrogNpcState, nowMs: number): void {
  npc.hopsLeft = 0;
  npc.state = 'sitting';
  npc.pose = 'sit';
  npc.altitude = 0;
  npc.stateEndsAtMs = nowMs + 1500 + Math.round(hash(npc.seed, Math.floor(nowMs / 1000), 6113) * 3500);
}

// How far each try may turn away from the straight line to the goal when something is in the way.
const HOP_TURNS = [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, Math.PI];

/** Plan the next leg of the journey, bending round water and walls; false when every direction is blocked.
 * When `allowWater` is true, landing in water is accepted as a valid hop destination. */
function startHop(npc: FrogNpcState, nowMs: number, durationMs: number, allowWater = false): boolean {
  const dx = npc.goalX - npc.x, dy = npc.goalY - npc.y;
  const dist = Math.hypot(dx, dy) || 1;
  const leg = Math.min(dist, HOP_LENGTH_PX);
  const base = Math.atan2(dy, dx);
  let found: { x: number; y: number } | null = null;
  for (const turn of HOP_TURNS) {
    const tx = npc.x + Math.cos(base + turn) * leg, ty = npc.y + Math.sin(base + turn) * leg;
    if (pathIsStandable(npc.canStand, npc.x, npc.y, tx, ty)) {
      found = { x: tx, y: ty };
      break;
    }
    // When allowWater is set, also accept landing in water (but only the destination tile, not the full path)
    if (allowWater && npc.canSwim(tx, ty)) {
      found = { x: tx, y: ty };
      break;
    }
  }
  if (!found) return false;
  npc.hopFromX = npc.x;
  npc.hopFromY = npc.y;
  npc.hopToX = found.x;
  npc.hopToY = found.y;
  if (Math.abs(found.x - npc.x) > 1) npc.facing = found.x >= npc.x ? 'right' : 'left';
  // a short crouch on the ground first, then the leap
  npc.hopStartMs = nowMs + CROUCH_MS;
  npc.hopDurationMs = durationMs;
  npc.state = 'hopping';
  return true;
}

/** Try to find a nearby water point a frog could hop into. Returns null when none in range. */
export function findNearbyWaterPoint(npc: FrogNpcState): { x: number; y: number } | null {
  // Try a handful of hop-length-scaled offsets in random directions (similar to birdNpc's flyDown candidate loop)
  const angles = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, (5 * Math.PI) / 4, (3 * Math.PI) / 2, (7 * Math.PI) / 4];
  for (const angle of angles) {
    for (let r = 1; r <= 2; r++) {
      const tx = npc.x + Math.cos(angle) * HOP_LENGTH_PX * r;
      const ty = npc.y + Math.sin(angle) * HOP_LENGTH_PX * r;
      if (npc.canSwim(tx, ty)) return { x: tx, y: ty };
    }
  }
  return null;
}

/** Find the nearest known land spot to return to after a swim. */
export function nearestLandSpot(npc: FrogNpcState): { x: number; y: number } {
  // Try spots, then home
  let best: { x: number; y: number } = { x: npc.homeX, y: npc.homeY };
  let bestDist = Math.hypot(npc.homeX - npc.x, npc.homeY - npc.y);
  for (const s of npc.spots) {
    if (!npc.canStand(s.x, s.y)) continue;
    const d = Math.hypot(s.x - npc.x, s.y - npc.y);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/**
 * Advance a single Frog NPC one step on wall-clock time. Frogs never appear or vanish: they live by the water all the
 * time. When the ground is wet they are lively (roaming to the puddles, croaking, hopping); when it is dry they hop
 * back to their spot on the shore and sit still, half asleep.
 */
export function stepFrogNpc(npc: FrogNpcState, ctx: NpcWorldContext): void {
  const awake = frogTargetActivity(ctx) > 0.01;
  npc.activity = awake ? 1 : 0;
  const hopping = npc.state === 'hopping';

  // spring away from anyone who walks up, wet or dry
  if (!hopping || npc.hopsLeft <= 0) {
    for (const p of ctx.players) {
      const dist = Math.hypot(npc.x - p.x, npc.y - p.y);
      if (dist < FLEE_RADIUS_PX && (p.speed >= FLEE_PLAYER_SPEED || p.action === 'walk' || p.action === 'run' || p.action === 'jump' || p.action === 'runjump')) {
        const dx = npc.x - p.x, dy = npc.y - p.y, len = Math.hypot(dx, dy) || 1;
        const fleeX = npc.x + (dx / len) * 34;
        const fleeY = npc.y + (dy / len) * 22;
        // Try land escape first
        const prevState = npc.state;
        const prevHopsLeft = npc.hopsLeft;
        startJourney(npc, fleeX, fleeY, ctx.nowMs, FLEE_HOP_MS, false);
        const landFled = npc.state === 'hopping' && (prevState !== 'hopping' || npc.hopsLeft !== prevHopsLeft);
        if (!landFled) {
          // Land escape blocked; try water escape (classic startled-frog-jumps-in behavior)
          startJourney(npc, fleeX, fleeY, ctx.nowMs, FLEE_HOP_MS, true);
        }
        break;
      }
    }
  }

  if (npc.state === 'hopping') {
    const u = (ctx.nowMs - npc.hopStartMs) / npc.hopDurationMs;
    if (u < 0) {
      npc.pose = 'crouch';
      npc.altitude = 0;
    } else if (u < 1) {
      npc.pose = 'leap';
      npc.x = npc.hopFromX + (npc.hopToX - npc.hopFromX) * u;
      npc.y = npc.hopFromY + (npc.hopToY - npc.hopFromY) * u;
      npc.altitude = Math.sin(u * Math.PI) * HOP_HEIGHT_PX;
    } else {
      npc.x = npc.hopToX;
      npc.y = npc.hopToY;
      npc.altitude = 0;
      npc.hopsLeft -= 1;

      // Check if we just hopped into water
      if (npc.canSwim(npc.x, npc.y)) {
        // Enter swimming state
        npc.state = 'swimming';
        npc.pose = 'swim';
        npc.altitude = 0;
        npc.hopsLeft = 0;
        npc.stateEndsAtMs = ctx.nowMs + 2000 + Math.round(hash(npc.seed, Math.floor(ctx.nowMs / 1000), 6125) * 4000);
        return;
      }

      if (npc.hopsLeft > 0 && Math.hypot(npc.goalX - npc.x, npc.goalY - npc.y) > 2 && startHop(npc, ctx.nowMs, npc.hopDurationMs)) {
        // on to the next leg
      } else {
        settle(npc, ctx.nowMs);
      }
    }
    return;
  }

  // Swimming: glide gently between nearby water points, like a duck paddling, then head back to shore.
  // No hopping (and so no 'leap' pose) while actually in the water.
  if (npc.state === 'swimming') {
    npc.pose = 'swim';
    npc.altitude = 0;
    if (ctx.nowMs >= npc.stateEndsAtMs) {
      // Hop back to nearest land spot
      const land = nearestLandSpot(npc);
      startJourney(npc, land.x, land.y, ctx.nowMs, HOP_MS, false);
      // If blocked (unusual), teleport back to home as a last resort
      const afterSwimState = npc.state as FrogBehaviorState;
      if (afterSwimState !== 'hopping') {
        npc.x = npc.homeX;
        npc.y = npc.homeY;
        settle(npc, ctx.nowMs);
      }
      return;
    }
    const dx = npc.goalX - npc.x, dy = npc.goalY - npc.y, dist = Math.hypot(dx, dy);
    if (dist < 3) {
      const next = findNearbyWaterPoint(npc);
      if (next) {
        npc.goalX = next.x;
        npc.goalY = next.y;
      }
    } else {
      const step = SWIM_PX_PER_S * Math.max(0, Math.min(0.25, ctx.dtSec));
      npc.x += (dx / dist) * Math.min(step, dist);
      npc.y += (dy / dist) * Math.min(step, dist);
      if (Math.abs(dx) > 1) npc.facing = dx >= 0 ? 'right' : 'left';
    }
    return;
  }

  npc.altitude = 0;

  // dry again: head back to the shore spot
  if (!awake && Math.hypot(npc.homeX - npc.x, npc.homeY - npc.y) >= 3) {
    startJourney(npc, npc.homeX, npc.homeY, ctx.nowMs, HOP_MS);
    return;
  }

  if (npc.state === 'croaking') {
    npc.pose = 'croak';
    if (ctx.nowMs >= npc.stateEndsAtMs) {
      npc.state = 'sitting';
      npc.pose = 'sit';
      npc.stateEndsAtMs = ctx.nowMs + 1800 + Math.round(hash(npc.seed, Math.floor(ctx.nowMs / 1000), 6115) * 3000);
    }
    return;
  }

  // sitting
  npc.pose = 'sit';
  if (ctx.nowMs < npc.stateEndsAtMs) return;

  // Occasional leisurely hop into nearby water: frogs enjoy a dip on dry days too, not just when lively from rain.
  if (hash(npc.seed, Math.floor(ctx.nowMs / 500), 6123) < SWIM_PROB) {
    const waterPt = findNearbyWaterPoint(npc);
    if (waterPt) {
      startJourney(npc, waterPt.x, waterPt.y, ctx.nowMs, HOP_MS, true);
      return;
    }
  }

  if (!awake) {
    // asleep: nothing to do but sit there
    npc.stateEndsAtMs = ctx.nowMs + 4000;
    return;
  }

  const roll = hash(npc.seed, Math.floor(ctx.nowMs / 500), 6117);
  if (roll < 0.35) {
    npc.state = 'croaking';
    npc.stateEndsAtMs = ctx.nowMs + 650;
  } else {
    const spot = npc.spots[Math.floor(hash(npc.seed, Math.floor(ctx.nowMs / 500), 6119) * npc.spots.length)]!;
    const near = Math.hypot(spot.x - npc.x, spot.y - npc.y) < 4;
    const a = hash(npc.seed, Math.floor(ctx.nowMs / 700), 6121) * Math.PI * 2;
    startJourney(npc, near ? npc.homeX + Math.cos(a) * 30 : spot.x, near ? npc.homeY + Math.sin(a) * 18 : spot.y, ctx.nowMs, HOP_MS);
  }
}

/**
 * Debug-only commands for manually sending a frog into the water or back onto land, bypassing the
 * usual random decision. Used by the dev NPC debug panel to demonstrate the behaviour on demand.
 */
export function debugSendFrogToWater(npc: FrogNpcState, nowMs: number): boolean {
  if (npc.state === 'swimming') return false;
  const waterPt = findNearbyWaterPoint(npc);
  if (!waterPt) return false;
  npc.x = waterPt.x;
  npc.y = waterPt.y;
  npc.goalX = waterPt.x;
  npc.goalY = waterPt.y;
  npc.altitude = 0;
  npc.state = 'swimming';
  npc.pose = 'swim';
  npc.stateEndsAtMs = nowMs + 999_999_000; // held open; debugSendFrogToLand ends it on demand
  return true;
}

export function debugSendFrogToLand(npc: FrogNpcState, nowMs: number): boolean {
  if (npc.state !== 'swimming') return false;
  const land = nearestLandSpot(npc);
  npc.x = land.x;
  npc.y = land.y;
  npc.altitude = 0;
  settle(npc, nowMs);
  return true;
}
