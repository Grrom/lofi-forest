import { describe, expect, it } from 'vitest';
import {
  TALL_GRASS_FRAMES, TALL_GRASS_H, TALL_GRASS_PARTED, TALL_GRASS_PART_MS, TALL_GRASS_SHAKE_MS, TALL_GRASS_VARIANTS,
  TALL_GRASS_W, tallGrass, tallGrassFrame,
} from './tallGrass';

const count = (p: ReturnType<typeof tallGrass>, x0: number, x1: number) => {
  let n = 0;
  for (let y = 0; y < p.h; y++) for (let x = x0; x < x1; x++) if (p.alphaAt(x, y)) n++;
  return n;
};

describe('tall grass', () => {
  it('has kinds that sway, rooted along the bottom of the picture', () => {
    expect(new Set(Array.from({ length: TALL_GRASS_VARIANTS }, (_, v) => tallGrass(v, 0).data.join())).size).toBe(TALL_GRASS_VARIANTS);
    for (let v = 0; v < TALL_GRASS_VARIANTS; v++) {
      const frames = Array.from({ length: TALL_GRASS_FRAMES }, (_, f) => tallGrass(v, f).data.join());
      expect(new Set(frames).size).toBeGreaterThan(2);
      const p = tallGrass(v, 0);
      expect([p.w, p.h]).toEqual([TALL_GRASS_W, TALL_GRASS_H]);
      const lowest = Array.from({ length: p.w }, (_, x) => {
        for (let y = p.h - 1; y >= 0; y--) if (p.alphaAt(x, y)) return y;
        return -1;
      }).filter((y) => y >= 0);
      expect(Math.max(...lowest)).toBe(TALL_GRASS_H - 1);
      // the foot is ragged, not a ruled line
      expect(new Set(lowest).size).toBeGreaterThan(4);
    }
  });

  it('opens up in the middle when pushed apart', () => {
    for (let v = 0; v < TALL_GRASS_VARIANTS; v++) {
      expect(count(tallGrass(v, TALL_GRASS_PARTED), 15, 27)).toBeLessThan(count(tallGrass(v, 0), 15, 27));
    }
  });

  it('parts when brushed, then shakes, then goes back to the breeze, on wall-clock time', () => {
    expect(tallGrassFrame(1000, 0, 1000)).toBe(TALL_GRASS_PARTED);
    expect(tallGrassFrame(1000 + TALL_GRASS_PART_MS, 0, 1000)).toBeLessThan(TALL_GRASS_FRAMES);
    expect(tallGrassFrame(5000, 1, -Infinity)).toBe(tallGrassFrame(5000, 1, 5000 - TALL_GRASS_SHAKE_MS));
  });
});
