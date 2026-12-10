import type { Container } from 'pixi.js';
import type { ParsedTiledMap } from '../../engine/tiled';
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
import type { NpcPointLight, NpcWorldContext } from './types';

export interface NpcManagerOptions {
  isInterior?: boolean;
  nowMs?: number;
  /** Dedicated water-masked container inside WaterSurfaceLayer so fish NPCs swim cleanly beneath banks & bridges. */
  waterContainer?: Container;
}

/**
 * Manages active NPC entities for the current map (Fireflies, Butterflies, Fish, and the wet-weather Frogs and Snails):
 * spawning, layer lifecycle, per-frame AI stepping, and collecting transient NPC lights for Atmosphere.
 */
export class NpcManager {
  public readonly fireflies: FireflyNpcEntity[] = [];
  public readonly butterflies: ButterflyNpcEntity[] = [];
  public readonly fishes: FishNpcEntity[] = [];
  public readonly frogs: FrogNpcEntity[] = [];
  public readonly snails: SnailNpcEntity[] = [];
  private lastUpdateMs: number | null = null;

  constructor(
    entityLayer: Container,
    map: ParsedTiledMap,
    options: NpcManagerOptions = {}
  ) {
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

    const fishParent = options.waterContainer ?? entityLayer;
    const fishStates = spawnFishForMap(map, {
      isInterior: options.isInterior,
      nowMs: options.nowMs,
    });
    for (const state of fishStates) {
      this.fishes.push(new FishNpcEntity(state, fishParent));
    }

    for (const state of spawnFrogsForMap(map, { isInterior: options.isInterior, nowMs: options.nowMs })) {
      this.frogs.push(new FrogNpcEntity(state, entityLayer));
    }
    for (const state of spawnSnailsForMap(map, { isInterior: options.isInterior, nowMs: options.nowMs })) {
      this.snails.push(new SnailNpcEntity(state, entityLayer));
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
    return lights;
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
  }
}
