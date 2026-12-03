import { describe, expect, it } from 'vitest';
import { FRAME_H } from '../character/characterTextures';
import { BOULDER_SIZES, BOULDER_VARIANTS, boulder, type BoulderSize } from './boulders';

const SIZES = Object.keys(BOULDER_SIZES) as BoulderSize[];

/** Rows from the first painted pixel to the bottom of the canvas. */
function height(size: BoulderSize, v: number): number {
  const p = boulder(size, v);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.alphaAt(x, y)) return p.h - y;
  return 0;
}

describe('boulders', () => {
  it('draws opaque, deterministic, distinct variants inside their canvases', () => {
    for (const size of SIZES) {
      const looks = new Set<string>();
      for (let v = 0; v < BOULDER_VARIANTS; v++) {
        const p = boulder(size, v);
        expect(p.data).toEqual(boulder(size, v).data);
        looks.add(p.data.join());
        for (let y = 0; y < p.h; y++) {
          for (let x = 0; x < p.w; x++) {
            expect([0, 255]).toContain(p.alphaAt(x, y));
            if (x === 0 || y === 0 || x === p.w - 1) expect(p.alphaAt(x, y)).toBe(0);
          }
        }
      }
      expect(looks.size).toBe(BOULDER_VARIANTS);
    }
  });

  it('makes large boulders taller than a character, and the others shorter', () => {
    for (let v = 0; v < BOULDER_VARIANTS; v++) {
      expect(height('large', v)).toBeGreaterThan(FRAME_H);
      expect(height('medium', v)).toBeLessThan(FRAME_H);
      expect(height('small', v)).toBeLessThan(height('medium', v));
    }
  });
});
