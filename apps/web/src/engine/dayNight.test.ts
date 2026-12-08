import { describe, expect, it } from 'vitest';
import {
  DAY_CYCLE_DURATION_MS,
  PHASE_PROGRESS,
  TIME_OF_DAY_ORDER,
  composeLighting,
  evaluateDayNight,
  getDayProgress,
  isTimeOfDaySetting,
  nextTimeOfDaySetting,
  phaseForProgress,
} from './dayNight';

describe('dayNight lighting model', () => {
  it('advances deterministically from wall-clock Date.now() and wraps cleanly', () => {
    expect(getDayProgress('auto', 0)).toBe(0);
    expect(getDayProgress('auto', DAY_CYCLE_DURATION_MS / 2)).toBeCloseTo(0.5);
    expect(getDayProgress('auto', DAY_CYCLE_DURATION_MS)).toBeCloseTo(0);
    expect(getDayProgress('auto', DAY_CYCLE_DURATION_MS * 3.25)).toBeCloseTo(0.25);
  });

  it('locks to the exact phase progress when manually overridden', () => {
    for (const phase of ['dawn', 'day', 'golden', 'twilight', 'night'] as const) {
      const state = evaluateDayNight(phase, 123_456);
      expect(state.phase).toBe(phase);
      expect(state.progress).toBe(PHASE_PROGRESS[phase]);
    }
  });

  it('cycles smoothly across all five phases with readable twilight-indigo night and brighter warm lights', () => {
    const day = evaluateDayNight('day');
    const golden = evaluateDayNight('golden');
    const twilight = evaluateDayNight('twilight');
    const night = evaluateDayNight('night');

    // Day is bright & neutral
    expect(day.ambientRgb[0]).toBeGreaterThanOrEqual(250);
    expect(day.ambientRgb[1]).toBeGreaterThanOrEqual(250);

    // Golden hour shifts warm (more red than blue)
    expect(golden.ambientRgb[0]).toBeGreaterThan(golden.ambientRgb[2] + 50);

    // Twilight and night shift cool indigo (more blue than red) while staying readable (>100)
    expect(twilight.ambientRgb[2]).toBeGreaterThan(twilight.ambientRgb[0] + 40);
    expect(night.ambientRgb[2]).toBeGreaterThan(night.ambientRgb[0] + 50);
    expect(night.ambientRgb[0]).toBeGreaterThanOrEqual(100);

    // Warm lights brighten progressively from day -> golden -> twilight -> night
    expect(day.warmLightBoost).toBeLessThan(golden.warmLightBoost);
    expect(golden.warmLightBoost).toBeLessThan(twilight.warmLightBoost);
    expect(twilight.warmLightBoost).toBeLessThan(night.warmLightBoost);
  });

  it('wraps smoothly across midnight between night (0.88) and dawn (0.08)', () => {
    const midnight = evaluateDayNight('auto', DAY_CYCLE_DURATION_MS * 0.98);
    const night = evaluateDayNight('night');
    const dawn = evaluateDayNight('dawn');
    expect(midnight.ambientRgb[0]).toBeGreaterThan(night.ambientRgb[0]);
    expect(midnight.ambientRgb[0]).toBeLessThan(dawn.ambientRgb[0]);
    expect(phaseForProgress(0.96)).toBe('night');
    expect(phaseForProgress(0.02)).toBe('dawn');
  });

  it('composes biome, rain darkness, and warm sheltered cabin interiors', () => {
    const night = evaluateDayNight('night');
    const forestNight = composeLighting({ dayNight: night, biome: 'forest', weatherDarkness: 0, isInterior: false });
    const lakeNight = composeLighting({ dayNight: night, biome: 'lake', weatherDarkness: 1, isInterior: false });
    const cabinNight = composeLighting({ dayNight: night, biome: 'forest', weatherDarkness: 0, isInterior: true });

    // Rainy lake is cooler/darker and boosts warm firelight
    expect(lakeNight.ambientRgb[0]).toBeLessThan(forestNight.ambientRgb[0]);
    expect(lakeNight.warmLightBoost).toBeGreaterThan(forestNight.warmLightBoost);

    // Cabin interior stays warmer and brighter than outdoor night
    expect(cabinNight.ambientRgb[0]).toBeGreaterThan(forestNight.ambientRgb[0] + 60);
    expect(cabinNight.ambientRgb[0]).toBeGreaterThan(cabinNight.ambientRgb[2]);
  });

  it('validates and cycles TimeOfDaySetting in order', () => {
    expect(isTimeOfDaySetting('auto')).toBe(true);
    expect(isTimeOfDaySetting('golden')).toBe(true);
    expect(isTimeOfDaySetting('midnight')).toBe(false);

    let cur = TIME_OF_DAY_ORDER[0]!;
    for (let i = 1; i < TIME_OF_DAY_ORDER.length; i++) {
      cur = nextTimeOfDaySetting(cur);
      expect(cur).toBe(TIME_OF_DAY_ORDER[i]);
    }
    expect(nextTimeOfDaySetting(cur)).toBe('auto');
  });

  it('sweeps a real sun arc from Dawn (rightward shadow) -> Day (shorter) -> Golden (leftward shadow) -> Night (below horizon)', () => {
    const dawn = evaluateDayNight('dawn').sun;
    const day = evaluateDayNight('day').sun;
    const golden = evaluateDayNight('golden').sun;
    const night = evaluateDayNight('night').sun;

    expect(dawn.aboveHorizon).toBe(true);
    expect(dawn.shadowDirX).toBeGreaterThan(0.5); // low east sun casts shadow rightward
    expect(dawn.shadowLength).toBeGreaterThan(day.shadowLength);

    expect(day.aboveHorizon).toBe(true);
    expect(day.shadowLength).toBeLessThan(golden.shadowLength);

    expect(golden.aboveHorizon).toBe(true);
    expect(golden.shadowDirX).toBeLessThan(-0.5); // low west sun casts shadow leftward
    expect(Math.sign(golden.beamRotation)).toBe(1); // matches leftward down-slant
    expect(Math.sign(dawn.beamRotation)).toBe(-1); // matches rightward down-slant

    expect(night.aboveHorizon).toBe(false);
    expect(night.shadowStrength).toBe(0);
  });
});
