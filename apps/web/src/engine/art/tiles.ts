// The ground and building tiles, drawn from code: 32 x 32, a few flat tones per material, light from the top left. Some
// are plain; some know their neighbours (a shoreline where water meets land, a grass lip where a path meets the meadow,
// a pier's edge beams, a rug's border); water moves. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3, type Rgb } from './pix';

export const TILE = 32;

// ---- palette
const { grass: GR, foliage: FO, dirt: DT, water: WA, stone: ST, wood: WD, pubWood: PW, brick: BR, swatch: SW, light: LT } = PAL;
const G = { light: GR.highlight, mid: GR.shadow, base: GR.mid };

/** Sides of a tile, as bits of a neighbour mask. */
export const SIDE = { N: 1, E: 2, S: 4, W: 8 } as const;
export const MASKS = 16;

// ---- grass
export const GRASS_VARIANTS = 4;
/** Seamless meadow repeats only every GRASS_SPAN x GRASS_SPAN tiles (128x128 wrapping turf). */
export const GRASS_SPAN = 4;
export const GRASS_FIELD_VARIANTS = GRASS_SPAN * GRASS_SPAN;

const GRASS_BLOCK = TILE * GRASS_SPAN;
let grassBlockCache: Pix | null = null;

/** Smooth wrapping value noise on a periodic (periodX x periodY) lattice. */
function wrapNoise(x: number, y: number, scaleX: number, scaleY: number, periodX: number, periodY: number, seed: number): number {
  const fx = x / scaleX;
  const fy = y / scaleY;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const u = fx - x0;
  const v = fy - y0;
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const wx = (i: number) => ((i % periodX) + periodX) % periodX;
  const wy = (j: number) => ((j % periodY) + periodY) % periodY;
  const a = hash3(wx(x0), wy(y0), seed);
  const b = hash3(wx(x0 + 1), wy(y0), seed);
  const c = hash3(wx(x0), wy(y0 + 1), seed);
  const d = hash3(wx(x0 + 1), wy(y0 + 1), seed);
  return (a * (1 - su) + b * su) * (1 - sv) + (c * (1 - su) + d * su) * sv;
}

/**
 * Seamless 128x128 (4x4 tile) meadow turf: broad interwoven organic drifts of mid green and cool sage-moss,
 * gentle horizontal grass grain, and varied asymmetric blade wisps with generous calm breathing room
 * so open fields feel hand-painted rather than stamped on a 32px grid.
 */
function buildGrassBlock(): Pix {
  const p = new Pix(GRASS_BLOCK, GRASS_BLOCK);
  const plot = (x: number, y: number, c: Rgb) =>
    p.set(((x % GRASS_BLOCK) + GRASS_BLOCK) % GRASS_BLOCK, ((y % GRASS_BLOCK) + GRASS_BLOCK) % GRASS_BLOCK, c);

  for (let y = 0; y < GRASS_BLOCK; y++) {
    for (let x = 0; x < GRASS_BLOCK; x++) {
      // Broad organic tonal wave with exact integer divisors of GRASS_BLOCK (128) for 100% seamless wrap
      const drift = wrapNoise(x, y, 16, 16, 8, 8, 101);
      // Smooth medium grass swell (8x8px smooth cells, no blocky 4x2 bricks)
      const swell = wrapNoise(x, y, 8, 8, 16, 16, 107);
      // Soft sunlit dapple crests
      const crest = wrapNoise(x + 11, y + 5, 16, 16, 8, 8, 113);

      const tone = drift * 0.65 + swell * 0.35;
      let c: Rgb = GR.mid;
      if (tone < 0.44) {
        c = FO.mid;
      } else if (crest > 0.86 && swell > 0.66) {
        c = GR.highlight;
      }
      p.set(x, y, c);
    }
  }

  // Soft curved grass-texture strokes & varied asymmetric wisps on a jittered 16x16 cell grid
  // (8x8 = 64 cells across 4x4 tiles, leaving ~40% of cells open for calm breathing space)
  const cells = 8;
  const cellSize = GRASS_BLOCK / cells;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const r = (k: number) => hash3(cx, cy, 130 + k);
      if (r(0) < 0.38) continue; // calm open meadow pocket

      const bx = Math.floor(cx * cellSize + 2 + r(1) * (cellSize - 4));
      const by = Math.floor(cy * cellSize + 3 + r(2) * (cellSize - 5));
      const lean = r(3) < 0.5 ? -1 : 1;
      const style = Math.floor(r(4) * 5);

      if (style === 0) {
        // Delicate 2-blade curved wisp (subtle soft root, no stark bar)
        plot(bx, by, GR.highlight);
        plot(bx, by + 1, GR.highlight);
        plot(bx + lean, by - 1, GR.highlight);
        plot(bx - lean * 2, by + 1, GR.highlight);
        plot(bx - lean, by + 2, FO.mid);
        plot(bx, by + 2, GR.shadow);
      } else if (style === 1) {
        // Low shaded grass ripple (gives soft turf depth without bright polka-dots)
        plot(bx - 1, by + 1, GR.shadow);
        plot(bx, by + 1, GR.shadow);
        plot(bx + 1, by + 1, FO.mid);
        plot(bx, by, FO.mid);
        plot(bx + lean, by, GR.highlight);
      } else if (style === 2) {
        // Asymmetric 3-blade meadow tuft (varied heights, gentle shadow tuck)
        plot(bx, by - 1, GR.highlight);
        plot(bx, by, GR.highlight);
        plot(bx, by + 1, GR.mid);
        plot(bx - 2, by, GR.highlight);
        plot(bx - 2, by + 1, GR.mid);
        plot(bx + 2, by + 1, GR.highlight);
        plot(bx - 1, by + 2, GR.shadow);
        plot(bx, by + 2, GR.shadow);
        plot(bx + 1, by + 2, FO.mid);
      } else if (style === 3) {
        // Tiny low clover cluster
        plot(bx, by, GR.highlight);
        plot(bx + 1, by, GR.highlight);
        plot(bx + 1, by + 1, FO.mid);
        plot(bx + 3, by + 1, GR.highlight);
        plot(bx + 2, by + 2, GR.shadow);
      } else {
        // Single sunlit blade catching light
        plot(bx, by - 1, FO.highlight);
        plot(bx, by, GR.highlight);
        plot(bx - lean, by + 1, GR.shadow);
      }
    }
  }

  return p;
}

