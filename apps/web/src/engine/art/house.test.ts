import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import { GID } from '../starterMapData';
import { createWorldLayers } from '../layers';
import { parseTiledMap } from '../tiled';
import { generateStarterMap } from '../starterMapData';
import { WorldArt } from '../worldArt';
import { COTTAGE_DOOR, COTTAGE_EAVE, COTTAGE_H, COTTAGE_W, cottage } from './house';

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
