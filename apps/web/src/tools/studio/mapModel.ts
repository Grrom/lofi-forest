import { TILE_SIZE, type AssetDef } from '@lofi/shared';
import { bfsReachableLandmarks, parseTiledMap, validateTiledMapJson } from '../../engine/tiled';
import type {
  TiledMapJson,
  TiledRawLayer,
  TiledRawObject,
  TiledRawProperty,
} from '../../engine/tiled';

export type MapTileLayerId = 'ground' | 'decor' | 'entities' | 'canopy';

/** Any tile layer in the document, including the non-visual collision layer. */
export type MapAnyLayerId = MapTileLayerId | 'collision';

export const MAP_TILE_LAYERS: readonly MapTileLayerId[] = [
  'ground',
  'decor',
  'entities',
  'canopy',
] as const;

export const DEFAULT_MAP_WIDTH = 20;
export const DEFAULT_MAP_HEIGHT = 12;
export const MAX_HISTORY_ENTRIES = 100;

export interface MapObject {
  id: number;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible?: boolean;
  assetId?: string;
  properties?: TiledRawProperty[];
}

export interface MapDocument {
  id: string;
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  layers: {
    ground: number[];
    decor: number[];
    entities: number[];
    canopy: number[];
    collision: number[];
  };
  objects: MapObject[];
  extraLayers?: TiledRawLayer[];
  tilesets?: unknown[];
}

export interface CreateMapOptions {
  id?: string;
  width?: number;
  height?: number;
  tileWidth?: number;
  tileHeight?: number;
  defaultGroundGid?: number;
}

export interface PlaceObjectInput {
  assetId: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  name?: string;
  type?: string;
}

export interface MapHistory {
  past: MapDocument[];
  present: MapDocument;
  future: MapDocument[];
}

const KNOWN_LAYER_NAMES = new Set([
  'ground',
  'decor',
  'entities',
  'canopy',
  'collision',
  'objects',
]);

function normalizeTileData(data: number[] | undefined, length: number, fill = 0): number[] {
  const out = new Array<number>(length).fill(fill);
  if (!Array.isArray(data)) return out;
  const count = Math.min(length, data.length);
  for (let i = 0; i < count; i++) {
    const v = data[i];
    out[i] = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  }
  return out;
}

function cloneProperties(props: TiledRawProperty[] | undefined): TiledRawProperty[] | undefined {
  if (!Array.isArray(props) || props.length === 0) return undefined;
  return props.map((p) => ({ ...p }));
}

function withAssetIdProperty(
  props: TiledRawProperty[] | undefined,
  assetId: string | undefined
): TiledRawProperty[] | undefined {
  const cloned = cloneProperties(props) ?? [];
  if (!assetId) {
    return cloned.length > 0 ? cloned : undefined;
  }
  const idx = cloned.findIndex((p) => p.name === 'assetId');
  const entry: TiledRawProperty = { name: 'assetId', type: 'string', value: assetId };
  if (idx >= 0) {
    cloned[idx] = entry;
  } else {
    cloned.push(entry);
  }
  return cloned;
}

/** Create an empty pure MapDocument (no Pixi dependencies). */
export function createMap(options: CreateMapOptions = {}): MapDocument {
  const id = options.id?.trim() || 'untitled';
  const width = Math.max(1, Math.floor(options.width ?? DEFAULT_MAP_WIDTH));
  const height = Math.max(1, Math.floor(options.height ?? DEFAULT_MAP_HEIGHT));
  const tileWidth = Math.max(1, Math.floor(options.tileWidth ?? TILE_SIZE));
  const tileHeight = Math.max(1, Math.floor(options.tileHeight ?? TILE_SIZE));
  const total = width * height;
  const groundFill = Math.max(0, Math.floor(options.defaultGroundGid ?? 0));

  return {
    id,
    width,
    height,
    tileWidth,
    tileHeight,
    layers: {
      ground: new Array<number>(total).fill(groundFill),
      decor: new Array<number>(total).fill(0),
      entities: new Array<number>(total).fill(0),
      canopy: new Array<number>(total).fill(0),
      collision: new Array<number>(total).fill(0),
    },
    objects: [],
    tilesets: [],
  };
}

