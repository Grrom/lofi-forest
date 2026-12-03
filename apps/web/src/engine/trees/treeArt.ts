// Trees drawn from code, the same way the character is: leaf clumps are shaded shapes in a depth buffer, boiled
// down to a few flat tones with an ink outline. Trunks, limbs and roots are tapered strokes in the static trunk sprite. A canopy is rendered once per sway frame (and per wind strength) with
// each cluster nudged by a whole pixel, higher clusters more than lower ones, so the sway steps like hand-drawn
// frames instead of smearing a sprite.
//
// Pure module: no Pixi imports, nothing random at draw time (every number comes from the tree's variant and shape).

import { PAL } from '../art/palette';

export type TreeVariant = 'oak' | 'pine' | 'willow' | 'birch' | 'cedar';
export const TREE_VARIANTS: readonly TreeVariant[] = ['oak', 'pine', 'willow', 'birch', 'cedar'];
/** Two silhouettes per kind, so a grove isn't a row of clones. */
export const SHAPES_PER_VARIANT = 2;

/** Frames in one sway cycle, and how long each is held (wall-clock). */
export const SWAY_FRAMES = 8;
export const SWAY_FRAME_MS = 380;
/** 0 = calm, 1 = a gust passing through. */
export type WindLevel = 0 | 1;
export const WIND_LEVELS = 2;
const AMPLITUDE: Record<WindLevel, number> = { 0: 1, 1: 2.4 };
/** The roots meet the ground this many px above the bottom of the trunk sprite. */
export const ROOT_MARGIN = 8;

/**
 * Canvas sizes. Designs are measured from the foot of the tree: x across from the trunk, `up` above the ground.
 * `canopyUp` is how high above the ground the top row of the canopy canvas is.
 */
const SIZE: Record<TreeVariant, { cw: number; ch: number; canopyUp: number; tw: number; th: number }> = {
  oak: { cw: 160, ch: 136, canopyUp: 156, tw: 128, th: 112 },
  pine: { cw: 96, ch: 160, canopyUp: 174, tw: 48, th: 48 },
  willow: { cw: 144, ch: 144, canopyUp: 148, tw: 96, th: 104 },
  birch: { cw: 96, ch: 152, canopyUp: 176, tw: 64, th: 160 },
  cedar: { cw: 144, ch: 144, canopyUp: 168, tw: 96, th: 160 },
};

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
  leafInk: number;
  bark: Ramp;
  barkInk: number;
}

const { foliage: FO, grass: GR, wood: WD, pubWood: PW, stone: ST, swatch: SW } = PAL;

const BROWN: Ramp = [PW.highlight, PW.mid, PW.shadow, WD.deep];

