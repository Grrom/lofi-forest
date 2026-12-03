// The ground and building tiles, drawn from code: 32 x 32, a few flat tones per material, light from the top left. Some
// are plain; some know their neighbours (a shoreline where water meets land, a grass lip where a path meets the meadow,
// a pier's edge beams, a rug's border); water moves. Pure: no Pixi.

import { PAL } from './palette';
import { Pix, hash3, type Rgb } from './pix';

export const TILE = 32;

// ---- palette
const { grass: GR, dirt: DT, water: WA, stone: ST, wood: WD, pubWood: PW, brick: BR, swatch: SW, light: LT } = PAL;
const G = { light: GR.highlight, mid: GR.shadow, base: GR.mid };

/** Sides of a tile, as bits of a neighbour mask. */
export const SIDE = { N: 1, E: 2, S: 4, W: 8 } as const;
export const MASKS = 16;

// ---- grass
export const GRASS_VARIANTS = 4;

/** Meadow: mostly the mid green in soft clumps, with a few tufts. `variant` shuffles it so a field isn't a stamp. */
export function grass(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = hash3(x >> 2, y >> 1, 100 + variant);
      p.set(x, y, n < 0.05 ? GR.shadow : G.base);
    }
  }
  for (let k = 0; k < 5; k++) {
    const bx = 3 + Math.floor(hash3(variant, k, 1) * 25), by = 5 + Math.floor(hash3(variant, k, 2) * 21);
    const lean = hash3(variant, k, 3) < 0.5 ? -1 : 1;
    // three short blades from one root
    p.vline(bx, by, 4, G.light).set(bx + lean, by - 1, G.light);
    p.vline(bx - 2, by + 1, 3, G.light).set(bx - 3, by, G.light);
    p.vline(bx + 2, by + 2, 2, G.light);
    p.hline(bx - 2, by + 4, 5, G.mid);
  }
  return p;
}

export const GRASS_FLOWER_VARIANTS = 2;

/** Meadow with clover and a couple of daisies. */
export function grassFlowers(variant: number): Pix {
  const p = grass(variant + 7);
  for (let k = 0; k < 2; k++) {
    const cx = 6 + Math.floor(hash3(variant, k, 11) * 20), cy = 6 + Math.floor(hash3(variant, k, 12) * 20);
    p.rect(cx - 3, cy - 1, 2, 2, SW.cream).rect(cx + 1, cy - 1, 2, 2, SW.cream);
    p.rect(cx - 1, cy - 3, 2, 2, SW.cream).rect(cx - 1, cy + 1, 2, 2, ST.highlight);
    p.rect(cx - 1, cy - 1, 2, 2, SW.mustard);
  }
  const lx = 4 + Math.floor(hash3(variant, 3, 13) * 22), ly = 4 + Math.floor(hash3(variant, 3, 14) * 22);
  for (const [dx, dy] of [[0, 0], [3, 0], [1, 3]]) p.rect(lx + dx, ly + dy, 2, 2, G.light).set(lx + dx + 1, ly + dy + 1, G.mid);
  return p;
}

// ---- dirt
export const DIRT_VARIANTS = 4;

/** Packed earth with pebbles. No border: neighbours are handled by `spill`. */
export function dirt(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = hash3(x >> 2, y >> 1, 300 + variant), m = hash3(x >> 1, y >> 1, 310 + variant);
      let c: Rgb = DT.mid;
      if (n < 0.07) c = DT.shadow;
      else if (n > 0.95) c = DT.highlight;
      if (m < 0.015) c = DT.shadow;
      p.set(x, y, c);
    }
  }
  for (let k = 0; k < 4; k++) {
    const px = 2 + Math.floor(hash3(variant, k, 21) * 25), py = 2 + Math.floor(hash3(variant, k, 22) * 25);
    p.hline(px + 1, py, 2, ST.highlight).hline(px, py + 1, 4, ST.mid).hline(px, py + 2, 4, DT.deep);
  }
  return p;
}

// ---- sandy dirt
export const SAND_VARIANTS = 4;

/** Pale trodden earth with a few grains and pebbles; lighter and warmer than the path. */
export function sand(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  p.rect(0, 0, TILE, TILE, DT.highlight);
  for (let k = 0; k < 14; k++) {
    const x = 1 + Math.floor(hash3(variant, k, 41) * 28), y = 1 + Math.floor(hash3(variant, k, 42) * 29);
    p.hline(x, y, 2, k % 3 === 0 ? PAL.skin.base : DT.mid);
  }
  return p;
}

