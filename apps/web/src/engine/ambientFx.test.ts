import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import {
  computeShadowStyle,
  sampleCanopySunbeams,
  sampleEmbers,
  type CanopyAnchor,
} from './ambientFx';
import { evaluateDayNight } from './dayNight';

describe('ambientFx (canopy sunbeams, embers & contact shadow style)', () => {
  it('emits rising palette-colored embers above fire sources that drift downwind over wall-clock time', () => {
    const src = [{ x: 300, y: 400, intensity: 1 }];
    const embersA = sampleEmbers(src, 5_000);
    const embersB = sampleEmbers(src, 5_600);

    expect(embersA.length).toBeGreaterThan(0);
    expect(embersA).not.toEqual(embersB);

    const allowed = new Set<string>([
      ART_PALETTE.light.inner,
      ART_PALETTE.light.outer,
      ART_PALETTE.light.ember,
    ]);
    for (const e of embersA) {
      expect(e.y).toBeLessThan(400);
      expect(allowed.has(e.color)).toBe(true);
      expect(e.alpha).toBeGreaterThan(0);
      expect(e.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('anchors sunbeams to real tree canopies along the exact sun rotation and hides them at night', () => {
    const canopies: CanopyAnchor[] = Array.from({ length: 12 }, (_, i) => ({
      x: 100 + i * 45,
      y: 160,
      crownRx: 48,
      crownRy: 42,
      seed: i + 1,
    }));
    const view = { x: 0, y: 0, w: 640, h: 360 };

    const dawnSun = evaluateDayNight('dawn').sun;
    const goldenSun = evaluateDayNight('golden').sun;
    const nightSun = evaluateDayNight('night').sun;

    expect(sampleCanopySunbeams(canopies, nightSun, view, 1000, 1, false)).toEqual([]);
    expect(sampleCanopySunbeams([], goldenSun, view, 1000, 1, true)).toEqual([]);

    const dawnBeams = sampleCanopySunbeams(canopies, dawnSun, view, 1000, 0.5, false);
    const goldenBeams = sampleCanopySunbeams(canopies, goldenSun, view, 1000, 0.72, true);

    expect(dawnBeams.length).toBeGreaterThan(0);
    expect(goldenBeams.length).toBeGreaterThan(0);
    expect(dawnBeams[0]!.rotation).toBe(dawnSun.beamRotation);
    expect(goldenBeams[0]!.rotation).toBe(goldenSun.beamRotation);
    expect(goldenBeams[0]!.color).toBe(ART_PALETTE.light.inner);
  });

  it('softens contact shadows at night, in rain, and indoors', () => {
    const day = computeShadowStyle(evaluateDayNight('day'), 0, false);
    const night = computeShadowStyle(evaluateDayNight('night'), 0, false);
    const rainyDay = computeShadowStyle(evaluateDayNight('day'), 1, false);
    const cabin = computeShadowStyle(evaluateDayNight('golden'), 0, true);

    expect(night.alpha).toBeLessThan(day.alpha);
    expect(rainyDay.alpha).toBeLessThan(day.alpha);
    expect(cabin.alpha).toBe(0.72);
  });
});
