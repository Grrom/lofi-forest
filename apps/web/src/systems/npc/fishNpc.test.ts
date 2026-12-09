import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../../engine/dayNight';
import { GID, generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import { FISH_RING_LIFE_MS, spawnFishForMap, stepFishNpc } from './fishNpc';
import type { NpcWorldContext } from './types';

function makeCtx(overrides: Partial<NpcWorldContext> = {}): NpcWorldContext {
  return {
    nowMs: 5_000,
    dtSec: 0.1,
    dayNight: evaluateDayNight('day'),
    isRaining: false,
    isInterior: false,
    players: [],
    ...overrides,
  };
}

describe('Fish NPC simulation', () => {
  it('spawns deterministically inside water channels and spawns none indoors', () => {
    const map = parseTiledMap(generateStarterMap());
    const a = spawnFishForMap(map, { nowMs: 1000 });
    const b = spawnFishForMap(map, { nowMs: 1000 });
    expect(a.length).toBeGreaterThanOrEqual(4);
    expect(a.map((f) => [f.id, f.species, f.homeX, f.homeY])).toEqual(
      b.map((f) => [f.id, f.species, f.homeX, f.homeY])
    );

    for (const f of a) {
      const tx = Math.floor(f.x / map.tileWidth);
      const ty = Math.floor(f.y / map.tileHeight);
      const g = map.ground[ty * map.width + tx];
      expect([GID.WATER_0, GID.WATER_1]).toContain(g);
    }

    expect(spawnFishForMap(map, { isInterior: true, nowMs: 1000 })).toEqual([]);
  });

  it('keeps swimming strictly inside water tiles and darts with a splash ring when a player jumps nearby', () => {
    const map = parseTiledMap(generateStarterMap());
    const fishes = spawnFishForMap(map, { nowMs: 0 });
    const target = fishes[0]!;

    // Step across 15 seconds of calm river swimming -> stays strictly inside water tiles
    for (let i = 1; i <= 150; i++) {
      stepFishNpc(target, makeCtx({ nowMs: i * 100, dtSec: 0.1 }));
      const tx = Math.floor(target.x / map.tileWidth);
      const ty = Math.floor(target.y / map.tileHeight);
      expect(target.waterTileKeys.has(`${tx},${ty}`)).toBe(true);
    }

    // Player jumps right beside the fish -> darts away and spawns a surface ring
    stepFishNpc(
      target,
      makeCtx({
        nowMs: 20_000,
        dtSec: 0.1,
        players: [{ x: target.x + 14, y: target.y, speed: 0, action: 'jump' }],
      })
    );
    expect(target.state).toBe('dart');
    expect(20_100 - target.ringBornAtMs).toBeLessThan(FISH_RING_LIFE_MS);
  });
});
