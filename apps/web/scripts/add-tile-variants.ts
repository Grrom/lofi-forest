// Add accent versions of the ground and wall tiles to their asset JSON, each built on top of an existing picture.
//   pnpm --filter web exec tsx --conditions=development scripts/add-tile-variants.ts
// Pictures that already exist are never touched, so hand-edited art is safe.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateAssetDef } from '@lofi/shared';

const defs = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/defs');
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** A small drawing: each letter of `art` stands for a palette colour in `key`; '.' leaves the tile as it is. */
interface Motif { art: string[]; key: Record<string, string> }
type Stamp = [Motif, number, number];

const motif = (key: Record<string, string>, ...art: string[]): Motif => ({ key, art });

const blades = { h: 'foliage.highlight', s: 'grass.shadow', d: 'grass.deep' };
const tallGrass = motif(blades, '...h.....', '.h.h..h..', '.h.hh.h..', 'hs.hs.hs.', '.sshsshs.', '..sssss..', '...ddd...');
const sprig = motif(blades, 'h...h', '.h.h.', '.shs.', '..d..');
const clover = motif(blades, '.hh.hh.', 'hhs.shh', '.ss.ss.', '...s...', '.hh....', 'hhss...', '.s.....');
const shade = motif(blades, '...ssss.....', '.sssssssss..', 'ssssssssssss', '.ssssssssss.', '...sssss....');
const daisy = motif({ c: 'swatch.cream', m: 'swatch.mustard', s: 'grass.deep' }, '.cc.', 'cmmc', 'cmmc', '.cc.', '.ss.');
const bud = motif({ m: 'swatch.mustard', s: 'grass.shadow' }, 'mm', 'mm', 's.');
const rock = motif({ l: 'stone.highlight', m: 'stone.mid', s: 'stone.shadow', d: 'grass.deep' }, '..lll...', '.llmmm..', 'lmmmmss.', 'mmmssss.', '.dddddd.');
const pebble = motif({ l: 'stone.highlight', m: 'stone.mid', d: 'dirt.deep' }, '.ll.', 'lmmm', '.dd.');
const crack = motif({ d: 'dirt.shadow' }, 'dd.......', '..dd.....', '....d....', '....ddd..', '.......dd');
const twig = motif({ l: 'wood.mid', d: 'wood.deep' }, 'l.......', '.ll..l..', '..dllll.', '....ddll', '......dd');
const leaf = motif({ r: 'swatch.rust', m: 'swatch.mustard', d: 'wood.deep' }, '.mm..', 'mrrr.', '.rrrd', '..dd.');
const knot = motif({ d: 'pubWood.deep', s: 'pubWood.shadow' }, '.sss.', 'sddds', '.sss.');
const scratch = motif({ l: 'pubWood.highlight' }, 'll......', '..lll...', '.....lll');
const nails = motif({ l: 'stone.mid', d: 'stone.deep' }, 'l...l', 'd...d');
const moss = motif({ h: 'grass.highlight', m: 'grass.mid', s: 'grass.shadow' }, '..hh....', '.hmmmhh.', 'hmmsmmm.', '.ss.smss', '.....s..');
const pad = motif({ h: 'grass.highlight', m: 'grass.mid', s: 'grass.shadow', d: 'water.deep' }, '...hhhh...', '.hhmmmmm..', 'hmmmmm....', 'mmmmmmmmss', '.ssmmmsss.', '..dddddd..');
const lily = motif({ c: 'swatch.cream', m: 'swatch.mustard' }, '.c.c.', 'ccmcc', '.ccc.');

const meadow: Stamp[][] = [
  [[tallGrass, 4, 5], [tallGrass, 18, 17], [sprig, 22, 4]],
  [[clover, 6, 7], [clover, 19, 18], [clover, 22, 5]],
  [[shade, 3, 6], [shade, 16, 20], [sprig, 21, 8]],
  [[daisy, 7, 6], [bud, 21, 11], [daisy, 24, 23], [bud, 10, 22]],
  [[rock, 17, 17], [sprig, 12, 21], [sprig, 6, 7]],
  [[leaf, 18, 9]],
  [[twig, 8, 14]],
  // thick growth
  [[tallGrass, 2, 2], [tallGrass, 13, 6], [tallGrass, 21, 15], [tallGrass, 5, 17], [sprig, 14, 24], [sprig, 24, 4]],
  [[shade, 2, 3], [shade, 15, 12], [shade, 5, 22], [tallGrass, 8, 5], [tallGrass, 19, 19]],
  [[clover, 3, 3], [clover, 13, 11], [clover, 23, 20], [clover, 6, 21], [daisy, 22, 5]],
  [[sprig, 3, 4], [sprig, 12, 8], [sprig, 23, 6], [sprig, 7, 18], [sprig, 19, 17], [sprig, 12, 25], [sprig, 25, 24]],
];

interface Plan { path: string; prefix: string; looks: Stamp[][]; suffix?: string }
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

