// Pure, Pixi-free Snail NPC behavior & habitat spawning. Snails come out on wet ground, crawl slowly about a patch of
// meadow, pause, and pull into their shell when someone comes close. As the ground dries they go back in and disappear.
// Wall-clock driven (nowMs), like the other NPCs.

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { makeStandable, pathIsStandable, type StandableFn } from './standable';
import type { NpcWorldContext } from './types';

export type SnailBehaviorState = 'crawling' | 'resting' | 'tucked';
/** 0 and 1 are the two crawling poses (eyestalks out, body stretched and bunched); 2 is tucked into the shell. */
export type SnailPose = 0 | 1 | 2;

export interface SnailNpcState {
  id: string;
  kind: 'snail';
  seed: number;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  facing: 'left' | 'right';
  targetX: number;
  targetY: number;
  state: SnailBehaviorState;
  stateEndsAtMs: number;
  waypointStep: number;
  activity: number;
  pose: SnailPose;
  /** Whether a spot is dry land a snail can crawl on (never water, walls or trees). */
  canStand: StandableFn;
}

const ROAM_RADIUS_PX = 44;
const CRAWL_SPEED_PX_S = 4.5;
const TUCK_RADIUS_PX = 24;
const TUCK_MS = 2800;
const CRAWL_POSE_MS = 650;

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export interface SpawnSnailsOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

/** Snails like lush damp corners: meadow with tall grass or bushes about it, and the grass by trees. */
function habitatWeight(ground: number, entity: number, canopy: number, neighbourLush: number): number {
  if (canopy !== 0 || entity !== 0) return 0;
  if (ground !== GID.GRASS_0 && ground !== GID.GRASS_1) return 0;
  return 1 + neighbourLush * 2.5;
}

