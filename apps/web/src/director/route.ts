/** Routes across a map for the director's walkers, on the game's own pathfinding and collision. */
import { TILE_SIZE } from '@lofi/shared';
import { isTileSolid, type CollisionMap } from '../systems/collision';
import { findPath } from '../systems/pathfinding';
import type { Point, Router } from './timeline';

export function makeRouter(map: CollisionMap): Router {
  const tw = map.tileWidth || TILE_SIZE;
  const th = map.tileHeight || TILE_SIZE;
  const memo = new Map<string, Point[]>();
  return (from, to) => {
    const key = `${from.x},${from.y}>${to.x},${to.y}`;
    let route = memo.get(key);
    if (!route) {
      const start = { tileX: Math.floor(from.x / tw), tileY: Math.floor(from.y / th) };
      const goal = { tileX: Math.floor(to.x / tw), tileY: Math.floor(to.y / th) };
      const path = findPath(start, goal, {
        ...map,
        // both ends may be tight (a seat, a boxed-in tile): only the way between has to be clear
        isSolid: (x: number, y: number) =>
          !(x === start.tileX && y === start.tileY) &&
          !(x === goal.tileX && y === goal.tileY) &&
          isTileSolid(map, x, y),
      });
      // no way round: go straight there, which is the director's call to make
      const between = path ? path.slice(1, -1).map((p) => ({ x: p.tileX * tw + tw / 2, y: p.tileY * th + th / 2 })) : [];
      route = [from, ...between, to];
      memo.set(key, route);
      if (memo.size > 500) memo.clear();
    }
    return route;
  };
}
