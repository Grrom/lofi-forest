import { describe, it, expect } from 'vitest';
import {
  DRY_TIMES,
  SOAK_FILL_SEC,
  WetnessModel,
  dryingSeconds,
  fireVitality,
  groundWetness,
  puddleCoverage,
  puddleSize,
  soakRate,
} from './wetness';

/** Run the model for `seconds` at a steady rain intensity, in 0.5 s steps; returns the clock afterwards. */
function run(m: WetnessModel, seconds: number, intensity: number, t0: number): number {
  let t = t0;
  for (let s = 0; s < seconds; s += 0.5) {
    t += 500;
    m.step(t, intensity);
  }
  return t;
}

describe('wetness model', () => {
  it('soaks faster in harder rain, and only while it rains', () => {
    expect(soakRate(0)).toBe(0);
    expect(soakRate(0.3)).toBeLessThan(soakRate(0.65));
    expect(soakRate(0.65)).toBeLessThan(soakRate(1));
    expect(soakRate(1)).toBeCloseTo(1 / SOAK_FILL_SEC, 9);

    const drizzle = new WetnessModel(), downpour = new WetnessModel();
    drizzle.step(0, 0.3);
    downpour.step(0, 1);
    run(drizzle, 120, 0.3, 0);
    run(downpour, 120, 1, 0);
    expect(drizzle.soak).toBeGreaterThan(0);
    expect(downpour.soak).toBeGreaterThan(drizzle.soak * 3);
    expect(downpour.soak).toBeLessThanOrEqual(1);
  });

  it('is the same however the time is sliced (wall clock, not frames)', () => {
    const a = new WetnessModel(), b = new WetnessModel();
    a.step(0, 1);
    b.step(0, 1);
    run(a, 60, 1, 0);
    // one big gap of the same length
    b.step(60_000, 1);
    expect(b.soak).toBeCloseTo(a.soak, 6);
    // and drying
    a.reset(0.8);
    b.reset(0.8);
    a.step(0, 0);
    b.step(0, 0);
    run(a, 90, 0, 0);
    b.step(90_000, 0);
    expect(b.soak).toBeCloseTo(a.soak, 6);
  });

  it('dries on different timescales depending on how much it soaked: a shower in about a minute, a long downpour in minutes', () => {
    expect(dryingSeconds(0)).toBe(0);
    expect(dryingSeconds(0.25)).toBeCloseTo(60, 6);
    expect(dryingSeconds(0.6)).toBeCloseTo(180, 6);
    expect(dryingSeconds(1)).toBeCloseTo(420, 6);
    expect(DRY_TIMES[DRY_TIMES.length - 1]![1]).toBeGreaterThan(DRY_TIMES[1]![1] * 5);

    for (const start of [0.25, 0.6, 1]) {
      const m = new WetnessModel();
      m.reset(start);
      m.step(0, 0);
      const expected = dryingSeconds(start);
      // not dry a bit before its drying time, dry a bit after it
      run(m, expected * 0.9, 0, 0);
      expect(m.soak).toBeGreaterThan(0);
      const t = run(m, expected * 0.2, 0, expected * 0.9 * 1000);
      expect(m.soak).toBe(0);
      expect(t).toBeGreaterThan(0);
    }
  });

  it('puddles form once the ground is wet and linger while it is soaked, low spots first', () => {
    expect(puddleCoverage(0.1)).toBe(0);
    expect(puddleCoverage(0.2)).toBe(0);
    expect(puddleCoverage(0.8)).toBe(1);
    expect(puddleCoverage(0.5)).toBeGreaterThan(puddleCoverage(0.3));
    // a low spot (threshold near 0) holds water before a shallow one (threshold near 1)
    expect(puddleSize(0.3, 0.05)).toBeGreaterThan(puddleSize(0.3, 0.9));
    expect(puddleSize(0, 0.5)).toBe(0);
    expect(puddleSize(1, 1)).toBe(1);
    // surfaces darken in the first rain, well before any puddle
    expect(groundWetness(0)).toBe(0);
    expect(groundWetness(0.2)).toBeGreaterThan(0.5);
    expect(groundWetness(0.5)).toBe(1);
  });

  it('a campfire burns in the damp, gutters as the ground soaks, and drowns once it is soaked through', () => {
    expect(fireVitality(0)).toBe(1);
    expect(fireVitality(0.1)).toBe(1);
    expect(fireVitality(0.22)).toBeGreaterThan(0);
    expect(fireVitality(0.22)).toBeLessThan(1);
    expect(fireVitality(0.35)).toBe(0);
    expect(fireVitality(1)).toBe(0);
    // it relights by itself as the ground dries: after a long downpour, the time to relight is a few minutes
    const m = new WetnessModel();
    m.reset(1);
    m.step(0, 0);
    let t = 0;
    while (fireVitality(m.soak) < 0.99 && t < 900_000) {
      t += 1000;
      m.step(t, 0);
    }
    expect(t).toBeGreaterThan(90_000);
    expect(t).toBeLessThan(400_000);
  });
});
