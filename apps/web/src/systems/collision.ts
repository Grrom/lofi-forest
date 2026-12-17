import { FOOTPRINT, isWet } from './shore';
import { TILE_SIZE, type CollisionBounds } from '@lofi/shared';

export const PLAYER_COLLISION_RADIUS = 10;
/** How far ahead a walker notices something in the way. */
export const STEER_LOOK_PX = 12;
/** The furthest a walker will sidestep to get past it. Anything wider is a wall, and is simply walked into. */
export const STEER_REACH_PX = 24;
/** Swimming speed as a share of normal walking speed. */
export const WATER_PACE = 0.55;

export interface CollisionMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  collision: number[] | Uint8Array;
  /** The tiles that are walls to a moving body, when `collision` also marks tiles that `boxes` only partly cover. */
  paintedCollision?: number[] | Uint8Array;
  /** Solid rectangles in map pixels, collided with exactly. */
  boxes?: CollisionBounds[];
  /** Per tile: -1, or for a water tile the bank mask saying which parts of it are land. Replaces that tile's wall. */
  water?: number[];
  /** Per tile: walking speed there as a share of normal. */
  pace?: number[];
}

/** How fast feet at (x, y) can walk, as a share of normal. Water tiles use WATER_PACE regardless of map.pace. */
export function paceAt(x: number, y: number, map: CollisionMap): number {
  const tx = Math.floor(x / map.tileWidth), ty = Math.floor(y / map.tileHeight);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 1;
  if (map.water) {
    const bank = map.water[ty * map.width + tx] ?? -1;
    if (bank >= 0 && isWet(bank, x - tx * map.tileWidth, y - ty * map.tileHeight)) return WATER_PACE;
  }
  return map.pace?.[ty * map.width + tx] ?? 1;
}

/**
 * Checks if a tile coordinate is solid or out of map bounds.
 */
export function isTileSolid(
  map: CollisionMap,
  tileX: number,
  tileY: number
): boolean {
  if (tileX < 0 || tileX >= map.width || tileY < 0 || tileY >= map.height) {
    return true;
  }
  return map.collision[tileY * map.width + tileX] > 0;
}

/**
 * Checks if a circle overlaps an axis-aligned bounding box (AABB).
 */
export function circleAABBOverlap(
  cx: number,
  cy: number,
  radius: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const closestX = Math.max(minX, Math.min(cx, maxX));
  const closestY = Math.max(minY, Math.min(cy, maxY));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < radius * radius;
}

/**
 * Checks if a circle overlaps a collision area: its outline when it has one, else the box itself.
 */
export function circleAreaOverlap(cx: number, cy: number, radius: number, area: CollisionBounds): boolean {
  if (!circleAABBOverlap(cx, cy, radius, area.x, area.y, area.x + area.w, area.y + area.h)) return false;
  const points = area.points;
  if (!points) return true;

  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    if (ay > cy !== by > cy && cx < ((bx - ax) * (cy - ay)) / (by - ay) + ax) inside = !inside;
    // how close the circle's centre comes to this edge
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, ((cx - ax) * ex + (cy - ay) * ey) / (ex * ex + ey * ey || 1)));
    if (Math.hypot(cx - ax - ex * t, cy - ay - ey * t) < radius) return true;
  }
  return inside;
}

/** Whether any of the footprint of feet at (x, y) is in water. */
export function touchesWater(x: number, y: number, map: CollisionMap): boolean {
  if (!map.water) return false;
  const { x: rx, y: ry } = FOOTPRINT, d = Math.SQRT1_2;
  const ring = [[0, 0], [rx, 0], [-rx, 0], [0, ry], [0, -ry], [rx * d, ry * d], [rx * d, -ry * d], [-rx * d, ry * d], [-rx * d, -ry * d]] as const;
  return ring.some(([dx, dy]) => {
    const px = x + dx, py = y + dy;
    const tx = Math.floor(px / map.tileWidth), ty = Math.floor(py / map.tileHeight);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const mask = map.water![ty * map.width + tx]!;
    return mask >= 0 && isWet(mask, px - tx * map.tileWidth, py - ty * map.tileHeight);
  });
}

/** True when someone standing at (x, y) is in deep enough to swim: the middle of them is over water, not just a toe. */
export function swimsAt(x: number, y: number, map: CollisionMap): boolean {
  if (!map.water) return false;
  return [-4, 0, 4].every((dx) => {
    const px = x + dx;
    const tx = Math.floor(px / map.tileWidth), ty = Math.floor(y / map.tileHeight);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
    const mask = map.water![ty * map.width + tx]!;
    return mask >= 0 && isWet(mask, px - tx * map.tileWidth, y - ty * map.tileHeight);
  });
}

/**
 * Checks if a circle at (x, y) with given radius collides with any solid tile or world boundary.
 */
