// One-off migration: turn each built-in drawing into the `pixels` JSON of its asset, checked pixel for pixel.
//   pnpm --filter web exec tsx --conditions=development scripts/export-pixel-assets.ts
// Assets that are already `pixels` are left alone, so hand-edited art is never overwritten.
// To deliberately re-bake one after changing its painter: REBAKE=tree_canopy pnpm --filter web exec tsx ...
const REBAKE = new Set((process.env.REBAKE ?? '').split(',').filter(Boolean));
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_PALETTE, validateAssetDef, type PixelRows } from '@lofi/shared';
import { Pix } from '../src/engine/art/pix';
import { renderRows } from '../src/engine/art/pixelArt';
import * as T from '../src/engine/art/tiles';
import * as P from '../src/engine/art/props';
import { TALL_GRASS_FRAMES, TALL_GRASS_VARIANTS, tallGrass } from '../src/engine/art/tallGrass';
import {
  SHAPES_PER_VARIANT, SWAY_FRAMES, TREE_VARIANTS, renderCanopy, renderTrunk,
  type TreePixels, type WindLevel,
} from '../src/engine/trees/treeArt';

const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from);
type Pictures = Record<string, Pix>;
const each = (keys: number[], make: (k: number) => [string, Pix]): Pictures => Object.fromEntries(keys.map(make));
const grid = (a: number[], b: number[], make: (i: number, j: number) => [string, Pix]): Pictures =>
  Object.fromEntries(a.flatMap((i) => b.map((j) => make(i, j))));

const fromTree = (t: TreePixels): Pix => {
  const pix = new Pix(t.w, t.h);
  pix.data.set(t.rgba);
  return pix;
};
const trees = TREE_VARIANTS.flatMap((variant) => range(SHAPES_PER_VARIANT).map((shape) => ({ variant, shape })));
const MASKS = range(16);
const EDGES = range(15, 1);
const SPILLS = [...new Set(range(256).map(T.bankMask))].filter(Boolean);
const spills = (g: 'grass' | 'dirt') =>
  grid(SPILLS, range(T.SPILL_VARIANTS), (m, v) => [`spill:${g}:${m}:${v}`, T.spill(m, g, v)]);

// The keys match the texture cache keys in artTextures.ts and treeTextures.ts
const ASSETS: Record<string, () => Pictures> = {
  grass_0: () => ({
    ...spills('grass'),
    ...each(range(T.GRASS_VARIANTS), (v) => [`grass:${v}`, T.grass(v)]),
    ...grid(range(P.TUFT_VARIANTS), range(P.SWAY_FRAMES_SMALL), (v, f) => [`tuft:${v}:${f}`, P.tuft(v, f)]),
  }),
  grass_1: () => each(range(T.GRASS_FLOWER_VARIANTS), (v) => [`grassFlowers:${v}`, T.grassFlowers(v)]),
  dirt_path: () => ({
    ...each(range(T.DIRT_VARIANTS), (v) => [`dirt:${v}`, T.dirt(v)]),
    ...spills('dirt'),
  }),
  water_0: () => ({
    ...grid(range(T.WATER_VARIANTS), range(T.WATER_FRAMES), (v, f) => [`water:${v}:${f}`, T.water(v, f)]),
    ...grid(EDGES, range(T.WATER_FRAMES), (m, f) => [`shore:${m}:${f}`, T.shore(m, f)]),
  }),
  // Shares its pictures with water_0
  water_1: () => ({}),
  wooden_floor: () => each(range(T.FLOOR_VARIANTS), (v) => [`floor:${v}`, T.woodenFloor(v)]),
  wall: () => each(range(T.WALL_VARIANTS), (v) => [`wall:${v}`, T.wall(v)]),
  door: () => ({ door: T.door() }),
  pier_planks: () => each(MASKS, (m) => [`pier:${m}`, T.pier(m)]),
  rug: () => each(MASKS, (m) => [`rug:${m}`, T.rug(m)]),
  log_seat: () => ({ logSeat: P.logSeat() }),
  stool: () => ({ stool: P.stool() }),
  bench: () => ({ bench: P.bench() }),
  campfire: () => ({
    ...each(range(P.CAMPFIRE_FRAMES), (f) => [`campfire:${f}`, P.campfire(f)]),
    'campfire:tile': P.campfire(0).crop(0, P.CAMPFIRE_H - T.TILE, T.TILE, T.TILE),
  }),
  flower: () => grid(range(P.FLOWER_KINDS), range(P.SWAY_FRAMES_SMALL), (k, f) => [`flower:${k}:${f}`, P.flower(k, f)]),
  // calm frames plus the parted one (index TALL_GRASS_FRAMES); breeze and gust rows are drawn on demand
  tall_grass: () =>
    grid(range(TALL_GRASS_VARIANTS), range(TALL_GRASS_FRAMES + 1), (v, f) => [`tall_grass:${v}:${f}`, tallGrass(v, f)]),
  tree_trunk: () =>
    Object.fromEntries(trees.map(({ variant, shape }) => [`tree:${variant}:${shape}:trunk`, fromTree(renderTrunk(variant, shape))])),
  tree_canopy: () =>
    Object.fromEntries(
      trees.flatMap(({ variant, shape }) =>
        // Only calm is baked: gust rows are keyed `canopy:gustN:f` in treeTextures and render from the painter on demand
        range(1).flatMap((wind) =>
          range(SWAY_FRAMES).map((f) => [
            `tree:${variant}:${shape}:canopy:${wind}:${f}`,
            fromTree(renderCanopy(variant, shape, f, wind as WindLevel)),
          ])
        )
      )
    ),
};

