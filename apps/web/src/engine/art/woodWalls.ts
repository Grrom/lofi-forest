// Wooden walls to build with: plank boards, one with a window, and a low half wall. Each is a tile wide and stands taller
// than its tile. A run going north-south shows the wall's edge from above instead of its face. Pure: no Pixi.

import { GID } from '../starterMapData';
import { PAL } from './palette';
import { Pix, hash3 } from './pix';

const { pubWood: PW, wood: WD, light: LT, stone: ST } = PAL;

export const WOOD_WALL_SIZES = {
  wall_wood: { w: 32, h: 64 },
  wall_wood_window: { w: 32, h: 64 },
  wall_wood_low: { w: 32, h: 40 },
} as const;
export type WoodWallKind = keyof typeof WOOD_WALL_SIZES;
export type WallLook = 'front' | 'corner' | 'side';

/** Whether a map tile id is one of these walls. */
export const isWoodWall = (gid: number) => gid === GID.WALL_WOOD || gid === GID.WALL_WOOD_WINDOW || gid === GID.WALL_WOOD_LOW;

/** Across the wall's edge, where a north-south run is seen from above. */
export const SIDE_X = 10;
export const SIDE_W = 12;
const CAP = 6;

/**
 * Which way a wall tile is seen: its face; its edge if it only runs north-south; or a corner, a face with the edge of a
 * run leading off south. `isWall` looks at a neighbouring tile.
 */
export function wallLook(isWall: (dx: number, dy: number) => boolean): WallLook {
  if (!isWall(0, 1)) return 'front';
  return isWall(-1, 0) || isWall(1, 0) ? 'corner' : 'side';
}

function front(kind: WoodWallKind): Pix {
  const { w, h } = WOOD_WALL_SIZES[kind];
  const p = new Pix(w, h);
  // upright boards, four to a tile so neighbours carry on the rhythm
  for (let board = 0; board < 4; board++) {
    const x = board * 8, tone = hash3(board, h, 90) < 0.5 ? PW.mid : PW.shadow;
    p.rect(x, CAP, 8, h - CAP, tone).vline(x, CAP, h - CAP, PW.deep).vline(x + 1, CAP, h - CAP, PW.highlight);
    for (let y = CAP + 4; y < h - 4; y += 3) if (hash3(board, y, 91) < 0.18) p.vline(x + 3 + (y % 3), y, 3, PW.deep);
  }
  // the top of the wall, then a rail under it and a skirting board at the foot
  p.rect(0, 0, w, CAP, WD.mid).hline(0, 0, w, PW.deep).hline(0, 1, w, WD.highlight).hline(0, CAP - 1, w, PW.deep);
  p.rect(0, CAP + 3, w, 3, WD.mid).hline(0, CAP + 3, w, WD.highlight).hline(0, CAP + 6, w, PW.deep);
  p.rect(0, h - 6, w, 6, WD.shadow).hline(0, h - 6, w, WD.mid).hline(0, h - 1, w, PW.deep);
  for (const x of [3, 19]) p.set(x, CAP + 4, ST.highlight).set(x, h - 3, ST.shadow);

  if (kind === 'wall_wood_window') {
    p.rect(6, 22, 20, 24, PW.deep).rect(7, 23, 18, 22, WD.highlight).rect(9, 25, 14, 18, LT.inner);
    p.rect(15, 25, 2, 18, WD.mid).rect(9, 33, 14, 2, WD.mid);
    p.rect(4, 45, 24, 3, WD.mid).hline(4, 45, 24, WD.highlight).hline(4, 48, 24, PW.deep);
  }
  return p;
}

function side(kind: WoodWallKind): Pix {
  const { w, h } = WOOD_WALL_SIZES[kind];
  const p = new Pix(w, h);
  // one tile's length of the wall's top; the next tile south carries it on
  p.rect(SIDE_X, 0, SIDE_W, 32, WD.mid);
  p.vline(SIDE_X, 0, 32, PW.deep).vline(SIDE_X + 1, 0, 32, WD.highlight);
  p.vline(SIDE_X + SIDE_W - 2, 0, 32, WD.shadow).vline(SIDE_X + SIDE_W - 1, 0, 32, PW.deep);
  p.hline(SIDE_X + 2, 15, SIDE_W - 4, WD.shadow);
  // below the top, the edge's side drops to the ground behind the next piece
  p.rect(SIDE_X, 32, SIDE_W, h - 32, PW.shadow).vline(SIDE_X, 32, h - 32, PW.deep);
  p.vline(SIDE_X + SIDE_W - 1, 32, h - 32, PW.deep).hline(SIDE_X, h - 1, SIDE_W, PW.deep);
  return p;
}

export function woodWall(kind: WoodWallKind, look: WallLook = 'front'): Pix {
  if (look === 'side') return side(kind);
  const p = front(kind);
  if (look === 'corner') {
    // the top of the southward run, from this wall's cap to where the next tile's edge begins
    const end = Math.min(32, p.h);
    p.rect(SIDE_X, 2, SIDE_W, end - 2, WD.mid);
    p.vline(SIDE_X, 1, end - 1, PW.deep).vline(SIDE_X + 1, 2, end - 2, WD.highlight);
    p.vline(SIDE_X + SIDE_W - 2, 2, end - 2, WD.shadow).vline(SIDE_X + SIDE_W - 1, 1, end - 1, PW.deep);
  }
  return p;
}
