// Trees drawn from code, the same way the character is: leaf clumps are shaded shapes in a depth buffer, boiled
// down to a few flat tones with a hue-matched selective outline and multi-pixel pixel-art slope anti-aliasing. Trunks,
// limbs and roots are tapered strokes in the static trunk sprite. A canopy is rendered once per sway frame (and per
// wind strength) with each cluster nudged by a whole pixel, higher clusters more than lower ones, so the sway steps
// like hand-drawn frames instead of smearing a sprite.
//
// Pure module: no Pixi imports, nothing random at draw time (every number comes from the tree's variant and shape).

import { PAL } from '../art/palette';
import { DEFAULT_WIND_PROFILE, evaluateWind, type WindProfile } from '../wind';

export type TreeVariant = 'oak' | 'pine' | 'willow' | 'birch' | 'cedar';
export const TREE_VARIANTS: readonly TreeVariant[] = ['oak', 'pine', 'willow', 'birch', 'cedar'];
/** Two silhouettes per kind, so a grove isn't a row of clones. */
export const SHAPES_PER_VARIANT = 2;

/** Frames in one sway cycle, and how long each is held (wall-clock). */
export const SWAY_FRAMES = 16;
export const SWAY_FRAME_MS = 125;
export const WINDY_SWAY_FRAME_MS = 98;
/** 0 = calm, 1 = light breeze, 2 = strong wind gust leaning downwind. */
export type WindLevel = 0 | 1 | 2;
export const WIND_LEVELS = 3;
const AMPLITUDE: Record<WindLevel, number> = { 0: 1, 1: 1.6, 2: 2.2 };
const DOWNWIND_LEAN: Record<WindLevel, number> = { 0: 0, 1: 1.4, 2: 2.6 };
/** The roots meet the ground this many px above the bottom of the trunk sprite. */
export const ROOT_MARGIN = 13;
/** Trees are designed in smaller units and drawn this much larger, still one art pixel per pixel. */
export const TREE_SCALE = 1.6;

/**
 * Canvas sizes. Designs are measured from the foot of the tree: x across from the trunk, `up` above the ground.
 * `canopyUp` is how high above the ground the top row of the canopy canvas is.
 */
const DESIGN: Record<TreeVariant, { cw: number; ch: number; canopyUp: number; tw: number; th: number }> = {
  oak: { cw: 160, ch: 136, canopyUp: 156, tw: 128, th: 112 },
  pine: { cw: 96, ch: 160, canopyUp: 174, tw: 48, th: 48 },
  willow: { cw: 144, ch: 144, canopyUp: 148, tw: 96, th: 104 },
  birch: { cw: 96, ch: 152, canopyUp: 176, tw: 64, th: 160 },
  cedar: { cw: 144, ch: 144, canopyUp: 168, tw: 96, th: 160 },
};

const grow = (n: number) => 2 * Math.ceil((n * TREE_SCALE) / 2);
/** The canvases as drawn. */
const SIZE = Object.fromEntries(
  TREE_VARIANTS.map((v) => {
    const d = DESIGN[v];
    // a trunk keeps its root margin below the foot, whatever the scale; asset pictures are at most 256 rows
    return [v, { cw: grow(d.cw), ch: grow(d.ch), canopyUp: grow(d.canopyUp), tw: grow(d.tw), th: Math.min(256, grow(d.th - 8) + ROOT_MARGIN) }];
  })
) as typeof DESIGN;

export interface TreePixels {
  w: number;
  h: number;
  /** Straight-alpha RGBA, row-major. */
  rgba: Uint8Array;
  /** Bottom-centre anchor: the trunk's bottom edge, or the canvas row of a canopy that sits on the ground line. */
  baseX: number;
  baseY: number;
}

type Ramp = [number, number, number, number]; // lit to dark, 0xRRGGBB

interface Palette {
  leaves: Ramp;
  bark: Ramp;
  barkInk: number;
}

const { foliage: FO, grass: GR, wood: WD, pubWood: PW, stone: ST, swatch: SW } = PAL;

const BROWN: Ramp = [PW.highlight, PW.mid, PW.shadow, WD.deep];

const PALETTES: Record<TreeVariant, Palette> = {
  oak: { leaves: [GR.highlight, FO.mid, FO.shadow, FO.deep], bark: BROWN, barkInk: PW.deep },
  pine: { leaves: [FO.mid, FO.shadow, GR.deep, FO.deep], bark: BROWN, barkInk: PW.deep },
  willow: { leaves: [FO.highlight, FO.mid, GR.shadow, FO.shadow], bark: BROWN, barkInk: PW.deep },
  birch: {
    leaves: [FO.highlight, GR.highlight, FO.mid, GR.shadow],
    bark: [SW.cream, ST.highlight, ST.mid, ST.shadow],
    barkInk: ST.deep,
  },
  cedar: {
    leaves: [GR.mid, GR.shadow, GR.deep, FO.deep],
    bark: [WD.highlight, WD.mid, WD.shadow, WD.deep],
    barkInk: WD.deep,
  },
};

/**
 * Hue-disciplined woodland tone ladders (lit -> deep) built strictly from ART_PALETTE.
 * Using continuous 6-10 step ladders per material family lets slope anti-aliasing and selective outlines bridge
 * tones smoothly without ever snapping to off-hue character swatches (shirt, pants, hair).
 */
const FOLIAGE_LADDER: readonly number[] = [
  PAL.light.core,
  SW.mustard,
  FO.highlight,
  GR.highlight,
  GR.mid,
  FO.mid,
  GR.shadow,
  FO.shadow,
  GR.deep,
  FO.deep,
];

const BROWN_LADDER: readonly number[] = [
  SW.mustard,
  PW.highlight,
  WD.highlight,
  PW.mid,
  WD.mid,
  PW.shadow,
  WD.shadow,
  PW.deep,
  WD.deep,
];

const BIRCH_LADDER: readonly number[] = [
  SW.cream,
  ST.highlight,
  ST.mid,
  ST.shadow,
  ST.deep,
  PAL.outline.character,
];

interface LadderEntry {
  ladder: readonly number[];
  idx: number;
}

const LADDER_OF = (() => {
  const map = new Map<number, LadderEntry>();
  // Register birch & brown first, then foliage (SW.mustard is shared; context resolves when needed, default foliage/brown works cleanly)
  for (const ladder of [BIRCH_LADDER, BROWN_LADDER, FOLIAGE_LADDER]) {
    ladder.forEach((c, idx) => {
      if (!map.has(c)) map.set(c, { ladder, idx });
    });
  }
  return map;
})();

