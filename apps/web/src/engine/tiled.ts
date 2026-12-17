import type { CollisionBounds } from '@lofi/shared';
import { stepPixelSprites, type PixelSprite } from './art/pixelTextures';
import { behaviorOf, type AssetDef, type AssetLightKind, type PixelsVisual } from '@lofi/shared';
import { hash3 } from './art/pix';
import { BlurFilter, Container, Sprite, Graphics } from 'pixi.js';
import type { BiomeId, EmitterKind } from '@lofi/shared';
import { EMITTER_KINDS, TILE_SIZE, MAP_WIDTH_TILES, MAP_HEIGHT_TILES } from '@lofi/shared';
import {
  channelForEmitterKind,
  DEFAULT_EMITTER_FALLOFF,
  DEFAULT_EMITTER_MAX_PAN,
  DEFAULT_EMITTER_RADIUS,
  type EmitterChannel,
} from '../audio/emitters';
import type { WorldLayers } from './layers';
import { assetLoader, type AssetLoader } from './assets/AssetLoader';
import { GID } from './starterMapData';
import {
  SWAY_FRAMES,
  SWAY_FRAME_MS,
  swayFrameAt,
  treeLook,
  windAt,
  type TreeLook,
  type TreeVariant,
  type WindLevel,
} from './trees/treeArt';
import { COVERED_ALPHA, TRUNK_COVERED_ALPHA, fadeToward, hides, type Cover } from './occlusion';
import { getTreeTextures, type TreeTextureSet } from './trees/treeTextures';
import { WorldArt, isMossyLanternPost, type TileLayerName } from './worldArt';
import { drawContactShadow, SHADOW_TINT } from './shadow';
import {
  computeLampActivation,
  shouldLampBeLit,
  type CanopyAnchor,
  type ChimneyAnchor,
  type MistAnchor,
  type ShadowStyle,
  type WaterTileAnchor,
} from './ambientFx';
import type { DayNightState } from './dayNight';
import type { ProjectedSilhouette, SilhouetteCaster } from './castShadows';
import { WaterGrid, type TileCoord, type WaterReflector } from './waterFx';
import { WaterSurfaceLayer, type WaterUpdateContext } from './waterLayer';
import { setWaterSurface } from '../systems/waterSurface';
import { GroundFxLayer, type GroundFxUpdateContext } from './groundLayer';
import { DEFAULT_WIND_PROFILE, evaluateWind, type WindProfile } from './wind';
import { foliageHeaviness, heavyFoliageTint, heavySwayFactor } from './storm';
import { art } from './art/artTextures';
import { COTTAGE_EAVE, COTTAGE_H, COTTAGE_WINDOWS } from './art/house';
import { applyAssetCollision, trunkSize } from '../systems/assetCollision';

// -------------------------------------------------------------
// Pure parse types and step (No Pixi dependencies)
// -------------------------------------------------------------

/** Chimney top of the cottage's pixel art (prop/cottage/asset.json), where its smoke starts. */
const COTTAGE_SMOKE = { x: 165, y: 31 } as const;

export interface TiledRawProperty {
  name: string;
  type?: string;
  value: string | number | boolean;
}

export interface TiledRawObject {
  id: number;
  name: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  visible?: boolean;
  properties?: TiledRawProperty[];
}

export type TiledObject = TiledRawObject;

export interface TiledRawLayer {
  id?: number;
  name: string;
  type: 'tilelayer' | 'objectgroup';
  data?: number[];
  objects?: TiledRawObject[];
  width?: number;
  height?: number;
  visible?: boolean;
  opacity?: number;
  x?: number;
  y?: number;
}

export interface TiledMapJson {
  compressionlevel?: number;
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  infinite?: boolean;
  orientation?: string;
  renderorder?: string;
  tiledversion?: string;
  version?: string;
  type?: string;
  layers: TiledRawLayer[];
  tilesets?: any[];
}

export interface ParsedSpawn {
  id: number;
  name: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
}

export interface ParsedSeat {
  id: number;
  name: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  seatKind: string;
}

export interface ParsedLandmark {
  id: string;
  label: string;
  radius: number;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
}

export interface ParsedBiomeTrigger {
  id: number;
  name: string;
  biome: BiomeId;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ParsedCampfire {
  id: number;
  name: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  radius?: number;
  falloff?: number;
  volume?: number;
  pan?: number;
  src?: string;
}

export interface ParsedEmitter {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tileX: number;
  tileY: number;
  kind: EmitterKind;
  channel: EmitterChannel;
  src?: string;
  assetId?: string;
  radius: number;
  falloff: number;
  volume: number;
  pan: number;
  liveliness?: number;
}

export interface ParsedProp {
  id: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tileX: number;
  tileY: number;
  assetId: string;
  src?: string;
  radius?: number;
  falloff?: number;
  volume?: number;
  pan?: number;
}

export interface ParsedDoor {
  id: number;
  name: string;
  doorId: string;
  targetDoorId: string;
  targetMap?: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
}

export interface ParsedCameraFocus {
  id: number;
  name: string;
  biome: BiomeId;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
}

export interface ParsedTiledMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  // Tile layers
  ground: number[];
  decor: number[];
  entities: number[];
  canopy: number[];
  collision: number[]; // 0 = non-solid, >0 = solid
  paintedCollision?: number[];
  /** Solid rectangles from assets, in map pixels. */
  boxes?: CollisionBounds[];
  /** Per tile, the shore of a water tile; see `CollisionMap.water`. */
  water?: number[];
  /** Per tile walking speed; see `CollisionMap.pace`. */
  pace?: number[];
  // Objects
  spawn: ParsedSpawn;
  seats: ParsedSeat[];
  landmarks: ParsedLandmark[];
  biomeTriggers: ParsedBiomeTrigger[];
  campfires: ParsedCampfire[];
  emitters?: ParsedEmitter[];
  props?: ParsedProp[];
  doors: ParsedDoor[];
  cameraFoci: ParsedCameraFocus[];
}

function getPropValue(
  props: TiledRawProperty[] | undefined,
  name: string
): any {
  if (!props) return undefined;
  const prop = props.find((p) => p.name === name);
  return prop ? prop.value : undefined;
}

/**
 * Validates raw parsed JSON before feeding it into `parseTiledMap`.
 * Returns `{ ok: true, value }` or `{ ok: false, error }` without throwing.
 */
