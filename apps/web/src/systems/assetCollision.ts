// Collision that comes from assets instead of being painted on the map: any asset standing on the entity or decor layer
// with a collision area, measured on its own picture. Tree types each have their own, on the tree_trunk asset. Pure: no
// Pixi.

import type { AssetDef, CollisionBounds } from '@lofi/shared';
import { PLAYER_COLLISION_RADIUS, circleAreaOverlap } from './collision';
import { COTTAGE_EAVE } from '../engine/art/house';
import { GID } from '../engine/starterMapData';
import { bankAt, isWater } from './shore';
import { isWoodWall, wallLook } from '../engine/art/woodWalls';
import { treeLook, type TreeLook } from '../engine/trees/treeArt';

/** The share of normal walking speed a bush leaves. */
export const BUSH_WALK_SPEED = 0.5;
/** And the share tall grass leaves: easier going than a bush. */
export const TALL_GRASS_WALK_SPEED = 0.75;

const BUSHES: number[] = [GID.BUSH, GID.BUSH_MEDIUM, GID.BUSH_LARGE];

export interface CollidableMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  entities: number[];
  decor?: number[];
  collision: number[];
  /** The collision layer as the map file has it, kept so the boxes can be applied again after an edit. */
  paintedCollision?: number[];
  boxes?: CollisionBounds[];
  ground?: number[];
  water?: number[];
  pace?: number[];
}

/** The trunk picture's size in pixels, if the asset carries it. */
export function trunkSize(def: AssetDef, look: TreeLook): { w: number; h: number } | null {
  if (def.visual.kind !== 'pixels') return null;
  const rows = def.visual.sets?.[`tree:${look.variant}:${look.shape}:trunk`];
  return rows?.[0] ? { w: rows[0].length, h: rows.length } : null;
}

/**
 * Tiles a body can't stand in the middle of because of a box: what path finding and placement treat as solid. Movement
 * itself collides with the box.
 */
export function boxTiles(box: CollisionBounds, tileWidth: number, tileHeight: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const r = PLAYER_COLLISION_RADIUS;
  for (let ty = Math.floor((box.y - r) / tileHeight); ty * tileHeight < box.y + box.h + r; ty++) {
    for (let tx = Math.floor((box.x - r) / tileWidth); tx * tileWidth < box.x + box.w + r; tx++) {
      const cx = (tx + 0.5) * tileWidth, cy = (ty + 0.5) * tileHeight;
      if (circleAreaOverlap(cx, cy, r, box)) out.push([tx, ty]);
    }
  }
  return out;
}

/** Where an asset's picture has its top left corner when it stands on tile (x, y), matching how it is drawn. */
export function pictureOrigin(def: AssetDef, x: number, y: number, tileWidth: number, tileHeight: number) {
  const behavior = 'behavior' in def.visual ? def.visual.behavior : undefined;
  const generated = def.visual.kind === 'procedural' || !!behavior;
  let left = x * tileWidth;
  if (behavior === 'proc:cottage') left -= COTTAGE_EAVE;
  else if (!generated) left += (tileWidth - def.size.w) / 2;
  return { x: left, y: (y + 1) * tileHeight - def.size.h };
}

const isTreeTrunk = (def: AssetDef) =>
  (def.visual.kind === 'pixels' && def.visual.behavior === 'proc:tree_trunk') ||
  (def.visual.kind === 'procedural' && def.visual.generator === 'proc:tree_trunk');

/** An area measured on a picture, moved to where that picture's corner is on the map. */
const place = (area: CollisionBounds, left: number, top: number): CollisionBounds => ({
  x: left + area.x,
  y: top + area.y,
  w: area.w,
  h: area.h,
  ...(area.points ? { points: area.points.map((p): [number, number] => [left + p[0], top + p[1]]) } : {}),
});

/** The collision area of whatever stands on tile (x, y), in map pixels. */
function areaAt(map: CollidableMap, gid: number, def: AssetDef | undefined, x: number, y: number): CollisionBounds | null {
  const tile = { x: x * map.tileWidth, y: y * map.tileHeight, w: map.tileWidth, h: map.tileHeight };
  // Without a catalog a tree blocks its own tile
  if (!def) return gid === GID.TREE_TRUNK ? tile : null;

  if (!isTreeTrunk(def)) {
    // a wall seen edge-on is only as wide as its edge
    const edgeOn =
      isWoodWall(gid) &&
      wallLook((dx, dy) => {
        const nx = x + dx, ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < map.width && ny < map.height && isWoodWall(map.entities[ny * map.width + nx]!);
      }) === 'side';
    const own = (edgeOn && def.variants?.side?.collision) || def.collision;
    if (!own) return null;
    const at = pictureOrigin(def, x, y, map.tileWidth, map.tileHeight);
    return place(own, at.x, at.y);
  }

  const look = treeLook(x, y);
  const area = def.variants?.[look.variant]?.collision ?? def.collision;
  if (!area) return null;
  const size = trunkSize(def, look);
  // the trunk picture stands centred on the bottom of its tile
  return size ? place(area, tile.x + map.tileWidth / 2 - size.w / 2, tile.y + map.tileHeight - size.h) : tile;
}

/**
 * Work out the assets' collision areas in map pixels (`map.boxes`), and rewrite `map.collision` as the painted layer plus
 * the tiles those areas take up. Both arrays are changed in place, so whoever already holds them sees the result.
 */
export function applyAssetCollision(map: CollidableMap, defByGid: (gid: number) => AssetDef | undefined): void {
  const painted = (map.paintedCollision ??= [...map.collision]);
  painted.forEach((v, i) => (map.collision[i] = v));
  const boxes = (map.boxes ??= []);
  boxes.length = 0;

  // water that is painted solid collides by its drawn shore instead, so the bank in it can be walked on
  const water = (map.water ??= []);
  water.length = map.width * map.height;
  for (let i = 0; i < water.length; i++) {
    const wet = !!map.ground && isWater(map.ground[i]!) && painted[i]! > 0 && !(map.entities[i]! > 0);
    water[i] = wet ? bankAt(map.ground!, map.width, map.height, i % map.width, Math.floor(i / map.width)).mask : -1;
  }

  const pace = (map.pace ??= []);
  pace.length = map.width * map.height;
  pace.fill(1);

  for (const layer of [map.entities, map.decor ?? []]) {
    layer.forEach((gid, i) => {
      if (gid <= 0) return;
      const def = defByGid(gid);
      // without a catalog a bush still drags at the feet
      const speed = def?.walkSpeed ?? (!def && BUSHES.includes(gid) ? BUSH_WALK_SPEED : !def && gid === GID.TALL_GRASS ? TALL_GRASS_WALK_SPEED : 1);
      // a wide asset slows every tile it stands over
      const span = def ? Math.max(1, Math.floor(def.size.w / map.tileWidth)) : gid === GID.BUSH_LARGE ? 2 : 1;
      if (speed !== 1) {
        for (let dx = 0; dx < span && (i % map.width) + dx < map.width; dx++) pace[i + dx] = Math.min(pace[i + dx]!, speed);
      }
      const area = areaAt(map, gid, def, i % map.width, Math.floor(i / map.width));
      if (!area) return;
      boxes.push(area);
      for (const [tx, ty] of boxTiles(area, map.tileWidth, map.tileHeight)) {
        if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) map.collision[ty * map.width + tx] = 1;
      }
    });
  }
}