function entryFor(rgb: number, preferWood = false): LadderEntry {
  if (rgb === SW.mustard && preferWood) return { ladder: BROWN_LADDER, idx: 0 };
  if (rgb === SW.mustard && !preferWood) return { ladder: FOLIAGE_LADDER, idx: 1 };
  return LADDER_OF.get(rgb) ?? { ladder: FOLIAGE_LADDER, idx: FOLIAGE_LADDER.length - 1 };
}

/** Hue-true selective outline tone for a solid tree pixel bordering empty space. */
function treeOutlineIndex(entry: LadderEntry, lit: boolean): number {
  const max = entry.ladder.length - 1;
  if (lit) {
    // Top-left sunlit edges stay softer and never slam to pitch-black ink unless already at the darkest rung
    const stepped = entry.idx + (entry.ladder === BIRCH_LADDER ? 2 : 3);
    return entry.idx >= max ? max : Math.min(max - 1, stepped);
  }
  return Math.min(max, entry.idx + (entry.ladder === BIRCH_LADDER ? 3 : 4));
}

function treeOutlineColor(rgb: number, lit: boolean, preferWood = false): number {
  const entry = entryFor(rgb, preferWood);
  return entry.ladder[treeOutlineIndex(entry, lit)]!;
}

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

/**
 * The same tile always grows the same tree. The forest is oak and willow only, so it reads calm and uncluttered; pine,
 * birch and cedar are still drawn (TREE_VARIANTS) but no map tile grows them.
 */