/** Read a tile GID on `layer` at `(x, y)`, returning 0 when out of bounds. */
export function getTile(
  doc: MapDocument,
  layer: MapAnyLayerId,
  x: number,
  y: number
): number {
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return 0;
  return doc.layers[layer][y * doc.width + x] ?? 0;
}

/** Paint a tile `gid` onto `(layer, x, y)`. Returns `doc` unchanged if no-op or out of bounds. */
export function paintTile(
  doc: MapDocument,
  layer: MapAnyLayerId,
  x: number,
  y: number,
  gid: number
): MapDocument {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return doc;
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return doc;
  if (!Number.isInteger(gid) || gid < 0) return doc;

  const idx = y * doc.width + x;
  const prev = doc.layers[layer][idx];
  if (prev === gid) return doc;

  const nextLayer = doc.layers[layer].slice();
  nextLayer[idx] = gid;
  return {
    ...doc,
    layers: {
      ...doc.layers,
      [layer]: nextLayer,
    },
  };
}

/** Erase the tile on `(layer, x, y)` by setting its GID to 0. */
export function eraseTile(
  doc: MapDocument,
  layer: MapAnyLayerId,
  x: number,
  y: number
): MapDocument {
  return paintTile(doc, layer, x, y, 0);
}

/** Compute the next unique object ID within `doc`. */
export function nextObjectId(doc: MapDocument): number {
  let maxId = 0;
  for (const obj of doc.objects) {
    if (obj.id > maxId) maxId = obj.id;
  }
  return maxId + 1;
}

/** Place a new object (default `type: 'prop'`) with an `assetId` and position `(x, y)`. */
export function placeObject(doc: MapDocument, input: PlaceObjectInput): MapDocument {
  const id = nextObjectId(doc);
  const type = input.type?.trim() || 'prop';
  const name = input.name?.trim() || input.assetId;
  const width = input.width !== undefined ? input.width : doc.tileWidth;
  const height = input.height !== undefined ? input.height : doc.tileHeight;

  const obj: MapObject = {
    id,
    name,
    type,
    x: input.x,
    y: input.y,
    width,
    height,
    visible: true,
    assetId: input.assetId,
    properties: [{ name: 'assetId', type: 'string', value: input.assetId }],
  };

  return {
    ...doc,
    objects: [...doc.objects, obj],
  };
}

/** Move an existing object by `objectId` to `(x, y)`. */
export function moveObject(
  doc: MapDocument,
  objectId: number,
  x: number,
  y: number
): MapDocument {
  const idx = doc.objects.findIndex((o) => o.id === objectId);
  if (idx < 0) return doc;
  const current = doc.objects[idx];
  if (current.x === x && current.y === y) return doc;

  const nextObjects = doc.objects.slice();
  nextObjects[idx] = { ...current, x, y };
  return {
    ...doc,
    objects: nextObjects,
  };
}

/** Delete an existing object by `objectId`. */
export function deleteObject(doc: MapDocument, objectId: number): MapDocument {
  const idx = doc.objects.findIndex((o) => o.id === objectId);
  if (idx < 0) return doc;

  return {
    ...doc,
    objects: doc.objects.filter((o) => o.id !== objectId),
  };
}

/** Find the top-most placed prop object under pixel coordinates `(px, py)`. */
export function findObjectAt(
  doc: MapDocument,
  px: number,
  py: number,
  filterType: string | null = 'prop'
): MapObject | undefined {
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const obj = doc.objects[i];
    if (filterType && obj.type.toLowerCase() !== filterType.toLowerCase()) continue;
    const w = obj.width > 0 ? obj.width : doc.tileWidth;
    const h = obj.height > 0 ? obj.height : doc.tileHeight;
    if (px >= obj.x && px <= obj.x + w && py >= obj.y && py <= obj.y + h) {
      return obj;
    }
  }
  return undefined;
}

// -------------------------------------------------------------
// Collision, biome areas, spawn, landmarks, doors, emitters
// -------------------------------------------------------------