const PALETTES: Record<TreeVariant, Palette> = {
  oak: { leaves: [FO.highlight, FO.mid, FO.shadow, FO.deep], leafInk: FO.deep, bark: BROWN, barkInk: PW.deep },
  pine: { leaves: [FO.mid, GR.shadow, FO.shadow, FO.deep], leafInk: FO.deep, bark: BROWN, barkInk: PW.deep },
  willow: { leaves: [FO.highlight, GR.highlight, GR.mid, GR.shadow], leafInk: FO.shadow, bark: BROWN, barkInk: PW.deep },
  birch: {
    leaves: [FO.highlight, GR.highlight, FO.mid, GR.shadow],
    leafInk: FO.shadow,
    bark: [SW.cream, ST.highlight, ST.mid, ST.shadow],
    barkInk: ST.deep,
  },
  cedar: {
    leaves: [GR.highlight, GR.mid, GR.shadow, GR.deep],
    leafInk: FO.deep,
    bark: [WD.highlight, WD.mid, WD.shadow, WD.deep],
    barkInk: WD.deep,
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
  const variant: TreeVariant = r < 0.3 ? 'oak' : r < 0.6 ? 'pine' : r < 0.74 ? 'willow' : r < 0.88 ? 'birch' : 'cedar';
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

// ---- foliage shapes
/** An ellipse of leaves, or a tapering spike (a pine bough or a willow strand) from (x, y) to (x2, y2). */
interface Leaf {
  x: number;
  y: number;
  rx: number;
  ry: number;
  x2?: number;
  y2?: number;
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
  const { cw, canopyUp } = SIZE[variant];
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
    const crown: [number, number, number, number, number][] = [
      // dx, up, rx, ry, depth
      [-2, 126, 24, 18, 0], [-32, 114, 21, 16, 2], [30, 116, 22, 16, 1],
      [-52, 90, 20, 15, 5], [-18, 96, 24, 18, 8], [22, 94, 23, 17, 7], [52, 88, 20, 15, 4],
      [-48, 64, 17, 13, 10], [2, 72, 20, 14, 12], [46, 62, 18, 13, 11],
    ];
    for (const [dx, up, rx, ry, z] of crown) {
      clump(dx + jit(3), up + jit(2.5) - shape * (Math.abs(dx) < 20 ? 2 : 0), rx + jit(1.5), ry + jit(1), z, (up - 55) / 75);
    }
    for (let i = 0; i < 7; i++) nuts.push([X(jit(52)), Y(54 + rng() * 22)]);
  } else if (variant === 'willow') {
    const dome: [number, number, number, number, number][] = [
      [-6, 120, 30, 20, 4], [22, 116, 26, 18, 3], [-34, 102, 24, 20, 6], [38, 98, 24, 19, 5], [2, 104, 30, 20, 8],
    ];
    for (const [dx, up, rx, ry, z] of dome) {
      const group = clump(dx + jit(2), up + jit(2) - shape * 3, rx, ry, z, 0.5);
      // curtains of strands falling from the clump
      const phase = rng() * 1.2;
      for (let sx = -rx + 3; sx <= rx - 3; sx += 6) {
        const top = up - ry * 0.35 + jit(5);
        const outer = Math.abs(dx + sx) / 62;
        const end = Math.max(14, 18 + (1 - outer) * 30 + jit(14) + (Math.abs(dx + sx) < 22 ? 28 : 0));
        spike(X(dx + sx), Y(top), X(dx + sx * 1.08 + jit(2)), Y(end), 4.6, z + 1 + rng() * 6, group, 1, phase + jit(0.5));
      }
    }
  } else if (variant === 'pine') {
    const tiers = shape === 0 ? 7 : 8;
    const top = 168, bottom = 27;
    for (let k = tiers - 1; k >= 0; k--) {
      const t = k / (tiers - 1); // 0 the tip, 1 the skirt
      const group = groups++, phase = rng() * 1.2, free = 1 - t * 0.8;
      const apex = top - 8 - t * (top - bottom - 42);
      const half = 9 + t * (shape === 0 ? 33 : 29);
      const drop = 17 + t * 8;
      const boughs = 3 + Math.round(t * 5);
      for (let i = 0; i <= boughs; i++) {
        const u = (i / boughs) * 2 - 1; // -1 left tip, 1 right tip
        const ex = u * half + jit(2);
        const end = apex - drop - (1 - Math.abs(u)) * 7 + jit(2.5);
        spike(X(0), Y(apex + 8), X(ex), Y(end), 5 + t * 2.5, (tiers - k) * 12 + (1 - Math.abs(u)) * 4 + rng(), group, free, phase);
      }
    }
    spike(X(0), Y(top + 3), X(0), Y(top - 16), 1, tiers * 12 + 8, 0, 1, 0);
    // the tip is drawn point upwards
    const tip = leaves[leaves.length - 1]!;
    [tip.x, tip.y, tip.x2, tip.y2, tip.rx] = [tip.x2!, tip.y2!, tip.x, tip.y, 5];
  } else if (variant === 'birch') {
    const crown: [number, number, number, number][] = [
      [2, 156, 14, 12], [18, 138, 13, 11], [-12, 134, 15, 12], [6, 118, 14, 11],
      [-24, 104, 13, 11], [21, 100, 15, 12], [-6, 94, 11, 9], [-18, 74, 12, 10], [20, 66, 11, 9],
    ];
    crown.forEach(([dx, up, rx, ry], i) => clump(dx + jit(2.5), up + jit(2.5) + shape * (i % 2 ? 3 : -2), rx, ry, i, (up - 55) / 105));
  } else {
    // cedar: flat pads of needles stepped up a crooked trunk
    const pads: [number, number, number, number][] = [
      [4, 148, 28, 10], [-30, 128, 26, 9], [32, 120, 28, 10], [-4, 110, 22, 9],
      [-42, 96, 24, 9], [36, 88, 24, 9], [-30, 68, 20, 8], [42, 58, 18, 7],
    ];
    pads.forEach(([dx, up, rx, ry], i) => {
      const x = dx + jit(2), y = up + jit(2) - shape * (i % 3) * 2, free = (up - 50) / 100;
      const g = clump(x - rx * 0.4, y - 1, rx * 0.62, ry, i * 2, free);
      for (const [ox, oy, k] of [[rx * 0.4, 0, 0.62], [0, 4, 0.58]] as const) {
        clump(x + ox, y + oy, rx * k, ry, i * 2 + 1, free);
        // the three clumps of a pad move as one
        for (let j = leaves.length - 1; j >= 0 && leaves[j]!.group === groups - 1; j--) {
          leaves[j]!.group = g;
          leaves[j]!.phase = leaves[0]!.phase + i;
        }
        groups--;
      }
      for (let m = 0; m < 4; m++) moss.push([Math.round(X(x + jit(rx * 0.8))), Math.round(Y(y - ry + 3)), Math.round(5 + rng() * 11), g]);
    });
  }
  return { leaves, moss, nuts };
}

/** The sprite size of a canopy, the lowest row its foliage reaches, and the row that sits on the ground line. */
export function canopyMetrics(variant: TreeVariant, shape: number): { w: number; h: number; bottom: number; ground: number } {
  const { cw, ch, canopyUp } = SIZE[variant];
  const l = layoutFor(variant, shape);
  const low = Math.max(...l.leaves.map((b) => Math.max(b.y + b.ry, b.y2 ?? 0)));
  // the ground line is ROOT_MARGIN above the bottom of the tree's tile
  return { w: cw, h: ch, bottom: Math.min(ch, Math.round(low)), ground: canopyUp + ROOT_MARGIN };
}

// ---- rendering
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

/** Ink every empty pixel that touches a solid one. */
function inkAround(rgba: Uint8Array, solid: Uint8Array, w: number, h: number, ink: number) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      if ((x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w])) {
        put(rgba, w, x, y, ink);
      }
    }
  }
}

