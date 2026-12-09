// A tile of tall grass to wade through: clumps of blades that lean with the breeze and part when someone pushes in. The
// map draws two rows of it per tile, one behind and one in front of whoever stands there. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3 } from './pix';

const { foliage: FO, grass: GR, swatch: SW } = PAL;

/** Wider than its tile, so neighbouring clumps run into each other. */
export const TALL_GRASS_W = 42;
export const TALL_GRASS_H = 30;
export const TALL_GRASS_VARIANTS = 3;
/** Frames of the breeze; the one after them is the grass pushed apart. */
export const TALL_GRASS_FRAMES = 4;
export const TALL_GRASS_PARTED = TALL_GRASS_FRAMES;
export const TALL_GRASS_FRAME_MS = 300;
export const TALL_GRASS_WIND_FRAME_MS = 140;
/** Brushed grass stays parted a moment, then springs about before settling. */
export const TALL_GRASS_PART_MS = 220;
export const TALL_GRASS_SHAKE_MS = 560;
export const TALL_GRASS_SHAKE_FRAME_MS = 80;

const BLADES = 26;
/** Tufts the blades grow from: across the picture, how far their foot sits above its bottom, and how tall they stand. */
const TUFTS = [
  [9, 3, 16],
  [17, 0, 19],
  [25, 5, 22],
  [33, 1, 15],
] as const;

/** The picture to show: `brushedAt` is when someone last pushed through, on the same clock as `nowMs`. */
export function tallGrassFrame(nowMs: number, phase: number, brushedAt: number, windy = false): number {
  const since = nowMs - brushedAt;
  if (since >= 0 && since < TALL_GRASS_PART_MS) return TALL_GRASS_PARTED;
  const step =
    since >= 0 && since < TALL_GRASS_SHAKE_MS
      ? TALL_GRASS_SHAKE_FRAME_MS
      : windy
        ? TALL_GRASS_WIND_FRAME_MS
        : TALL_GRASS_FRAME_MS;
  return (Math.floor(nowMs / step) + phase) % TALL_GRASS_FRAMES;
}

export function tallGrass(variant: number, frame: number, gust: 0 | 1 | 2 = 0): Pix {
  const p = new Pix(TALL_GRASS_W, TALL_GRASS_H);
  const parted = frame === TALL_GRASS_PARTED;
  const activeGust = parted ? 0 : gust;
  const turn = (Math.PI * 2 * frame) / TALL_GRASS_FRAMES;
  const put = (x: number, y: number, c: number) => {
    if (x > 0 && x < TALL_GRASS_W - 1 && y > 0 && y < TALL_GRASS_H) p.set(x, y, c);
  };
  // the tufts further back first, so nearer blades cross in front of them
  const order = TUFTS.map((_, i) => i).sort((a, b) => TUFTS[b]![1] - TUFTS[a]![1]);
  for (const t of order) {
    const [mid, lift, height] = TUFTS[t]!;
    const cx = mid + Math.round((hash3(variant, t, 90) - 0.5) * 4);
    const per = Math.ceil(BLADES / TUFTS.length);
    for (let i = 0; i < per; i++) {
      const r = (k: number) => hash3(i + t * 11, variant, 80 + k);
      const fan = (i / (per - 1)) * 2 - 1; // -1 the leftmost blade of the tuft, 1 the rightmost
      const x = cx + fan * 2.5 + (r(0) - 0.5) * 2;
      // outer blades root a little higher, so a tuft's foot is a ragged curve and not a ruled line
      const foot = TALL_GRASS_H - 1 - lift - Math.round(Math.abs(fan) * 2 + r(4) * 2);
      const tall = Math.min(foot - 3, Math.round(height - Math.abs(fan) * 6 + (r(1) - 0.4) * 8));
      const side = cx < TALL_GRASS_W / 2 ? -1 : 1;
      // Rightward headroom keeps even the rightmost tuft safely inside TALL_GRASS_W - 2 while bending hard downwind
      const roomRight = Math.max(0.45, Math.min(1, (TALL_GRASS_W - 4 - cx) / 16));
      const gustBend = activeGust === 2 ? 3.2 * roomRight : activeGust === 1 ? 1.8 * roomRight : 0;
      // Smaller back-and-forth swing while leaning into a breeze so blades nod gently instead of shaking
      const oscAmp = activeGust === 2 ? 1.1 : activeGust === 1 ? 1.3 : 1.8;
      const breeze = Math.sin(turn + cx * 0.2 + variant) * oscAmp + gustBend;
      const baseFan = fan * (activeGust === 2 ? 4.8 : activeGust === 1 ? 5.4 : 6);
      const lean = baseFan + (r(2) - 0.5) * (activeGust > 0 ? 3.2 : 4) + (parted ? side * 3.5 : breeze);
      const h = parted ? Math.round(tall * 0.94) : activeGust === 2 ? Math.round(tall * 0.94) : activeGust === 1 ? Math.round(tall * 0.97) : tall;
      // longer outer blades arch over with a gentle extra droop in a breeze
      const droop = Math.abs(fan) * 4 + r(5) * 2 + (activeGust === 2 ? 1.4 : activeGust === 1 ? 0.7 : 0);
      const light = r(3) > 0.5;
      const steps = h * 2;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const bx = Math.max(1, Math.min(TALL_GRASS_W - 2, Math.round(x + lean * (activeGust > 0 ? Math.pow(u, 1.45) : u * u))));
        const y = Math.round(foot - h * u + droop * u * u * u);
        // the foot is the meadow's own green, so the clump grows out of the ground
        const c = u < 0.2 ? GR.mid : u < 0.65 ? (light ? FO.mid : GR.highlight) : light ? FO.highlight : GR.highlight;
        put(bx, y, c);
        // thicker low down, with a shaded edge that gives out before the tip
        if (u > 0.08 && u < 0.5) put(bx + 1, y, GR.shadow);
      }
      if (variant === 2 && i === 2 && t % 2 === 0) {
        const tx = Math.max(1, Math.min(TALL_GRASS_W - 3, Math.round(x + lean))), ty = Math.round(foot - h + droop);
        put(tx, ty - 1, SW.cream);
        put(tx, ty, SW.mustard);
        put(tx + 1, ty, SW.mustard);
      }
    }
    // short sprigs scattered round the foot break up its edge
    for (let k = 0; k < 4; k++) {
      const sx = Math.round(cx + (hash3(k, t + variant * 5, 95) - 0.5) * 12);
      const sy = TALL_GRASS_H - 1 - Math.round(lift * hash3(k, t, 96) + hash3(k, variant, 97) * 2);
      put(sx, sy, GR.shadow);
      put(sx, sy - 1, GR.highlight);
      put(sx + (k % 2 ? 1 : -1), sy - 2, GR.highlight);
    }
  }
  return p;
}