const NAMES = new Map<number, string>();
for (const [group, tones] of Object.entries(ART_PALETTE)) {
  for (const [tone, hex] of Object.entries(tones as Record<string, string>)) {
    const rgb = parseInt(hex.slice(1), 16);
    if (!NAMES.has(rgb)) NAMES.set(rgb, `${group}.${tone}`);
  }
}
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function encode(pictures: Pictures) {
  const colors: Record<string, string> = {};
  const chars = new Map<number, string>();
  const sets: Record<string, PixelRows> = {};
  for (const [key, pix] of Object.entries(pictures)) {
    sets[key] = range(pix.h).map((y) =>
      range(pix.w)
        .map((x) => {
          const c = pix.get(x, y);
          if (c < 0) return '.';
          if (pix.alphaAt(x, y) !== 255 || !NAMES.has(c)) throw new Error(`${key}: not an opaque palette colour at ${x},${y}`);
          let ch = chars.get(c);
          if (!ch) {
            ch = CHARS[chars.size]!;
            chars.set(c, ch);
            colors[ch] = NAMES.get(c)!;
          }
          return ch;
        })
        .join('')
    );
    const back = renderRows(sets[key]!, colors);
    for (let y = 0; y < pix.h; y++) {
      for (let x = 0; x < pix.w; x++) {
        if (back.get(x, y) !== pix.get(x, y)) throw new Error(`${key}: round trip differs at ${x},${y}`);
      }
    }
  }
  return { colors, sets };
}

const defs = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/defs');
for (const category of readdirSync(defs)) {
  for (const id of readdirSync(join(defs, category))) {
    const path = join(defs, category, id, 'asset.json');
    const def = JSON.parse(readFileSync(path, 'utf-8'));
    if (!ASSETS[id] || (def.visual.kind !== 'procedural' && !REBAKE.has(id))) continue;
    const pictures = ASSETS[id]!();
    const next = { ...def, visual: { kind: 'pixels', behavior: def.visual.generator ?? def.visual.behavior, ...encode(pictures) } };
    const result = validateAssetDef(next);
    if (!result.ok) throw new Error(`${id}: ${result.error}`);
    writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`${id}: ${Object.keys(pictures).length} pictures`);
  }
}