export function validateTiledMapJson(
  raw: unknown
): { ok: true; value: TiledMapJson } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Map payload must be a JSON object' };
  }

  const obj = raw as Record<string, unknown>;
  if (typeof obj.width !== 'number' || !Number.isInteger(obj.width) || obj.width <= 0) {
    return { ok: false, error: 'Map "width" must be a positive integer' };
  }
  if (typeof obj.height !== 'number' || !Number.isInteger(obj.height) || obj.height <= 0) {
    return { ok: false, error: 'Map "height" must be a positive integer' };
  }
  if (
    obj.tilewidth !== undefined &&
    (typeof obj.tilewidth !== 'number' || !Number.isFinite(obj.tilewidth) || obj.tilewidth <= 0)
  ) {
    return { ok: false, error: 'Map "tilewidth" must be a positive number' };
  }
  if (
    obj.tileheight !== undefined &&
    (typeof obj.tileheight !== 'number' || !Number.isFinite(obj.tileheight) || obj.tileheight <= 0)
  ) {
    return { ok: false, error: 'Map "tileheight" must be a positive number' };
  }
  if (!Array.isArray(obj.layers) || obj.layers.length === 0) {
    return { ok: false, error: 'Map "layers" must be a non-empty array' };
  }

  const expectedCells = obj.width * obj.height;
  for (let i = 0; i < obj.layers.length; i++) {
    const layer = obj.layers[i];
    if (typeof layer !== 'object' || layer === null || Array.isArray(layer)) {
      return { ok: false, error: `Layer at index ${i} must be an object` };
    }
    const l = layer as Record<string, unknown>;
    if (typeof l.name !== 'string') {
      return { ok: false, error: `Layer at index ${i} must have a string "name"` };
    }
    if (l.type === 'tilelayer') {
      if (!Array.isArray(l.data) || l.data.length !== expectedCells) {
        return {
          ok: false,
          error: `Tile layer "${l.name}" data must be an array of length ${expectedCells}`,
        };
      }
      for (let j = 0; j < l.data.length; j++) {
        if (typeof l.data[j] !== 'number' || !Number.isFinite(l.data[j])) {
          return {
            ok: false,
            error: `Tile layer "${l.name}" contains non-numeric gid at index ${j}`,
          };
        }
      }
    } else if (l.type === 'objectgroup') {
      if (l.objects !== undefined) {
        if (!Array.isArray(l.objects)) {
          return { ok: false, error: `Object layer "${l.name}" objects must be an array` };
        }
        for (let j = 0; j < l.objects.length; j++) {
          const item = l.objects[j];
          if (typeof item !== 'object' || item === null || Array.isArray(item)) {
            return { ok: false, error: `Object at ${l.name}[${j}] must be an object` };
          }
          const rec = item as Record<string, unknown>;
          if (
            typeof rec.x !== 'number' ||
            !Number.isFinite(rec.x) ||
            typeof rec.y !== 'number' ||
            !Number.isFinite(rec.y)
          ) {
            return { ok: false, error: `Object at ${l.name}[${j}] must have numeric x and y` };
          }
        }
      }
    } else {
      return {
        ok: false,
        error: `Layer "${l.name}" has unsupported type "${String(l.type)}"`,
      };
    }
  }

  return { ok: true, value: raw as TiledMapJson };
}

/**
 * Pure parse step: converts raw Tiled JSON into structured ParsedTiledMap.
 */