export function treeLook(tileX: number, tileY: number): TreeLook {
  const r = hash3(tileX, tileY, 17);
  const variant: TreeVariant = r < 0.65 ? 'oak' : 'willow';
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
export function windAt(
  nowMs: number,
  tileX: number,
  profile: WindProfile = DEFAULT_WIND_PROFILE
): WindLevel {
  return evaluateWind(nowMs, tileX * 32, profile, false).level;
}

/** The sway frame to show: steps continuously on wall-clock time, offset by the tree's phase. */
export function swayFrameAt(nowMs: number, phase: number): number {
  const step = Math.floor(nowMs / SWAY_FRAME_MS) + phase;
  return ((step % SWAY_FRAMES) + SWAY_FRAMES) % SWAY_FRAMES;
}

// ---- foliage shapes
/** An ellipse of leaves, or a tapering spike (a pine bough or a willow strand) from (x, y) to (x2, y2). */
interface Leaf {
  x: number;
  y: number;
  rx: number;
  ry: number;
  x2?: number;
  y2?: number;
  /** A conifer's tip: runs to a sharp point, stepped like little skirts of needles. */
  point?: boolean;
  z: number;
  /** Shapes of one group move together, and a line is drawn where one group passes in front of another. */
  group: number;
  /** 0 low or anchored, 1 free to move: how far this shape travels in the wind. */
  up: number;
  phase: number;
}

interface Layout {
  leaves: Leaf[];
  /** Cedar moss: threads hanging under the pads, as [x, up, length, group]. */
  moss: [number, number, number, number][];
  /** Oak acorns, as [x, up]. */
  nuts: [number, number][];
}

function layoutFor(variant: TreeVariant, shape: number): Layout {
  const rng = mulberry32(variantIndex(variant) * 1000 + shape * 7919 + 11);
  const jit = (s: number) => (rng() - 0.5) * 2 * s;
  const { cw, canopyUp } = DESIGN[variant];
  const leaves: Leaf[] = [];
  const moss: Layout['moss'] = [];
  const nuts: Layout['nuts'] = [];
  const cx = cw / 2;
  let groups = 0;
  const X = (dx: number) => cx + (shape === 1 ? -dx : dx); // the second shape faces the other way
  const Y = (up: number) => canopyUp - up;

  /** A rounded clump with a scalloped edge: one big ellipse ringed by small ones. */
  const clump = (dx: number, up: number, rx: number, ry: number, z: number, free: number) => {
    const group = groups++, phase = rng() * 1.2, x = X(dx), y = Y(up);
    const add = (lx: number, ly: number, a: number, b: number, dz: number) =>
      leaves.push({ x: lx, y: ly, rx: a, ry: b, z: z + dz, group, up: free, phase });
    add(x, y, rx - 2, ry - 2, 0);
    const n = Math.max(8, Math.round((rx + ry) / 3));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + jit(0.2), r = 3.5 + rng() * 2;
      add(x + Math.cos(a) * (rx - 3.5), y + Math.sin(a) * (ry - 3), r, Math.min(r, ry * 0.6), -1);
    }
    return group;
  };
  const spike = (x: number, y: number, x2: number, y2: number, half: number, z: number, group: number, up: number, phase: number) =>
    leaves.push({ x, y, x2, y2, rx: half, ry: half, z, group, up, phase });

  if (variant === 'oak') {
    // a broad crown of separate round heads, with limbs showing in the gaps between the lower ones
    const crown: [number, number, number, number, number][] = [
      // dx, up, rx, ry, depth
      [-4, 130, 23, 18, 0], [-34, 118, 21, 17, 3], [28, 120, 23, 17, 2],
      [-52, 94, 21, 17, 6], [-13, 106, 24, 19, 10], [27, 97, 22, 17, 9], [51, 92, 20, 16, 5],
      [-52, 66, 17, 14, 11], [-26, 80, 20, 15, 13], [8, 76, 19, 14, 14], [47, 66, 19, 14, 12],
    ];
    for (const [dx, up, rx, ry, z] of crown) {
      clump(dx + jit(2), up + jit(2) - shape * (Math.abs(dx) < 20 ? 2 : 0), rx + jit(1), ry + jit(1), z * 2, (up - 55) / 75);
    }
    for (const [nx, ny] of [[-43, 53], [-34, 60], [-8, 62], [24, 59], [33, 54], [58, 53]] as const) {
      nuts.push([X(nx + jit(2)), Y(ny + jit(2))]);
    }
  } else if (variant === 'willow') {
    const dome: [number, number, number, number, number][] = [
      [8, 120, 26, 18, 2], [-20, 108, 24, 19, 8], [36, 100, 22, 18, 6], [-43, 91, 19, 17, 11], [8, 94, 25, 18, 14],
    ];
    for (const [dx, up, rx, ry, z] of dome) {
      const group = clump(dx + jit(2), up + jit(2) - shape * 3, rx, ry, z, 0.5);
      // curtains of strands falling from the clump, the middle ones short so the trunk shows
      const phase = rng() * 1.2;
      for (let sx = -rx + 4; sx <= rx - 4; sx += 7) {
        const top = up - ry * 0.2 + jit(5);
        const across = Math.abs(dx + sx);
        const end = across < 24 ? 54 + jit(12) : Math.max(14, 20 + jit(14) + Math.max(0, across - 50));
        spike(X(dx + sx), Y(top), X(dx + sx * 1.1 + jit(1.5)), Y(end), 4.2, z + 1 + rng() * 6, group, 1, phase + jit(0.5));
      }
    }
  } else if (variant === 'pine') {
    // stacked skirts of drooping boughs, each ragged at the hem and casting onto the one below
    const tiers = shape === 0 ? 7 : 8;
    const top = 168, bottom = 27;
    for (let k = tiers - 1; k >= 0; k--) {
      const t = k / (tiers - 1); // 0 the tip, 1 the skirt
      const group = groups++, phase = rng() * 1.2, free = 1 - t * 0.8;
      const apex = top - 10 - t * (top - bottom - 42);
      const half = 11 + t * (shape === 0 ? 32 : 29);
      const drop = 14 + t * 11;
      const boughs = 3 + Math.round(t * 4);
      for (let i = 0; i <= boughs; i++) {
        const u = (i / boughs) * 2 - 1; // -1 left tip, 1 right tip
        const ex = u * half + jit(2);
        const end = apex - drop - (1 - Math.abs(u)) * 7 + (i % 2) * 4 + jit(2);
        spike(X(u * 2), Y(apex + (k === 0 ? -5 : 9)), X(ex), Y(end), 2.5 + t * 6, (tiers - k) * 12 + (1 - Math.abs(u)) * 4 + rng(), group, free, phase);
      }
    }
    // the tip: a serrated point running down into the top skirt, and moving with it
    const crest = groups - 1, sway = leaves[leaves.length - 1]!.phase;
    spike(X(0), Y(top - 19), X(0), Y(top + 5), 6.8, tiers * 12 + 8, crest, 1, sway);
    leaves[leaves.length - 1]!.point = true;
  } else if (variant === 'birch') {
    // airy heads of separate little leaves
    const crown: [number, number, number, number][] = [
      [2, 156, 15, 13], [18, 138, 14, 12], [-12, 133, 15, 12], [6, 117, 13, 11],
      [-22, 103, 13, 11], [21, 99, 15, 12], [-5, 93, 10, 9], [-18, 73, 13, 11], [20, 65, 11, 9],
    ];
    crown.forEach(([dx, up, rx, ry], i) => {
      const group = groups++, phase = rng() * 1.2, free = (up - 55) / 105;
      const x = X(dx + jit(2.5)), y = Y(up + jit(2.5) + shape * (i % 2 ? 3 : -2));
      const sprig = (lx: number, ly: number, r: number, z: number) =>
        leaves.push({ x: lx, y: ly, rx: r, ry: r * 0.85, z, group, up: free, phase });
      sprig(x, y, Math.min(rx, ry) - 4, i);
      for (let n = 0; n < 22; n++) {
        const a = n * 2.4 + jit(0.4), d = Math.sqrt((n + 0.5) / 22);
        sprig(x + Math.cos(a) * d * (rx - 2), y + Math.sin(a) * d * (ry - 2), 2.2 + rng() * 1.4, i + rng() * 3);
      }
    });
  } else {
    // cedar: flat, ragged pads of needles stepped up a gnarled trunk, hung with moss
    const pads: [number, number, number, number][] = [
      [3, 146, 30, 9], [-32, 128, 27, 8], [34, 121, 29, 9], [-6, 108, 20, 7],
      [-39, 94, 24, 8], [37, 87, 26, 8], [-33, 66, 22, 7], [42, 56, 19, 7],
    ];
    pads.forEach(([dx, up, rx, ry], i) => {
      const x = dx + jit(2), y = up + jit(2) - shape * (i % 3) * 2, free = (up - 50) / 100;
      const group = groups++, phase = rng() * 1.2;
      for (const [ox, oy, k] of [[-0.46, -1, 0.56], [0.46, -1, 0.56], [0, 3, 0.58]] as const) {
        leaves.push({ x: X(x + ox * rx), y: Y(y + oy), rx: rx * k, ry, z: i * 2 + (oy > 0 ? 0 : 1), group, up: free, phase });
      }
      // needle tufts breaking the hem and the ends
      for (let sx = -rx + 3; sx <= rx - 3; sx += 5) {
        const from = y - ry * 0.2, lean = (sx / rx) * 5;
        spike(X(x + sx), Y(from), X(x + sx + lean), Y(from - ry - rng() * 3), 2.8, i * 2 + 1.5, group, free, phase);
      }
      for (let m = 0; m < 3; m++) moss.push([Math.round(X(x + jit(rx * 0.75))), Math.round(Y(y - ry + 2)), Math.round(7 + rng() * 11), group]);
    });
  }
  // from design units to canvas pixels, growing from the foot of the tree
  const size = SIZE[variant];
  const gx = (x: number) => size.cw / 2 + (x - cx) * TREE_SCALE;
  const gy = (y: number) => size.canopyUp - (canopyUp - y) * TREE_SCALE;
  return {
    leaves: leaves.map((l) => ({
      ...l,
      x: gx(l.x),
      y: gy(l.y),
      rx: l.rx * TREE_SCALE,
      ry: l.ry * TREE_SCALE,
      ...(l.x2 === undefined ? {} : { x2: gx(l.x2), y2: gy(l.y2!) }),
    })),
    moss: moss.map(([x, y, len, g]): Layout['moss'][number] => [Math.round(gx(x)), Math.round(gy(y)), Math.round(len * TREE_SCALE), g]),
    nuts: nuts.map(([x, y]): [number, number] => [gx(x), gy(y)]),
  };
}

/** The sprite size of a canopy, the lowest row its foliage reaches, and the row that sits on the ground line. */
export function canopyMetrics(variant: TreeVariant, shape: number): { w: number; h: number; bottom: number; ground: number } {
  const { cw, ch, canopyUp } = SIZE[variant];
  const l = layoutFor(variant, shape);
  const low = Math.max(...l.leaves.map((b) => Math.max(b.y + b.ry, b.y2 ?? 0)));
  // the ground line is ROOT_MARGIN above the bottom of the tree's tile
  return { w: cw, h: ch, bottom: Math.min(ch, Math.round(low)), ground: canopyUp + ROOT_MARGIN };
}

