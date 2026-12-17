// Pure, Pixi-free sparrow and robin behaviour. They forage and perch through the day, are busiest at dawn, roost in the
// trees at dusk and in the rain, and sleep at night. Walking past makes them hop off, running sends them to the trees,
// and the longer you keep still the closer they come. They never vanish. Wall-clock driven (nowMs).

import { TILE_SIZE } from '@lofi/shared';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { collectPerches, type Perch } from './birdPerches';
import { makeStandable, pathIsStandable, type StandableFn } from './standable';
import { isMoving } from './stillness';
import type { NpcPlayerSample, NpcWorldContext } from './types';

export type BirdSpecies = 'sparrow' | 'robin';
export type BirdMode = 'foraging' | 'flying' | 'perched' | 'visiting' | 'sleeping';
export type BirdPose = 'stand' | 'peck' | 'tug' | 'flyUp' | 'flyDown' | 'sleep';
export type BirdMood = 'dawn' | 'day' | 'dusk' | 'rain' | 'night';
/** Where a trusting bird settles: on the ground by you, on the seat beside you, or on your head. */
export type VisitSpot = 'near' | 'seat' | 'head';

export interface BirdVisit {
  playerX: number;
  playerY: number;
  spot: VisitSpot;
}

interface BirdFlight {
  fromX: number;
  fromY: number;
  fromAlt: number;
  toX: number;
  toY: number;
  toAlt: number;
  startMs: number;
  durationMs: number;
  lift: number;
  /** What the bird does when it lands. */
  then: 'foraging' | 'perched' | 'visiting' | 'sleeping';
  perch: Perch | null;
}

export interface BirdNpcState {
  id: string;
  kind: 'bird';
  species: BirdSpecies;
  seed: number;
  /** Birds with the same flock id land together and startle together. */
  flock: number;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  altitude: number;
  facing: 'left' | 'right';
  mode: BirdMode;
  pose: BirdPose;
  /** When to make the next decision. */
  untilMs: number;
  step: number;
  hopFromX: number;
  hopFromY: number;
  hopToX: number;
  hopToY: number;
  hopStartMs: number;
  flight: BirdFlight | null;
  perch: Perch | null;
  /** A delayed take-off, so a flock leaves a split second apart. */
  startleAtMs: number | null;
  visit: BirdVisit | null;
  /** Perches this bird knows, nearest to home first. */
  perches: readonly Perch[];
  canStand: StandableFn;
}

export const TRUST_NEAR_MS = 60_000;
export const TRUST_TOUCH_MS = 10 * 60_000;

const RUN_STARTLE_PX = 80;
const WALK_SHY_PX = 44;
const RUN_SPEED = 70;
const VISIT_REACH_PX = 240;
const FLIGHT_PX_PER_S = 110;
const HOP_MS = 170;
const HOP_PX = 7;
const ROAM_PX = 46;
const HEAD_ALT = 44;
const SEATED_HEAD_ALT = 36;

function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function birdMood(ctx: NpcWorldContext): BirdMood {
  const { phase } = ctx.dayNight;
  if (phase === 'night') return 'night';
  if (ctx.isRaining) return 'rain';
  if (phase === 'twilight') return 'dusk';
  return phase === 'dawn' ? 'dawn' : 'day';
}

export interface SpawnBirdsOptions {
  isInterior?: boolean;
  maxCount?: number;
  minSpacingPx?: number;
  nowMs?: number;
  /** Lay out up to this many flocks, each species picked at random, instead of the usual fixed sparrow/robin split. */
  maxFlocks?: number;
}