export function parseTiledMap(raw: TiledMapJson): ParsedTiledMap {
  const width = raw.width;
  const height = raw.height;
  const tileWidth = raw.tilewidth || TILE_SIZE;
  const tileHeight = raw.tileheight || TILE_SIZE;

  const findTileLayer = (name: string): number[] => {
    const layer = raw.layers.find(
      (l) => l.name === name && l.type === 'tilelayer'
    );
    if (!layer || !layer.data) {
      return new Array<number>(width * height).fill(0);
    }
    return layer.data;
  };

  const ground = findTileLayer('ground');
  const decor = findTileLayer('decor');
  const entities = findTileLayer('entities');
  const canopy = findTileLayer('canopy');
  const collision = findTileLayer('collision');

  const objectLayer = raw.layers.find(
    (l) => l.name === 'objects' && l.type === 'objectgroup'
  );
  const rawObjects = objectLayer?.objects || [];

  let spawn: ParsedSpawn | null = null;
  const seats: ParsedSeat[] = [];
  const landmarks: ParsedLandmark[] = [];
  const biomeTriggers: ParsedBiomeTrigger[] = [];
  const campfires: ParsedCampfire[] = [];
  const emitters: ParsedEmitter[] = [];
  const props: ParsedProp[] = [];
  const doors: ParsedDoor[] = [];
  const cameraFoci: ParsedCameraFocus[] = [];

  for (const obj of rawObjects) {
    const type = (obj.type || obj.class || '').toLowerCase();
    const x = obj.x;
    const y = obj.y;
    const tileX = Math.floor(x / tileWidth);
    const tileY = Math.floor(y / tileHeight);

    if (type === 'spawn') {
      spawn = {
        id: obj.id,
        name: obj.name,
        x,
        y,
        tileX,
        tileY,
      };
    } else if (type === 'seat') {
      const seatKind = String(getPropValue(obj.properties, 'seatKind') || 'log');
      seats.push({
        id: obj.id,
        name: obj.name,
        x,
        y,
        tileX,
        tileY,
        seatKind,
      });
    } else if (type === 'landmark') {
      const id = String(getPropValue(obj.properties, 'id') || obj.name);
      const label = String(getPropValue(obj.properties, 'label') || id);
      const radius = Number(getPropValue(obj.properties, 'radius') || TILE_SIZE * 3);
      landmarks.push({
        id,
        label,
        radius,
        x,
        y,
        tileX,
        tileY,
      });
    } else if (type === 'biome_trigger') {
      const biome = String(
        getPropValue(obj.properties, 'biome') || 'forest'
      ) as BiomeId;
      biomeTriggers.push({
        id: obj.id,
        name: obj.name,
        biome,
        x: obj.x,
        y: obj.y,
        width: obj.width || tileWidth,
        height: obj.height || tileHeight,
      });
    } else if (type === 'campfire') {
      const rawRadius = getPropValue(obj.properties, 'radius');
      const rawFalloff = getPropValue(obj.properties, 'falloff');
      const rawVolume = getPropValue(obj.properties, 'volume');
      const rawPan = getPropValue(obj.properties, 'pan');
      const rawSrc = getPropValue(obj.properties, 'src');
      campfires.push({
        id: obj.id,
        name: obj.name,
        x,
        y,
        tileX,
        tileY,
        ...(typeof rawRadius === 'number' && Number.isFinite(rawRadius) && rawRadius > 0
          ? { radius: rawRadius }
          : {}),
        ...(typeof rawFalloff === 'number' && Number.isFinite(rawFalloff) && rawFalloff >= 0
          ? { falloff: rawFalloff }
          : {}),
        ...(typeof rawVolume === 'number' && Number.isFinite(rawVolume)
          ? { volume: Math.max(0, Math.min(1, rawVolume)) }
          : {}),
        ...(typeof rawPan === 'number' && Number.isFinite(rawPan)
          ? { pan: Math.max(0, Math.min(1, rawPan)) }
          : {}),
        ...(typeof rawSrc === 'string' && rawSrc.length > 0 ? { src: rawSrc } : {}),
      });
    } else if (type === 'emitter') {
      const rawKind = getPropValue(obj.properties, 'kind');
      const kind: EmitterKind =
        typeof rawKind === 'string' &&
        (EMITTER_KINDS as readonly string[]).includes(rawKind)
          ? (rawKind as EmitterKind)
          : 'loop';

      const rawChannel = getPropValue(obj.properties, 'channel');
      const channel: EmitterChannel =
        rawChannel === 'environment' || rawChannel === 'npcs'
          ? rawChannel
          : channelForEmitterKind(kind);

      const rawSrc = getPropValue(obj.properties, 'src');
      const rawAssetId = getPropValue(obj.properties, 'assetId');
      const rawRadius = Number(getPropValue(obj.properties, 'radius'));
      const rawFalloff = Number(getPropValue(obj.properties, 'falloff'));
      const rawVolume = Number(getPropValue(obj.properties, 'volume'));
      const rawPan = Number(getPropValue(obj.properties, 'pan'));
      const rawLiveliness = getPropValue(obj.properties, 'liveliness');

      emitters.push({
        id: obj.id,
        name: obj.name,
        x,
        y,
        width: obj.width !== undefined ? obj.width : tileWidth,
        height: obj.height !== undefined ? obj.height : tileHeight,
        tileX,
        tileY,
        kind,
        channel,
        ...(typeof rawSrc === 'string' && rawSrc.length > 0 ? { src: rawSrc } : {}),
        ...(typeof rawAssetId === 'string' && rawAssetId.length > 0
          ? { assetId: rawAssetId }
          : {}),
        radius:
          Number.isFinite(rawRadius) && rawRadius > 0
            ? rawRadius
            : DEFAULT_EMITTER_RADIUS,
        falloff:
          Number.isFinite(rawFalloff) && rawFalloff >= 0
            ? rawFalloff
            : DEFAULT_EMITTER_FALLOFF,
        volume: Number.isFinite(rawVolume)
          ? Math.max(0, Math.min(1, rawVolume))
          : 1,
        pan: Number.isFinite(rawPan)
          ? Math.max(0, Math.min(1, rawPan))
          : DEFAULT_EMITTER_MAX_PAN,
        ...(typeof rawLiveliness === 'number' && Number.isFinite(rawLiveliness)
          ? { liveliness: Math.max(0, Math.min(1, rawLiveliness)) }
          : {}),
      });
    } else if (type === 'prop' || type === 'asset') {
      const rawAssetId = getPropValue(obj.properties, 'assetId');
      if (typeof rawAssetId === 'string' && rawAssetId.length > 0) {
        const rawSrc = getPropValue(obj.properties, 'src');
        const rawRadius = getPropValue(obj.properties, 'radius');
        const rawFalloff = getPropValue(obj.properties, 'falloff');
        const rawVolume = getPropValue(obj.properties, 'volume');
        const rawPan = getPropValue(obj.properties, 'pan');
        props.push({
          id: obj.id,
          name: obj.name,
          x,
          y,
          width: obj.width !== undefined ? obj.width : tileWidth,
          height: obj.height !== undefined ? obj.height : tileHeight,
          tileX,
          tileY,
          assetId: rawAssetId,
          ...(typeof rawSrc === 'string' && rawSrc.length > 0 ? { src: rawSrc } : {}),
          ...(typeof rawRadius === 'number' && Number.isFinite(rawRadius) && rawRadius > 0
            ? { radius: rawRadius }
            : {}),
          ...(typeof rawFalloff === 'number' && Number.isFinite(rawFalloff) && rawFalloff >= 0
            ? { falloff: rawFalloff }
            : {}),
          ...(typeof rawVolume === 'number' && Number.isFinite(rawVolume)
            ? { volume: Math.max(0, Math.min(1, rawVolume)) }
            : {}),
          ...(typeof rawPan === 'number' && Number.isFinite(rawPan)
            ? { pan: Math.max(0, Math.min(1, rawPan)) }
            : {}),
        });
      }
    } else if (type === 'door') {
      const doorId = String(
        getPropValue(obj.properties, 'doorId') || obj.name || obj.id
      );
      const targetDoorId = String(
        getPropValue(obj.properties, 'targetDoorId') || ''
      );
      const rawTargetMap = getPropValue(obj.properties, 'targetMap');
      const targetMap =
        typeof rawTargetMap === 'string' && rawTargetMap.length > 0
          ? rawTargetMap
          : undefined;
      doors.push({
        id: obj.id,
        name: obj.name,
        doorId,
        targetDoorId,
        ...(targetMap ? { targetMap } : {}),
        x,
        y,
        tileX,
        tileY,
      });
    } else if (type === 'camera_focus') {
      const biome = String(
        getPropValue(obj.properties, 'biome') || 'forest'
      ) as BiomeId;
      cameraFoci.push({
        id: obj.id,
        name: obj.name,
        biome,
        x,
        y,
        tileX,
        tileY,
      });
    }
  }

  if (!spawn) {
    // Default fallback spawn if missing
    spawn = {
      id: 0,
      name: 'spawn',
      x: 0,
      y: 0,
      tileX: 0,
      tileY: 0,
    };
  }

  return {
    width,
    height,
    tileWidth,
    tileHeight,
    ground,
    decor,
    entities,
    canopy,
    collision,
    spawn,
    seats,
    landmarks,
    biomeTriggers,
    campfires,
    emitters,
    props,
    doors,
    cameraFoci,
  };
}

/**
 * Pure BFS reachability validator over non-solid tiles starting from spawn.
 * If connectDoors is true, door pairs provide bidirectional edges between door tiles.
 */
export function bfsReachableLandmarks(
  map: ParsedTiledMap,
  connectDoors = true
): Set<string> {
  const reached = new Set<string>();
  const visited = new Set<string>();
  const queue: Array<[number, number]> = [];

  const key = (x: number, y: number) => `${x},${y}`;

  // Start at spawn tile
  queue.push([map.spawn.tileX, map.spawn.tileY]);
  visited.add(key(map.spawn.tileX, map.spawn.tileY));

  // Map door locations for fast lookup
  const doorByTile = new Map<string, ParsedDoor>();
  const doorById = new Map<string, ParsedDoor>();
  for (const door of map.doors) {
    doorByTile.set(key(door.tileX, door.tileY), door);
    doorById.set(door.doorId, door);
    doorById.set(door.name, door);
    doorById.set(String(door.id), door);
  }

  while (queue.length > 0) {
    const [cx, cy] = queue.shift()!;
    const curPx = cx * map.tileWidth + map.tileWidth / 2;
    const curPy = cy * map.tileHeight + map.tileHeight / 2;

    // Check if any landmark was reached
    for (const landmark of map.landmarks) {
      const lCenterPx = landmark.x + map.tileWidth / 2;
      const lCenterPy = landmark.y + map.tileHeight / 2;
      const dx = curPx - lCenterPx;
      const dy = curPy - lCenterPy;
      const dist = Math.hypot(dx, dy);
      if (dist <= landmark.radius) {
        reached.add(landmark.id);
      }
    }

    // Door teleport edge
    if (connectDoors) {
      const doorHere = doorByTile.get(key(cx, cy));
      if (doorHere && doorHere.targetDoorId) {
        const partner = doorById.get(doorHere.targetDoorId);
        if (partner) {
          const pk = key(partner.tileX, partner.tileY);
          if (!visited.has(pk)) {
            visited.add(pk);
            queue.push([partner.tileX, partner.tileY]);
          }
        }
      }
    }

    // 4-way adjacent steps
    const neighbors: Array<[number, number]> = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];

    for (const [nx, ny] of neighbors) {
      if (nx >= 0 && nx < map.width && ny >= 0 && ny < map.height) {
        const nk = key(nx, ny);
        if (!visited.has(nk)) {
          const isSolid = map.collision[ny * map.width + nx] > 0;
          if (!isSolid) {
            visited.add(nk);
            queue.push([nx, ny]);
          }
        }
      }
    }
  }

  return reached;
}

