import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readCatalogInputFiles } from '../../scripts/gen-catalog';
import { buildCatalog } from './assets/catalogBuilder';
import { Container, Sprite } from 'pixi.js';
import { COVERED_ALPHA, FADE_MS, TRUNK_COVERED_ALPHA, fadeToward, hides, type Cover } from './occlusion';
import { createWorldLayers } from './layers';
import { parseTiledMap, renderTiledMap } from './tiled';
import { GID, generateStarterMap } from './starterMapData';

const thing = (over: Partial<Cover> = {}): Cover => ({ left: 0, top: 0, w: 100, h: 100, footY: 100, solidAt: () => true, ...over });

describe('seeing your character behind things', () => {
  it('counts as behind only when further up than its foot and really covered', () => {
    expect(hides(thing(), 50, 80)).toBe(true);
    expect(hides(thing(), 50, 100)).toBe(false); // in front
    expect(hides(thing(), 300, 80)).toBe(false); // beside
    expect(hides(thing({ solidAt: () => false }), 50, 80)).toBe(false); // a gap in the picture
    expect(hides(thing({ footY: null }), 50, 100)).toBe(true); // overhead
  });

  it('fades both ways over wall-clock time and stops at the ends', () => {
    expect(fadeToward(1, true, FADE_MS / 2)).toBeCloseTo((1 + COVERED_ALPHA) / 2);
    expect(fadeToward(1, true, 10_000)).toBe(COVERED_ALPHA);
    expect(fadeToward(COVERED_ALPHA, false, 10_000)).toBe(1);
    expect(TRUNK_COVERED_ALPHA).toBeCloseTo((1 + COVERED_ALPHA) / 2);
    expect(fadeToward(1, true, FADE_MS / 2, TRUNK_COVERED_ALPHA)).toBeCloseTo((1 + TRUNK_COVERED_ALPHA) / 2);
    expect(fadeToward(1, true, 10_000, TRUNK_COVERED_ALPHA)).toBe(TRUNK_COVERED_ALPHA);
    expect(fadeToward(TRUNK_COVERED_ALPHA, false, 10_000, TRUNK_COVERED_ALPHA)).toBe(1);
  });

  it('fades tree trunks half as much as canopies, keeps non-translucent sprites solid, then restores', () => {
    const layers = createWorldLayers(new Container());
    const map = parseTiledMap(generateStarterMap());
    const renderer = renderTiledMap(map, layers);
    const tree = renderer.trees.find((t) => t.canopy)!;
    const x = tree.tileX * 32 + 16, y = (tree.tileY + 1) * 32;
    expect(map.entities[tree.tileY * map.width + tree.tileX]).toBe(GID.TREE_TRUNK);

    // Behind the tree trunk (above its foot): trunk fades half as far as the canopy
    renderer.setViewer({ x, y: y - 30 });
    renderer.update(1000);
    renderer.update(1000 + FADE_MS * 2);
    expect((tree.trunk as Sprite).alpha).toBeCloseTo(TRUNK_COVERED_ALPHA);

    // Behind the upper canopy: canopy fades to COVERED_ALPHA
    renderer.setViewer({ x, y: y - 150 });
    renderer.update(3000);
    renderer.update(3000 + FADE_MS * 2);
    expect(tree.canopy!.alpha).toBe(COVERED_ALPHA);

    // Moving away restores both to solid
    renderer.setViewer({ x: x + 2000, y });
    renderer.update(5000);
    renderer.update(5000 + FADE_MS * 2);
    expect([tree.trunk.alpha, tree.canopy!.alpha]).toEqual([1, 1]);
  });
});

describe('which assets are translucent', () => {
  it('every asset says, and tree canopy and trunk do', () => {
    const assets = buildCatalog(readCatalogInputFiles(resolve(__dirname, '../../public/assets'))).assets;
    expect(assets.every((a) => typeof a.translucent === 'boolean')).toBe(true);
    expect(assets.filter((a) => a.translucent).map((a) => a.id).sort()).toEqual(['tree_canopy', 'tree_trunk']);
  });
});
