import { describe, expect, it } from 'vitest';
import type { AssetDef } from '@lofi/shared';
import { treeLook } from '../engine/trees/treeArt';
import { checkCollision, circleAreaOverlap, moveWithCollision } from './collision';
import { applyAssetCollision, boxTiles, type CollidableMap } from './assetCollision';

const VARIANTS = ['oak', 'pine', 'willow', 'birch', 'cedar'];

/** A 96x64 trunk picture for every tree, blocking `w` pixels centred along its bottom tile. */
function trunk(w: number): AssetDef {
  const rows = Array.from({ length: 64 }, () => '.'.repeat(96));
  const box = { x: 48 - w / 2, y: 32, w, h: 32 };
  return {
    schemaVersion: 1,
    id: 'tree_trunk',
    name: 'Tree Trunk',
    category: 'tree',
    gid: 9,
    baseY: 32,
    size: { w: 32, h: 32 },
    visual: {
      kind: 'pixels',
      behavior: 'proc:tree_trunk',
      colors: {},
      sets: Object.fromEntries(VARIANTS.flatMap((v) => [0, 1].map((s) => [`tree:${v}:${s}:trunk`, rows]))),
    },
    variants: Object.fromEntries(VARIANTS.map((v) => [v, { collision: box }])),
  };
}

const map = (): CollidableMap => ({
  width: 5,
  height: 3,
  tileWidth: 32,
  tileHeight: 32,
  entities: [0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0],
  collision: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
});

const solid = (m: { collision: number[] }) => m.collision.flatMap((v, i) => (v ? [i] : []));

describe('asset collision', () => {
  it('marks the tiles whose middle a body could not stand on', () => {
    expect(boxTiles({ x: 10, y: 0, w: 44, h: 32 }, 32, 32)).toEqual([[0, 0], [1, 0]]);
    expect(boxTiles({ x: 34, y: 34, w: 4, h: 4 }, 32, 32)).toEqual([]);
  });

  it('collides movement with the box itself, not with the tiles it touches', () => {
    const m = map();
    // 20 px wide, centred on tile (2, 1): x 70..90
    applyAssetCollision(m, (gid) => (gid === 9 ? trunk(20) : undefined));
    expect(m.boxes).toEqual([{ x: 70, y: 32, w: 20, h: 32 }]);
    expect(checkCollision(59, 48, 10, m)).toBe(false);
    expect(checkCollision(61, 48, 10, m)).toBe(true);
    // a body already inside can walk out
    expect(moveWithCollision({ x: 65, y: 48 }, -8, 0, m).x).toBe(57);
  });

  it('adds each tree box to the painted layer, and follows an edited box in place', () => {
    expect(treeLook(2, 1)).toBeDefined();
    const m = map();
    const held = m.collision;
    applyAssetCollision(m, (gid) => (gid === 9 ? trunk(96) : undefined));
    expect(solid(m)).toEqual([0, 6, 7, 8]);
    applyAssetCollision(m, (gid) => (gid === 9 ? trunk(20) : undefined));
    expect(solid(m)).toEqual([0, 7]);
    expect(m.collision).toBe(held);
  });

  it('keeps a tree solid when there is no catalog', () => {
    const m = map();
    applyAssetCollision(m, () => undefined);
    expect(solid(m)).toEqual([0, 7]);
  });

  it('collides with a free-form outline, not its bounds', () => {
    // a triangle filling the top left half of its bounds
    const area = { x: 0, y: 0, w: 40, h: 40, points: [[0, 0], [40, 0], [0, 40]] as Array<[number, number]> };
    expect(circleAreaOverlap(5, 5, 2, area)).toBe(true);
    expect(circleAreaOverlap(35, 35, 10, area)).toBe(false);
    expect(circleAreaOverlap(26, 26, 10, area)).toBe(true);
  });

  it('places any asset area on its picture, on the entity and decor layers', () => {
    const rock: AssetDef = {
      schemaVersion: 1,
      id: 'rock',
      name: 'Rock',
      category: 'prop',
      gid: 21,
      visual: { kind: 'procedural', generator: 'proc:rock' },
      size: { w: 32, h: 40 },
      baseY: 40,
      collision: { x: 4, y: 20, w: 20, h: 20 },
    };
    const m = map();
    m.entities = m.entities.map(() => 0);
    m.decor = m.entities.map((_, i) => (i === 11 ? 21 : 0));
    applyAssetCollision(m, (gid) => (gid === 21 ? rock : undefined));
    // tile (1, 2): the picture's corner is at (32, 56)
    expect(m.boxes).toEqual([{ x: 36, y: 76, w: 20, h: 20 }]);
  });
});
