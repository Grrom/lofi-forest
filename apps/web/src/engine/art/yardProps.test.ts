import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ART_PALETTE, validateAssetDef } from '@lofi/shared';
import { YARD_COLLISION, YARD_NAMES, YARD_SIZES, yardProp, type YardKind } from './yardProps';

const KINDS = Object.keys(YARD_NAMES) as YardKind[];
const palette = new Set(
  Object.values(ART_PALETTE).flatMap((g) => Object.values(g)).map((hex) => parseInt(String(hex).slice(1), 16))
);

describe('yard props', () => {
  it.each(KINDS)('%s is deterministic, opaque palette art with room around it', (kind) => {
    const a = yardProp(kind), b = yardProp(kind), { w, h } = YARD_SIZES[kind];
    expect([a.w, a.h]).toEqual([w, h]);
    expect(a.data).toEqual(b.data);
    let filled = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (a.alphaAt(x, y) === 0) continue;
        filled++;
        expect(a.alphaAt(x, y)).toBe(255);
        expect(palette.has(a.get(x, y))).toBe(true);
      }
    }
    expect(filled).toBeGreaterThan(200);
    expect(a.alphaAt(0, 0)).toBe(0);
    // it stands on the ground: something solid at its foot, and its collision lies inside the picture
    const c = YARD_COLLISION[kind];
    expect(c.x + c.w).toBeLessThanOrEqual(w);
    expect(c.y + c.h).toBeLessThanOrEqual(h);
    expect(a.alphaAt(c.x + c.w / 2, c.y + c.h - 3)).toBe(255);
  });

  it('is baked into valid catalog assets with their own ids and tile ids', () => {
    for (const kind of KINDS) {
      const def = JSON.parse(readFileSync(resolve(__dirname, `../../../public/assets/defs/prop/${kind}/asset.json`), 'utf-8'));
      expect(validateAssetDef(def).ok).toBe(true);
      expect(def.size).toEqual(YARD_SIZES[kind]);
      expect(def.collision).toEqual(YARD_COLLISION[kind]);
    }
  });
});
