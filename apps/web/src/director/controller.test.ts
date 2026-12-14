import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetLoader } from '../engine/assets/AssetLoader';
import type { GameEngine } from '../engine/game';
import { serializeMapJson } from '../tools/studio/mapModel';
import { DirectorController } from './controller';
import { blankMap } from './mapEdit';

describe('director controller', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps every tile of a stroke made while the map is still loading', async () => {
    const json = serializeMapJson(blankMap(10, 8, 1));
    vi.spyOn(assetLoader, 'getManifest').mockReturnValue({ maps: { starter: { src: '/m.tmj' } } } as any);
    vi.spyOn(assetLoader, 'getCatalog').mockReturnValue({ assets: [{ id: 'dirt_path', category: 'terrain_tile', gid: 3, size: { w: 32, h: 32 } }] } as any);
    vi.stubGlobal('fetch', async () => ({ json: async () => json }));
    const director = new DirectorController({ loadMap: vi.fn() } as unknown as GameEngine);

    await Promise.all([director.paint('dirt_path', { x: 16, y: 16 }), director.paint('dirt_path', { x: 48, y: 16 })]);

    const map = director.scene.map;
    expect(map.source).toBe('custom');
    if (map.source === 'custom') expect(map.json.layers[0]!.data!.slice(0, 3)).toEqual([3, 3, 1]);
  });
});
