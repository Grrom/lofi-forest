// Micro-biome ground overlays and swaying meadow flora, drawn from code.
// Pure (no Pixi), 100% opaque pixels, strict ART_PALETTE colors, light from top-left.

import { PAL } from './palette';
import { Pix, type Rgb } from './pix';
import { SWAY_FRAMES_SMALL } from './props';
import { TILE } from './tiles';

const {
  grass: GR,
  foliage: FO,
  dirt: DT,
  stone: ST,
  wood: WD,
  brick: BR,
  swatch: SW,
  light: LT,
  water: WA,
} = PAL;

export const WOODLAND_FLOOR_VARIANTS = 6;
export const PATH_ACCENT_VARIANTS = 4;
export const MEADOW_SPRIG_VARIANTS = 4;

/**
 * Transparent-background 32x32 woodland floor overlays placed around tree trunks & boulders:
 * soft moss pads, fallen leaves, tiny toadstools, twigs, and mossy pebbles.
 */
export function woodlandFloor(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  const v = ((variant % WOODLAND_FLOOR_VARIANTS) + WOODLAND_FLOOR_VARIANTS) % WOODLAND_FLOOR_VARIANTS;

  if (v === 0) {
    // Soft woodland moss pad + tiny clover cluster
    p.ball(12, 19, 6.5, 4.2, [GR.shadow, GR.shadow, GR.deep, GR.deep]);
    p.ball(17, 21, 5.2, 3.2, [GR.shadow, GR.deep, GR.deep, GR.deep]);
    p.set(10, 17, FO.mid).set(11, 17, FO.highlight).set(13, 18, FO.mid);
    p.set(15, 20, GR.mid).set(18, 20, FO.mid).set(9, 20, GR.mid);
    // Tiny clover trio nearby
    for (const [cx, cy] of [[22, 12], [25, 13], [23, 15]] as const) {
      p.rect(cx, cy, 2, 2, GR.highlight).set(cx + 1, cy + 1, GR.shadow);
    }
    return p;
  }

  if (v === 1) {
    // Fallen autumn-tinted forest leaves & pine needles
    const leaves: Array<[number, number, Rgb, Rgb]> = [
      [7, 10, SW.mustard, SW.rust],
      [15, 16, SW.rust, BR.mid],
      [23, 12, SW.mustard, WD.mid],
      [11, 24, SW.rust, WD.shadow],
      [21, 23, SW.mustard, SW.rust],
      [18, 8, FO.mid, FO.shadow],
    ];
    for (const [x, y, hi, lo] of leaves) {
      p.set(x, y, hi).set(x + 1, y, hi).set(x + 1, y + 1, lo).set(x + 2, y + 1, lo);
    }
    // Fine pine needles
    p.hline(8, 17, 3, WD.shadow).set(10, 18, WD.deep);
    p.hline(20, 18, 3, WD.mid).set(22, 19, WD.deep);
    return p;
  }

  if (v === 2) {
    // Mossy ring + pair of tiny woodland toadstools
    p.ball(15, 22, 7, 3.8, [GR.shadow, GR.shadow, GR.deep, GR.deep]);
    p.set(11, 21, GR.mid).set(19, 21, FO.mid);
    // Larger toadstool (left)
    p.vline(12, 17, 4, SW.cream).vline(13, 17, 4, ST.highlight);
    p.hline(10, 16, 6, BR.mid).hline(10, 15, 6, BR.highlight).hline(11, 14, 4, BR.highlight);
    p.set(11, 15, SW.cream).set(14, 15, SW.cream);
    p.hline(11, 21, 4, GR.deep);
    // Smaller toadstool (right)
    p.vline(18, 19, 3, SW.cream);
    p.hline(17, 18, 3, SW.rust).hline(17, 17, 3, BR.highlight).set(18, 17, SW.cream);
    p.hline(17, 22, 3, GR.deep);
    return p;
  }

  if (v === 3) {
    // Fallen woodland twig with forked branchlet + two fallen leaves
    for (let i = 0; i < 11; i++) {
      const x = 8 + i;
      const y = 19 - Math.floor(i * 0.35);
      p.set(x, y, i < 5 ? WD.mid : WD.highlight);
      p.set(x, y + 1, WD.deep);
    }
    // Forked side twig
    p.set(14, 15, WD.mid).set(15, 14, WD.highlight).set(16, 13, WD.mid);
    p.set(15, 15, WD.deep).set(16, 14, WD.deep);
    // Two tucked leaves & tiny moss tuft
    p.set(9, 22, SW.mustard).set(10, 22, SW.rust).set(10, 23, WD.shadow);
    p.set(21, 17, SW.rust).set(22, 16, SW.mustard).set(22, 17, BR.mid);
    p.hline(13, 21, 3, GR.deep).set(14, 20, GR.shadow);
    return p;
  }

  if (v === 4) {
    // Mossy woodland pebbles + ferny grass blades
    p.ball(11, 18, 3.4, 2.2, [ST.highlight, ST.mid, ST.shadow, ST.deep]);
    p.set(10, 17, GR.shadow).set(11, 16, FO.mid);
    p.ball(20, 22, 2.6, 1.8, [ST.highlight, ST.mid, ST.shadow, ST.deep]);
    p.ball(15, 24, 2.0, 1.4, [ST.mid, ST.shadow, ST.deep, ST.deep]);
    // Tiny shaded fern sprigs tucked beside pebbles
    p.vline(7, 16, 3, GR.deep).set(6, 16, FO.mid).set(8, 15, GR.highlight);
    p.vline(23, 19, 3, GR.deep).set(24, 19, FO.mid).set(22, 18, GR.highlight);
    return p;
  }

  // v === 5: Warm forest leaf litter + small pale meadow mushroom + clover
  p.set(8, 13, SW.mustard).set(9, 13, SW.mustard).set(9, 14, SW.rust);
  p.set(22, 18, SW.rust).set(23, 18, BR.mid).set(23, 19, WD.shadow);
  p.set(14, 25, SW.mustard).set(15, 24, SW.mustard).set(15, 25, SW.rust);
  // Small pale cream cap mushroom
  p.vline(16, 16, 3, ST.highlight);
  p.hline(14, 15, 5, ST.highlight).hline(15, 14, 3, SW.cream);
  p.hline(15, 19, 3, GR.deep);
  // Two clover pads
  p.rect(9, 21, 2, 2, GR.highlight).set(11, 22, GR.shadow);
  p.rect(20, 11, 2, 2, GR.shadow).set(21, 10, GR.highlight);
  return p;
}

