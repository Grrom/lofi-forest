import { describe, expect, it } from 'vitest';
import { GID } from '../engine/starterMapData';
import { BANK } from '../engine/art/tiles';
import { applyAssetCollision, type CollidableMap } from './assetCollision';
import { moveWithCollision, paceAt, type CollisionMap } from './collision';
import { BANK_LAND_PX } from '../engine/art/tiles';
import { FOOTPRINT } from './shore';

/** Three tiles: grass, then two of painted-solid water to the east. */
function river(): CollidableMap & CollisionMap {
  const map = {
    width: 3,
    height: 1,
    tileWidth: 32,
    tileHeight: 32,
    ground: [GID.GRASS_0, GID.WATER_0, GID.WATER_0],
    entities: [0, 0, 0],
    collision: [0, 1, 1],
  };
  applyAssetCollision(map, () => undefined);
  return map;
}

describe('shore collision', () => {
  it('lets feet onto the bank and keeps the whole of them out of the water', () => {
    const map = river();
    expect((map as CollidableMap).water).toEqual([-1, BANK.W, 0]);
    // tile finding still treats water tiles as solid
    expect(map.collision).toEqual([0, 1, 1]);

    let x = 16;
    for (let i = 0; i < 60; i++) x = moveWithCollision({ x, y: 16 }, 1, 0, map).x;
    // the leading edge of the feet is on the water tile's bank, and no further than the bank (ragged by 2px) reaches
    const toe = x + FOOTPRINT.x;
    expect(toe).toBeGreaterThan(32 + 4);
    expect(toe).toBeLessThanOrEqual(32 + BANK_LAND_PX + 2);
  });
});

describe('bushes', () => {
  it('slow the feet on their tile without blocking it', () => {
    const map = { ...river(), entities: [GID.BUSH, 0, 0], pace: undefined, paintedCollision: undefined, collision: [0, 0, 0] };
    applyAssetCollision(map, () => undefined);
    expect(paceAt(16, 16, map)).toBe(0.5);
    expect(paceAt(48, 16, map)).toBe(1);
    expect(map.collision).toEqual([0, 0, 0]);
    expect(map.boxes).toEqual([]);

    // a large bush spreads over two tiles
    map.entities = [GID.BUSH_LARGE, 0, 0];
    applyAssetCollision(map, () => undefined);
    expect([0, 1, 2].map((tx) => paceAt(tx * 32 + 16, 16, map))).toEqual([0.5, 0.5, 1]);
  });
});
