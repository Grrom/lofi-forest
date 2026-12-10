import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ART_PALETTE, validateAssetDef } from '@lofi/shared';
import { FENCE_NAMES, FENCE_W, fence, fenceCollision, fenceSize, type FenceKind } from './fences';

const KINDS = Object.keys(FENCE_NAMES) as FenceKind[];
const palette = new Set(
  Object.values(ART_PALETTE).flatMap((g) => Object.values(g)).map((hex) => parseInt(String(hex).slice(1), 16))
);

describe('wooden fences', () => {
  it.each(KINDS)('%s is deterministic, opaque palette art on the tile grid', (kind) => {
    const a = fence(kind), b = fence(kind), { w, h } = fenceSize(kind);
    expect([a.w, a.h]).toEqual([w, h]);
    expect(w).toBe(FENCE_W);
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
    expect(filled).toBeGreaterThan(100);
  });

  it('runs rails to both edges of a tile so neighbouring pieces join without a gap', () => {
    const a = fence('rail_h');
    for (const y of [16, 28]) {
      expect(a.alphaAt(FENCE_W - 1, y)).toBe(255);
      expect(a.alphaAt(12, y)).toBe(255);
    }
    // between the rails and above the top one there is air, so the run reads as a fence and not a wall
    expect(a.alphaAt(20, 21)).toBe(0);
    expect(a.alphaAt(20, 6)).toBe(0);
  });

  it('keeps every collision strip inside its picture, on the ground it stands on', () => {
    for (const kind of KINDS) {
      const { w, h } = fenceSize(kind), c = fenceCollision(kind);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(w);
      expect(c.y + c.h).toBeLessThanOrEqual(h);
      expect(c.y).toBeGreaterThan(h / 2 - 6);
    }
    // the open gate leaves its middle walkable: its collision outline slits out through the bottom edge
    const gate = fenceCollision('gate_open');
    expect(gate.points).toContainEqual([9, 39]);
    expect(gate.points).toContainEqual([23, 39]);
  });

  it('is baked into valid catalog assets with their own ids and tile ids', () => {
    const gids = new Set<number>();
    for (const kind of KINDS) {
      const file = resolve(__dirname, `../../../public/assets/defs/prop/fence_${kind}/asset.json`);
      const def = JSON.parse(readFileSync(file, 'utf-8'));
      expect(validateAssetDef(def).ok).toBe(true);
      expect(def.id).toBe(`fence_${kind}`);
      expect(def.size).toEqual(fenceSize(kind));
      expect(def.visual.rows).toHaveLength(fenceSize(kind).h);
      gids.add(def.gid);
    }
    expect(gids.size).toBe(KINDS.length);
  });
});
