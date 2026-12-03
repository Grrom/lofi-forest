// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseTiledMap, type TiledMapJson } from '../../engine/tiled';
import {
  addBiomeTrigger,
  addDoor,
  addEmitter,
  addLandmark,
  canRedo,
  canUndo,
  commitMapChange,
  commitMapSnapshot,
  createMap,
  createMapHistory,
  deleteObject,
  eraseTile,
  findUnreachableLandmarks,
  findObjectAt,
  getTile,
  moveObject,
  paintTile,
  parseMapJson,
  placeObject,
  redoMap,
  resizeBiomeTrigger,
  setSpawn,
  setEmitterOverrides,
  toggleCollision,
  deleteBiomeTrigger,
  serializeMapJson,
  serializeMapString,
  undoMap,
  drawCollisionOverlay,
  parseMapText,
  formatAssetList,
  type MapDocument,
} from './mapModel';

describe('mapModel (pure, no Pixi)', () => {
  // Acceptance criterion:
  // "Paint then serialize then parse yields the same tile data (round-trip test)."
  it('paint then serialize then parse yields the same tile data (round-trip)', () => {
    let doc = createMap({ id: 'meadow', width: 6, height: 4, tileWidth: 32, tileHeight: 32 });

    doc = paintTile(doc, 'ground', 0, 0, 1);
    doc = paintTile(doc, 'ground', 5, 3, 3);
    doc = paintTile(doc, 'decor', 2, 1, 17);
    doc = paintTile(doc, 'entities', 3, 2, 14);
    doc = paintTile(doc, 'canopy', 4, 1, 10);

    // Out-of-bounds paints and negative GIDs are ignored
    expect(paintTile(doc, 'ground', -1, 0, 2)).toBe(doc);
    expect(paintTile(doc, 'ground', 6, 0, 2)).toBe(doc);
    expect(paintTile(doc, 'ground', 0, 4, 2)).toBe(doc);
    expect(paintTile(doc, 'ground', 0, 0, -5)).toBe(doc);

    // Erase clears a painted tile
    doc = paintTile(doc, 'decor', 1, 1, 16);
    expect(getTile(doc, 'decor', 1, 1)).toBe(16);
    doc = eraseTile(doc, 'decor', 1, 1);
    expect(getTile(doc, 'decor', 1, 1)).toBe(0);

    const tmj = serializeMapJson(doc);
    const jsonRoundTrip = JSON.parse(serializeMapString(doc)) as TiledMapJson;
    const reparsed = parseMapJson(jsonRoundTrip, 'meadow');
    const engineParsed = parseTiledMap(tmj);

    expect(reparsed.width).toBe(6);
    expect(reparsed.height).toBe(4);
    expect(reparsed.tileWidth).toBe(32);
    expect(reparsed.tileHeight).toBe(32);
    expect(reparsed.layers.ground).toEqual(doc.layers.ground);
    expect(reparsed.layers.decor).toEqual(doc.layers.decor);
    expect(reparsed.layers.entities).toEqual(doc.layers.entities);
    expect(reparsed.layers.canopy).toEqual(doc.layers.canopy);

    expect(engineParsed.ground).toEqual(doc.layers.ground);
    expect(engineParsed.decor).toEqual(doc.layers.decor);
    expect(engineParsed.entities).toEqual(doc.layers.entities);
    expect(engineParsed.canopy).toEqual(doc.layers.canopy);
  });

  // Acceptance criterion:
  // "Placing a prop adds an object with `assetId` and position; moving and deleting work (tests)."
  it('places, moves, and deletes prop objects with assetId and position', () => {
    let doc = createMap({ id: 'camp', width: 10, height: 8 });

    doc = placeObject(doc, {
      assetId: 'campfire',
      x: 96,
      y: 64,
      width: 32,
      height: 60,
    });
    doc = placeObject(doc, {
      assetId: 'bench',
      x: 160,
      y: 128,
    });

    expect(doc.objects).toHaveLength(2);
    const [fire, bench] = doc.objects;
    expect(fire).toMatchObject({
      id: 1,
      type: 'prop',
      assetId: 'campfire',
      x: 96,
      y: 64,
      width: 32,
      height: 60,
    });
    expect(fire.properties).toEqual([
      { name: 'assetId', type: 'string', value: 'campfire' },
    ]);
    expect(bench).toMatchObject({
      id: 2,
      type: 'prop',
      assetId: 'bench',
      x: 160,
      y: 128,
      width: 32,
      height: 32,
    });

    // Hit-testing finds placed objects
    expect(findObjectAt(doc, 110, 100)?.id).toBe(fire.id);
    expect(findObjectAt(doc, 170, 140)?.id).toBe(bench.id);
    expect(findObjectAt(doc, 0, 0)).toBeUndefined();

    // Move bench
    doc = moveObject(doc, bench.id, 224, 192);
    expect(doc.objects.find((o) => o.id === bench.id)).toMatchObject({
      assetId: 'bench',
      x: 224,
      y: 192,
    });
    expect(findObjectAt(doc, 170, 140)).toBeUndefined();
    expect(findObjectAt(doc, 230, 200)?.id).toBe(bench.id);

    // Serialize -> parseTiledMap preserves props with updated position
    const engineParsed = parseTiledMap(serializeMapJson(doc));
    expect(engineParsed.props).toHaveLength(2);
    expect(engineParsed.props![1]).toMatchObject({
      id: bench.id,
      assetId: 'bench',
      x: 224,
      y: 192,
    });

    // Delete campfire
    doc = deleteObject(doc, fire.id);
    expect(doc.objects).toHaveLength(1);
    expect(doc.objects[0].id).toBe(bench.id);

    // Deleting non-existent object is a no-op
    expect(deleteObject(doc, 999)).toBe(doc);
    expect(moveObject(doc, 999, 0, 0)).toBe(doc);
  });

  // Acceptance criterion:
  // "Undo/redo restores previous state (test)."
  it('undo/redo restores previous tile and prop state', () => {
    const initial = createMap({ id: 'undo_test', width: 5, height: 5 });
    let history = createMapHistory(initial);

    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);

    // Edit 1: paint tile
    const step1 = paintTile(history.present, 'ground', 1, 2, 3);
    history = commitMapChange(history, step1);
    expect(canUndo(history)).toBe(true);
    expect(canRedo(history)).toBe(false);
    expect(getTile(history.present, 'ground', 1, 2)).toBe(3);

    // Edit 2: place prop
    const step2 = placeObject(history.present, { assetId: 'bench', x: 64, y: 64 });
    history = commitMapChange(history, step2);
    expect(history.present.objects).toHaveLength(1);

    // Edit 3: move prop via drag snapshot
    const moved = moveObject(history.present, 1, 128, 96);
    history = commitMapSnapshot(history, history.present, moved);
    expect(history.present.objects[0]).toMatchObject({ x: 128, y: 96 });

    // Undo move -> prop back at (64, 64)
    history = undoMap(history);
    expect(history.present.objects[0]).toMatchObject({ x: 64, y: 64 });
    expect(canRedo(history)).toBe(true);

    // Undo place -> no props, tile still painted
    history = undoMap(history);
    expect(history.present.objects).toHaveLength(0);
    expect(getTile(history.present, 'ground', 1, 2)).toBe(3);

    // Undo paint -> initial state
    history = undoMap(history);
    expect(getTile(history.present, 'ground', 1, 2)).toBe(0);
    expect(canUndo(history)).toBe(false);

    // Redo steps forward again
    history = redoMap(history);
    expect(getTile(history.present, 'ground', 1, 2)).toBe(3);
    history = redoMap(history);
    expect(history.present.objects).toHaveLength(1);
    expect(history.present.objects[0]).toMatchObject({ x: 64, y: 64 });

    // New edit clears redo stack
    const branch = eraseTile(history.present, 'ground', 1, 2);
    history = commitMapChange(history, branch);
    expect(getTile(history.present, 'ground', 1, 2)).toBe(0);
    expect(canRedo(history)).toBe(false);
  });

  it('opens and round-trips starter.tmj without dropping collision, tilesets, or existing objects', () => {
    const starterPath = resolve(__dirname, '../../../public/assets/maps/starter.tmj');
    const rawStarter = JSON.parse(readFileSync(starterPath, 'utf-8')) as TiledMapJson;

    const doc = parseMapJson(rawStarter, 'starter');
    const withProp = placeObject(doc, { assetId: 'flower', x: 64, y: 64 });
    const serialized = serializeMapJson(withProp);
    const parsedEngine = parseTiledMap(serialized);

    expect(parsedEngine.width).toBe(rawStarter.width);
    expect(parsedEngine.height).toBe(rawStarter.height);
    expect(parsedEngine.spawn.name).toBe('spawn');
    expect(parsedEngine.landmarks.map((l) => l.id)).toEqual([
      'forest_clearing',
      'lakeside_dock',
      'cozy_pub',
    ]);
    expect(parsedEngine.doors.length).toBeGreaterThan(0);
    expect(parsedEngine.props).toHaveLength(1);
    expect(parsedEngine.props![0]).toMatchObject({
      assetId: 'flower',
      x: 64,
      y: 64,
    });
  });
});

