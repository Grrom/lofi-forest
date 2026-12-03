// Where water is on a map: which water tiles have land beside them, and so which parts of a water tile are bank to stand
// on. The same shape is drawn and collided with. Pure: no Pixi.

import { BANK, BANK_LAND_PX, bankDistance, bankMask, type BankGround } from '../engine/art/tiles';
import { GID } from '../engine/starterMapData';

/**
 * Half the width and depth of the ground a walker's feet cover, in px: all of it has to stay out of the water. As wide
 * as the drawn feet, and shallow because the ground is seen at an angle.
 */
export const FOOTPRINT = { x: 8, y: 3 } as const;

export const isWater = (gid: number) => gid === GID.WATER_0 || gid === GID.WATER_1;

/** The eight tiles round one, sides first: [dx, dy, bank bit]. */
const NEIGHBOURS = [
  [0, -1, BANK.N], [-1, 0, BANK.W], [1, 0, BANK.E], [0, 1, BANK.S],
  [1, -1, BANK.NE], [1, 1, BANK.SE], [-1, 1, BANK.SW], [-1, -1, BANK.NW],
] as const;

/** Bank mask of the neighbours of (x, y) whose ground satisfies `test`. Off the map counts as none. */
export function neighbourMask(
  ground: number[], width: number, height: number, x: number, y: number, test: (gid: number) => boolean
): number {
  let mask = 0;
  for (const [dx, dy, bit] of NEIGHBOURS) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && test(ground[ny * width + nx]!)) mask |= bit;
  }
  return bankMask(mask);
}

/** The bank on water tile (x, y): which neighbours are land, and what grows or lies there. A pier is not land. */
export function bankAt(ground: number[], width: number, height: number, x: number, y: number) {
  let kind: BankGround | undefined;
  const mask = neighbourMask(ground, width, height, x, y, (gid) => {
    if (gid < 0 || isWater(gid) || gid === GID.PIER_PLANKS) return false;
    kind ??= gid === GID.GRASS_0 || gid === GID.GRASS_1 ? 'grass' : gid === GID.SAND_PATH ? 'sand' : 'dirt';
    return true;
  });
  return { mask, kind: kind ?? 'dirt' };
}

/** Whether the point (px, py), in a water tile's own pixels, is in the water. */
export function isWet(mask: number, px: number, py: number): boolean {
  return bankDistance(mask, px, py) >= BANK_LAND_PX;
}
