// Pure, Pixi-free Fish NPC behavior & river/lake habitat spawning.
// First-class NPC counterpart to Firefly & Butterfly NPCs: wall-clock Date.now() driven,
// rendered inside WaterSurfaceLayer's water-masked NPC container so fish swim cleanly under banks & bridges.

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import type { NpcWorldContext } from './types';

export type FishBehaviorState = 'cruising' | 'drifting' | 'bridgeShade' | 'nibble' | 'dart';
export type FishSpecies = 'trout' | 'minnow' | 'koi';
export type FishTailFrame = 0 | 1 | 2;
/** 8-way octant direction (0=E, 1=SE, 2=S, 3=SW, 4=W, 5=NW, 6=N, 7=NE) so sprites never rotate at fractional angles. */
export type FishOctant = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface FishWaypoint {
  x: number;
  y: number;
  nearBridge: boolean;
}

export interface FishNpcState {
  id: string;
  kind: 'fish';
  species: FishSpecies;
  seed: number;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  headingRad: number;
  octant: FishOctant;
  tailFrame: FishTailFrame;
  /** Underwater depth (0 = right at surface during nibble, 1 = deep channel). */
  depth: number;
  targetX: number;
  targetY: number;
  state: FishBehaviorState;
  stateEndsAtMs: number;
  waypointStep: number;
  /** Timestamp of latest surface nibble or startle splash ring (-Infinity when none). */
  ringBornAtMs: number;
  ringX: number;
  ringY: number;
  /** Valid water waypoints reachable within this fish's river/lake reach. */
  pool: readonly FishWaypoint[];
  /** Quick tile membership set ("tx,ty") to clamp motion strictly inside water tiles. */
  waterTileKeys: ReadonlySet<string>;
  tileWidth: number;
  tileHeight: number;
  phase: number;
}

export const FISH_RING_LIFE_MS = 1250;

const DART_RADIUS_PX = 68;
const DART_PLAYER_SPEED = 74;
const DART_DURATION_MS = 950;
const POOL_RADIUS_PX = 148;

/** Deterministic 0..1 hash. */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const isWaterGid = (g: number) => g === GID.WATER_0 || g === GID.WATER_1;

export function angleToOctant(rad: number): FishOctant {
  const norm = ((rad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return (Math.round((norm / (Math.PI * 2)) * 8) % 8) as FishOctant;
}

export interface SpawnFishOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

/**
 * Deterministically spawns underwater Fish NPCs across outdoor river & lake channels.
 */
export function spawnFishForMap(
  map: ParsedTiledMap,
  options: SpawnFishOptions = {}
): FishNpcState[] {
  if (options.isInterior) return [];

  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const nowMs = options.nowMs ?? Date.now();

  const waterSet = new Set<string>();
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (isWaterGid(map.ground[ty * map.width + tx] ?? 0)) {
        waterSet.add(`${tx},${ty}`);
      }
    }
  }
  if (waterSet.size < 4) return [];

  const maxCount = options.maxCount ?? Math.max(4, Math.min(12, Math.round(waterSet.size / 14)));
  const minSpacing = options.minSpacingPx ?? 64;

  const allWaypoints: Array<FishWaypoint & { score: number }> = [];
  for (let ty = 1; ty < map.height - 1; ty++) {
    for (let tx = 1; tx < map.width - 1; tx++) {
      if (!waterSet.has(`${tx},${ty}`)) continue;

      // Count water neighbors so fish prefer open deeper channels over narrow bank corners
      let waterNeighbors = 0;
      let nearBridge = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = tx + dx;
          const ny = ty + dy;
          if (waterSet.has(`${nx},${ny}`)) waterNeighbors++;
          if ((map.ground[ny * map.width + nx] ?? 0) === GID.PIER_PLANKS) nearBridge = true;
        }
      }
      if (waterNeighbors < 3) continue;

      const px = tx * tw + tw * (0.3 + hash(tx, ty, 401) * 0.4);
      const py = ty * th + th * (0.3 + hash(tx, ty, 409) * 0.4);
      allWaypoints.push({
        x: px,
        y: py,
        nearBridge,
        score: waterNeighbors + (nearBridge ? 1.5 : 0) + hash(tx, ty, 419) * 2.2,
      });
    }
  }

  if (allWaypoints.length === 0) return [];
  const sorted = [...allWaypoints].sort((a, b) => b.score - a.score);

  const chosen: FishNpcState[] = [];
  for (const c of sorted) {
    if (chosen.length >= maxCount) break;
    if (chosen.some((o) => Math.hypot(o.homeX - c.x, o.homeY - c.y) < minSpacing)) continue;

    const i = chosen.length;
    const seed = i + 1;
    const pool = allWaypoints.filter((w) => Math.hypot(w.x - c.x, w.y - c.y) <= POOL_RADIUS_PX);
    const spRoll = hash(seed, 17, 431);
    const species: FishSpecies = spRoll < 0.48 ? 'trout' : spRoll < 0.82 ? 'minnow' : 'koi';
    const heading = hash(seed, 23, 439) * Math.PI * 2;

    chosen.push({
      id: `fish_${i}`,
      kind: 'fish',
      species,
      seed,
      homeX: c.x,
      homeY: c.y,
      x: c.x,
      y: c.y,
      vx: 0,
      vy: 0,
      headingRad: heading,
      octant: angleToOctant(heading),
      tailFrame: 1,
      depth: 0.65 + hash(seed, 29, 443) * 0.25,
      targetX: c.x,
      targetY: c.y,
      state: 'drifting',
      stateEndsAtMs: nowMs + 900 + Math.round(hash(seed, 31, 449) * 1800),
      waypointStep: 0,
      ringBornAtMs: -Infinity,
      ringX: c.x,
      ringY: c.y,
      pool: pool.length > 0 ? pool : [{ x: c.x, y: c.y, nearBridge: c.nearBridge }],
      waterTileKeys: waterSet,
      tileWidth: tw,
      tileHeight: th,
      phase: hash(seed, 37, 457) * Math.PI * 2,
    });
  }

  return chosen;
}