/**
 * Subtle 32x32 dirt/sand path ground accents: weathered pebble clusters,
 * stray grass blades poking through worn earth, and occasional fallen leaves/twigs.
 */
export function pathAccent(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  const v = ((variant % PATH_ACCENT_VARIANTS) + PATH_ACCENT_VARIANTS) % PATH_ACCENT_VARIANTS;

  if (v === 0) {
    // Weathered cluster of tiny trail pebbles
    p.hline(9, 13, 3, ST.highlight).hline(9, 14, 3, ST.mid).hline(9, 15, 3, DT.deep);
    p.hline(14, 15, 2, ST.mid).hline(14, 16, 2, DT.deep);
    p.hline(21, 22, 3, ST.highlight).hline(20, 23, 4, ST.mid).hline(21, 24, 3, DT.deep);
    p.set(11, 22, DT.shadow).set(12, 22, ST.shadow);
    return p;
  }

  if (v === 1) {
    // Stray grass sprigs poking up through trodden dirt edge
    p.vline(7, 19, 3, GR.shadow).set(6, 18, GR.highlight).set(8, 19, GR.mid).hline(6, 22, 3, DT.deep);
    p.vline(23, 11, 3, GR.shadow).set(24, 10, GR.highlight).set(22, 12, GR.mid).hline(22, 14, 3, DT.deep);
    p.set(15, 24, ST.mid).set(16, 24, ST.shadow).set(15, 25, DT.deep);
    return p;
  }

  if (v === 2) {
    // Sun-baked earth crack + tiny pebbles
    p.hline(10, 16, 4, DT.shadow).hline(13, 17, 3, DT.shadow).set(16, 18, DT.deep);
    p.set(12, 15, DT.highlight).set(14, 16, DT.highlight);
    p.hline(19, 11, 2, ST.highlight).hline(19, 12, 2, ST.shadow);
    p.set(8, 24, ST.mid).set(9, 24, DT.deep);
    return p;
  }

  // v === 3: Stray blown leaves + tiny twig on path
  p.set(10, 12, SW.mustard).set(11, 12, SW.rust).set(11, 13, DT.deep);
  p.set(21, 21, SW.rust).set(22, 20, SW.mustard).set(22, 21, DT.deep);
  p.hline(14, 24, 4, WD.mid).hline(14, 25, 4, DT.deep).set(17, 23, WD.highlight);
  return p;
}

/**
 * Delicate 32x32 swaying meadow flora (clover sprigs, tiny dandelion puffs, wildflower buds)
 * animating on wall-clock time alongside standard grass tufts.
 */