/** One 32x32 slice of the seamless 4x4 (128x128) meadow block (`cell = (x % 4) + (y % 4) * 4`). */
export function grassField(cell: number): Pix {
  if (!grassBlockCache) grassBlockCache = buildGrassBlock();
  const c = ((cell % GRASS_FIELD_VARIANTS) + GRASS_FIELD_VARIANTS) % GRASS_FIELD_VARIANTS;
  return grassBlockCache.crop((c % GRASS_SPAN) * TILE, Math.floor(c / GRASS_SPAN) * TILE, TILE, TILE);
}

/** Standalone meadow tile variant (`0..3` map cleanly onto distinct slices of the seamless meadow). */
export function grass(variant: number): Pix {
  const idx = ((variant % GRASS_FIELD_VARIANTS) + GRASS_FIELD_VARIANTS) % GRASS_FIELD_VARIANTS;
  return grassField(idx);
}

export const GRASS_FLOWER_VARIANTS = 2;

/** Meadow with clover and a couple of daisies on the organic grass turf. */
export function grassFlowers(variant: number): Pix {
  const p = grassField((variant * 5 + 3) % GRASS_FIELD_VARIANTS);
  const daisyCount = variant % 2 === 0 ? 2 : 3;
  for (let k = 0; k < daisyCount; k++) {
    const cx = 6 + Math.floor(hash3(variant, k, 11) * 20), cy = 6 + Math.floor(hash3(variant, k, 12) * 20);
    if (k === 2) {
      // Tiny golden buttercup accent
      p.rect(cx - 1, cy - 1, 2, 2, SW.mustard).set(cx - 1, cy - 1, LT.inner).set(cx, cy + 1, GR.shadow);
    } else {
      p.rect(cx - 2, cy, 2, 1, SW.cream).rect(cx + 1, cy, 2, 1, SW.cream);
      p.rect(cx, cy - 2, 1, 2, SW.cream).rect(cx, cy + 1, 1, 2, ST.highlight);
      p.set(cx, cy, SW.mustard);
    }
  }
  const lx = 4 + Math.floor(hash3(variant, 3, 13) * 22), ly = 4 + Math.floor(hash3(variant, 3, 14) * 22);
  for (const [dx, dy] of [[0, 0], [3, 0], [1, 3]]) p.rect(lx + dx, ly + dy, 2, 2, G.light).set(lx + dx + 1, ly + dy + 1, G.mid);
  return p;
}

// ---- dirt
export const DIRT_VARIANTS = 4;
export const DIRT_SPAN = 4;
export const DIRT_FIELD_VARIANTS = DIRT_SPAN * DIRT_SPAN;

const DIRT_BLOCK = TILE * DIRT_SPAN;
let dirtBlockCache: Pix | null = null;

/**
 * Seamless 128x128 (4x4 tile) packed woodland trail: smooth interpolated soil undulations
 * (no 4x2 noisy bricks) and delicate rounded pebbles with generous calm earth between them.
 */
function buildDirtBlock(): Pix {
  const p = new Pix(DIRT_BLOCK, DIRT_BLOCK);
  const plot = (x: number, y: number, c: Rgb) =>
    p.set(((x % DIRT_BLOCK) + DIRT_BLOCK) % DIRT_BLOCK, ((y % DIRT_BLOCK) + DIRT_BLOCK) % DIRT_BLOCK, c);

  for (let y = 0; y < DIRT_BLOCK; y++) {
    for (let x = 0; x < DIRT_BLOCK; x++) {
      const drift = wrapNoise(x, y, 16, 16, 8, 8, 301);
      const swell = wrapNoise(x, y, 8, 8, 16, 16, 307);
      const tone = drift * 0.65 + swell * 0.35;
      let c: Rgb = DT.mid;
      if (tone < 0.27) c = DT.shadow;
      else if (tone > 0.77) c = DT.highlight;
      p.set(x, y, c);
    }
  }

  // Sparse, soft rounded pebbles & fine mineral specks on an 8x8 jittered cell grid
  const cells = 8;
  const cellSize = DIRT_BLOCK / cells;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const r = (k: number) => hash3(cx, cy, 330 + k);
      if (r(0) < 0.45) continue; // calm smooth packed earth

      const px = Math.floor(cx * cellSize + 3 + r(1) * (cellSize - 6));
      const py = Math.floor(cy * cellSize + 3 + r(2) * (cellSize - 6));
      const kind = Math.floor(r(3) * 4);

      if (kind === 0) {
        // Small smooth rounded 2x2 stone pebble (soft DT.shadow tuck, no harsh black bar)
        plot(px, py, ST.highlight);
        plot(px + 1, py, ST.mid);
        plot(px, py + 1, ST.mid);
        plot(px + 1, py + 1, ST.shadow);
        plot(px + 1, py + 2, DT.shadow);
      } else if (kind === 1) {
        // Tiny 2x1 embedded mineral grain
        plot(px, py, ST.highlight);
        plot(px + 1, py, ST.mid);
        plot(px, py + 1, DT.shadow);
      } else if (kind === 2) {
        // Warm sun-baked soil grain pair
        plot(px, py, DT.highlight);
        plot(px + 1, py, DT.highlight);
        plot(px + 1, py + 1, DT.shadow);
      } else {
        // Subtle 1px stone speck + tiny companion dot
        plot(px, py, ST.mid);
        plot(px + 2, py + 1, DT.shadow);
      }
    }
  }
  return p;
}

