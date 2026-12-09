import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import {
  computeCharacterLightTint,
  computeLampActivation,
  computeShadowStyle,
  sampleCanopySunbeams,
  sampleChimneySmoke,
  sampleCloudShadows,
  sampleEmbers,
  sampleLanternMoths,
  sampleMistWisps,
  sampleSunbeamMotes,
  sampleWaterReflections,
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

  it('switches lamps & windows off at midday, staggers them across dusk, and keeps them lit at night & indoors', () => {
    const day = evaluateDayNight('day');
    const twilight = evaluateDayNight('twilight');
    const night = evaluateDayNight('night');

    expect(computeLampActivation(day, 101, false, 1000)).toBe(0);
    expect(computeLampActivation(day, 202, false, 1000)).toBe(0);
    expect(computeLampActivation(day, 101, true, 1000)).toBe(1);
    expect(computeLampActivation(twilight, 101, false, 1000)).toBe(1);
    expect(computeLampActivation(night, 202, false, 1000)).toBe(1);

    // Mid-dusk transition should stagger activation across distinct seeds
    const midDusk = { ...day, warmLightBoost: 0.60 };
    const vals = Array.from({ length: 12 }, (_, i) => computeLampActivation(midDusk, i + 1, false, 1000));
    expect(vals.some((v) => v > 0.5)).toBe(true);
    expect(vals.some((v) => v < 0.5)).toBe(true);
  });

  it('reflects nearby warm lights and sky glints onto visible water tiles only', () => {
    const view = { x: 0, y: 0, w: 400, h: 300 };
    const waterTiles = [
      { x: 100, y: 120, seed: 1 },
      { x: 132, y: 120, seed: 2 },
      { x: 900, y: 120, seed: 3 }, // offscreen
    ];
    const lights = [{ x: 100, y: 100, radius: 96, color: '#ffc45c', intensity: 1.15 }];
    const night = evaluateDayNight('night');

    const refs = sampleWaterReflections(waterTiles, lights, night, view, 4000, false);
    expect(refs.length).toBeGreaterThanOrEqual(2);
    expect(refs.every((r) => r.x < 450 && r.color === '#ffc45c')).toBe(true);
    expect(sampleWaterReflections(waterTiles, lights, night, view, 4000, true)).toEqual([]);
  });

  it('drifts cloud shadows during daytime/golden and hides them at night or indoors', () => {
    const view = { x: 0, y: 0, w: 640, h: 360 };
    const day = evaluateDayNight('day');
    const night = evaluateDayNight('night');

    const cloudsA = sampleCloudShadows(day, 0, false, view, 1_000);
    const cloudsB = sampleCloudShadows(day, 0, false, view, 12_000);
    expect(cloudsA.length).toBeGreaterThan(0);
    expect(cloudsA).not.toEqual(cloudsB);
    expect(sampleCloudShadows(night, 0, false, view, 1_000)).toEqual([]);
    expect(sampleCloudShadows(day, 0, true, view, 1_000)).toEqual([]);
  });

  it('emits dawn/night/rain mist wisps that clear completely at bright midday', () => {
    const view = { x: 0, y: 0, w: 640, h: 360 };
    const anchors = [
      { x: 200, y: 180, seed: 11 },
      { x: 340, y: 220, seed: 22 },
    ];
    expect(sampleMistWisps(anchors, evaluateDayNight('dawn'), 0, false, view, 3000).length).toBe(2);
    expect(sampleMistWisps(anchors, evaluateDayNight('night'), 0, false, view, 3000).length).toBe(2);
    expect(sampleMistWisps(anchors, evaluateDayNight('day'), 0, false, view, 3000)).toEqual([]);
    expect(sampleMistWisps(anchors, evaluateDayNight('day'), 1, false, view, 3000).length).toBe(2);
  });

  it('emits rising downwind cottage chimney smoke puffs outdoors only', () => {
    const chimneys = [{ x: 400, y: 200, seed: 5 }];
    const night = evaluateDayNight('night');
    const puffs = sampleChimneySmoke(chimneys, night, false, false, 7000);
    expect(puffs.length).toBeGreaterThan(0);
    expect(puffs.every((p) => p.y < 200 && p.alpha > 0)).toBe(true);
    expect(sampleChimneySmoke(chimneys, night, false, true, 7000)).toEqual([]);
  });

  it('spawns golden dust motes inside active sunbeams and orbiting moths around lit lanterns', () => {
    const canopies: CanopyAnchor[] = Array.from({ length: 8 }, (_, i) => ({
      x: 100 + i * 50,
      y: 150,
      crownRx: 48,
      crownRy: 40,
      seed: i + 1,
    }));
    const beams = sampleCanopySunbeams(
      canopies,
      evaluateDayNight('golden').sun,
      { x: 0, y: 0, w: 640, h: 360 },
      2000,
      0.72,
      true
    );
    const motes = sampleSunbeamMotes(beams, 2000);
    expect(motes.length).toBeGreaterThan(0);

    const mothsLit = sampleLanternMoths([{ x: 300, y: 200, activation: 1, seed: 7 }], false, false, 3000);
    expect(mothsLit).toHaveLength(2);
    expect(sampleLanternMoths([{ x: 300, y: 200, activation: 0, seed: 7 }], false, false, 3000)).toEqual([]);
    expect(sampleLanternMoths([{ x: 300, y: 200, activation: 1, seed: 7 }], true, false, 3000)).toEqual([]);
  });

  it('tints characters warmer inside fire/lamp light pools and cooler in dark night shade', () => {
    const night = evaluateDayNight('night');
    const lights = [{ x: 200, y: 200, radius: 96, color: '#ffc45c', intensity: 1.15 }];
    const warmTint = computeCharacterLightTint(205, 200, lights, night, false);
    const shadeTint = computeCharacterLightTint(600, 600, lights, night, false);

    const warmR = (warmTint >> 16) & 255;
    const warmB = warmTint & 255;
    const shadeR = (shadeTint >> 16) & 255;
    const shadeB = shadeTint & 255;

    // Warm pool favors red/gold over blue; deep night shade favors cool blue over red
    expect(warmR).toBeGreaterThan(warmB);
    expect(shadeB).toBeGreaterThan(shadeR);
  });
});
