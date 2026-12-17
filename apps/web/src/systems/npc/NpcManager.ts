import type { Container } from 'pixi.js';
import type { ParsedTiledMap } from '../../engine/tiled';
import { BirdNpcEntity } from '../../entities/BirdNpc';
import { DuckNpcEntity } from '../../entities/DuckNpc';
import { OwlNpcEntity } from '../../entities/OwlNpc';
import { BirdCallClock, type HeardCall } from './birdCalls';
import { spawnBirdsForMap, stepBirds, type BirdNpcState } from './birdNpc';
import { spawnDucksForMap, type DuckNpcState } from './duckNpc';
import { spawnOwlsForMap, type OwlNpcState } from './owlNpc';
import { StillnessTracker } from './stillness';
import { ButterflyNpcEntity } from '../../entities/ButterflyNpc';
import { FireflyNpcEntity } from '../../entities/FireflyNpc';
import { FishNpcEntity } from '../../entities/FishNpc';
import { FrogNpcEntity } from '../../entities/FrogNpc';
import { SnailNpcEntity } from '../../entities/SnailNpc';
import { spawnButterfliesForMap, type ButterflyNpcState } from './butterflyNpc';
import { spawnFirefliesForMap, type FireflyNpcState } from './fireflyNpc';
import { spawnFishForMap, type FishNpcState } from './fishNpc';
import { spawnFrogsForMap, type FrogNpcState } from './frogNpc';
import { spawnSnailsForMap, type SnailNpcState } from './snailNpc';
import { createRng, createSpawnRules, pickHabitat, PopulationPlanner } from './spawnRules';
import type { NpcKind, NpcPointLight, NpcWorldContext } from './types';

export interface NpcManagerOptions {
  isInterior?: boolean;
  nowMs?: number;
  /** Seeds where the frogs, snails and owl turn up, so a test can pin it. Random when omitted. */
  seed?: number;
  /** Dedicated water-masked container inside WaterSurfaceLayer so fish NPCs swim cleanly beneath banks & bridges. */
  waterContainer?: Container;
  /** Drawn above the tree crowns and roof: birds in flight or perched up high. Defaults to the entity layer. */
  overheadContainer?: Container;
  /** Hears each chirp and hoot, with where it came from. */
  onCall?: (heard: HeardCall) => void;
}

/**
 * Manages active NPC entities for the current map (Fireflies, Butterflies, Fish, the wet-weather Frogs and Snails, and
 * the sparrows, robins, ducks and owl):
 * spawning, layer lifecycle, per-frame AI stepping, and collecting transient NPC lights for Atmosphere.
 */
/** Anything the manager keeps in a list and can place, measure and remove. */
interface Spawned {
  state: { x: number; y: number; homeX: number; homeY: number };
  /** Every spot of a group (a flock) when it is more than one body. */
  points?: readonly { x: number; y: number }[];
  destroy(): void;
}

interface Population {
  kind: NpcKind;
  planner: PopulationPlanner;
  list: Spawned[];
  habitat(nowMs: number): { homeX: number; homeY: number }[];
  capacity(): number;
  create(spot: { homeX: number; homeY: number }, id: string, seed: number, nowMs: number): Spawned;
}

/** A place a flock can settle, with the birds that live there. */
interface FlockSpot {
  homeX: number;
  homeY: number;
  birds: BirdNpcState[];
}

interface Flock extends Spawned {
  members: BirdNpcEntity[];
  homeX: number;
  homeY: number;
}

function flocksOf(birds: BirdNpcState[]): FlockSpot[] {
  const byFlock = new Map<number, BirdNpcState[]>();
  for (const b of birds) byFlock.set(b.flock, [...(byFlock.get(b.flock) ?? []), b]);
  return [...byFlock.values()].map((group) => ({ homeX: group[0]!.homeX, homeY: group[0]!.homeY, birds: group }));
}

