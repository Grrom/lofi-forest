/** Procedural 32×32 tiles and props (pure, no Pixi). */
import { ART_PALETTE as P, TILE_SIZE as T } from '@lofi/shared';
import { PixelCanvas, ellipseMask, rectMask, union, type Tones } from './canvas';

const WOOD: Tones = { light: P.wood.highlight, base: P.wood.mid, dark: P.wood.shadow };
const STONE: Tones = { light: P.stone.highlight, base: P.stone.mid, dark: P.stone.shadow };

/** Small deliberate cluster positions; fixed so tiles never use random noise. */
const TUFTS_A: Array<[number, number]> = [[4, 6], [21, 3], [13, 17], [26, 22], [7, 27]];
const TUFTS_B: Array<[number, number]> = [[9, 4], [24, 12], [3, 19], [17, 26]];

function grass(variant: 0 | 1): PixelCanvas {
  const c = new PixelCanvas(T, T, P.grass.mid);
  for (const [x, y] of variant === 0 ? TUFTS_A : TUFTS_B) {
    c.rect(x, y, 1, 2, P.grass.highlight);
    c.rect(x + 2, y - 1, 1, 3, P.grass.highlight);
    c.rect(x, y + 2, 3, 1, P.grass.shadow);
  }
  if (variant === 1) {
    for (const [x, y] of [[8, 13], [22, 24]] as Array<[number, number]>) {
      c.rect(x - 1, y, 3, 1, P.swatch.cream);
      c.rect(x, y - 1, 1, 3, P.swatch.cream);
      c.set(x, y, P.swatch.mustard);
    }
  }
  return c;
}

function dirtPath(): PixelCanvas {
  const c = new PixelCanvas(T, T, P.dirt.mid);
  for (const [x, y] of [[5, 5], [20, 9], [11, 20], [25, 25]]) {
    c.rect(x, y, 3, 2, P.dirt.highlight);
    c.rect(x, y + 2, 3, 1, P.dirt.shadow);
  }
  for (const [x, y] of [[15, 3], [3, 27], [28, 17], [18, 15]]) c.rect(x, y, 2, 1, P.dirt.shadow);
  return c;
}

export type EdgeSide = 'n' | 's' | 'e' | 'w';

/** Grass clusters overlapping the side of a path tile that borders grass. */
export function dirtEdge(side: EdgeSide): PixelCanvas {
  const depths = [3, 3, 2, 1, 1, 2, 4, 4, 2, 1, 1, 3, 3, 2, 1, 2];
  const c = new PixelCanvas(T, T);
  for (let i = 0; i < T; i++) {
    const depth = depths[(i >> 1) % depths.length];
    for (let d = 0; d < depth; d++) {
      const color = d === depth - 1 ? P.grass.shadow : P.grass.mid;
      if (side === 'n') c.set(i, d, color);
      if (side === 's') c.set(i, T - 1 - d, color);
      if (side === 'w') c.set(d, i, color);
      if (side === 'e') c.set(T - 1 - d, i, color);
    }
  }
  return c;
}

function water(frame: 0 | 1): PixelCanvas {
  const c = new PixelCanvas(T, T, P.water.mid);
  const shift = frame * 4;
  for (const [x, y] of [[3, 7], [19, 22]]) {
    c.rect(x + shift, y, 8, 1, P.water.shimmer);
    c.rect(x + shift + 2, y + 1, 8, 1, P.water.shallow);
  }
  c.rect(18 - shift, 12, 6, 1, P.water.shallow);
  c.rect(6 - shift + 4, 28, 6, 1, P.water.deep);
  return c;
}

function woodenFloor(): PixelCanvas {
  const c = new PixelCanvas(T, T, P.pubWood.mid);
  for (let row = 0; row < 4; row++) {
    const y = row * 8;
    c.rect(0, y, T, 1, P.pubWood.deep);
    c.rect(0, y + 1, T, 1, P.pubWood.highlight);
    c.rect(0, y + 7, T, 1, P.pubWood.shadow);
    // Long planks: only every other row has an end joint inside the tile
    if (row % 2 === 0) c.rect(row * 7 + 5, y + 1, 1, 7, P.pubWood.deep);
  }
  return c;
}

function wall(): PixelCanvas {
  const c = new PixelCanvas(T, T);
  for (let y = 0; y < T; y += 8) {
    c.rect(0, y, T, 1, P.pubWood.deep);
    c.rect(0, y + 1, T, 2, P.pubWood.highlight);
    c.rect(0, y + 3, T, 3, P.pubWood.mid);
    c.rect(0, y + 6, T, 2, P.pubWood.shadow);
  }
  return c;
}

