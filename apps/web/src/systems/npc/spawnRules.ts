// Pure, Pixi-free spawn conditions for the critters that come and go: a rule says when a kind may live on the map, how
// many there should be, and when it leaves again; a planner turns that into spawn / despawn decisions each tick; and
// `pickHabitat` chooses where a new one appears. Wall-clock driven (nowMs). Nothing here is tied to fixed coordinates:
// habitat tiles come from the map, and the choice among them is random (seeded, so tests can pin it).

import type { ParsedTiledMap } from '../../engine/tiled';
import { birdMood } from './birdNpc';
import { butterflyTargetActivity } from './butterflyNpc';
import { frogTargetActivity } from './frogNpc';
import { snailTargetActivity } from './snailNpc';
import type { NpcKind, NpcPlayerSample, NpcWorldContext } from './types';

/** The virtual viewport is 640x360, so anything past these half-extents from a player cannot be on their screen. */
const VIEW_HALF_W_PX = 320;
const VIEW_HALF_H_PX = 180;

/** Small seeded generator (mulberry32) so spawn choices are random in play and repeatable in tests. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when (x, y) is outside every player's screen, with `marginPx` of extra room. No players: nobody can see it. */
export function isOffscreen(x: number, y: number, players: readonly NpcPlayerSample[], marginPx = 0): boolean {
  return players.every(
    (p) => Math.abs(x - p.x) > VIEW_HALF_W_PX + marginPx || Math.abs(y - p.y) > VIEW_HALF_H_PX + marginPx
  );
}

export interface PopulationMember {
  x: number;
  y: number;
  /** Whether it is drawn at all right now (an owl that has faded out is not). */
  visible: boolean;
  /** For a group (a bird flock): every spot a member stands, so the group only leaves once all of them are unseen. */
  points?: readonly { x: number; y: number }[];
}

export interface SpawnRule {
  kind: NpcKind;
  /** The conditions under which this kind may be out and about at all. */
  allowed(ctx: NpcWorldContext): boolean;
  /**
   * How many there should be while the conditions hold. `capacity` is how many the map's habitat supports (what the old
   * fixed placement used to put out); a bird counts in flocks.
   */
  target(ctx: NpcWorldContext, capacity: number): number;
  /** How long the conditions must stay lapsed before any leave, so a passing shower's edge does not flicker them. */
  graceMs: number;
  /** Minimum gap between one spawn and the next (the first tick fills the whole population at once). */
  spawnIntervalMs: number;
  /** Keep new arrivals out of the players' view (kinds that fade in on their own do not need it). */
  spawnOffscreen: boolean;
  /** When a lapsed critter may be removed: once nobody can see it, or once it has faded out by itself. */
  despawnWhen: 'offscreen' | 'invisible';
  /** Closest two of this kind may spawn to each other. */
  spacingPx: number;
}

export interface PopulationPlan {
  /** How many new critters to add now. */
  spawn: number;
  /** Indexes into the `members` that were passed in, to remove now. */
  despawn: number[];
}

/** Tracks one rule's timing between ticks and decides what to add or remove. */
export class PopulationPlanner {
  private lapsedSinceMs: number | null = null;
  private surplusSinceMs: number | null = null;
  private lastSpawnMs = -Infinity;
  private first = true;

  constructor(public readonly rule: SpawnRule) {}

  public plan(ctx: NpcWorldContext, members: readonly PopulationMember[], capacity = 0): PopulationPlan {
    const plan: PopulationPlan = { spawn: 0, despawn: [] };
    const first = this.first;
    this.first = false;

    const removable = (m: PopulationMember): boolean =>
      this.rule.despawnWhen === 'invisible'
        ? !m.visible
        : (m.points ?? [m]).every((pt) => isOffscreen(pt.x, pt.y, ctx.players, 24));

    if (this.rule.allowed(ctx)) {
      this.lapsedSinceMs = null;
      const target = this.rule.target(ctx, capacity);
      const missing = Math.max(0, target - members.length);
      if (missing > 0 && (first || ctx.nowMs - this.lastSpawnMs >= this.rule.spawnIntervalMs)) {
        plan.spawn = first ? missing : 1;
        this.lastSpawnMs = ctx.nowMs;
      }
      // more than the conditions call for (it is drying out, the evening is cooling): thin them once nobody can see
      const excess = members.length - target;
      if (excess <= 0) {
        this.surplusSinceMs = null;
        return plan;
      }
      this.surplusSinceMs ??= ctx.nowMs;
      if (ctx.nowMs - this.surplusSinceMs < this.rule.graceMs) return plan;
      members.forEach((m, i) => {
        if (plan.despawn.length < excess && removable(m)) plan.despawn.push(i);
      });
      return plan;
    }

    this.surplusSinceMs = null;
    this.lapsedSinceMs ??= ctx.nowMs;
    if (ctx.nowMs - this.lapsedSinceMs < this.rule.graceMs) return plan;
    members.forEach((m, i) => {
      if (removable(m)) plan.despawn.push(i);
    });
    return plan;
  }
}

