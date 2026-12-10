// Write the plain-picture prop assets (wooden fences, barrel, firewood) from their painters. A plain picture with a
// collision strip needs no engine behaviour, so it is placed from Studio like any other prop. Existing assets are left
// alone, so hand edits stay.
//   pnpm --filter web exec tsx --conditions=development scripts/add-prop-assets.ts
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ART_PALETTE, validateAssetDef } from '@lofi/shared';
import type { Pix } from '../src/engine/art/pix';
import { FENCE_NAMES, fence, fenceCollision, fenceSize, type FenceKind } from '../src/engine/art/fences';
import { YARD_COLLISION, YARD_NAMES, YARD_SIZES, yardProp, type YardKind } from '../src/engine/art/yardProps';

const defs = resolve(dirname(fileURLToPath(import.meta.url)), '../public/assets/defs/prop');
const CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const NAMES = new Map<number, string>();
for (const [group, tones] of Object.entries(ART_PALETTE)) {
  for (const [tone, hex] of Object.entries(tones as Record<string, string>)) {
    const rgb = parseInt(hex.slice(1), 16);
    if (!NAMES.has(rgb)) NAMES.set(rgb, `${group}.${tone}`);
  }
}

interface Entry {
  id: string;
  name: string;
  gid: number;
  size: { w: number; h: number };
  pix: Pix;
  collision: object;
}

const FENCES: readonly FenceKind[] = ['post', 'rail_h', 'rail_v', 'gate_open'];
const YARD: readonly YardKind[] = ['barrel', 'firewood'];
const entries: Entry[] = [
  ...FENCES.map((kind, i) => ({ id: `fence_${kind}`, name: FENCE_NAMES[kind], gid: 32 + i, size: fenceSize(kind), pix: fence(kind), collision: fenceCollision(kind) })),
  ...YARD.map((kind, i) => ({ id: kind, name: YARD_NAMES[kind], gid: 36 + i, size: YARD_SIZES[kind], pix: yardProp(kind), collision: YARD_COLLISION[kind] })),
];

for (const { id, name, gid, size, pix, collision } of entries) {
  const file = resolve(defs, id, 'asset.json');
  if (existsSync(file)) continue;
  const colors: Record<string, string> = {};
  const rows = Array.from({ length: size.h }, (_, y) =>
    Array.from({ length: size.w }, (_, x) => {
      const rgb = pix.get(x, y);
      if (rgb < 0) return '.';
      const colour = NAMES.get(rgb)!;
      let ch = Object.keys(colors).find((c) => colors[c] === colour);
      if (!ch) {
        ch = [...CHARS].find((c) => !colors[c])!;
        colors[ch] = colour;
      }
      return ch;
    }).join('')
  );
  const def = {
    schemaVersion: 1,
    id,
    name,
    category: 'prop',
    translucent: false,
    castsShadow: true,
    visual: { kind: 'pixels', colors, rows },
    baseY: id.startsWith('fence_') ? size.h - 1 : size.h,
    size,
    gid,
    collision,
  };
  const result = validateAssetDef(def);
  if (!result.ok) throw new Error(`${id}: ${result.error}`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(def, null, 2)}\n`);
}
