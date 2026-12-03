import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Container } from 'pixi.js';
import { TILE_SIZE, type CatalogIndex } from '@lofi/shared';
import {
  planReload,
  applyReloadActions,
  handleHotContentEvent,
  registerHotContent,
  type HotContentRuntime,
  type LofiContentEvent,
  type ViteHotLike,
} from './hotContent';
import { GameEngine } from '../engine/game';
import { createWorldLayers } from '../engine/layers';
import { AssetLoader } from '../engine/assets/AssetLoader';
import { LocalTransport } from '../net/LocalTransport';
import type { TiledMapJson } from '../engine/tiled';

function makeTestMap(options: {
  width?: number;
  height?: number;
  spawnTile?: { x: number; y: number };
  solidTiles?: Array<{ x: number; y: number }>;
} = {}): TiledMapJson {
  const width = options.width ?? 10;
  const height = options.height ?? 10;
  const spawn = options.spawnTile ?? { x: 2, y: 2 };
  const total = width * height;
  const ground = new Array<number>(total).fill(1);
  const decor = new Array<number>(total).fill(0);
  const entities = new Array<number>(total).fill(0);
  const canopy = new Array<number>(total).fill(0);
  const collision = new Array<number>(total).fill(0);

  for (const tile of options.solidTiles ?? []) {
    collision[tile.y * width + tile.x] = 1;
  }

  return {
    width,
    height,
    tilewidth: TILE_SIZE,
    tileheight: TILE_SIZE,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    version: '1.10',
    type: 'map',
    layers: [
      { id: 1, name: 'ground', type: 'tilelayer', width, height, data: ground },
      { id: 2, name: 'decor', type: 'tilelayer', width, height, data: decor },
      { id: 3, name: 'entities', type: 'tilelayer', width, height, data: entities },
      { id: 4, name: 'canopy', type: 'tilelayer', width, height, data: canopy },
      { id: 5, name: 'collision', type: 'tilelayer', width, height, data: collision },
      {
        id: 6,
        name: 'objects',
        type: 'objectgroup',
        objects: [
          {
            id: 1,
            name: 'spawn',
            type: 'spawn',
            x: spawn.x * TILE_SIZE,
            y: spawn.y * TILE_SIZE,
            width: TILE_SIZE,
            height: TILE_SIZE,
          },
        ],
      },
    ],
  };
}

describe('planReload', () => {
  // Acceptance criterion:
  // "`planReload` maps asset events to refresh actions and map events to reloadMap (unit tests)."
  it('maps asset events to refreshAssets actions', () => {
    const actions = planReload({
      kind: 'asset',
      ids: ['lantern', 'tree_pine'],
      paths: ['defs/props/lantern/asset.json', 'defs/props/tree_pine/tree_pine.png'],
    });

    expect(actions).toEqual([{ type: 'refreshAssets', ids: ['lantern', 'tree_pine'] }]);
  });

  // Acceptance criterion:
  // "`planReload` maps asset events to refresh actions and map events to reloadMap (unit tests)."
  it('maps map events to reloadMap actions', () => {
    const actions = planReload({
      kind: 'map',
      ids: ['starter'],
      paths: ['maps/starter.tmj'],
    });

    expect(actions).toEqual([{ type: 'reloadMap', id: 'starter' }]);
  });

  it('maps multiple map ids to individual reloadMap actions', () => {
    const actions = planReload({
      kind: 'map',
      ids: ['cabin', 'starter'],
      paths: ['maps/cabin.tmj', 'maps/starter.tmj'],
    });

    expect(actions).toEqual([
      { type: 'reloadMap', id: 'cabin' },
      { type: 'reloadMap', id: 'starter' },
    ]);
  });

  it('maps biome events to reloadBiomes', () => {
    const actions = planReload({
      kind: 'biome',
      ids: ['forest'],
      paths: ['biomes/forest.json'],
    });

    expect(actions).toEqual([{ type: 'reloadBiomes' }]);
  });

  it('maps mixed catalog batch events into refreshAssets, reloadBiomes, and reloadMap', () => {
    const actions = planReload({
      kind: 'catalog',
      ids: ['forest', 'lantern', 'starter'],
      paths: [
        'defs/props/lantern/asset.json',
        'biomes/forest.json',
        'maps/starter.tmj',
      ],
    });

    expect(actions).toEqual([
      { type: 'refreshAssets', ids: ['lantern'] },
      { type: 'reloadBiomes' },
      { type: 'reloadMap', id: 'starter' },
    ]);
  });

  it('returns empty actions for null or unknown events', () => {
    expect(planReload(null)).toEqual([]);
    expect(planReload(undefined)).toEqual([]);
    expect(
      planReload({ kind: 'unknown' as any, ids: [], paths: [] })
    ).toEqual([]);
  });
});

