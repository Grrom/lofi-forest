// Bushes to wade through in three sizes and three kinds, each swaying in the breeze. Ground shadows are drawn by the map, not
// here. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3, type Ramp } from './pix';

const { foliage: FO, swatch: SW, brick: BR } = PAL;

/** Leafy, berried and flowering. */
export const BUSH_VARIANTS = 3;
export const BUSH_FRAMES = 4;
export const BUSH_FRAME_MS = 320;
/** A brushed bush runs through its sway quickly for a moment. */
export const BUSH_SHAKE_MS = 420;
export const BUSH_SHAKE_FRAME_MS = 70;

export const BUSH_SIZES = {
  small: { w: 32, h: 32 },
  medium: { w: 48, h: 42 },
  large: { w: 64, h: 56 },
} as const;
export type BushSize = keyof typeof BUSH_SIZES;

/** Clumps of leaves, back to front: centre, radii, and how far each one sways. */
type Clump = [cx: number, cy: number, rx: number, ry: number, sway: number];
const CLUMPS: Record<BushSize, Clump[]> = {
  small: [
    [12, 18, 6, 6, 0.8],
    [20, 17, 6, 6, 1],
    [16, 13, 6, 6, 1.4],
    [10, 23, 5, 5, 0.4],
    [22, 23, 5, 5, 0.4],
    [16, 23, 7, 6, 0.6],
  ],
  medium: [
    [18, 20, 8, 8, 1.1],
    [31, 19, 8, 8, 1.3],
    [24, 12, 8, 8, 1.7],
    [12, 28, 8, 8, 0.6],
    [36, 29, 8, 7, 0.6],
    [21, 30, 8, 8, 0.7],
    [29, 32, 9, 7, 0.5],
  ],
  large: [
    [22, 25, 9, 9, 1.3],
    [42, 23, 9, 9, 1.4],
    [32, 13, 10, 9, 2],
    [14, 36, 9, 9, 0.8],
    [50, 37, 9, 9, 0.8],
    [31, 27, 10, 9, 1.2],
    [13, 45, 8, 8, 0.4],
    [51, 45, 8, 8, 0.4],
    [24, 42, 10, 10, 0.6],
    [41, 44, 11, 9, 0.5],
  ],
};

export function bush(variant: number, frame: number, size: BushSize = 'small', gust: 0 | 1 | 2 = 0): Pix {
  const { w, h } = BUSH_SIZES[size];
  const p = new Pix(w, h);
  const ramp: Ramp = [FO.highlight, FO.mid, FO.mid, FO.shadow];
  const turn = (Math.PI * 2 * frame) / BUSH_FRAMES;
  CLUMPS[size].forEach(([cx, cy, rx, ry, sway], i) => {
    const gustBias = gust === 2 ? sway * 1.0 : gust === 1 ? sway * 0.55 : 0;
    const amp = sway * 0.75;
    const dx = Math.round(gustBias + Math.sin(turn + i * 0.9 + variant) * amp);
    // Keep leaf tips (lx + 1) + 1px selOut inside [1..w-2] so no pixel ever touches 0 or w-1
    const minCenter = Math.ceil(rx) + 3;
    const maxCenter = w - 4 - Math.ceil(rx);
    const rawX = cx - 1 + dx + Math.round((hash3(variant, i, 70) - 0.5) * 2);
    const x = gust > 0 ? Math.max(minCenter, Math.min(maxCenter, rawX)) : rawX;
    const y = cy + Math.round((hash3(variant, i, 71) - 0.5) * 2);
    // leaves: the clump's tones broken up, moving with the clump
    p.ball(x, y, rx, ry, ramp, (px, py, tone) => {
      const n = hash3((px - x + 32) >> 1, (py - y + 32) >> 1, 72 + i + variant * 7);
      return n < 0.14 ? ramp[Math.min(3, tone + 1)]! : n > 0.88 ? ramp[Math.max(0, tone - 1)]! : null;
    });
    // leaf tips round the upper edge, so the outline is leafy rather than round
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * (1.02 + (k / 6) * 0.96);
      const lx = Math.round(x + Math.cos(a) * rx), ly = Math.round(y + Math.sin(a) * ry);
      const side = Math.cos(a) < 0 ? -1 : 1;
      // a little pointed leaf: two pixels at the root, one at the tip
      p.rect(lx - 1, ly, 3, 2, k < 4 ? FO.highlight : FO.mid).set(lx + side, ly - 1, k < 4 ? FO.highlight : FO.mid);
    }
    if (variant === 0 || i === 0) return;
    for (let k = 0; k < 2; k++) {
      const bx = x + Math.round((hash3(i, k, 73 + variant) - 0.5) * rx);
      const by = y + Math.round((hash3(i, k, 74 + variant) - 0.5) * ry);
      if (variant === 1) p.rect(bx, by, 2, 2, SW.berry).set(bx, by, BR.highlight);
      else p.rect(bx - 1, by, 3, 1, SW.cream).rect(bx, by - 1, 1, 3, SW.cream).set(bx, by, SW.mustard);
    }
  });
  return selOut(p, true);
}
