// Trees drawn from code, the same way the character is: leaf clusters are shaded spheres in a depth buffer, boiled
// down to a few flat tones with an ink outline. A canopy is rendered once per sway frame (and per wind strength) with
// each cluster nudged by a whole pixel, higher clusters more than lower ones, so the sway steps like hand-drawn
// frames instead of smearing a sprite.
//
// Pure module: no Pixi imports, nothing random at draw time (every number comes from the tree's variant and shape).

import { PAL } from '../art/palette';

export type TreeVariant = 'oak' | 'pine' | 'birch';
export const TREE_VARIANTS: readonly TreeVariant[] = ['oak', 'pine', 'birch'];
/** Different silhouettes per variant, so a grove isn't a row of clones. */
export const SHAPES_PER_VARIANT = 3;

/** Frames in one sway cycle, and how long each is held (wall-clock). */
export const SWAY_FRAMES = 8;
export const SWAY_FRAME_MS = 380;
/** 0 = calm, 1 = a gust passing through. */
export type WindLevel = 0 | 1;
export const WIND_LEVELS = 2;
const AMPLITUDE: Record<WindLevel, number> = { 0: 1.5, 1: 3 };
/** Layouts are designed on a half-size grid and drawn at the game's 32 px density. */
const DETAIL = 2;
/** Canopy canvases, in multiples of the 32 px grid. */
const CANVAS: Record<TreeVariant, { w: number; h: number }> = {
  oak: { w: 128, h: 96 },
  pine: { w: 96, h: 128 },
  birch: { w: 96, h: 96 },
};

export interface TreePixels {
  w: number;
  h: number;
  /** Straight-alpha RGBA, row-major. */
  rgba: Uint8Array;
  /** Where the tree meets the ground (trunk) or the trunk (canopy): bottom-centre of the art. */
  baseX: number;
  baseY: number;
}

type Ramp = [number, number, number, number]; // lit to dark, 0xRRGGBB

interface Palette {
  leaves: Ramp;
  leafInk: number;
  bark: Ramp;
  barkInk: number;
}

const { foliage: FO, grass: GR, wood: WD, pubWood: PW, stone: ST, swatch: SW } = PAL;

const PALETTES: Record<TreeVariant, Palette> = {
  oak: {
    leaves: [FO.highlight, FO.mid, FO.shadow, FO.deep],
    leafInk: FO.deep,
    bark: [WD.highlight, WD.mid, WD.shadow, WD.deep],
    barkInk: WD.deep,
  },
  pine: {
    leaves: [SW.sage, GR.shadow, FO.shadow, FO.deep],
    leafInk: FO.deep,
    bark: [WD.mid, WD.shadow, PW.deep, WD.deep],
    barkInk: WD.deep,
  },
  birch: {
    leaves: [FO.highlight, GR.highlight, GR.mid, GR.shadow],
    leafInk: FO.deep,
    bark: [SW.cream, ST.highlight, ST.mid, ST.shadow],
    barkInk: ST.deep,
  },
};

// ---- small deterministic helpers
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const variantIndex = (v: TreeVariant) => TREE_VARIANTS.indexOf(v);

// ---- which tree stands where
export interface TreeLook {
  variant: TreeVariant;
  shape: number;
  /** Frames this tree is offset in the sway cycle, so the grove doesn't move in lockstep. */
  phase: number;
}

/** The same tile always grows the same tree. */
export function treeLook(tileX: number, tileY: number): TreeLook {
  const r = hash3(tileX, tileY, 17);
  const variant: TreeVariant = r < 0.5 ? 'oak' : r < 0.8 ? 'pine' : 'birch';
  return {
    variant,
    shape: Math.floor(hash3(tileX, tileY, 23) * SHAPES_PER_VARIANT),
    phase: Math.floor(hash3(tileX, tileY, 29) * SWAY_FRAMES),
  };
}

// ---- wind
/**
 * Calm or gust at a moment, for a tree at tileX. Gusts roll through the forest west to east, so neighbouring trees pick
 * them up a beat apart. Wall-clock in, no state.
 */
