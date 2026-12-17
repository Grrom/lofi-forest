// How a swimmer sits in the water and what the water does around them: sink depth, entry splash, ripple rings.
// Pure and driven by wall-clock ages: no Pixi, no clock, no randomness.

import { ART_PALETTE } from '@lofi/shared';

/** Where the water surface crosses a swimmer, in px above (negative) their ground point. */
export const WATERLINE_Y = -2;
/** How far the figure is lowered while swimming, which leaves head, shoulders and arms above the waterline. */
export const SINK_PX = 15;

export type SplashSize = 'small' | 'big';
/** How much water something throws up. `tiny` is a frog. */
export type SplashScale = SplashSize | 'tiny';

const ENTRY = {
  small: { plungeMs: 260, dunkPx: 0 },
  big: { plungeMs: 760, dunkPx: 10 },
} as const;

/** Whole pixels the figure is lowered by, `ageMs` after entering the water. A jump dunks deeper, then floats back up. */
export function sinkAt(ageMs: number, size: SplashSize): number {
  const { plungeMs, dunkPx } = ENTRY[size];
  const t = Math.min(1, Math.max(0, ageMs / plungeMs));
  if (t >= 1) return SINK_PX;
  if (dunkPx === 0) return Math.round(SINK_PX * t * (2 - t));
  const DOWN = 0.22;
  if (t < DOWN) {
    const u = t / DOWN;
    return Math.round((SINK_PX + dunkPx) * u * (2 - u));
  }
  const u = (t - DOWN) / (1 - DOWN);
  return Math.round(SINK_PX + dunkPx * (1 - u * u * (3 - 2 * u)));
}

/** The same ring the ducks leave. */
export const RING_LIFE_MS = 1050;
export function ringShape(ageMs: number): { rx: number; ry: number; alpha: number } | null {
  if (ageMs < 0 || ageMs >= RING_LIFE_MS) return null;
  const t = ageMs / RING_LIFE_MS;
  return { rx: 7 + t * 9, ry: 3 + t * 5, alpha: (1 - t) * 0.5 };
}

/** Time between rings while the swimmer is moving. */
export const RIPPLE_PERIOD_MS = 520;

export interface SplashPixel {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  alpha: number;
  /** Lies flat on the water surface, so it is only drawn where there is water. */
  onWater?: boolean;
}