/** Sparrows in small flocks (one by the cabin) and robins on their own, on open grass. */
export function spawnBirdsForMap(map: ParsedTiledMap, options: SpawnBirdsOptions = {}): BirdNpcState[] {
  if (options.isInterior) return [];
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const nowMs = options.nowMs ?? Date.now();
  const canStand = makeStandable(map);
  const perches = collectPerches(map);

  const grass: Array<{ x: number; y: number; order: number }> = [];
  for (let ty = 2; ty < map.height - 2; ty++) {
    for (let tx = 2; tx < map.width - 2; tx++) {
      const idx = ty * map.width + tx;
      const g = map.ground[idx] ?? 0;
      if (g !== GID.GRASS_0 && g !== GID.GRASS_1) continue;
      const x = tx * tw + tw / 2;
      const y = ty * th + th / 2;
      if ((map.entities[idx] ?? 0) !== 0 || (map.canopy[idx] ?? 0) !== 0 || !canStand(x, y)) continue;
      grass.push({ x, y, order: hash(tx, ty, 8101) });
    }
  }
  if (grass.length === 0) return [];
  grass.sort((a, b) => a.order - b.order);

  const area = map.width * map.height;
  const flockCount = Math.max(3, Math.min(5, Math.round(area / 900)));
  const robinCount = Math.max(3, Math.min(5, Math.round(area / 1000)));
  const cabin = perches.find((p) => p.kind === 'roof');
  const spacing = options.minSpacingPx ?? 220;

  const centres: Array<{ x: number; y: number; species: BirdSpecies }> = [];
  if (cabin) {
    // the first flock lives on the grass nearest the cabin
    const near = grass.reduce((a, b) =>
      Math.hypot(a.x - cabin.x, a.y - cabin.y) <= Math.hypot(b.x - cabin.x, b.y - cabin.y) ? a : b
    );
    centres.push({ x: near.x, y: near.y, species: 'sparrow' });
  }
  for (const spot of grass) {
    if (centres.length >= (options.maxFlocks ?? flockCount + robinCount)) break;
    if (centres.some((c) => Math.hypot(c.x - spot.x, c.y - spot.y) < spacing)) continue;
    const species: BirdSpecies =
      options.maxFlocks !== undefined
        ? hash(centres.length, 13, 8113) < 0.55 ? 'sparrow' : 'robin'
        : centres.length < flockCount ? 'sparrow' : 'robin';
    centres.push({ x: spot.x, y: spot.y, species });
  }

  const birds: BirdNpcState[] = [];
  const maxCount = options.maxCount ?? 24;
  centres.forEach((centre, flock) => {
    const size = centre.species === 'sparrow' ? 2 + Math.floor(hash(flock, 3, 8103) * 3) : 1;
    const known = [...perches]
      .sort((a, b) => Math.hypot(a.x - centre.x, a.y - centre.y) - Math.hypot(b.x - centre.x, b.y - centre.y))
      .slice(0, 12);
    for (let i = 0; i < size && birds.length < maxCount; i++) {
      const seed = birds.length + 1;
      const ox = centre.x + (hash(seed, 5, 8105) - 0.5) * 30;
      const oy = centre.y + (hash(seed, 7, 8107) - 0.5) * 18;
      const ok = canStand(ox, oy);
      const x = ok ? ox : centre.x;
      const y = ok ? oy : centre.y;
      birds.push({
        id: `bird_${birds.length}`,
        kind: 'bird',
        species: centre.species,
        seed,
        flock,
        homeX: x,
        homeY: y,
        x,
        y,
        altitude: 0,
        facing: hash(seed, 9, 8109) < 0.5 ? 'left' : 'right',
        mode: 'foraging',
        pose: 'stand',
        untilMs: nowMs + Math.round(hash(seed, 11, 8111) * 1500),
        step: 0,
        hopFromX: x,
        hopFromY: y,
        hopToX: x,
        hopToY: y,
        hopStartMs: -HOP_MS,
        flight: null,
        perch: null,
        startleAtMs: null,
        visit: null,
        perches: known,
        canStand,
      });
    }
  });
  return birds;
}

function flyTo(
  bird: BirdNpcState,
  to: { x: number; y: number; altitude: number },
  then: BirdFlight['then'],
  nowMs: number,
  perch: Perch | null = null
): void {
  const dist = Math.hypot(to.x - bird.x, to.y - bird.y, to.altitude - bird.altitude);
  bird.flight = {
    fromX: bird.x,
    fromY: bird.y,
    fromAlt: bird.altitude,
    toX: to.x,
    toY: to.y,
    toAlt: to.altitude,
    startMs: nowMs,
    durationMs: Math.max(350, (dist / FLIGHT_PX_PER_S) * 1000),
    lift: 6 + Math.min(26, dist * 0.18),
    then,
    perch,
  };
  bird.mode = 'flying';
  bird.perch = null;
  if (Math.abs(to.x - bird.x) > 1) bird.facing = to.x >= bird.x ? 'right' : 'left';
}

/** A perch for this bird: a tree when it wants shelter, any of its nearby ones otherwise; away from `threat`. */
function pickPerch(bird: BirdNpcState, shelter: boolean, threat?: { x: number; y: number }): Perch | null {
  let options = bird.perches.filter((p) => (shelter ? p.kind === 'tree' : true));
  if (options.length === 0) options = [...bird.perches];
  if (threat) {
    const clear = options.filter((p) => Math.hypot(p.x - threat.x, p.y - threat.y) > RUN_STARTLE_PX);
    if (clear.length > 0) options = clear;
  }
  if (options.length === 0) return null;
  // flock mates choose around the same few perches, so they end up together
  const first = Math.floor(hash(bird.flock + 1, bird.step, 8113) * Math.min(4, options.length));
  const perch = options[(first + (bird.seed % 3)) % options.length]!;
  // each bird has its own place along the perch, so two never sit exactly on top of each other
  return { ...perch, x: perch.x + ((bird.seed % 5) - 2) * 6, altitude: perch.altitude + (bird.seed % 3) * 3 };
}

