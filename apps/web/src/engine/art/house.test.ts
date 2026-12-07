import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import { GID } from '../starterMapData';
import { createWorldLayers } from '../layers';
import { parseTiledMap } from '../tiled';
import { generateStarterMap } from '../starterMapData';
import { WorldArt } from '../worldArt';
import { COTTAGE_DOOR, COTTAGE_EAVE, COTTAGE_H, COTTAGE_W, COTTAGE_ROOF, cottage, recede } from './house';

describe('cottage', () => {
  it('is deterministic, opaque palette art with a clear sky corner and a solid door', () => {
    const a = cottage(), b = cottage();
    expect([a.w, a.h]).toEqual([COTTAGE_W, COTTAGE_H]);
    expect(a.data).toEqual(b.data);
    const palette = new Set(
      Object.values(ART_PALETTE).flatMap((g) => Object.values(g)).map((hex) => parseInt(String(hex).slice(1), 16))
    );
    for (let y = 0; y < a.h; y++) {
      for (let x = 0; x < a.w; x++) {
        if (a.alphaAt(x, y) === 0) continue;
        expect(a.alphaAt(x, y)).toBe(255);
        expect(palette.has(a.get(x, y))).toBe(true);
      }
    }
    expect(a.alphaAt(0, 0)).toBe(0);
    expect(a.alphaAt(COTTAGE_DOOR.x + 16, COTTAGE_DOOR.y + 20)).toBe(255);
  });

  it('shares one receding axis, with rakes leaning in to a level ridge and a gable end over the side wall', () => {
    // about 23 degrees up to the right
    expect((Math.atan(recede(28) / 28) * 180) / Math.PI).toBeCloseTo(23.2, 1);
    const art = cottage();
    const { left, right, leftLean, rightLean, eaveY, ridgeY, back } = COTTAGE_ROOF;
    expect(leftLean).toBeGreaterThan(rightLean);
    const y = Math.round((eaveY + ridgeY) / 2);
    // open sky left of the left rake, roof right of it, and the gable end beyond the right rake
    expect(art.alphaAt(left + leftLean / 2 - 6, y)).toBe(0);
    expect(art.alphaAt(left + leftLean / 2 + 4, y)).toBe(255);
    expect(art.alphaAt(right + Math.round(rightLean / 2) + 8, y)).toBe(255);
    expect(back[0]).toBeLessThan(COTTAGE_W);
    expect(art.alphaAt(COTTAGE_W - 3, ridgeY)).toBe(0);
  });

  it('stands on its front left tile, spreading its eaves either side and sorting by its foot', () => {
    const map = parseTiledMap(generateStarterMap());
    const into = new Container();
    const world = new WorldArt(map, createWorldLayers(new Container()).groundDecorLayer, true);
    const sprite = world.tile('entities', GID.COTTAGE, 19, 11, into) as Sprite;
    expect(sprite.x).toBe(19 * 32 - COTTAGE_EAVE);
    expect(sprite.y).toBe(12 * 32 - COTTAGE_H);
    expect(sprite.zIndex).toBe(12 * 32);
  });
});