function door(): PixelCanvas {
  const c = new PixelCanvas(T, T, P.wood.deep);
  c.shade(rectMask(3, 3, 26, 29), WOOD);
  c.rect(15, 3, 2, 29, P.wood.shadow);
  c.rect(3, 15, 26, 2, P.wood.shadow);
  c.rect(22, 19, 3, 3, P.light.inner);
  c.rect(8, 7, 5, 5, P.light.inner);
  c.rect(19, 7, 5, 5, P.light.inner);
  return c;
}

/** Trunk for a tree; leaf clumps are separate layers drawn over its top. */
export function treeTrunk(): PixelCanvas {
  const c = new PixelCanvas(T, T * 2);
  const shape = union(
    rectMask(11, 4, 10, 54),
    rectMask(8, 54, 16, 6),
    rectMask(5, 58, 8, 4),
    rectMask(19, 58, 8, 4)
  );
  c.shade(shape, WOOD, 3);
  for (const [x, y] of [[14, 30], [17, 42], [13, 50]]) c.rect(x, y, 1, 6, P.wood.shadow);
  c.outline(P.wood.deep);
  return c;
}

export function leafClump(variant: number): PixelCanvas {
  const c = new PixelCanvas(T, T);
  const lobes = [
    [[16, 17, 11, 9], [10, 13, 7, 6], [22, 12, 6, 6]],
    [[16, 16, 10, 10], [9, 19, 6, 5], [23, 18, 6, 6]],
    [[15, 17, 12, 8], [19, 10, 7, 6], [9, 14, 6, 5]],
  ][variant % 3];
  const mask = union(...lobes.map(([x, y, rx, ry]) => ellipseMask(x, y, rx, ry)));
  c.shade(mask, { light: P.foliage.highlight, base: P.foliage.mid, dark: P.foliage.shadow }, 3);
  c.outline(P.foliage.deep);
  return c;
}

function logSeat(): PixelCanvas {
  const c = new PixelCanvas(T, T);
  c.shade(union(rectMask(5, 15, 22, 10), ellipseMask(16, 24, 11, 4)), WOOD, 3);
  c.fill(ellipseMask(16, 14, 11, 6), P.wood.highlight);
  c.fill(ellipseMask(16, 14, 7, 4), P.wood.mid);
  c.fill(ellipseMask(16, 14, 4, 2), P.wood.highlight);
  c.outline(P.wood.deep);
  return c;
}

function stool(): PixelCanvas {
  const c = new PixelCanvas(T, T);
  c.shade(union(rectMask(9, 17, 3, 12), rectMask(20, 17, 3, 12), rectMask(9, 23, 14, 2)), WOOD, 1);
  c.shade(ellipseMask(16, 15, 10, 5), {
    light: P.pubWood.highlight,
    base: P.pubWood.mid,
    dark: P.pubWood.shadow,
  });
  c.outline(P.pubWood.deep);
  return c;
}

function bench(): PixelCanvas {
  const c = new PixelCanvas(T, T);
  c.shade(union(rectMask(4, 22, 4, 8), rectMask(24, 22, 4, 8)), WOOD, 1);
  c.shade(rectMask(1, 11, 30, 12), WOOD);
  c.rect(1, 15, 30, 1, P.wood.deep);
  c.rect(1, 19, 30, 1, P.wood.deep);
  c.outline(P.wood.deep);
  return c;
}

const FLAME_TIPS = [0, -3, 1];

function flames(c: PixelCanvas, frame: number): void {
  const tip = FLAME_TIPS[frame % 3];
  const lean = (frame % 3) - 1;
  c.fill(union(ellipseMask(16, 17, 7, 6), ellipseMask(16 + lean, 12 + tip, 3, 7)), P.light.outer);
  c.fill(union(ellipseMask(16, 18, 5, 4), ellipseMask(16 - lean, 14 + tip, 2, 4)), P.light.inner);
  c.fill(ellipseMask(16, 19, 2, 3), P.light.core);
}

export function campfire(frame = 0): PixelCanvas {
  const c = new PixelCanvas(T, T);
  c.shade(union(rectMask(7, 21, 18, 4), rectMask(11, 19, 4, 8), rectMask(18, 19, 4, 8)), WOOD, 1);
  flames(c, frame);
  const stones: Array<[number, number]> = [[5, 22], [8, 27], [16, 29], [24, 27], [27, 22]];
  for (const [x, y] of stones) c.shade(ellipseMask(x, y, 4, 3), STONE, 1);
  c.outline(P.stone.deep);
  return c;
}

