// Boulders in three sizes: knee high, waist high, and taller than a character. Faceted, lit from the top left, with moss
// on the upward faces. Ground shadows are drawn by the map, not here. Pure: no Pixi.

import { selOut } from './selout';
import { PAL } from './palette';
import { Pix, hash3 } from './pix';

const { stone: ST, grass: GR } = PAL;

export const BOULDER_SIZES = {
  small: { w: 32, h: 32 },
  medium: { w: 32, h: 36 },
  large: { w: 64, h: 72 },
} as const;
export type BoulderSize = keyof typeof BOULDER_SIZES;
export const BOULDER_VARIANTS = 3;

/** One lump of rock: centre, radii, and how many facets it breaks into. */
type Lump = [cx: number, cy: number, rx: number, ry: number, facets: number];

/** Lumps per size and variant, back to front. Every one stands on row h - 2. */
const LUMPS: Record<BoulderSize, Lump[][]> = {
  small: [
    [[14, 24, 9, 7, 3], [23, 27, 5, 4, 2]],
    [[17, 24, 11, 7, 4]],
    [[10, 26, 6, 5, 3], [20, 23, 8, 8, 3]],
  ],
  medium: [
    [[16, 20, 13, 15, 5]],
    [[19, 18, 11, 16, 5], [9, 27, 7, 8, 3]],
    [[13, 21, 11, 14, 5], [24, 26, 6, 9, 3]],
  ],
  large: [
    [[32, 37, 23, 32, 8], [14, 55, 12, 15, 4], [51, 59, 10, 12, 3]],
    [[40, 36, 20, 33, 7], [21, 46, 18, 24, 6], [48, 61, 13, 10, 6]],
    [[27, 40, 21, 30, 7], [47, 47, 14, 23, 5], [13, 62, 11, 9, 5]],
  ],
};

function lump(p: Pix, [cx, cy, rx, ry, facets]: Lump, seed: number) {
  const floor = p.h - 2;
  // an angular outline: straight edges between a handful of jittered corners
  const N = 9;
  const corners = Array.from({ length: N }, (_, i) => {
    const a = ((i + (hash3(seed, i, 60) - 0.5) * 0.55) / N) * Math.PI * 2;
    const r = 0.9 + hash3(seed, i, 61) * 0.24;
    // squared off a little, so the rock sits heavy rather than round
    const c = Math.cos(a), n = Math.sin(a);
    return [cx + Math.sign(c) * Math.abs(c) ** 0.8 * r * rx, cy + Math.sign(n) * Math.abs(n) ** 0.8 * r * ry] as const;
  });
  const inside = (x: number, y: number) => {
    if (y > floor || y < 2 || x < 2 || x > p.w - 3) return false;
    let hit = false;
    for (let i = 0, j = N - 1; i < N; j = i++) {
      const [ax, ay] = corners[i]!, [bx, by] = corners[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
    return hit;
  };
  // facet centres on a jittered spiral, so they cover the face evenly
  const seeds = Array.from({ length: facets }, (_, i) => {
    const t = i * 2.4 + hash3(seed, i, 62), r = Math.sqrt((i + 0.5) / facets) * 0.9;
    return { x: cx + Math.cos(t) * r * rx, y: cy + Math.sin(t) * r * ry };
  });
  const facetAt = (x: number, y: number) => {
    let best = 0, bd = Infinity;
    seeds.forEach((s, i) => {
      // stretched upright, so the faces split like cleaved stone
      const d = Math.abs(x - s.x) * 1.5 + Math.abs(y - s.y) * 0.8 + Math.abs(x - s.x + (y - s.y)) * 0.4;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };
  const tones = [ST.deep, ST.shadow, ST.mid, ST.highlight];
  const x0 = Math.floor(cx - rx * 1.2 - 2), x1 = Math.ceil(cx + rx * 1.2 + 2);
  const y0 = Math.floor(cy - ry * 1.2 - 2), y1 = floor;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inside(x, y)) continue;
      const f = facetAt(x, y), s = seeds[f]!;
      const light = -((s.x - cx) / rx) * 0.55 - ((s.y - cy) / ry) * 0.85;
      let tone = light > 0.35 ? 3 : light > -0.25 ? 2 : 1;
      if (facetAt(x, y + 1) !== f) tone -= 1;
      else if (facetAt(x, y - 1) !== f) tone += 1;
      // the underside turns away from the sky
      if (y > floor - 3) tone -= 1;
      if (hash3(x, y, seed + 63) < 0.05) tone -= 1;
      // the edge of a front lump reads against the one behind
      if (p.alphaAt(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1))) tone = 0;
      let c: number = tones[Math.max(0, Math.min(3, tone))]!;
      // moss settles on top and hangs down in tongues
      const depth = (y - (cy - ry)) / ry;
      const reach = 0.15 + hash3(x >> 2, seed, 64) * 0.5 + (x < cx ? 0.12 : 0);
      if (depth < reach && hash3(x >> 3, seed, 65) < 0.78) {
        c = !inside(x, y - 2) || hash3(x, y, 66) < 0.2 ? GR.highlight : depth > reach - 0.12 ? GR.shadow : GR.mid;
      }
      p.set(x, y, c);
    }
  }
}

export function boulder(size: BoulderSize, variant = 0): Pix {
  const { w, h } = BOULDER_SIZES[size];
  const p = new Pix(w, h);
  const lumps = LUMPS[size][variant % BOULDER_VARIANTS]!;
  lumps.forEach((l, i) => lump(p, l, variant * 17 + i * 5 + w));
  selOut(p, true);
  // grass growing against the foot
  const left = Math.min(...lumps.map(([cx, , rx]) => cx - rx));
  const right = Math.max(...lumps.map(([cx, , rx]) => cx + rx));
  for (let x = Math.max(1, Math.round(left)); x < Math.min(w - 1, right); x += 2) {
    if (hash3(x, variant, 67) > 0.45) continue;
    const tall = 2 + Math.floor(hash3(x, variant, 68) * (size === 'large' ? 5 : 3));
    p.vline(x, h - 1 - tall, tall, hash3(x, variant, 69) < 0.5 ? GR.mid : GR.highlight);
    p.set(x + 1, h - 2, GR.shadow);
  }
  return p;
}