export interface SplashRing {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

const SPLASH = {
  tiny: { drops: 7, rise: 10, spread: 10, columns: 5, columnH: 6, rings: 2, crownMs: 230, crownHalfW: 6 },
  small: { drops: 9, rise: 16, spread: 17, columns: 5, columnH: 8, rings: 2, crownMs: 280, crownHalfW: 10 },
  big: { drops: 26, rise: 36, spread: 34, columns: 9, columnH: 22, rings: 3, crownMs: 430, crownHalfW: 15 },
} as const;

export const SPLASH_LIFE_MS: Record<SplashScale, number> = { tiny: 1250, small: 1300, big: 1700 };

function hash(a: number, b: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * The splash `ageMs` after it started, relative to the point of entry on the surface (y up is negative):
 * a crown of water that shoots up and collapses, droplets thrown on arcs that leave a fleck where they land,
 * and rings spreading out one after another.
 */
export function sampleSplash(
  ageMs: number,
  size: SplashScale,
  still = false
): { pixels: SplashPixel[]; rings: SplashRing[] } {
  const pixels: SplashPixel[] = [];
  const rings: SplashRing[] = [];
  if (ageMs < 0 || ageMs >= SPLASH_LIFE_MS[size]) return { pixels, rings };
  const s = SPLASH[size];
  const W = ART_PALETTE.water;

  for (let i = 0; i < s.rings; i++) {
    const t = (ageMs - i * 190) / 1050;
    if (t < 0 || t >= 1) continue;
    const e = t * (2 - t);
    rings.push({ x: 0, y: 0, rx: 5 + e * s.spread, ry: 2 + e * s.spread * 0.48, alpha: (1 - t) * 0.6 });
  }
  if (still) return { pixels, rings };

  const { crownMs } = s;
  if (ageMs < crownMs) {
    const up = Math.sin((ageMs / crownMs) * Math.PI);
    const half = (s.columns - 1) / 2;
    for (let c = 0; c < s.columns; c++) {
      const off = (c - half) / half;
      // taller at the edges of the body than straight through it, like a crown
      const shape = 0.55 + 0.45 * Math.abs(off);
      const h = Math.round(up * s.columnH * shape * (0.75 + 0.25 * hash(c, 11)));
      if (h < 1) continue;
      const x = Math.round(off * s.crownHalfW * (0.8 + 0.4 * (ageMs / crownMs)));
      // each jet fans outward as it rises, so the crown opens like a bowl
      for (let k = 0; k < h; k += 2) {
        pixels.push({
          x: x - 1 + Math.round(off * k * 0.55),
          y: -k - 2,
          w: k < h / 2 ? 2 : 1,
          h: 2,
          color: k + 2 >= h ? ART_PALETTE.swatch.cream : W.shimmer,
          alpha: 0.95,
        });
      }
    }
  }

  const G = 330; // px/s²
  for (let d = 0; d < s.drops; d++) {
    const t = (ageMs - hash(d, 3) * 90) / 1000;
    if (t < 0) continue;
    const vy = Math.sqrt(2 * G * s.rise * (0.35 + 0.65 * hash(d, 5)));
    const vx = (hash(d, 7) * 2 - 1) * s.spread * 2.1;
    const depth = (hash(d, 9) * 2 - 1) * s.spread * 0.3;
    const flight = (2 * vy) / G;
    const px = size === 'big' && d % 3 === 0 ? 2 : 1;
    if (t < flight) {
      const height = vy * t - (G * t * t) / 2;
      pixels.push({
        x: Math.round(vx * t),
        y: Math.round(depth * (t / flight) - height),
        w: px,
        h: px + (Math.abs(vy - G * t) > 90 ? 1 : 0),
        color: d % 2 ? W.shimmer : ART_PALETTE.swatch.cream,
        alpha: 1,
      });
    } else {
      const u = (t - flight) / 0.28;
      if (u >= 1) continue;
      const r = 1 + Math.round(u * 3);
      const x = Math.round(vx * flight);
      const y = Math.round(depth);
      const alpha = 0.7 * (1 - u);
      pixels.push({ x: x - r, y, w: 1, h: 1, color: W.shimmer, alpha, onWater: true });
      pixels.push({ x: x + r, y, w: 1, h: 1, color: W.shimmer, alpha, onWater: true });
    }
  }
  return { pixels, rings };
}

export const EXIT_LIFE_MS = 1300;
/** You have to have been in this long for getting out to splash, so dithering on the bank stays quiet. */
export const EXIT_MIN_SWIM_MS = 400;

/** Rings left in the water where someone climbed out, relative to that spot. */
export function sampleExitRings(ageMs: number): SplashRing[] {
  const rings: SplashRing[] = [];
  for (let i = 0; i < 2; i++) {
    const t = (ageMs - i * 220) / 1050;
    if (t < 0 || t >= 1) continue;
    const e = t * (2 - t);
    rings.push({ x: 0, y: 0, rx: 6 + e * 18, ry: 3 + e * 9, alpha: (1 - t) * 0.55 });
  }
  return rings;
}

/**
 * Water running off someone who just climbed out, relative to their feet: drops let go of the body one after another,
 * fall, and leave a brief fleck at foot level. Thickest at first, then a last few.
 */
export function sampleDrips(ageMs: number, still = false): SplashPixel[] {
  const pixels: SplashPixel[] = [];
  if (still || ageMs < 0 || ageMs >= EXIT_LIFE_MS) return pixels;
  const W = ART_PALETTE.water;
  const G = 420; // px/s²
  for (let d = 0; d < 22; d++) {
    const t = (ageMs - hash(d, 21) ** 2 * 850) / 1000;
    if (t < 0) continue;
    const from = 8 + hash(d, 23) * 26;
    const x = Math.round((hash(d, 25) * 2 - 1) * 11);
    const landY = Math.round(hash(d, 27) * 4 - 1);
    const fall = Math.sqrt((2 * (from + landY)) / G);
    if (t < fall) {
      pixels.push({
        x,
        y: Math.round(-from + (G * t * t) / 2),
        w: 1,
        h: t > fall / 2 ? 3 : 2,
        color: d % 2 ? W.shimmer : ART_PALETTE.swatch.cream,
        alpha: 0.95,
      });
    } else {
      const u = (t - fall) / 0.22;
      if (u >= 1) continue;
      const r = 1 + Math.round(u * 2);
      const alpha = 0.75 * (1 - u);
      pixels.push({ x: x - r, y: landY, w: 1, h: 1, color: W.shimmer, alpha });
      pixels.push({ x: x + r, y: landY, w: 1, h: 1, color: W.shimmer, alpha });
    }
  }
  return pixels;
}
