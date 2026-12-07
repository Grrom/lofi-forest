// Write the sandy dirt and stepping stone assets, and the patch overlays, from their painters. Existing pictures are
// never overwritten.
//   pnpm --filter web exec tsx --conditions=development scripts/add-ground-assets.ts
import { SIDE_W, SIDE_X, WOOD_WALL_SIZES, woodWall } from '../src/engine/art/woodWalls';
import { BUSH_FRAMES, BUSH_SIZES, BUSH_VARIANTS, bush } from '../src/engine/art/bushes';
import { TALL_GRASS_FRAMES, TALL_GRASS_VARIANTS, tallGrass } from '../src/engine/art/tallGrass';
import { BOULDER_SIZES, BOULDER_VARIANTS, boulder } from '../src/engine/art/boulders';
import { COTTAGE_H, COTTAGE_W, cottage } from '../src/engine/art/house';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_PALETTE, validateAssetDef } from '@lofi/shared';
import type { Pix } from '../src/engine/art/pix';
import * as T from '../src/engine/art/tiles';

const defs = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/defs');
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const NAMES = new Map<number, string>();
for (const [group, tones] of Object.entries(ART_PALETTE)) {
  for (const [tone, hex] of Object.entries(tones as Record<string, string>)) {
    const rgb = parseInt(hex.slice(1), 16);
    if (!NAMES.has(rgb)) NAMES.set(rgb, `${group}.${tone}`);
  }
}

function add(path: string, blank: object, pictures: Record<string, Pix>) {
  const file = resolve(defs, path, 'asset.json');
  const def = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : blank;
  const { colors, sets } = def.visual as { colors: Record<string, string>; sets: Record<string, string[]> };
  for (const [key, pix] of Object.entries(pictures)) {
    if (sets[key]) continue;
    sets[key] = Array.from({ length: pix.h }, (_, y) =>
      Array.from({ length: pix.w }, (_, x) => {
        const rgb = pix.get(x, y);
        if (rgb < 0) return '.';
        const name = NAMES.get(rgb)!;
        let ch = Object.keys(colors).find((c) => colors[c] === name);
        if (!ch) {
          ch = [...CHARS].find((c) => !colors[c])!;
          colors[ch] = name;
        }
        return ch;
      }).join('')
    );
  }
  const result = validateAssetDef(def);
  if (!result.ok) throw new Error(`${path}: ${result.error}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(def, null, 2)}\n`);
}

const blank = (id: string, name: string, category: string, gid: number, extra: object = {}) => ({
  schemaVersion: 1,
  id,
  name,
  category,
  translucent: false,
  visual: { kind: 'pixels', behavior: `proc:${id}`, colors: {}, sets: {} },
  baseY: 32,
  size: { w: 32, h: 32 },
  gid,
  ...extra,
});
const pictures = (prefix: string, from: number, count: number, make: (i: number) => Pix) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${prefix}:${i + from}`, make(i + from)]));

add('terrain_tile/sand_path', blank('sand_path', 'Sandy Dirt', 'terrain_tile', 18, { footstep: 'dirt' }),
  pictures('sand', 0, T.SAND_VARIANTS, T.sand));
add('decor/stepping_stone', blank('stepping_stone', 'Stepping Stones', 'decor', 19),
  pictures('stone', 0, T.STONE_VARIANTS, T.steppingStone));
add('prop/cottage', blank('cottage', 'Cottage', 'prop', 20, { size: { w: COTTAGE_W, h: COTTAGE_H }, baseY: COTTAGE_H }),
  { cottage: cottage() });
(['small', 'medium', 'large'] as const).forEach((size, i) => {
  const { w, h } = BOULDER_SIZES[size];
  add(`prop/boulder_${size}`,
    blank(`boulder_${size}`, `${size[0]!.toUpperCase()}${size.slice(1)} Boulder`, 'prop', 21 + i, { size: { w, h }, baseY: h }),
    Object.fromEntries(Array.from({ length: BOULDER_VARIANTS }, (_, v) => [`boulder_${size}:${v}`, boulder(size, v)])));
});
add('prop/bush', blank('bush', 'Bush', 'prop', 24, { walkSpeed: 0.5 }),
  Object.fromEntries(Array.from({ length: BUSH_VARIANTS }, (_, v) =>
    Array.from({ length: BUSH_FRAMES }, (_, f) => [`bush:${v}:${f}`, bush(v, f)] as const)).flat()));
(['medium', 'large'] as const).forEach((size, i) => {
  const { w, h } = BUSH_SIZES[size];
  const id = `bush_${size}`;
  add(`prop/${id}`,
    blank(id, `${size[0]!.toUpperCase()}${size.slice(1)} Bush`, 'prop', 25 + i, { size: { w, h }, baseY: h, walkSpeed: [0.45, 0.4][i] }),
    Object.fromEntries(Array.from({ length: BUSH_VARIANTS }, (_, v) =>
      Array.from({ length: BUSH_FRAMES }, (_, f) => [`${id}:${v}:${f}`, bush(v, f, size)] as const)).flat()));
});
add('prop/tall_grass', blank('tall_grass', 'Tall Grass', 'prop', 30, { walkSpeed: 0.75 }),
  Object.fromEntries(Array.from({ length: TALL_GRASS_VARIANTS }, (_, v) =>
    Array.from({ length: TALL_GRASS_FRAMES + 1 }, (_, f) => [`tall_grass:${v}:${f}`, tallGrass(v, f)] as const)).flat()));
const WALL_NAMES = { wall_wood: 'Wooden Wall', wall_wood_window: 'Wooden Window Wall', wall_wood_low: 'Low Wooden Wall' };
(Object.keys(WALL_NAMES) as (keyof typeof WALL_NAMES)[]).forEach((kind, i) => {
  const { w, h } = WOOD_WALL_SIZES[kind];
  add(`prop/${kind}`,
    blank(kind, WALL_NAMES[kind], 'prop', 27 + i, {
      size: { w, h },
      baseY: h,
      collision: { x: 0, y: h - 20, w, h: 20 },
      variants: { side: { collision: { x: SIDE_X, y: h - 32, w: SIDE_W, h: 32 } } },
    }),
    { [`${kind}:front`]: woodWall(kind), [`${kind}:corner`]: woodWall(kind, 'corner'), [`${kind}:side`]: woodWall(kind, 'side') });
});
// every neighbour mask that looks different from the others
const spills = [...new Set(Array.from({ length: 256 }, (_, m) => T.bankMask(m)))].filter(Boolean);
for (const [dir, ground] of [['grass_0', 'grass'], ['dirt_path', 'dirt']] as const) {
  add(`terrain_tile/${dir}`, {}, Object.fromEntries(spills.flatMap((m) =>
    Array.from({ length: T.SPILL_VARIANTS }, (_, v) => [`spill:${ground}:${m}:${v}`, T.spill(m, ground, v)] as const))));
}
add('terrain_tile/water_0', {},
  Object.fromEntries(Array.from({ length: T.WATER_VARIANTS }, (_, v) =>
    Array.from({ length: T.WATER_FRAMES }, (_, f) => [`water:${v}:${f}`, T.water(v, f)] as const)).flat()));
add('terrain_tile/grass_0', {}, pictures('grassPatch', 1, 15, T.grassPatch));
add('terrain_tile/dirt_path', {}, pictures('dirtPatch', 1, 15, T.dirtPatch));