describe('applyReloadActions and registerHotContent', () => {
  it('reloads catalog, invalidates asset ids, and rebuilds map renderer on asset change', async () => {
    const callOrder: string[] = [];
    const runtime: HotContentRuntime = {
      reloadCatalog: vi.fn(async () => {
        callOrder.push('reloadCatalog');
      }),
      invalidateAssets: vi.fn((ids) => {
        callOrder.push(`invalidate:${Array.from(ids).join(',')}`);
      }),
      rebuildMapRenderer: vi.fn(() => {
        callOrder.push('rebuildMapRenderer');
      }),
      hotReloadMap: vi.fn(async () => true),
      refreshBiomes: vi.fn(() => {
        callOrder.push('refreshBiomes');
      }),
    };

    await handleHotContentEvent(
      {
        kind: 'asset',
        ids: ['campfire', 'lantern'],
        paths: ['defs/props/campfire/asset.json', 'defs/props/lantern/lantern.png'],
      },
      runtime
    );

    expect(callOrder).toEqual([
      'reloadCatalog',
      'invalidate:campfire,lantern',
      'rebuildMapRenderer',
      'refreshBiomes',
    ]);
    expect(runtime.hotReloadMap).not.toHaveBeenCalled();
  });

  it('registers and disposes the lofi:content listener on Vite HMR', async () => {
    let registeredCb: ((data: LofiContentEvent) => void) | null = null;
    const hot: ViteHotLike = {
      on: vi.fn((event, cb) => {
        if (event === 'lofi:content') registeredCb = cb;
      }),
      off: vi.fn(),
      dispose: vi.fn(),
    };
    const runtime: HotContentRuntime = {
      reloadCatalog: vi.fn(async () => {}),
      invalidateAssets: vi.fn(),
      rebuildMapRenderer: vi.fn(),
      hotReloadMap: vi.fn(async () => true),
      refreshBiomes: vi.fn(),
    };

    const cleanup = registerHotContent(hot, runtime);
    expect(hot.on).toHaveBeenCalledWith('lofi:content', expect.any(Function));
    expect(registeredCb).not.toBeNull();

    registeredCb!({ kind: 'map', ids: ['starter'], paths: ['maps/starter.tmj'] });
    await Promise.resolve();
    expect(runtime.hotReloadMap).toHaveBeenCalledWith('starter');

    cleanup();
    expect(hot.off).toHaveBeenCalledWith('lofi:content', registeredCb);
  });

  it('catches runtime errors and logs a warning without throwing', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const runtime: HotContentRuntime = {
      reloadCatalog: vi.fn(async () => {
        throw new Error('boom');
      }),
      invalidateAssets: vi.fn(),
      rebuildMapRenderer: vi.fn(),
      hotReloadMap: vi.fn(async () => true),
      refreshBiomes: vi.fn(),
    };

    await expect(
      applyReloadActions([{ type: 'refreshAssets', ids: ['x'] }], runtime)
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});

describe('GameEngine.hotReloadMap', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  async function createEngineWithMap(initialMap: TiledMapJson) {
    const engine = new GameEngine();
    const worldContainer = new Container();
    engine.worldContainer = worldContainer;
    engine.layers = createWorldLayers(worldContainer);
    engine.loadMap(initialMap, { mapId: 'starter', repositionPlayer: false });

    const transport = new LocalTransport();
    const disconnectSpy = vi.spyOn(transport, 'disconnect');
    await engine.setTransport(transport);
    await engine.setupSession({
      spectator: false,
      biome: 'forest',
      hideNames: false,
      overlay: false,
      focusMin: 25,
      breakMin: 5,
    });

    return { engine, transport, disconnectSpy };
  }

  // Acceptance criterion:
  // "After a map reload the player keeps its tile when walkable and is moved to spawn when the tile is now solid (test)."
  it('keeps the local player tile when walkable in the new map, and moves to spawn when the tile is now solid, without dropping transport/session', async () => {
    const initialMap = makeTestMap({
      spawnTile: { x: 2, y: 2 },
      solidTiles: [],
    });
    const { engine, transport, disconnectSpy } = await createEngineWithMap(initialMap);
    const initialNetSync = engine.netSync;

    // Move player to tile (6, 5), well away from spawn (2, 2)
    const targetX = 6 * TILE_SIZE + TILE_SIZE / 2;
    const targetY = 5 * TILE_SIZE + TILE_SIZE / 2;
    engine.player.x = targetX;
    engine.player.y = targetY;

    // 1. Hot-reload map where (6, 5) is still walkable (different tile (1, 1) becomes solid)
    const walkableMap = makeTestMap({
      spawnTile: { x: 2, y: 2 },
      solidTiles: [{ x: 1, y: 1 }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => walkableMap,
      } as unknown as Response)
    );

    const ok1 = await engine.hotReloadMap('starter');
    expect(ok1).toBe(true);
    expect(engine.player.x).toBe(targetX);
    expect(engine.player.y).toBe(targetY);
    expect(Math.floor(engine.player.x / TILE_SIZE)).toBe(6);
    expect(Math.floor(engine.player.y / TILE_SIZE)).toBe(5);
    expect(engine.parsedMap.collision[1 * 10 + 1]).toBe(1);
    // Transport and NetSync must not be dropped
    expect(engine.transport).toBe(transport);
    expect(engine.netSync).toBe(initialNetSync);
    expect(disconnectSpy).not.toHaveBeenCalled();

    // 2. Hot-reload map where (6, 5) is now solid and spawn is at (3, 4)
    const solidMap = makeTestMap({
      spawnTile: { x: 3, y: 4 },
      solidTiles: [{ x: 6, y: 5 }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => solidMap,
      } as unknown as Response)
    );

    const ok2 = await engine.hotReloadMap('starter');
    expect(ok2).toBe(true);
    expect(Math.floor(engine.player.x / TILE_SIZE)).toBe(3);
    expect(Math.floor(engine.player.y / TILE_SIZE)).toBe(4);
    expect(engine.player.x).toBe(3 * TILE_SIZE + TILE_SIZE / 2);
    expect(engine.player.y).toBe(4 * TILE_SIZE + TILE_SIZE / 2);
    // Transport and NetSync still intact
    expect(engine.transport).toBe(transport);
    expect(engine.netSync).toBe(initialNetSync);
    expect(disconnectSpy).not.toHaveBeenCalled();

    engine.destroy();
  });

  // Acceptance criterion:
  // "A malformed map payload leaves the current map in place."
  it('leaves the current map in place and logs a warning when the map payload is malformed', async () => {
    const initialMap = makeTestMap({
      spawnTile: { x: 2, y: 2 },
      solidTiles: [{ x: 4, y: 4 }],
    });
    const { engine } = await createEngineWithMap(initialMap);
    const originalParsedMap = engine.parsedMap;
    const originalRenderer = engine.mapRenderer;
    engine.player.x = 6 * TILE_SIZE + TILE_SIZE / 2;
    engine.player.y = 5 * TILE_SIZE + TILE_SIZE / 2;

    // Case 1: malformed JSON structure (missing layers)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ width: 10, height: 10, layers: 'not-an-array' }),
      } as unknown as Response)
    );

    expect(await engine.hotReloadMap('starter')).toBe(false);
    expect(engine.parsedMap).toBe(originalParsedMap);
    expect(engine.mapRenderer).toBe(originalRenderer);
    expect(Math.floor(engine.player.x / TILE_SIZE)).toBe(6);
    expect(Math.floor(engine.player.y / TILE_SIZE)).toBe(5);
    expect(warnSpy).toHaveBeenCalled();

    // Case 2: invalid JSON syntax error
    warnSpy.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token }');
        },
      } as unknown as Response)
    );

    expect(await engine.hotReloadMap('starter')).toBe(false);
    expect(engine.parsedMap).toBe(originalParsedMap);
    expect(warnSpy).toHaveBeenCalled();

    // Case 3: tile layer length mismatch
    warnSpy.mockClear();
    const brokenLayerMap = makeTestMap({ width: 10, height: 10 });
    brokenLayerMap.layers[0].data = [1, 2, 3];
    expect(await engine.hotReloadMap(brokenLayerMap)).toBe(false);
    expect(engine.parsedMap).toBe(originalParsedMap);
    expect(warnSpy).toHaveBeenCalled();

    engine.destroy();
  });

  it('ignores reloadMap events for maps other than the currently loaded map', async () => {
    const initialMap = makeTestMap();
    const { engine } = await createEngineWithMap(initialMap);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(await engine.hotReloadMap('cabin')).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    engine.destroy();
  });
});

describe('AssetLoader.reloadCatalog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the existing catalog and logs a warning when the incoming catalog is malformed', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loader = new AssetLoader();
    const validCatalog: CatalogIndex = {
      schemaVersion: 1,
      assets: [],
      biomes: [],
      achievements: [],
      diagnostics: [],
    };
    loader.setCatalog(validCatalog);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ invalid: true }),
      } as unknown as Response)
    );

    const reloaded = await loader.reloadCatalog();
    expect(reloaded).toBeNull();
    expect(loader.getCatalog()).toBe(validCatalog);
    expect(warnSpy).toHaveBeenCalled();
  });
});
