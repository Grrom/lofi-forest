import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Container, Texture } from 'pixi.js';
import { createWorldLayers, updateEntityZIndexes } from './layers';
import { renderTiledMap, parseTiledMap } from './tiled';
import { AssetLoader } from './assets/AssetLoader';
import { generateStarterMap } from './starterMapData';
import { SWAY_FRAME_MS, swayFrameAt } from './trees/treeArt';
import { WATER_FRAMES, WATER_FRAME_MS } from './art/tiles';

describe('World Layers & Tiled Rendering', () => {
  it('creates layers in exact order: groundLayer, groundDecorLayer, entityLayer, canopyLayer, atmosphereLayer, worldUiLayer', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);

    expect(stage.children[0]).toBe(layers.groundLayer);
    expect(stage.children[1]).toBe(layers.groundDecorLayer);
    expect(stage.children[2]).toBe(layers.entityLayer);
    expect(stage.children[3]).toBe(layers.canopyLayer);
    expect(stage.children[4]).toBe(layers.atmosphereLayer);
    expect(stage.children[5]).toBe(layers.worldUiLayer);

    expect(layers.entityLayer.sortableChildren).toBe(true);
  });

  it('updates entityLayer zIndex = Math.round(footY)', () => {
    const layer = new Container();
    layer.sortableChildren = true;

    const entity1 = new Container();
    (entity1 as any).footY = 42.7;
    const entity2 = new Container();
    (entity2 as any).footY = 15.2;

    layer.addChild(entity1);
    layer.addChild(entity2);

    updateEntityZIndexes(layer);

    expect(entity1.zIndex).toBe(43);
    expect(entity2.zIndex).toBe(15);
  });

  it('steps the water through its frame loop on wall-clock time', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);
    const rawMap = generateStarterMap();
    const parsed = parseTiledMap(rawMap);

    const renderer = renderTiledMap(parsed, layers);
    expect(renderer.waterSprites.length).toBeGreaterThan(0);

    renderer.update(WATER_FRAME_MS - 20);
    expect(renderer.currentWaterFrame).toBe(0);

    renderer.update(WATER_FRAME_MS + 20);
    expect(renderer.currentWaterFrame).toBe(1);

    renderer.update(WATER_FRAME_MS * 5 + 20);
    expect(renderer.currentWaterFrame).toBe(5);

    // the loop closes
    renderer.update(WATER_FRAME_MS * WATER_FRAMES + 20);
    expect(renderer.currentWaterFrame).toBe(0);
  });

  it('turns every trunk and canopy tile of the starter map into a tree, sorted by its feet', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);
    const parsed = parseTiledMap(generateStarterMap());
    const renderer = renderTiledMap(parsed, layers);

    expect(renderer.trees.length).toBe(16);
    for (const tree of renderer.trees) {
      expect(layers.entityLayer.children).toContain(tree.trunk);
      expect(tree.canopy).not.toBeNull();
      expect(layers.canopyLayer.children).toContain(tree.canopy!);
      const footY = (tree.tileY + 1) * parsed.tileHeight;
      expect((tree.trunk as any).footY).toBe(footY);
      expect(tree.trunk.zIndex).toBe(footY);
      // the crown is centred over the trunk, drawn from the same ground line upward
      expect(tree.canopy!.x).toBe(tree.tileX * parsed.tileWidth + parsed.tileWidth / 2);
      expect(tree.canopy!.y).toBe(footY);
      expect(tree.canopy!.anchor.y).toBeGreaterThan(0.9);
    }
  });

  it('sways the canopies on wall-clock time without touching the trunks', () => {
    const stage = new Container();
    const layers = createWorldLayers(stage);
    const renderer = renderTiledMap(parseTiledMap(generateStarterMap()), layers);
    const tree = renderer.trees[0];
    const trunkTexture = tree.trunk.texture;

    renderer.update(0);
    const first = tree.canopy!.texture;
    renderer.update(SWAY_FRAME_MS * 3 + 1);
    expect(tree.canopy!.texture).not.toBe(first);
    expect(tree.frame).toBe(swayFrameAt(SWAY_FRAME_MS * 3 + 1, tree.look.phase));
    expect(tree.trunk.texture).toBe(trunkTexture);

    // within one frame step nothing changes
    const held = tree.canopy!.texture;
    renderer.update(SWAY_FRAME_MS * 3 + 50);
    expect(tree.canopy!.texture).toBe(held);
  });

  it('trees keep the same solid trunk tiles as before', () => {
    const raw = generateStarterMap();
    const parsed = parseTiledMap(raw);
    const trunks: [number, number][] = [[48, 22], [52, 20], [76, 36]];
    for (const [x, y] of trunks) expect(parsed.collision[y * parsed.width + x]).toBe(1);
  });

  it('parses campfire and emitter objects with spatial properties', () => {
    const raw = generateStarterMap();
    const objectsLayer = raw.layers.find((l) => l.name === 'objects')!;
    objectsLayer.objects!.push(
      {
        id: 200,
        name: 'pub_chatter_cluster',
        type: 'emitter',
        x: 320,
        y: 160,
        width: 32,
        height: 32,
        properties: [
          { name: 'kind', type: 'string', value: 'chatter' },
          { name: 'src', type: 'string', value: 'pub_chatter' },
          { name: 'radius', type: 'float', value: 240 },
          { name: 'falloff', type: 'float', value: 2 },
          { name: 'volume', type: 'float', value: 0.7 },
          { name: 'pan', type: 'float', value: 0.5 },
        ],
      },
      {
        id: 201,
        name: 'record_player',
        class: 'emitter',
        x: 640,
        y: 320,
        width: 0,
        height: 0,
        properties: [
          { name: 'kind', type: 'string', value: 'loop' },
          { name: 'assetId', type: 'string', value: 'vintage_vinyl' },
        ],
      }
    );

    const parsed = parseTiledMap(raw);
    expect(parsed.campfires).toHaveLength(2);
    expect(parsed.emitters).toEqual([
      {
        id: 200,
        name: 'pub_chatter_cluster',
        x: 320,
        y: 160,
        width: 32,
        height: 32,
        tileX: 10,
        tileY: 5,
        kind: 'chatter',
        channel: 'chatter',
        src: 'pub_chatter',
        radius: 240,
        falloff: 2,
        volume: 0.7,
        pan: 0.5,
      },
      {
        id: 201,
        name: 'record_player',
        x: 640,
        y: 320,
        width: 0,
        height: 0,
        tileX: 20,
        tileY: 10,
        kind: 'loop',
        channel: 'ambience',
        assetId: 'vintage_vinyl',
        radius: 320,
        falloff: 1.5,
        volume: 1,
        pan: 0.6,
      },
    ]);
  });

  it('parses prop objects with assetId for catalog-backed emitters', () => {
    const raw = generateStarterMap();
    const objectsLayer = raw.layers.find((l) => l.name === 'objects')!;
    objectsLayer.objects!.push({
      id: 202,
      name: 'pub_turntable',
      type: 'prop',
      x: 384,
      y: 256,
      width: 32,
      height: 32,
      properties: [{ name: 'assetId', type: 'string', value: 'record_player' }],
    });

    const parsed = parseTiledMap(raw);
    expect(parsed.props).toEqual([
      {
        id: 202,
        name: 'pub_turntable',
        x: 384,
        y: 256,
        width: 32,
        height: 32,
        tileX: 12,
        tileY: 8,
        assetId: 'record_player',
      },
    ]);
  });

  // Acceptance criterion:
  // "`parseTiledMap` returns `props` and still parses `starter.tmj` unchanged."
  it('parseTiledMap returns props array and still parses starter.tmj unchanged', () => {
    const starterPath = resolve(__dirname, '../../public/assets/maps/starter.tmj');
    const rawStarter = JSON.parse(readFileSync(starterPath, 'utf-8'));
    const parsedFromFile = parseTiledMap(rawStarter);
    const parsedFromGen = parseTiledMap(generateStarterMap());

    expect(Array.isArray(parsedFromFile.props)).toBe(true);
    expect(parsedFromFile.props).toEqual([]);
    expect(parsedFromFile).toEqual(parsedFromGen);
  });

  it('renders prop objects with catalog defs and Y-sorts by baseY', () => {
    const raw = generateStarterMap();
    const objectsLayer = raw.layers.find((l) => l.name === 'objects')!;
    objectsLayer.objects!.push(
      {
        id: 301,
        name: 'clearing_bench',
        type: 'prop',
        x: 160,
        y: 128,
        width: 32,
        height: 32,
        properties: [{ name: 'assetId', type: 'string', value: 'bench' }],
      },
      {
        id: 302,
        name: 'tall_fire',
        type: 'prop',
        x: 192,
        y: 128,
        width: 32,
        height: 32,
        properties: [{ name: 'assetId', type: 'string', value: 'campfire' }],
      }
    );

    const parsed = parseTiledMap(raw);
    const loader = new AssetLoader();
    const benchTex = new Texture();
    const campfireTex = new Texture();
    loader.registerGenerator('gen:bench', () => benchTex);
    loader.registerGenerator('gen:campfire', () => campfireTex);
    loader.setCatalog({
      schemaVersion: 1,
      assets: [
        {
          schemaVersion: 1,
          id: 'bench',
          name: 'Wooden Bench',
          category: 'seat',
          visual: { kind: 'procedural', generator: 'gen:bench' },
          size: { w: 32, h: 32 },
          baseY: 22,
        },
        {
          schemaVersion: 1,
          id: 'campfire',
          name: 'Campfire',
          category: 'prop',
          visual: { kind: 'procedural', generator: 'gen:campfire' },
          size: { w: 32, h: 60 },
          baseY: 60,
        },
      ],
      biomes: [],
      achievements: [],
      diagnostics: [],
    });

    const stage = new Container();
    const layers = createWorldLayers(stage);
    const renderer = renderTiledMap(parsed, layers, loader);

    expect(renderer.propSprites).toHaveLength(2);
    const [benchSprite, fireSprite] = renderer.propSprites;
    expect(layers.entityLayer.children).toContain(benchSprite);
    expect(layers.entityLayer.children).toContain(fireSprite);

    expect(benchSprite.texture).toBe(benchTex);
    expect(benchSprite.x).toBe(160);
    expect(benchSprite.y).toBe(128);
    expect(benchSprite.width).toBe(32);
    expect(benchSprite.height).toBe(32);
    expect((benchSprite as any).footY).toBe(128 + 22);
    expect(benchSprite.zIndex).toBe(150);

    expect(fireSprite.texture).toBe(campfireTex);
    expect(fireSprite.x).toBe(192);
    expect(fireSprite.y).toBe(128 + 32 - 60);
    expect(fireSprite.width).toBe(32);
    expect(fireSprite.height).toBe(60);
    expect((fireSprite as any).footY).toBe(128 + 32);
    expect(fireSprite.zIndex).toBe(160);
  });
});