export function dirtField(cell: number): Pix {
  if (!dirtBlockCache) dirtBlockCache = buildDirtBlock();
  const c = ((cell % DIRT_FIELD_VARIANTS) + DIRT_FIELD_VARIANTS) % DIRT_FIELD_VARIANTS;
  return dirtBlockCache.crop((c % DIRT_SPAN) * TILE, Math.floor(c / DIRT_SPAN) * TILE, TILE, TILE);
}

export function dirt(variant: number): Pix {
  const idx = ((variant % DIRT_FIELD_VARIANTS) + DIRT_FIELD_VARIANTS) % DIRT_FIELD_VARIANTS;
  return dirtField(idx);
}

// ---- sandy dirt
export const SAND_VARIANTS = 4;
export const SAND_SPAN = 4;
export const SAND_FIELD_VARIANTS = SAND_SPAN * SAND_SPAN;

const SAND_BLOCK = TILE * SAND_SPAN;
let sandBlockCache: Pix | null = null;

/**
 * Seamless 128x128 (4x4 tile) warm sandy clearing: silky wind-brushed drifts of pale sand
 * (`dirt.highlight` & warm `skin.base`) with sparse delicate 1px mineral grains.
 */
function buildSandBlock(): Pix {
  const p = new Pix(SAND_BLOCK, SAND_BLOCK);
  const plot = (x: number, y: number, c: Rgb) =>
    p.set(((x % SAND_BLOCK) + SAND_BLOCK) % SAND_BLOCK, ((y % SAND_BLOCK) + SAND_BLOCK) % SAND_BLOCK, c);

  for (let y = 0; y < SAND_BLOCK; y++) {
    for (let x = 0; x < SAND_BLOCK; x++) {
      // Gently elongated horizontal wind-swept sand swells
      const drift = wrapNoise(x, y, 16, 16, 8, 8, 401);
      const ripple = wrapNoise(x, y, 16, 8, 8, 16, 409);
      const tone = drift * 0.6 + ripple * 0.4;
      let c: Rgb = DT.highlight;
      if (tone > 0.64) c = PAL.skin.base;
      p.set(x, y, c);
    }
  }

  // Delicate, sparse single-pixel sand grains (replaces the 14 harsh 2x1 horizontal dashes)
  const cells = 8;
  const cellSize = SAND_BLOCK / cells;
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const r = (k: number) => hash3(cx, cy, 430 + k);
      if (r(0) < 0.42) continue;
      const gx = Math.floor(cx * cellSize + 2 + r(1) * (cellSize - 4));
      const gy = Math.floor(cy * cellSize + 2 + r(2) * (cellSize - 4));
      if (r(3) < 0.5) {
        plot(gx, gy, SW.cream);
        plot(gx + 1, gy, PAL.skin.base);
      } else {
        plot(gx, gy, DT.mid);
      }
    }
  }
  return p;
}

export function sandField(cell: number): Pix {
  if (!sandBlockCache) sandBlockCache = buildSandBlock();
  const c = ((cell % SAND_FIELD_VARIANTS) + SAND_FIELD_VARIANTS) % SAND_FIELD_VARIANTS;
  return sandBlockCache.crop((c % SAND_SPAN) * TILE, Math.floor(c / SAND_SPAN) * TILE, TILE, TILE);
}

export function sand(variant: number): Pix {
  const idx = ((variant % SAND_FIELD_VARIANTS) + SAND_FIELD_VARIANTS) % SAND_FIELD_VARIANTS;
  return sandField(idx);
}

// ---- stepping stones
export const STONE_VARIANTS = 4;

/**
 * Smooth rounded flagstones set flush into the earth: smooth harmonic contours (zero 4x4 block teeth),
 * top-left sunlit bevel, gentle oblique surface shading, pixel-art corner AA, and soft grounded rim.
 */
export function steppingStone(variant: number): Pix {
  const layouts = [
    [[16, 16, 12.2, 8.4]],
    [[11, 11, 8.5, 5.6], [22, 22.5, 7.6, 4.8]],
    [[15, 11, 10.4, 6.5], [9.5, 24.5, 5.6, 3.8], [23.5, 23.5, 4.8, 3.6]],
    [[9.5, 9.5, 5.8, 4.0], [22.5, 14, 6.6, 4.8], [12.5, 22.5, 7.6, 4.8]],
  ];
  const p = new Pix(TILE, TILE);
  layouts[variant % layouts.length]!.forEach(([cx, cy, rx, ry], k) => {
    const seed = variant * 19 + k * 7 + 901;
    const pA = hash3(seed, 1, 91) * Math.PI * 2;
    const pB = hash3(seed, 2, 92) * Math.PI * 2;

    const distOf = (x: number, y: number): number => {
      const dx = (x - cx!) / rx!;
      const dy = (y - cy!) / ry!;
      const ang = Math.atan2(dy, dx);
      // Smooth continuous harmonic contour (no 4x4 hash stairs!)
      const rMod = 1 + Math.sin(ang * 3 + pA) * 0.075 + Math.cos(ang * 2 + pB) * 0.055;
      return Math.hypot(dx, dy) / rMod;
    };

    const inside = (x: number, y: number) => distOf(x, y) <= 1.0;

    for (let y = 1; y < TILE - 1; y++) {
      for (let x = 1; x < TILE - 1; x++) {
        const d = distOf(x, y);
        if (d <= 1.0) {
          const dx = (x - cx!) / rx!;
          const dy = (y - cy!) / ry!;
          const topEdge = !inside(x, y - 1);
          const leftEdge = !inside(x - 1, y);
          const botEdge = !inside(x, y + 1);
          const rightEdge = !inside(x + 1, y);

          let c: Rgb = ST.mid;
          if ((topEdge && dx < 0.55) || (leftEdge && dy < 0.35)) {
            // Sunlit top-left beveled stone rim
            c = ST.highlight;
          } else if (botEdge || (rightEdge && dy > -0.1)) {
            // Soft shaded lower-right bevel
            c = ST.shadow;
          } else if (dx * 0.35 + dy * 0.65 > 0.38) {
            // Gentle oblique shading across lower-right stone face
            c = ST.shadow;
          } else if (dx * 0.4 + dy * 0.6 < -0.36 && hash3(x, y, seed + 5) < 0.45) {
            c = ST.highlight;
          }
          p.set(x, y, c);
        } else if (inside(x, y - 1)) {
          // Soft 1px grounded lip directly beneath the stone's front edge
          p.set(x, y, d < 1.16 ? ST.deep : DT.shadow);
        } else if (d < 1.08 && (inside(x - 1, y) || inside(x + 1, y))) {
          // Subtle diagonal corner anti-aliasing pixel where stone meets soil
          p.set(x, y, ST.shadow);
        }
      }
    }
  });
  return p;
}

