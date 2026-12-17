// Pure, Pixi-free Frog NPC behavior & habitat spawning. Frogs come out when the ground is wet: they sit by the water and
// the puddles, croak now and then, hop from spot to spot, and spring away from anyone who walks up. Dry weather sends them
// back to dozing by the shore until they leave (see spawnRules.ts for when they turn up and go). Wall-clock driven (nowMs), like the other NPCs.

import { TILE_SIZE } from '@lofi/shared';
import { collectPuddleSites } from '../../engine/puddles';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { bankAt, isWater, isWet } from '../shore';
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
  /** True while the current journey is heading into water. */
  hopAllowWater: boolean;
  /** The place the whole journey is heading for (the hops are legs of it). */
  goalX: number;
  goalY: number;
  /** Counter bumped on each swim waypoint choice so directions vary deterministically. */
  swimStep: number;
  /** Until when a startled swimming frog paddles faster away from a player. */
  swimFleeUntilMs: number;
  /** When and where the latest water surface ripple ring started (-Infinity when none). */
  ringBornAtMs: number;
  ringX: number;
  ringY: number;
  /** When and where the frog last landed in the water from a leap (-Infinity when never). */
  splashBornAtMs: number;
  splashX: number;
  splashY: number;
  /** 1 while the ground is wet and the frog is lively, 0 while it is dry and the frog is dozing. */
  activity: number;
  pose: FrogPose;
  /** Whether a spot is dry land a frog can sit on (never water, walls or trees). */
  canStand: StandableFn;
  /** Whether a point is open water past the drawn bank where the full swimming frog silhouette fits in water. */
  canSwim: (x: number, y: number) => boolean;
  /** Whether a point lies on an unblocked water tile (including its shoreline bank overhang, for airborne shore leaps). */
  isWaterTile: (x: number, y: number) => boolean;
}

const ROAM_RADIUS_PX = 60;
const HOP_LENGTH_PX = 20;
/** Max distance of a single splash-leap arcing across the drawn shoreline bank between dry land and open water. */
const WATER_LEAP_PX = 34;
const HOP_MS = 380;
const FLEE_HOP_MS = 280;
const CROUCH_MS = 140;
const FLEE_RADIUS_PX = 34;
const FLEE_PLAYER_SPEED = 14;
const HOP_HEIGHT_PX = 7;
const WATER_LEAP_HEIGHT_PX = 9;
/** Probability of a sitting frog choosing to hop into nearby water on each decision tick. */
const SWIM_PROB = 0.06;
/** How fast a frog glides through water once swimming, same idea as a duck's paddle speed. */
const SWIM_PX_PER_S = 9;
const SWIM_FLEE_PX_PER_S = 22;

/**
 * Sample offsets covering every rendered pixel of the 12x10 bottom-anchored `swim` pose (head + 1px sel-out + 1px bob
 * and waterline). Requiring `isWet` across all of them keeps swimming frogs completely off curved grass/dirt banks
 * and away from wooden bridge/pier planks.
 */
const SWIM_BOX_OFFSETS = [
  [0, 0],
  [-6.5, 0],
  [6.5, 0],
  [0, -5.5],
  [-6.5, -5.5],
  [6.5, -5.5],
  [0, -2.5],
  [-6.5, -2.5],
  [6.5, -2.5],
  [0, 2],
  [-6.5, 2],
  [6.5, 2],
] as const;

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

  // Precompute per-tile shoreline bank masks (-1 for non-water tiles) so canSwim matches WorldArt's drawn banks.
  const bankMasks = new Int16Array(map.width * map.height);
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const idx = ty * map.width + tx;
      bankMasks[idx] = isWater(map.ground[idx] ?? 0)
        ? bankAt(map.ground, map.width, map.height, tx, ty).mask
        : -1;
    }
  }

  const isWaterTile = (x: number, y: number): boolean => {
    const tx = Math.floor(x / tw);
    const ty = Math.floor(y / th);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const idx = ty * map.width + tx;
    return bankMasks[idx]! >= 0 && (map.entities[idx] ?? 0) === 0;
  };

  const pointIsOpenWater = (x: number, y: number): boolean => {
    const tx = Math.floor(x / tw);
    const ty = Math.floor(y / th);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const idx = ty * map.width + tx;
    const mask = bankMasks[idx]!;
    if (mask < 0 || (map.entities[idx] ?? 0) !== 0) return false;
    return isWet(mask, x - tx * tw, y - ty * th);
  };

  const canSwim = (x: number, y: number): boolean =>
    SWIM_BOX_OFFSETS.every(([ox, oy]) => pointIsOpenWater(x + ox, y + oy));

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
      hopAllowWater: false,
      goalX: c.x,
      goalY: c.y,
      swimStep: 0,
      swimFleeUntilMs: -Infinity,
      ringBornAtMs: -Infinity,
      splashBornAtMs: -Infinity,
      splashX: c.x,
      splashY: c.y,
      ringX: c.x,
      ringY: c.y,
      activity: 0,
      pose: 'sit',
      canStand,
      canSwim,
      isWaterTile,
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

