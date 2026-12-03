import {
  CABIN_GRID_HEIGHT,
  CABIN_GRID_OFFSET_X,
  CABIN_GRID_OFFSET_Y,
  CABIN_GRID_WIDTH,
  TILE_SIZE,
} from '@lofi/shared';
import { GID } from './starterMapData';
import type { TiledMapJson, TiledObject } from './tiled';

export const CABIN_MAP_WIDTH_TILES = CABIN_GRID_WIDTH + CABIN_GRID_OFFSET_X * 2;
export const CABIN_MAP_HEIGHT_TILES = CABIN_GRID_HEIGHT + CABIN_GRID_OFFSET_Y * 2;

export {
  CABIN_GRID_HEIGHT,
  CABIN_GRID_OFFSET_X,
  CABIN_GRID_OFFSET_Y,
  CABIN_GRID_WIDTH,
};

export function generateCabinMap(): TiledMapJson {
  const width = CABIN_MAP_WIDTH_TILES;
  const height = CABIN_MAP_HEIGHT_TILES;
  const totalTiles = width * height;

  const groundData = new Array<number>(totalTiles).fill(GID.EMPTY);
  const decorData = new Array<number>(totalTiles).fill(GID.EMPTY);
  const entitiesData = new Array<number>(totalTiles).fill(GID.EMPTY);
  const canopyData = new Array<number>(totalTiles).fill(GID.EMPTY);
  const collisionData = new Array<number>(totalTiles).fill(1); // solid outside room

  const setTile = (layer: number[], x: number, y: number, gid: number) => {
    if (x >= 0 && x < width && y >= 0 && y < height) {
      layer[y * width + x] = gid;
    }
  };

  // Perimeter walls at x=1, x=14, y=1, y=10
  for (let y = 1; y <= 10; y++) {
    setTile(entitiesData, 1, y, GID.WALL);
    setTile(collisionData, 1, y, 1);
    setTile(entitiesData, 14, y, GID.WALL);
    setTile(collisionData, 14, y, 1);
  }
  for (let x = 1; x <= 14; x++) {
    setTile(entitiesData, x, 1, GID.WALL);
    setTile(collisionData, x, 1, 1);
    setTile(entitiesData, x, 10, GID.WALL);
    setTile(collisionData, x, 10, 1);
  }

  // Interior wooden floor: x=2..13, y=2..9
  for (let y = CABIN_GRID_OFFSET_Y; y < CABIN_GRID_OFFSET_Y + CABIN_GRID_HEIGHT; y++) {
    for (let x = CABIN_GRID_OFFSET_X; x < CABIN_GRID_OFFSET_X + CABIN_GRID_WIDTH; x++) {
      setTile(groundData, x, y, GID.WOODEN_FLOOR);
      setTile(collisionData, x, y, 0);
    }
  }

  // Exit door in the south wall at (7, 10)
  setTile(groundData, 7, 10, GID.WOODEN_FLOOR);
  setTile(entitiesData, 7, 10, GID.DOOR);
  setTile(collisionData, 7, 10, 0);

  const objects: TiledObject[] = [
    {
      id: 1,
      name: 'spawn',
      type: 'spawn',
      x: 7 * TILE_SIZE,
      y: 9 * TILE_SIZE,
      width: TILE_SIZE,
      height: TILE_SIZE,
      visible: true,
    },
    {
      id: 2,
      name: 'door_cabin_exit',
      type: 'door',
      x: 7 * TILE_SIZE,
      y: 10 * TILE_SIZE,
      width: TILE_SIZE,
      height: TILE_SIZE,
      properties: [
        { name: 'doorId', type: 'string', value: 'cabin_exit' },
        { name: 'targetMap', type: 'string', value: 'starter' },
        { name: 'targetDoorId', type: 'string', value: 'cabin_entrance' },
      ],
    },
    {
      id: 3,
      name: 'biome_trigger_cabin',
      type: 'biome_trigger',
      x: 0,
      y: 0,
      width: width * TILE_SIZE,
      height: height * TILE_SIZE,
      properties: [{ name: 'biome', type: 'string', value: 'forest' }],
    },
    {
      id: 4,
      name: 'camera_focus_cabin',
      type: 'camera_focus',
      x: 8 * TILE_SIZE,
      y: 6 * TILE_SIZE,
      width: TILE_SIZE,
      height: TILE_SIZE,
      properties: [{ name: 'biome', type: 'string', value: 'forest' }],
    },
  ];

  return {
    compressionlevel: -1,
    height,
    infinite: false,
    layers: [
      {
        id: 1,
        name: 'ground',
        type: 'tilelayer',
        width,
        height,
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        data: groundData,
      },
      {
        id: 2,
        name: 'decor',
        type: 'tilelayer',
        width,
        height,
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        data: decorData,
      },
      {
        id: 3,
        name: 'entities',
        type: 'tilelayer',
        width,
        height,
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        data: entitiesData,
      },
      {
        id: 4,
        name: 'canopy',
        type: 'tilelayer',
        width,
        height,
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        data: canopyData,
      },
      {
        id: 5,
        name: 'collision',
        type: 'tilelayer',
        width,
        height,
        x: 0,
        y: 0,
        opacity: 0.5,
        visible: false,
        data: collisionData,
      },
      {
        id: 6,
        name: 'objects',
        type: 'objectgroup',
        x: 0,
        y: 0,
        opacity: 1,
        visible: true,
        objects,
      },
    ],
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    tileheight: TILE_SIZE,
    tilesets: [
      {
        columns: 17,
        firstgid: 1,
        image: '../sprites/tileset_forest.png',
        imageheight: TILE_SIZE,
        imagewidth: 17 * TILE_SIZE,
        margin: 0,
        name: 'tileset_forest',
        spacing: 0,
        tilecount: 17,
        tileheight: TILE_SIZE,
        tilewidth: TILE_SIZE,
      },
    ],
    tilewidth: TILE_SIZE,
    type: 'map',
    version: '1.10',
    width,
  };
}

export function serializeCabinMap(): string {
  return JSON.stringify(generateCabinMap(), null, 2) + '\n';
}