// ---- patches: large blotches that run across tile borders
/** Corners of a tile, as bits of a patch mask. */
export const CORNER = { NW: 1, NE: 2, SE: 4, SW: 8 } as const;

/**
 * Smooth continuous field in [0..1] across a tile, given the corners (mask) inside a patch.
 * Edge values depend only on the two shared corners + periodic edge-matched sine curvature,
 * so neighbouring tiles join smoothly without jagged 2x2 noise blocks.
 */
function patchField(mask: number): (x: number, y: number) => number {
  const on = (bit: number) => (mask & bit ? 1 : 0);
  const nw = on(CORNER.NW);
  const ne = on(CORNER.NE);
  const se = on(CORNER.SE);
  const sw = on(CORNER.SW);
  return (x, y) => {
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return 0;
    const u = (x + 0.5) / TILE;
    const v = (y + 0.5) / TILE;
    // Domain-warped smooth coordinates that vanish at opposite tile borders (u=0/1, v=0/1)
    // so horizontal/vertical marching-squares edges bow into soft organic curves instead of straight lines!
    const warpU = Math.max(0, Math.min(1, u + Math.sin(v * Math.PI * 2 + 0.7) * 0.11 * Math.sin(u * Math.PI)));
    const warpV = Math.max(0, Math.min(1, v + Math.sin(u * Math.PI * 2 + 1.9) * 0.11 * Math.sin(v * Math.PI)));
    const su = warpU * warpU * (3 - 2 * warpU);
    const sv = warpV * warpV * (3 - 2 * warpV);
    const top = nw * (1 - su) + ne * su;
    const bottom = sw * (1 - su) + se * su;
    const base = top * (1 - sv) + bottom * sv;
    if (base <= 0.001 || base >= 0.999) return base;
    // Periodic edge-matched gentle ripple so neighbouring tiles always meet seamlessly
    const edgeWave =
      Math.sin((u + v) * Math.PI * 2 + 0.6) * 0.045 +
      Math.sin((2 * u - v) * Math.PI * 2 + 1.3) * 0.025;
    return Math.max(0, Math.min(1, base + edgeWave));
  };
}

function patchShape(mask: number): (x: number, y: number) => boolean {
  const field = patchField(mask);
  return (x, y) => field(x, y) > 0.5;
}

/**
 * A stretch of deeper, cooler meadow with smooth curving organic boundaries and a clean
 * `foliage.mid` anti-aliased transition rim bridging softly into `grass.mid` (no blocky stripes).
 */
export function grassPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  const field = patchField(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const f = field(x, y);
      if (f <= 0.48) continue;
      // 100% opaque cel-shaded low-contrast bands: cool foliage.mid body, deeper grass.shadow inner hollow
      p.set(x, y, f >= 0.74 ? GR.shadow : FO.mid);
    }
  }
  // Crisp cel-shaded 2px grass tips poking out of the upper contour
  for (let y = 3; y < TILE - 2; y += 3) {
    for (let x = 2; x < TILE - 2; x += 4) {
      const f = field(x, y);
      if (f < 0.54) continue;
      if (field(x, y - 3) < 0.48 && hash3(x, y, 953) < 0.55) {
        p.set(x, y - 2, FO.mid).set(x, y - 1, FO.mid);
      } else if (f > 0.78 && hash3(x, y, 951) < 0.12) {
        p.set(x, y - 1, FO.mid).set(x, y, GR.mid);
      }
    }
  }
  return p;
}

/**
 * A warm sunlit meadow clearing in 100% opaque cel-shaded palette tones (`alpha = 1.0`).
 */
export function grassSunPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  const field = patchField(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const f = field(x, y);
      if (f > 0.6) p.set(x, y, GR.highlight);
    }
  }
  // Crisp 2px sunlit grass tips along the upper rim
  for (let y = 3; y < TILE - 2; y += 4) {
    for (let x = 2; x < TILE - 2; x += 5) {
      const f = field(x, y);
      if (f > 0.62 && field(x, y - 3) < 0.58 && hash3(x, y, 977) < 0.55) {
        p.set(x, y - 1, GR.highlight).set(x, y - 2, GR.highlight);
      }
    }
  }
  return p;
}

