import { describe, expect, it } from 'vitest';
import { BUSH_FRAMES, BUSH_SIZES, BUSH_VARIANTS, bush, type BushSize } from './bushes';

const key = (v: number, f: number) => bush(v, f).data.join();

describe('bushes', () => {
  it('come in different kinds that sway and sit on the ground', () => {
    expect(new Set(Array.from({ length: BUSH_VARIANTS }, (_, v) => key(v, 0))).size).toBe(BUSH_VARIANTS);
    for (let v = 0; v < BUSH_VARIANTS; v++) {
      expect(new Set(Array.from({ length: BUSH_FRAMES }, (_, f) => key(v, f))).size).toBeGreaterThan(1);
      expect(bush(v, 0).alphaAt(16, 28)).toBe(255);
      // never cut off by the tile's edge, however it sways
      for (let f = 0; f < BUSH_FRAMES; f++) {
        for (let y = 0; y < 32; y++) expect(bush(v, f).alphaAt(0, y) + bush(v, f).alphaAt(31, y)).toBe(0);
      }
    }
  });

  it('grow in three sizes, none cut off at its edges', () => {
    for (const size of Object.keys(BUSH_SIZES) as BushSize[]) {
      const { w, h } = BUSH_SIZES[size];
      for (let v = 0; v < BUSH_VARIANTS; v++) {
        for (let f = 0; f < BUSH_FRAMES; f++) {
          const p = bush(v, f, size);
          expect([p.w, p.h]).toEqual([w, h]);
          for (let y = 0; y < h; y++) expect(p.alphaAt(0, y) + p.alphaAt(w - 1, y)).toBe(0);
          for (let x = 0; x < w; x++) expect(p.alphaAt(x, 0)).toBe(0);
        }
      }
    }
  });
});