export function windAt(nowMs: number, tileX: number): WindLevel {
  const t = nowMs - tileX * 140;
  const g = (Math.sin(t / 6500) + Math.sin(t / 2300 + 1.7) * 0.6) / 1.6;
  return g > 0.55 ? 1 : 0;
}

/** The sway frame to show: steps on wall-clock time, offset by the tree's phase. */
export function swayFrameAt(nowMs: number, phase: number): number {
  const step = Math.floor(nowMs / SWAY_FRAME_MS) + phase;
  return ((step % SWAY_FRAMES) + SWAY_FRAMES) % SWAY_FRAMES;
}

// ---- leaf clusters
interface Blob {
  x: number;
  y: number;
  r: number;
  z: number;
  /** 0 at the lowest cluster, 1 at the highest: how far up the tree it sits. */
  up: number;
  phase: number;
}

interface CanopyLayout {
  w: number;
  h: number;
  blobs: Blob[];
  /** How far the foliage reaches down, so the art can be seated on the trunk. */
  bottom: number;
}

function finishLayout(
  variant: TreeVariant,
  designW: number,
  designH: number,
  design: { x: number; y: number; r: number }[],
  rng: () => number
): CanopyLayout {
  const { w, h } = CANVAS[variant];
  const padX = (w - designW * DETAIL) / 2, padY = (h - designH * DETAIL) / 2;
  const raw = design.map((b) => ({ x: b.x * DETAIL + padX, y: b.y * DETAIL + padY, r: b.r * DETAIL }));
  const ys = raw.map((b) => b.y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys), span = Math.max(1, yMax - yMin);
  const blobs = raw.map((b) => ({
    ...b,
    z: b.y * 0.1 + rng() * 0.5 * DETAIL,
    up: (yMax - b.y) / span,
    phase: rng() * 1.2,
  }));
  return { w, h, blobs, bottom: Math.round(Math.max(...raw.map((b) => b.y + b.r))) };
}

function layoutFor(variant: TreeVariant, shape: number): CanopyLayout {
  const rng = mulberry32(variantIndex(variant) * 1000 + shape * 7919 + 11);
  const jit = (s: number) => (rng() - 0.5) * 2 * s;

  if (variant === 'oak') {
    const CX = 26, CY = 24;
    // a full round crown: three rows of clusters, the middle one widest
    const spec: [number, number, number][] = [
      [-9, 6, 8], [9, 6, 8], [0, 7, 8.5],
      [-11, -1, 8], [11, -1, 8], [0, -2, 10],
      [-5, -10, 7.5], [6, -9, 7],
    ];
    // shape 0 is round, 1 a broad low crown leaning one way, 2 a taller, narrower one
    const sx = [1, 1.06, 0.9][shape] ?? 1, sy = [1, 0.88, 1.08][shape] ?? 1, lean = [0, 2, -1.5][shape] ?? 0;
    return finishLayout(variant, 52, 47, spec.map(([dx, dy, r]) => ({
      x: CX + dx * sx + jit(1.5) + lean * (dy < 0 ? 1 : 0.3),
      y: CY + 1 + dy * sy + jit(1.5),
      r: r + jit(0.8) + (shape === 1 && dx > 0 ? 0.8 : 0),
    })), rng);
  }

  if (variant === 'birch') {
    const CX = 20, CY = 22;
    // a lighter, narrower, airier crown
    const spec: [number, number, number][] = [
      [-6, 8, 6], [6, 8, 6], [0, 9, 6.5],
      [-8, -1, 6], [8, -1, 6], [0, -3, 7.5],
      [-3, -11, 5.5], [4, -10, 5],
    ];
    const sx = [1, 1.1, 0.85][shape] ?? 1, sy = [1, 0.9, 1.06][shape] ?? 1;
    return finishLayout(variant, 40, 44, spec.map(([dx, dy, r]) => ({
      x: CX + dx * sx + jit(1.4) + (shape === 2 ? 1 : 0),
      y: CY + dy * sy + jit(1.4),
      r: r + jit(0.7),
    })), rng);
  }

  // pine: tiers of drooping branches, widest at the bottom
  const CX = 22, SPACING = 4.6;
  // shape 0 is the classic spire, 1 has a short first tier and a broad skirt, 2 is slimmer all the way down
  const half = [[1, 2, 2, 3], [1, 1, 3, 3], [1, 1, 2, 2]][shape] ?? [1, 2, 2, 3];
  const raw: { x: number; y: number; r: number }[] = [{ x: CX + jit(0.4), y: 6, r: 3.8 }];
  half.forEach((m, k) => {
    const tierY = 12 + k * 10 + (shape === 1 ? k * 0.8 : 0);
    for (let i = -m; i <= m; i++) {
      raw.push({
        x: CX + i * SPACING + jit(0.6),
        y: tierY + 4 + Math.abs(i) * 1.8 + jit(0.5),
        r: 4.6 - Math.abs(i) * 0.2 + jit(0.3),
      });
    }
  });
  return finishLayout(variant, 44, 60, raw, rng);
}