/**
 * Pick where a new critter appears: a random habitat spot that keeps its distance from the live ones and (when asked)
 * stays out of the players' view. Returns null when nowhere qualifies right now.
 */
export function pickHabitat<T extends { homeX: number; homeY: number }>(
  pool: readonly T[],
  live: readonly { homeX: number; homeY: number }[],
  options: { players: readonly NpcPlayerSample[]; spacingPx: number; offscreen: boolean; rng: () => number }
): T | null {
  const fits = pool.filter(
    (c) =>
      !live.some((o) => Math.hypot(o.homeX - c.homeX, o.homeY - c.homeY) < options.spacingPx) &&
      (!options.offscreen || isOffscreen(c.homeX, c.homeY, options.players, 24))
  );
  if (fits.length === 0) return null;
  return fits[Math.floor(options.rng() * fits.length)]!;
}

/** The rules for the kinds that come and go, sized to the map. */
export function createSpawnRules(map: ParsedTiledMap): SpawnRule[] {
  const area = map.width * map.height;
  const frogCap = Math.max(4, Math.min(10, Math.round(area / 260)));
  const snailCap = Math.max(4, Math.min(12, Math.round(area / 200)));
  return [
    {
      // fireflies rise as the evening darkens and are gone by morning or in the rain
      kind: 'firefly',
      allowed: (ctx) => !ctx.isInterior && !ctx.isRaining && ctx.dayNight.fireflyAlpha > 0.05,
      target: (ctx, capacity) => Math.max(1, Math.round(capacity * ctx.dayNight.fireflyAlpha)),
      graceMs: 5_000,
      spawnIntervalMs: 1_200,
      spawnOffscreen: false,
      despawnWhen: 'invisible',
      spacingPx: 76,
    },
    {
      // butterflies are a fine-weather, daylight crowd
      kind: 'butterfly',
      allowed: (ctx) => butterflyTargetActivity(ctx) > 0.05,
      target: (ctx, capacity) => Math.max(1, Math.round(capacity * butterflyTargetActivity(ctx))),
      graceMs: 10_000,
      spawnIntervalMs: 3_000,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 88,
    },
    {
      // fish are always in the water, but fewer show at night
      kind: 'fish',
      allowed: (ctx) => !ctx.isInterior,
      target: (ctx, capacity) => (ctx.dayNight.phase === 'night' ? Math.max(1, Math.round(capacity / 2)) : capacity),
      graceMs: 30_000,
      spawnIntervalMs: 2_500,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 64,
    },
    {
      // ducks are out on the water, and half of them find shelter in the rain
      kind: 'duck',
      allowed: (ctx) => !ctx.isInterior,
      target: (ctx, capacity) => (ctx.isRaining ? Math.ceil(capacity / 2) : capacity),
      graceMs: 30_000,
      spawnIntervalMs: 5_000,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 56,
    },
    {
      // birds (counted in flocks) arrive with the dawn, fewer in the rain, and are gone for the night
      kind: 'bird',
      allowed: (ctx) => !ctx.isInterior && birdMood(ctx) !== 'night',
      target: (ctx, capacity) => (birdMood(ctx) === 'rain' ? Math.ceil(capacity / 2) : capacity),
      graceMs: 15_000,
      spawnIntervalMs: 6_000,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 220,
    },
    {
      // frogs come out of hiding in the wet, more of them the wetter it gets
      kind: 'frog',
      allowed: (ctx) => frogTargetActivity(ctx) > 0.05,
      target: (ctx) => Math.max(1, Math.round(frogCap * frogTargetActivity(ctx))),
      graceMs: 20_000,
      spawnIntervalMs: 4_000,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 72,
    },
    {
      // snails need the ground properly soaked
      kind: 'snail',
      allowed: (ctx) => snailTargetActivity(ctx) > 0.05,
      target: (ctx) => Math.max(1, Math.round(snailCap * snailTargetActivity(ctx))),
      graceMs: 20_000,
      spawnIntervalMs: 6_000,
      spawnOffscreen: true,
      despawnWhen: 'offscreen',
      spacingPx: 80,
    },
    {
      // one owl keeps watch from a tree, but only through the night, in a different tree from night to night
      kind: 'owl',
      allowed: (ctx) => !ctx.isInterior && ctx.dayNight.phase === 'night',
      target: () => 1,
      graceMs: 0,
      spawnIntervalMs: 0,
      spawnOffscreen: false,
      despawnWhen: 'invisible',
      spacingPx: 0,
    },
  ];
}