export class NpcManager {
  public readonly fireflies: FireflyNpcEntity[] = [];
  public readonly butterflies: ButterflyNpcEntity[] = [];
  public readonly fishes: FishNpcEntity[] = [];
  public readonly frogs: FrogNpcEntity[] = [];
  public readonly snails: SnailNpcEntity[] = [];
  public readonly birds: BirdNpcEntity[] = [];
  public readonly ducks: DuckNpcEntity[] = [];
  public readonly owls: OwlNpcEntity[] = [];
  private readonly stillness = new StillnessTracker();
  private readonly calls = new BirdCallClock();
  private readonly overhead: Container;
  private readonly onCall?: (heard: HeardCall) => void;
  private lastUpdateMs: number | null = null;
  private readonly entityLayer: Container;
  private readonly fishParent: Container;
  private readonly map: ParsedTiledMap;
  private readonly isInterior: boolean;
  private added = 0;
  /** Nothing is placed up front: every kind comes and goes by the rules in spawnRules.ts. */
  private readonly populations: Population[] = [];
  private readonly rng: () => number;
  /** Bird flocks currently out, each owning some of `birds`. */
  private readonly flocks: Flock[] = [];
  private spawned = 0;
  /** Critters put in by hand (spawnAt) belong to whoever placed them, so the spawn rules never count or remove them. */
  private readonly pinned = new WeakSet<object>();
  private readonly ambientOff = new Set<NpcKind>();

  constructor(
    entityLayer: Container,
    map: ParsedTiledMap,
    options: NpcManagerOptions = {}
  ) {
    this.entityLayer = entityLayer;
    this.fishParent = options.waterContainer ?? entityLayer;
    this.map = map;
    this.isInterior = options.isInterior ?? false;
    this.overhead = options.overheadContainer ?? entityLayer;
    this.onCall = options.onCall;
    this.rng = createRng(options.seed ?? Math.floor(Math.random() * 2 ** 32));
    if (!this.isInterior) this.populations.push(...this.createPopulations(map));
  }

  /** How each kind finds its habitat spots, how many the map supports, and how a new one is built from a spot. */
  private createPopulations(map: ParsedTiledMap): Population[] {
    const rules = new Map(createSpawnRules(map).map((r) => [r.kind, r]));
    const pooled = <S extends { homeX: number; homeY: number }>(build: (nowMs: number) => S[]) => {
      let pool: S[] | null = null;
      return (nowMs: number): S[] => (pool ??= build(nowMs));
    };
    const capacityOf = (count: () => number) => {
      let n: number | null = null;
      return () => (n ??= count());
    };
    const everything = { maxCount: 10_000 };
    const make = <S extends { homeX: number; homeY: number }, E extends Spawned>(
      kind: NpcKind,
      list: E[],
      habitat: (nowMs: number) => S[],
      capacity: () => number,
      create: (template: S, id: string, seed: number, nowMs: number) => E
    ): Population => ({
      planner: new PopulationPlanner(rules.get(kind)!),
      list,
      habitat: pooled(habitat),
      capacity: capacityOf(capacity),
      create: create as Population['create'],
      kind,
    });
    const defaults = (spawn: (m: ParsedTiledMap) => unknown[]) => () => spawn(map).length;

    return [
      make('firefly', this.fireflies, (nowMs) => spawnFirefliesForMap(map, { ...everything, minSpacingPx: 24, nowMs }),
        defaults(spawnFirefliesForMap),
        (t: FireflyNpcState, id, seed, nowMs) => new FireflyNpcEntity({ ...t, id, seed, stateEndsAtMs: nowMs + 600 }, this.entityLayer)),
      make('butterfly', this.butterflies, (nowMs) => spawnButterfliesForMap(map, { ...everything, minSpacingPx: 24, nowMs }),
        defaults(spawnButterfliesForMap),
        (t: ButterflyNpcState, id, seed, nowMs) => new ButterflyNpcEntity({ ...t, id, seed, stateEndsAtMs: nowMs + 1400 }, this.entityLayer)),
      make('fish', this.fishes, (nowMs) => spawnFishForMap(map, { ...everything, minSpacingPx: 24, nowMs }),
        defaults(spawnFishForMap),
        (t: FishNpcState, id, seed, nowMs) => new FishNpcEntity({ ...t, id, seed, stateEndsAtMs: nowMs + 900 }, this.fishParent)),
      make('duck', this.ducks, (nowMs) => spawnDucksForMap(map, { ...everything, minSpacingPx: 28, nowMs }),
        defaults(spawnDucksForMap),
        (t: DuckNpcState, id, seed, nowMs) => new DuckNpcEntity({ ...t, id, seed, untilMs: nowMs + 1000 }, this.entityLayer)),
      make('frog', this.frogs, (nowMs) => spawnFrogsForMap(map, { ...everything, minSpacingPx: 8, nowMs }),
        () => 0,
        (t: FrogNpcState, id, seed, nowMs) =>
          new FrogNpcEntity({ ...t, id, seed, stateEndsAtMs: nowMs, hopStartMs: nowMs }, this.entityLayer)),
      make('snail', this.snails, (nowMs) => spawnSnailsForMap(map, { ...everything, minSpacingPx: 8, nowMs }),
        () => 0,
        (t: SnailNpcState, id, seed, nowMs) => new SnailNpcEntity({ ...t, id, seed, stateEndsAtMs: nowMs }, this.entityLayer)),
      // the owl picks among the few trees nearest the cabin or campfire, a different one from night to night
      make('owl', this.owls, () => spawnOwlsForMap(map, { maxCount: 6 }),
        () => 1,
        (t: OwlNpcState, id, seed) => new OwlNpcEntity({ ...t, id, seed }, this.overhead)),
      // birds come and go in flocks: a spot is a whole flock's worth of birds
      make('bird', this.flocks, (nowMs) => flocksOf(spawnBirdsForMap(map, { ...everything, maxFlocks: 24, minSpacingPx: 110, nowMs })),
        () => new Set(spawnBirdsForMap(map).map((b) => b.flock)).size,
        (t: FlockSpot, id, seed, nowMs) => this.createFlock(t, id, seed, nowMs)),
    ];
  }

