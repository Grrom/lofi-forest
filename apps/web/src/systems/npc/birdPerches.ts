// Where birds can sit above the ground: tree crowns, boulders, benches and logs, and the cottage roof.
// Pure and Pixi-free. Heights are measured from the generated art (see engine/art and engine/trees).

import { TILE_SIZE } from '@lofi/shared';
import { COTTAGE_EAVE, COTTAGE_H } from '../../engine/art/house';
import { GID } from '../../engine/starterMapData';
import type { ParsedTiledMap } from '../../engine/tiled';
import { canopyMetrics, treeLook } from '../../engine/trees/treeArt';

export type PerchKind = 'tree' | 'boulder' | 'seat' | 'roof';

export interface Perch {
  /** Ground point under the perch. */
  x: number;
  y: number;
  /** Height of the perch above that point, in art px. */
  altitude: number;
  kind: PerchKind;
}

/** Ridge points of the cottage roof, in the cottage sprite's own pixels. */
const ROOF_SPOTS = [
  { x: 60, y: 52 },
  { x: 90, y: 54 },
  { x: 122, y: 54 },
] as const;

const BOULDER_TOPS: Record<number, { x: number; alt: number }> = {
  [GID.BOULDER_SMALL]: { x: 14, alt: 17 },
  [GID.BOULDER_MEDIUM]: { x: 13, alt: 31 },
  [GID.BOULDER_LARGE]: { x: 32, alt: 69 },
};

const SEAT_ALTITUDE = 12;

export function collectPerches(map: ParsedTiledMap): Perch[] {
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const perches: Perch[] = [];
  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const gid = map.entities[ty * map.width + tx] ?? 0;
      const ground = (ty + 1) * th;
      if (gid === GID.TREE_TRUNK) {
        const look = treeLook(tx, ty);
        const { w, bottom } = canopyMetrics(look.variant, look.shape);
        const cx = tx * tw + tw / 2;
        // two spots up in the crown, left and right of the trunk
        perches.push({ x: cx - Math.round(w * 0.16), y: ground, altitude: Math.round(bottom * 0.42), kind: 'tree' });
        perches.push({ x: cx + Math.round(w * 0.14), y: ground, altitude: Math.round(bottom * 0.52), kind: 'tree' });
      } else if (gid === GID.COTTAGE) {
        for (const spot of ROOF_SPOTS) {
          perches.push({ x: tx * tw - COTTAGE_EAVE + spot.x, y: ground, altitude: COTTAGE_H - spot.y, kind: 'roof' });
        }
      } else if (BOULDER_TOPS[gid]) {
        const top = BOULDER_TOPS[gid]!;
        perches.push({ x: tx * tw + top.x, y: ground, altitude: top.alt, kind: 'boulder' });
      }
    }
  }
  for (const seat of map.seats ?? []) {
    perches.push({ x: seat.x + tw / 2, y: seat.y + th - 8, altitude: SEAT_ALTITUDE, kind: 'seat' });
  }
  return perches;
}