// ---- rendering & pixel-art anti-aliasing
const LIGHT = (() => {
  const v = [-0.5, -0.65, 0.58], n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
})();

const toneOf = (v: number) => (v > 0.74 ? 0 : v > 0.34 ? 1 : v > -0.08 ? 2 : 3);

function put(buf: Uint8Array, w: number, x: number, y: number, rgb: number, a = 255) {
  if (x < 0 || y < 0 || x >= w || (y * w + x) * 4 >= buf.length) return;
  const o = (y * w + x) * 4;
  buf[o] = (rgb >>> 16) & 255;
  buf[o + 1] = (rgb >>> 8) & 255;
  buf[o + 2] = rgb & 255;
  buf[o + 3] = a;
}

function rgbAt(rgba: Uint8Array, i: number): number {
  return (rgba[i * 4]! << 16) | (rgba[i * 4 + 1]! << 8) | rgba[i * 4 + 2]!;
}

/**
 * Opaque pixel-art band anti-aliasing inside solid shapes:
 * 1. Softens internal bough/clump overlap staircases (where group ID changes across a depth step).
 * 2. Cushions sharp 90-degree L-corners across high-contrast cel-shading jumps (>= 2 ladder steps) while preserving
 *    intentional 1-pixel texture dabs and birch bark lenticels.
 */
function smoothInternalBands(
  rgba: Uint8Array,
  solid: Uint8Array,
  w: number,
  h: number,
  groupIds?: Int16Array,
  depth?: Float32Array,
  preferWood = false,
  protectPixel?: (i: number) => boolean
) {
  const N = w * h;
  const orig = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (solid[i]) orig[i] = rgbAt(rgba, i);

  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : orig[y * w + x]!);
  const gidAt = (x: number, y: number) => (!groupIds || x < 0 || y < 0 || x >= w || y >= h ? -1 : groupIds[y * w + x]!);
  const zAt = (x: number, y: number) => (!depth || x < 0 || y < 0 || x >= w || y >= h ? -1e9 : depth[y * w + x]!);

  const nextColors = new Map<number, number>();

  // Pass A: smooth horizontal & vertical overlap contour runs where a front bough/clump crosses over a deeper one
  if (groupIds && depth) {
    const overlapsFront = (x: number, y: number, nx: number, ny: number) => {
      const g = gidAt(x, y), ng = gidAt(nx, ny);
      return g >= 0 && ng >= 0 && g !== ng && zAt(x, y) - zAt(nx, ny) > 1.2;
    };

    const bump = (idx: number, steps: number) => {
      const cur = orig[idx]!;
      if (cur < 0) return;
      const e = entryFor(cur, preferWood);
      const target = e.ladder[Math.min(e.ladder.length - 2, e.idx + steps)]!;
      const prev = nextColors.get(idx);
      if (prev === undefined || entryFor(target, preferWood).idx > entryFor(prev, preferWood).idx) {
        nextColors.set(idx, target);
      }
    };

    // Horizontal runs of front-group hem pixels (casting down or up onto another group)
    for (const dy of [1, -1] as const) {
      for (let y = 1; y < h - 1; y++) {
        let x = 1;
        while (x < w - 1) {
          if (!overlapsFront(x, y, x, y + dy)) {
            x++;
            continue;
          }
          const g = gidAt(x, y);
          let x1 = x;
          while (x1 + 1 < w - 1 && gidAt(x1 + 1, y) === g && overlapsFront(x1 + 1, y, x1 + 1, y + dy)) x1++;
          const len = x1 - x + 1;
          if (gidAt(x - 1, y) !== g) {
            bump(y * w + x, 2);
            if (len >= 3) bump(y * w + x + 1, 1);
          }
          if (gidAt(x1 + 1, y) !== g) {
            bump(y * w + x1, 2);
            if (len >= 3) bump(y * w + x1 - 1, 1);
          }
          x = x1 + 1;
        }
      }
    }

    // Vertical runs of front-group overlap edges
    for (const dx of [1, -1] as const) {
      for (let x = 1; x < w - 1; x++) {
        let y = 1;
        while (y < h - 1) {
          if (!overlapsFront(x, y, x + dx, y)) {
            y++;
            continue;
          }
          const g = gidAt(x, y);
          let y1 = y;
          while (y1 + 1 < h - 1 && gidAt(x, y1 + 1) === g && overlapsFront(x, y1 + 1, x + dx, y1 + 1)) y1++;
          const len = y1 - y + 1;
          if (gidAt(x, y - 1) !== g) {
            bump(y * w + x, 2);
            if (len >= 3) bump((y + 1) * w + x, 1);
          }
          if (gidAt(x, y1 + 1) !== g) {
            bump(y1 * w + x, 2);
            if (len >= 3) bump((y1 - 1) * w + x, 1);
          }
          y = y1 + 1;
        }
      }
    }
  }

  // Pass B: L-corner bridge pixels across >= 2-step cel-band jumps within the same material ladder
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, own = orig[i]!;
      if (own < 0 || protectPixel?.(i)) continue;
      const e = entryFor(own, preferWood);
      const nUp = at(x, y - 1), nDown = at(x, y + 1), nLeft = at(x - 1, y), nRight = at(x + 1, y);
      if (nUp < 0 || nDown < 0 || nLeft < 0 || nRight < 0) continue;

      const idxOf = (c: number) => {
        const ne = entryFor(c, preferWood);
        return ne.ladder === e.ladder ? ne.idx : -1;
      };
      const u = idxOf(nUp), d = idxOf(nDown), l = idxOf(nLeft), r = idxOf(nRight);
      if (u < 0 || d < 0 || l < 0 || r < 0) continue;

      // Require this pixel to belong to an actual band (at least one orthogonal neighbour shares its tone or brighter)
      if (Math.min(u, d, l, r) > e.idx) continue;

      const darkV = Math.max(u, d), brightV = Math.min(u, d);
      const darkH = Math.max(l, r), brightH = Math.min(l, r);
      if (darkV >= e.idx + 2 && darkH >= e.idx + 2 && brightV <= e.idx + 1 && brightH <= e.idx + 1) {
        const jump = Math.min(darkV, darkH) - e.idx;
        const bridged = e.ladder[Math.min(e.ladder.length - 1, e.idx + (jump >= 4 ? 2 : 1))]!;
        const prev = nextColors.get(i);
        if (prev === undefined || entryFor(bridged, preferWood).idx > entryFor(prev, preferWood).idx) {
          nextColors.set(i, bridged);
        }
      }
    }
  }

  for (const [i, c] of nextColors) put(rgba, w, i % w, (i / w) | 0, c);
}

