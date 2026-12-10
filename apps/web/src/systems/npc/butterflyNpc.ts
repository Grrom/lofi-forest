// Pure, Pixi-free Butterfly NPC behavior & flower-meadow habitat spawning.
// Daytime counterpart to Firefly NPCs: wall-clock Date.now() driven, Y-sorted in entityLayer.

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import type { NpcWorldContext } from './types';

export type ButterflyBehaviorState = 'resting' | 'perched' | 'flutter' | 'flowerHop' | 'flee';
export type ButterflySpecies = 'monarch' | 'cream' | 'azure' | 'berry';
export type ButterflyWingPose = 0 | 1 | 2;

export interface ButterflyPerch {
  x: number;
  y: number;
}

export interface ButterflyNpcState {
  id: string;
  kind: 'butterfly';
  species: ButterflySpecies;
  seed: number;
  homeX: number;
  homeY: number;
  /** Nearby flower & meadow perch spots this butterfly likes to visit. */
  perches: readonly ButterflyPerch[];
  /** Ground-plane coordinates used for Y-sorting in entityLayer. */
  x: number;
  y: number;
  /** Hover height above (x, y) in art pixels (drops low while perched on a flower). */
  altitude: number;
  vx: number;
  vy: number;
  facing: 'left' | 'right';
  targetX: number;
  targetY: number;
  state: ButterflyBehaviorState;
  stateEndsAtMs: number;
  waypointStep: number;
  /** 0 = tucked away (night / twilight / rain / interior), 1 = fully out. */
  activity: number;
  /** 3-pose crisp wing animation: 0 = open, 1 = mid, 2 = folded. */
  wingPose: ButterflyWingPose;
  phase: number;
}

const SPECIES_ORDER: readonly ButterflySpecies[] = ['monarch', 'cream', 'azure', 'berry'];
const FLEE_RADIUS_PX = 42;
const FLEE_PLAYER_SPEED = 32;
const FLEE_DURATION_MS = 1350;
const HOME_ROAM_RADIUS_PX = 104;
const EMERGE_FADE_MS = 2200;

/** Deterministic 0..1 hash. */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function habitatWeight(groundGid: number, decorGid: number, entityGid: number, canopyGid: number): number {
  // Strongly prefer flowers & sunlit open meadow (avoid dense canopy / indoor structures / water)
  if (decorGid === GID.FLOWER) return 5;
  if (groundGid === GID.GRASS_1 && entityGid === 0 && canopyGid === 0) return 4;
  if (entityGid === GID.TALL_GRASS && canopyGid === 0) return 3;
  if (groundGid === GID.GRASS_0 && entityGid === 0 && canopyGid === 0) return 1.5;
  return 0;
}

export interface SpawnButterfliesOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

/**
 * Deterministically spawns daytime Butterfly NPCs around outdoor flowers and sunny meadow clearings.
 */
