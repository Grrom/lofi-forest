import { describe, expect, it } from 'vitest';
import { patchMask } from '../worldArt';
import { CORNER, GRASS_FIELD_VARIANTS, TILE, grassField, grassPatch, grassSunPatch, sand, steppingStone } from './tiles';

describe('ground art', () => {
  it('draws opaque sandy dirt and stones with clear ground around them', () => {
    for (let v = 0; v < 4; v++) {
      for (let i = 0; i < TILE * TILE; i++) expect(sand(v).data[i * 4 + 3]).toBe(255);
      expect(steppingStone(v).alphaAt(0, 0)).toBe(0);
      expect(steppingStone(v).data.some((b) => b > 0)).toBe(true);
    }
  });

  it('generates 16 distinct opaque slices in the seamless 4x4 meadow block', () => {
    const seen = new Set<string>();
    for (let c = 0; c < GRASS_FIELD_VARIANTS; c++) {
      const p = grassField(c);
      for (let i = 0; i < TILE * TILE; i++) expect(p.data[i * 4 + 3]).toBe(255);
      seen.add(p.data.join(','));
    }
    expect(seen.size).toBe(GRASS_FIELD_VARIANTS);
    expect(grassSunPatch(CORNER.NW).alphaAt(TILE - 1, TILE - 1)).toBe(0);
  });

  it('keeps a patch on the corners it was asked for', () => {
    const p = grassPatch(CORNER.NW);
    expect(p.alphaAt(0, 0)).toBe(255);
    expect(p.alphaAt(TILE - 1, TILE - 1)).toBe(0);
  });

  it('gives neighbouring tiles the same shared corners, so patches join up', () => {
    for (let x = 0; x < 30; x++) {
      for (let y = 0; y < 30; y++) {
        const here = patchMask(x, y, 1200);
        const east = patchMask(x + 1, y, 1200);
        expect(!!(here & CORNER.NE)).toBe(!!(east & CORNER.NW));
        expect(!!(here & CORNER.SE)).toBe(!!(east & CORNER.SW));
      }
    }
  });
});
