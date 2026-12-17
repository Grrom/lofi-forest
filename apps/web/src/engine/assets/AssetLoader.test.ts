import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Assets, Texture } from 'pixi.js';
import { AssetLoader } from './AssetLoader';
import {
  PLACEHOLDER_TEXTURES,
  getPlaceholderTexture,
  getHatPlaceholder,
  getEmotePlaceholder,
  getTilePlaceholder,
} from './placeholders';
import { EMOTE_IDS, HAT_IDS } from '@lofi/shared';
import type { AssetDef, AssetManifest, CatalogIndex } from '@lofi/shared';

describe('AssetLoader and Placeholders', () => {
  const manifestPath = resolve(__dirname, '../../../public/assets/manifest.json');
  let loader: AssetLoader;
  let warnSpy: any;
  let realManifest: AssetManifest;

  beforeEach(() => {
    loader = new AssetLoader();
    realManifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // Test (fetch mocked to 404): getTexture('tileset_forest') resolves to a placeholder texture, and console.warn fires exactly once even after two requests.
  it("getTexture('tileset_forest') resolves to a placeholder texture, and console.warn fires exactly once even after two requests (fetch mocked to 404)", async () => {
    loader.setManifest(realManifest);

    // Mock fetch to return 404
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as Response)
    );

    // First call
    const texture1 = await loader.getTexture('tileset_forest');
    expect(texture1).toBeDefined();
    expect(texture1).toBe(PLACEHOLDER_TEXTURES.tileset_forest);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Second call
    const texture2 = await loader.getTexture('tileset_forest');
    expect(texture2).toBe(texture1);
    expect(texture2).toBe(PLACEHOLDER_TEXTURES.tileset_forest);
    // Warning must NOT fire a second time
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // Test (fetch mocked to 404): loadAudioBuffer(ctx, 'rain') resolves null without throwing.
  it("loadAudioBuffer(ctx, 'rain') resolves null without throwing (fetch mocked to 404)", async () => {
    loader.setManifest(realManifest);

    // Mock fetch to return 404
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as Response)
    );

    const mockCtx = {
      decodeAudioData: vi.fn(),
    } as unknown as AudioContext;

    // Should resolve to null and not throw
    await expect(loader.loadAudioBuffer(mockCtx, 'rain')).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Subsequent call should also resolve to null without additional warning
    await expect(loader.loadAudioBuffer(mockCtx, 'rain')).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // Test: a placeholder exists for every EmoteId and every hat id in the manifest.
  it('a placeholder exists for every EmoteId and every hat id in the manifest', () => {
    const manifest: AssetManifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));

    // Verify all hat ids in manifest have distinct placeholders
    const hatIds = manifest.sprites.hats.map((h) => h.id);
    expect(hatIds.length).toBeGreaterThan(0);
    // the manifest only lists overlay sprites for custom bodies; the rigged body draws every hat itself
    expect(hatIds).toEqual(expect.arrayContaining(['none', 'beanie', 'cap', 'flower']));
    for (const id of hatIds) expect(HAT_IDS).toContain(id);

    for (const hatId of hatIds) {
      const tex = getHatPlaceholder(hatId);
      expect(tex).toBeDefined();
      expect(tex).toBeInstanceOf(Texture);
      expect(tex!.width).toBe(16);
      expect(tex!.height).toBe(16);
    }
    // Each hat id in the manifest must resolve to its own distinct placeholder texture
    expect(new Set(hatIds.map((id) => getHatPlaceholder(id))).size).toBe(hatIds.length);

    // Unknown hat id returns undefined
    expect(getHatPlaceholder('unknown_hat')).toBeUndefined();

    // Verify all emote ids in manifest and EMOTE_IDS have distinct placeholders
    const emoteIds = Object.keys(manifest.sprites.emotes);
    expect(emoteIds).toHaveLength(6);
    expect(emoteIds).toEqual(expect.arrayContaining([...EMOTE_IDS]));

    for (const emoteId of emoteIds) {
      const tex = getEmotePlaceholder(emoteId);
      expect(tex).toBeDefined();
      expect(tex).toBeInstanceOf(Texture);
      expect(tex!.width).toBe(16);
      expect(tex!.height).toBe(16);
    }
    // Each emote id must resolve to its own distinct placeholder texture
    expect(new Set(emoteIds.map((id) => getEmotePlaceholder(id))).size).toBe(emoteIds.length);

    // Unknown emote id returns undefined
    expect(getEmotePlaceholder('unknown_emote')).toBeUndefined();
  });

  it('warns and returns placeholder or null without fetching when asset is not in manifest', async () => {
    loader.setManifest(realManifest);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const tex = await loader.getTexture('nonexistent_sprite');
    expect(tex).toBeDefined();
    expect(tex).toBe(PLACEHOLDER_TEXTURES.grass_0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const mockCtx = { decodeAudioData: vi.fn() } as unknown as AudioContext;
    const audio = await loader.loadAudioBuffer(mockCtx, 'nonexistent_audio');
    expect(audio).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('all required tile placeholders exist and have correct dimensions', () => {
    const tileKeys = [
      'grass_0',
      'grass_1',
      'dirt_path',
      'water_0',
      'water_1',
      'wooden_floor',
      'wall',
      'door',
      'tree_trunk',
      'tree_canopy',
      'log_seat',
      'stool',
      'bench',
      'campfire',
      'pier_planks',
      'rug',
      'flower',
    ];

    for (const key of tileKeys) {
      const tex = getPlaceholderTexture(key);
      expect(tex).toBeDefined();
      expect(tex).toBeInstanceOf(Texture);
      expect(tex.width).toBe(32);
      expect(tex.height).toBe(32);
    }

    // Character base
    const charBase = getPlaceholderTexture('char_base');
    expect(charBase).toBeDefined();
    expect(charBase.width).toBe(64);
    expect(charBase.height).toBe(64);

    // Status icons (book, coffee cup)
    const book = getPlaceholderTexture('book');
    expect(book).toBeDefined();
    expect(book.width).toBe(16);
    expect(book.height).toBe(16);

    const coffee = getPlaceholderTexture('coffee_cup');
    expect(coffee).toBeDefined();
    expect(coffee.width).toBe(16);
    expect(coffee.height).toBe(16);
  });

  // Acceptance criterion:
  // "Catalog `src` takes precedence over the synth; a load failure falls back to the synth."
  it('catalog src takes precedence over manifest and returns null on fetch failure', async () => {
    loader.setManifest(realManifest);
    loader.setCatalog({
      assets: [
        {
          schemaVersion: 1,
          id: 'campfire',
          name: 'Campfire Override',
          category: 'prop',
          visual: { kind: 'procedural', generator: 'campfire' },
          baseY: 24,
          size: { w: 32, h: 32 },
          emitter: {
            kind: 'loop',
            radius: 240,
            falloff: 1.5,
            volume: 0.8,
            pan: 0.6,
            variation: { offset: 0.5, pitch: 0.05 },
            src: '/assets/audio/catalog_campfire.ogg',
          },
        },
      ],
      biomes: [],
      achievements: [],
      diagnostics: [],
    });

    const decodedBuf = { duration: 4 } as AudioBuffer;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    } as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const mockCtx = {
      decodeAudioData: vi.fn().mockResolvedValue(decodedBuf),
    } as unknown as AudioContext;

    const buf = await loader.loadAudioBuffer(mockCtx, 'campfire');
    expect(buf).toBe(decodedBuf);
    expect(fetchMock).toHaveBeenCalledWith('/assets/audio/catalog_campfire.ogg');

    // Load failure returns null without throwing
    loader.clearCache();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as Response)
    );
    await expect(
      loader.loadAudioBuffer(mockCtx, '/assets/audio/missing_vinyl.ogg')
    ).resolves.toBeNull();
  });
});