/** Set a collision cell solid (`true`) or open (`false`). No-op when out of bounds or unchanged. */
export function setCollision(
  doc: MapDocument,
  x: number,
  y: number,
  solid: boolean
): MapDocument {
  return paintTile(doc, 'collision', x, y, solid ? 1 : 0);
}

/** Mark every solid cell with a red box and a cross, so invisible collisions can be found. */
export function drawCollisionOverlay(
  ctx: Pick<
    CanvasRenderingContext2D,
    'fillStyle' | 'strokeStyle' | 'lineWidth' | 'fillRect' | 'strokeRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'
  >,
  doc: MapDocument
): void {
  const { width, tileWidth: tw, tileHeight: th } = doc;
  ctx.fillStyle = 'rgba(255, 60, 60, 0.35)';
  ctx.strokeStyle = 'rgba(255, 60, 60, 0.9)';
  ctx.lineWidth = 1;
  doc.layers.collision.forEach((solid, i) => {
    if (solid <= 0) return;
    const x = (i % width) * tw;
    const y = Math.floor(i / width) * th;
    ctx.fillRect(x, y, tw, th);
    ctx.strokeRect(x + 0.5, y + 0.5, tw - 1, th - 1);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + tw, y + th);
    ctx.moveTo(x + tw, y);
    ctx.lineTo(x, y + th);
    ctx.stroke();
  });
}

/** Toggle a collision cell between solid and open. */
export function toggleCollision(doc: MapDocument, x: number, y: number): MapDocument {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return doc;
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return doc;
  return setCollision(doc, x, y, getTile(doc, 'collision', x, y) === 0);
}

function upsertProperty(
  props: TiledRawProperty[] | undefined,
  entry: TiledRawProperty
): TiledRawProperty[] {
  const next = cloneProperties(props) ?? [];
  const idx = next.findIndex((p) => p.name === entry.name);
  if (idx >= 0) next[idx] = entry;
  else next.push(entry);
  return next;
}

function addTypedObject(
  doc: MapDocument,
  obj: Omit<MapObject, 'id'>
): MapDocument {
  return { ...doc, objects: [...doc.objects, { ...obj, id: nextObjectId(doc) }] };
}

/** Add a `biome_trigger` rectangle (pixel coords) carrying the `biome` property. */
export function addBiomeTrigger(
  doc: MapDocument,
  biome: string,
  x: number,
  y: number,
  width: number,
  height: number
): MapDocument {
  return addTypedObject(doc, {
    name: biome,
    type: 'biome_trigger',
    x,
    y,
    width: Math.max(doc.tileWidth, width),
    height: Math.max(doc.tileHeight, height),
    visible: true,
    properties: [{ name: 'biome', type: 'string', value: biome }],
  });
}

/** Resize a rectangle object (min one tile). */
export function resizeBiomeTrigger(
  doc: MapDocument,
  objectId: number,
  width: number,
  height: number
): MapDocument {
  const idx = doc.objects.findIndex((o) => o.id === objectId && o.type === 'biome_trigger');
  if (idx < 0) return doc;
  const w = Math.max(doc.tileWidth, width);
  const h = Math.max(doc.tileHeight, height);
  const cur = doc.objects[idx];
  if (cur.width === w && cur.height === h) return doc;
  const objects = doc.objects.slice();
  objects[idx] = { ...cur, width: w, height: h };
  return { ...doc, objects };
}

/** Change the biome id of an existing `biome_trigger`. */
export function setBiomeTriggerBiome(
  doc: MapDocument,
  objectId: number,
  biome: string
): MapDocument {
  const idx = doc.objects.findIndex((o) => o.id === objectId && o.type === 'biome_trigger');
  if (idx < 0) return doc;
  const objects = doc.objects.slice();
  objects[idx] = {
    ...doc.objects[idx],
    name: biome,
    properties: upsertProperty(doc.objects[idx].properties, {
      name: 'biome',
      type: 'string',
      value: biome,
    }),
  };
  return { ...doc, objects };
}

/** Delete a `biome_trigger` (alias of `deleteObject`, restricted to that type). */
export function deleteBiomeTrigger(doc: MapDocument, objectId: number): MapDocument {
  const obj = doc.objects.find((o) => o.id === objectId);
  return obj && obj.type === 'biome_trigger' ? deleteObject(doc, objectId) : doc;
}