function goToPerch(bird: BirdNpcState, nowMs: number, shelter: boolean, asleep: boolean, threat?: { x: number; y: number }): void {
  bird.step += 1;
  const perch = pickPerch(bird, shelter, threat);
  if (perch) flyTo(bird, perch, asleep ? 'sleeping' : 'perched', nowMs, perch);
  else if (asleep) {
    bird.mode = 'sleeping';
    bird.altitude = 0;
  }
}

function flyDown(bird: BirdNpcState, nowMs: number): void {
  bird.step += 1;
  for (let i = 0; i < 6; i++) {
    const x = bird.homeX + (hash(bird.seed, bird.step + i, 8115) - 0.5) * ROAM_PX * 2;
    const y = bird.homeY + (hash(bird.seed, bird.step + i, 8117) - 0.5) * ROAM_PX;
    if (bird.canStand(x, y)) {
      flyTo(bird, { x, y, altitude: 0 }, 'foraging', nowMs);
      return;
    }
  }
  flyTo(bird, { x: bird.homeX, y: bird.homeY, altitude: 0 }, 'foraging', nowMs);
}

function startHop(bird: BirdNpcState, angle: number, length: number, nowMs: number): boolean {
  const x = bird.x + Math.cos(angle) * length;
  const y = bird.y + Math.sin(angle) * length * 0.6;
  if (!pathIsStandable(bird.canStand, bird.x, bird.y, x, y)) return false;
  bird.hopFromX = bird.x;
  bird.hopFromY = bird.y;
  bird.hopToX = x;
  bird.hopToY = y;
  bird.hopStartMs = nowMs;
  bird.facing = x >= bird.x ? 'right' : 'left';
  return true;
}

function visitTarget(visit: BirdVisit, bird: BirdNpcState, sitting: boolean): { x: number; y: number; altitude: number } {
  const side = bird.seed % 2 === 0 ? 1 : -1;
  if (visit.spot === 'head') {
    return { x: visit.playerX, y: visit.playerY + 1, altitude: sitting ? SEATED_HEAD_ALT : HEAD_ALT };
  }
  if (visit.spot === 'seat') return { x: visit.playerX + side * 17, y: visit.playerY + 1, altitude: 8 };
  return { x: visit.playerX + side * 19, y: visit.playerY + 5, altitude: 0 };
}

const playerAt = (players: readonly NpcPlayerSample[], visit: BirdVisit) =>
  players.find((p) => Math.hypot(p.x - visit.playerX, p.y - visit.playerY) <= 4);

/** Give each quiet player their visitors: one nearby after a minute, a second on the head after ten. */
function assignVisitors(birds: readonly BirdNpcState[], ctx: NpcWorldContext): void {
  const mood = birdMood(ctx);
  if (mood !== 'day' && mood !== 'dawn') return;
  for (const p of ctx.players) {
    const still = p.stillMs ?? 0;
    if (still < TRUST_NEAR_MS || isMoving(p)) continue;
    const mine = birds.filter((b) => b.visit && Math.hypot(b.visit.playerX - p.x, b.visit.playerY - p.y) <= 4);
    const touching = still >= TRUST_TOUCH_MS;
    const groundVisitor = mine.find((b) => b.visit!.spot !== 'head');
    // once up on the seat, a bird stays there while you're trusted and near, even if `sit` flickers off for a
    // frame (re-deriving this from the live action every tick sent it back and forth between seat and near)
    const alreadySeated = groundVisitor?.visit!.spot === 'seat';
    const beside: VisitSpot = touching && (p.action === 'sit' || alreadySeated) ? 'seat' : 'near';
    const wanted: VisitSpot[] = touching ? [beside, 'head'] : [beside];
    for (const spot of wanted) {
      const existing = mine.find((b) => (spot === 'head' ? b.visit!.spot === 'head' : b.visit!.spot !== 'head'));
      if (existing) {
        // the one on the ground hops up onto the seat once it is sure of you
        if (existing.visit!.spot !== spot) {
          existing.visit!.spot = spot;
          flyTo(existing, visitTarget(existing.visit!, existing, p.action === 'sit'), 'visiting', ctx.nowMs);
        }
        continue;
      }
      let best: BirdNpcState | null = null;
      let bestDistance = VISIT_REACH_PX;
      for (const bird of birds) {
        if (bird.visit || bird.startleAtMs !== null || bird.mode === 'flying' || bird.mode === 'sleeping') continue;
        const d = Math.hypot(bird.x - p.x, bird.y - p.y);
        if (d < bestDistance) {
          best = bird;
          bestDistance = d;
        }
      }
      if (!best) continue;
      best.visit = { playerX: p.x, playerY: p.y, spot };
      mine.push(best);
      flyTo(best, visitTarget(best.visit, best, p.action === 'sit'), 'visiting', ctx.nowMs);
    }
  }
}

