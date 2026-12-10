// Where a small land critter (frog, snail) may stand: open meadow, paths and stepping stones. Never water, pier or
// floor boards, walls, or tiles holding trees, bushes and the like (tall grass is fine to sit in).

import { classifyGroundSurface, type GroundMapData } from '../../engine/groundFx';
import { GID } from '../../engine/starterMapData';

export type StandableFn = (x: number, y: number) => boolean;

const LAND = new Set(['grass', 'grass_flowers', 'dirt', 'sand', 'stone']);

export function makeStandable(map: GroundMapData & { entities: ArrayLike<number>; canopy?: ArrayLike<number> }): StandableFn {
  const tw = map.tileWidth || 32;
  const th = map.tileHeight || 32;
  return (x, y) => {
    if (!LAND.has(classifyGroundSurface(map, x, y))) return false;
    const idx = Math.floor(y / th) * map.width + Math.floor(x / tw);
    const e = map.entities[idx] ?? 0;
    return e === 0 || e === GID.TALL_GRASS;
  };
}

/** True when the straight path from (x0,y0) to (x1,y1) stays on standable ground (checked every few px). */
export function pathIsStandable(can: StandableFn, x0: number, y0: number, x1: number, y1: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 4));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (!can(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
  }
  return true;
}
