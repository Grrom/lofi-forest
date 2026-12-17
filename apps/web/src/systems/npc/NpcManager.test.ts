import { describe, expect, it } from 'vitest';
import { Container } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';
import { evaluateDayNight } from '../../engine/dayNight';
import { generateStarterMap } from '../../engine/starterMapData';
import { parseTiledMap } from '../../engine/tiled';
import { renderButterflyPixels } from '../../entities/ButterflyNpc';
import { renderFireflyPixels } from '../../entities/FireflyNpc';
import { renderFishPixels } from '../../entities/FishNpc';
import { NpcManager } from './NpcManager';

const PALETTE_SET = new Set(
  Object.values(ART_PALETTE).flatMap((ramp) =>
    Object.values(ramp).map((hex) => parseInt(hex.slice(1), 16))
  )
);

function expectOpaquePaletteArt(pix: { w: number; h: number; data: Uint8Array; alphaAt(x: number, y: number): number }) {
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

describe('NPC pixel art & NpcManager (Fireflies, Butterflies, Fish, Frogs and Snails)', () => {
  it('draws 100% opaque, palette-only pixels for fireflies (both sizes and wing frames)', () => {
    for (const size of ['small', 'large'] as const) {
      for (const frame of [0, 1] as const) {
        for (const bright of [false, true]) {
          expectOpaquePaletteArt(renderFireflyPixels(size, frame, bright));
        }
      }
    }
  });

  it('draws 100% opaque, palette-only pixels for butterflies (all species, wing poses & facings)', () => {
    for (const species of ['monarch', 'cream', 'azure', 'berry'] as const) {
      for (const wingPose of [0, 1, 2] as const) {
        for (const facing of ['left', 'right'] as const) {
          expectOpaquePaletteArt(renderButterflyPixels(species, wingPose, facing));
        }
      }
    }
  });

  it('draws 100% opaque, palette-only pixels for fish (all species, 8 octants & 3 tail poses)', () => {
    for (const species of ['trout', 'minnow', 'koi'] as const) {
      for (const octant of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
        for (const tailFrame of [0, 1, 2] as const) {
          expectOpaquePaletteArt(renderFishPixels(species, octant, tailFrame));
        }
      }
    }
  });

  it('manages fireflies & butterflies in entityLayer and fish in waterContainer, swaps day/night, and cleans up on destroy', () => {
    const entityLayer = new Container();
    const waterContainer = new Container();
    const map = parseTiledMap(generateStarterMap());
    const mgr = new NpcManager(entityLayer, map, {
      isInterior: false,
      nowMs: 1000,
      waterContainer,
      seed: 5,
    });
    // nothing is placed up front: the first tick brings out whatever the day and weather allow
    mgr.update({ nowMs: 1000, dayNight: evaluateDayNight('day'), isRaining: false, isInterior: false, players: [] });
    mgr.update({ nowMs: 1100, dayNight: evaluateDayNight('night'), isRaining: false, isInterior: false, players: [] });

    expect(mgr.fireflies.length).toBeGreaterThan(0);
    expect(mgr.butterflies.length).toBeGreaterThan(0);
    expect(mgr.fishes.length).toBeGreaterThan(0);
    expect(entityLayer.children.length).toBe(
      mgr.fireflies.length + mgr.butterflies.length + mgr.frogs.length + mgr.snails.length +
        // each bird has a shadow; with no overhead layer given, the owl shares this one too
        mgr.birds.length * 2 + mgr.ducks.length + mgr.owls.length
    );
    expect(waterContainer.children.length).toBe(mgr.fishes.length);

    // Daytime -> fireflies sit unlit (still there, just no glow & no lights); butterflies & fish active
    let dayLights: ReturnType<NpcManager['update']> = [];
    for (let i = 0; i <= 25; i++) {
      dayLights = mgr.update({
        nowMs: 1000 + i * 100,
        dayNight: evaluateDayNight('day'),
        isRaining: false,
        isInterior: false,
        players: [],
      });
    }
    expect(dayLights).toEqual([]);
    expect(mgr.fireflies.every((f) => f.sprite.visible && f.sprite.alpha === 1 && f.state.glow === 0)).toBe(true);
    expect(mgr.butterflies[0]!.sprite.visible).toBe(true);
    expect(mgr.fishes[0]!.container.visible).toBe(true);

    // Night -> fireflies glowing & emitting transient lights; butterflies roosting on flowers (never vanishing); fish still swimming underwater
    let nightLights: ReturnType<NpcManager['update']> = [];
    for (let i = 1; i <= 30; i++) {
      nightLights = mgr.update({
        nowMs: 4000 + i * 100,
        dayNight: evaluateDayNight('night'),
        isRaining: false,
        isInterior: false,
        players: [],
      });
    }
    expect(nightLights.length).toBeGreaterThan(0);
    expect(mgr.fireflies[0]!.sprite.visible).toBe(true);
    expect(mgr.butterflies.every((b) => b.sprite.visible && b.sprite.alpha === 1)).toBe(true);
    expect(mgr.butterflies.every((b) => b.state.state === 'resting' || b.state.state === 'flowerHop')).toBe(true);
    expect(mgr.fishes[0]!.container.visible).toBe(true);

    mgr.destroy();
    expect(entityLayer.children.length).toBe(0);
    expect(waterContainer.children.length).toBe(0);
    expect(mgr.fireflies.length).toBe(0);
    expect(mgr.butterflies.length).toBe(0);
    expect(mgr.fishes.length).toBe(0);
  });
});