/** Set the single spawn object, replacing any existing one. */
export function setSpawn(doc: MapDocument, x: number, y: number): MapDocument {
  const rest = doc.objects.filter((o) => o.type !== 'spawn');
  const withoutSpawn = { ...doc, objects: rest };
  return addTypedObject(withoutSpawn, {
    name: 'spawn',
    type: 'spawn',
    x,
    y,
    width: doc.tileWidth,
    height: doc.tileHeight,
    visible: true,
  });
}

/** Add a landmark object with `id`, `label` and `radius` properties. */
export function addLandmark(
  doc: MapDocument,
  landmarkId: string,
  x: number,
  y: number,
  label = landmarkId,
  radius = doc.tileWidth * 3
): MapDocument {
  return addTypedObject(doc, {
    name: landmarkId,
    type: 'landmark',
    x,
    y,
    width: doc.tileWidth,
    height: doc.tileHeight,
    visible: true,
    properties: [
      { name: 'id', type: 'string', value: landmarkId },
      { name: 'label', type: 'string', value: label },
      { name: 'radius', type: 'float', value: radius },
    ],
  });
}

/** Add a door object linking to `targetDoorId` (and optionally another map). */
export function addDoor(
  doc: MapDocument,
  doorId: string,
  targetDoorId: string,
  x: number,
  y: number,
  targetMap?: string
): MapDocument {
  const properties: TiledRawProperty[] = [
    { name: 'doorId', type: 'string', value: doorId },
    { name: 'targetDoorId', type: 'string', value: targetDoorId },
  ];
  if (targetMap) properties.push({ name: 'targetMap', type: 'string', value: targetMap });
  return addTypedObject(doc, {
    name: doorId,
    type: 'door',
    x,
    y,
    width: doc.tileWidth,
    height: doc.tileHeight,
    visible: true,
    properties,
  });
}

export interface EmitterOverrides {
  radius?: number;
  volume?: number;
}

/** Add an `emitter` object with `assetId` and optional radius/volume overrides. */
export function addEmitter(
  doc: MapDocument,
  assetId: string,
  x: number,
  y: number,
  overrides: EmitterOverrides = {}
): MapDocument {
  const properties: TiledRawProperty[] = [
    { name: 'assetId', type: 'string', value: assetId },
  ];
  if (overrides.radius !== undefined && Number.isFinite(overrides.radius)) {
    properties.push({ name: 'radius', type: 'float', value: overrides.radius });
  }
  if (overrides.volume !== undefined && Number.isFinite(overrides.volume)) {
    properties.push({ name: 'volume', type: 'float', value: overrides.volume });
  }
  return addTypedObject(doc, {
    name: assetId,
    type: 'emitter',
    x,
    y,
    width: doc.tileWidth,
    height: doc.tileHeight,
    visible: true,
    assetId,
    properties,
  });
}

/** Update radius/volume overrides on an existing emitter. */
export function setEmitterOverrides(
  doc: MapDocument,
  objectId: number,
  overrides: EmitterOverrides
): MapDocument {
  const idx = doc.objects.findIndex((o) => o.id === objectId && o.type === 'emitter');
  if (idx < 0) return doc;
  let props = doc.objects[idx].properties;
  if (overrides.radius !== undefined) {
    props = upsertProperty(props, { name: 'radius', type: 'float', value: overrides.radius });
  }
  if (overrides.volume !== undefined) {
    props = upsertProperty(props, { name: 'volume', type: 'float', value: overrides.volume });
  }
  const objects = doc.objects.slice();
  objects[idx] = { ...doc.objects[idx], properties: props };
  return { ...doc, objects };
}

/**
 * Pure validator: ids of landmarks not reachable from spawn over non-solid tiles
 * (doors connected). Uses the same parse + BFS as the game.
 */
export function findUnreachableLandmarks(doc: MapDocument): string[] {
  const parsed = parseTiledMap(serializeMapJson(doc));
  const reached = bfsReachableLandmarks(parsed, true);
  return parsed.landmarks.map((l) => l.id).filter((id) => !reached.has(id));
}

