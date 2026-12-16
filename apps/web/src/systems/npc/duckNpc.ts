// Pure, Pixi-free duck behaviour: paddling about open water, tipping up to feed, paddling off from anyone who rushes
// the bank, and sleeping on the water at night. Wall-clock driven (nowMs).

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { canopyMetrics, treeLook } from '../../engine/trees/treeArt';
import { isMoving } from './stillness';
import type { NpcWorldContext } from './types';

export type DuckState = 'paddling' | 'floating' | 'dabbling' | 'fleeing' | 'sleeping' | 'toBank' | 'onBank';
export type DuckPose = 'swim' | 'paddle' | 'dabble' | 'sleep' | 'stand' | 'idle' | 'preen' | 'walk1' | 'walk2' | 'walk3' | 'walk4';

/** How long each waddle frame holds before advancing (ms). */
const WADDLE_STEP_MS = 165;
const WALK_FRAMES: readonly DuckPose[] = ['walk1', 'walk2', 'walk3', 'walk4'];
const LAND_IDLE_STEP_MS = 650;

/** Cycles through the 4-frame waddle on wall-clock time, phase-offset per duck so a flock doesn't step in unison. */
export function waddlePose(seed: number, nowMs: number): DuckPose {
  const idx = Math.floor((nowMs + seed * 97) / WADDLE_STEP_MS) % WALK_FRAMES.length;
  return WALK_FRAMES[idx < 0 ? idx + WALK_FRAMES.length : idx]!;
}

/** Cycles through subtle standing/breathing and preening poses while idling on the bank. */
export function landIdlePose(seed: number, nowMs: number): DuckPose {
  const phase = Math.floor((nowMs + seed * 313) / LAND_IDLE_STEP_MS) % 7;
  const p = phase < 0 ? phase + 7 : phase;
  if (p === 4 || p === 5) return 'preen';
  return p % 2 === 0 ? 'stand' : 'idle';
}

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
  /** Nearby dry-shore spots the duck can occasionally waddle onto. */
  bankSpots: ReadonlyArray<{ x: number; y: number }>;
}

const PADDLE_PX_PER_S = 9;
const WADDLE_PX_PER_S = 6;
const FLEE_PX_PER_S = 34;
const FLEE_RADIUS_PX = 60;
const POOL_RADIUS_PX = 130;
/** A duck is wider than a point: the water has to reach this far either side of it. */
const MARGIN_X = 9;
const MARGIN_Y = 6;
/** How close a bank spot must be to the pool edge. */
const BANK_SCAN_RADIUS_PX = 56;
/** Probability of a floating duck choosing to waddle to a bank spot on each decision tick. */
const BANK_PROB = 0.07;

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

  /** True when a point is dry, within map bounds, and not under a tree canopy. */
  const isDryShore = (x: number, y: number): boolean => {
    const tx = Math.floor(x / tw);
    const ty = Math.floor(y / th);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    if (covered(x, y)) return false;
    // must not be water
    if (waterAt(x, y)) return false;
    // must not be blocked by an entity (e.g. tree trunk, bush)
    const idx = ty * map.width + tx;
    const e = map.entities[idx] ?? 0;
    if (e !== 0 && e !== GID.TALL_GRASS) return false;
    return true;
  };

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

    // Find dry-shore spots adjacent to this pool. A big pool's water can be far from any shore at the
    // spawn point itself, so scan out from every waypoint the duck actually swims to, not just home.
    const bankSpots: Array<{ x: number; y: number }> = [];
    const seen = new Set<string>();
    const scanRadTiles = Math.ceil(BANK_SCAN_RADIUS_PX / tw) + 1;
    scan: for (const w of waypoints) {
      const cx = Math.floor(w.x / tw);
      const cy = Math.floor(w.y / th);
      for (let dy = -scanRadTiles; dy <= scanRadTiles; dy++) {
        for (let dx = -scanRadTiles; dx <= scanRadTiles; dx++) {
          const bx = (cx + dx) * tw + tw / 2;
          const by = (cy + dy) * th + th / 2;
          if (Math.hypot(bx - w.x, by - w.y) > BANK_SCAN_RADIUS_PX) continue;
          const key = `${bx},${by}`;
          if (seen.has(key)) continue;
          if (!isDryShore(bx, by)) continue;
          // must be adjacent to at least one water tile
          const adjWater = waterAt(bx - tw, by) || waterAt(bx + tw, by) || waterAt(bx, by - th) || waterAt(bx, by + th)
            || waterAt(bx - tw * 0.5, by - th * 0.5) || waterAt(bx + tw * 0.5, by - th * 0.5)
            || waterAt(bx - tw * 0.5, by + th * 0.5) || waterAt(bx + tw * 0.5, by + th * 0.5);
          if (!adjWater) continue;
          seen.add(key);
          bankSpots.push({ x: bx, y: by });
          if (bankSpots.length >= 3) break scan;
        }
      }
    }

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
      bankSpots,
    });
  }
  return ducks;
}

/**
 * Returns true when the straight path from duck's current position to `to` is clear.
 * When `fromDry` is true the duck may start from a non-water tile (e.g. a bank spot)
 * but must end up in water; intermediate points starting from dry land are skipped
 * until the path enters water, then it must stay in water.
 */