// ---- stepping stones
export const STONE_VARIANTS = 4;

/** Flat stones set into the ground: pale tops, a lit upper edge, a shaded lip underneath. Transparent around them. */
export function steppingStone(variant: number): Pix {
  const layouts = [
    [[16, 16, 13, 9]],
    [[11, 11, 9, 6], [22, 23, 8, 5]],
    [[15, 11, 11, 7], [9, 25, 6, 4], [24, 24, 5, 4]],
    [[9, 9, 6, 4], [23, 14, 7, 5], [12, 23, 8, 5]],
  ];
  const p = new Pix(TILE, TILE);
  layouts[variant % layouts.length].forEach(([cx, cy, rx, ry], k) => {
    const inside = (x: number, y: number) => {
      const wobble = (hash3(x >> 2, y >> 2, 900 + variant * 7 + k) - 0.5) * 0.35;
      return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 + wobble;
    };
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        if (inside(x, y)) {
          const c = !inside(x, y - 1) ? ST.highlight : !inside(x, y + 2) ? ST.shadow : ST.mid;
          p.set(x, y, c);
        } else if (inside(x, y - 1)) p.set(x, y, ST.deep);
      }
    }
    p.hline(cx - (rx >> 1), cy - 1, rx >> 1, ST.highlight).hline(cx, cy + 1, rx >> 1, ST.shadow);
  });
  return p;
}

// ---- patches: large blotches that run across tile borders
/** Corners of a tile, as bits of a patch mask. */
export const CORNER = { NW: 1, NE: 2, SE: 4, SW: 8 } as const;

/**
 * Which pixels of a tile belong to a patch, given the corners (mask) that are inside one. Along an edge the shape depends
 * only on that edge's two corners, so neighbouring tiles join up.
 */
function patchShape(mask: number): (x: number, y: number) => boolean {
  const on = (bit: number) => (mask & bit ? 1 : 0);
  return (x, y) => {
    if (x < 0 || y < 0 || x >= TILE || y >= TILE) return false;
    const u = (x + 0.5) / TILE, v = (y + 0.5) / TILE;
    const top = on(CORNER.NW) * (1 - u) + on(CORNER.NE) * u;
    const bottom = on(CORNER.SW) * (1 - u) + on(CORNER.SE) * u;
    return top * (1 - v) + bottom * v > 0.5 + (hash3(x >> 1, y >> 1, 950) - 0.5) * 0.3;
  };
}

/** A stretch of deeper meadow with a ragged, tufted edge. Transparent outside it. */
export function grassPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE), inside = patchShape(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) if (inside(x, y)) p.set(x, y, GR.shadow);
  }
  // blades poking out of the patch's edge, and a few catching the light within it
  for (let y = 2; y < TILE - 2; y += 3) {
    for (let x = 1; x < TILE - 1; x += 3) {
      if (!inside(x, y)) continue;
      if (!inside(x, y - 3)) p.vline(x, y - 2, 2, GR.shadow);
      else if (hash3(x, y, 951) < 0.12) p.vline(x, y - 1, 2, GR.mid).set(x + 1, y + 1, GR.deep);
    }
  }
  return p;
}

/** A worn, darker blotch on bare earth. Transparent outside it. */
export function dirtPatch(mask: number): Pix {
  const p = new Pix(TILE, TILE), inside = patchShape(mask);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      if (inside(x, y)) p.set(x, y, hash3(x >> 1, y >> 1, 960) < 0.08 ? DT.shadow : DT.mid);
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
      const n = hash3(x >> 1, y >> 1, 400 + variant);
      let c: Rgb | null = null;
      if (d < SPILL_PX - 1.5) c = grassy ? G.base : DT.mid;
      else if (d < SPILL_PX) c = grassy ? (n < 0.7 ? G.light : G.base) : DT.mid;
      // the shade under the lip
      else if (d < SPILL_PX + 1) c = grassy ? DT.deep : DT.shadow;
      // loose tufts and crumbs
      else if (d < SPILL_PX + 5 && n > 0.93) c = grassy ? G.base : DT.mid;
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
