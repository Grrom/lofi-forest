import type { Container } from 'pixi.js';
import type { ParsedTiledMap } from '../../engine/tiled';
import { BirdNpcEntity } from '../../entities/BirdNpc';
import { DuckNpcEntity } from '../../entities/DuckNpc';
import { OwlNpcEntity } from '../../entities/OwlNpc';
import { BirdCallClock, type HeardCall } from './birdCalls';
import { spawnBirdsForMap, stepBirds } from './birdNpc';
import { spawnDucksForMap } from './duckNpc';
import { spawnOwlsForMap } from './owlNpc';
import { StillnessTracker } from './stillness';
import { ButterflyNpcEntity } from '../../entities/ButterflyNpc';
import { FireflyNpcEntity } from '../../entities/FireflyNpc';
import { FishNpcEntity } from '../../entities/FishNpc';
import { FrogNpcEntity } from '../../entities/FrogNpc';
import { SnailNpcEntity } from '../../entities/SnailNpc';
import { spawnButterfliesForMap } from './butterflyNpc';
import { spawnFirefliesForMap } from './fireflyNpc';
import { spawnFishForMap } from './fishNpc';
import { spawnFrogsForMap } from './frogNpc';
import { spawnSnailsForMap } from './snailNpc';
import type { NpcKind, NpcPointLight, NpcWorldContext } from './types';

export interface NpcManagerOptions {
  isInterior?: boolean;
  nowMs?: number;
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
    const fireflyStates = spawnFirefliesForMap(map, {
      isInterior: options.isInterior,
      nowMs: options.nowMs,
    });
    for (const state of fireflyStates) {
      this.fireflies.push(new FireflyNpcEntity(state, entityLayer));
    }

    const butterflyStates = spawnButterfliesForMap(map, {
      isInterior: options.isInterior,
      nowMs: options.nowMs,
    });
    for (const state of butterflyStates) {
      this.butterflies.push(new ButterflyNpcEntity(state, entityLayer));
    }

    const fishStates = spawnFishForMap(map, {
      isInterior: options.isInterior,
      nowMs: options.nowMs,
    });
    for (const state of fishStates) {
      this.fishes.push(new FishNpcEntity(state, this.fishParent));
    }

    for (const state of spawnFrogsForMap(map, { isInterior: options.isInterior, nowMs: options.nowMs })) {
      this.frogs.push(new FrogNpcEntity(state, entityLayer));
    }
    for (const state of spawnSnailsForMap(map, { isInterior: options.isInterior, nowMs: options.nowMs })) {
      this.snails.push(new SnailNpcEntity(state, entityLayer));
    }
    const spawnOptions = { isInterior: options.isInterior, nowMs: options.nowMs };
    for (const state of spawnBirdsForMap(map, spawnOptions)) {
      this.birds.push(new BirdNpcEntity(state, entityLayer, this.overhead));
    }
    for (const state of spawnDucksForMap(map, spawnOptions)) {
      this.ducks.push(new DuckNpcEntity(state, entityLayer));
    }
    for (const state of spawnOwlsForMap(map, spawnOptions)) {
      this.owls.push(new OwlNpcEntity(state, this.overhead));
    }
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
    if (this.onCall) {
      for (const heard of this.calls.poll(birdStates, this.owls.map((o) => o.state), fullCtx)) this.onCall(heard);
    }
    return lights;
  }

  /** Remove every critter of one kind. */
  public clear(kind: NpcKind): void {
    const list = { firefly: this.fireflies, butterfly: this.butterflies, fish: this.fishes, frog: this.frogs, snail: this.snails, bird: this.birds, duck: this.ducks, owl: this.owls }[kind];
    for (const npc of list) npc.destroy();
    list.length = 0;
  }

  /**
   * Add one critter at the habitat nearest (x, y): fish need water, frogs a bank, and so on.
   * Returns false when there is nowhere within `reachPx` that this kind would live.
   */
  public spawnAt(kind: NpcKind, x: number, y: number, reachPx = 96): boolean {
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
