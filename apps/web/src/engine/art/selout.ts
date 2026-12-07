// Selective outlines ("sel-out"): each outline pixel takes its colour from the fill beside it, not from one ink. The
// maths mixes freely, then snaps to the shared palette. Also soft inner pixels for curved silhouettes. Pure: no Pixi.
import { PAL } from './palette';
import { mix, type Pix, type Rgb } from './pix';

const PALETTE: Rgb[] = [...new Set(Object.values(PAL).flatMap((tones) => Object.values(tones as Record<string, Rgb>)))];
const COOL_INK: Rgb = 0x1a1528; // only ever a mixing target; results are palette colours

const channels = (c: Rgb) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const;
const luma = (c: Rgb) => {
  const [r, g, b] = channels(c);
  return 0.3 * r + 0.59 * g + 0.11 * b;
};

/** The palette colour closest to `c`, among those no brighter than `maxLuma`. */
function snap(c: Rgb, maxLuma = 255): Rgb {
  const [r, g, b] = channels(c);
  let best: Rgb = PAL.outline.character, bestD = Infinity;
  for (const p of PALETTE) {
    if (luma(p) > maxLuma) continue;
    const [pr, pg, pb] = channels(p);
    const d = 2 * (r - pr) ** 2 + 4 * (g - pg) ** 2 + 3 * (b - pb) ** 2;
    if (d < bestD) [best, bestD] = [p, d];
  }
  return best;
}

/**
 * The outline colour beside a fill: about half as bright, leaning cool indigo in shadow, or (`lit`, a top-left edge)
 * a little lighter and leaning warm gold.
 */
export function getSelOutColor(base: Rgb, lit = false): Rgb {
  const dark = mix(base, 0x000000, lit ? 0.45 : 0.55);
  const hued = lit ? mix(dark, PAL.swatch.mustard, 0.15) : mix(dark, COOL_INK, 0.3);
  return snap(hued, luma(base) * 0.75);
}

/** The tone halfway between a fill and its outline, for the inside corner of a stair step. */
export function getInnerAAColor(fill: Rgb): Rgb {
  return snap(mix(fill, getSelOutColor(fill), 0.5), luma(fill));
}

/**
 * Outline a picture held as one fill colour per pixel (-1 = empty). Returns the pixels to repaint, by index: the ring
 * of empty pixels round the shape, and with `soften`, the fill at the tip of each stair step it approves.
 */
export function selOutPixels(fill: ArrayLike<number>, w: number, soften?: (i: number) => boolean): Map<number, Rgb> {
  const h = fill.length / w;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : fill[y * w + x]!);
  const out = new Map<number, Rgb>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const up = at(x, y - 1), down = at(x, y + 1), left = at(x - 1, y), right = at(x + 1, y), own = at(x, y);
      if (own < 0) {
        // fill below or to the right only: this edge faces the light
        const lit = up < 0 && left < 0;
        const beside = (lit ? [down, right] : [up, left, right, down]).find((c) => c >= 0);
        if (beside !== undefined) out.set(y * w + x, getSelOutColor(beside, lit));
      } else if (soften?.(y * w + x)) {
        const corner = (up < 0) !== (down < 0) && (left < 0) !== (right < 0);
        if (corner) out.set(y * w + x, getInnerAAColor(own));
      }
    }
  }
  return out;
}

/** Selectively outline a finished drawing, in place. */
export function selOut(p: Pix, soften = false): Pix {
  const fill = Array.from({ length: p.w * p.h }, (_, i) => p.get(i % p.w, (i / p.w) | 0));
  for (const [i, c] of selOutPixels(fill, p.w, soften ? () => true : undefined)) p.set(i % p.w, (i / p.w) | 0, c);
  return p;
}