export function checkCollision(
  x: number,
  y: number,
  radius: number,
  map: CollisionMap
): boolean {
  const worldW = map.width * map.tileWidth;
  const worldH = map.height * map.tileHeight;

  // World boundaries
  if (
    x - radius < 0 ||
    x + radius > worldW ||
    y - radius < 0 ||
    y + radius > worldH
  ) {
    return true;
  }

  const minTileX = Math.max(0, Math.floor((x - radius) / map.tileWidth));
  const maxTileX = Math.min(
    map.width - 1,
    Math.floor((x + radius) / map.tileWidth)
  );
  const minTileY = Math.max(0, Math.floor((y - radius) / map.tileHeight));
  const maxTileY = Math.min(
    map.height - 1,
    Math.floor((y + radius) / map.tileHeight)
  );

  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const bank = map.water?.[ty * map.width + tx] ?? -1;
      if (bank < 0 && (map.paintedCollision ?? map.collision)[ty * map.width + tx]! > 0) {
        const minX = tx * map.tileWidth;
        const minY = ty * map.tileHeight;
        const maxX = minX + map.tileWidth;
        const maxY = minY + map.tileHeight;
        if (circleAABBOverlap(x, y, radius, minX, minY, maxX, maxY)) {
          return true;
        }
      }
    }
  }

  return (map.boxes ?? []).some((b) => circleAreaOverlap(x, y, radius, b));
}

/**
 * Moves position by (dx, dy) with axis-separated wall sliding.
 * Axis separation ensures that colliding with a wall along one axis allows
 * sliding freely along the orthogonal axis.
 * Returns the resolved position { x, y } which is guaranteed never to overlap a solid tile.
 */
export function moveWithCollision(
  pos: { x: number; y: number },
  dx: number,
  dy: number,
  map: CollisionMap,
  radius = PLAYER_COLLISION_RADIUS
): { x: number; y: number } {
  let currX = pos.x;
  let currY = pos.y;

  // A box edited on top of a body doesn't trap it: boxes it already overlaps are ignored until it has left them
  if (map.boxes) {
    const boxes = map.boxes.filter(
      (b) => !circleAreaOverlap(pos.x, pos.y, radius, b)
    );
    map = { ...map, boxes };
  }

  // 1. Move along X axis
  if (dx !== 0) {
    const targetX = currX + dx;
    if (!checkCollision(targetX, currY, radius, map)) {
      currX = targetX;
    } else {
      let low = 0;
      let high = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        if (!checkCollision(currX + dx * mid, currY, radius, map)) {
          low = mid;
        } else {
          high = mid;
        }
      }
      currX = currX + dx * low;
    }
  }

  // 2. Move along Y axis
  if (dy !== 0) {
    const targetY = currY + dy;
    if (!checkCollision(currX, targetY, radius, map)) {
      currY = targetY;
    } else {
      let low = 0;
      let high = 1;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        if (!checkCollision(currX, currY + dy * mid, radius, map)) {
          low = mid;
        } else {
          high = mid;
        }
      }
      currY = currY + dy * low;
    }
  }

  return { x: currX, y: currY };
}

/**
 * The direction to walk when heading (dx, dy), turned 45 degrees to one side if something small is just ahead and a
 * short sidestep would clear it. The nearer side wins. Returns a unit vector.
 */
export function steerAround(
  pos: { x: number; y: number },
  dx: number,
  dy: number,
  map: CollisionMap,
  radius = PLAYER_COLLISION_RADIUS,
  look = STEER_LOOK_PX
): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: 0, y: 0 };
  const fx = dx / len, fy = dy / len;
  const free = (x: number, y: number) => !checkCollision(x, y, radius, map);
  const clearAhead = (x: number, y: number) => {
    for (let d = 2; d < look; d += 2) if (!free(x + fx * d, y + fy * d)) return false;
    return free(x + fx * look, y + fy * look);
  };
  if (clearAhead(pos.x, pos.y)) return { x: fx, y: fy };

  const open = [-1, 1];
  for (let offset = 2; offset <= STEER_REACH_PX; offset += 2) {
    for (const side of [...open]) {
      const px = -fy * side, py = fx * side;
      const x = pos.x + px * offset, y = pos.y + py * offset;
      // a side that is itself blocked is no way round
      if (!free(x, y)) open.splice(open.indexOf(side), 1);
      else if (clearAhead(x, y)) {
        const turned = { x: (fx + px) * Math.SQRT1_2, y: (fy + py) * Math.SQRT1_2 };
        // pressed right against it, there may be no room to go forward yet: step sideways first
        return free(pos.x + turned.x * 2, pos.y + turned.y * 2) ? turned : { x: px, y: py };
      }
    }
  }
  return { x: fx, y: fy };
}
