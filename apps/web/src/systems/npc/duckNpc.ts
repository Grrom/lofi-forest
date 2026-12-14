// Pure, Pixi-free duck behaviour: paddling about open water, tipping up to feed, paddling off from anyone who rushes
// the bank, and sleeping on the water at night. Wall-clock driven (nowMs).

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { canopyMetrics, treeLook } from '../../engine/trees/treeArt';
import { isMoving } from './stillness';
import type { NpcWorldContext } from './types';

export type DuckState = 'paddling' | 'floating' | 'dabbling' | 'fleeing' | 'sleeping';
export type DuckPose = 'swim' | 'paddle' | 'dabble' | 'sleep';

export interface DuckNpcState {
  id: string;
  kind: 'duck';
  seed: number;
  species: 'drake' | 'hen';
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  facing: 'left' | 'right';
  state: DuckState;
  pose: DuckPose;
  targetX: number;
  targetY: number;
  untilMs: number;
  step: number;
  /** When and where the latest ripple ring started (-Infinity when none). */
  ringBornAtMs: number;
  ringX: number;
  ringY: number;
  /** Open-water spots this duck swims between. */
  waypoints: ReadonlyArray<{ x: number; y: number }>;
  isWater: (x: number, y: number) => boolean;
}

const PADDLE_PX_PER_S = 9;
const FLEE_PX_PER_S = 34;
const FLEE_RADIUS_PX = 60;
const POOL_RADIUS_PX = 130;
/** A duck is wider than a point: the water has to reach this far either side of it. */
const MARGIN_X = 9;
const MARGIN_Y = 6;

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export interface SpawnDucksOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
}

export function spawnDucksForMap(map: ParsedTiledMap, options: SpawnDucksOptions = {}): DuckNpcState[] {
  if (options.isInterior) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const nowMs = options.nowMs ?? Date.now();
  const waterAt = (x: number, y: number) => {
    const tx = Math.floor(x / tw);
    const ty = Math.floor(y / th);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const g = map.ground[ty * map.width + tx];
    return g === GID.WATER_0 || g === GID.WATER_1;
  };
  // tree crowns hang over the banks; a duck under one could not be seen
  const crowns: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      if (map.entities[ty * map.width + tx] !== GID.TREE_TRUNK) continue;
      const look = treeLook(tx, ty);
      const { w, bottom, ground } = canopyMetrics(look.variant, look.shape);
      const cx = tx * tw + tw / 2;
      const baseY = (ty + 1) * th;
      crowns.push({ left: cx - w / 2, right: cx + w / 2, top: baseY - ground, bottom: baseY - ground + bottom });
    }
  }
  const covered = (x: number, y: number) => crowns.some((c) => x > c.left && x < c.right && y > c.top && y < c.bottom);
  const isWater = (x: number, y: number) =>
    !covered(x, y) &&
    waterAt(x - MARGIN_X, y - MARGIN_Y) && waterAt(x + MARGIN_X, y - MARGIN_Y) &&
    waterAt(x - MARGIN_X, y + MARGIN_Y) && waterAt(x + MARGIN_X, y + MARGIN_Y);

  const open: Array<{ x: number; y: number; order: number }> = [];
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const x = tx * tw + tw / 2;
      const y = ty * th + th / 2;
      if (isWater(x, y)) open.push({ x, y, order: hash(tx, ty, 9101) });
    }
  }
  if (open.length === 0) return [];
  open.sort((a, b) => a.order - b.order);

  const maxCount = options.maxCount ?? Math.max(2, Math.min(6, Math.round(open.length / 24)));
  const spacing = options.minSpacingPx ?? 56;
  const ducks: DuckNpcState[] = [];
  for (const spot of open) {
    if (ducks.length >= maxCount) break;
    if (ducks.some((d) => Math.hypot(d.homeX - spot.x, d.homeY - spot.y) < spacing)) continue;
    const seed = ducks.length + 1;
    const waypoints = open.filter((o) => Math.hypot(o.x - spot.x, o.y - spot.y) <= POOL_RADIUS_PX).map(({ x, y }) => ({ x, y }));
    ducks.push({
      id: `duck_${ducks.length}`,
      kind: 'duck',
      seed,
      species: seed % 2 === 1 ? 'drake' : 'hen',
      homeX: spot.x,
      homeY: spot.y,
      x: spot.x,
      y: spot.y,
      facing: hash(seed, 3, 9103) < 0.5 ? 'left' : 'right',
      state: 'floating',
      pose: 'swim',
      targetX: spot.x,
      targetY: spot.y,
      untilMs: nowMs + Math.round(hash(seed, 5, 9105) * 3000),
      step: 0,
      ringBornAtMs: -Infinity,
      ringX: spot.x,
      ringY: spot.y,
      waypoints,
      isWater,
    });
  }
  return ducks;
}