/** A worn, gently shaded hollow on packed dirt in 100% opaque palette tones. */
export function dirtPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  const field = patchField(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const f = field(x, y);
      if (f <= 0.54) continue;
      p.set(x, y, f >= 0.68 ? DT.shadow : DT.mid);
    }
  }
  return p;
}

/** A warm wind-swept drift on sandy earth in 100% opaque palette tones (`skin.base` & `dirt.mid`). */
export function sandPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  const field = patchField(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const f = field(x, y);
      if (f <= 0.56) continue;
      p.set(x, y, f >= 0.8 ? DT.mid : PAL.skin.base);
    }
  }
  return p;
}

// ---- water
export const WATER_FRAMES = 8;
/** The water repeats only every WATER_SPAN x WATER_SPAN tiles; a variant is a tile's place in that block. */
export const WATER_SPAN = 4;
export const WATER_VARIANTS = WATER_SPAN * WATER_SPAN;
export const WATER_FRAME_MS = 220;

const WATER_BLOCK = TILE * WATER_SPAN;
let waterBlocks: Pix[] = [];

/**
 * One frame of a whole block of lake: slow dark swells, and short crests that rise, drift and fade at their own moments.
 * Everything wraps at the block's edges and over the frame loop.
 */
function waterBlock(frame: number): Pix {
  const p = new Pix(WATER_BLOCK, WATER_BLOCK);
  p.rect(0, 0, WATER_BLOCK, WATER_BLOCK, WA.mid);
  const plot = (x: number, y: number, c: Rgb) =>
    p.set(((x % WATER_BLOCK) + WATER_BLOCK) % WATER_BLOCK, ((y % WATER_BLOCK) + WATER_BLOCK) % WATER_BLOCK, c);
  /** Short arcs on a jittered grid, each living its own part of the loop. */
  const ripples = (cols: number, rows: number, seed: number, colour: Rgb, longest: number, glints: boolean) => {
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const r = (k: number) => hash3(col, row, seed + k);
        if (r(0) < 0.2) continue;
        // how far through its life this ripple is: it grows, then thins away, and rests
        const age = (frame + Math.floor(r(1) * WATER_FRAMES)) % WATER_FRAMES;
        const size = [0.3, 0.65, 0.9, 1, 0.8, 0.5, 0, 0][age]!;
        if (!size) continue;
        const long = Math.max(2, Math.round((longest * 0.4 + r(2) * longest * 0.6) * size));
        // every other row is shifted half a cell, so ripples never line up in columns
        const cx = Math.floor(((col + (row % 2) / 2 + r(3) * 0.8) * WATER_BLOCK) / cols) + Math.floor(age / 2);
        const cy = Math.floor(((row + r(4) * 0.8) * WATER_BLOCK) / rows);
        const left = cx - (long >> 1);
        for (let i = 0; i < long; i++) {
          // ends sit a pixel lower than the middle, so a ripple is an arc rather than a dash
          plot(left + i, cy + (long > 4 && (i < 2 || i >= long - 2) ? 1 : 0), colour);
        }
        if (glints && age === 3 && r(5) < 0.3) for (let i = -1; i <= 1; i++) plot(cx + i, cy, WA.shimmer);
      }
    }
  };
  // faint troughs under brighter crests give the surface two depths
  ripples(4, 9, 3200, WA.deep, 15, false);
  ripples(5, 11, 3000, WA.shallow, 13, true);
  return p;
}

/** The piece of the lake a tile at place `variant` in the block shows. */
export function water(variant: number, frame: number): Pix {
  const f = ((frame % WATER_FRAMES) + WATER_FRAMES) % WATER_FRAMES;
  const block = (waterBlocks[f] ??= waterBlock(f));
  return block.crop((variant % WATER_SPAN) * TILE, Math.floor(variant / WATER_SPAN) * TILE, TILE, TILE);
}

/** Neighbours of a water tile that are land, for `bank`: the four sides, then the four corners. */
export const BANK = { ...SIDE, NE: 16, SE: 32, SW: 64, NW: 128 } as const;
export type BankGround = 'grass' | 'dirt' | 'sand';

/** Drop the corners a neighbouring side already covers, so equal-looking banks share one picture. */
export function bankMask(mask: number): number {
  const covered = (a: number, b: number) => mask & (a | b);
  let m = mask;
  if (covered(BANK.N, BANK.E)) m &= ~BANK.NE;
  if (covered(BANK.S, BANK.E)) m &= ~BANK.SE;
  if (covered(BANK.S, BANK.W)) m &= ~BANK.SW;
  if (covered(BANK.N, BANK.W)) m &= ~BANK.NW;
  return m;
}

const BANK_PX = 5;
/** Radius a bank turns on, so water never ends in a square corner. */
const BANK_TURN = 15;

/** How far from the water's edge the land in a water tile reaches: up to here there is ground to stand on. */
export const BANK_LAND_PX = BANK_PX + 3;

/** How far point (px, py) of a water tile is from the land around it; small is ashore, large is open water. */
export function bankDistance(mask: number, px: number, py: number): number {
  if (!mask) return 99;
  const wave = Math.PI * 2;
  const has = (bit: number, d: number) => (mask & bit ? d : 99);
  const n = has(BANK.N, py - 3), s = has(BANK.S, TILE - py), w = has(BANK.W, px), e = has(BANK.E, TILE - px);
  let d = Math.min(n, s, w, e);
  for (const [a, b] of [[n, w], [n, e], [s, w], [s, e]] as const) {
    if (a < BANK_TURN && b < BANK_TURN) d = Math.min(d, BANK_TURN - Math.hypot(BANK_TURN - a, BANK_TURN - b));
  }
  d = Math.min(
    d,
    has(BANK.NW, Math.hypot(px, py)),
    has(BANK.NE, Math.hypot(TILE - px, py)),
    has(BANK.SW, Math.hypot(px, TILE - py)),
    has(BANK.SE, Math.hypot(TILE - px, TILE - py))
  );
  // ragged, and periodic over a tile so neighbours meet
  d += 1.1 * Math.sin((wave * (px - 0.5 + py - 0.5)) / TILE + 0.6) + 0.5 * Math.sin((wave * (3 * (py - 0.5) - 2 * (px - 0.5))) / TILE + 2);
  return d;
}