export function meadowSprig(variant: number, frame: number, gust: 0 | 1 | 2 = 0): Pix {
  const p = new Pix(TILE, TILE);
  const v = ((variant % MEADOW_SPRIG_VARIANTS) + MEADOW_SPRIG_VARIANTS) % MEADOW_SPRIG_VARIANTS;
  const f = ((frame % SWAY_FRAMES_SMALL) + SWAY_FRAMES_SMALL) % SWAY_FRAMES_SMALL;
  const gustBias = gust === 2 ? 2 : gust === 1 ? 1 : 0;
  const amp = 1;
  const sway = gustBias + Math.round(Math.sin((Math.PI * 2 * f) / SWAY_FRAMES_SMALL) * amp);

  if (v === 0) {
    // Pair of delicate white dandelion seed-puffs
    const stalks = [
      { bx: 11, top: 15, s: sway },
      { bx: 21, top: 18, s: gustBias + Math.round(Math.sin((Math.PI * 2 * f) / SWAY_FRAMES_SMALL + 1.4) * amp) },
    ];
    for (const st of stalks) {
      p.hline(st.bx - 2, 25, 5, GR.shadow).set(st.bx - 2, 24, GR.highlight).set(st.bx + 2, 24, GR.mid);
      for (let y = st.top + 2; y <= 24; y++) {
        const t = (24 - y) / Math.max(1, 24 - st.top);
        p.set(st.bx + Math.round(st.s * t * t), y, y > 21 ? GR.deep : GR.shadow);
      }
      const hx = st.bx + st.s;
      const hy = st.top;
      p.rect(hx - 1, hy - 1, 3, 3, ST.highlight);
      p.set(hx, hy - 1, SW.cream).set(hx - 1, hy, SW.cream).set(hx, hy, SW.cream).set(hx + 1, hy, SW.cream);
      p.set(hx, hy - 2, SW.cream).set(hx + 1, hy - 1, ST.highlight);
    }
    return p;
  }

  if (v === 1) {
    // Bright yellow buttercup / dandelion blossom sprigs
    const stems = [
      { bx: 10, top: 17, s: sway },
      { bx: 18, top: 14, s: gustBias + Math.round(Math.sin((Math.PI * 2 * f) / SWAY_FRAMES_SMALL + 1.1) * amp) },
      { bx: 24, top: 20, s: sway },
    ];
    for (const st of stems) {
      p.hline(st.bx - 1, 26, 3, GR.deep);
      for (let y = st.top + 1; y <= 25; y++) {
        const t = (25 - y) / Math.max(1, 25 - st.top);
        p.set(st.bx + Math.round(st.s * t), y, GR.shadow);
      }
      const hx = st.bx + st.s;
      p.rect(hx - 1, st.top - 1, 2, 2, SW.mustard).set(hx - 1, st.top - 1, LT.inner);
    }
    return p;
  }

  if (v === 2) {
    // Lush clover clump with tiny blue meadow buds
    for (const [cx, cy] of [[9, 21], [13, 22], [11, 19], [20, 17], [23, 18], [21, 15]] as const) {
      p.rect(cx, cy, 2, 2, GR.highlight).set(cx + 1, cy + 1, GR.shadow);
    }
    // Two swaying blue forget-me-not tips
    const dx = sway;
    p.vline(15, 16, 6, GR.shadow).set(15 + dx, 15, WA.shallow).set(15 + dx, 14, WA.shimmer).set(16 + dx, 15, WA.shimmer);
    p.vline(19, 18, 5, GR.shadow).set(19 + dx, 17, WA.shallow).set(19 + dx, 16, WA.shimmer);
    return p;
  }

  // v === 3: Fine sunlit meadow grass fan with pink/cream wildflower tips
  const blades = [
    { bx: 9, h: 7, lean: -1 },
    { bx: 14, h: 9, lean: 0 },
    { bx: 19, h: 8, lean: 1 },
    { bx: 23, h: 6, lean: 1 },
  ];
  for (const b of blades) {
    p.hline(b.bx - 1, 26, 3, GR.deep);
    for (let i = 0; i < b.h; i++) {
      const t = i / b.h;
      const x = b.bx + Math.round((b.lean + sway) * t * t);
      const y = 25 - i;
      p.set(x, y, i >= b.h - 2 ? GR.highlight : i < 2 ? GR.deep : GR.shadow);
    }
  }
  const tx = 14 + sway;
  p.set(tx, 15, BR.highlight).set(tx + 1, 15, SW.cream);
  const tx2 = 19 + 1 + sway;
  p.set(tx2, 16, SW.cream).set(tx2, 15, BR.highlight);
  return p;
}