describe('mapModel collisions, biomes, spawn, emitters', () => {
  // "Collision paint toggles cells in the collision layer (test)."
  it('collision paint toggles cells in the collision layer', () => {
    let doc = createMap({ id: 't', width: 4, height: 4 });
    doc = toggleCollision(doc, 1, 2);
    expect(getTile(doc, 'collision', 1, 2)).toBe(1);
    expect(parseTiledMap(serializeMapJson(doc)).collision[2 * 4 + 1]).toBe(1);
    doc = toggleCollision(doc, 1, 2);
    expect(getTile(doc, 'collision', 1, 2)).toBe(0);
    expect(toggleCollision(doc, 9, 9)).toBe(doc);
  });

  // "A biome rectangle serializes as biome_trigger with the biome property and parses back."
  it('biome rectangle serializes as biome_trigger and parses back', () => {
    let doc = createMap({ id: 't', width: 10, height: 10 });
    doc = addBiomeTrigger(doc, 'meadow', 32, 64, 96, 64);
    const id = doc.objects[0].id;
    doc = resizeBiomeTrigger(doc, id, 128, 32);
    const json = JSON.parse(serializeMapString(doc)) as TiledMapJson;
    const raw = json.layers.find((l) => l.type === 'objectgroup')!.objects![0];
    expect(raw.type).toBe('biome_trigger');
    expect(raw.properties).toContainEqual(expect.objectContaining({ name: 'biome', value: 'meadow' }));
    const parsed = parseTiledMap(json);
    expect(parsed.biomeTriggers).toEqual([
      expect.objectContaining({ biome: 'meadow', x: 32, y: 64, width: 128, height: 32 }),
    ]);
    expect(deleteBiomeTrigger(doc, id).objects).toHaveLength(0);
  });

  // "Emitter objects serialize and parse with overrides."
  it('emitter objects serialize and parse with overrides', () => {
    let doc = createMap({ id: 't', width: 10, height: 10 });
    doc = addEmitter(doc, 'record_player', 64, 64, { radius: 200, volume: 0.5 });
    doc = setEmitterOverrides(doc, doc.objects[0].id, { volume: 0.25 });
    const json = JSON.parse(serializeMapString(doc)) as TiledMapJson;
    const parsed = parseTiledMap(json);
    expect(parsed.emitters).toEqual([
      expect.objectContaining({ assetId: 'record_player', radius: 200, volume: 0.25 }),
    ]);
  });

  // "Map with an unreachable landmark reports it via the pure validator (test)."
  // "Saved maps load in the game (parse test using the produced JSON)."
  it('reports unreachable landmarks and the saved JSON parses in the game parser', () => {
    let doc = createMap({ id: 't', width: 8, height: 4 });
    doc = setSpawn(doc, 0, 0);
    doc = setSpawn(doc, 32, 32);
    expect(doc.objects.filter((o) => o.type === 'spawn')).toHaveLength(1);
    doc = addLandmark(doc, 'near', 64, 32, 'Near', 40);
    doc = addLandmark(doc, 'far', 224, 32, 'Far', 40);
    doc = addDoor(doc, 'a', 'b', 0, 96);
    expect(findUnreachableLandmarks(doc)).toEqual([]);
    for (let y = 0; y < 4; y++) doc = toggleCollision(doc, 4, y);
    expect(findUnreachableLandmarks(doc)).toEqual(['far']);

    const parsed = parseTiledMap(JSON.parse(serializeMapString(doc)) as TiledMapJson);
    expect(parsed.spawn).toEqual(expect.objectContaining({ tileX: 1, tileY: 1 }));
    expect(parsed.landmarks.map((l) => l.id)).toEqual(['near', 'far']);
    expect(parsed.doors[0]).toEqual(expect.objectContaining({ doorId: 'a', targetDoorId: 'b' }));
  });
});

