import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import { renderFireflyPixels } from '../../entities/FireflyNpc';
import { NpcManager } from './NpcManager';

const PALETTE_SET = new Set(
  Object.values(ART_PALETTE).flatMap((ramp) =>
    Object.values(ramp).map((hex) => parseInt(hex.slice(1), 16))
  )
);

describe('FireflyNpc pixel art & NpcManager', () => {
  it('draws 100% opaque, palette-only pixels for both sizes and wing frames', () => {
    for (const size of ['small', 'large'] as const) {
      for (const frame of [0, 1] as const) {
        for (const bright of [false, true]) {
          const pix = renderFireflyPixels(size, frame, bright);
          let solid = 0;
          for (let y = 0; y < pix.h; y++) {
            for (let x = 0; x < pix.w; x++) {
              const a = pix.alphaAt(x, y);
              expect([0, 255]).toContain(a);
              if (a === 255) {
                solid++;
                const o = (y * pix.w + x) * 4;
                const rgb = (pix.data[o]! << 16) | (pix.data[o + 1]! << 8) | pix.data[o + 2]!;
                expect(PALETTE_SET.has(rgb)).toBe(true);
              }
            }
          }
          expect(solid).toBeGreaterThan(0);
        }
      }
    }
  });

  it('adds firefly sprites to entityLayer with Y-sorted footY, emits lights at night, and cleans up on destroy', () => {
    const entityLayer = new Container();
    const map = parseTiledMap(generateStarterMap());
    const mgr = new NpcManager(entityLayer, map, { isInterior: false, nowMs: 1000 });

    expect(mgr.fireflies.length).toBeGreaterThan(0);
    expect(entityLayer.children.length).toBe(mgr.fireflies.length);

    // Daytime -> hidden, no lights
    const dayLights = mgr.update({
      nowMs: 1000,
      dayNight: evaluateDayNight('day'),
      isRaining: false,
      isInterior: false,
      players: [],
    });
    expect(dayLights).toEqual([]);
    expect(mgr.fireflies.every((f) => !f.sprite.visible)).toBe(true);

    // Night -> visible, Y-sorted by footY, emitting transient lights
    let nightLights: ReturnType<NpcManager['update']> = [];
    for (let i = 1; i <= 30; i++) {
      nightLights = mgr.update({
        nowMs: 1000 + i * 100,
        dayNight: evaluateDayNight('night'),
        isRaining: false,
        isInterior: false,
        players: [],
      });
    }
    expect(nightLights.length).toBeGreaterThan(0);
    const first = mgr.fireflies[0]!;
    expect(first.sprite.visible).toBe(true);
    expect((first.sprite as any).footY).toBe(Math.round(first.state.y));
    expect(first.sprite.zIndex).toBe(Math.round(first.state.y));

    mgr.destroy();
    expect(entityLayer.children.length).toBe(0);
    expect(mgr.fireflies.length).toBe(0);
  });
});