// Pier tiles are chosen by which sides face water, so every one of those gets the same accents: `pier:<mask>:<v>`
const PIER_LOOKS: Stamp[][] = [[[knot, 9, 11], [scratch, 14, 19]], [[moss, 11, 20]], [[leaf, 17, 12]]];

const PLANS: Plan[] = [
  { path: 'terrain_tile/grass_0', prefix: 'grass', looks: meadow },
  {
    path: 'terrain_tile/grass_1', prefix: 'grassFlowers',
    looks: [
      [[daisy, 5, 5], [daisy, 12, 9], [daisy, 8, 15], [bud, 22, 22]],
      [[bud, 18, 6], [bud, 24, 10], [bud, 20, 14], [clover, 6, 19]],
      [[tallGrass, 5, 16], [daisy, 21, 6], [daisy, 25, 21]],
    ],
  },
  {
    path: 'terrain_tile/dirt_path', prefix: 'dirt',
    looks: [
      [[pebble, 6, 7], [pebble, 11, 11], [pebble, 7, 14], [pebble, 22, 22]],
      [[crack, 7, 8], [crack, 17, 21]],
      [[twig, 12, 13]],
      [[leaf, 7, 6], [leaf, 20, 19], [pebble, 21, 8]],
    ],
  },
  {
    path: 'terrain_tile/wooden_floor', prefix: 'floor',
    looks: [[[knot, 8, 10]], [[scratch, 15, 19]], [[nails, 5, 3], [knot, 21, 26]]],
  },
  { path: 'prop/wall', prefix: 'wall', looks: [[[moss, 3, 22], [moss, 19, 25]], [[knot, 9, 11], [knot, 20, 19]], [[moss, 17, 1]]] },
  // Each water look is one whole animation loop; the pad rides on the ripples
  { path: 'terrain_tile/water_0', prefix: 'water', suffix: 'frames', looks: [[[pad, 11, 12]], [[pad, 5, 7], [lily, 7, 6], [pad, 18, 19]]] },
];

/** `rows` with the stamps on top, naming any palette colour the asset doesn't list yet. */
function paint(colors: Record<string, string>, rows: string[], stamps: Stamp[], bob: number): string[] {
  const charFor = (name: string) => {
    let ch = Object.keys(colors).find((c) => colors[c] === name);
    if (!ch) {
      ch = [...CHARS].find((c) => !colors[c])!;
      colors[ch] = name;
    }
    return ch;
  };
  const out = rows.map((r) => [...r]);
  for (const [{ art, key }, x, y] of stamps) {
    art.forEach((line, dy) => [...line].forEach((c, dx) => {
      if (c !== '.') out[y + dy + bob]![x + dx] = charFor(key[c]!);
    }));
  }
  return out.map((r) => r.join(''));
}

for (const { path, prefix, looks, suffix } of PLANS) {
  const file = resolve(defs, path, 'asset.json');
  const def = JSON.parse(readFileSync(file, 'utf-8'));
  const { colors, sets } = def.visual as { colors: Record<string, string>; sets: Record<string, string[]> };
  const frames = suffix ? range(8) : [0];
  const key = (v: number, f: number) => (suffix ? `${prefix}:${v}:${f}` : `${prefix}:${v}`);
  let base = 0;
  while (sets[key(base, 0)]) base++;
  // the built-in drawings come first; accents follow them
  const originals = { grass: 4, grassFlowers: 2, dirt: 4, floor: 2, wall: 2, water: 4 }[prefix]!;
  if (base > originals) continue;
  looks.forEach((stamps, i) => {
    for (const f of frames) // floating things bob a pixel for half of the loop
      sets[key(originals + i, f)] = paint(colors, sets[key(i % originals, f)]!, stamps, suffix && f >= 4 ? 1 : 0);
  });

  const result = validateAssetDef(def);
  if (!result.ok) throw new Error(`${path}: ${result.error}`);
  writeFileSync(file, `${JSON.stringify(def, null, 2)}\n`);
  console.log(`${path}: +${looks.length}`);
}

{
  const file = resolve(defs, 'terrain_tile/pier_planks', 'asset.json');
  const def = JSON.parse(readFileSync(file, 'utf-8'));
  const { colors, sets } = def.visual as { colors: Record<string, string>; sets: Record<string, string[]> };
  let added = 0;
  for (const mask of range(16)) {
    PIER_LOOKS.forEach((stamps, i) => {
      const key = `pier:${mask}:${i + 1}`;
      if (sets[key]) return;
      sets[key] = paint(colors, sets[`pier:${mask}`]!, stamps, 0);
      added++;
    });
  }
  const result = validateAssetDef(def);
  if (!result.ok) throw new Error(`pier_planks: ${result.error}`);
  if (added) writeFileSync(file, `${JSON.stringify(def, null, 2)}\n`);
  console.log(`terrain_tile/pier_planks: +${added}`);
}