/** Serialize a `MapDocument` into Tiled `.tmj` JSON (`TiledMapJson`). */
export function serializeMapJson(doc: MapDocument): TiledMapJson {
  const makeTileLayer = (
    id: number,
    name: string,
    data: number[],
    visible = true
  ): TiledRawLayer => ({
    id,
    name,
    type: 'tilelayer',
    data: data.slice(),
    width: doc.width,
    height: doc.height,
    opacity: 1,
    visible,
    x: 0,
    y: 0,
  });

  const serializedObjects: TiledRawObject[] = doc.objects.map((obj) => {
    const properties = withAssetIdProperty(obj.properties, obj.assetId);
    return {
      id: obj.id,
      name: obj.name,
      type: obj.type,
      x: obj.x,
      y: obj.y,
      width: obj.width,
      height: obj.height,
      ...(obj.visible !== undefined ? { visible: obj.visible } : {}),
      ...(properties ? { properties } : {}),
    };
  });

  const layers: TiledRawLayer[] = [
    makeTileLayer(1, 'ground', doc.layers.ground, true),
    makeTileLayer(2, 'decor', doc.layers.decor, true),
    makeTileLayer(3, 'entities', doc.layers.entities, true),
    makeTileLayer(4, 'canopy', doc.layers.canopy, true),
    makeTileLayer(5, 'collision', doc.layers.collision, false),
    {
      id: 6,
      name: 'objects',
      type: 'objectgroup',
      objects: serializedObjects,
      opacity: 1,
      visible: true,
      x: 0,
      y: 0,
    },
    ...(doc.extraLayers ? doc.extraLayers.map((l) => ({ ...l })) : []),
  ];

  return {
    compressionlevel: -1,
    width: doc.width,
    height: doc.height,
    tilewidth: doc.tileWidth,
    tileheight: doc.tileHeight,
    infinite: false,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    version: '1.10',
    type: 'map',
    tilesets: doc.tilesets ? [...doc.tilesets] : [],
    layers,
  };
}

/** Serialize a `MapDocument` into formatted `.tmj` JSON text. */
export function serializeMapString(doc: MapDocument): string {
  return `${JSON.stringify(serializeMapJson(doc), null, 2)}\n`;
}

/** Parse a `TiledMapJson` (such as `starter.tmj` or `cabin.tmj`) into a `MapDocument`. */
export function parseMapJson(raw: TiledMapJson, id = 'untitled'): MapDocument {
  const width = Math.max(1, Math.floor(raw.width || DEFAULT_MAP_WIDTH));
  const height = Math.max(1, Math.floor(raw.height || DEFAULT_MAP_HEIGHT));
  const tileWidth = Math.max(1, Math.floor(raw.tilewidth || TILE_SIZE));
  const tileHeight = Math.max(1, Math.floor(raw.tileheight || TILE_SIZE));
  const total = width * height;

  const layersList = Array.isArray(raw.layers) ? raw.layers : [];

  const readTileLayer = (name: string): number[] => {
    const found = layersList.find((l) => l.name === name && l.type === 'tilelayer');
    return normalizeTileData(found?.data, total, 0);
  };

  const objectLayer = layersList.find(
    (l) => l.name === 'objects' && l.type === 'objectgroup'
  );
  const objects: MapObject[] = (objectLayer?.objects ?? []).map((obj) => {
    const assetProp = obj.properties?.find((p) => p.name === 'assetId');
    const assetId =
      assetProp && typeof assetProp.value === 'string' && assetProp.value.length > 0
        ? assetProp.value
        : undefined;
    const clonedProps = cloneProperties(obj.properties);

    return {
      id: obj.id,
      name: obj.name ?? '',
      type: (obj.type || obj.class || 'prop').toLowerCase(),
      x: obj.x,
      y: obj.y,
      width: obj.width !== undefined ? obj.width : tileWidth,
      height: obj.height !== undefined ? obj.height : tileHeight,
      ...(obj.visible !== undefined ? { visible: obj.visible } : {}),
      ...(assetId ? { assetId } : {}),
      ...(clonedProps ? { properties: clonedProps } : {}),
    };
  });

  const extraLayers = layersList.filter((l) => !KNOWN_LAYER_NAMES.has(l.name));

  return {
    id,
    width,
    height,
    tileWidth,
    tileHeight,
    layers: {
      ground: readTileLayer('ground'),
      decor: readTileLayer('decor'),
      entities: readTileLayer('entities'),
      canopy: readTileLayer('canopy'),
      collision: readTileLayer('collision'),
    },
    objects,
    ...(extraLayers.length > 0 ? { extraLayers } : {}),
    tilesets: Array.isArray(raw.tilesets) ? [...raw.tilesets] : [],
  };
}

