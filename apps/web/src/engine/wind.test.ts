import { describe, it, expect } from 'vitest';
import {
  DEFAULT_WIND_PROFILE,
  GUST_WINDOW_MS,
  WIND_MAX_DRIFT_PX_PER_SEC,
  WIND_TRAVEL_MS_PER_PX,
  evaluateWind,
  windDriftAt,
} from './wind';

describe('wind drift for anything airborne (rain and the like)', () => {
  it('reads the same wind field as the trees: strongest in a gust, rolling west to east, none indoors', () => {
    let gustT = -1, calmT = -1;
    for (let t = 0; t < 10 * 60 * 1000 && (gustT < 0 || calmT < 0); t += 250) {
      const w = evaluateWind(t, 0, DEFAULT_WIND_PROFILE, false);
      if (w.gust > 0.4 && gustT < 0) gustT = t;
      if (w.gust === 0 && calmT < 0) calmT = t;
    }
    expect(gustT).toBeGreaterThanOrEqual(0);
    expect(calmT).toBeGreaterThanOrEqual(0);
    const inGust = windDriftAt(gustT, 0);
    const inCalm = windDriftAt(calmT, 0);
    expect(inGust).toBeGreaterThan(inCalm * 3);
    expect(inGust).toBeLessThanOrEqual(WIND_MAX_DRIFT_PX_PER_SEC);
    // exactly the trees' wind strength, scaled: no separate rain wind
    expect(inGust).toBeCloseTo(evaluateWind(gustT, 0, DEFAULT_WIND_PROFILE, false).strength * WIND_MAX_DRIFT_PX_PER_SEC, 6);
    // the gust reaches a point further east later: the same moment finds it weaker or stronger there
    expect(windDriftAt(gustT, 2000)).not.toBe(inGust);
    // heavier things are carried less, and nothing blows indoors
    expect(windDriftAt(gustT, 0, DEFAULT_WIND_PROFILE, false, 0.5)).toBeCloseTo(inGust / 2, 6);
    expect(windDriftAt(gustT, 0, DEFAULT_WIND_PROFILE, true)).toBe(0);
  });
});

describe('wind base layer & occasional gentle gusts', () => {
  it('produces gentle occasional gusts separated by calm intervals on wall-clock time', () => {
    let calmSamples = 0;
    let gustSamples = 0;
    let gustEpisodes = 0;
    let maxGust = 0;
    let wasGusting = false;

    const totalMs = 10 * 60 * 1000;
    for (let t = 0; t < totalMs; t += 500) {
      const w = evaluateWind(t, 0, DEFAULT_WIND_PROFILE, false);
      expect(w.gust).toBeGreaterThanOrEqual(0);
      expect(w.gust).toBeLessThanOrEqual(0.7); // gentle gusts stay <= 0.7 in clear weather
      if (w.gust > maxGust) maxGust = w.gust;

      if (w.isGusting) {
        gustSamples++;
        if (!wasGusting) gustEpisodes++;
        wasGusting = true;
      } else {
        calmSamples++;
        wasGusting = false;
      }
    }

    expect(maxGust).toBeGreaterThan(0.45);
    // ~2x less frequent: ~9..14 gentle gusts across 10 minutes (~1 per minute), >80% calm
    expect(calmSamples).toBeGreaterThan(gustSamples * 4);
    expect(gustEpisodes).toBeGreaterThanOrEqual(7);
    expect(gustEpisodes).toBeLessThanOrEqual(15);
  });

  it('propagates gusts west to east and scales with weather WindProfile (suppressed indoors)', () => {
    let peakT = 0;
    let peakVal = 0;
    for (let t = 0; t < GUST_WINDOW_MS * 6; t += 250) {
      const g = evaluateWind(t, 0).gust;
      if (g > peakVal) {
        peakVal = g;
        peakT = t;
      }
    }
    expect(peakVal).toBeGreaterThan(0.45);
    expect(peakVal).toBeLessThan(0.7);

    const dx = 300;
    const delayed = evaluateWind(peakT + dx * WIND_TRAVEL_MS_PER_PX, dx);
    expect(delayed.gust).toBeCloseTo(peakVal, 6);

    const mild = evaluateWind(peakT, 0, { ambientBase: 0.02, gustScale: 0.5 });
    expect(mild.gust).toBeCloseTo(peakVal * 0.5, 5);

    const indoor = evaluateWind(peakT, 0, DEFAULT_WIND_PROFILE, true);
    expect(indoor).toEqual({ ambient: 0, gust: 0, strength: 0, isGusting: false, level: 0 });
  });
});