/** Indoor brick fireplace used for the pub. */
export function hearth(frame = 0): PixelCanvas {
  const c = new PixelCanvas(T, T, P.brick.mid);
  for (let y = 0; y < T; y += 6) {
    c.rect(0, y, T, 1, P.brick.deep);
    c.rect(0, y + 1, T, 1, P.brick.highlight);
    c.rect(0, y + 5, T, 1, P.brick.shadow);
    for (let x = (y % 12) / 2; x < T; x += 10) c.rect(x, y + 1, 1, 5, P.brick.deep);
  }
  c.fill(union(rectMask(7, 14, 18, 15), ellipseMask(16, 14, 9, 5)), P.brick.deep);
  flames(c, frame);
  c.rect(8, 25, 16, 3, P.wood.shadow);
  c.rect(0, 29, T, 3, P.stone.shadow);
  return c;
}

function pierPlanks(): PixelCanvas {
  const c = new PixelCanvas(T, T, P.wood.mid);
  for (let x = 0; x < T; x += 8) {
    c.rect(x, 0, 1, T, P.wood.deep);
    c.rect(x + 1, 0, 1, T, P.wood.highlight);
    c.rect(x + 7, 0, 1, T, P.wood.shadow);
    c.rect(x + 4, 3, 2, 2, P.stone.shadow);
    c.rect(x + 4, 27, 2, 2, P.stone.shadow);
  }
  return c;
}

/** Seamless rug centre; edges are overlaid only where the rug ends. */
function rug(): PixelCanvas {
  const c = new PixelCanvas(T, T, P.swatch.rust);
  c.fill((x, y) => Math.abs(x - 15.5) + Math.abs(y - 15.5) <= 8, P.swatch.mustard);
  c.fill((x, y) => Math.abs(x - 15.5) + Math.abs(y - 15.5) <= 4, P.swatch.cream);
  return c;
}

export function rugEdge(side: EdgeSide): PixelCanvas {
  const c = new PixelCanvas(T, T);
  const vertical = side === 'e' || side === 'w';
  const far = side === 's' || side === 'e';
  const strip = (from: number, size: number, color: string) => {
    const start = far ? T - from - size : from;
    if (vertical) c.rect(start, 0, size, T, color);
    else c.rect(0, start, T, size, color);
  };
  strip(0, 3, P.brick.shadow);
  strip(3, 1, P.swatch.cream);
  return c;
}

function flower(): PixelCanvas {
  const c = new PixelCanvas(T, T);
  c.rect(15, 17, 2, 9, P.foliage.shadow);
  c.rect(11, 21, 4, 2, P.foliage.highlight);
  c.rect(17, 23, 4, 2, P.foliage.mid);
  c.shade(
    union(ellipseMask(16, 11, 3, 3), ellipseMask(12, 15, 3, 3), ellipseMask(20, 15, 3, 3), ellipseMask(16, 18, 3, 2)),
    { light: P.swatch.cream, base: P.swatch.rust, dark: P.swatch.berry },
    1
  );
  c.fill(ellipseMask(16, 15, 2, 2), P.light.inner);
  c.outline(P.foliage.deep);
  return c;
}

export const TILE_PAINTERS: Record<string, () => PixelCanvas> = {
  grass_0: () => grass(0),
  grass_1: () => grass(1),
  dirt_path: dirtPath,
  water_0: () => water(0),
  water_1: () => water(1),
  wooden_floor: woodenFloor,
  wall,
  door,
  tree_trunk: treeTrunk,
  tree_canopy: () => leafClump(0),
  log_seat: logSeat,
  stool,
  bench,
  campfire: () => campfire(0),
  pier_planks: pierPlanks,
  rug,
  flower,
  campfire_1: () => campfire(1),
  campfire_2: () => campfire(2),
  hearth_0: () => hearth(0),
  hearth_1: () => hearth(1),
  hearth_2: () => hearth(2),
  leaf_clump_0: () => leafClump(0),
  leaf_clump_1: () => leafClump(1),
  leaf_clump_2: () => leafClump(2),
  dirt_edge_n: () => dirtEdge('n'),
  dirt_edge_s: () => dirtEdge('s'),
  dirt_edge_e: () => dirtEdge('e'),
  dirt_edge_w: () => dirtEdge('w'),
  rug_edge_n: () => rugEdge('n'),
  rug_edge_s: () => rugEdge('s'),
  rug_edge_e: () => rugEdge('e'),
  rug_edge_w: () => rugEdge('w'),
};
