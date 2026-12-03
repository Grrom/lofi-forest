import { afterAll, describe, expect, it } from 'vitest';
import { setPictureOverrides, tileVariant } from './pixelArt';

const key = (v: number) => `grass:${v}`;
const picks = () => Array.from({ length: 2500 }, (_, i) => tileVariant(key, 4, i % 50, Math.floor(i / 50), 1));
const supply = (count: number) =>
  setPictureOverrides([
    {
      visual: {
        kind: 'pixels',
        colors: { a: 'grass.mid' },
        sets: Object.fromEntries(Array.from({ length: count }, (_, v) => [key(v), ['a']])),
      },
    },
  ]);

describe('tileVariant', () => {
  afterAll(() => {
    setPictureOverrides([]);
  });

  it('only picks the everyday versions when there are no accents', () => {
    supply(4);
    expect(new Set(picks())).toEqual(new Set([0, 1, 2, 3]));
  });

  it('uses every accent an asset supplies, but sparingly', () => {
    supply(10);
    const all = picks();
    expect(new Set(all).size).toBe(10);
    const share = all.filter((v) => v >= 4).length / all.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.45);
  });

  it('gives the same tile the same version every time', () => {
    supply(10);
    expect(picks()).toEqual(picks());
  });
});