export function emitRipple(npc: FrogNpcState, nowMs: number, x = npc.x, y = npc.y): void {
  npc.ringBornAtMs = nowMs;
  npc.ringX = x;
  npc.ringY = y;
}

/** True when every 3px sample along a swim glide stays in open swimmable water (never cutting across banks or bends). */
export function pathCanSwim(canSwim: (x: number, y: number) => boolean, x0: number, y0: number, x1: number, y1: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (!canSwim(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
  }
  return true;
}

/**
 * True when an airborne leap from dry land `(x0, y0)` into open water `(x1, y1)` crosses only standable ground
 * followed monotonically by water tile pixels (flying over the drawn bank overhang without crossing walls, trees or piers).
 */
function isClearShoreEntry(npc: FrogNpcState, x0: number, y0: number, x1: number, y1: number): boolean {
  if (!npc.canSwim(x1, y1)) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
  let enteredWater = false;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    if (npc.isWaterTile(px, py)) {
      enteredWater = true;
      continue;
    }
    if (!enteredWater && npc.canStand(px, py)) continue;
    return false;
  }
  return enteredWater;
}

/**
 * True when an airborne leap from open water `(x0, y0)` onto dry land `(x1, y1)` crosses only water tile pixels
 * (including the drawn bank overhang) followed monotonically by standable land.
 */
function isClearShoreExit(npc: FrogNpcState, x0: number, y0: number, x1: number, y1: number): boolean {
  if (!npc.canStand(x1, y1)) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
  let leftWater = false;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const px = x0 + (x1 - x0) * t;
    const py = y0 + (y1 - y0) * t;
    if (!leftWater && npc.isWaterTile(px, py)) continue;
    if (npc.canStand(px, py)) {
      leftWater = true;
      continue;
    }
    return false;
  }
  return leftWater;
}

function startJourney(npc: FrogNpcState, goalX: number, goalY: number, nowMs: number, durationMs: number, allowWater = false): void {
  npc.goalX = goalX;
  npc.goalY = goalY;
  npc.hopAllowWater = allowWater;
  npc.hopsLeft = Math.max(1, Math.ceil(Math.hypot(goalX - npc.x, goalY - npc.y) / HOP_LENGTH_PX) + (allowWater ? 1 : 0));
  if (!startHop(npc, nowMs, durationMs, allowWater)) settle(npc, nowMs);
}

/** Stop where it is and sit for a bit (only ever used on standable dry ground). */
function settle(npc: FrogNpcState, nowMs: number): void {
  npc.hopsLeft = 0;
  npc.hopAllowWater = false;
  npc.state = 'sitting';
  npc.pose = 'sit';
  npc.altitude = 0;
  npc.stateEndsAtMs = nowMs + 1500 + Math.round(hash(npc.seed, Math.floor(nowMs / 1000), 6113) * 3500);
}

// How far each try may turn away from the straight line to the goal when something is in the way.
const HOP_TURNS = [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.1, -2.1, Math.PI];

/** Plan the next leg of a land journey, bending round water and walls; false when every direction is blocked.
 * When `allowWater` is true, leaps cleanly over the drawn shoreline bank directly into open `canSwim` water
 * (or takes a short dry-land approach hop to the bank lip first if open water is further away). */