/**
 * The shore, drawn over a water tile: land spilling in with a ragged edge, the wet soil under it, lapping foam and a
 * band of shallows. The far bank (land to the north) shows more of its face, as seen from above and in front.
 */
export function bank(mask: number, frame: number, ground: BankGround = 'grass'): Pix {
  const p = new Pix(TILE, TILE);
  if (!mask) return p;
  const lip: Rgb = ground === 'grass' ? GR.mid : ground === 'sand' ? DT.highlight : DT.mid;
  const lipLight: Rgb = ground === 'grass' ? GR.highlight : ground === 'sand' ? DT.highlight : DT.mid;
  const wave = Math.PI * 2;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = bankDistance(mask, x + 0.5, y + 0.5);
      const lap = Math.sin(wave * ((x + y) / TILE - frame / WATER_FRAMES));
      let c: Rgb | null = null;
      if (d < BANK_PX - 2) c = hash3(x >> 1, y >> 1, 3100) < 0.15 ? lipLight : lip;
      else if (d < BANK_PX - 1) c = lipLight;
      else if (d < BANK_PX + 1) c = ground === 'grass' ? DT.mid : DT.shadow;
      else if (d < BANK_PX + 3) c = DT.deep;
      else if (d < BANK_PX + 4 + (lap > 0.3 ? 1 : 0)) c = lap > -0.4 ? WA.shimmer : WA.shallow;
      else if (d < BANK_PX + 7) c = WA.shallow;
      else if (d < BANK_PX + 9 && (x + y) % 2 === 0) c = WA.shallow;
      if (c !== null) p.set(x, y, c);
    }
  }
  return p;
}

/** Foam lapping at the sides (mask) of a water tile that meet land; the lap breathes with the frame. */
export function shore(mask: number, frame: number): Pix {
  const p = new Pix(TILE, TILE);
  const put = (side: number, i: number, d: number, c: Rgb) => {
    if (side === SIDE.N) p.set(i, d, c);
    else if (side === SIDE.S) p.set(i, TILE - 1 - d, c);
    else if (side === SIDE.W) p.set(d, i, c);
    else p.set(TILE - 1 - d, i, c);
  };
  for (const side of [SIDE.N, SIDE.E, SIDE.S, SIDE.W]) {
    if (!(mask & side)) continue;
    for (let i = 0; i < TILE; i++) {
      const wave = Math.sin(Math.PI * 2 * ((i * 3) / TILE - frame / WATER_FRAMES + side * 0.13));
      put(side, i, 0, WA.deep);
      put(side, i, 1, WA.deep);
      put(side, i, 2, WA.shimmer);
      if (wave > 0.15) put(side, i, 3, WA.shimmer);
      if (wave > 0.4) put(side, i, 4, WA.shallow);
      if (wave > 0.75) put(side, i, 6, WA.shallow);
    }
  }
  return p;
}

// ---- ground spilling over lower ground
export const SPILL_VARIANTS = 2;
export type SpillGround = 'grass' | 'dirt';
const SPILL_PX = 5;

/**
 * Meadow or earth reaching over the edge of the lower ground beside it. `mask` is a bank mask of the neighbours it comes
 * from, so corners turn instead of stepping. The edge's shape is the same in every variant, so tiles join up; variants
 * differ in the tufts and crumbs lying beyond it.
 */
export function spill(mask: number, ground: SpillGround, variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  if (!mask) return p;
  const grassy = ground === 'grass';
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = bankDistance(mask, x + 0.5, y + 0.5);
      // Smooth periodic blade scallop (zero 2x2 blocky noise!)
      const scallop = Math.sin(((x + y * 1.5) * Math.PI * 2) / 8 + 0.5) * 0.35;
      const dm = d + scallop * 0.45;
      const fine = hash3(x, y, 410 + variant);

      let c: Rgb | null = null;
      if (grassy) {
        if (dm < SPILL_PX - 1.8) {
          // Match seamless meadow undertone smoothly
          c = Math.sin((x * 0.25 + y * 0.2)) > 0.35 ? FO.mid : GR.mid;
        } else if (dm < SPILL_PX - 0.55) {
          // Soft sunlit/mid grass lip
          c = scallop > 0.05 ? GR.highlight : GR.mid;
        } else if (dm < SPILL_PX + 0.35) {
          // Anti-aliased grass-shadow lip bridging green turf into brown earth
          c = GR.shadow;
        } else if (dm < SPILL_PX + 1.15) {
          // Soft warm soil shade under the grass lip (no harsh solid black outline!)
          c = DT.shadow;
        } else if (d < SPILL_PX + 3.6 && fine > 0.965) {
          // Occasional delicate 1px blade tip (replaces chunky 2x2 floating square blocks!)
          c = GR.mid;
        }
      } else {
        // Packed dirt feathering softly into warm sandy earth (no dark outline!)
        if (dm < SPILL_PX - 1.4) {
          c = DT.mid;
        } else if (dm < SPILL_PX - 0.15) {
          c = scallop > 0 ? DT.highlight : DT.mid;
        } else if (dm < SPILL_PX + 0.85) {
          c = PAL.skin.base;
        } else if (d < SPILL_PX + 3.4 && fine > 0.965) {
          c = DT.mid;
        }
      }
      if (c !== null) p.set(x, y, c);
    }
  }
  return p;
}

