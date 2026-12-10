import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import { pixelate, type SourceImage } from './pixelateImage';

/** An image from rows of characters; `.` is see-through. */
function image(rows: string[], colors: Record<string, string>): SourceImage {
  const width = rows[0]!.length;
  const data = new Uint8ClampedArray(width * rows.length * 4);
  rows.join('').split('').forEach((ch, i) => {
    const hex = colors[ch];
    if (!hex) return;
    const n = parseInt(hex.slice(1), 16);
    data.set([n >> 16, (n >> 8) & 255, n & 255, 255], i * 4);
  });
  return { width, height: rows.length, data };
}

const colors = { w: ART_PALETTE.wood.mid, g: ART_PALETTE.grass.mid, x: '#ffffff' };

describe('pixelate', () => {
  it('snaps colours to the nearest palette name', () => {
    const near = image(['n'], { n: '#6b4a37' });
    expect(pixelate(near, { width: 1, height: 1 })).toEqual([['wood.mid']]);
  });
  it('shrinks by the most common colour in each block', () => {
    const big = image(['wwgg', 'wggg'], colors);
    expect(pixelate(big, { width: 2, height: 1 })).toEqual([['wood.mid', 'grass.mid']]);
  });
  it('does not enlarge, and stands the picture on the bottom edge', () => {
    expect(pixelate(image(['w'], colors), { width: 3, height: 2 })).toEqual([
      [null, null, null],
      [null, 'wood.mid', null],
    ]);
  });
  it('removes the background from the edges only', () => {
    const framed = image(['xxxxx', 'xwwwx', 'xwxwx', 'xwwwx', 'xxxxx'], colors);
    const grid = pixelate(framed, { width: 3, height: 3, removeBackground: true, trim: true });
    expect(grid.map((r) => r.map((n) => (n ? 1 : 0)))).toEqual([
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    expect(grid[1]![1]).not.toBe('wood.mid');
  });
  it('outlines the subject inside the picture', () => {
    expect(pixelate(image(['w'], colors), { width: 3, height: 3, outline: true })).toEqual([
      [null, 'outline.character', null],
      ['outline.character', 'wood.mid', 'outline.character'],
      [null, 'outline.character', null],
    ]);
  });
  it('limits the number of colours', () => {
    const grid = pixelate(image(['wwg'], colors), { width: 3, height: 1, maxColors: 1 });
    expect(grid).toEqual([['wood.mid', 'wood.mid', 'wood.mid']]);
  });
});