/** Markdown table of the catalog's assets, to hand to a map-writing agent. */
export function formatAssetList(
  assets: ReadonlyArray<
    Pick<AssetDef, 'id' | 'name' | 'category' | 'gid' | 'size' | 'interaction'>
  >
): string {
  const layerFor = (a: { id: string; category: string }): string => {
    if (a.category === 'terrain_tile') return 'ground';
    if (a.category === 'decor') return 'decor';
    return a.id.includes('canopy') ? 'canopy' : 'entities';
  };
  const rows = [...assets]
    .sort((a, b) => (a.gid ?? Infinity) - (b.gid ?? Infinity) || a.id.localeCompare(b.id))
    .map(
      (a) =>
        `| ${a.gid ?? '-'} | ${a.id} | ${a.name} | ${a.category} | ${a.size.w}×${a.size.h} | ${layerFor(a)} | ${a.interaction?.sittable ? 'yes' : ''} |`
    );
  return [
    '# Available assets',
    '',
    'Use only these. "Layer" is the usual one. An asset with GID "-" cannot go in a tile layer: place it as a `prop` object with an `assetId` property.',
    '',
    '| GID | id | Name | Category | Size (px) | Layer | Seat |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

/** Parse hand-edited `.tmj` text, rejecting anything the game could not load. */
export function parseMapText(
  text: string,
  id: string
): { ok: true; doc: MapDocument } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${(err as Error).message}` };
  }
  const checked = validateTiledMapJson(raw);
  if (!checked.ok) return { ok: false, error: checked.error };
  return { ok: true, doc: parseMapJson(checked.value, id) };
}

/** Initialize undo/redo history for a map document. */
export function createMapHistory(initial: MapDocument): MapHistory {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

/** Commit a new `MapDocument` state onto history, clearing any redo stack. */
export function commitMapChange(history: MapHistory, next: MapDocument): MapHistory {
  if (next === history.present) return history;
  const past =
    history.past.length >= MAX_HISTORY_ENTRIES
      ? [...history.past.slice(history.past.length - MAX_HISTORY_ENTRIES + 1), history.present]
      : [...history.past, history.present];
  return {
    past,
    present: next,
    future: [],
  };
}

/** Commit a finished drag stroke from `beforeSnapshot` to `finalDoc` as one undo step. */
export function commitMapSnapshot(
  history: MapHistory,
  beforeSnapshot: MapDocument,
  finalDoc: MapDocument
): MapHistory {
  if (beforeSnapshot === finalDoc) return history;
  const past =
    history.past.length >= MAX_HISTORY_ENTRIES
      ? [...history.past.slice(history.past.length - MAX_HISTORY_ENTRIES + 1), beforeSnapshot]
      : [...history.past, beforeSnapshot];
  return {
    past,
    present: finalDoc,
    future: [],
  };
}

export function canUndo(history: MapHistory): boolean {
  return history.past.length > 0;
}

export function canRedo(history: MapHistory): boolean {
  return history.future.length > 0;
}

/** Step backwards in history, moving current state onto the redo stack. */
export function undoMap(history: MapHistory): MapHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

/** Step forwards in history, moving the next future state to present. */
export function redoMap(history: MapHistory): MapHistory {
  if (history.future.length === 0) return history;
  const [next, ...restFuture] = history.future;
  return {
    past: [...history.past, history.present],
    present: next,
    future: restFuture,
  };
}

/** Reset history with a newly opened or created document. */
export function resetMapHistory(doc: MapDocument): MapHistory {
  return createMapHistory(doc);
}