/** Running or jumping nearby scares a bird and, a beat later each, its whole flock. */
function startle(birds: readonly BirdNpcState[], ctx: NpcWorldContext): void {
  for (const bird of birds) {
    if (bird.mode === 'flying' || bird.mode === 'sleeping' || bird.startleAtMs !== null || bird.altitude > 48) continue;
    const scary = ctx.players.find(
      (p) =>
        Math.hypot(bird.x - p.x, bird.y - p.y) < RUN_STARTLE_PX &&
        (p.speed >= RUN_SPEED || p.action === 'run' || p.action === 'jump' || p.action === 'runjump')
    );
    if (!scary) continue;
    let delay = 0;
    for (const mate of birds) {
      if (mate.flock !== bird.flock || mate.mode === 'flying' || mate.mode === 'sleeping' || mate.startleAtMs !== null) continue;
      if (Math.hypot(mate.x - bird.x, mate.y - bird.y) > 90) continue;
      mate.startleAtMs = ctx.nowMs + (mate === bird ? 0 : (delay += 90));
    }
  }
}

function stepOne(bird: BirdNpcState, ctx: NpcWorldContext): void {
  const { nowMs } = ctx;
  const mood = birdMood(ctx);

  if (bird.startleAtMs !== null && nowMs >= bird.startleAtMs) {
    bird.startleAtMs = null;
    bird.visit = null;
    const away = (p: NpcPlayerSample) => Math.hypot(p.x - bird.x, p.y - bird.y);
    const threat = [...ctx.players].sort((a, b) => away(a) - away(b))[0];
    goToPerch(bird, nowMs, true, false, threat);
    bird.untilMs = nowMs + 4000 + Math.round(hash(bird.seed, bird.step, 8119) * 4000);
  }

  if (bird.visit) {
    const player = playerAt(ctx.players, bird.visit);
    if (!player || isMoving(player) || (mood !== 'day' && mood !== 'dawn')) {
      bird.visit = null;
      goToPerch(bird, nowMs, true, false, player ?? { x: bird.x, y: bird.y });
      bird.untilMs = nowMs + 3000;
    }
  }

  const flight = bird.flight;
  if (flight) {
    const u = Math.min(1, (nowMs - flight.startMs) / flight.durationMs);
    bird.x = flight.fromX + (flight.toX - flight.fromX) * u;
    bird.y = flight.fromY + (flight.toY - flight.fromY) * u;
    bird.altitude = flight.fromAlt + (flight.toAlt - flight.fromAlt) * u + Math.sin(u * Math.PI) * flight.lift;
    bird.pose = Math.floor((nowMs + bird.seed * 37) / 90) % 2 === 0 ? 'flyUp' : 'flyDown';
    if (u >= 1) {
      bird.altitude = flight.toAlt;
      bird.mode = flight.then;
      bird.perch = flight.perch;
      bird.flight = null;
      bird.hopStartMs = -HOP_MS * 4;
      bird.pose = flight.then === 'sleeping' ? 'sleep' : 'stand';
      if (flight.then === 'perched') bird.untilMs = nowMs + 4000 + Math.round(hash(bird.seed, bird.step, 8121) * 5000);
      if (flight.then === 'foraging') bird.untilMs = nowMs + 400;
    }
    return;
  }

  if (mood === 'night') {
    if (bird.mode === 'sleeping') bird.pose = 'sleep';
    else goToPerch(bird, nowMs, true, true);
    return;
  }

  if (bird.mode === 'sleeping') {
    // morning: wake one by one
    bird.mode = 'perched';
    bird.untilMs = nowMs + Math.round(hash(bird.seed, bird.step, 8123) * 6000);
  }

  if (bird.mode === 'visiting') {
    // a head turn and the odd peck while keeping you company
    const beat = Math.floor((nowMs + bird.seed * 311) / 700);
    const roll = hash(bird.seed, beat, 8125);
    bird.pose = bird.visit?.spot === 'near' && roll < 0.35 ? 'peck' : 'stand';
    if (roll > 0.85) bird.facing = bird.facing === 'left' ? 'right' : 'left';
    else if (bird.visit && roll > 0.7) bird.facing = bird.visit.playerX >= bird.x ? 'right' : 'left';
    return;
  }

  const shelter = mood === 'dusk' || mood === 'rain';
  if (bird.mode === 'perched') {
    bird.pose = 'stand';
    if (shelter) {
      if (bird.perch && bird.perch.kind !== 'tree' && bird.perches.some((p) => p.kind === 'tree')) goToPerch(bird, nowMs, true, false);
      else if (hash(bird.seed, Math.floor(nowMs / 900), 8127) > 0.93) bird.facing = bird.facing === 'left' ? 'right' : 'left';
      return;
    }
    if (nowMs >= bird.untilMs) flyDown(bird, nowMs);
    else if (hash(bird.seed, Math.floor(nowMs / 800), 8129) > 0.92) bird.facing = bird.facing === 'left' ? 'right' : 'left';
    return;
  }

  // foraging
  if (shelter) {
    goToPerch(bird, nowMs, true, false);
    return;
  }
  const hopT = (nowMs - bird.hopStartMs) / HOP_MS;
  if (hopT >= 0 && hopT < 1) {
    bird.x = bird.hopFromX + (bird.hopToX - bird.hopFromX) * hopT;
    bird.y = bird.hopFromY + (bird.hopToY - bird.hopFromY) * hopT;
    bird.altitude = Math.sin(hopT * Math.PI) * 3;
    bird.pose = 'stand';
    return;
  }
  if (nowMs - bird.hopStartMs < HOP_MS * 2) {
    bird.x = bird.hopToX;
    bird.y = bird.hopToY;
  }
  bird.altitude = 0;

  // keep clear of anyone walking up, watching them as it goes; mid-hop already, so wait for it to land
  // rather than restarting it every frame they stay close, which is what made birds shake in place
  const near =
    nowMs - bird.hopStartMs >= HOP_MS &&
    ctx.players.find((p) => isMoving(p) && Math.hypot(bird.x - p.x, bird.y - p.y) < WALK_SHY_PX);
  if (near) {
    const away = Math.atan2((bird.y - near.y) / 0.6, bird.x - near.x);
    const escaped = [0, 0.7, -0.7].some((turn) => startHop(bird, away + turn, HOP_PX * 1.6, nowMs));
    if (!escaped) goToPerch(bird, nowMs, true, false, near);
    return;
  }

  if (nowMs < bird.untilMs) return;
  bird.step += 1;
  const roll = hash(bird.seed, bird.step, 8131);
  const worms = bird.species === 'robin' && (ctx.soak ?? 0) > 0.2;
  const wait = 220 + Math.round(hash(bird.seed, bird.step, 8133) * 600);
  bird.untilMs = nowMs + wait;
  if (roll < 0.38) {
    const homeward = Math.hypot(bird.x - bird.homeX, bird.y - bird.homeY) > ROAM_PX;
    const angle = homeward
      ? Math.atan2((bird.homeY - bird.y) / 0.6, bird.homeX - bird.x)
      : hash(bird.seed, bird.step, 8135) * Math.PI * 2;
    startHop(bird, angle, HOP_PX, nowMs);
    bird.pose = 'stand';
  } else if (roll < (worms ? 0.82 : 0.68)) {
    bird.pose = worms ? 'tug' : 'peck';
    if (worms) bird.untilMs = nowMs + 900;
  } else if (roll < 0.97 || mood === 'dawn') {
    bird.pose = 'stand';
    if (roll > 0.9) bird.facing = bird.facing === 'left' ? 'right' : 'left';
  } else {
    goToPerch(bird, nowMs, false, false);
  }
}

/** Advance every bird one step: visits and startles are decided across the flock, then each bird moves. */
export function stepBirds(birds: readonly BirdNpcState[], ctx: NpcWorldContext): void {
  startle(birds, ctx);
  assignVisitors(birds, ctx);
  for (const bird of birds) stepOne(bird, ctx);
}

/** Drawn above the tree crowns and roof (true) or sorted among the things standing on the ground (false). */
export function birdIsOverhead(bird: BirdNpcState): boolean {
  if (bird.mode === 'flying') return true;
  return bird.visit === null && bird.altitude > 0 && bird.perch !== null;
}