/** One frame of a tree's canopy. */
export function renderCanopy(variant: TreeVariant, shape: number, frame: number, wind: WindLevel): TreePixels {
  const L = layoutFor(variant, shape), pal = PALETTES[variant];
  const { cw: w, ch: h } = SIZE[variant], N = w * h;
  const Z = new Float32Array(N).fill(-1e9), ID = new Int16Array(N).fill(-1);
  const V = new Float32Array(N), SH = new Float32Array(N);
  const amp = AMPLITUDE[wind], ang = (Math.PI * 2 * frame) / SWAY_FRAMES;
  const moved = (up: number, phase: number) => {
    const wt = 0.3 + 0.7 * Math.max(0, Math.min(1, up));
    return {
      dx: Math.round(amp * wt * Math.sin(ang - up * 0.8 + phase)),
      dy: Math.round(amp * 0.35 * wt * Math.sin(2 * ang + phase)),
    };
  };

  const paint = (x: number, y: number, z: number, group: number, value: number, lx: number, ly: number) => {
    if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return;
    const i = y * w + x;
    if (z <= Z[i]!) return;
    // little leaves: slanted, uneven dabs, each lit as a whole with a darker underside
    const sy = ly + ((lx >> 1) & 3) - (lx & 1);
    const row = sy >> 2, sx = lx + Math.floor(hash3(row, group, 5) * 4), col = sx >> 2;
    const dab = hash3(col, row, group + 3), clumpy = hash3(lx >> 3, ly >> 3, group + 41);
    Z[i] = z;
    ID[i] = group;
    V[i] = value + (dab - 0.5) * 0.55 + (clumpy - 0.5) * 0.25 - ((sy & 3) === 3 && (sx & 3) !== 0 ? 0.32 : 0);
    SH[i] = hash3(col * 7 + 3, row * 5 + 1, group + 31);
  };

  for (const b of L.leaves) {
    const { dx, dy } = moved(b.up, b.phase);
    if (b.x2 === undefined) {
      const cx = b.x + dx, cy = b.y + dy;
      // the leaf texture is anchored to the shape, so it travels with it
      const ox = Math.round(cx), oy = Math.round(cy);
      for (let y = Math.floor(cy - b.ry); y <= Math.ceil(cy + b.ry); y++) {
        for (let x = Math.floor(cx - b.rx); x <= Math.ceil(cx + b.rx); x++) {
          const u = (x - cx) / b.rx, v = (y - cy) / b.ry, d2 = u * u + v * v;
          if (d2 > 1) continue;
          const nz = Math.sqrt(1 - d2);
          paint(x, y, b.z + nz * Math.min(b.rx, b.ry) * 0.3, b.group, u * LIGHT[0]! + v * LIGHT[1]! + nz * LIGHT[2]!, x - ox + 64, y - oy + 64);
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
      const y = Math.round(b.y + dir * s) + dy;
      const taper = variant === 'willow' ? Math.min(1, (1 - t) * 2.2 + 0.15) : Math.min(1, (1 - t) * 1.1 + 0.12);
      // jagged edges: needles and hanging leaves
      const half = Math.max(0.6, b.rx * taper - ((s % 4) === 3 ? 1.4 : 0));
      for (let x = Math.round(mx - half); x <= Math.round(mx + half); x++) {
        const u = Math.max(-1, Math.min(1, (x - mx) / (half + 0.5)));
        // willow strands have a lit spine and a dark right edge; pine boughs go from shadow at the stem to lit tips
        const value =
          variant === 'willow'
            ? 0.7 - u * 0.55 - t * 0.3 - (u > 0.55 ? 0.45 : 0)
            : 0.12 - u * 0.3 + t * 0.75 - (u > 0.6 ? 0.3 : 0);
        paint(x, y, b.z + (1 - Math.abs(u)) * 1.5, b.group, value, x - Math.round(mx) + 64, s);
      }
    }
  }

  const tone = new Int8Array(N).fill(-1);
  for (let i = 0; i < N; i++) {
    if (ID[i]! < 0) continue;
    let t = toneOf(V[i]!);
    // leaves catching the light as the crown moves: a few pixels per frame step up a tone
    if (t >= 1 && Math.floor(SH[i]! * SWAY_FRAMES * 2) === frame) t -= 1;
    tone[i] = t;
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
  inkAround(rgba, solid, w, h, pal.leafInk);

  const moveOf = (group: number) => {
    const b = L.leaves.find((l) => l.group === group)!;
    return moved(b.up, b.phase);
  };
  for (const [mx, my, len, group] of L.moss) {
    const { dx, dy } = moveOf(group);
    for (let s = 0; s < len; s++) {
      const x = mx + dx + (s > len / 2 ? Math.round(Math.sin(ang) * (amp / 2)) : 0), y = my + dy + s;
      if (x < 2 || x > w - 3 || y > h - 3) continue;
      put(rgba, w, x, y, s < len - 3 ? GR.mid : GR.highlight);
      if (s < len / 2) put(rgba, w, x + 1, y, GR.shadow);
    }
  }
  for (const [nx, ny] of L.nuts) {
    const x = Math.round(nx), y = Math.round(ny);
    if (!solid[y * w + x]) continue;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
      put(rgba, w, x + i, y + j, j === 0 ? WD.deep : j === 1 ? PW.shadow : i === 0 ? SW.mustard : PW.highlight);
    }
  }
  if (variant === 'birch') {
    // sunlit yellow on the tops of the clumps
    for (let i = 0; i < N; i++) {
      if (tone[i] !== 0) continue;
      const x = i % w, y = (i / w) | 0;
      if (y < h * 0.42 && hash3(x >> 1, y >> 1, 77 + shape) < (y < h * 0.2 ? 0.4 : 0.16)) put(rgba, w, x, y, PAL.light.core);
    }
  }
  return { w, h, rgba, baseX: w / 2, baseY: canopyMetrics(variant, shape).ground };
}

// ---- trunks
/** A tapered limb along points of [x across from the trunk, height above ground, half width]. */
type Limb = [number, number, number][];

const LIMBS: Record<TreeVariant, Limb[]> = {
  oak: [
    [[0, 0, 12], [-1, 14, 9], [1, 30, 9], [0, 46, 8]],
    [[-6, 8, 5], [-18, 1, 3.5], [-28, -2, 1]], [[6, 8, 5], [17, 2, 3.5], [29, -1, 1]], [[-2, 6, 4], [-6, -3, 1.5]], [[3, 6, 4], [10, -4, 1.5]],
    [[-2, 30, 6], [-20, 48, 4.5], [-42, 62, 3]], [[2, 32, 6], [20, 50, 4.5], [44, 60, 2.5]],
    [[0, 42, 6], [-12, 70, 4], [-24, 100, 2.5]], [[1, 44, 6], [12, 72, 4], [28, 98, 2.5]], [[0, 44, 5], [0, 90, 2.5]],
    [[-20, 48, 2.5], [-48, 80, 1.5]], [[20, 50, 2.5], [48, 82, 1.5]],
  ],
  pine: [
    [[0, 0, 8], [0, 12, 6.5], [0, 32, 5.5]],
    [[-4, 5, 3], [-12, -1, 1]], [[4, 5, 3], [12, -1, 1]],
  ],
  willow: [
    [[6, 0, 10], [-3, 16, 7], [-7, 34, 7], [2, 56, 6.5], [4, 90, 4]],
    [[2, 7, 4], [-13, 0, 2.5], [-23, -2, 1]], [[8, 7, 4], [19, 1, 2.5], [27, -3, 1]], [[6, 5, 3], [3, -4, 1.5]],
    [[-6, 40, 4], [-24, 62, 3], [-34, 90, 2]], [[2, 54, 4], [22, 74, 3], [36, 90, 2]],
  ],
  birch: [
    [[0, 0, 6], [-1, 10, 4.2], [1, 60, 4], [-1, 110, 3], [2, 148, 1.5]],
    [[-2, 4, 2.5], [-9, -2, 1]], [[2, 4, 2.5], [9, -2, 1]],
    [[0, 56, 1.8], [-18, 72, 1]], [[0, 50, 1.8], [20, 64, 1]], [[0, 80, 2], [-22, 102, 1]],
    [[0, 84, 2], [20, 100, 1]], [[0, 108, 1.8], [-12, 130, 1]], [[0, 120, 1.8], [16, 136, 1]],
  ],
  cedar: [
    [[0, 0, 11], [-5, 16, 8], [6, 40, 7.5], [-7, 70, 6.5], [7, 98, 5], [-3, 122, 4], [4, 146, 2.5]],
    [[-4, 8, 5], [-17, 0, 3], [-27, -2, 1]], [[3, 8, 5], [16, 1, 3], [26, -2, 1]], [[0, 6, 3], [3, -4, 1.5]],
    [[2, 46, 3.5], [-14, 62, 2.5], [-30, 66, 1.5]], [[3, 36, 3], [20, 52, 2.5], [40, 56, 1.5]],
    [[-6, 72, 3.5], [-22, 88, 2.5], [-40, 94, 1.5]], [[2, 82, 3], [18, 84, 2], [34, 86, 1.5]],
    [[5, 100, 3], [18, 114, 2], [32, 118, 1.5]], [[0, 114, 2.5], [-16, 124, 2], [-30, 126, 1.5]],
  ],
};

/** The trunk with its roots and limbs. The renderer lays its contact shadow. Static. */
export function renderTrunk(variant: TreeVariant, shape: number): TreePixels {
  const pal = PALETTES[variant];
  const { tw: w, th: h } = SIZE[variant];
  const cx = w / 2, ground = h - ROOT_MARGIN;
  const rgba = new Uint8Array(w * h * 4);
  const solid = new Uint8Array(w * h);
  const mirror = shape === 1 ? -1 : 1;

  for (const limb of LIMBS[variant]) {
    for (let k = 0; k < limb.length - 1; k++) {
      const [ax, aup, ar] = limb[k]!, [bx, bup, br] = limb[k + 1]!;
      const x0 = cx + ax * mirror, y0 = ground - aup, x1 = cx + bx * mirror, y1 = ground - bup;
      const len = Math.hypot(x1 - x0, y1 - y0), steps = Math.ceil(len * 2);
      // across the limb, pointing toward the light
      let nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
      if (nx * LIGHT[0]! + ny * LIGHT[1]! < 0) [nx, ny] = [-nx, -ny];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t, r = ar + (br - ar) * t;
        for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) {
          for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
            if (x < 1 || y < 1 || x > w - 2 || y > h - 3) continue;
            if (Math.hypot(x - px, y - py) > r) continue;
            const side = ((x - px) * nx + (y - py) * ny) / r; // 1 the lit edge, -1 the far edge
            let tn = side > 0.45 ? 0 : side > -0.15 ? 1 : side > -0.65 ? 2 : 3;
            // bark: ridges running up the wood
            const streak = hash3(x >> 1, y >> 3, 53 + shape);
            if (variant !== 'birch' && streak < 0.28) tn = Math.min(3, tn + 1);
            if (y > ground - 2) tn = Math.min(3, tn + 1);
            let colour = pal.bark[tn]!;
            // birch: dark marks across the white bark
            if (variant === 'birch' && hash3(y >> 1, x >> 3, 61 + shape) < 0.2) colour = pal.barkInk;
            // cedar: moss and ivy climbing the lower trunk
            if (variant === 'cedar') {
              const up = ground - y;
              const ivy = hash3((x + (y >> 2)) >> 2, y >> 2, 71 + shape);
              if (up < 44 && ivy < 0.42 - up * 0.007) colour = hash3(x >> 1, y >> 1, 73) < 0.4 ? FO.highlight : FO.mid;
              else if (side > -0.2 && ivy > 0.8) colour = GR.mid;
            }
            put(rgba, w, x, y, colour);
            solid[y * w + x] = 1;
          }
        }
      }
    }
  }
  inkAround(rgba, solid, w, h, pal.barkInk);
  return { w, h, rgba, baseX: w / 2, baseY: h };
}