// ---- floors and walls
export const FLOOR_VARIANTS = 2;

/** Pub floorboards: four long planks, joints staggered, a nail at each side of a joint. */
export function woodenFloor(variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  for (let row = 0; row < 4; row++) {
    const top = row * 8, joint = (row * 13 + variant * 7 + 5) % TILE;
    const tone: Rgb = hash3(row, 0, 500 + variant) < 0.65 ? PW.mid : PW.shadow;
    p.rect(0, top, TILE, 8, tone);
    p.hline(0, top, TILE, PW.deep).hline(0, top + 1, TILE, PW.mid).hline(0, top + 7, TILE, PW.shadow);
    // grain
    for (let x = 0; x < TILE; x++) {
      if (hash3(x >> 3, row, 510 + variant) < 0.3) p.set(x, top + 3, PW.shadow);
      if (hash3(x >> 2, row, 520 + variant) < 0.12) p.set(x, top + 5, PW.highlight);
    }
    // only every other plank ends inside the tile, so boards read as long
    if (row % 2 === variant % 2) {
      p.vline(joint, top + 1, 7, PW.deep);
      p.set((joint + 2) % TILE, top + 4, ST.shadow).set((joint + TILE - 2) % TILE, top + 4, ST.shadow);
    }
  }
  return p;
}

export const WALL_VARIANTS = 2;

/** A log wall: four round logs stacked, lit from above, with bark streaks and the odd knot. */
export function wall(variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  const ramp = [PW.deep, PW.highlight, PW.highlight, PW.mid, PW.mid, PW.mid, PW.shadow, PW.deep];
  for (let log = 0; log < 4; log++) {
    for (let ly = 0; ly < 8; ly++) {
      for (let x = 0; x < TILE; x++) {
        let c: Rgb = ramp[ly];
        if (ly > 1 && ly < 6 && hash3(x >> 2, log * 8 + ly, 610 + variant) < 0.12) c = PW.shadow;
        p.set(x, log * 8 + ly, c);
      }
    }
    if (hash3(log, variant, 620) < 0.55) {
      const kx = 4 + Math.floor(hash3(log, variant, 621) * 22);
      p.rect(kx, log * 8 + 3, 3, 2, PW.deep).hline(kx, log * 8 + 5, 3, PW.shadow);
    }
  }
  return p;
}

/** A plank door with iron straps and a brass handle, in a dark frame. */
export function door(): Pix {
  const p = new Pix(TILE, TILE);
  p.rect(0, 0, TILE, TILE, PW.deep);
  p.rect(2, 2, TILE - 4, TILE - 2, PW.shadow);
  for (let board = 0; board < 3; board++) {
    const x = 4 + board * 8;
    p.rect(x, 4, 8, TILE - 4, PW.mid).vline(x, 4, TILE - 4, PW.highlight).vline(x + 7, 4, TILE - 4, PW.deep);
    for (let y = 6; y < TILE; y++) if (hash3(x, y >> 2, 700) < 0.2) p.set(x + 3, y, PW.shadow);
  }
  for (const sy of [8, 22]) {
    p.hline(4, sy, 24, ST.mid).hline(4, sy + 1, 24, ST.shadow).hline(4, sy + 2, 24, ST.deep);
    p.set(6, sy + 1, ST.highlight).set(25, sy + 1, ST.highlight);
  }
  p.rect(22, 15, 4, 4, SW.mustard).rect(22, 15, 2, 2, LT.inner).hline(23, 19, 3, WD.deep);
  return p;
}

// ---- pier
/** Boards across a pier, with beams on the sides (mask) that look out over water. */
export function pier(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let x = 0; x < TILE; x++) {
    const board = x >> 3, tone: Rgb = hash3(board, 0, 800) < 0.75 ? WD.mid : WD.shadow, lx = x & 7;
    for (let y = 0; y < TILE; y++) {
      let c: Rgb = lx === 0 ? WD.deep : lx === 1 ? WD.highlight : lx === 7 ? WD.shadow : tone;
      if (lx > 2 && lx < 7 && hash3(x, y >> 2, 810) < 0.09) c = WD.shadow;
      p.set(x, y, c);
    }
    if (lx === 4) p.rect(x - 1, 6, 2, 2, ST.deep).rect(x - 1, 25, 2, 2, ST.deep);
  }
  const beam = [WD.highlight, WD.highlight, WD.mid, WD.mid, WD.shadow, WD.deep];
  beam.forEach((c, d) => {
    if (mask & SIDE.N) p.hline(0, d, TILE, c);
    if (mask & SIDE.S) p.hline(0, TILE - 6 + d, TILE, c);
    if (mask & SIDE.W) p.vline(d, 0, TILE, c);
  });
  return p;
}

export const PIER_MOSS_VARIANTS = 3;

/**
 * Weathered wooden bridge planks overgrown with velvety woodland moss:
 * cushioned moss pillows along water-facing edge beams, damp moss creeping out of plank cracks,
 * and occasional tiny fallen leaves or clover sprouts tucked into the seams.
 */
