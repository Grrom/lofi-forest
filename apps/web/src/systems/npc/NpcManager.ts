import type { Container } from 'pixi.js';
import type { ParsedTiledMap } from '../../engine/tiled';
import { FireflyNpcEntity } from '../../entities/FireflyNpc';
import { spawnFirefliesForMap } from './fireflyNpc';
import type { NpcPointLight, NpcWorldContext } from './types';

export interface NpcManagerOptions {
  isInterior?: boolean;
  nowMs?: number;
}

/**
 * Manages active NPC entities for the current map (spawning, Y-sorted entityLayer lifecycle,
 * per-frame AI stepping, and collecting transient NPC lights for Atmosphere).
 */
export class NpcManager {
  public readonly fireflies: FireflyNpcEntity[] = [];
  private lastUpdateMs: number | null = null;

  constructor(
    entityLayer: Container,
    map: ParsedTiledMap,
    options: NpcManagerOptions = {}
  ) {
    const states = spawnFirefliesForMap(map, {
      isInterior: options.isInterior,
      nowMs: options.nowMs,
    });
    for (const state of states) {
      this.fireflies.push(new FireflyNpcEntity(state, entityLayer));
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
    return lights;
  }

  public destroy(): void {
    for (const npc of this.fireflies) {
      npc.destroy();
    }
    this.fireflies.length = 0;
  }
}