/**
 * Hue-disciplined selective outline + multi-pixel slope-run inner anti-aliasing for trees (both canopies and trunks).
 * Softens 1:1 corners as well as 2:1, 3:1 and steeper stair runs along tapered trunks, limbs, roots, pine skirts and
 * rounded leaf crowns, using 100% opaque ART_PALETTE colours and zero bounding-box expansion.
 */
function treeSelOut(rgba: Uint8Array, solid: Uint8Array, w: number, h: number, preferWood = false) {
  const N = w * h;
  const fill = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (solid[i]) fill[i] = rgbAt(rgba, i);

  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : fill[y * w + x]!);

  // 1. Paint the 1px outer selective outline into empty neighbours of solid pixels
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y) >= 0) continue;
      const up = at(x, y - 1), down = at(x, y + 1), left = at(x - 1, y), right = at(x + 1, y);
      const lit = up < 0 && left < 0;
      const beside = (lit ? [down, right] : [up, left, right, down]).find((c) => c >= 0);
      if (beside !== undefined) put(rgba, w, x, y, treeOutlineColor(beside, lit, preferWood));
    }
  }

  // 2. Multi-pixel slope-run inner AA along horizontal and vertical silhouette boundaries
  const softenedIdx = new Int16Array(N).fill(-1);
  const propose = (x: number, y: number, steps: number, litEdge: boolean) => {
    const i = y * w + x, own = fill[i]!;
    if (own < 0) return;
    const e = entryFor(own, preferWood);
    const outIdx = treeOutlineIndex(e, litEdge);
    // Keep inner AA at least 1 rung brighter than the adjacent outline (unless already at that rung)
    const cap = Math.max(e.idx, outIdx - 1);
    const targetIdx = Math.min(cap, e.idx + steps);
    if (targetIdx > e.idx && targetIdx > softenedIdx[i]!) softenedIdx[i] = targetIdx;
  };

  // Horizontal silhouette boundary runs (top edge dy = -1, bottom edge dy = +1)
  for (const dy of [-1, 1] as const) {
    const litEdge = dy === -1;
    for (let y = 1; y < h - 1; y++) {
      let x = 1;
      while (x < w - 1) {
        if (at(x, y) < 0 || at(x, y + dy) >= 0) {
          x++;
          continue;
        }
        let x1 = x;
        while (x1 + 1 < w - 1 && at(x1 + 1, y) >= 0 && at(x1 + 1, y + dy) < 0) x1++;
        const len = x1 - x + 1;

        // Left end of horizontal run
        if (at(x - 1, y) < 0) {
          // Convex tooth stepping down/up
          propose(x, y, 2, litEdge);
          if (len >= 3) propose(x + 1, y, 1, litEdge);
          if (len >= 6) propose(x + 2, y, 1, litEdge);
        } else if (at(x - 1, y + dy) >= 0 && len >= 3) {
          // Concave step pocket where an outline pixel tucks right above/below (x, y)
          propose(x, y, 1, litEdge);
        }

        // Right end of horizontal run
        if (at(x1 + 1, y) < 0) {
          propose(x1, y, 2, false);
          if (len >= 3) propose(x1 - 1, y, 1, false);
          if (len >= 6) propose(x1 - 2, y, 1, false);
        } else if (at(x1 + 1, y + dy) >= 0 && len >= 3) {
          propose(x1, y, 1, litEdge);
        }

        x = x1 + 1;
      }
    }
  }

  // Vertical silhouette boundary runs (left edge dx = -1, right edge dx = +1)
  for (const dx of [-1, 1] as const) {
    const litEdge = dx === -1;
    for (let x = 1; x < w - 1; x++) {
      let y = 1;
      while (y < h - 1) {
        if (at(x, y) < 0 || at(x + dx, y) >= 0) {
          y++;
          continue;
        }
        let y1 = y;
        while (y1 + 1 < h - 1 && at(x, y1 + 1) >= 0 && at(x + dx, y1 + 1) < 0) y1++;
        const len = y1 - y + 1;

        // Top end of vertical run
        if (at(x, y - 1) < 0) {
          propose(x, y, 2, litEdge);
          if (len >= 3) propose(x, y + 1, 1, litEdge);
          if (len >= 6) propose(x, y + 2, 1, litEdge);
        } else if (at(x + dx, y - 1) >= 0 && len >= 3) {
          propose(x, y, 1, litEdge);
        }

        // Bottom end of vertical run
        if (at(x, y1 + 1) < 0) {
          propose(x, y1, 2, false);
          if (len >= 3) propose(x, y1 - 1, 1, false);
          if (len >= 6) propose(x, y1 - 2, 1, false);
        } else if (at(x + dx, y1 + 1) >= 0 && len >= 3) {
          propose(x, y1, 1, litEdge);
        }

        y = y1 + 1;
      }
    }
  }

  for (let i = 0; i < N; i++) {
    const targetIdx = softenedIdx[i]!;
    if (targetIdx < 0) continue;
    const e = entryFor(fill[i]!, preferWood);
    put(rgba, w, i % w, (i / w) | 0, e.ladder[targetIdx]!);
  }
}

const PINE_SERRATION = [0, 0.35, 0.85, 1.35, 0.55] as const;
const WILLOW_SERRATION = [0, 0.2, 0.55, 0.8, 0.55, 0.2] as const;