export function pierMossy(mask: number, variant = 0): Pix {
  const p = pier(mask);
  const v = ((variant % PIER_MOSS_VARIANTS) + PIER_MOSS_VARIANTS) % PIER_MOSS_VARIANTS;

  /** Paint a soft rounded moss pillow centered at (cx, cy) with radii (rx, ry). */
  const mossPillow = (cx: number, cy: number, rx: number, ry: number, seed: number) => {
    for (let y = Math.max(0, Math.floor(cy - ry - 1)); y <= Math.min(TILE - 1, Math.ceil(cy + ry + 1)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx - 1)); x <= Math.min(TILE - 1, Math.ceil(cx + rx + 1)); x++) {
        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const wobble = (hash3(x >> 1, y >> 1, seed) - 0.5) * 0.28;
        const d = dx * dx + dy * dy + wobble;
        if (d > 1) continue;
        let c: Rgb = GR.mid;
        if (dy > 0.45 || d > 0.78) c = GR.deep;
        else if (dy > 0.1 || dx > 0.4) c = GR.shadow;
        else if (dx + dy < -0.35) c = d < 0.28 ? FO.highlight : GR.highlight;
        p.set(x, y, c);
      }
    }
  };

  /** Paint damp moss creeping vertically along a dark plank seam at x = seamX (0, 8, 16, or 24). */
  const seamMoss = (seamX: number, yStart: number, yEnd: number, seed: number) => {
    for (let y = Math.max(0, yStart); y <= Math.min(TILE - 1, yEnd); y++) {
      const n = hash3(seamX, y, seed);
      p.set(seamX, y, n < 0.35 ? GR.deep : GR.shadow);
      if (seamX + 1 < TILE && n > 0.24) {
        p.set(seamX + 1, y, n > 0.76 ? GR.highlight : GR.mid);
      }
      if (seamX - 1 >= 0 && n > 0.58) {
        p.set(seamX - 1, y, GR.shadow);
      }
      if (seamX + 2 < TILE && n > 0.84) {
        p.set(seamX + 2, y, GR.mid);
      }
    }
  };

  // 1. Water-facing edge beam moss pillows
  if (mask & SIDE.N) {
    if (v === 0) {
      mossPillow(8, 3.5, 5.2, 2.8, 861);
      mossPillow(23, 4.2, 4.4, 2.6, 862);
    } else if (v === 1) {
      mossPillow(15, 3.8, 6.4, 3.0, 863);
      mossPillow(27, 3.2, 3.5, 2.2, 864);
    } else {
      mossPillow(5, 3.6, 4.2, 2.5, 865);
      mossPillow(18, 4.0, 5.0, 2.7, 866);
    }
  }
  if (mask & SIDE.S) {
    if (v === 0) {
      mossPillow(10, 27.2, 5.4, 2.8, 871);
      mossPillow(25, 27.8, 4.5, 2.4, 872);
    } else if (v === 1) {
      mossPillow(6, 27.6, 4.2, 2.5, 873);
      mossPillow(19, 27.0, 6.0, 2.9, 874);
    } else {
      mossPillow(13, 27.4, 5.2, 2.6, 875);
      mossPillow(27, 26.8, 3.8, 2.5, 876);
    }
  }
  if (mask & SIDE.W) {
    mossPillow(3.4, v === 1 ? 12 : 19, 2.6, 4.8, 879 + v);
  }

  // 2. Damp moss creeping cleanly along plank seams & board ends
  if (v === 0) {
    seamMoss(8, mask & SIDE.N ? 4 : 2, 16, 881);
    seamMoss(24, 15, mask & SIDE.S ? 27 : 29, 882);
  } else if (v === 1) {
    seamMoss(16, mask & SIDE.N ? 5 : 4, 18, 883);
    mossPillow(9, 20, 3.2, 2.0, 884);
    // Two tiny golden fallen leaves tucked onto the damp plank
    p.set(20, 12, SW.mustard).set(21, 12, SW.mustard).set(21, 13, SW.rust).set(22, 13, WD.deep);
    p.set(12, 22, SW.rust).set(13, 21, SW.mustard).set(13, 22, WD.deep);
  } else {
    seamMoss(8, 12, 24, 885);
    seamMoss(16, 6, 17, 886);
    seamMoss(24, 17, 26, 887);
    // Tiny sunlit clover sprout poking out of the central crack
    p.set(16, 11, GR.deep).set(15, 10, GR.highlight).set(17, 10, FO.highlight).set(16, 9, GR.highlight);
  }

  return p;
}

// ---- rug
const RUG = { base: BR.mid, stripe: SW.mustard, border: BR.shadow, gold: SW.mustard, weave: SW.rust, cream: SW.cream };

/** A woven rug. Each tile knows which of its sides are the rug's edge (mask), so a rug has one border, not one per tile. */
export function rug(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const check = ((x >> 1) + (y >> 1)) % 2 === 0;
      let c: Rgb = check ? RUG.base : RUG.weave;
      if (y % 16 >= 6 && y % 16 <= 9) c = check ? RUG.stripe : RUG.weave;
      p.set(x, y, c);
    }
  }
  const bands = [RUG.border, RUG.border, RUG.gold, RUG.gold, RUG.border, RUG.border, RUG.weave];
  bands.forEach((col, d) => {
    for (const side of [SIDE.N, SIDE.E, SIDE.S, SIDE.W]) {
      if (!(mask & side)) continue;
      for (let i = 0; i < TILE; i++) {
        if (side === SIDE.N) p.set(i, d, col);
        else if (side === SIDE.S) p.set(i, TILE - 1 - d, col);
        else if (side === SIDE.W) p.set(d, i, col);
        else p.set(TILE - 1 - d, i, col);
      }
    }
  });
  // the centre tile of a rug carries a diamond
  if (mask === 0) {
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const d = Math.abs(x - 15.5) + Math.abs(y - 15.5);
        if (d <= 7) p.set(x, y, RUG.cream);
        else if (d <= 11) p.set(x, y, RUG.border);
        else if (d <= 13) p.set(x, y, RUG.gold);
      }
    }
  }
  // fringe: tassels hanging off the top and bottom edges
  for (const [side, y] of [[SIDE.N, 0], [SIDE.S, TILE - 2]] as const) {
    if (!(mask & side)) continue;
    for (let x = 1; x < TILE; x += 4) p.rect(x, y, 2, 2, RUG.cream);
  }
  return p;
}
