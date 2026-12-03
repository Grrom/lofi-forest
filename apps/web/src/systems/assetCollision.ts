// Collision that comes from assets instead of being painted on the map: any asset standing on the entity or decor layer
// with a collision area, measured on its own picture. Tree types each have their own, on the tree_trunk asset. Pure: no
// Pixi.

import type { AssetDef, CollisionBounds } from '@lofi/shared';
import { PLAYER_COLLISION_RADIUS, circleAreaOverlap } from './collision';
import { COTTAGE_EAVE } from '../engine/art/house';
import { GID } from '../engine/starterMapData';
import { treeLook, type TreeLook } from '../engine/trees/treeArt';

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
    if (!def.collision) return null;
    const at = pictureOrigin(def, x, y, map.tileWidth, map.tileHeight);
    return place(def.collision, at.x, at.y);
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

  for (const layer of [map.entities, map.decor ?? []]) {
    layer.forEach((gid, i) => {
      if (gid <= 0) return;
      const area = areaAt(map, gid, defByGid(gid), i % map.width, Math.floor(i / map.width));
      if (!area) return;
      boxes.push(area);
      for (const [tx, ty] of boxTiles(area, map.tileWidth, map.tileHeight)) {
        if (tx >= 0 && ty >= 0 && tx < map.width && ty < map.height) map.collision[ty * map.width + tx] = 1;
      }
    });
  }
}