function clearPath(duck: DuckNpcState, to: { x: number; y: number }): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - duck.x, to.y - duck.y) / 6));
  for (let i = 1; i <= n; i++) {
    if (!duck.isWater(duck.x + ((to.x - duck.x) * i) / n, duck.y + ((to.y - duck.y) * i) / n)) return false;
  }
  return true;
}

function ripple(duck: DuckNpcState, nowMs: number): void {
  duck.ringBornAtMs = nowMs;
  duck.ringX = duck.x;
  duck.ringY = duck.y;
}

export function stepDuckNpc(duck: DuckNpcState, ctx: NpcWorldContext): void {
  const { nowMs } = ctx;
  const dt = Math.max(0, Math.min(0.25, ctx.dtSec));

  const threat = ctx.players.find((p) => isMoving(p) && Math.hypot(duck.x - p.x, duck.y - p.y) < FLEE_RADIUS_PX);
  if (threat && duck.state !== 'fleeing') {
    let best: { x: number; y: number } | null = null;
    let bestDistance = Math.hypot(duck.x - threat.x, duck.y - threat.y) + 8;
    for (const w of duck.waypoints) {
      const d = Math.hypot(w.x - threat.x, w.y - threat.y);
      if (d > bestDistance && Math.hypot(w.x - duck.x, w.y - duck.y) < 80 && clearPath(duck, w)) {
        best = w;
        bestDistance = d;
      }
    }
    if (best) {
      duck.state = 'fleeing';
      duck.targetX = best.x;
      duck.targetY = best.y;
      ripple(duck, nowMs);
    }
  }

  if (duck.state === 'fleeing' || duck.state === 'paddling') {
    const dx = duck.targetX - duck.x;
    const dy = duck.targetY - duck.y;
    const dist = Math.hypot(dx, dy);
    const speed = duck.state === 'fleeing' ? FLEE_PX_PER_S : PADDLE_PX_PER_S;
    if (dist <= Math.max(1, speed * dt)) {
      duck.x = duck.targetX;
      duck.y = duck.targetY;
      duck.state = 'floating';
      duck.untilMs = nowMs + 1200 + Math.round(hash(duck.seed, duck.step, 9107) * 3500);
    } else {
      duck.x += (dx / dist) * speed * dt;
      duck.y += (dy / dist) * speed * dt;
      if (Math.abs(dx) > 1) duck.facing = dx >= 0 ? 'right' : 'left';
      duck.pose = Math.floor((nowMs + duck.seed * 71) / (duck.state === 'fleeing' ? 120 : 320)) % 2 === 0 ? 'swim' : 'paddle';
      if (duck.state === 'fleeing' && nowMs - duck.ringBornAtMs > 420) ripple(duck, nowMs);
    }
    return;
  }

  if (ctx.dayNight.phase === 'night') {
    duck.state = 'sleeping';
    duck.pose = 'sleep';
    return;
  }
  if (duck.state === 'sleeping') duck.state = 'floating';

  if (duck.state === 'dabbling') {
    duck.pose = 'dabble';
    if (nowMs - duck.ringBornAtMs > 800) ripple(duck, nowMs);
    if (nowMs >= duck.untilMs) {
      duck.state = 'floating';
      duck.pose = 'swim';
      duck.untilMs = nowMs + 900;
    }
    return;
  }

  duck.pose = 'swim';
  if (nowMs < duck.untilMs) return;
  duck.step += 1;
  if (hash(duck.seed, duck.step, 9109) < 0.3) {
    duck.state = 'dabbling';
    duck.untilMs = nowMs + 1600;
    duck.pose = 'dabble';
    ripple(duck, nowMs);
    return;
  }
  const start = Math.floor(hash(duck.seed, duck.step, 9111) * duck.waypoints.length);
  for (let i = 0; i < duck.waypoints.length; i++) {
    const w = duck.waypoints[(start + i) % duck.waypoints.length]!;
    if (Math.hypot(w.x - duck.x, w.y - duck.y) < 14 || !clearPath(duck, w)) continue;
    duck.state = 'paddling';
    duck.targetX = w.x;
    duck.targetY = w.y;
    return;
  }
  duck.untilMs = nowMs + 2000;
}