function startHop(npc: FrogNpcState, nowMs: number, durationMs: number, allowWater = false): boolean {
  const dx = npc.goalX - npc.x, dy = npc.goalY - npc.y;
  const dist = Math.hypot(dx, dy) || 1;
  const base = Math.atan2(dy, dx);
  let found: { x: number; y: number } | null = null;

  if (allowWater) {
    // 1. Prefer a single clean splash-leap straight over the bank overhang into open swimmable water.
    const leapLengths = dist <= WATER_LEAP_PX ? [dist, 24, 28, 34] : [26, 30, 34];
    outerLeap: for (const turn of HOP_TURNS) {
      const ca = Math.cos(base + turn);
      const sa = Math.sin(base + turn);
      for (const len of leapLengths) {
        if (len < 6 || len > WATER_LEAP_PX) continue;
        const tx = npc.x + ca * len;
        const ty = npc.y + sa * len;
        if (isClearShoreEntry(npc, npc.x, npc.y, tx, ty)) {
          found = { x: tx, y: ty };
          break outerLeap;
        }
      }
    }

    // 2. If open water is still > 1 leap away, hop up to the dry bank lip first (never stopping on the bank overhang).
    if (!found) {
      outerApproach: for (const turn of HOP_TURNS) {
        const ca = Math.cos(base + turn);
        const sa = Math.sin(base + turn);
        for (const len of [Math.min(dist, HOP_LENGTH_PX), 14, 10, 6]) {
          if (len < 4) continue;
          const tx = npc.x + ca * len;
          const ty = npc.y + sa * len;
          if (pathIsStandable(npc.canStand, npc.x, npc.y, tx, ty)) {
            found = { x: tx, y: ty };
            break outerApproach;
          }
        }
      }
    }
  } else {
    const leg = Math.min(dist, HOP_LENGTH_PX);
    for (const turn of HOP_TURNS) {
      const tx = npc.x + Math.cos(base + turn) * leg, ty = npc.y + Math.sin(base + turn) * leg;
      if (pathIsStandable(npc.canStand, npc.x, npc.y, tx, ty)) {
        found = { x: tx, y: ty };
        break;
      }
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

/**
 * When a swimming frog has reached the inner edge of the bank, leap directly from open water over the bank
 * slope onto standable dry land (skipping the dry-land crouch pose while in water).
 */
export function tryHopOutOfWater(npc: FrogNpcState, land: { x: number; y: number }, nowMs: number): boolean {
  const dx = land.x - npc.x;
  const dy = land.y - npc.y;
  const dist = Math.hypot(dx, dy) || 1;
  const base = Math.atan2(dy, dx);
  const leapLengths = dist <= WATER_LEAP_PX ? [dist, 22, 26, 30, 34, 18] : [24, 28, 32, 34, 20];

  for (const turn of HOP_TURNS) {
    const ca = Math.cos(base + turn);
    const sa = Math.sin(base + turn);
    for (const len of leapLengths) {
      if (len < 6 || len > WATER_LEAP_PX) continue;
      const tx = npc.x + ca * len;
      const ty = npc.y + sa * len;
      if (isClearShoreExit(npc, npc.x, npc.y, tx, ty)) {
        emitRipple(npc, nowMs, npc.x, npc.y);
        npc.hopFromX = npc.x;
        npc.hopFromY = npc.y;
        npc.hopToX = tx;
        npc.hopToY = ty;
        npc.goalX = land.x;
        npc.goalY = land.y;
        npc.hopAllowWater = false;
        npc.hopsLeft = 1 + Math.ceil(Math.hypot(land.x - tx, land.y - ty) / HOP_LENGTH_PX);
        if (Math.abs(tx - npc.x) > 1) npc.facing = tx >= npc.x ? 'right' : 'left';
        // Launch immediately from water without showing a dry-land standing crouch on the surface.
        npc.hopStartMs = nowMs;
        npc.hopDurationMs = HOP_MS;
        npc.state = 'hopping';
        npc.pose = 'leap';
        return true;
      }
    }
  }
  return false;
}

const COMPASS_16 = Array.from({ length: 16 }, (_, i) => (i * Math.PI * 2) / 16);

function orderedAngles(npc: FrogNpcState, preferAngle?: number): number[] {
  if (preferAngle !== undefined) {
    return [...COMPASS_16].sort((a, b) => {
      const da = Math.abs(Math.atan2(Math.sin(a - preferAngle), Math.cos(a - preferAngle)));
      const db = Math.abs(Math.atan2(Math.sin(b - preferAngle), Math.cos(b - preferAngle)));
      return da - db;
    });
  }
  const offset = Math.floor(hash(npc.seed, npc.swimStep, 6131) * COMPASS_16.length);
  return COMPASS_16.map((_, i) => COMPASS_16[(i + offset) % COMPASS_16.length]!);
}

/**
 * Try to find a nearby open-water point (`canSwim`). When already in water, requires an unobstructed
 * straight swim path (`pathCanSwim`) so the frog never glides across curved banks or corners.
 */
export function findNearbyWaterPoint(npc: FrogNpcState, preferAngle?: number): { x: number; y: number } | null {
  const angles = orderedAngles(npc, preferAngle);
  if (npc.state === 'swimming' || npc.canSwim(npc.x, npc.y)) {
    for (const angle of angles) {
      for (const dist of [24, 16, 34]) {
        const tx = npc.x + Math.cos(angle) * dist;
        const ty = npc.y + Math.sin(angle) * dist;
        if (pathCanSwim(npc.canSwim, npc.x, npc.y, tx, ty)) return { x: tx, y: ty };
      }
    }
    return null;
  }

  // From land: prefer an open-water spot reachable in a single bank-clearing splash-leap, then 2-hop spots.
  let twoHopFallback: { x: number; y: number } | null = null;
  for (const angle of angles) {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    for (const dist of [22, 28, 34]) {
      const tx = npc.x + ca * dist;
      const ty = npc.y + sa * dist;
      if (isClearShoreEntry(npc, npc.x, npc.y, tx, ty)) return { x: tx, y: ty };
    }
    if (!twoHopFallback) {
      for (const dist of [40, 48]) {
        const tx = npc.x + ca * dist;
        const ty = npc.y + sa * dist;
        if (npc.canSwim(tx, ty)) {
          twoHopFallback = { x: tx, y: ty };
          break;
        }
      }
    }
  }
  return twoHopFallback;
}

/** Find the nearest known land spot to return to after a swim. */
export function nearestLandSpot(npc: FrogNpcState): { x: number; y: number } {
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

  // Startle check:
  // - While swimming, paddle away faster in open water (never settle into 'sit' or crouch on water).
  // - While on land, try a land escape first, then a bank-clearing splash-leap into open water.
  if (npc.state === 'swimming') {
    for (const p of ctx.players) {
      const dist = Math.hypot(npc.x - p.x, npc.y - p.y);
      if (dist < FLEE_RADIUS_PX && (p.speed >= FLEE_PLAYER_SPEED || p.action === 'walk' || p.action === 'run' || p.action === 'jump' || p.action === 'runjump')) {
        if (ctx.nowMs >= npc.swimFleeUntilMs) {
          const away = Math.atan2(npc.y - p.y, npc.x - p.x);
          npc.swimStep += 1;
          const escape = findNearbyWaterPoint(npc, away);
          if (escape) {
            npc.goalX = escape.x;
            npc.goalY = escape.y;
            npc.swimFleeUntilMs = ctx.nowMs + 1200;
            emitRipple(npc, ctx.nowMs);
          }
        }
        break;
      }
    }
  } else if (npc.state !== 'hopping' || npc.hopsLeft <= 0) {
    for (const p of ctx.players) {
      const dist = Math.hypot(npc.x - p.x, npc.y - p.y);
      if (dist < FLEE_RADIUS_PX && (p.speed >= FLEE_PLAYER_SPEED || p.action === 'walk' || p.action === 'run' || p.action === 'jump' || p.action === 'runjump')) {
        const dx = npc.x - p.x, dy = npc.y - p.y, len = Math.hypot(dx, dy) || 1;
        const fleeX = npc.x + (dx / len) * 34;
        const fleeY = npc.y + (dy / len) * 22;
        const prevState = npc.state;
        const prevHopsLeft = npc.hopsLeft;
        startJourney(npc, fleeX, fleeY, ctx.nowMs, FLEE_HOP_MS, false);
        const landFled = npc.state === 'hopping' && (prevState !== 'hopping' || npc.hopsLeft !== prevHopsLeft);
        if (!landFled) {
          // Land escape blocked; leap cleanly past the bank into open water
          const away = Math.atan2(dy, dx);
          const waterEscape = findNearbyWaterPoint(npc, away);
          if (waterEscape) {
            startJourney(npc, waterEscape.x, waterEscape.y, ctx.nowMs, FLEE_HOP_MS, true);
          }
        }
        break;
      }
    }
  }

  if (npc.state === 'hopping') {
    const u = (ctx.nowMs - npc.hopStartMs) / npc.hopDurationMs;
    const hopSpan = Math.hypot(npc.hopToX - npc.hopFromX, npc.hopToY - npc.hopFromY);
    const arcHeight = hopSpan > HOP_LENGTH_PX + 1 ? WATER_LEAP_HEIGHT_PX : HOP_HEIGHT_PX;
    if (u < 0) {
      npc.pose = npc.canSwim(npc.x, npc.y) ? 'swim' : 'crouch';
      npc.altitude = 0;
    } else if (u < 1) {
      npc.pose = 'leap';
      npc.x = npc.hopFromX + (npc.hopToX - npc.hopFromX) * u;
      npc.y = npc.hopFromY + (npc.hopToY - npc.hopFromY) * u;
      npc.altitude = Math.sin(u * Math.PI) * arcHeight;
    } else {
      npc.x = npc.hopToX;
      npc.y = npc.hopToY;
      npc.altitude = 0;
      npc.hopsLeft -= 1;

      // Check if we just splashed down into open water
      if (npc.canSwim(npc.x, npc.y)) {
        npc.state = 'swimming';
        npc.pose = 'swim';
        npc.altitude = 0;
        npc.hopsLeft = 0;
        npc.hopAllowWater = false;
        // Reset glide target to splashdown point so it picks a genuine open-water waypoint next tick
        npc.goalX = npc.x;
        npc.goalY = npc.y;
        emitRipple(npc, ctx.nowMs);
        npc.splashBornAtMs = ctx.nowMs;
        npc.splashX = npc.x;
        npc.splashY = npc.y;
        npc.stateEndsAtMs = ctx.nowMs + 2400 + Math.round(hash(npc.seed, Math.floor(ctx.nowMs / 1000), 6125) * 4000);
        return;
      }

      if (
        npc.hopsLeft > 0 &&
        Math.hypot(npc.goalX - npc.x, npc.goalY - npc.y) > 2 &&
        startHop(npc, ctx.nowMs, npc.hopDurationMs, npc.hopAllowWater)
      ) {
        // on to the next leg
      } else {
        settle(npc, ctx.nowMs);
      }
    }
    return;
  }

  // Swimming: glide gently between nearby open-water points, like a duck paddling, then swim to the bank edge
  // and leap cleanly over the drawn shoreline bank back onto dry land.
  if (npc.state === 'swimming') {
    npc.pose = 'swim';
    npc.altitude = 0;
    const dt = Math.max(0, Math.min(0.25, ctx.dtSec));
    const speed = ctx.nowMs < npc.swimFleeUntilMs ? SWIM_FLEE_PX_PER_S : SWIM_PX_PER_S;

    if (ctx.nowMs >= npc.stateEndsAtMs) {
      const land = awake ? nearestLandSpot(npc) : { x: npc.homeX, y: npc.homeY };
      if (tryHopOutOfWater(npc, land, ctx.nowMs)) {
        return;
      }
      // Still out in deeper water: paddle toward the shore edge until within one bank-clearing leap of land.
      const base = Math.atan2(land.y - npc.y, land.x - npc.x);
      const step = speed * dt;
      if (step > 0) {
        for (const turn of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6]) {
          const nx = npc.x + Math.cos(base + turn) * step;
          const ny = npc.y + Math.sin(base + turn) * step;
          if (npc.canSwim(nx, ny)) {
            if (Math.abs(nx - npc.x) > 0.05) npc.facing = nx >= npc.x ? 'right' : 'left';
            npc.x = nx;
            npc.y = ny;
            return;
          }
        }
      }
      // Last-resort safety escape only if completely landlocked for > 18s
      if (ctx.nowMs - npc.stateEndsAtMs > 18_000) {
        npc.x = npc.homeX;
        npc.y = npc.homeY;
        settle(npc, ctx.nowMs);
      }
      return;
    }

    const dx = npc.goalX - npc.x, dy = npc.goalY - npc.y, dist = Math.hypot(dx, dy);
    if (dist < 3 || !npc.canSwim(npc.goalX, npc.goalY)) {
      npc.swimStep += 1;
      const next = findNearbyWaterPoint(npc);
      if (next) {
        npc.goalX = next.x;
        npc.goalY = next.y;
      }
    } else {
      const step = Math.min(speed * dt, dist);
      const nx = npc.x + (dx / dist) * step;
      const ny = npc.y + (dy / dist) * step;
      if (npc.canSwim(nx, ny)) {
        npc.x = nx;
        npc.y = ny;
        if (Math.abs(dx) > 1) npc.facing = dx >= 0 ? 'right' : 'left';
        if (ctx.nowMs - npc.ringBornAtMs > 1400) emitRipple(npc, ctx.nowMs);
      } else {
        // Reached a curved shoreline edge; pick a fresh open-water direction next tick
        npc.goalX = npc.x;
        npc.goalY = npc.y;
      }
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
    npc.swimStep += 1;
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
