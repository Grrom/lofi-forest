import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyAssetCollision } from '../systems/assetCollision';
import { readCatalogInputFiles } from '../../scripts/gen-catalog';
import { buildCatalog } from './assets/catalogBuilder';
import { GID } from './starterMapData';
import { parseTiledMap } from './tiled';

const map = parseTiledMap(
  JSON.parse(readFileSync(resolve(__dirname, '../../public/assets/maps/forest_cottage.tmj'), 'utf-8'))
);

const defs = buildCatalog(readCatalogInputFiles(resolve(__dirname, '../../public/assets'))).assets;
const trunk = defs.find((d) => d.id === 'tree_trunk')!;
// things that stand on the map are solid through their asset's collision area, not the painted layer
applyAssetCollision(map, (gid) => defs.find((d) => d.gid === gid));

/** Tiles walkable from the spawn. */
function reachable(): Set<number> {
  const seen = new Set<number>([map.spawn!.tileY * map.width + map.spawn!.tileX]);
  for (const i of seen) {
    const x = i % map.width;
    const y = Math.floor(i / map.width);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny! * map.width + nx!;
      if (nx! >= 0 && ny! >= 0 && nx! < map.width && ny! < map.height && !map.collision[n]) seen.add(n);
    }
  }
  return seen;
}

describe('forest_cottage.tmj', () => {
  it('lets the player walk to every seat, the door and across the river', () => {
    const seen = reachable();
    for (const door of map.doors) expect(seen.has(door.tileY * map.width + door.tileX)).toBe(true);
    // seats are solid: reaching a neighbouring tile is close enough to sit
    for (const seat of map.seats) {
      const i = seat.tileY * map.width + seat.tileX;
      expect(map.collision[i]).toBeTruthy();
      expect([i - 1, i + 1, i - map.width, i + map.width].some((n) => seen.has(n))).toBe(true);
    }
    expect(seen.has(17 * map.width + map.width - 1)).toBe(true);
  });

  it('has four log seats, a bench and a campfire', () => {
    expect(map.seats.map((s) => s.seatKind).sort()).toEqual(['bench', 'log', 'log', 'log', 'log']);
    expect(map.campfires).toHaveLength(1);
  });

  it('has boulders of every size, each solid through its asset and not the painted layer', () => {
    for (const gid of [GID.BOULDER_SMALL, GID.BOULDER_MEDIUM, GID.BOULDER_LARGE, GID.COTTAGE]) {
      const at = map.entities.flatMap((g, i) => (g === gid ? [i] : []));
      expect(at.length).toBeGreaterThan(0);
      for (const i of at) {
        expect(map.paintedCollision![i]).toBe(0);
        expect(map.collision[i]).toBeTruthy();
      }
    }
  });

  it('blocks every tree through a box for its type', () => {
    expect(Object.keys(trunk.variants ?? {}).sort()).toEqual(['birch', 'cedar', 'oak', 'pine', 'willow']);
    map.entities.forEach((gid, i) => {
      if (gid !== GID.TREE_TRUNK) return;
      expect(map.paintedCollision![i]).toBe(0);
      expect(map.collision[i]).toBeTruthy();
    });
  });
});
