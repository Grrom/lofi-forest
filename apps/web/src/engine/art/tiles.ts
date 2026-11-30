// The ground and building tiles, drawn from code: 16 x 16, a few flat tones per material, light from the top left. Some
// are plain; some know their neighbours (a shoreline where water meets land, a grass lip where a path meets the meadow,
// a pier's edge beams, a rug's border); water moves. Pure: no Pixi.

import { Pix, hash3, mix, type Rgb } from './pix';

export const TILE = 16;

// ---- palette (matches the cozy palette the game already uses)
const G = { sprout: 0x7bc662, light: 0x569e46, mid: 0x3e7d34, base: 0x2d5a27, dark: 0x1e3f20, darkest: 0x142a16 };
const B = { pale: 0xb58351, light: 0x8c6239, mid: 0x6e4c27, base: 0x4a3319, dark: 0x342311, darkest: 0x211509 };
const W = { deep: 0x234460, base: 0x3b6f9e, light: 0x5691c8, foam: 0xafd7f5, spark: 0xe8f6ff };
const S = { dark: 0x2d2d32, mid: 0x4b4b52, light: 0x787882 };
const GOLD = 0xf7b731;

/** Sides of a tile, as bits of a neighbour mask. */
export const SIDE = { N: 1, E: 2, S: 4, W: 8 } as const;
export const MASKS = 16;

// ---- grass
export const GRASS_VARIANTS = 4;

/** Meadow: two close greens in clumps, a few blades. `variant` shuffles it so a field isn't a stamp. */
export function grass(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = hash3(x >> 1, y >> 1, 100 + variant);
      p.set(x, y, n < 0.16 ? 0x275224 : n > 0.88 ? 0x33662d : G.base);
    }
  }
  for (let k = 0; k < 3; k++) {
    const bx = 2 + Math.floor(hash3(variant, k, 1) * 12), by = 3 + Math.floor(hash3(variant, k, 2) * 10);
    const lean = hash3(variant, k, 3) < 0.5 ? -1 : 1;
    p.set(bx, by, G.light).set(bx + lean, by, G.mid).set(bx, by + 1, G.mid).set(bx, by + 2, G.dark);
  }
  for (let k = 0; k < 2; k++) {
    p.set(Math.floor(hash3(variant, k, 4) * 16), Math.floor(hash3(variant, k, 5) * 16), G.mid);
  }
  return p;
}

export const GRASS_FLOWER_VARIANTS = 2;

/** Meadow with clover and a couple of daisies. */
export function grassFlowers(variant: number): Pix {
  const p = grass(variant + 7);
  for (let k = 0; k < 2; k++) {
    const cx = 3 + Math.floor(hash3(variant, k, 11) * 10), cy = 3 + Math.floor(hash3(variant, k, 12) * 10);
    p.set(cx - 1, cy, 0xfffaeb).set(cx + 1, cy, 0xfffaeb).set(cx, cy - 1, 0xfffaeb).set(cx, cy + 1, 0xe8dcc0).set(cx, cy, GOLD);
  }
  const lx = 2 + Math.floor(hash3(variant, 3, 13) * 11), ly = 2 + Math.floor(hash3(variant, 3, 14) * 11);
  p.set(lx, ly, G.sprout).set(lx + 1, ly, G.sprout).set(lx, ly + 1, G.light).set(lx + 1, ly + 1, G.light);
  return p;
}

// ---- dirt
export const DIRT_VARIANTS = 4;

/** Packed earth with pebbles. No border: neighbours are handled by `dirtFringe`. */
export function dirt(variant: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = hash3(x >> 1, y >> 1, 300 + variant), m = hash3(x, y, 310 + variant);
      let c: Rgb = B.mid;
      if (n < 0.2) c = 0x5f4020;
      else if (n > 0.84) c = 0x7a5630;
      if (m < 0.035) c = B.base;
      else if (m > 0.975) c = B.light;
      p.set(x, y, c);
    }
  }
  for (let k = 0; k < 3; k++) {
    const px = 1 + Math.floor(hash3(variant, k, 21) * 13), py = 1 + Math.floor(hash3(variant, k, 22) * 12);
    p.set(px, py, 0x9a8f80).set(px + 1, py, 0x7c7266).set(px, py + 1, B.dark).set(px + 1, py + 1, B.dark);
  }
  return p;
}

/**
 * A lip of meadow growing over the edge of a path, on the sides (mask) where the path meets grass: ragged, a little
 * soil-shadow underneath.
 */
export function dirtFringe(mask: number, variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  const put = (side: number, i: number, d: number, c: Rgb, a = 255) => {
    if (side === SIDE.N) p.set(i, d, c, a);
    else if (side === SIDE.S) p.set(i, TILE - 1 - d, c, a);
    else if (side === SIDE.W) p.set(d, i, c, a);
    else p.set(TILE - 1 - d, i, c, a);
  };
  for (const side of [SIDE.N, SIDE.E, SIDE.S, SIDE.W]) {
    if (!(mask & side)) continue;
    for (let i = 0; i < TILE; i++) {
      const r = hash3(i, side, 400 + variant);
      const depth = 1 + (r < 0.5 ? 1 : 0) + (r < 0.14 ? 1 : 0);
      for (let d = 0; d < depth; d++) put(side, i, d, d === 0 ? (r < 0.3 ? G.mid : G.base) : G.light);
      put(side, i, depth, B.dark, 150);
      if (r > 0.9) put(side, i, depth + 1, G.mid);
    }
  }
  return p;
}

