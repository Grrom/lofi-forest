// Which world pixels are open water on the map being shown, so surface effects (ripples) stay off the land. No Pixi.

import { isWet } from './shore';

interface SurfaceMap {
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  water?: ArrayLike<number>;
}

let current: SurfaceMap | null = null;

export function setWaterSurface(map: SurfaceMap | null): void {
  current = map;
}

/** True where a ripple may be drawn. With no map set, everywhere. */
export function isSurfaceWater(x: number, y: number): boolean {
  if (!current) return true;
  if (!current.water) return false;
  const tx = Math.floor(x / current.tileWidth), ty = Math.floor(y / current.tileHeight);
  if (tx < 0 || ty < 0 || tx >= current.width || ty >= current.height) return false;
  const mask = current.water[ty * current.width + tx] ?? -1;
  return mask >= 0 && isWet(mask, x - tx * current.tileWidth, y - ty * current.tileHeight);
}
