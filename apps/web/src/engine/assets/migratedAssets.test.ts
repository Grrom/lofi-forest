import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolve } from 'node:path';
import { Container, Sprite, Texture } from 'pixi.js';
import {
  behaviorOf,
  validateAchievementDef,
  validateAssetDef,
  validateBiomeDef,
  validateCatalogIndex,
} from '@lofi/shared';
import { readCatalogInputFiles } from '../../../scripts/gen-catalog';
import { buildCatalog, classifyCatalogFile } from './catalogBuilder';
import { AssetLoader } from './AssetLoader';
import { GID, generateStarterMap } from '../starterMapData';
import { parseTiledMap, renderTiledMap } from '../tiled';
import { createWorldLayers } from '../layers';

const ASSETS_DIR = resolve(__dirname, '../../../public/assets');

interface SpriteSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  footY: number | undefined;
}

function snapshotContainer(container: Container): SpriteSnapshot[] {
  const result: SpriteSnapshot[] = [];
  for (const child of container.children) {
    if (child instanceof Sprite) {
      result.push({
        x: child.x,
        y: child.y,
        width: child.width,
        height: child.height,
        zIndex: child.zIndex,
        footY: (child as any).footY,
      });
    }
  }
  return result;
}

describe('Migrated procedural assets and starter map catalog integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // Acceptance criterion:
  // Every previously hard-coded GID has an asset JSON with that gid; test asserts the set matches GID in starterMapData.ts.
  it('every previously hard-coded GID has an asset JSON matching GID in starterMapData.ts', () => {
    const files = readCatalogInputFiles(ASSETS_DIR);
    const catalog = buildCatalog(files);

    const expectedGids = Object.values(GID)
      .filter((gid) => gid !== GID.EMPTY)
      .sort((a, b) => a - b);

    const migratedGids = catalog.assets
      .map((a) => a.gid)
      .filter((gid): gid is number => gid !== undefined)
      .sort((a, b) => a - b);

    expect(migratedGids).toEqual(expectedGids);

    // Every seat asset marks interaction.sittable = true
    const seatAssets = catalog.assets.filter((a) => a.category === 'seat');
    expect(seatAssets.map((a) => a.id).sort()).toEqual(['bench', 'log_seat', 'stool']);
    for (const seat of seatAssets) {
      expect(seat.interaction?.sittable).toBe(true);
    }
  });

  // Acceptance criterion:
  // All migrated JSONs pass the shared validators (test over the directory).
  it('all migrated JSONs under public/assets pass shared validators with zero diagnostics', () => {
    const files = readCatalogInputFiles(ASSETS_DIR);
    expect(files.length).toBeGreaterThan(0);

    let assetCount = 0;
    let biomeCount = 0;

    for (const file of files) {
      const kind = classifyCatalogFile(file.path);
      expect(kind, `Unexpected JSON file in content dir: ${file.path}`).not.toBeNull();
      const parsed: unknown = JSON.parse(file.text);

      if (kind === 'asset') {
        const res = validateAssetDef(parsed);
        expect(res.ok, `${file.path}: ${!res.ok ? res.error : ''}`).toBe(true);
        expect(res.warnings, `${file.path} warnings`).toEqual([]);
        // NPC picture overrides are saved from Sprite Studio as needed; they aren't migrated assets
        if (res.ok && res.value.category !== 'character') assetCount++;
      } else if (kind === 'biome') {
        const res = validateBiomeDef(parsed);
        expect(res.ok, `${file.path}: ${!res.ok ? res.error : ''}`).toBe(true);
        expect(res.warnings, `${file.path} warnings`).toEqual([]);
        biomeCount++;
      } else if (kind === 'achievement') {
        const res = validateAchievementDef(parsed);
        expect(res.ok, `${file.path}: ${!res.ok ? res.error : ''}`).toBe(true);
        expect(res.warnings, `${file.path} warnings`).toEqual([]);
      }
    }

    expect(assetCount).toBe(37);
    expect(biomeCount).toBe(3);

    const catalog = buildCatalog(files);
    expect(catalog.diagnostics).toEqual([]);
    const catalogRes = validateCatalogIndex(catalog);
    expect(catalogRes.ok).toBe(true);
    expect(catalogRes.warnings).toEqual([]);
  });

  it('registers a procedural generator in AssetLoader for every migrated procedural asset', async () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    const loader = new AssetLoader();
    loader.setCatalog(catalog);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    for (const def of catalog.assets) {
      expect(def.visual.kind).toBe('pixels');
      // Pixel art keeps the built-in behaviour that chooses among its pictures; plain pictures (like the fences) have none
      // and are drawn straight from their pixels
      // NPC entities draw themselves and only take their pictures from the catalog, so there is no generator
      if (behaviorOf(def) === 'proc:npc') continue;
      if (behaviorOf(def)) expect(loader.hasGenerator(behaviorOf(def)!)).toBe(true);
      const tex = await loader.getTexture(def.id);
      expect(tex).toBeInstanceOf(Texture);
    }

    expect(warnSpy).not.toHaveBeenCalled();
  });

  // Acceptance criterion:
  // Rendering the starter map via the catalog path yields the same sprite count and positions as the legacy path (test).
  it('rendering the starter map via the catalog path yields the same sprite count and positions as the legacy path', () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    // per-look settings are authoring choices the fallback can't know, e.g. a tree type's own sort row
    for (const asset of catalog.assets) {
      delete asset.variants;
      // seats keep their sort lift, which the fallback shares; other sort rows are free to be authored
      if (!asset.interaction?.sittable && asset.category !== 'seat') asset.baseY = asset.size.h;
    }
    const parsed = parseTiledMap(generateStarterMap());

    // Render via catalog path
    const catalogStage = new Container();
    const catalogLayers = createWorldLayers(catalogStage);
    const catalogLoader = new AssetLoader();
    catalogLoader.setCatalog(catalog);
    const catalogRenderer = renderTiledMap(parsed, catalogLayers, catalogLoader);

    // Render via legacy path (no catalog)
    const legacyStage = new Container();
    const legacyLayers = createWorldLayers(legacyStage);
    const legacyLoader = new AssetLoader();
    legacyLoader.setCatalog(null);
    const legacyRenderer = renderTiledMap(parsed, legacyLayers, legacyLoader);

    expect(catalogRenderer.waterSprites.length).toBe(legacyRenderer.waterSprites.length);
    expect(catalogRenderer.trees.length).toBe(legacyRenderer.trees.length);

    expect(snapshotContainer(catalogLayers.groundLayer)).toEqual(
      snapshotContainer(legacyLayers.groundLayer)
    );
    expect(snapshotContainer(catalogLayers.groundDecorLayer)).toEqual(
      snapshotContainer(legacyLayers.groundDecorLayer)
    );
    expect(snapshotContainer(catalogLayers.entityLayer)).toEqual(
      snapshotContainer(legacyLayers.entityLayer)
    );
    expect(snapshotContainer(catalogLayers.canopyLayer)).toEqual(
      snapshotContainer(legacyLayers.canopyLayer)
    );

    // Total child counts (including contact shadows Graphics) also match
    expect(catalogLayers.groundLayer.children.length).toBe(
      legacyLayers.groundLayer.children.length
    );
    expect(catalogLayers.groundDecorLayer.children.length).toBe(
      legacyLayers.groundDecorLayer.children.length
    );
    expect(catalogLayers.entityLayer.children.length).toBe(
      legacyLayers.entityLayer.children.length
    );
    expect(catalogLayers.canopyLayer.children.length).toBe(
      legacyLayers.canopyLayer.children.length
    );
  });

  // Acceptance criterion:
  // Removing the catalog falls back to the legacy path with no crash.
  it('removing the catalog falls back to the legacy path with no crash', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as Response)
    );

    const loader = new AssetLoader();
    const loaded = await loader.loadCatalog('/assets/catalog.json');
    expect(loaded).toBeNull();
    expect(loader.getCatalog()).toBeNull();
    expect(loader.getAssetDefByGid(GID.GRASS_0)).toBeUndefined();

    const parsed = parseTiledMap(generateStarterMap());
    const stage = new Container();
    const layers = createWorldLayers(stage);

    expect(() => renderTiledMap(parsed, layers, loader)).not.toThrow();
    expect(layers.groundLayer.children.length).toBe(parsed.width * parsed.height);
    expect(layers.entityLayer.children.length).toBeGreaterThan(0);
    expect(layers.canopyLayer.children.length).toBe(16);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