// ---- water
export const WATER_FRAMES = 8;
export const WATER_VARIANTS = 4;
export const WATER_FRAME_MS = 220;

/**
 * Two slow swells: long ripple lines running across the tile (`ripple`, -1..1) and a slower one that breaks them into
 * dashes (`breakup`). Both are periodic over one tile in x and y and over the frame loop, so the lines run unbroken from
 * tile to tile and the lake reads as one body of water.
 */
export function waterBand(x: number, y: number, frame: number): { ripple: number; breakup: number } {
  const a = Math.PI * 2;
  return {
    ripple: Math.sin(a * ((2 * y) / TILE - frame / WATER_FRAMES + 0.12 * Math.sin((a * x) / TILE))),
    breakup: Math.sin(a * (x / TILE + y / TILE + frame / WATER_FRAMES)),
  };
}

/** One frame of lake water: calm blue, thin crest lines drifting across it, the odd glint. Variants differ only in glints. */
export function water(variant: number, frame: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const { ripple, breakup } = waterBand(x, y, frame);
      let c: Rgb = W.base;
      if (ripple > 0.93 && breakup > 0.25) c = W.foam;
      else if (ripple > 0.74 && breakup > -0.3) c = W.light;
      else if (ripple < -0.86 && breakup < 0.35) c = W.deep;
      p.set(x, y, c);
    }
  }
  for (let k = 0; k < 2; k++) {
    const sx = 1 + Math.floor(hash3(variant, k, 31) * 14), sy = 1 + Math.floor(hash3(variant, k, 32) * 14);
    const start = Math.floor(hash3(variant, k, 33) * WATER_FRAMES);
    if (frame === start) p.set(sx, sy, W.spark);
    else if (frame === (start + 1) % WATER_FRAMES) p.set(sx, sy, W.foam);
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
      const wave = Math.sin(Math.PI * 2 * ((i * 2) / TILE - frame / WATER_FRAMES + side * 0.13));
      put(side, i, 0, W.deep);
      put(side, i, 1, W.foam);
      if (wave > 0.15) put(side, i, 2, W.foam);
      if (wave > 0.7) put(side, i, 3, W.light);
    }
  }
  return p;
}

// ---- floors and walls
export const FLOOR_VARIANTS = 2;

/** Pub floorboards: four rows of planks, joints staggered, each plank its own tone, a nail at each end. */
export function woodenFloor(variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  const tones: Rgb[] = [B.mid, 0x74512a, 0x654523];
  for (let row = 0; row < 4; row++) {
    const joint = (row * 6 + variant * 3 + 5) % TILE;
    for (let y = row * 4; y < row * 4 + 4; y++) {
      for (let x = 0; x < TILE; x++) {
        const seg = x < joint ? 0 : 1;
        let c = tones[Math.floor(hash3(row, seg, 500 + variant) * 3)];
        const ly = y - row * 4;
        if (ly === 0) c = mix(c, B.pale, 0.28);
        else if (ly === 3) c = B.dark;
        else if (hash3(x, y, 510 + variant) < 0.07) c = mix(c, B.dark, 0.4);
        else if (ly === 1 && hash3(x >> 2, row, 520 + variant) < 0.4) c = mix(c, B.light, 0.3);
        p.set(x, y, c);
      }
    }
    for (let y = row * 4; y < row * 4 + 4; y++) p.set(joint, y, B.dark);
    p.set(joint + 1, row * 4 + 1, S.mid).set((joint + TILE - 2) % TILE, row * 4 + 1, S.mid);
  }
  return p;
}

export const WALL_VARIANTS = 2;

/** A log wall: four round logs stacked, lit from above, with bark streaks and the odd knot. */
export function wall(variant = 0): Pix {
  const p = new Pix(TILE, TILE);
  const ramp = [B.light, B.mid, B.base, B.darkest];
  for (let log = 0; log < 4; log++) {
    for (let ly = 0; ly < 4; ly++) {
      for (let x = 0; x < TILE; x++) {
        let c: Rgb = ramp[ly];
        if (ly === 0 && hash3(x >> 1, log, 600 + variant) < 0.3) c = B.pale;
        if (ly > 0 && ly < 3 && hash3(x, log * 4 + ly, 610 + variant) < 0.12) c = mix(c, B.darkest, 0.45);
        p.set(x, log * 4 + ly, c);
      }
    }
    if (hash3(log, variant, 620) < 0.55) {
      const kx = 2 + Math.floor(hash3(log, variant, 621) * 11);
      p.set(kx, log * 4 + 1, B.dark).set(kx + 1, log * 4 + 1, B.base).set(kx, log * 4 + 2, B.base);
    }
  }
  return p;
}