  private createFlock(spot: FlockSpot, id: string, seed: number, nowMs: number): Flock {
    const members = spot.birds.map((b, i) => {
      const bird = new BirdNpcEntity(
        { ...b, id: `${id}_${i}`, seed: b.seed + seed * 1000, flock: seed, untilMs: nowMs + Math.round(i * 400) },
        this.entityLayer,
        this.overhead
      );
      this.birds.push(bird);
      return bird;
    });
    return {
      members,
      homeX: spot.homeX,
      homeY: spot.homeY,
      get state() {
        return { x: members[0]!.state.x, y: members[0]!.state.y, homeX: spot.homeX, homeY: spot.homeY };
      },
      get points() {
        return members.map((m) => ({ x: m.state.x, y: m.state.y }));
      },
      destroy: () => {
        for (const m of members) {
          m.destroy();
          const at = this.birds.indexOf(m);
          if (at >= 0) this.birds.splice(at, 1);
        }
      },
    };
  }

  public update(ctx: Omit<NpcWorldContext, 'dtSec'>): NpcPointLight[] {
    const dtSec =
      this.lastUpdateMs === null
        ? 0
        : Math.max(0, Math.min(0.25, (ctx.nowMs - this.lastUpdateMs) / 1000));
    this.lastUpdateMs = ctx.nowMs;

    const fullCtx: NpcWorldContext = { ...ctx, dtSec };
    const lights: NpcPointLight[] = [];
    for (const npc of this.fireflies) {
      const light = npc.update(fullCtx);
      if (light) lights.push(light);
    }
    for (const npc of this.butterflies) {
      npc.update(fullCtx);
    }
    for (const npc of this.fishes) {
      npc.update(fullCtx);
    }
    for (const npc of this.frogs) {
      npc.update(fullCtx);
    }
    for (const npc of this.snails) {
      npc.update(fullCtx);
    }
    const quiet = { ...fullCtx, players: this.stillness.update(fullCtx.players, fullCtx.nowMs) };
    const birdStates = this.birds.map((b) => b.state);
    stepBirds(birdStates, quiet);
    for (const npc of this.birds) npc.sync();
    for (const npc of this.ducks) npc.update(fullCtx);
    for (const npc of this.owls) npc.update(fullCtx);
    this.runPopulations(fullCtx);
    if (this.onCall) {
      for (const heard of this.calls.poll(birdStates, this.owls.map((o) => o.state), fullCtx)) this.onCall(heard);
    }
    return lights;
  }

  /** Add and remove every kind of critter according to its spawn rule. */
  private runPopulations(ctx: NpcWorldContext): void {
    for (const pop of this.populations) {
      if (this.ambientOff.has(pop.kind)) continue;
      const managed = pop.list.filter((e) => !this.pinned.has(e));
      const plan = pop.planner.plan(
        ctx,
        managed.map((e) => ({
          x: e.state.x,
          y: e.state.y,
          visible: ((e.state as { activity?: number }).activity ?? 1) > 0,
          points: e.points,
        })),
        pop.capacity()
      );
      for (const i of plan.despawn) {
        managed[i]!.destroy();
        pop.list.splice(pop.list.indexOf(managed[i]!), 1);
      }
      for (let n = 0; n < plan.spawn; n++) {
        const spot = pickHabitat(pop.habitat(ctx.nowMs), pop.list.map((e) => e.state), {
          players: ctx.players,
          spacingPx: pop.planner.rule.spacingPx,
          offscreen: pop.planner.rule.spawnOffscreen,
          rng: this.rng,
        });
        if (!spot) break;
        this.spawned += 1;
        pop.list.push(pop.create(spot, `${pop.kind}_${this.spawned}`, this.spawned + 1, ctx.nowMs));
      }
    }
  }