function isPointInWater(npc: FishNpcState, worldX: number, worldY: number): boolean {
  const tx = Math.floor(worldX / npc.tileWidth);
  const ty = Math.floor(worldY / npc.tileHeight);
  return npc.waterTileKeys.has(`${tx},${ty}`);
}

function pickWaypoint(npc: FishNpcState, preferBridge: boolean): FishWaypoint {
  const step = npc.waypointStep + 1;
  if (preferBridge) {
    const shaded = npc.pool.filter((w) => w.nearBridge);
    if (shaded.length > 0) {
      return shaded[Math.floor(hash(npc.seed, step, 461) * shaded.length)]!;
    }
  }
  return npc.pool[Math.floor(hash(npc.seed, step, 467) * npc.pool.length)]!;
}

/** Advance a single Fish NPC one step on wall-clock time. */
export function stepFishNpc(npc: FishNpcState, ctx: NpcWorldContext): void {
  if (ctx.isInterior) return;
  const dt = Math.max(0, Math.min(0.25, ctx.dtSec));

  // Check nearest player for startle-dart reaction (sprinting or jumping along bank / bridge)
  let startlingPlayer: { x: number; y: number; dist: number } | null = null;
  for (const p of ctx.players) {
    const dist = Math.hypot(npc.x - p.x, npc.y - p.y);
    const loud =
      p.speed >= DART_PLAYER_SPEED ||
      p.action === 'run' ||
      p.action === 'jump' ||
      p.action === 'runjump';
    if (loud && dist < DART_RADIUS_PX && (!startlingPlayer || dist < startlingPlayer.dist)) {
      startlingPlayer = { x: p.x, y: p.y, dist };
    }
  }

  if (startlingPlayer && npc.state !== 'dart') {
    npc.state = 'dart';
    npc.stateEndsAtMs = ctx.nowMs + DART_DURATION_MS;
    npc.ringBornAtMs = ctx.nowMs;
    npc.ringX = npc.x;
    npc.ringY = npc.y;

    // Pick the pool waypoint farthest from the startling player
    let bestWp = npc.pool[0]!;
    let bestScore = -Infinity;
    for (const wp of npc.pool) {
      const d = Math.hypot(wp.x - startlingPlayer.x, wp.y - startlingPlayer.y);
      if (d > bestScore) {
        bestScore = d;
        bestWp = wp;
      }
    }
    npc.targetX = bestWp.x;
    npc.targetY = bestWp.y;
  } else if (ctx.nowMs >= npc.stateEndsAtMs) {
    npc.waypointStep += 1;
    const roll = hash(npc.seed, npc.waypointStep, 479);
    const nibbleChance = ctx.isRaining || (ctx.soak ?? 0) > 0.3 || ctx.dayNight.phase === 'dawn' || ctx.dayNight.phase === 'golden' ? 0.28 : 0.16;
    const shadeChance = ctx.dayNight.phase === 'day' && !ctx.isRaining ? 0.35 : 0.12;

    if (npc.state !== 'nibble' && roll < nibbleChance) {
      npc.state = 'nibble';
      npc.stateEndsAtMs = ctx.nowMs + 900;
      npc.ringBornAtMs = ctx.nowMs + 180;
      npc.ringX = npc.x;
      npc.ringY = npc.y;
    } else if (npc.state === 'cruising' || npc.state === 'bridgeShade' || npc.state === 'dart') {
      npc.state = 'drifting';
      npc.stateEndsAtMs = ctx.nowMs + 1400 + Math.round(hash(npc.seed, npc.waypointStep, 487) * 2000);
    } else {
      const seekBridge = roll < nibbleChance + shadeChance;
      npc.state = seekBridge ? 'bridgeShade' : 'cruising';
      const wp = pickWaypoint(npc, seekBridge);
      npc.targetX = wp.x;
      npc.targetY = wp.y;
      npc.stateEndsAtMs = ctx.nowMs + 3200 + Math.round(hash(npc.seed, npc.waypointStep, 491) * 2400);
    }
  }

  // Smooth steering inside water channel
  let desiredVx = 0;
  let desiredVy = 0;
  if (npc.state === 'drifting' || npc.state === 'nibble') {
    // Gentle river drift in current
    desiredVx = Math.cos(ctx.nowMs * 0.0014 + npc.phase) * 2.2;
    desiredVy = 1.6 + Math.sin(ctx.nowMs * 0.0018 + npc.phase) * 1.8;
  } else {
    const maxSpeed = npc.state === 'dart' ? 76 : npc.species === 'minnow' ? 24 : 17;
    const dx = npc.targetX - npc.x;
    const dy = npc.targetY - npc.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 5) {
      npc.state = 'drifting';
      npc.stateEndsAtMs = ctx.nowMs + 1500;
    } else {
      const spd = Math.min(maxSpeed, Math.max(7, dist * 1.3));
      desiredVx = (dx / dist) * spd;
      desiredVy = (dy / dist) * spd;
    }
  }

  const blend = Math.min(1, dt * (npc.state === 'dart' ? 9 : 3.8));
  npc.vx += (desiredVx - npc.vx) * blend;
  npc.vy += (desiredVy - npc.vy) * blend;

  const nextX = npc.x + npc.vx * dt;
  const nextY = npc.y + npc.vy * dt;
  if (isPointInWater(npc, nextX, nextY)) {
    npc.x = nextX;
    npc.y = nextY;
  } else {
    // Bounce softly back toward home pool center if touching a bank edge
    npc.vx = (npc.homeX - npc.x) * 0.8;
    npc.vy = (npc.homeY - npc.y) * 0.8;
    const safeX = npc.x + npc.vx * dt;
    const safeY = npc.y + npc.vy * dt;
    if (isPointInWater(npc, safeX, safeY)) {
      npc.x = safeX;
      npc.y = safeY;
    }
  }

  const speed = Math.hypot(npc.vx, npc.vy);
  if (speed > 2.2) {
    npc.headingRad = Math.atan2(npc.vy, npc.vx);
    npc.octant = angleToOctant(npc.headingRad);
  }

  // Crisp 3-pose tail wag cadence (faster when darting, lazy when drifting)
  const wagPeriodMs = npc.state === 'dart' ? 65 : speed > 10 ? 135 : 260;
  const seq: readonly FishTailFrame[] = [0, 1, 2, 1];
  npc.tailFrame = seq[Math.floor((ctx.nowMs + npc.seed * 83) / wagPeriodMs) % seq.length]!;

  // Underwater depth modulation (rises closer to surface during nibble, dives deeper when darting or at night)
  const targetDepth =
    npc.state === 'nibble'
      ? 0.2
      : npc.state === 'dart'
        ? 0.88
        : 0.62 + ctx.dayNight.fireflyAlpha * 0.2;
  npc.depth += (targetDepth - npc.depth) * Math.min(1, dt * 4);
}