function clearPath(duck: DuckNpcState, to: { x: number; y: number }, fromDry = false): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - duck.x, to.y - duck.y) / 6));
  let enteredWater = false;
  for (let i = 1; i <= n; i++) {
    const px = duck.x + ((to.x - duck.x) * i) / n;
    const py = duck.y + ((to.y - duck.y) * i) / n;
    const inWater = duck.isWater(px, py);
    if (inWater) enteredWater = true;
    if (!inWater) {
      // Allow dry start if fromDry and we haven't entered water yet
      if (fromDry && !enteredWater) continue;
      // Allow dry end only for the last segment (the bank spot itself)
      if (i === n && fromDry) continue;
      return false;
    }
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

  // Flee check: works from water and from bank
  const threat = ctx.players.find((p) => isMoving(p) && Math.hypot(duck.x - p.x, duck.y - p.y) < FLEE_RADIUS_PX);
  if (threat && duck.state !== 'fleeing') {
    const onBank = duck.state === 'onBank' || duck.state === 'toBank';
    let best: { x: number; y: number } | null = null;
    let bestDistance = Math.hypot(duck.x - threat.x, duck.y - threat.y) + 8;
    for (const w of duck.waypoints) {
      const d = Math.hypot(w.x - threat.x, w.y - threat.y);
      if (d > bestDistance && Math.hypot(w.x - duck.x, w.y - duck.y) < 80 && clearPath(duck, w, onBank)) {
        best = w;
        bestDistance = d;
      }
    }
    // Cornered with no further water to swim to: scramble up the bank instead, same as a real duck would.
    if (!best && !onBank) {
      for (const w of duck.bankSpots) {
        const d = Math.hypot(w.x - threat.x, w.y - threat.y);
        if (d > bestDistance && clearPath(duck, w, true)) {
          best = w;
          bestDistance = d;
        }
      }
    }
    if (best) {
      duck.state = 'fleeing';
      duck.targetX = best.x;
      duck.targetY = best.y;
      ripple(duck, nowMs);
    }
  }

  if (duck.state === 'fleeing' || duck.state === 'paddling' || duck.state === 'toBank') {
    const dx = duck.targetX - duck.x;
    const dy = duck.targetY - duck.y;
    const dist = Math.hypot(dx, dy);
    const inWater = duck.isWater(duck.x, duck.y);
    const speed = duck.state === 'fleeing' ? FLEE_PX_PER_S : inWater ? PADDLE_PX_PER_S : WADDLE_PX_PER_S;
    const landedOnBank = duck.state === 'toBank' || (duck.state === 'fleeing' && !duck.isWater(duck.targetX, duck.targetY));
    if (dist <= Math.max(1, speed * dt)) {
      duck.x = duck.targetX;
      duck.y = duck.targetY;
      if (landedOnBank) {
        duck.state = 'onBank';
        duck.pose = landIdlePose(duck.seed, nowMs);
        // Stay on the bank for 4-9 seconds
        duck.untilMs = nowMs + 4000 + Math.round(hash(duck.seed, duck.step, 9113) * 5000);
      } else {
        duck.state = 'floating';
        duck.untilMs = nowMs + 1200 + Math.round(hash(duck.seed, duck.step, 9107) * 3500);
      }
    } else {
      duck.x += (dx / dist) * speed * dt;
      duck.y += (dy / dist) * speed * dt;
      if (Math.abs(dx) > 1) duck.facing = dx >= 0 ? 'right' : 'left';
      // Pose follows whether the duck's updated position is in water or on dry land,
      // so a duck swimming across the pond toward a bank spot never walks on water.
      if (duck.isWater(duck.x, duck.y)) {
        duck.pose = Math.floor((nowMs + duck.seed * 71) / (duck.state === 'fleeing' ? 120 : 320)) % 2 === 0 ? 'swim' : 'paddle';
        if (duck.state === 'fleeing' && nowMs - duck.ringBornAtMs > 420) ripple(duck, nowMs);
      } else {
        duck.pose = waddlePose(duck.seed, nowMs);
      }
    }
    return;
  }

  // On the bank: idle (breathe/bob and occasionally preen) for a while then waddle back to water
  if (duck.state === 'onBank') {
    duck.pose = landIdlePose(duck.seed, nowMs);
    if (nowMs >= duck.untilMs) {
      // Waddle back to the nearest waypoint
      let nearest: { x: number; y: number } | null = null;
      let nearestDist = Infinity;
      for (const w of duck.waypoints) {
        const d = Math.hypot(w.x - duck.x, w.y - duck.y);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = w;
        }
      }
      if (nearest) {
        duck.state = 'paddling';
        duck.targetX = nearest.x;
        duck.targetY = nearest.y;
      } else {
        // Fallback: go home
        duck.state = 'paddling';
        duck.targetX = duck.homeX;
        duck.targetY = duck.homeY;
      }
      duck.step += 1;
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

  // Occasional bank visit (only when awake, floating, and bank spots exist)
  if (duck.bankSpots.length > 0 && hash(duck.seed, duck.step, 9115) < BANK_PROB) {
    const bi = Math.floor(hash(duck.seed, duck.step, 9117) * duck.bankSpots.length);
    const bank = duck.bankSpots[bi]!;
    duck.state = 'toBank';
    duck.targetX = bank.x;
    duck.targetY = bank.y;
    return;
  }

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

/**
 * Debug-only commands for manually driving a duck to the bank or back to water, bypassing the
 * usual random decision. Used by the dev NPC debug panel to demonstrate the behaviour on demand.
 */
export function debugSendDuckToBank(duck: DuckNpcState): boolean {
  if (duck.bankSpots.length === 0 || duck.state === 'onBank' || duck.state === 'toBank') return false;
  const bank = duck.bankSpots[Math.floor(hash(duck.seed, duck.step, 9201) * duck.bankSpots.length)]!;
  duck.state = 'toBank';
  duck.targetX = bank.x;
  duck.targetY = bank.y;
  duck.step += 1;
  return true;
}

export function debugSendDuckToWater(duck: DuckNpcState): boolean {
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