/** One frame of a tree's canopy. */
export function renderCanopy(variant: TreeVariant, shape: number, frame: number, wind: WindLevel): TreePixels {
  const L = layoutFor(variant, shape), pal = PALETTES[variant];
  const { cw: w, ch: h } = SIZE[variant], N = w * h;
  const Z = new Float32Array(N).fill(-1e9), ID = new Int16Array(N).fill(-1);
  const V = new Float32Array(N), SH = new Float32Array(N);
  const amp = AMPLITUDE[wind], lean = DOWNWIND_LEAN[wind], ang = (Math.PI * 2 * frame) / SWAY_FRAMES;
  // Like the bushes: each part only slides sideways by a pixel or two on one shared swing, with a small lag so the crown
  // ripples. The base stays pinned, there is no vertical bobbing, and leaf texture rides with its shape so nothing shimmers.
  const moved = (up: number, phase: number, ax = 0) => {
    const clampedUp = Math.max(0, Math.min(1, up));
    const wt = 0.15 + 0.85 * clampedUp;
    // Concentrate downwind lean on upper crowns & hanging strands so lower wide boughs never crowd the canvas rim
    const leanWt = Math.pow(clampedUp, 0.8);
    const swing = Math.sin(ang - clampedUp * 0.9 - ax * 0.6 + phase * 0.25);
    // Not rounded: leaf shapes are rasterised at fractional centres, so their edges creep a fraction of a pixel per
    // frame (fluid) while the flat interior stays crisp.
    const lagY = ang - clampedUp * 0.9 - ax * 0.6 + phase * 0.25 - 1.2;
    return { dx: lean * leanWt + amp * 1.3 * wt * swing, dy: amp * 0.35 * wt * Math.sin(lagY) };
  };

  const paint = (x: number, y: number, z: number, group: number, value: number, lx: number, ly: number) => {
    if (x < 2 || y < 2 || x > w - 3 || y > h - 3) return;
    const i = y * w + x;
    if (z <= Z[i]!) return;
    // Smooth like the ground tiles: a canopy is broad flat cel bands that follow its form, with only a few sparse leaf
    // clusters (a lighter one here, a darker one there) breaking them up. No per-pixel stipple.
    const sy = ly + ((lx >> 2) & 1);
    const row = sy >> 2, sx = lx + Math.floor(hash3(row, group, 5) * 6), col = sx >> 3;
    const dab = hash3(col, row, group + 3), clumpy = hash3(lx >> 4, ly >> 4, group + 41);
    Z[i] = z;
    ID[i] = group;
    V[i] = value + (dab > 0.88 ? 0.34 : dab < 0.1 ? -0.3 : 0) + (clumpy - 0.5) * 0.14;
    SH[i] = hash3(col * 7 + 3, row * 5 + 1, group + 31);
  };

  for (const b of L.leaves) {
    const { dx, dy } = moved(b.up, b.phase, (b.x - w / 2) / w);
    if (b.x2 === undefined) {
      const cx = b.x + dx, cy = b.y + dy;
      // the leaf texture is anchored to the shape, so it travels with it
      const ox = Math.round(cx), oy = Math.round(cy);
      for (let y = Math.floor(cy - b.ry); y <= Math.ceil(cy + b.ry); y++) {
        for (let x = Math.floor(cx - b.rx); x <= Math.ceil(cx + b.rx); x++) {
          const u = (x - cx) / b.rx, v = (y - cy) / b.ry, d2 = u * u + v * v;
          if (d2 > 1) continue;
          const nz = Math.sqrt(1 - d2);
          // the underside of every head falls into shade
          const lit = u * LIGHT[0]! + v * LIGHT[1]! + nz * LIGHT[2]! - Math.max(0, v - 0.2) * 0.5;
          paint(x, y, b.z + nz * Math.min(b.rx, b.ry) * 0.3, b.group, lit, x - ox + 64, y - oy + 64);
        }
      }
      continue;
    }
    // a spike: its start holds still-ish, its tip swings
    const y2 = b.y2!, len = y2 - b.y, steps = Math.max(1, Math.round(Math.abs(len)));
    const dir = len < 0 ? -1 : 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const mx = b.x + (b.x2 - b.x) * t + Math.round(dx * (variant === 'willow' ? t * 1.4 : 1));
      const y = Math.round(b.y + dir * s) + Math.round(dy);
      const taper = variant === 'willow' ? Math.min(1, (1 - t) * 2.2 + 0.15) : Math.min(1, (1 - t) * 1.1 + 0.12);
      // organic needle & leaflet waves that ease in and out by 1px steps instead of 2px rectangular saw-teeth
      const notch = variant === 'willow' ? WILLOW_SERRATION[s % 6]! : PINE_SERRATION[s % 5]!;
      // how far down its little skirt this row of a tip is: 0 the hem, near 1 tucked under the skirt above
      const tier = (s % 7) / 7;
      const half = b.point ? b.rx * (1 - t) * (1.25 - tier * 0.7) : Math.max(0.6, b.rx * taper - notch);
      for (let x = Math.round(mx - half); x <= Math.round(mx + half); x++) {
        const u = Math.max(-1, Math.min(1, (x - mx) / (half + 0.5)));
        // willow strands are chains of leaflets with a dark right edge; pine boughs go from shadow at the stem to lit tips
        const leaflet = (s + Math.round(Math.abs(x - mx))) % 6;
        const value = b.point
          ? 0.55 - u * 0.4 - (((s + Math.round(Math.abs(x - mx) * 0.7)) % 7) / 7) * 0.75 + Math.abs(u) * 0.2
          : variant === 'willow'
            ? 0.66 - u * 0.5 - t * 0.28 - (u > 0.45 ? 0.55 : 0) - (leaflet === 0 ? 0.12 : 0)
            : 0.02 - u * 0.4 + t * 0.85 - (u > 0.55 ? 0.35 : 0);
        paint(x, y, b.z + (1 - Math.abs(u)) * 1.5, b.group, value, x - Math.round(mx) + 64, s);
      }
    }
  }

  const tone = new Int8Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (ID[i]! < 0) continue;
    tone[i] = toneOf(V[i]!);
  }
  // where one group passes well in front of another, the one behind drops to its darkest tone
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (ID[i]! < 0) continue;
      for (const j of [x + 1 < w ? i + 1 : -1, y + 1 < h ? i + w : -1, y + 2 < h ? i + 2 * w : -1]) {
        if (j < 0 || ID[j]! < 0 || ID[j] === ID[i]) continue;
        if (Math.abs(Z[i]! - Z[j]!) > 1.2) tone[Z[i]! < Z[j]! ? i : j] = 3;
      }
    }
  }

  const rgba = new Uint8Array(N * 4), solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (tone[i]! < 0) continue;
    put(rgba, w, i % w, (i / w) | 0, pal.leaves[tone[i]!]!);
    solid[i] = 1;
  }

  if (variant === 'birch') {
    // sunlit yellow-green leaves, thickest toward the top of the tree (placed before AA so edge glints soften cleanly)
    for (let i = 0; i < N; i++) {
      if (tone[i]! < 0 || tone[i]! > 1) continue;
      const x = i % w, y = (i / w) | 0;
      const r = hash3((x + (y >> 1)) >> 1, y >> 1, 77 + shape);
      const high = y < h * 0.22;
      if (tone[i] === 0 && r < (high ? 0.3 : 0.14)) put(rgba, w, x, y, r < (high ? 0.08 : 0.02) ? PAL.light.core : SW.mustard);
      else if (r > 0.92) put(rgba, w, x, y, FO.highlight);
    }
  }

  // Smooth internal bough overlaps and sharp cel-band corners before silhouette outlining
  smoothInternalBands(rgba, solid, w, h, ID, Z, false);

  // Oak acorns: paint fill before treeSelOut so each hanging acorn gets a clean hue-matched wood outline & join
  for (const [nx, ny] of L.nuts) {
    const x = Math.round(nx), y = Math.round(ny);
    const dot = (i: number, j: number, c: number) => {
      const px = x + i, py = y + j;
      if (px < 2 || px > w - 3 || py < 2 || py > h - 3) return;
      put(rgba, w, px, py, c);
      solid[py * w + px] = 1;
    };
    dot(1, -1, PW.shadow);
    for (let i = 0; i <= 2; i++) dot(i, 0, i === 0 ? WD.highlight : WD.mid);
    for (let i = 0; i <= 2; i++) dot(i, 1, i === 0 ? WD.mid : WD.shadow);
    for (let j = 2; j <= 4; j++) for (let i = 0; i <= 2; i++) dot(i, j, i === 0 ? SW.mustard : i === 1 ? PW.highlight : PW.mid);
  }

  treeSelOut(rgba, solid, w, h, false);

  // Cedar moss: delicate 1-2px hanging threads with tapered palette-AA tips and soft root transitions
  const moveOf = (group: number) => {
    const b = L.leaves.find((l) => l.group === group)!;
    return moved(b.up, b.phase);
  };
  for (const [mx, my, len, group] of L.moss) {
    const { dx, dy } = moveOf(group);
    let prevX = -1;
    for (let s = 0; s < len; s++) {
      const bend = s > len * 0.45 ? Math.round((lean * 0.65 + Math.sin(ang) * (amp / 2)) * ((s - len * 0.45) / (len * 0.55))) : 0;
      const x = mx + dx + bend, y = my + dy + s;
      if (x < 2 || x > w - 3 || y < 2 || y > h - 3) continue;
      // When the thread shifts horizontally by 1px, place a soft bridge pixel so the thread never kinks diagonally
      if (prevX >= 0 && prevX !== x && y - 1 >= 2) {
        if (rgba[((y - 1) * w + x) * 4 + 3] === 0) put(rgba, w, x, y - 1, GR.shadow);
      }
      const c = s === 0 ? FO.shadow : s === len - 1 ? GR.mid : s >= len - 3 ? GR.highlight : GR.mid;
      put(rgba, w, x, y, c);
      if (s < len / 2 && x + 1 <= w - 3) put(rgba, w, x + 1, y, s === Math.floor(len / 2) - 1 ? FO.mid : GR.shadow);
      prevX = x;
    }
  }

  return { w, h, rgba, baseX: w / 2, baseY: canopyMetrics(variant, shape).ground };
}

