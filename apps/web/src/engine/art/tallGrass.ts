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
export const TALL_GRASS_FRAMES = 8;
export const TALL_GRASS_PARTED = TALL_GRASS_FRAMES;
export const TALL_GRASS_FRAME_MS = 150;
export const TALL_GRASS_WIND_FRAME_MS = 70;
/** Brushed grass stays parted a moment, then springs about before settling. */
export const TALL_GRASS_PART_MS = 220;
export const TALL_GRASS_SHAKE_MS = 560;
export const TALL_GRASS_SHAKE_FRAME_MS = 80;

const BLADES = 20;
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
      const x = cx + fan * 3.2 + (r(0) - 0.5) * 1.2;
      // outer blades root a little higher, so a tuft's foot is a ragged curve and not a ruled line
      const foot = TALL_GRASS_H - 1 - lift - Math.round(Math.abs(fan) * 2 + (fan === 0 ? 0 : r(4) * 2));
      const tall = Math.min(foot - 3, Math.round(height - Math.abs(fan) * 5 + (r(1) - 0.4) * 4));
      const side = cx < TALL_GRASS_W / 2 ? -1 : 1;
      // Rightward headroom keeps even the rightmost tuft safely inside TALL_GRASS_W - 2 while bending hard downwind
      const roomRight = Math.max(0.45, Math.min(1, (TALL_GRASS_W - 4 - cx) / 16));
      const gustBend = activeGust === 2 ? 3.2 * roomRight : activeGust === 1 ? 1.8 * roomRight : 0;
      // Smaller back-and-forth swing while leaning into a breeze so blades nod gently instead of shaking
      const oscAmp = activeGust === 2 ? 1.1 : activeGust === 1 ? 1.3 : 1.6;
      // Each blade has its own beat, and its tip trails its root, so a clump ripples and the blades flow into one another
      // instead of the whole tuft shifting at once. The root stays put; the tip swings most.
      const beat = turn + cx * 0.2 + variant + (r(6) - 0.5) * 1.1;
      const swayAt = (u: number) => (parted ? 0 : oscAmp * Math.sin(beat - u * 1.1) * Math.pow(u, 1.3));
      const baseFan = fan * (activeGust === 2 ? 4.8 : activeGust === 1 ? 5.4 : 6);
      const lean = baseFan + (r(2) - 0.5) * (activeGust > 0 ? 3.2 : 4) + (parted ? side * 3.5 : gustBend);
      const h = parted ? Math.round(tall * 0.94) : activeGust === 2 ? Math.round(tall * 0.94) : activeGust === 1 ? Math.round(tall * 0.97) : tall;
      // longer outer blades arch over with a gentle extra droop in a breeze
      const droop = Math.abs(fan) * 4 + r(5) * 2 + (activeGust === 2 ? 1.4 : activeGust === 1 ? 0.7 : 0);
      const light = r(3) > 0.5;
      // Smooth blades, not scratchy lines: each is a tapered ribbon, three pixels wide at the root and one at the tip,
      // with a lit left edge, a flat body and a shaded right edge. Back tufts sit a tone darker so the clump has depth.
      const back = lift >= 3;
      const body = back ? FO.mid : light ? FO.mid : GR.highlight;
      const lit = back ? GR.highlight : FO.highlight;
      const steps = h * 2;
      let prevX = NaN, prevY = NaN;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const bx = Math.max(2, Math.min(TALL_GRASS_W - 3, Math.round(x + lean * (activeGust > 0 ? Math.pow(u, 1.45) : u * u) + swayAt(u))));
        const y = Math.round(foot - h * u + droop * u * u * u);
        const half = Math.round(1.4 * Math.pow(1 - u, 0.9));
        // fill from the last sample's column too, so a fast-leaning blade stays one unbroken ribbon
        const from = y === prevY ? Math.min(bx, prevX) : bx, to = y === prevY ? Math.max(bx, prevX) : bx;
        for (let px = from - half; px <= to + half; px++) {
          const edgeL = half > 0 && px === from - half, edgeR = half > 0 && px === to + half;
          const c = u < 0.14 ? GR.mid : u > 0.86 ? lit : edgeL ? lit : edgeR && u < 0.7 ? GR.shadow : body;
          put(px, y, c);
        }
        prevX = bx;
        prevY = y;
      }
      if (variant === 2 && i === 2 && t % 2 === 0) {
        const tx = Math.max(1, Math.min(TALL_GRASS_W - 3, Math.round(x + lean + swayAt(1)))), ty = Math.round(foot - h + droop);
        put(tx, ty - 1, SW.cream);
        put(tx, ty, SW.mustard);
        put(tx + 1, ty, SW.mustard);
      }
    }
  }
  return p;
}