// -------------------------------------------------------------
// Render step (PixiJS integration)
// -------------------------------------------------------------

/** A tree on the map: a trunk in the entity layer and, if the map has canopy above it, a swaying crown over everything. */
export interface TreeInstance {
  tileX: number;
  tileY: number;
  look: TreeLook;
  trunk: Sprite;
  canopy: Sprite | null;
  baseCanopyX: number;
  phaseAcc: number;
  textures: TreeTextureSet;
  /** The sway frame and wind level currently shown. */
  frame: number;
  wind: WindLevel;
}

export interface MapLightSource {
  kind: AssetLightKind;
  x: number;
  y: number;
  radius: number;
  color?: string;
  intensity?: number;
  spillX?: number;
  spillY?: number;
  flicker?: number;
  shadowWeight?: number;
  /** Stable seed tying this light's dusk switch-on to its parent sprite. */
  duskSeed?: number;
}

/** Convert an asset definition's local `lights` into world-space MapLightSources for a placed sprite. */
export function lightsForSprite(
  sprite: { x: number; y: number },
  def: AssetDef | undefined,
  duskSeed?: number
): MapLightSource[] {
  if (!def?.lights?.length) return [];
  return def.lights.map((l) => {
    const lx = sprite.x + l.x;
    const ly = sprite.y + l.y;
    const hasSpill = l.spillDx !== undefined || l.spillDy !== undefined;
    return {
      kind: l.kind,
      x: lx,
      y: ly,
      radius: l.radius,
      color: l.color,
      intensity: l.intensity,
      spillX: hasSpill ? lx + (l.spillDx ?? 0) : undefined,
      spillY: hasSpill ? ly + (l.spillDy ?? 0) : undefined,
      flicker: l.flicker,
      shadowWeight: l.shadowWeight,
      duskSeed,
    };
  });
}

/** Build a SilhouetteCaster for a placed sprite if its AssetDef has `castsShadow: true`. */
export function casterForSprite(
  sprite: Sprite,
  def: AssetDef | undefined,
  fallbackCasts = false,
  tileSize = TILE_SIZE
): SilhouetteCaster<Sprite> | null {
  const shouldCast = def ? Boolean(def.castsShadow) : fallbackCasts;
  if (!shouldCast) return null;
  const w = sprite.width || sprite.texture?.width || tileSize;
  const h = sprite.height || sprite.texture?.height || tileSize;
  // Seats store baseY at the seat cushion for Y-sorting while their legs touch the ground near the bottom of the sprite
  const rawFootY = typeof (sprite as any).footY === 'number' ? (sprite as any).footY : sprite.y + h;
  const footY = def?.category === 'seat' ? Math.max(rawFootY, sprite.y + h - 3) : rawFootY;
  const anchorY = Math.max(0.5, Math.min(1, (footY - sprite.y) / Math.max(1, h)));
  const rawW = sprite.texture?.width || w;
  const rawH = sprite.texture?.height || h;
  const kind: SilhouetteCaster<Sprite>['kind'] =
    def && behaviorOf(def) === 'proc:cottage'
      ? 'building'
      : def?.category === 'tree'
        ? 'tree'
        : 'prop';
  return {
    source: sprite,
    footX: sprite.x + w * 0.5,
    footY,
    anchorX: 0.5,
    anchorY,
    baseScaleX: w / Math.max(1, rawW),
    baseScaleY: h / Math.max(1, rawH),
    kind,
  };
}

export interface TiledMapRenderer {
  waterSprites: Sprite[];
  /** Which frame of the water loop is showing. */
  readonly currentWaterFrame: number;
  trees: TreeInstance[];
  propSprites: Sprite[];
  lights: MapLightSource[];
  shadowCasters: SilhouetteCaster<Sprite>[];
  canopyAnchors: CanopyAnchor[];
  waterTiles: WaterTileAnchor[];
  mistAnchors: MistAnchor[];
  chimneys: ChimneyAnchor[];
  waterReflectionContainer: Container;
  waterNpcContainer: Container;
  waterReflectors: WaterReflector<Sprite>[];
  update(nowMs?: number, windProfile?: WindProfile, isInterior?: boolean, soak?: number): void;
  /** Shake whatever foliage stands on a tile. */
  rustle(tileX: number, tileY: number, nowMs?: number): void;
  stand(tile: { x: number; y: number } | null, nowMs?: number): void;
  /** Where your character's feet are: whatever hides them there turns see-through. */
  setViewer(at: { x: number; y: number } | null): void;
  /** Shift and soften static ground contact shadows for time of day and weather. */
  setShadowStyle(style: ShadowStyle): void;
  /** Update live sprite-silhouette cast shadows from the sun and nearby point/fire lights. */
  updateCastShadows(shadows: readonly ProjectedSilhouette<Sprite>[]): void;
  /** Swap daytime unlit / dusk-lit sprite textures on street lamps & cottages in sync with Atmosphere. */
  updateDuskSprites(dayNight: DayNightState, isInterior: boolean, nowMs?: number, fireVitality?: number): void;
  /** Step lively water: rippled sprite reflections, bridge shadow/eddies, floating leaves, rain ripples, sparkles & fish. */
  updateWater(ctx: Omit<WaterUpdateContext, 'reflectors'> & { dynamicReflectors?: readonly WaterReflector<Sprite>[] }): void;
  /** Step ground-life FX: surface footsteps/footprints, falling canopy leaves & meadow dandelion seeds. */
  updateGroundFx(ctx: GroundFxUpdateContext): void;
}

type ShadowSpec = { rx: number; ry: number; y: number; dx?: number };

/** Contact shadows by tile: radii, the centre's height within the tile, and how far right of the tile's middle. */
const SHADOWS: Partial<Record<number, ShadowSpec>> = {
  [GID.TREE_TRUNK]: { rx: 18, ry: 6, y: 25 },
  [GID.LOG_SEAT]: { rx: 14, ry: 5, y: 26 },
  [GID.STOOL]: { rx: 12, ry: 4, y: 28 },
  [GID.BENCH]: { rx: 15, ry: 4, y: 28 },
  [GID.CAMPFIRE]: { rx: 17, ry: 8, y: 24 },
  [GID.LANTERN_POST]: { rx: 10, ry: 4, y: 29 },
  [GID.BUSH]: { rx: 13, ry: 4, y: 29 },
  [GID.BUSH_MEDIUM]: { rx: 19, ry: 5, y: 29 },
  [GID.BUSH_LARGE]: { rx: 29, ry: 7, y: 28, dx: 16 },
  [GID.BOULDER_SMALL]: { rx: 12, ry: 4, y: 29 },
  [GID.BOULDER_MEDIUM]: { rx: 17, ry: 5, y: 29 },
  [GID.BOULDER_LARGE]: { rx: 33, ry: 8, y: 28, dx: 16 },
};