export function spawnSnailsForMap(map: ParsedTiledMap, options: SpawnSnailsOptions = {}): SnailNpcState[] {
  if (options.isInterior) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const maxCount = options.maxCount ?? Math.max(4, Math.min(12, Math.round((map.width * map.height) / 200)));
  const minSpacing = options.minSpacingPx ?? 80;
  const nowMs = options.nowMs ?? Date.now();

  const canStand = makeStandable(map);
  const lushAt = (tx: number, ty: number) => {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx, y = ty + dy;
        if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
        const e = map.entities[y * map.width + x] ?? 0;
        if (e === GID.TALL_GRASS || e === GID.BUSH || e === GID.BUSH_MEDIUM || e === GID.BUSH_LARGE || e === GID.TREE_TRUNK) n++;
      }
    }
    return Math.min(1, n / 3);
  };
  const candidates: Array<{ x: number; y: number; score: number }> = [];
  for (let ty = 2; ty < map.height - 2; ty++) {
    for (let tx = 2; tx < map.width - 2; tx++) {
      const idx = ty * map.width + tx;
      const w = habitatWeight(map.ground[idx] ?? 0, map.entities[idx] ?? 0, map.canopy[idx] ?? 0, lushAt(tx, ty));
      if (w <= 0) continue;
      const x = tx * tw + tw * (0.3 + hash(tx, ty, 6201) * 0.4), y = ty * th + th * (0.4 + hash(tx, ty, 6203) * 0.4);
      if (!canStand(x, y)) continue;
      candidates.push({ x, y, score: w + hash(tx, ty, 6205) * 1.5 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen: SnailNpcState[] = [];
  for (const c of candidates) {
    if (chosen.length >= maxCount) break;
    if (chosen.some((o) => Math.hypot(o.homeX - c.x, o.homeY - c.y) < minSpacing)) continue;
    const i = chosen.length;
    const seed = i + 1;
    chosen.push({
      id: `snail_${i}`,
      kind: 'snail',
      seed,
      homeX: c.x,
      homeY: c.y,
      x: c.x,
      y: c.y,
      facing: hash(seed, 11, 6207) < 0.5 ? 'right' : 'left',
      targetX: c.x,
      targetY: c.y,
      state: 'tucked',
      stateEndsAtMs: nowMs,
      waypointStep: 0,
      activity: 0,
      pose: 2,
      canStand,
    });
  }
  return chosen;
}

/** How far out snails are (0..1): they come out as the ground gets properly wet and tuck away as it dries. */
export function snailTargetActivity(ctx: NpcWorldContext): number {
  if (ctx.isInterior) return 0;
  return Math.max(0, Math.min(1, ((ctx.soak ?? 0) - 0.22) / 0.2));
}

function nextWaypoint(npc: SnailNpcState): void {
  npc.waypointStep += 1;
  const a = hash(npc.seed, npc.waypointStep, 6211) * Math.PI * 2;
  const d = 10 + hash(npc.seed, npc.waypointStep, 6213) * (ROAM_RADIUS_PX - 10);
  npc.targetX = npc.homeX + Math.cos(a) * d;
  npc.targetY = npc.homeY + Math.sin(a) * d * 0.7;
}

/**
 * Advance a single Snail NPC one step on wall-clock time. Whether a snail is on the map at all is up to spawnRules.ts; once there, on dry ground it stays pulled
 * into its shell, and it puts its head out and crawls once the ground is properly wet.
 */
export function stepSnailNpc(npc: SnailNpcState, ctx: NpcWorldContext): void {
  const dt = Math.max(0, Math.min(0.25, ctx.dtSec));
  const awake = snailTargetActivity(ctx) > 0.01;
  npc.activity = awake ? 1 : 0;

  if (!awake) {
    // dry: pull in and stay put, shell and all
    npc.state = 'tucked';
    npc.pose = 2;
    npc.stateEndsAtMs = ctx.nowMs + 1500;
    return;
  }

  // pull into the shell when someone comes close, and stay in a while
  for (const p of ctx.players) {
    if (Math.hypot(npc.x - p.x, npc.y - p.y) < TUCK_RADIUS_PX) {
      npc.state = 'tucked';
      npc.stateEndsAtMs = ctx.nowMs + TUCK_MS;
    }
  }

  if (npc.state === 'tucked') {
    npc.pose = 2;
    if (ctx.nowMs >= npc.stateEndsAtMs) {
      npc.state = 'resting';
      npc.stateEndsAtMs = ctx.nowMs + 600;
    }
    return;
  }

  if (npc.state === 'resting') {
    npc.pose = 0;
    if (ctx.nowMs >= npc.stateEndsAtMs) {
      nextWaypoint(npc);
      npc.state = 'crawling';
      npc.stateEndsAtMs = ctx.nowMs + 40_000;
    }
    return;
  }

  // crawling: slow and steady, alternating the two poses
  const dx = npc.targetX - npc.x, dy = npc.targetY - npc.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1.5 || ctx.nowMs >= npc.stateEndsAtMs) {
    npc.state = 'resting';
    npc.stateEndsAtMs = ctx.nowMs + 2500 + Math.round(hash(npc.seed, npc.waypointStep, 6217) * 4500);
    npc.pose = 0;
    return;
  }
  const step = Math.min(dist, CRAWL_SPEED_PX_S * dt);
  const nx = npc.x + (dx / dist) * step, ny = npc.y + (dy / dist) * step;
  if (!pathIsStandable(npc.canStand, npc.x, npc.y, nx + (dx / dist) * 3, ny + (dy / dist) * 3)) {
    // water or a wall ahead: stop and choose another way after a rest
    npc.state = 'resting';
    npc.stateEndsAtMs = ctx.nowMs + 800;
    npc.pose = 0;
    return;
  }
  npc.x = nx;
  npc.y = ny;
  if (Math.abs(dx) > 0.5) npc.facing = dx >= 0 ? 'right' : 'left';
  npc.pose = Math.floor((ctx.nowMs + npc.seed * 131) / CRAWL_POSE_MS) % 2 === 0 ? 0 : 1;
}