export function spawnButterfliesForMap(
  map: ParsedTiledMap,
  options: SpawnButterfliesOptions = {}
): ButterflyNpcState[] {
  if (options.isInterior) return [];

  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const maxCount = options.maxCount ?? Math.max(8, Math.min(18, Math.round((map.width * map.height) / 145)));
  const minSpacing = options.minSpacingPx ?? 88;
  const nowMs = options.nowMs ?? Date.now();

  const candidates: Array<{ x: number; y: number; score: number; isFlower: boolean }> = [];
  const allPerches: ButterflyPerch[] = [];

  for (let ty = 2; ty < map.height - 2; ty++) {
    for (let tx = 2; tx < map.width - 2; tx++) {
      const idx = ty * map.width + tx;
      const g = map.ground[idx] ?? 0;
      const dec = map.decor[idx] ?? 0;
      const ent = map.entities[idx] ?? 0;
      const can = map.canopy[idx] ?? 0;

      if (
        ent === GID.WALL ||
        ent === GID.WALL_WOOD ||
        ent === GID.WALL_WOOD_LOW ||
        ent === GID.WALL_WOOD_WINDOW ||
        ent === GID.COTTAGE
      ) {
        continue;
      }

      const weight = habitatWeight(g, dec, ent, can);
      if (weight <= 0) continue;

      const px = tx * tw + tw * (0.28 + hash(tx, ty, 709) * 0.44);
      const py = ty * th + th * (0.3 + hash(tx, ty, 719) * 0.44);
      const isFlower = dec === GID.FLOWER || g === GID.GRASS_1;
      if (isFlower || hash(tx, ty, 727) < 0.14) {
        allPerches.push({ x: px, y: py });
      }
      candidates.push({
        x: px,
        y: py,
        score: weight + hash(tx, ty, 733) * 1.6,
        isFlower,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const chosen: ButterflyNpcState[] = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    const tooClose = chosen.some((other) => Math.hypot(other.homeX - c.x, other.homeY - c.y) < minSpacing);
    if (tooClose) continue;

    const i = chosen.length;
    const seed = i + 1;
    const phase = hash(seed, 19, 739) * Math.PI * 2;
    const nearbyPerches = allPerches
      .filter((pt) => Math.hypot(pt.x - c.x, pt.y - c.y) <= HOME_ROAM_RADIUS_PX * 1.15)
      .slice(0, 8);
    if (nearbyPerches.length === 0) nearbyPerches.push({ x: c.x, y: c.y });

    const species = SPECIES_ORDER[Math.floor(hash(seed, 31, 743) * SPECIES_ORDER.length)]!;
    const startPerched = c.isFlower && hash(seed, 43, 751) < 0.5;

    chosen.push({
      id: `butterfly_${i}`,
      kind: 'butterfly',
      species,
      seed,
      homeX: c.x,
      homeY: c.y,
      perches: nearbyPerches,
      x: c.x,
      y: c.y,
      altitude: startPerched ? 5 : 15 + hash(seed, 47, 757) * 6,
      vx: 0,
      vy: 0,
      facing: hash(seed, 53, 761) < 0.5 ? 'right' : 'left',
      targetX: c.x,
      targetY: c.y,
      state: startPerched ? 'perched' : 'flutter',
      stateEndsAtMs: nowMs + 1400 + Math.round(hash(seed, 59, 769) * 2400),
      waypointStep: 0,
      activity: 0,
      wingPose: startPerched ? 2 : 0,
      phase,
    });
  }

  return chosen;
}

function pickNextTarget(npc: ButterflyNpcState, preferPerch: boolean): { x: number; y: number; isPerch: boolean } {
  const step = npc.waypointStep + 1;
  if (preferPerch && npc.perches.length > 0) {
    const idx = Math.floor(hash(npc.seed, step, 773) * npc.perches.length);
    const pt = npc.perches[idx]!;
    return { x: pt.x, y: pt.y, isPerch: true };
  }
  const angle = hash(npc.seed, step, 787) * Math.PI * 2;
  const dist = 26 + hash(npc.seed, step, 797) * (HOME_ROAM_RADIUS_PX - 26);
  return {
    x: npc.homeX + Math.cos(angle) * dist,
    y: npc.homeY + Math.sin(angle) * dist * 0.72,
    isPerch: false,
  };
}

/**
 * Target butterfly emergence (0..1): active on sunny/bright daytime & golden hour,
 * tucked away at dusk/night, during rain, or indoors.
 */
export function butterflyTargetActivity(ctx: NpcWorldContext): number {
  if (ctx.isInterior || ctx.isRaining || (ctx.soak ?? 0) > 0.2) return 0;
  if (!ctx.dayNight.sun.aboveHorizon) return 0;
  // Fade out gracefully as dusk/fireflies approach
  const raw = (1 - ctx.dayNight.fireflyAlpha * 1.8) * (0.45 + 0.55 * ctx.dayNight.sun.shadowStrength);
  return Math.max(0, Math.min(1, raw));
}

/**
 * Out of season (night, rain, wet ground, indoors): a butterfly never vanishes, it flies to the nearest flower and
 * settles there with its wings folded, until the weather turns again.
 */
function stepRoost(npc: ButterflyNpcState, ctx: NpcWorldContext, dt: number): void {
  let perch = { x: npc.homeX, y: npc.homeY };
  let best = Infinity;
  for (const pt of npc.perches) {
    const d = Math.hypot(pt.x - npc.x, pt.y - npc.y);
    if (d < best) {
      best = d;
      perch = pt;
    }
  }
  const dx = perch.x - npc.x, dy = perch.y - npc.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 2.5) {
    npc.state = 'resting';
    npc.vx = 0;
    npc.vy = 0;
    npc.wingPose = 2;
    npc.altitude += (5.5 - npc.altitude) * Math.min(1, dt * 6);
    return;
  }
  npc.state = 'flowerHop';
  npc.targetX = perch.x;
  npc.targetY = perch.y;
  const speed = Math.min(28, Math.max(8, dist * 1.5));
  const blend = Math.min(1, dt * 5.2);
  npc.vx += ((dx / dist) * speed - npc.vx) * blend;
  npc.vy += ((dy / dist) * speed - npc.vy) * blend;
  npc.x += npc.vx * dt;
  npc.y += npc.vy * dt;
  if (Math.abs(npc.vx) > 2.5) npc.facing = npc.vx >= 0 ? 'right' : 'left';
  const seq: readonly ButterflyWingPose[] = [0, 1, 2, 1];
  npc.wingPose = seq[Math.floor((ctx.nowMs + npc.seed * 89) / 105) % seq.length]!;
  const targetAlt = dist < 14 ? 5.5 : 12;
  npc.altitude += (targetAlt - npc.altitude) * Math.min(1, dt * 5);
}

/** Advance a single Butterfly NPC one step on wall-clock time. */
export function stepButterflyNpc(npc: ButterflyNpcState, ctx: NpcWorldContext): void {
  const dt = Math.max(0, Math.min(0.25, ctx.dtSec));
  const targetActivity = butterflyTargetActivity(ctx);

  // Smooth emergence / tucking away
  const maxDelta = dt > 0 ? (dt * 1000) / EMERGE_FADE_MS : 1;
  if (Math.abs(targetActivity - npc.activity) <= maxDelta) {
    npc.activity = targetActivity;
  } else {
    npc.activity += Math.sign(targetActivity - npc.activity) * maxDelta;
  }

  if (targetActivity <= 0.01) {
    stepRoost(npc, ctx, dt);
    return;
  }

  // Check nearest player for startle-flee
  let nearestPlayer: { x: number; y: number; dist: number; speed: number; action: string } | null = null;
  for (const p of ctx.players) {
    const dist = Math.hypot(npc.x - p.x, npc.y - p.y);
    if (!nearestPlayer || dist < nearestPlayer.dist) {
      nearestPlayer = { x: p.x, y: p.y, dist, speed: p.speed, action: p.action };
    }
  }

  const playerStartling =
    nearestPlayer !== null &&
    nearestPlayer.dist < FLEE_RADIUS_PX &&
    (nearestPlayer.speed >= FLEE_PLAYER_SPEED ||
      nearestPlayer.action === 'walk' ||
      nearestPlayer.action === 'run' ||
      nearestPlayer.action === 'jump' ||
      nearestPlayer.action === 'runjump');

  if (playerStartling && npc.state !== 'flee') {
    npc.state = 'flee';
    npc.stateEndsAtMs = ctx.nowMs + FLEE_DURATION_MS;
    const dx = npc.x - nearestPlayer!.x;
    const dy = npc.y - nearestPlayer!.y;
    const len = Math.hypot(dx, dy) || 1;
    npc.targetX = npc.x + (dx / len) * 66;
    npc.targetY = npc.y + (dy / len) * 48;
  } else if (npc.state === 'flee' && ctx.nowMs >= npc.stateEndsAtMs) {
    npc.state = 'flowerHop';
    npc.waypointStep += 1;
    const next = pickNextTarget(npc, true);
    npc.targetX = next.x;
    npc.targetY = next.y;
    npc.stateEndsAtMs = ctx.nowMs + 4200;
  } else if (npc.state !== 'flee') {
    if (npc.state === 'resting') {
      npc.state = 'flutter';
      npc.waypointStep += 1;
      const next = pickNextTarget(npc, false);
      npc.targetX = next.x;
      npc.targetY = next.y;
      npc.stateEndsAtMs = ctx.nowMs + 3600;
    } else if (npc.state === 'perched' && ctx.nowMs >= npc.stateEndsAtMs) {
      const hopToFlower = hash(npc.seed, npc.waypointStep + 3, 809) < 0.68;
      npc.state = hopToFlower ? 'flowerHop' : 'flutter';
      npc.waypointStep += 1;
      const next = pickNextTarget(npc, hopToFlower);
      npc.targetX = next.x;
      npc.targetY = next.y;
      npc.stateEndsAtMs = ctx.nowMs + 4200;
    } else if (npc.state === 'flowerHop') {
      const distToTarget = Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y);
      if (distToTarget < 5 || ctx.nowMs >= npc.stateEndsAtMs) {
        npc.state = 'perched';
        npc.stateEndsAtMs = ctx.nowMs + 2200 + Math.round(hash(npc.seed, npc.waypointStep, 811) * 2600);
      }
    } else if (npc.state === 'flutter') {
      const distToTarget = Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y);
      if (distToTarget < 6 || ctx.nowMs >= npc.stateEndsAtMs) {
        const goPerch = hash(npc.seed, npc.waypointStep + 5, 821) < 0.65;
        npc.state = goPerch ? 'flowerHop' : 'flutter';
        npc.waypointStep += 1;
        const next = pickNextTarget(npc, goPerch);
        npc.targetX = next.x;
        npc.targetY = next.y;
        npc.stateEndsAtMs = ctx.nowMs + 4200;
      }
    }
  }

  // Wing animation cadence (perched: slow gentle breathing wing-open; flight: crisp 4-step cycle 0-1-2-1)
  if (npc.state === 'perched') {
    const restPhase = ((ctx.nowMs + npc.seed * 197) % 1800) / 1800;
    npc.wingPose = restPhase < 0.55 ? 2 : restPhase < 0.78 ? 1 : 0;
  } else {
    const flapMs = npc.state === 'flee' ? 65 : 105;
    const seq: readonly ButterflyWingPose[] = [0, 1, 2, 1];
    npc.wingPose = seq[Math.floor((ctx.nowMs + npc.seed * 89) / flapMs) % seq.length]!;
  }

  // Steering & buoyant flutter motion
  if (npc.state === 'perched') {
    npc.vx *= Math.max(0, 1 - dt * 10);
    npc.vy *= Math.max(0, 1 - dt * 10);
  } else {
    const maxSpeed = npc.state === 'flee' ? 68 : npc.state === 'flowerHop' ? 28 : 22;
    const dx = npc.targetX - npc.x;
    const dy = npc.targetY - npc.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = Math.min(maxSpeed, Math.max(8, dist * 1.5));
    const weaveX = Math.sin(ctx.nowMs * 0.0052 + npc.phase) * 7;
    const weaveY = Math.cos(ctx.nowMs * 0.0041 + npc.phase) * 4.5;
    const desiredVx = (dx / dist) * speed + weaveX;
    const desiredVy = (dy / dist) * speed + weaveY;

    const blend = Math.min(1, dt * 5.2);
    npc.vx += (desiredVx - npc.vx) * blend;
    npc.vy += (desiredVy - npc.vy) * blend;
    npc.x += npc.vx * dt;
    npc.y += npc.vy * dt;

    if (Math.abs(npc.vx) > 2.5) {
      npc.facing = npc.vx >= 0 ? 'right' : 'left';
    }
  }

  // Buoyant flight altitude (low when perched on flower, bouncing softly in flight, higher when startled)
  const baseAlt =
    npc.state === 'perched'
      ? 5.5
      : npc.state === 'flee'
        ? 27
        : 14.5 + (npc.seed % 3) * 2.5;
  const bob =
    npc.state === 'perched'
      ? 0
      : Math.sin(ctx.nowMs * 0.0065 + npc.phase) * 3.8;
  const targetAlt = baseAlt + bob;
  npc.altitude += (targetAlt - npc.altitude) * Math.min(1, dt * 6.5);
}