describe('drawCollisionOverlay', () => {
  it('marks only the solid cells, at their tile positions', () => {
    const fillRect = vi.fn();
    const ctx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      fillRect,
      strokeRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    };
    const doc = {
      width: 3,
      tileWidth: 32,
      tileHeight: 32,
      layers: { collision: [0, 0, 0, 0, 1, 0] },
    } as unknown as MapDocument;

    drawCollisionOverlay(ctx, doc);

    expect(fillRect.mock.calls).toEqual([[32, 32, 32, 32]]);
  });
});

describe('parseMapText', () => {
  const layer = (data: number[]) => ({ name: 'ground', type: 'tilelayer', data });
  const map = (data: number[]) => JSON.stringify({ width: 2, height: 1, layers: [layer(data)] });

  it('loads valid edited TMJ', () => {
    const result = parseMapText(map([1, 2]), 'starter');
    expect(result.ok && result.doc.layers.ground).toEqual([1, 2]);
  });

  it('rejects broken JSON and wrong layer sizes', () => {
    expect(parseMapText('{', 'starter').ok).toBe(false);
    expect(parseMapText(map([1]), 'starter').ok).toBe(false);
  });
});

describe('formatAssetList', () => {
  it('lists every asset with its GID and usual layer, in GID order', () => {
    const size = { w: 32, h: 32 };
    const list = formatAssetList([
      { id: 'lamp', name: 'Lamp', category: 'prop', size },
      { id: 'grass_0', name: 'Grass', category: 'terrain_tile', gid: 1, size },
    ]);

    expect(list).toContain('| 1 | grass_0 | Grass | terrain_tile | 32×32 | ground |  |');
    expect(list).toContain('| - | lamp | Lamp | prop | 32×32 | entities |  |');
    expect(list.indexOf('grass_0')).toBeLessThan(list.indexOf('lamp'));
  });
});