const SHADOWS_BY_ASSET_ID: Partial<Record<string, ShadowSpec>> = {
  tree_trunk: { rx: 18, ry: 6, y: 25 },
  log_seat: { rx: 14, ry: 5, y: 26 },
  stool: { rx: 12, ry: 4, y: 28 },
  bench: { rx: 15, ry: 4, y: 28 },
  campfire: { rx: 17, ry: 8, y: 24 },
  lantern_post: { rx: 10, ry: 4, y: 29 },
  bush: { rx: 13, ry: 4, y: 29 },
  bush_medium: { rx: 19, ry: 5, y: 29 },
  bush_large: { rx: 29, ry: 7, y: 28, dx: 16 },
  boulder_small: { rx: 12, ry: 4, y: 29 },
  boulder_medium: { rx: 17, ry: 5, y: 29 },
  boulder_large: { rx: 33, ry: 8, y: 28, dx: 16 },
};

/** Each kind of tree shades as wide a patch of ground as its crown suggests. */
const TREE_SHADOWS: Record<TreeVariant, ShadowSpec> = {
  oak: { rx: 61, ry: 18, y: 19 },
  pine: { rx: 40, ry: 13, y: 19 },
  willow: { rx: 58, ry: 18, y: 19 },
  birch: { rx: 27, ry: 10, y: 19 },
  cedar: { rx: 53, ry: 16, y: 19 },
};

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/** A sprite as something that can hide a character, read from the picture it is showing now. */
function coverOf(s: Sprite): Cover {
  const w = s.width, h = s.height;
  const source = s.texture.source;
  const pixels = source?.resource as unknown;
  return {
    left: s.x - s.anchor.x * w,
    top: s.y - s.anchor.y * h,
    w,
    h,
    // what has no sort row is overhead, like a tree's crown
    footY: (s as Sprite & { footY?: number }).footY ?? null,
    solidAt(x, y) {
      if (!ArrayBuffer.isView(pixels)) return true;
      const px = Math.floor((x / w) * source.width), py = Math.floor((y / h) * source.height);
      return (pixels as Uint8Array)[(py * source.width + px) * 4 + 3]! > 0;
    },
  };
}

