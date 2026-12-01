import { Container, Graphics, Sprite } from 'pixi.js';
import type { ZoneId } from '@lofi/shared';
import { ART_PALETTE, TILE_SIZE } from '@lofi/shared';
import { updateEntityZIndexes, type WorldLayers } from './layers';
import { TREE_CLUMPS, ember, fallingLeaf, leafOffset } from './ambient';
import { drawContactShadow } from './shadow';
import { GID } from './tileIds';
import { assetLoader, type AssetLoader } from './assets/AssetLoader';

// -------------------------------------------------------------
// Pure parse types and step (No Pixi dependencies)
// -------------------------------------------------------------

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

export interface ParsedZoneTrigger {
  id: number;
  name: string;
  zone: ZoneId;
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
}

export interface ParsedDoor {
  id: number;
  name: string;
  doorId: string;
  targetDoorId: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
}

export interface ParsedCameraFocus {
  id: number;
  name: string;
  zone: ZoneId;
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
  // Objects
  spawn: ParsedSpawn;
  seats: ParsedSeat[];
  landmarks: ParsedLandmark[];
  zoneTriggers: ParsedZoneTrigger[];
  campfires: ParsedCampfire[];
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
  const zoneTriggers: ParsedZoneTrigger[] = [];
  const campfires: ParsedCampfire[] = [];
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
    } else if (type === 'zone_trigger') {
      const zone = String(
        getPropValue(obj.properties, 'zone') || 'forest'
      ) as ZoneId;
      zoneTriggers.push({
        id: obj.id,
        name: obj.name,
        zone,
        x: obj.x,
        y: obj.y,
        width: obj.width || tileWidth,
        height: obj.height || tileHeight,
      });
    } else if (type === 'campfire') {
      campfires.push({
        id: obj.id,
        name: obj.name,
        x,
        y,
        tileX,
        tileY,
      });
    } else if (type === 'door') {
      const doorId = String(
        getPropValue(obj.properties, 'doorId') || obj.name || obj.id
      );
      const targetDoorId = String(
        getPropValue(obj.properties, 'targetDoorId') || ''
      );
      doors.push({
        id: obj.id,
        name: obj.name,
        doorId,
        targetDoorId,
        x,
        y,
        tileX,
        tileY,
      });
    } else if (type === 'camera_focus') {
      const zone = String(
        getPropValue(obj.properties, 'zone') || 'forest'
      ) as ZoneId;
      cameraFoci.push({
        id: obj.id,
        name: obj.name,
        zone,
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
    zoneTriggers,
    campfires,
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

export interface TiledMapRenderer {
  waterSprites: Sprite[];
  currentWaterFrame: number;
  update(nowMs?: number): void;
}

/** Contact shadow size and, for low seats, how far above the tile bottom they sort. */
const PROPS: Partial<Record<number, { rx: number; ry: number; sortLift: number }>> = {
  [GID.LOG_SEAT]: { rx: 14, ry: 5, sortLift: 10 },
  [GID.STOOL]: { rx: 11, ry: 4, sortLift: 10 },
  [GID.BENCH]: { rx: 15, ry: 4, sortLift: 10 },
  [GID.CAMPFIRE]: { rx: 15, ry: 5, sortLift: 0 },
};

const FLAME_FRAME_MS = 125; // 8 FPS
const EMBERS_PER_FIRE = 6;
const LEAVES_PER_TREE = 2;

export function renderTiledMap(
  map: ParsedTiledMap,
  layers: WorldLayers,
  loader: AssetLoader = assetLoader
): TiledMapRenderer {
  const waterSprites: Sprite[] = [];
  let currentWaterFrame = 0;
  const { tileWidth: tw, tileHeight: th } = map;

  const shadows = new Graphics();
  shadows.label = 'contactShadows';
  const clumps: Array<{ sprite: Sprite; x: number; y: number; worldX: number }> = [];
  const leaves: Array<{ sprite: Graphics; seed: number }> = [];
  const embers: Array<{ sprite: Graphics; seed: number; x: number; y: number }> = [];
  const fires: Array<{ sprite: Sprite; kind: 'campfire' | 'hearth' }> = [];

  const at = (data: number[], x: number, y: number): number =>
    x >= 0 && y >= 0 && x < map.width && y < map.height ? data[y * map.width + x] : 0;

  const makeSprite = (key: string | number, x: number, y: number): Sprite => {
    const sprite = new Sprite(loader.getTileTextureSync(key));
    sprite.position.set(x, y);
    return sprite;
  };

  const speck = (size: number, color: string): Graphics =>
    new Graphics().rect(0, 0, size, size).fill(color);

  /** A tree is a static trunk plus swaying leaf clumps, sorted by its base. */
  const addTree = (tileX: number, tileY: number): void => {
    const baseX = tileX * tw + tw / 2;
    const baseY = (tileY + 1) * th;
    const tree = new Container();
    tree.label = 'tree';
    tree.position.set(baseX, baseY);
    tree.addChild(makeSprite('tree_trunk', -tw / 2, -th * 2));
    for (const clump of TREE_CLUMPS) {
      const x = clump.x - tw / 2;
      const y = clump.y - th / 2;
      const sprite = makeSprite(`leaf_clump_${clump.variant}`, x, y);
      tree.addChild(sprite);
      clumps.push({ sprite, x, y, worldX: baseX + clump.x });
    }
    for (let i = 0; i < LEAVES_PER_TREE; i++) {
      const sprite = speck(2, ART_PALETTE.foliage.highlight);
      sprite.visible = false;
      tree.addChild(sprite);
      leaves.push({ sprite, seed: tileX * 3 + tileY * 5 + i * 11 });
    }
    (tree as any).footY = baseY;
    tree.zIndex = baseY;
    layers.entityLayer.addChild(tree);
    drawContactShadow(shadows, baseX, baseY - 3, 28, 9);
  };

  const addEntity = (gid: number, x: number, y: number): void => {
    if (gid === GID.TREE_TRUNK) {
      addTree(x, y);
      return;
    }
    const indoors = at(map.ground, x, y) === GID.WOODEN_FLOOR;
    const fireKind = indoors ? 'hearth' : 'campfire';
    const key = gid === GID.CAMPFIRE ? (indoors ? 'hearth_0' : 'campfire') : gid - 1;
    const sprite = makeSprite(key, x * tw, y * th);
    const prop = PROPS[gid];
    // Doors are walked onto, so they sort behind whoever stands in them
    const footY = gid === GID.DOOR ? y * th : (y + 1) * th - (prop?.sortLift ?? 0);
    (sprite as any).footY = footY;
    sprite.zIndex = Math.round(footY);
    layers.entityLayer.addChild(sprite);
    if (prop) drawContactShadow(shadows, x * tw + tw / 2, (y + 1) * th - 4, prop.rx, prop.ry);

    if (gid === GID.CAMPFIRE) {
      fires.push({ sprite, kind: fireKind });
      for (let i = 0; i < EMBERS_PER_FIRE; i++) {
        const spark = speck(1, ART_PALETTE.light.ember);
        const origin = { x: x * tw + tw / 2, y: y * th + th / 2 - 6 };
        (spark as any).footY = footY + 1;
        spark.zIndex = footY + 1;
        layers.entityLayer.addChild(spark);
        embers.push({ sprite: spark, seed: i + x, ...origin });
      }
    }
  };

  const EDGES: Array<[string, number, number]> = [
    ['n', 0, -1],
    ['s', 0, 1],
    ['e', 1, 0],
    ['w', -1, 0],
  ];
  const isGrass = (gid: number): boolean => gid === GID.GRASS_0 || gid === GID.GRASS_1;

  // Layers in order: ground (+ soft path edges), decor, shadows, entities, canopy
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const gid = at(map.ground, x, y);
      if (gid <= 0) continue;
      const sprite = makeSprite(gid - 1, x * tw, y * th);
      if (gid === GID.WATER_0 || gid === GID.WATER_1) waterSprites.push(sprite);
      layers.groundLayer.addChild(sprite);
      if (gid === GID.DIRT_PATH) {
        for (const [side, dx, dy] of EDGES) {
          if (isGrass(at(map.ground, x + dx, y + dy))) {
            layers.groundLayer.addChild(makeSprite(`dirt_edge_${side}`, x * tw, y * th));
          }
        }
      }
    }
  }
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const gid = at(map.decor, x, y);
      if (gid <= 0) continue;
      layers.groundDecorLayer.addChild(makeSprite(gid - 1, x * tw, y * th));
      if (gid === GID.RUG) {
        for (const [side, dx, dy] of EDGES) {
          if (at(map.decor, x + dx, y + dy) !== GID.RUG) {
            layers.groundDecorLayer.addChild(makeSprite(`rug_edge_${side}`, x * tw, y * th));
          }
        }
      }
    }
  }
  layers.groundDecorLayer.addChild(shadows);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const gid = at(map.entities, x, y);
      if (gid > 0) addEntity(gid, x, y);
      const above = at(map.canopy, x, y);
      // Tree canopies are drawn with their tree so they depth-sort with it
      if (above > 0 && above !== GID.TREE_CANOPY) {
        layers.canopyLayer.addChild(makeSprite(above - 1, x * tw, y * th));
      }
    }
  }

  return {
    waterSprites,
    currentWaterFrame,
    update(nowMs = Date.now()) {
      // Water frame swap every 500 ms based on wall-clock time
      const frame = Math.floor(nowMs / 500) % 2;
      if (frame !== this.currentWaterFrame) {
        this.currentWaterFrame = frame;
        const waterTex = loader.getTileTextureSync(
          frame === 0 ? 'water_0' : 'water_1'
        );
        for (const sprite of this.waterSprites) {
          sprite.texture = waterTex;
        }
      }

      const flame = Math.floor(nowMs / FLAME_FRAME_MS) % 3;
      for (const fire of fires) {
        const key =
          fire.kind === 'hearth' ? `hearth_${flame}` : flame ? `campfire_${flame}` : 'campfire';
        fire.sprite.texture = loader.getTileTextureSync(key);
      }
      for (const e of embers) {
        const offset = ember(e.seed, nowMs);
        e.sprite.position.set(e.x + offset.x, e.y + offset.y);
      }
      for (const c of clumps) {
        const offset = leafOffset(c.worldX + c.y, nowMs);
        c.sprite.position.set(c.x + offset.x, c.y + offset.y);
      }
      for (const leaf of leaves) {
        const position = fallingLeaf(leaf.seed, nowMs);
        leaf.sprite.visible = position !== null;
        if (position) leaf.sprite.position.set(position.x, position.y);
      }

      updateEntityZIndexes(layers.entityLayer);
    },
  };
}