function makePngAsset(id: string, src: string): AssetDef {
  return {
    schemaVersion: 1,
    id,
    name: id,
    category: 'prop',
    visual: {
      kind: 'png',
      src,
      frameW: 32,
      frameH: 32,
    },
    baseY: 32,
    size: { w: 32, h: 32 },
  };
}

function makeProceduralAsset(id: string, generator: string): AssetDef {
  return {
    schemaVersion: 1,
    id,
    name: id,
    category: 'prop',
    visual: {
      kind: 'procedural',
      generator,
    },
    baseY: 32,
    size: { w: 32, h: 32 },
  };
}

function makeCatalog(assets: AssetDef[]): CatalogIndex {
  return {
    schemaVersion: 1,
    assets,
    biomes: [],
    achievements: [],
    diagnostics: [],
  };
}

function asLoadedAsset(texture: Texture): Record<string, unknown> {
  return texture as unknown as Record<string, unknown>;
}

describe('AssetLoader Catalog Support', () => {
  const manifestPath = resolve(__dirname, '../../../public/assets/manifest.json');
  let loader: AssetLoader;
  let warnSpy: any;
  let realManifest: AssetManifest;

  beforeEach(() => {
    loader = new AssetLoader();
    realManifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "Catalog entry with png src resolves to a loaded texture (mock fetch/Assets)."
  it('Catalog entry with png src resolves to a loaded texture (mock fetch/Assets)', async () => {
    const lanternDef = makePngAsset('lantern', '/assets/defs/prop/lantern/lantern.png');
    const catalog = makeCatalog([lanternDef]);
    const loadedTex = new Texture();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/assets/catalog.json') {
        return {
          ok: true,
          status: 200,
          json: async () => catalog,
        } as Response;
      }
      if (url === '/assets/defs/prop/lantern/lantern.png') {
        return {
          ok: true,
          status: 200,
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const assetsSpy = vi.spyOn(Assets, 'load').mockResolvedValue(asLoadedAsset(loadedTex));

    const loadedCatalog = await loader.loadCatalog();
    expect(loadedCatalog).toEqual(catalog);
    expect(loader.getCatalog()).toEqual(catalog);
    expect(loader.getAssetDef('lantern')).toEqual(lanternDef);
    expect(loader.getAssetDef('missing')).toBeUndefined();

    const tex = await loader.getTexture('lantern');
    expect(tex).toBe(loadedTex);
    expect(assetsSpy).toHaveBeenCalledWith('/assets/defs/prop/lantern/lantern.png');
    expect(warnSpy).not.toHaveBeenCalled();

    // Cached on second call
    const tex2 = await loader.getTexture('lantern');
    expect(tex2).toBe(loadedTex);
    expect(assetsSpy).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // "Procedural entry calls its registered generator; an unregistered generator warns once and returns a placeholder."
  it('Procedural entry calls its registered generator; an unregistered generator warns once and returns a placeholder', async () => {
    const procTex = new Texture();
    const genFn = vi.fn(() => procTex);
    loader.registerGenerator('campfire_gen', genFn);

    const registeredDef = makeProceduralAsset('proc_prop', 'campfire_gen');
    const missingDef = makeProceduralAsset('missing_gen_prop', 'unregistered_gen');
    loader.setCatalog(makeCatalog([registeredDef, missingDef]));

    const tex1 = await loader.getTexture('proc_prop');
    expect(tex1).toBe(procTex);
    expect(genFn).toHaveBeenCalledTimes(1);
    expect(genFn).toHaveBeenCalledWith(registeredDef);
    expect(warnSpy).not.toHaveBeenCalled();

    // Subsequent call uses cache
    const tex2 = await loader.getTexture('proc_prop');
    expect(tex2).toBe(procTex);
    expect(genFn).toHaveBeenCalledTimes(1);

    // Unregistered generator warns once and returns placeholder
    const fallback1 = await loader.getTexture('missing_gen_prop');
    expect(fallback1).toBe(getPlaceholderTexture('missing_gen_prop'));
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const fallback2 = await loader.getTexture('missing_gen_prop');
    expect(fallback2).toBe(fallback1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // "404 png returns placeholder and does not throw."
  it('404 png returns placeholder and does not throw', async () => {
    const missingPng = makePngAsset('missing_png', '/assets/defs/prop/missing/missing.png');
    loader.setCatalog(makeCatalog([missingPng]));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as Response)
    );
    const assetsSpy = vi.spyOn(Assets, 'load');

    const tex = await loader.getTexture('missing_png');
    expect(tex).toBe(getPlaceholderTexture('missing_png'));
    expect(assetsSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const tex2 = await loader.getTexture('missing_png');
    expect(tex2).toBe(tex);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('Decode error on catalog png warns once and returns placeholder', async () => {
    const brokenPng = makePngAsset('broken_png', '/assets/defs/prop/broken/broken.png');
    loader.setCatalog(makeCatalog([brokenPng]));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
      } as Response)
    );
    vi.spyOn(Assets, 'load').mockRejectedValue(new Error('decode failed'));

    const tex = await loader.getTexture('broken_png');
    expect(tex).toBe(getPlaceholderTexture('broken_png'));
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // "Missing catalog.json leaves existing manifest behavior intact (existing tests pass)."
  it('Missing catalog.json leaves existing manifest behavior intact', async () => {
    const manifestTex = new Texture();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/assets/catalog.json') {
        return { ok: false, status: 404 } as Response;
      }
      if (url === '/assets/manifest.json') {
        return {
          ok: true,
          status: 200,
          json: async () => realManifest,
        } as Response;
      }
      if (url === realManifest.sprites.tileset_forest.src) {
        return { ok: true, status: 200 } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(Assets, 'load').mockResolvedValue(asLoadedAsset(manifestTex));

    const catalog = await loader.loadCatalog();
    expect(catalog).toBeNull();
    expect(loader.getCatalog()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Calling loadCatalog again does not spam warnings
    await expect(loader.loadCatalog()).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    await loader.loadManifest();
    const tex = await loader.getTexture('tileset_forest');
    expect(tex).toBe(manifestTex);
  });

  it('Malformed catalog.json degrades to manifest behavior with one warning', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ notAValidCatalog: true }),
      } as Response)
    );

    const catalog = await loader.loadCatalog();
    expect(catalog).toBeNull();
    expect(loader.getCatalog()).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    await expect(loader.loadCatalog()).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('Resolution order prefers catalog over manifest, then falls back to manifest and placeholder', async () => {
    const catalogTilesetTex = new Texture();
    const manifestHatTex = new Texture();
    const catalogTileset = makePngAsset(
      'tileset_forest',
      '/assets/defs/terrain_tile/tileset_forest/tileset_forest.png'
    );
    loader.setCatalog(makeCatalog([catalogTileset]));
    loader.setManifest(realManifest);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
      } as Response)
    );
    const assetsSpy = vi
      .spyOn(Assets, 'load')
      .mockResolvedValueOnce(asLoadedAsset(catalogTilesetTex))
      .mockResolvedValueOnce(asLoadedAsset(manifestHatTex));

    // Catalog overrides manifest for 'tileset_forest'
    const tilesetTex = await loader.getTexture('tileset_forest');
    expect(tilesetTex).toBe(catalogTilesetTex);
    expect(assetsSpy).toHaveBeenCalledWith(
      '/assets/defs/terrain_tile/tileset_forest/tileset_forest.png'
    );

    // Manifest resolves 'hat_beanie' when not in catalog
    const hatTex = await loader.getTexture('hat_beanie');
    expect(hatTex).toBe(manifestHatTex);

    // Placeholder resolves unknown key
    const unknownTex = await loader.getTexture('completely_unknown');
    expect(unknownTex).toBe(getPlaceholderTexture('completely_unknown'));
  });

  // Acceptance criterion:
  // "`invalidate(['x'])` makes the next `getTexture('x')` reload."
  it("invalidate(['x']) makes the next getTexture('x') reload", async () => {
    const tex1 = new Texture();
    const tex2 = new Texture();
    const assetX = makePngAsset('x', '/assets/defs/prop/x/x.png');
    const assetY = makePngAsset('y', '/assets/defs/prop/y/y.png');
    loader.setCatalog(makeCatalog([assetX, assetY]));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
    } as Response);
    vi.stubGlobal('fetch', fetchMock);
    const assetsSpy = vi
      .spyOn(Assets, 'load')
      .mockResolvedValueOnce(asLoadedAsset(tex1))
      .mockResolvedValueOnce(asLoadedAsset(tex1))
      .mockResolvedValueOnce(asLoadedAsset(tex2));

    expect(await loader.getTexture('x')).toBe(tex1);
    expect(await loader.getTexture('y')).toBe(tex1);
    expect(assetsSpy).toHaveBeenCalledTimes(2);

    // Invalidate only 'x'
    loader.invalidate(['x']);

    // 'y' remains cached; 'x' reloads
    expect(await loader.getTexture('y')).toBe(tex1);
    expect(assetsSpy).toHaveBeenCalledTimes(2);

    expect(await loader.getTexture('x')).toBe(tex2);
    expect(assetsSpy).toHaveBeenCalledTimes(3);
  });

  it('clearCache clears catalog caches while preserving registered generators', async () => {
    const procTex = new Texture();
    const genFn = vi.fn(() => procTex);
    loader.registerGenerator('keep_gen', genFn);
    loader.setCatalog(makeCatalog([makeProceduralAsset('proc_item', 'keep_gen')]));

    expect(await loader.getTexture('proc_item')).toBe(procTex);
    expect(loader.getCatalog()).not.toBeNull();
    expect(loader.getAssetDef('proc_item')).toBeDefined();

    loader.clearCache();
    expect(loader.getCatalog()).toBeNull();
    expect(loader.getAssetDef('proc_item')).toBeUndefined();

    // Reloading catalog re-uses the still-registered generator
    loader.setCatalog(makeCatalog([makeProceduralAsset('proc_item', 'keep_gen')]));
    expect(await loader.getTexture('proc_item')).toBe(procTex);
    expect(genFn).toHaveBeenCalledTimes(2);
  });
});