export function renderTiledMap(
  map: ParsedTiledMap,
  layers: WorldLayers,
  loader: AssetLoader = assetLoader
): TiledMapRenderer {
  const reducedMotion = prefersReducedMotion();
  // detail that sits on the ground (shorelines, path fringes, tufts) goes in the decor layer, above the ground tiles
  const worldArt = new WorldArt(map, layers.groundDecorLayer, reducedMotion);
  applyAssetCollision(map, (gid) => loader.getAssetDefByGid(gid));
  const trees: TreeInstance[] = [];
  const treeAt = new Map<string, TreeInstance>();
  const lights: MapLightSource[] = [];
  const shadowCasters: SilhouetteCaster<Sprite>[] = [];
  const canopyAnchors: CanopyAnchor[] = [];
  const waterTiles: WaterTileAnchor[] = [];
  const mistAnchors: MistAnchor[] = [];
  const chimneys: ChimneyAnchor[] = [];
  const duskSprites: Array<{ sprite: Sprite; kind: 'lantern_post' | 'cottage'; seed: number; lit: boolean; mossy: boolean }> = [];
  const lanternSprites = new Set<Sprite>();
  // Legacy no-catalog fallback only (when catalog AssetDefs are loaded, def.castsShadow is authoritative)
  const LEGACY_NON_CASTING_GIDS = new Set<number>([
    GID.CAMPFIRE, GID.TALL_GRASS, GID.FLOWER, GID.RUG, GID.DOOR, GID.STEPPING_STONE,
    GID.GRASS_0, GID.GRASS_1, GID.WATER_0, GID.WATER_1, GID.DIRT_PATH, GID.SAND_PATH, GID.PIER_PLANKS, GID.WOODEN_FLOOR,
  ]);
  const recordSilhouetteCaster = (
    sprite: Sprite,
    def: AssetDef | undefined,
    gid: number
  ) => {
    const caster = casterForSprite(sprite, def, !LEGACY_NON_CASTING_GIDS.has(gid), map.tileWidth);
    if (!caster) return;
    if (!def && gid === GID.COTTAGE) caster.kind = 'building';
    shadowCasters.push(caster);
  };
  const recordAssetLights = (sprite: Sprite, def: AssetDef | undefined, duskSeed?: number) => {
    lights.push(...lightsForSprite(sprite, def, duskSeed));
    if (def?.id === 'cottage') {
      const seed = duskSeed ?? (Math.round(sprite.x) * 31 + Math.round(sprite.y));
      chimneys.push({
        x: sprite.x + COTTAGE_SMOKE.x,
        y: sprite.y + COTTAGE_SMOKE.y,
        seed,
      });
      duskSprites.push({ sprite, kind: 'cottage', seed, lit: true, mossy: false });
    } else if (def?.id === 'lantern_post') {
      const seed = duskSeed ?? (Math.round(sprite.x) * 31 + Math.round(sprite.y));
      const tx = Math.floor((sprite.x + map.tileWidth * 0.5) / map.tileWidth);
      const ty = Math.floor((sprite.y + def.size.h - 1) / map.tileHeight);
      duskSprites.push({ sprite, kind: 'lantern_post', seed, lit: true, mossy: isMossyLanternPost(map, tx, ty) });
      lanternSprites.add(sprite);
    }
  };
  // Legacy fallbacks used only when no catalog AssetDef is present
  const recordLegacyCottageLights = (sprite: Sprite, x: number, y: number) => {
    const seed = y * map.width + x;
    const originX = x * map.tileWidth - COTTAGE_EAVE;
    const originY = (y + 1) * map.tileHeight - COTTAGE_H;
    for (const win of COTTAGE_WINDOWS) {
      const wx = originX + win.x + win.w / 2;
      const wy = originY + win.y + win.h / 2 - win.lean / 2;
      lights.push({
        kind: 'window',
        x: wx,
        y: wy,
        radius: 38,
        spillX: wx + win.spillDx,
        spillY: wy + win.spillDy,
        flicker: 0.2,
        duskSeed: seed,
      });
    }
    chimneys.push({
      x: originX + COTTAGE_SMOKE.x,
      y: originY + COTTAGE_SMOKE.y,
      seed,
    });
    duskSprites.push({ sprite, kind: 'cottage', seed, lit: true, mossy: false });
  };
  const recordLegacyWindowBeam = (x: number, y: number) => {
    lights.push({
      kind: 'beam',
      x: x * map.tileWidth + map.tileWidth / 2,
      y: (y + 1) * map.tileHeight - 16,
      radius: 48,
      intensity: 1,
    });
  };
  const coveredAlphaOf = new Map<Sprite, number>();
  // without a catalog, trees (crowns and trunks) are what can be seen through
  const mark = (sprite: Sprite, def: AssetDef | undefined, fallback = false, coveredAlpha = COVERED_ALPHA) => {
    if (def ? def.translucent : fallback) coveredAlphaOf.set(sprite, coveredAlpha);
  };

  const placeTreeTrunk = (
    x: number,
    y: number,
    targetContainer: import('pixi.js').Container
  ) => {
    const look = treeLook(x, y);
    const textures = getTreeTextures(look.variant, look.shape);
    const trunk = new Sprite(textures.trunk);
    trunk.anchor.set(0.5, 1);
    const ground = (y + 1) * map.tileHeight;
    trunk.position.set(x * map.tileWidth + map.tileWidth / 2, ground);
    const def = loader.getAssetDefByGid(map.entities[y * map.width + x]!);
    const baseY = def?.variants?.[look.variant]?.baseY;
    const height = def && trunkSize(def, look)?.h;
    const footY = baseY !== undefined && height ? ground - height + baseY : ground;
    (trunk as any).footY = footY;
    trunk.zIndex = Math.round(footY);
    targetContainer.addChild(trunk);
    mark(trunk, def, true, TRUNK_COVERED_ALPHA);
    const tree: TreeInstance = {
      tileX: x,
      tileY: y,
      look,
      trunk,
      canopy: null,
      baseCanopyX: trunk.x,
      phaseAcc: look.phase,
      textures,
      frame: 0,
      wind: 0,
    };
    trees.push(tree);
    treeAt.set(`${x},${y}`, tree);
    if (def ? def.castsShadow : true) {
      const trunkH = Math.max(1, trunk.height || trunk.texture.height || map.tileHeight);
      const trunkAnchorY = Math.max(0.5, Math.min(1, 1 - (ground - footY) / trunkH));
      shadowCasters.push({
        source: trunk,
        footX: trunk.x,
        footY,
        anchorX: 0.5,
        anchorY: trunkAnchorY,
        kind: 'tree',
      });
    }
  };

  const placeTreeCanopy = (
    x: number,
    y: number,
    targetContainer: import('pixi.js').Container
  ): boolean => {
    const tree = treeAt.get(`${x},${y + 1}`);
    if (!tree) return false;
    const { canopySize, canopy } = tree.textures;
    const sprite = new Sprite(canopy[0][tree.look.phase % canopy[0].length]);
    // the canopy is drawn in the trunk's own frame: its ground row sits on the bottom of the trunk's tile
    sprite.anchor.set(0.5, canopySize.ground / canopySize.h);
    // (x, y) is the canopy tile, one above the trunk
    const baseCanopyX = x * map.tileWidth + map.tileWidth / 2;
    sprite.position.set(baseCanopyX, (y + 2) * map.tileHeight);
    targetContainer.addChild(sprite);
    const canopyDef = loader.getAssetDefByGid(map.canopy[y * map.width + x]!);
    mark(sprite, canopyDef, true, COVERED_ALPHA);
    tree.canopy = sprite;
    tree.baseCanopyX = baseCanopyX;
    if (canopyDef ? canopyDef.castsShadow : true) {
      shadowCasters.push({
        source: sprite,
        footX: sprite.x,
        footY: sprite.y,
        anchorX: 0.5,
        anchorY: canopySize.ground / canopySize.h,
        kind: 'tree',
      });
    }
    canopyAnchors.push({
      x: sprite.x,
      y: sprite.y - canopySize.h * 0.46,
      crownRx: canopySize.w * 0.34,
      crownRy: canopySize.h * 0.34,
      seed: (y + 1) * map.width + x + 1,
    });
    return true;
  };

  const pixelSprites: PixelSprite[] = [];
  const addPixelSprite = (sprite: Sprite, def: AssetDef, x: number, y: number) => {
    const frames = (def.visual as PixelsVisual).frames?.length ?? 1;
    if (frames < 2) return;
    const phase = Math.floor(hash3(x, y, 91) * frames);
    pixelSprites.push({ sprite, def, phase });
  };

  const renderLayer = (
    data: number[],
    targetContainer: import('pixi.js').Container,
    layerName: TileLayerName | 'canopy',
    isEntityLayer = false,
    isCanopyLayer = false
  ) => {
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const gid = data[y * map.width + x];
        if (gid <= 0) continue;

        // 1. Catalog path: resolve tile/prop through catalog AssetDef by GID
        const def = loader.getAssetDefByGid(gid);
        if (def) {
          if (
            isEntityLayer &&
            behaviorOf(def) === 'proc:tree_trunk'
          ) {
            placeTreeTrunk(x, y, targetContainer);
            continue;
          }
          if (
            isCanopyLayer &&
            behaviorOf(def) === 'proc:tree_canopy'
          ) {
            if (placeTreeCanopy(x, y, targetContainer)) continue;
          }

          const drawn = layerName !== 'canopy' && worldArt.tileFromDef(layerName, def, x, y, targetContainer);
          if (drawn) {
            mark(drawn, def);
            recordAssetLights(drawn, def, y * map.width + x);
            if (isEntityLayer) recordSilhouetteCaster(drawn, def, gid);
            continue;
          }

          const texture = loader.getAssetTextureSync(def.id);
          const sprite = new Sprite(texture);
          sprite.x = x * map.tileWidth;
          // Wide pixel art is centred over its tile
          if (def.visual.kind === 'pixels' && !def.visual.behavior) {
            sprite.x += (map.tileWidth - def.size.w) / 2;
            addPixelSprite(sprite, def, x, y);
          }
          sprite.y = (y + 1) * map.tileHeight - def.size.h;
          sprite.width = def.size.w;
          sprite.height = def.size.h;

          if (isEntityLayer) {
            const footY = (y + 1) * map.tileHeight - (def.size.h - def.baseY);
            (sprite as any).footY = footY;
            sprite.zIndex = Math.round(footY);
          }

          if (def.visual.kind === 'png') {
            void loader.getTexture(def.id).then((loadedTex) => {
              sprite.texture = loadedTex;
            });
          }

          targetContainer.addChild(sprite);
          mark(sprite, def);
          recordAssetLights(sprite, def, y * map.width + x);
          if (isEntityLayer) recordSilhouetteCaster(sprite, def, gid);
          continue;
        }

        // 2. Legacy path (when catalog is absent or does not define this GID)
        // Trees: the trunk tile becomes a generated trunk, and the canopy tile above it a swaying crown
        if (isEntityLayer && gid === GID.TREE_TRUNK) {
          placeTreeTrunk(x, y, targetContainer);
          continue;
        }
        if (isCanopyLayer && gid === GID.TREE_CANOPY) {
          if (placeTreeCanopy(x, y, targetContainer)) continue;
        }

        // Everything else the generated art knows how to draw
        const legacyDrawn = layerName !== 'canopy' && worldArt.tile(layerName, gid, x, y, targetContainer);
        if (legacyDrawn) {
          if (isEntityLayer && gid === GID.COTTAGE) recordLegacyCottageLights(legacyDrawn, x, y);
          if (isEntityLayer && gid === GID.LANTERN_POST) {
            duskSprites.push({ sprite: legacyDrawn, kind: 'lantern_post', seed: y * map.width + x, lit: true, mossy: isMossyLanternPost(map, x, y) });
            lanternSprites.add(legacyDrawn);
          }
          if (isEntityLayer && gid === GID.WALL_WOOD_WINDOW) recordLegacyWindowBeam(x, y);
          if (isEntityLayer) recordSilhouetteCaster(legacyDrawn, undefined, gid);
          continue;
        }

        // Tile GIDs 1-indexed to placeholders
        const texture = loader.getTileTextureSync(gid - 1);
        const sprite = new Sprite(texture);
        sprite.x = x * map.tileWidth;
        sprite.y = y * map.tileHeight;
        sprite.width = map.tileWidth;
        sprite.height = map.tileHeight;

        if (isEntityLayer) {
          const footY = (y + 1) * map.tileHeight;
          (sprite as any).footY = footY;
          sprite.zIndex = Math.round(footY);
        }

        targetContainer.addChild(sprite);
      }
    }
  };

  // Render tile layers in order:
  // 1. ground -> groundLayer
  renderLayer(map.ground, layers.groundLayer, 'ground');

  // 2. decor -> groundDecorLayer
  renderLayer(map.decor, layers.groundDecorLayer, 'decor');
  worldArt.scatterTufts(layers.groundDecorLayer);

  // 3. entities -> entityLayer (sortable by zIndex = Math.round(footY))
  renderLayer(map.entities, layers.entityLayer, 'entities', true);

  // 4. canopy -> canopyLayer
  renderLayer(map.canopy, layers.canopyLayer, 'canopy', false, true);

  // 5. props -> entityLayer (positioned freely and Y-sorted by baseY)
  const propSprites: Sprite[] = [];
  for (const prop of map.props ?? []) {
    const def = loader.getAssetDef(prop.assetId);
    const propW = prop.width > 0 ? prop.width : map.tileWidth;
    const propH = prop.height > 0 ? prop.height : map.tileHeight;
    const w = def?.size.w ?? propW;
    const h = def?.size.h ?? propH;
    const baseY = def?.baseY ?? h;

    const texture = loader.getAssetTextureSync(prop.assetId);
    const sprite = new Sprite(texture);
    sprite.label = `prop_${prop.assetId}_${prop.id}`;
    sprite.x = prop.x;
    sprite.y = prop.y + propH - h;
    sprite.width = w;
    sprite.height = h;
    if (def?.visual.kind === 'pixels') addPixelSprite(sprite, def, prop.id, 0);

    const footY = sprite.y + baseY;
    (sprite as any).footY = footY;
    sprite.zIndex = Math.round(footY);

    if (def?.visual.kind === 'png') {
      void loader.getTexture(def.id).then((loadedTex) => {
        if (!sprite.destroyed) {
          sprite.texture = loadedTex;
        }
      });
    }

    layers.entityLayer.addChild(sprite);
    mark(sprite, def);
    recordAssetLights(sprite, def);
    recordSilhouetteCaster(sprite, def, def?.gid ?? 0);
    propSprites.push(sprite);
  }
  layers.entityLayer.sortChildren();

  // Collect water tiles, bridge/pier tiles, and riverbank/clearing anchors (for mist & lively water)
  const isWaterGid = (g: number) => {
    if (g === GID.WATER_0 || g === GID.WATER_1) return true;
    const d = loader.getAssetDefByGid(g);
    return d?.id === 'water_0' || d?.id === 'water_1';
  };
  const isPierGid = (g: number) => {
    if (g === GID.PIER_PLANKS) return true;
    const d = loader.getAssetDefByGid(g);
    return d?.id === 'pier_planks';
  };
  const pierTiles: TileCoord[] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const g = map.ground[idx] ?? 0;
      const cx = x * map.tileWidth + map.tileWidth / 2;
      const cy = y * map.tileHeight + map.tileHeight / 2;
      if (isWaterGid(g)) {
        waterTiles.push({ x: cx, y: cy, seed: idx });
        // Place riverbank mist anchors along shore-adjacent water tiles spaced ~3 tiles apart
        const touchesLand =
          (x > 0 && !isWaterGid(map.ground[idx - 1] ?? 0)) ||
          (x + 1 < map.width && !isWaterGid(map.ground[idx + 1] ?? 0));
        if (touchesLand && y % 3 === 0) {
          mistAnchors.push({ x: cx, y: cy, seed: idx });
        }
      } else if (isPierGid(g)) {
        pierTiles.push({ x, y });
      } else if (x % 8 === 2 && y % 6 === 3 && (g === GID.GRASS_0 || g === GID.GRASS_1)) {
        // Sparse clearing mist ribbons for Dawn morning haze
        mistAnchors.push({ x: cx, y: cy, seed: idx + 9000 });
      }
    }
  }

  // Strictly water-masked surface layer (fish, rippled sprite reflections, bridge shadow/eddies, leaves, rain ripples, sparkles)
  setWaterSurface(map);
  const waterGrid = new WaterGrid(waterTiles, pierTiles, map.width, map.height, map.tileWidth);
  const waterReflectors: WaterReflector<Sprite>[] = shadowCasters
    .filter((c) =>
      waterGrid.hasWaterNear(
        c.footX,
        c.footY,
        c.kind === 'tree' || c.kind === 'building' ? 96 : 48,
        c.kind === 'tree' || c.kind === 'building' ? 140 : 96
      )
    )
    .map((c) => ({
      ...c,
      kind: lanternSprites.has(c.source) ? 'lantern' : c.kind,
    }));
  const waterLayer = new WaterSurfaceLayer(layers.groundDecorLayer, waterGrid);
  const groundFxLayer = new GroundFxLayer(layers.groundDecorLayer, layers.entityLayer, map, canopyAnchors, reducedMotion);
  const waterReflectionContainer = waterLayer.lightShimmerContainer;
  const waterNpcContainer = waterLayer.fishNpcContainer;

  // Sprite-silhouette cast shadows sit right under contactShadows (so contactShadows stays top of groundDecorLayer).
  // Crisp 1:1 nearest-neighbor pixel-art silhouette shadows (no screen-space blur filter).
  const castShadows = new Container();
  castShadows.label = 'castShadows';
  castShadows.visible = false;
  const castShadowPool: Sprite[] = [];
  layers.groundDecorLayer.addChild(castShadows);

  // Added last so shadows lie over path fringes and tufts, under everything that stands
  const shadows = new Graphics();
  shadows.label = 'contactShadows';
  map.entities.forEach((gid, i) => {
    const def = loader.getAssetDefByGid(gid);
    const tree = treeAt.get(`${i % map.width},${Math.floor(i / map.width)}`);
    const spec = tree ? TREE_SHADOWS[tree.look.variant] : def ? SHADOWS_BY_ASSET_ID[def.id] : SHADOWS[gid];
    if (!spec) return;
    const x = (i % map.width) * map.tileWidth + map.tileWidth / 2 + (spec.dx ?? 0);
    const y = Math.floor(i / map.width) * map.tileHeight + spec.y;
    drawContactShadow(shadows, x, y, spec.rx, spec.ry);
  });
  for (const prop of map.props ?? []) {
    const spec = SHADOWS_BY_ASSET_ID[prop.assetId];
    if (!spec) continue;
    const def = loader.getAssetDef(prop.assetId);
    const propW = prop.width > 0 ? prop.width : map.tileWidth;
    const propH = prop.height > 0 ? prop.height : map.tileHeight;
    const w = def?.size.w ?? propW;
    const h = def?.size.h ?? propH;
    const spriteY = prop.y + propH - h;
    const shadowX = prop.x + w / 2;
    const shadowY = spriteY + h - (map.tileHeight - spec.y);
    drawContactShadow(shadows, shadowX, shadowY, spec.rx, spec.ry);
  }
  layers.groundDecorLayer.addChild(shadows);

  // The sprites of assets marked translucent
  const fading = [...layers.entityLayer.children, ...layers.canopyLayer.children].filter(
    (c): c is Sprite => c instanceof Sprite && coveredAlphaOf.has(c)
  );
  let viewer: { x: number; y: number } | null = null;
  let fadedAt: number | null = null;
  let lastTreeMs: number | null = null;
  const stepFades = (nowMs: number) => {
    const elapsed = fadedAt === null ? 0 : nowMs - fadedAt;
    fadedAt = nowMs;
    for (const sprite of fading) {
      const covered = !!viewer && hides(coverOf(sprite), viewer.x, viewer.y);
      if (covered || sprite.alpha < 1) {
        sprite.alpha = fadeToward(sprite.alpha, covered, elapsed, coveredAlphaOf.get(sprite));
      }
    }
  };

  return {
    waterSprites: worldArt.waterSprites,
    get currentWaterFrame() {
      return worldArt.currentWaterFrame;
    },
    trees,
    propSprites,
    lights,
    shadowCasters,
    canopyAnchors,
    waterTiles,
    mistAnchors,
    chimneys,
    waterReflectionContainer,
    waterNpcContainer,
    waterReflectors,
    updateWater(ctx: Omit<WaterUpdateContext, 'reflectors'> & { dynamicReflectors?: readonly WaterReflector<Sprite>[] }) {
      const reflectors =
        ctx.dynamicReflectors && ctx.dynamicReflectors.length > 0
          ? [...waterReflectors, ...ctx.dynamicReflectors]
          : waterReflectors;
      waterLayer.update({ ...ctx, reflectors });
    },
    updateGroundFx(ctx: GroundFxUpdateContext) {
      groundFxLayer.update(ctx);
    },
    updateDuskSprites(dayNight: DayNightState, isInterior: boolean, nowMs = Date.now(), fireVitality = 1) {
      worldArt.updateFires(dayNight, isInterior, nowMs, fireVitality);
      for (const item of duskSprites) {
        if (item.sprite.destroyed) continue;
        const act = computeLampActivation(dayNight, item.seed, isInterior, nowMs);
        const shouldBeLit = shouldLampBeLit(act, item.lit);
        if (shouldBeLit !== item.lit) {
          item.lit = shouldBeLit;
          item.sprite.texture =
            item.kind === 'lantern_post' ? art.lanternPost(shouldBeLit, item.mossy) : art.cottage(shouldBeLit);
        }
      }
    },
    rustle(tileX: number, tileY: number, nowMs = Date.now()) {
      worldArt.rustle(tileX, tileY, nowMs);
    },
    stand(tile: { x: number; y: number } | null, nowMs = Date.now()) {
      worldArt.stand(tile, nowMs);
    },
    setViewer(at: { x: number; y: number } | null) {
      viewer = at;
    },
    setShadowStyle(style: ShadowStyle) {
      shadows.position.set(style.offsetX, style.offsetY);
      shadows.alpha = style.alpha;
    },
    updateCastShadows(projected: readonly ProjectedSilhouette<Sprite>[]) {
      castShadows.visible = projected.length > 0;
      for (let i = 0; i < projected.length; i++) {
        const s = projected[i]!;
        let sp = castShadowPool[i];
        if (!sp) {
          sp = new Sprite(s.source.texture);
          sp.label = 'castShadow';
          sp.tint = SHADOW_TINT;
          castShadows.addChild(sp);
          castShadowPool.push(sp);
        } else if (sp.texture !== s.source.texture) {
          sp.texture = s.source.texture;
        }
        sp.visible = true;
        sp.anchor.set(s.anchorX, s.anchorY);
        sp.position.set(Math.round(s.x), Math.round(s.y));
        sp.scale.set(s.scaleX, s.scaleY);
        sp.skew.set(s.skewX, 0);
        sp.alpha = s.alpha;
      }
      for (let i = projected.length; i < castShadowPool.length; i++) {
        castShadowPool[i]!.visible = false;
      }
    },
    update(nowMs = Date.now(), windProfile: WindProfile = DEFAULT_WIND_PROFILE, isInterior = false, soak = 0) {
      const rawDt = lastTreeMs === null ? 0 : nowMs - lastTreeMs;
      lastTreeMs = nowMs;
      const validDt = rawDt > 0 && rawDt <= 2000;
      const tw = map.tileWidth || TILE_SIZE;
      // wet leaves hang heavy: they sway slower and look darker and cooler
      const heavy = isInterior || reducedMotion ? 0 : foliageHeaviness(soak);
      const leafTint = heavyFoliageTint(heavy);
      const swayFactor = heavySwayFactor(heavy);

      // Trees sway on wall-clock time: occasional gusts sweep west to east, bending crowns & accelerating leaf flutter
      for (const tree of trees) {
        if (!tree.canopy) continue;
        if (reducedMotion || isInterior) {
          const stillFrame = tree.look.phase % SWAY_FRAMES;
          if (stillFrame !== tree.frame || tree.wind !== 0) {
            tree.frame = stillFrame;
            tree.wind = 0;
            tree.canopy.texture = tree.textures.canopy[0][stillFrame];
          }
          tree.canopy.x = tree.baseCanopyX;
          continue;
        }

        const w = evaluateWind(nowMs, tree.tileX * tw, windProfile, false);
        const wind: WindLevel = w.level;
        const frameMs = (wind === 2 ? 98 : wind === 1 ? 112 : SWAY_FRAME_MS) * swayFactor;
        if (tree.canopy.tint !== leafTint) tree.canopy.tint = leafTint;
        if (validDt) {
          tree.phaseAcc = (tree.phaseAcc + rawDt / frameMs) % SWAY_FRAMES;
        } else {
          tree.phaseAcc = swayFrameAt(nowMs, tree.look.phase);
        }
        const frame = Math.floor(tree.phaseAcc) % SWAY_FRAMES;
        if (frame !== tree.frame || wind !== tree.wind) {
          tree.frame = frame;
          tree.wind = wind;
          tree.canopy.texture = tree.textures.canopy[wind][frame];
        }
        // Subtle, non-jittery 1px crown lean only at the soft crest of a gust (no sine oscillation)
        tree.canopy.x = tree.baseCanopyX + (wind === 2 ? 1 : 0);
      }

      stepFades(nowMs);

      // Water, foam, fire, flowers, bushes and grass: all on wall-clock time
      worldArt.update(nowMs, windProfile, isInterior, soak);
      if (!reducedMotion) stepPixelSprites(pixelSprites, nowMs);

      // Update entity layer z-indices
      for (const child of layers.entityLayer.children) {
        const footY = (child as any).footY;
        if (typeof footY === 'number') {
          child.zIndex = Math.round(footY);
        }
      }
      layers.entityLayer.sortChildren();
    },
  };
}