/** A plank door with iron straps and a brass handle, in a dark frame. */
export function door(): Pix {
  const p = new Pix(TILE, TILE);
  const planks = [B.mid, 0x74512a, B.mid];
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const frame = x <= 1 || x >= 14 || y <= 1;
      if (frame) {
        p.set(x, y, x === 1 || x === 14 || y === 1 ? B.base : B.darkest);
        continue;
      }
      const board = Math.floor((x - 2) / 4);
      let c: Rgb = planks[board % 3];
      const lx = (x - 2) % 4;
      if (lx === 0) c = mix(c, B.pale, 0.25);
      else if (lx === 3) c = B.dark;
      else if (hash3(x, y, 700) < 0.08) c = mix(c, B.dark, 0.4);
      p.set(x, y, c);
    }
  }
  for (const sy of [4, 11]) {
    p.hline(2, sy, 12, S.dark).hline(2, sy + 1, 12, S.mid);
    p.set(3, sy, S.light).set(12, sy, S.light);
  }
  p.set(11, 8, 0xf9d46a).set(12, 8, GOLD).set(11, 9, GOLD).set(12, 9, 0xb8862a);
  return p;
}

// ---- pier
/** Boards across a pier, with beams on the sides (mask) that look out over water. */
export function pier(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  const tones: Rgb[] = [B.light, 0x7e5833, 0x946a3f, 0x86603a];
  for (let x = 0; x < TILE; x++) {
    const board = x >> 2, tone = tones[Math.floor(hash3(board, 0, 800) * 4)], lx = x & 3;
    for (let y = 0; y < TILE; y++) {
      let c = lx === 0 ? B.dark : lx === 1 ? mix(tone, B.pale, 0.3) : tone;
      if (lx > 1 && hash3(x, y, 810) < 0.07) c = mix(c, B.dark, 0.35);
      p.set(x, y, c);
    }
    if (lx === 2) p.set(x, 2, S.dark).set(x, 13, S.dark);
  }
  if (mask & SIDE.N) {
    p.hline(0, 0, TILE, B.light).hline(0, 1, TILE, B.mid);
    for (let x = 0; x < TILE; x++) p.blend(x, 2, 0x000000, 90);
  }
  if (mask & SIDE.S) {
    for (let x = 0; x < TILE; x++) p.blend(x, 11, 0x000000, 70);
    p.hline(0, 12, TILE, B.light).hline(0, 13, TILE, B.mid).hline(0, 14, TILE, B.base).hline(0, 15, TILE, B.dark);
  }
  if (mask & SIDE.W) {
    p.vline(0, 0, TILE, B.light).vline(1, 0, TILE, B.mid);
    for (let y = 0; y < TILE; y++) p.blend(2, y, 0x000000, 90);
  }
  return p;
}

// ---- rug
const RUG = { base: 0xa5472a, stripe: 0xd9822b, border: 0x5a2a1a, gold: 0xf7b731, weave: 0xb9553a, cream: 0xf4ead8 };

/** A woven rug. Each tile knows which of its sides are the rug's edge (mask), so a rug has one border, not one per tile. */
export function rug(mask: number): Pix {
  const p = new Pix(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      let c: Rgb = (x + y) % 2 === 0 ? RUG.base : RUG.weave;
      if (y % 8 === 3 || y % 8 === 4) c = (x + y) % 2 === 0 ? RUG.stripe : mix(RUG.stripe, RUG.base, 0.3);
      p.set(x, y, c);
    }
  }
  const edge = (side: number, d: number) => {
    if (!(mask & side)) return;
    const col = d === 0 ? RUG.border : d === 1 ? RUG.gold : d === 2 ? RUG.border : RUG.weave;
    for (let i = 0; i < TILE; i++) {
      if (side === SIDE.N) p.set(i, d, col);
      else if (side === SIDE.S) p.set(i, TILE - 1 - d, col);
      else if (side === SIDE.W) p.set(d, i, col);
      else p.set(TILE - 1 - d, i, col);
    }
  };
  for (let d = 0; d < 3; d++) for (const s of [SIDE.N, SIDE.E, SIDE.S, SIDE.W]) edge(s, d);
  // the centre tile of a rug carries a diamond
  if (mask === 0) {
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const d = Math.abs(x - 7.5) + Math.abs(y - 7.5);
        if (d <= 3) p.set(x, y, RUG.cream);
        else if (d <= 5) p.set(x, y, RUG.border);
        else if (d <= 6) p.set(x, y, RUG.gold);
      }
    }
  }
  // fringe: tassels hanging off the top and bottom edges
  for (const [side, y] of [[SIDE.N, 0], [SIDE.S, TILE - 1]] as const) {
    if (!(mask & side)) continue;
    for (let x = 1; x < TILE; x += 2) p.set(x, y, RUG.cream);
  }
  return p;
}
