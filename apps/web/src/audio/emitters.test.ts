import { describe, it, expect } from 'vitest';
import type { AssetDef, CatalogIndex } from '@lofi/shared';
import {
  emitterGain,
  emitterPan,
  variation,
  channelForEmitterKind,
  emitterSpecFromAsset,
  mapEmittersFromParsedMap,
  treeEmittersFromParsedMap,
  VARIATION_BOUNDS,
} from './emitters';

describe('audio/emitters', () => {
  // Acceptance criterion:
  // "gain is 1 at distance 0, 0 at/after radius, monotonic decreasing (tests)."
  describe('emitterGain', () => {
    it('returns 1 at distance 0 and <= 0, and 0 at or after radius', () => {
      expect(emitterGain(0, 200, 1.5)).toBe(1);
      expect(emitterGain(-5, 200, 1.5)).toBe(1);
      expect(emitterGain(200, 200, 1.5)).toBe(0);
      expect(emitterGain(250, 200, 1.5)).toBe(0);
      expect(emitterGain(100, 0, 1.5)).toBe(0);
      expect(emitterGain(100, -50, 1.5)).toBe(0);
    });

    it('is monotonic decreasing across [0, radius] for any positive falloff', () => {
      const radius = 240;
      for (const falloff of [0.5, 1, 1.5, 2.5]) {
        let prev = emitterGain(0, radius, falloff);
        expect(prev).toBe(1);

        for (let d = 12; d <= radius; d += 12) {
          const cur = emitterGain(d, radius, falloff);
          expect(cur).toBeLessThan(prev);
          expect(cur).toBeGreaterThanOrEqual(0);
          prev = cur;
        }
        expect(prev).toBe(0);
        expect(emitterGain(radius + 50, radius, falloff)).toBe(0);
      }
    });

    it('higher falloff attenuates faster at mid-distance', () => {
      const gentle = emitterGain(120, 240, 0.5);
      const steep = emitterGain(120, 240, 2.5);
      expect(steep).toBeLessThan(gentle);
    });
  });

  // Acceptance criterion:
  // "pan is negative for an emitter to the left, positive to the right, 0 centered, clamped."
  describe('emitterPan', () => {
    it('is negative for left, positive for right, 0 when centered, and clamped to [-maxPan, maxPan]', () => {
      const radius = 200;
      const maxPan = 0.6;

      // Centered
      expect(emitterPan(0, radius, maxPan)).toBe(0);

      // Emitter to the left (dx < 0) -> negative pan
      const leftMid = emitterPan(-100, radius, maxPan);
      expect(leftMid).toBeLessThan(0);
      expect(leftMid).toBeGreaterThan(-maxPan);

      // Emitter to the right (dx > 0) -> positive pan
      const rightMid = emitterPan(100, radius, maxPan);
      expect(rightMid).toBeGreaterThan(0);
      expect(rightMid).toBeLessThan(maxPan);
      expect(leftMid).toBe(-rightMid);

      // Clamped beyond radius
      expect(emitterPan(-200, radius, maxPan)).toBe(-maxPan);
      expect(emitterPan(-500, radius, maxPan)).toBe(-maxPan);
      expect(emitterPan(200, radius, maxPan)).toBe(maxPan);
      expect(emitterPan(500, radius, maxPan)).toBe(maxPan);

      // Edge cases
      expect(emitterPan(50, 0, maxPan)).toBe(0);
      expect(emitterPan(50, radius, 0)).toBe(0);
    });
  });

  // Acceptance criterion:
  // "variation is deterministic per seed and within bounds; two seeds differ."
  describe('variation', () => {
    it('is deterministic per seed, within bounds, and differs across seeds', () => {
      const a1 = variation('campfire_clearing');
      const a2 = variation('campfire_clearing');
      const b = variation('campfire_pub_fireplace');
      const num1 = variation(40);
      const num2 = variation(41);

      expect(a1).toEqual(a2);
      expect(num1).toEqual(variation(40));

      expect(a1.offset).toBeGreaterThanOrEqual(VARIATION_BOUNDS.offsetMin);
      expect(a1.offset).toBeLessThan(VARIATION_BOUNDS.offsetMax);
      expect(a1.pitch).toBeGreaterThanOrEqual(VARIATION_BOUNDS.pitchMin);
      expect(a1.pitch).toBeLessThanOrEqual(VARIATION_BOUNDS.pitchMax);

      expect(b.offset).toBeGreaterThanOrEqual(VARIATION_BOUNDS.offsetMin);
      expect(b.offset).toBeLessThan(VARIATION_BOUNDS.offsetMax);
      expect(b.pitch).toBeGreaterThanOrEqual(VARIATION_BOUNDS.pitchMin);
      expect(b.pitch).toBeLessThanOrEqual(VARIATION_BOUNDS.pitchMax);

      // Two distinct seeds differ
      expect(a1).not.toEqual(b);
      expect(a1.offset).not.toBe(b.offset);
      expect(a1.pitch).not.toBe(b.pitch);
      expect(num1).not.toEqual(num2);
    });
  });

  describe('mapEmittersFromParsedMap', () => {
    it('converts campfires and emitter objects to centered emitter specs', () => {
      const specs = mapEmittersFromParsedMap({
        tileWidth: 32,
        tileHeight: 32,
        campfires: [
          { id: 40, name: 'campfire_clearing', x: 64, y: 96 },
        ],
        emitters: [
          {
            id: 50,
            name: 'pub_chatter',
            x: 320,
            y: 160,
            width: 32,
            height: 32,
            kind: 'chatter',
            channel: 'npcs',
            src: 'pub_chatter',
            radius: 200,
            falloff: 2,
            volume: 0.75,
            pan: 0.4,
          },
        ],
      });

      expect(specs).toHaveLength(2);
      expect(specs[0]).toMatchObject({
        id: 'campfire_clearing',
        spec: {
          x: 80,
          y: 112,
          channel: 'environment',
          soundKey: 'campfire',
        },
      });
      expect(specs[1]).toMatchObject({
        id: 'pub_chatter',
        spec: {
          x: 336,
          y: 176,
          channel: 'npcs',
          soundKey: 'pub_chatter',
          radius: 200,
          falloff: 2,
          volume: 0.75,
          maxPan: 0.4,
        },
      });
    });

    it('routes crackle props to environment channel and resolves catalog emitter defaults', () => {
      expect(channelForEmitterKind('crackle')).toBe('environment');
      expect(channelForEmitterKind('walla')).toBe('npcs');
      expect(channelForEmitterKind('chatter')).toBe('npcs');
      expect(channelForEmitterKind('loop')).toBe('environment');

      const recordPlayerAsset: AssetDef = {
        schemaVersion: 1,
        id: 'record_player',
        name: 'Record Player',
        category: 'prop',
        visual: { kind: 'procedural', generator: 'recordPlayer' },
        baseY: 24,
        size: { w: 32, h: 32 },
        emitter: {
          kind: 'crackle',
          radius: 180,
          falloff: 1.5,
          volume: 0.65,
          pan: 0.5,
          variation: { offset: 0.4, pitch: 0.03 },
          src: '/assets/audio/vinyl.ogg',
        },
      };

      const catalog: CatalogIndex = {
        assets: [recordPlayerAsset],
        biomes: [],
        achievements: [],
        diagnostics: [],
      };

      const direct = emitterSpecFromAsset(recordPlayerAsset, { x: 100, y: 200 });
      expect(direct).toMatchObject({
        x: 100,
        y: 200,
        channel: 'environment',
        kind: 'crackle',
        src: '/assets/audio/vinyl.ogg',
        assetId: 'record_player',
        radius: 180,
        volume: 0.65,
        maxPan: 0.5,
        variationBounds: { maxOffset: 0.4, maxPitch: 0.03 },
      });

      const fromMap = mapEmittersFromParsedMap(
        {
          tileWidth: 32,
          tileHeight: 32,
          props: [
            {
              id: 77,
              name: 'cabin_turntable',
              x: 64,
              y: 96,
              assetId: 'record_player',
            },
          ],
        },
        catalog
      );

      expect(fromMap).toHaveLength(1);
      expect(fromMap[0]).toMatchObject({
        id: 'cabin_turntable',
        spec: {
          x: 80,
          y: 112,
          channel: 'environment',
          kind: 'crackle',
          src: '/assets/audio/vinyl.ogg',
          assetId: 'record_player',
        },
      });
    });
  });
});

describe('campfire and tree sounds', () => {
  it('gives map campfires a crackle', () => {
    const [fire] = mapEmittersFromParsedMap({
      campfires: [{ id: 1, name: 'fire', x: 0, y: 0 }],
    });
    expect(fire.spec.kind).toBe('crackle');
    expect(fire.spec.channel).toBe('environment');
  });

  it('shares one rustle source per cluster of trees', () => {
    const width = 16;
    const entities = new Array(width * 8).fill(0);
    entities[0] = 9;
    entities[2] = 9;
    entities[12] = 9;
    const trees = treeEmittersFromParsedMap({ width, entities });

    expect(trees).toHaveLength(2);
    expect(trees[0].spec).toMatchObject({ kind: 'rustle', channel: 'environment', x: 48, y: 16 });
    expect(trees[0].spec.volume!).toBeGreaterThan(trees[1].spec.volume!);
  });

  it('adds no tree sound to a map without trees', () => {
    expect(treeEmittersFromParsedMap({ width: 2, entities: [0, 0] })).toEqual([]);
  });
});
