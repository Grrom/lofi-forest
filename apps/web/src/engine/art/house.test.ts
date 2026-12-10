import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { ART_PALETTE, validateAssetDef } from '@lofi/shared';
import { GID, generateStarterMap } from '../starterMapData';
import { createWorldLayers } from '../layers';
import { parseTiledMap } from '../tiled';
import { WorldArt } from '../worldArt';
import {
  COTTAGE_CHIMNEY,
  COTTAGE_DOOR,
  COTTAGE_EAVE,
  COTTAGE_H,
  COTTAGE_ROOF,
  COTTAGE_W,
  COTTAGE_WINDOWS,
  WALL_L,
  WALL_R,
  cottage,
} from './house';

describe('cottage', () => {
  it('is deterministic, opaque palette art in both lit and daytime variants with a clear sky corner and solid door', () => {
    const a = cottage(true);
    const b = cottage(true);
    const day = cottage(false);
    expect([a.w, a.h]).toEqual([COTTAGE_W, COTTAGE_H]);
    expect(a.data).toEqual(b.data);
    expect(a.data).not.toEqual(day.data);

    const palette = new Set(
      Object.values(ART_PALETTE)
        .flatMap((g) => Object.values(g))
        .map((hex) => parseInt(String(hex).slice(1), 16))
    );
    for (const pic of [a, day]) {
      for (let y = 0; y < pic.h; y++) {
        for (let x = 0; x < pic.w; x++) {
          if (pic.alphaAt(x, y) === 0) continue;
          expect(pic.alphaAt(x, y)).toBe(255);
          expect(palette.has(pic.get(x, y))).toBe(true);
        }
      }
    }
    expect(a.alphaAt(0, 0)).toBe(0);
    expect(a.alphaAt(COTTAGE_DOOR.x + 16, COTTAGE_DOOR.y + 20)).toBe(255);
  });

  it('has a grand slate hip roof with stepped left rake, wrap-around right hip over a receding side wall, and right hanging lantern', () => {
    const art = cottage();
    const { left, right, ridgeL, ridgeR, eaveY, ridgeY, hipCornerY, hipFoot, hipRise } = COTTAGE_ROOF;
    // The roof is the grand bulk of the cabin
    expect(eaveY - ridgeY).toBeGreaterThan((COTTAGE_H - eaveY) * 1.1);
    expect(ridgeL).toBeGreaterThan(left);
    expect(hipFoot).toBeLessThan(COTTAGE_W);

    const y = Math.round((eaveY + ridgeY) / 2);
    const t = (y - ridgeY) / (eaveY - ridgeY);
    // Open sky outside the stepped left rake at mid slope, solid roof just inside it
    const edge = Math.round(ridgeL + (left - ridgeL) * t);
    expect(art.alphaAt(edge - 10, y)).toBe(0);
    expect(art.alphaAt(edge + 10, y)).toBe(255);

    // The wrap-around right hip slope runs past the front slope's right hip spine, with clear sky beyond its far edge
    expect(art.alphaAt(Math.round(ridgeR + (right - ridgeR) * t) + 12, y)).toBe(255);
    const farEdge = Math.round(157 + ((y - (ridgeY + 5)) * (hipFoot - 157)) / (hipCornerY - hipRise - (ridgeY + 5)));
    expect(art.alphaAt(Math.min(COTTAGE_W - 1, farEdge + 8), y)).toBe(0);

    // Symmetrical 5-tile front wall grounded flush along bottom, plus receding 3/4 right side wall and hanging lantern post
    for (const wy of [eaveY + 28, 170]) {
      expect(art.alphaAt(COTTAGE_EAVE + 4, wy)).toBe(255);
      expect(art.alphaAt(COTTAGE_EAVE - 6, wy)).toBe(0);
      // Receding 3/4 right side wall beyond WALL_R
      expect(art.alphaAt(WALL_R + 12, wy)).toBe(255);
    }
    // Hanging lantern & gallows post at the right
    expect(art.alphaAt(210, 150)).toBe(255);
    expect(art.alphaAt(224, 165)).toBe(255);

    // Front wall foundation & steps sit flush on the bottom row
    for (let x = WALL_L; x <= WALL_R; x++) {
      expect(art.alphaAt(x, COTTAGE_H - 1)).toBe(255);
    }
  });

  it('puts its 3/4 chimney above the ridge, an arched dormer on the roof, and two symmetrical wall windows flanking the porch', () => {
    const art = cottage();
    expect(COTTAGE_CHIMNEY.y).toBeLessThan(COTTAGE_ROOF.ridgeY);
    expect(art.alphaAt(COTTAGE_CHIMNEY.x, COTTAGE_ROOF.ridgeY - 10)).toBe(255);
    expect(COTTAGE_WINDOWS).toHaveLength(3);
    const [leftWin, rightWin, dormer] = COTTAGE_WINDOWS;
    const doorCx = COTTAGE_DOOR.x + COTTAGE_DOOR.w / 2;
    expect(doorCx - (leftWin!.x + leftWin!.w / 2)).toBe(rightWin!.x + rightWin!.w / 2 - doorCx);
    for (const win of [leftWin!, rightWin!]) {
      expect(win.y).toBeGreaterThan(COTTAGE_ROOF.eaveY);
      expect(win.x + win.w <= COTTAGE_DOOR.x - 8 || win.x >= COTTAGE_DOOR.x + COTTAGE_DOOR.w + 8).toBe(true);
      expect(win.x).toBeGreaterThanOrEqual(COTTAGE_EAVE);
    }
    expect(dormer!.y + dormer!.h).toBeLessThan(COTTAGE_ROOF.eaveY);
    expect(dormer!.y).toBeGreaterThan(COTTAGE_ROOF.ridgeY);
    expect(art.alphaAt(dormer!.x + 6, dormer!.y + 6)).toBe(255);
  });

  it('matches its baked prop/cottage/asset.json definition and stands on its front-left footprint tile', () => {
    const def = JSON.parse(
      readFileSync(resolve(__dirname, '../../../public/assets/defs/prop/cottage/asset.json'), 'utf-8')
    );
    expect(validateAssetDef(def).ok).toBe(true);
    expect(def.size).toEqual({ w: COTTAGE_W, h: COTTAGE_H });
    expect(def.baseY).toBe(COTTAGE_H);
    expect(def.lights).toHaveLength(5);

    const map = parseTiledMap(generateStarterMap());
    const into = new Container();
    const world = new WorldArt(map, createWorldLayers(new Container()).groundDecorLayer, true);
    const sprite = world.tile('entities', GID.COTTAGE, 19, 11, into) as Sprite;
    expect(sprite.x).toBe(19 * 32 - COTTAGE_EAVE);
    expect(sprite.y).toBe(12 * 32 - COTTAGE_H);
    expect(sprite.zIndex).toBe(12 * 32);
  });
});
