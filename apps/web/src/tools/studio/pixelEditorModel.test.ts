import { describe, expect, it } from 'vitest';
import type { PixelsVisual } from '@lofi/shared';
import { colorAt, lineCells, paintCells, pictureNames, regionCells, replacePicture } from './pixelEditorModel';

const visual: PixelsVisual = {
  kind: 'pixels',
  behavior: 'proc:x',
  colors: { a: 'wood.mid' },
  sets: { one: ['aa.', '...'], two: ['...', 'aaa'] },
};

describe('pixel editor model', () => {
  it('paints only the chosen picture, adding a key for a new colour', () => {
    const next = paintCells(visual, 0, [[2, 1]], 'water.mid');
    expect(next.sets).toEqual({ one: ['aa.', '..b'], two: ['...', 'aaa'] });
    expect(next.colors).toEqual({ a: 'wood.mid', b: 'water.mid' });
    expect(colorAt(next, 0, [2, 1])).toBe('water.mid');
    expect(visual.sets!.one).toEqual(['aa.', '...']);
    expect(pictureNames(next)).toEqual(['one', 'two']);
  });
  it('erases, mirrors, and reports no change as the same object', () => {
    expect(paintCells(visual, 0, [[0, 0]], null).sets!.one).toEqual(['.a.', '...']);
    expect(paintCells(visual, 0, [[0, 1]], 'wood.mid', true).sets!.one).toEqual(['aa.', 'a.a']);
    expect(paintCells(visual, 0, [[0, 0]], 'wood.mid')).toBe(visual);
    expect(paintCells(visual, 0, [[9, 9]], null)).toBe(visual);
  });
  it('edits frames and single drawings too', () => {
    const frames: PixelsVisual = { kind: 'pixels', colors: {}, frames: [['.'], ['.']] };
    expect(paintCells(frames, 1, [[0, 0]], 'wood.mid').frames).toEqual([['.'], ['a']]);
    const single: PixelsVisual = { kind: 'pixels', colors: {}, rows: ['..'] };
    expect(paintCells(single, 0, [[1, 0]], 'wood.mid').rows).toEqual(['.a']);
  });
  it('replaces a whole picture, keeping the other pictures and keys', () => {
    const next = replacePicture(visual, 1, [['water.mid', null, 'wood.mid']]);
    expect(next.sets).toEqual({ one: ['aa.', '...'], two: ['b.a'] });
    expect(next.colors).toEqual({ a: 'wood.mid', b: 'water.mid' });
  });
  it('finds joined regions and gapless lines', () => {
    expect(regionCells(['aa.', '..a'], [0, 0])).toHaveLength(2);
    expect(lineCells([0, 0], [3, 1])).toHaveLength(4);
  });
});
