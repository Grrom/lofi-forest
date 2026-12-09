import { describe, it, expect } from 'vitest';
import {
  DEFAULT_WIND_PROFILE,
  GUST_WINDOW_MS,
  WIND_TRAVEL_MS_PER_PX,
  evaluateWind,
} from './wind';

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
