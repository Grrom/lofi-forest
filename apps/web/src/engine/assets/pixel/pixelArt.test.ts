import { describe, it, expect } from 'vitest';
import {
  ART_PALETTE,
  CHAR_HEIGHT_PX,
  CHAR_WIDTH_PX,
  HAT_IDS,
  TILE_SIZE,
} from '@lofi/shared';
import { PixelCanvas, rectMask } from './canvas';
import { TILE_PAINTERS } from './tiles';
import { EMOTE_PAINTERS, ICON_PAINTERS, zzzGlyph } from './icons';
import { SHIRTS, paintBase, paintHat, paintShirt, resolveShirtId, type ShirtId } from './character';
import { ANIMATIONS, poseFrame } from './poses';
import type { Facing, PlayerAction } from '@lofi/shared';

const PALETTE_COLORS = new Set<string>(
  Object.values(ART_PALETTE).flatMap((ramp): string[] => Object.values(ramp))
);
const FACINGS: Facing[] = ['down', 'up', 'left', 'right'];
const ACTIONS = Object.keys(ANIMATIONS) as PlayerAction[];

function everySprite(): Array<[string, PixelCanvas]> {
  const sprites: Array<[string, PixelCanvas]> = [['zzz_glyph', zzzGlyph()]];
  for (const [key, paint] of Object.entries({ ...TILE_PAINTERS, ...EMOTE_PAINTERS, ...ICON_PAINTERS })) {
    sprites.push([key, paint()]);
  }
  for (const facing of FACINGS) {
    for (const id of HAT_IDS) sprites.push([`hat ${id} ${facing}`, paintHat(id, facing)]);
    for (const action of ACTIONS) {
      ANIMATIONS[action].frames.forEach((_, frame) => {
        sprites.push([`base ${facing} ${action} ${frame}`, paintBase(facing, action, frame)]);
        for (const shirt of Object.keys(SHIRTS) as ShirtId[]) {
          sprites.push([`${shirt} ${facing} ${action} ${frame}`, paintShirt(shirt, facing, action, frame)]);
        }
      });
    }
  }
  return sprites;
}

describe('procedural pixel art', () => {
  it('uses only palette colors on every sprite and tile', () => {
    const offenders = new Set<string>();
    for (const [name, canvas] of everySprite()) {
      for (const color of canvas.pixels) {
        if (color !== null && !PALETTE_COLORS.has(color)) offenders.add(`${name}: ${color}`);
      }
    }
    expect([...offenders]).toEqual([]);
  });

  it('writes only fully opaque or empty pixels', () => {
    const rgba = paintBase('down', 'idle', 0).toRGBA();
    const alphas = new Set(rgba.filter((_, i) => i % 4 === 3));
    expect([...alphas].sort()).toEqual([0, 255]);
  });

  it('keeps one pixel grid: 32×32 tiles, 32×48 characters, 16×16 icons', () => {
    for (const [key, paint] of Object.entries(TILE_PAINTERS)) {
      const c = paint();
      expect([key, c.width, c.height]).toEqual([key, TILE_SIZE, key === 'tree_trunk' ? 64 : TILE_SIZE]);
    }
    for (const c of [paintBase('left', 'walk', 1), paintShirt('rust', 'up', 'sit', 0), paintHat('cap')]) {
      expect([c.width, c.height]).toEqual([CHAR_WIDTH_PX, CHAR_HEIGHT_PX]);
    }
    for (const paint of Object.values(EMOTE_PAINTERS)) {
      expect([paint().width, paint().height]).toEqual([16, 16]);
    }
  });

  it('lights shapes from the top left', () => {
    const c = new PixelCanvas(12, 12);
    c.shade(rectMask(2, 2, 8, 8), { light: '#000001', base: '#000002', dark: '#000003' });
    expect(c.get(2, 2)).toBe('#000001');
    expect(c.get(5, 5)).toBe('#000002');
    expect(c.get(9, 9)).toBe('#000003');
  });

  it('plays poses at 6-12 FPS on wall-clock time', () => {
    for (const action of ACTIONS) {
      const { fps, frames } = ANIMATIONS[action];
      expect(fps).toBeGreaterThanOrEqual(6);
      expect(fps).toBeLessThanOrEqual(12);
      expect(poseFrame(action, 0)).toBe(0);
      expect(poseFrame(action, (frames.length * 1000) / fps)).toBe(0);
    }
    expect(poseFrame('walk', 130)).toBe(1);
  });

  it('maps wardrobe colors, old and new, onto palette shirts', () => {
    expect(resolveShirtId(ART_PALETTE.swatch.sage)).toBe('sage');
    expect(resolveShirtId('#c2410c')).toBe('rust');
    expect(resolveShirtId('#ffffff')).toBe('default');
    expect(resolveShirtId(undefined)).toBe('default');
  });
});
