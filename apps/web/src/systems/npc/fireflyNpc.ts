// Pure, Pixi-free Firefly NPC behavior & habitat spawning.
// Wall-clock Date.now() driven; Y-sorts in entityLayer via ground (x, y) + hover altitude.

import { ART_PALETTE, TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import type { NpcPointLight, NpcWorldContext } from './types';

export type FireflyBehaviorState = 'resting' | 'roam' | 'hover' | 'curious' | 'flee';

export interface FireflyNpcState {
  id: string;
  kind: 'firefly';
  seed: number;
  homeX: number;
  homeY: number;
  /** Ground-plane coordinates used for Y-sorting in entityLayer. */
  x: number;
  y: number;
  /** Hover height above (x, y) in art pixels. */
  altitude: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
  state: FireflyBehaviorState;
  stateEndsAtMs: number;
  waypointStep: number;
  /** 0 = tucked away (bright day / rain / interior), 1 = fully out. */
  activity: number;
  /** Current bioluminescent tail glow intensity (0..1). */
  glow: number;
  /** 2-frame crisp wing flutter pose (0 or 1). */
  wingFrame: 0 | 1;
  /** Visual size variant. */
  size: 'small' | 'large';
  blinkPeriodMs: number;
  phase: number;
}

const FLEE_RADIUS_PX = 44;
const FLEE_PLAYER_SPEED = 90;
const FLEE_DURATION_MS = 1100;
const CURIOUS_RADIUS_PX = 78;
const CURIOUS_MAX_PLAYER_SPEED = 36;
const HOME_ROAM_RADIUS_PX = 96;
const EMERGE_FADE_MS = 2400;

/** Deterministic 0..1 hash. */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function isHabitatTile(groundGid: number, decorGid: number, entityGid: number): number {
  // Higher weight = preferred habitat (flowers, bushes, tall grass, tree edges, water shore)
  if (decorGid === GID.FLOWER) return 3;
  if (
    entityGid === GID.BUSH ||
    entityGid === GID.BUSH_MEDIUM ||
    entityGid === GID.BUSH_LARGE ||
    entityGid === GID.TALL_GRASS
  ) {
    return 3;
  }
  if (entityGid === GID.TREE_TRUNK) return 2;
  if (groundGid === GID.WATER_0 || groundGid === GID.WATER_1) return 2;
  if (groundGid === GID.GRASS_0 || groundGid === GID.GRASS_1) return 1;
  return 0;
}

export interface SpawnFirefliesOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

/**
 * Deterministically spawns Firefly NPCs around natural outdoor habitats
 * (flowers, bushes, tall grass, tree edges, lakeside water) on a parsed map.
 */
export function spawnFirefliesForMap(
  map: ParsedTiledMap,
  options: SpawnFirefliesOptions = {}
): FireflyNpcState[] {
  if (options.isInterior) return [];

  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const maxCount = options.maxCount ?? Math.max(12, Math.min(28, Math.round((map.width * map.height) / 90)));
  const minSpacing = options.minSpacingPx ?? 76;
  const nowMs = options.nowMs ?? Date.now();

  const candidates: Array<{ x: number; y: number; score: number }> = [];
  for (let ty = 2; ty < map.height - 2; ty++) {
    for (let tx = 2; tx < map.width - 2; tx++) {
      const idx = ty * map.width + tx;
      // Avoid solid indoor/wall structures; water and foliage edges are fine for flying fireflies
      const ent = map.entities[idx] ?? 0;
      if (ent === GID.WALL || ent === GID.WALL_WOOD || ent === GID.WALL_WOOD_LOW || ent === GID.WALL_WOOD_WINDOW || ent === GID.COTTAGE) {
        continue;
      }
      const weight = isHabitatTile(map.ground[idx] ?? 0, map.decor[idx] ?? 0, ent);
      if (weight <= 0) continue;
      const jitter = hash(tx, ty, 503);
      candidates.push({
        x: tx * tw + tw * (0.25 + hash(tx, ty, 509) * 0.5),
        y: ty * th + th * (0.25 + hash(tx, ty, 521) * 0.5),
        score: weight + jitter * 1.4,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const chosen: FireflyNpcState[] = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    const tooClose = chosen.some((other) => Math.hypot(other.homeX - c.x, other.homeY - c.y) < minSpacing);
    if (tooClose) continue;

    const i = chosen.length;
    const seed = i + 1;
    const phase = hash(seed, 17, 601) * Math.PI * 2;
    const blinkPeriodMs = 2200 + hash(seed, 29, 607) * 2400;
    const baseAlt = 14 + hash(seed, 41, 613) * 10;

    chosen.push({
      id: `firefly_${i}`,
      kind: 'firefly',
      seed,
      homeX: c.x,
      homeY: c.y,
      x: c.x,
      y: c.y,
      altitude: baseAlt,
      vx: 0,
      vy: 0,
      targetX: c.x,
      targetY: c.y,
      state: 'hover',
      stateEndsAtMs: nowMs + 600 + Math.round(hash(seed, 53, 617) * 1800),
      waypointStep: 0,
      activity: 0,
      glow: 0.5,
      wingFrame: (i % 2) as 0 | 1,
      size: i % 3 === 0 ? 'large' : 'small',
      blinkPeriodMs,
      phase,
    });
  }

  return chosen;
}

function pickNextWaypoint(npc: FireflyNpcState): { x: number; y: number } {
  const step = npc.waypointStep + 1;
  const angle = hash(npc.seed, step, 701) * Math.PI * 2;
  const dist = 24 + hash(npc.seed, step, 709) * (HOME_ROAM_RADIUS_PX - 24);
  return {
    x: npc.homeX + Math.cos(angle) * dist,
    y: npc.homeY + Math.sin(angle) * dist * 0.72,
  };
}

/** Advance one Firefly NPC by wall-clock dtSec inside `ctx`. */
export function stepFireflyNpc(npc: FireflyNpcState, ctx: NpcWorldContext): void {
  const dt = Math.max(0, Math.min(0.25, ctx.dtSec));
  const targetActivity = ctx.isInterior || ctx.isRaining ? 0 : ctx.dayNight.fireflyAlpha;

  // Smooth emergence / tuck-away fade
  if (dt > 0) {
    const step = (dt * 1000) / EMERGE_FADE_MS;
    npc.activity =
      targetActivity > npc.activity
        ? Math.min(targetActivity, npc.activity + step)
        : Math.max(targetActivity, npc.activity - step);
  } else if (npc.activity === 0 && targetActivity > 0 && npc.waypointStep === 0) {
    // Immediate visibility on first frame when spawning directly into twilight/night
    npc.activity = targetActivity;
  }

  // Wing flutter at 8 FPS normally, 12 FPS when fleeing
  const wingPeriodMs = npc.state === 'flee' ? 85 : 125;
  npc.wingFrame = (Math.floor((ctx.nowMs + npc.seed * 73) / wingPeriodMs) % 2) as 0 | 1;

  // Bioluminescent breathing pulse
  const wave = 0.5 + 0.5 * Math.sin((ctx.nowMs * Math.PI * 2) / npc.blinkPeriodMs + npc.phase);
  const pulse = 0.28 + 0.72 * wave * wave;
  npc.glow = (npc.state === 'flee' ? Math.min(1, pulse + 0.25) : pulse) * npc.activity;

  if (npc.activity <= 0.01) {
    // by day they sit unlit in the grass; the glow is all that fades, the bug stays
    npc.state = 'resting';
    npc.vx = 0;
    npc.vy = 0;
    npc.wingFrame = 0;
    npc.altitude += (1 - npc.altitude) * Math.min(1, dt * 3);
    return;
  }

  // Find nearest player for gentle curiosity or startle-flee reactions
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
    (nearestPlayer.speed >= FLEE_PLAYER_SPEED || nearestPlayer.action === 'run' || nearestPlayer.action === 'jump');

  const playerCalmNear =
    nearestPlayer !== null &&
    nearestPlayer.dist < CURIOUS_RADIUS_PX &&
    nearestPlayer.speed <= CURIOUS_MAX_PLAYER_SPEED;

  if (playerStartling && npc.state !== 'flee') {
    npc.state = 'flee';
    npc.stateEndsAtMs = ctx.nowMs + FLEE_DURATION_MS;
    const dx = npc.x - nearestPlayer!.x;
    const dy = npc.y - nearestPlayer!.y;
    const len = Math.hypot(dx, dy) || 1;
    npc.targetX = npc.x + (dx / len) * 68;
    npc.targetY = npc.y + (dy / len) * 52;
  } else if (npc.state === 'flee' && ctx.nowMs >= npc.stateEndsAtMs) {
    npc.state = 'roam';
    const wp = pickNextWaypoint(npc);
    npc.waypointStep += 1;
    npc.targetX = wp.x;
    npc.targetY = wp.y;
    npc.stateEndsAtMs = ctx.nowMs + 3500;
  } else if (npc.state !== 'flee') {
    if (playerCalmNear) {
      npc.state = 'curious';
      // Gently orbit around the calm/sitting player
      const orbitAngle = ctx.nowMs * 0.00085 + npc.phase;
      const orbitR = 24 + (npc.seed % 3) * 6;
      npc.targetX = nearestPlayer!.x + Math.cos(orbitAngle) * orbitR;
      npc.targetY = nearestPlayer!.y + Math.sin(orbitAngle) * orbitR * 0.6;
    } else if (npc.state === 'curious' || npc.state === 'resting') {
      npc.state = 'roam';
      const wp = pickNextWaypoint(npc);
      npc.waypointStep += 1;
      npc.targetX = wp.x;
      npc.targetY = wp.y;
      npc.stateEndsAtMs = ctx.nowMs + 4000;
    } else if (npc.state === 'hover' && ctx.nowMs >= npc.stateEndsAtMs) {
      npc.state = 'roam';
      const wp = pickNextWaypoint(npc);
      npc.waypointStep += 1;
      npc.targetX = wp.x;
      npc.targetY = wp.y;
      npc.stateEndsAtMs = ctx.nowMs + 4500;
    } else if (npc.state === 'roam') {
      const distToTarget = Math.hypot(npc.targetX - npc.x, npc.targetY - npc.y);
      if (distToTarget < 6 || ctx.nowMs >= npc.stateEndsAtMs) {
        npc.state = 'hover';
        npc.stateEndsAtMs = ctx.nowMs + 1200 + Math.round(hash(npc.seed, npc.waypointStep, 733) * 1800);
      }
    }
  }

  // Smooth steering velocity
  const maxSpeed =
    npc.state === 'flee' ? 64 : npc.state === 'curious' ? 24 : npc.state === 'roam' ? 18 : 6;

  let desiredVx = 0;
  let desiredVy = 0;
  if (npc.state === 'hover') {
    desiredVx = Math.cos(ctx.nowMs * 0.002 + npc.phase) * 4;
    desiredVy = Math.sin(ctx.nowMs * 0.0025 + npc.phase) * 2.5;
  } else {
    const dx = npc.targetX - npc.x;
    const dy = npc.targetY - npc.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = Math.min(maxSpeed, dist * 1.4);
    desiredVx = (dx / dist) * speed + Math.sin(ctx.nowMs * 0.003 + npc.phase) * 3;
    desiredVy = (dy / dist) * speed + Math.cos(ctx.nowMs * 0.0027 + npc.phase) * 2;
  }

  const blend = Math.min(1, dt * 4.5);
  npc.vx += (desiredVx - npc.vx) * blend;
  npc.vy += (desiredVy - npc.vy) * blend;
  npc.x += npc.vx * dt;
  npc.y += npc.vy * dt;

  // Hover altitude bobs gently (and rises higher when startled/fleeing)
  const baseAlt = npc.state === 'flee' ? 28 : 15 + (npc.seed % 4) * 2.5;
  const bob = Math.sin(ctx.nowMs * 0.0026 + npc.phase) * 3.5;
  const targetAlt = baseAlt + bob;
  npc.altitude += (targetAlt - npc.altitude) * Math.min(1, dt * 5);
}

/** Tiny additive glow point emitted by this firefly on the atmosphere layer. */
export function fireflyLightOf(npc: FireflyNpcState): NpcPointLight | null {
  if (npc.glow <= 0.04) return null;
  const isLarge = npc.size === 'large';
  return {
    x: Math.round(npc.x),
    y: Math.round(npc.y - npc.altitude),
    radius: isLarge ? 18 : 13,
    color: isLarge ? ART_PALETTE.light.core : ART_PALETTE.light.inner,
    alpha: Math.min(0.55, npc.glow * (isLarge ? 0.5 : 0.38)),
  };
}