  /** Turn the automatic coming and going of one kind on or off (a scripted scene sets its own cast). */
  public setAmbient(kind: NpcKind, on: boolean): void {
    if (on) this.ambientOff.delete(kind);
    else this.ambientOff.add(kind);
  }

  private listOf(kind: NpcKind): { destroy(): void }[] {
    return { firefly: this.fireflies, butterfly: this.butterflies, fish: this.fishes, frog: this.frogs, snail: this.snails, bird: this.birds, duck: this.ducks, owl: this.owls }[kind];
  }

  /** Remove every critter of one kind. */
  public clear(kind: NpcKind): void {
    const list = this.listOf(kind);
    for (const npc of list) npc.destroy();
    list.length = 0;
    if (kind === 'bird') this.flocks.length = 0;
  }

  /**
   * Add one critter at the habitat nearest (x, y): fish need water, frogs a bank, and so on.
   * Returns false when there is nowhere within `reachPx` that this kind would live.
   */
  public spawnAt(kind: NpcKind, x: number, y: number, reachPx = 96): boolean {
    const list = this.listOf(kind);
    const had = list.length;
    const placed = this.addNear(kind, x, y, reachPx);
    for (const added of list.slice(had)) this.pinned.add(added);
    return placed;
  }

  private addNear(kind: NpcKind, x: number, y: number, reachPx: number): boolean {
    const options = { isInterior: this.isInterior, maxCount: 10_000, minSpacingPx: 8 };
    const nearest = <T extends { homeX: number; homeY: number; id: string; seed: number }>(states: T[]): T | null => {
      let best: T | null = null;
      let bestDistance = reachPx;
      for (const state of states) {
        const distance = Math.hypot(state.homeX - x, state.homeY - y);
        if (distance <= bestDistance) {
          best = state;
          bestDistance = distance;
        }
      }
      if (best) {
        this.added += 1;
        best.id = `${kind}_added_${this.added}`;
        best.seed += 100 * this.added;
      }
      return best;
    };

    if (kind === 'firefly') {
      const state = nearest(spawnFirefliesForMap(this.map, options));
      if (state) this.fireflies.push(new FireflyNpcEntity(state, this.entityLayer));
      return state !== null;
    }
    if (kind === 'butterfly') {
      const state = nearest(spawnButterfliesForMap(this.map, options));
      if (state) this.butterflies.push(new ButterflyNpcEntity(state, this.entityLayer));
      return state !== null;
    }
    if (kind === 'fish') {
      const state = nearest(spawnFishForMap(this.map, options));
      if (state) this.fishes.push(new FishNpcEntity(state, this.fishParent));
      return state !== null;
    }
    if (kind === 'frog') {
      const state = nearest(spawnFrogsForMap(this.map, options));
      if (state) this.frogs.push(new FrogNpcEntity(state, this.entityLayer));
      return state !== null;
    }
    if (kind === 'bird') {
      const state = nearest(spawnBirdsForMap(this.map, options));
      if (state) {
        state.flock += 100 * this.added;
        this.birds.push(new BirdNpcEntity(state, this.entityLayer, this.overhead));
      }
      return state !== null;
    }
    if (kind === 'duck') {
      const state = nearest(spawnDucksForMap(this.map, options));
      if (state) this.ducks.push(new DuckNpcEntity(state, this.entityLayer));
      return state !== null;
    }
    if (kind === 'owl') {
      const state = nearest(spawnOwlsForMap(this.map, options));
      if (state) this.owls.push(new OwlNpcEntity(state, this.overhead));
      return state !== null;
    }
    const state = nearest(spawnSnailsForMap(this.map, options));
    if (state) this.snails.push(new SnailNpcEntity(state, this.entityLayer));
    return state !== null;
  }

  public destroy(): void {
    for (const npc of this.fireflies) npc.destroy();
    this.fireflies.length = 0;
    for (const npc of this.butterflies) npc.destroy();
    this.butterflies.length = 0;
    for (const npc of this.fishes) npc.destroy();
    this.fishes.length = 0;
    for (const npc of this.frogs) npc.destroy();
    this.frogs.length = 0;
    for (const npc of this.snails) npc.destroy();
    this.snails.length = 0;
    for (const kind of ['bird', 'duck', 'owl'] as const) this.clear(kind);
  }
}
