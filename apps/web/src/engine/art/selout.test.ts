import { describe, it, expect } from 'vitest';
import { PAL } from './palette';
import { getInnerAAColor, getSelOutColor } from './selout';

const palette = new Set(Object.values(PAL).flatMap((t) => Object.values(t as Record<string, number>)));
const luma = (c: number) => 0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255);
const fills = [PAL.foliage.highlight, PAL.foliage.mid, PAL.skin.base, PAL.swatch.rust, PAL.wood.mid, PAL.swatch.cream];

describe('selective outlines', () => {
  it('are darker palette colours, never black', () => {
    for (const fill of fills) {
      for (const c of [getSelOutColor(fill), getSelOutColor(fill, true)]) {
        expect(palette.has(c)).toBe(true);
        expect(c).not.toBe(0);
        expect(luma(c)).toBeLessThan(luma(fill) * 0.76);
      }
    }
  });
  it('follow the fill, and top-lit edges are no darker than shadow edges', () => {
    expect(getSelOutColor(PAL.foliage.highlight)).not.toBe(getSelOutColor(PAL.skin.highlight));
    for (const fill of fills) expect(luma(getSelOutColor(fill, true))).toBeGreaterThanOrEqual(luma(getSelOutColor(fill)));
  });
  it('give an inner tone between the fill and its outline', () => {
    for (const fill of fills) {
      const aa = getInnerAAColor(fill);
      expect(palette.has(aa)).toBe(true);
      expect(luma(aa)).toBeLessThanOrEqual(luma(fill));
      expect(luma(aa)).toBeGreaterThanOrEqual(luma(getSelOutColor(fill)));
    }
  });
});