// ---- trunks
/** A tapered limb along points of [x across from the trunk, height above ground, half width]. */
type Limb = [number, number, number][];

const LIMBS: Record<TreeVariant, Limb[]> = {
  // each root leaves the trunk well up its side and eases out along the ground
  oak: [
    [[0, 0, 13], [-1, 14, 11], [1, 30, 10.5], [0, 46, 10]],
    [[-3, 24, 7], [-9, 9, 6], [-19, 1, 3.5], [-33, -2, 1.2]], [[3, 24, 7], [9, 9, 6], [20, 2, 3.5], [35, -1, 1.2]],
    [[-1, 18, 6], [-5, 6, 5], [-9, -3, 2]], [[1, 18, 6], [5, 5, 5], [12, -3, 1.8]],
    [[-1, 24, 8], [-8, 42, 6], [-24, 56, 4.5], [-42, 64, 3], [-56, 72, 2]],
    [[1, 26, 8], [9, 44, 6], [25, 54, 4], [42, 61, 3], [56, 70, 1.8]],
    [[-2, 38, 7], [-8, 62, 5], [-18, 82, 4], [-27, 99, 2.5]], [[2, 38, 7], [9, 62, 5], [18, 80, 4], [29, 97, 2.5]],
    [[0, 44, 7], [1, 68, 5], [3, 94, 3]],
  ],
  pine: [
    [[0, 0, 9], [0, 12, 7.5], [0, 31, 7]],
    [[-2, 17, 4], [-6, 6, 3.5], [-15, -2, 1.2]], [[2, 17, 4], [6, 6, 3.5], [15, -2, 1.2]], [[0, 12, 4], [-1, 3, 3.5], [-2, -3, 2]],
  ],
  willow: [
    [[4, 0, 10], [-3, 15, 8], [-6, 32, 7.5], [1, 52, 7], [4, 72, 5.5], [5, 90, 4]],
    [[-3, 22, 5], [-6, 8, 5], [-15, 1, 3], [-28, -2, 1.2]], [[-3, 22, 5], [8, 7, 4.5], [20, 1, 3], [31, -3, 1.2]],
    [[-2, 16, 5], [2, 6, 4], [2, -5, 1.8]],
    [[-6, 34, 6], [-14, 50, 4], [-26, 66, 3], [-36, 90, 2]], [[0, 50, 6], [13, 64, 4], [26, 76, 3], [36, 90, 2]],
  ],
  birch: [
    [[0, 0, 6], [-1, 12, 4.8], [0, 60, 4.5], [-1, 110, 3.2], [2, 148, 1.5]],
    [[-1, 13, 3], [-4, 4, 2.8], [-10, -2, 1]], [[1, 13, 3], [4, 4, 2.8], [10, -2, 1]],
    [[0, 52, 2.2], [-7, 62, 1.8], [-18, 72, 1]], [[0, 46, 2.2], [8, 56, 1.8], [20, 64, 1]],
    [[0, 76, 2.4], [-9, 88, 1.8], [-22, 102, 1]], [[0, 80, 2.4], [9, 90, 1.8], [20, 100, 1]],
    [[0, 106, 2], [-5, 118, 1.6], [-12, 130, 1]], [[0, 118, 2], [7, 127, 1.6], [16, 136, 1]],
  ],
  cedar: [
    [[0, 0, 11], [-4, 15, 8.5], [5, 40, 7.5], [-6, 69, 6.5], [6, 96, 5.5], [-3, 121, 4.5], [3, 144, 3]],
    [[-1, 24, 7], [-8, 9, 5.5], [-19, 1, 3.5], [-30, -2, 1.2]], [[0, 24, 7], [6, 9, 5.5], [17, 2, 3.5], [29, -2, 1.2]],
    [[-1, 16, 5], [1, 6, 4], [3, -4, 2]],
    [[3, 40, 5], [-8, 56, 3], [-19, 64, 2.5], [-31, 66, 1.5]], [[4, 32, 5], [14, 45, 3], [26, 53, 2.5], [40, 55, 1.5]],
    [[-5, 66, 5], [-15, 80, 3], [-27, 90, 2.5], [-40, 93, 1.5]], [[1, 78, 4.5], [12, 83, 2.5], [24, 84, 2], [36, 86, 1.5]],
    [[5, 95, 4], [13, 108, 2.8], [22, 116, 2.2], [32, 119, 1.5]], [[-1, 110, 3.5], [-10, 120, 2.5], [-19, 124, 2], [-30, 126, 1.5]],
  ],
};

