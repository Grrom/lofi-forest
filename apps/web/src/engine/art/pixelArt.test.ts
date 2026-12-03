import { afterEach, describe, expect, it } from 'vitest';
import { behaviorOf, validateAssetDef, type PixelsVisual } from '@lofi/shared';
import { paletteRgb, pictureOverride, pixelFrameAt, renderRows, setPictureOverrides } from './pixelArt';

const colors = { a: 'wood.mid' };
const animated: PixelsVisual = { kind: 'pixels', colors, frameMs: 100, frames: [['a.'], ['.a']] };
const asset = (visual: unknown) => ({
  schemaVersion: 1,
  id: 'thing',
  name: 'Thing',
  category: 'prop',
  visual,
  size: { w: 2, h: 1 },
  baseY: 1,
});

describe('pixel art assets', () => {
  afterEach(() => void setPictureOverrides([]));

  it('draws rows in palette colours, leaving "." empty', () => {
    const pix = renderRows(['a.'], colors);
    expect(pix.get(0, 0)).toBe(paletteRgb('wood.mid'));
    expect(pix.get(1, 0)).toBe(-1);
  });

  it('steps through frames on wall-clock time, offset by phase', () => {
    expect([0, 99, 100, 200].map((t) => pixelFrameAt(animated, t))).toEqual([0, 0, 1, 0]);
    expect(pixelFrameAt(animated, 0, 1)).toBe(1);
  });

  it('accepts a still, an animation and a behaviour with named sets', () => {
    expect(validateAssetDef(asset({ kind: 'pixels', colors, rows: ['a.'] })).ok).toBe(true);
    expect(validateAssetDef(asset(animated)).ok).toBe(true);
    const behaving = { kind: 'pixels', colors, behavior: 'proc:wall', sets: { 'wall:0': ['aa'] } };
    expect(validateAssetDef(asset(behaving)).ok).toBe(true);
    expect(behaviorOf(asset(behaving) as never)).toBe('proc:wall');
  });

  it('rejects unknown characters and colours, ragged rows and mixed forms', () => {
    const bad = (visual: object) =>
      validateAssetDef(asset({ kind: 'pixels', colors, ...visual })).ok;
    expect(bad({ rows: ['ab'] })).toBe(false);
    expect(bad({ rows: ['aa', 'a'] })).toBe(false);
    expect(bad({ rows: ['a'], frames: [['a']] })).toBe(false);
    expect(bad({ colors: { a: '#ff0000' }, rows: ['a'] })).toBe(false);
  });

  it('supplies named pictures to built-in art, reporting changes once', () => {
    const assets = [{ visual: { kind: 'pixels', colors, behavior: 'proc:wall', sets: { 'wall:0': ['a'] } } }];
    expect(setPictureOverrides(assets)).toBe(true);
    expect(setPictureOverrides(assets)).toBe(false);
    expect(pictureOverride('wall:0')?.get(0, 0)).toBe(paletteRgb('wood.mid'));
  });
});