/** Pixel rows the foliage reaches down to, and the sprite size, for placing a canopy over its trunk. */
export function canopyMetrics(variant: TreeVariant, shape: number): { w: number; h: number; bottom: number } {
  const l = layoutFor(variant, shape);
  return { w: l.w, h: l.h, bottom: l.bottom };
}

// ---- rendering
const LIGHT = (() => {
  const v = [-0.5, -0.65, 0.58], n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
})();

const toneOf = (v: number) => (v > 0.72 ? 0 : v > 0.32 ? 1 : v > -0.12 ? 2 : 3);

function put(buf: Uint8Array, w: number, x: number, y: number, rgb: number, a = 255) {
  const o = (y * w + x) * 4;
  buf[o] = (rgb >>> 16) & 255;
  buf[o + 1] = (rgb >>> 8) & 255;
  buf[o + 2] = rgb & 255;
  buf[o + 3] = a;
}

/** One frame of a tree's canopy. */
export function renderCanopy(variant: TreeVariant, shape: number, frame: number, wind: WindLevel): TreePixels {
  const L = layoutFor(variant, shape), pal = PALETTES[variant];
  const { w, h } = L, N = w * h;
  const Z = new Float32Array(N).fill(-1e9), ID = new Int16Array(N).fill(-1);
  const V = new Float32Array(N), SH = new Float32Array(N);
  const amp = AMPLITUDE[wind], ang = (Math.PI * 2 * frame) / SWAY_FRAMES;

  L.blobs.forEach((b, id) => {
    const wt = 0.3 + 0.7 * b.up;
    const dx = Math.round(amp * wt * Math.sin(ang - b.up * 0.8 + b.phase));
    const dy = Math.round(amp * 0.35 * wt * Math.sin(2 * ang + b.phase));
    const cx = b.x + dx, cy = b.y + dy, r = b.r;
    // the leaf texture is anchored to the cluster, so it travels with it
    const ox = Math.round(cx), oy = Math.round(cy);
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
        const ddx = x - cx, ddy = y - cy, d2 = ddx * ddx + ddy * ddy;
        if (d2 > r * r) continue;
        const dz = Math.sqrt(r * r - d2), z = b.z + dz, i = y * w + x;
        if (z <= Z[i]) continue;
        const lit = (ddx / r) * LIGHT[0] + (ddy / r) * LIGHT[1] + (dz / r) * LIGHT[2];
        const lx = x - ox, ly = y - oy;
        const fine = hash3(lx >> 1, ly >> 1, id), clump = hash3(lx >> 2, ly >> 2, id + 41);
        Z[i] = z;
        ID[i] = id;
        V[i] = lit + (fine - 0.5) * 0.3 + (clump - 0.5) * 0.3;
        SH[i] = hash3((lx >> 1) * 7 + 3, (ly >> 1) * 5 + 1, id + 31);
      }
    }
  });

  const tone = new Int8Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (ID[i] < 0) continue;
    let t = toneOf(V[i]);
    // leaves catching the light as the crown moves: a few pixels per frame step up a tone
    if (t >= 1 && Math.floor(SH[i] * SWAY_FRAMES * 2) === frame) t -= 1;
    tone[i] = t;
  }
  // where one cluster passes well in front of another, the one behind drops to its darkest tone: a line between clusters
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (ID[i] < 0) continue;
      for (const j of [x + 1 < w ? i + 1 : -1, y + 1 < h ? i + w : -1]) {
        if (j < 0 || ID[j] < 0 || ID[j] === ID[i]) continue;
        if (Math.abs(Z[i] - Z[j]) > 1.4 * DETAIL) tone[Z[i] < Z[j] ? i : j] = 3;
      }
    }
  }

  const rgba = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) if (tone[i] >= 0) put(rgba, w, i % w, (i / w) | 0, pal.leaves[tone[i]]);
  // the outline goes around the outside
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (ID[i] >= 0) continue;
      if ((x > 0 && ID[i - 1] >= 0) || (x < w - 1 && ID[i + 1] >= 0) || (y > 0 && ID[i - w] >= 0) || (y < h - 1 && ID[i + w] >= 0)) {
        put(rgba, w, x, y, pal.leafInk);
      }
    }
  }
  return { w, h, rgba, baseX: w / 2, baseY: L.bottom };
}