/** A limb's points joined by a curve (Catmull-Rom), so wood bends and never kinks. */
function smoothLimb(limb: Limb): Limb {
  const at = (i: number) => limb[Math.max(0, Math.min(limb.length - 1, i))]!;
  const out: Limb = [limb[0]!];
  for (let k = 0; k < limb.length - 1; k++) {
    const [p0, p1, p2, p3] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
    for (let s = 1; s <= 8; s++) {
      const t = s / 8;
      const bend = (j: 0 | 1) =>
        0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t);
      out.push([bend(0), bend(1), p1[2] + (p2[2] - p1[2]) * t]);
    }
  }
  return out;
}

/** The trunk with its roots and limbs. The renderer lays its contact shadow. Static. */
export function renderTrunk(variant: TreeVariant, shape: number): TreePixels {
  const pal = PALETTES[variant];
  const { tw: w, th: h } = SIZE[variant];
  const cx = w / 2, ground = h - ROOT_MARGIN;
  const rgba = new Uint8Array(w * h * 4);
  const solid = new Uint8Array(w * h);
  const birchMark = new Uint8Array(w * h);
  const mirror = shape === 1 ? -1 : 1;

  // every limb goes into one depth buffer: where they meet, the one standing proudest wins, so a fork or a root
  // runs into the trunk as one piece of wood with no seam across it
  const depth = new Float32Array(w * h).fill(-1);
  const sideOf = new Float32Array(w * h), along = new Float32Array(w * h), across = new Float32Array(w * h);
  LIMBS[variant].forEach((limb, n) => {
    const pts = smoothLimb(limb).map(([ax, aup, ar]) => [cx + ax * TREE_SCALE * mirror, ground - aup * TREE_SCALE, ar * TREE_SCALE] as const);
    let run = n * 37;
    for (let k = 0; k < pts.length - 1; k++) {
      const [x0, y0, r0] = pts[k]!, [x1, y1, r1] = pts[k + 1]!;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.001) continue;
      const steps = Math.ceil(len * 2);
      // across the limb, pointing toward the light
      let nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      const flip = nx * LIGHT[0]! + ny * LIGHT[1]! < 0 ? -1 : 1;
      nx *= flip;
      ny *= flip;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, r = r0 + (r1 - r0) * t;
        for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
          for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
            if (x < 1 || y < 1 || x > w - 2 || y > h - 3) continue;
            const d = Math.hypot(x - px, y - py);
            if (d > r) continue;
            const i = y * w + x, z = Math.sqrt(r * r - d * d);
            if (z <= depth[i]!) continue;
            depth[i] = z;
            const off = (x - px) * nx + (y - py) * ny;
            sideOf[i] = off / r;
            along[i] = run + len * t;
            across[i] = off * flip;
          }
        }
      }
      run += len;
    }
  });

  for (let i = 0; i < w * h; i++) {
    if (depth[i]! < 0) continue;
    const x = i % w, y = (i / w) | 0, side = sideOf[i]!, up = ground - y;
    let tn = side > 0.5 ? 0 : side > -0.1 ? 1 : side > -0.65 ? 2 : 3;
    // bark: furrows that bend with the wood
    if (variant !== 'birch') {
      const lane = Math.floor((across[i]! + 64) / 3);
      const furrow = hash3(lane, Math.floor((along[i]! + hash3(lane, 5, 9) * 14) / 14), 53 + shape);
      if (furrow < 0.24) tn = Math.min(3, tn + 1);
      else if (furrow > 0.88 && side > -0.3) tn = Math.max(0, tn - 1);
    }
    // only the underside of what rests on the ground falls into shade
    if (up < -4) tn = Math.min(3, tn + 1);
    let colour = pal.bark[tn]!;
    if (variant === 'birch') {
      // dark marks across the white bark, thickening into a rough grey foot
      if (hash3(y >> 1, x >> 3, 61 + shape) < 0.2) {
        colour = pal.barkInk;
        birchMark[i] = 1;
      }
      if (up + hash3(x >> 1, y >> 2, 63) * 16 < 16) colour = side > 0.1 ? ST.mid : side > -0.5 ? ST.shadow : ST.deep;
    }
    // cedar: moss on the lit side of the limbs
    if (variant === 'cedar' && side > -0.2 && hash3((x + (y >> 2)) >> 2, y >> 2, 71 + shape) > 0.76) colour = GR.mid;
    put(rgba, w, x, y, colour);
    solid[i] = 1;
  }

  // Smooth bark shading L-corners along curving limbs and roots while keeping birch lenticels crisp
  smoothInternalBands(rgba, solid, w, h, undefined, undefined, true, (i) => birchMark[i] === 1);

  if (variant === 'cedar') {
    // ivy: small three-tone leaves winding up the lower trunk
    const rng = mulberry32(911 + shape);
    for (let n = 0; n < 280; n++) {
      const up = Math.round((rng() ** 1.5 * 54 + 3) * TREE_SCALE);
      const mid = (Math.sin(up / (11 * TREE_SCALE) + shape) * 5 - 1) * TREE_SCALE;
      const x = Math.round(cx + (mid + (rng() - 0.5) * (18 * TREE_SCALE - up * 0.2)) * mirror), y = ground - up;
      if (x < 2 || x > w - 3 || y < 2 || y > h - 5 || !solid[y * w + x]) continue;
      const leaf = [[0, 0, FO.highlight], [1, 0, FO.mid], [-1, 1, FO.mid], [0, 1, FO.mid], [1, 1, FO.shadow], [0, 2, FO.shadow]] as const;
      for (const [i, j, c] of leaf) {
        const px = x + i, py = y + j;
        if (px < 2 || px > w - 3 || py < 2 || py > h - 4) continue;
        put(rgba, w, px, py, c);
        solid[py * w + px] = 1;
      }
    }
  }

  treeSelOut(rgba, solid, w, h, true);
  return { w, h, rgba, baseX: w / 2, baseY: h };
}