/** The trunk: 32 px wide so it fits its tile. The renderer lays its contact shadow. Static. */
export function renderTrunk(variant: TreeVariant, shape: number): TreePixels {
  const pal = PALETTES[variant];
  const w = 32, h = variant === 'pine' ? 60 : 56, baseY = h - 8, cx = 15.5;
  const rgba = new Uint8Array(w * h * 4);
  const baseHalf = variant === 'oak' ? 5.4 : variant === 'pine' ? 4.2 : 3.8;

  const solid = new Uint8Array(w * h);
  const centre = (y: number) => cx + Math.sin(y * 0.11 + shape * 1.7) * 1.4 * (variant === 'pine' ? 0.4 : 1);
  for (let y = 0; y <= baseY; y++) {
    const flare = y > baseY - 8 ? (y - (baseY - 8)) * 0.4 : 0;
    const half = baseHalf + flare;
    const c = centre(y);
    for (let x = Math.floor(c - half - 1); x <= Math.ceil(c + half + 1); x++) {
      if (x < 1 || x > w - 2) continue;
      const t = (x + 0.5 - c - 0.5) / half;
      if (Math.abs(t) > 1) continue;
      let tn = t < -0.45 ? 0 : t < 0.2 ? 1 : t < 0.7 ? 2 : 3;
      // bark: streaks running up the trunk
      const streak = hash3(x >> 1, y >> 2, 53 + shape);
      if (streak < 0.2 || (((x >> 1) * 3 + shape) % 5 === 0 && streak < 0.55)) tn = Math.min(3, tn + 1);
      if (y > baseY - 4) tn = Math.min(3, tn + 1); // roots in the shade
      let colour = pal.bark[tn];
      // birch: dark marks across the white bark
      if (variant === 'birch' && hash3(y >> 1, shape, 61) < 0.22 && Math.abs(t) < 0.75 && (y >> 1) % 2 === 0) colour = pal.barkInk;
      put(rgba, w, x, y, colour);
      solid[y * w + x] = 1;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (solid[y * w + x]) continue;
      if ((x > 0 && solid[y * w + x - 1]) || (x < w - 1 && solid[y * w + x + 1]) || (y > 0 && solid[(y - 1) * w + x]) || (y < h - 1 && solid[(y + 1) * w + x])) {
        put(rgba, w, x, y, pal.barkInk);
      }
    }
  }
  return { w, h, rgba, baseX: w / 2, baseY: h };
}
