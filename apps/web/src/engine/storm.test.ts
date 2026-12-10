import { describe, expect, it } from 'vitest';
import {
  flashEnvelope, foliageHeaviness, heavyFoliageTint, heavySwayFactor, lightningNow, mistStrength, rainbowStrength,
  strikesBetween, thunderBetween, windowDrops,
} from './storm';

const downpour = () => 1;
const rain = () => 0.65;

describe('lightning', () => {
  it('only strikes in a downpour, and always at the same moments', () => {
    const span: [number, number] = [0, 600_000];
    const a = strikesBetween(...span, downpour);
    expect(a.length).toBeGreaterThan(20);
    expect(strikesBetween(...span, downpour)).toEqual(a);
    expect(strikesBetween(...span, rain)).toEqual([]);
  });

  it('flashes at the strike, flickers, and fades out', () => {
    const s = strikesBetween(0, 100_000, downpour)[0]!;
    expect(lightningNow(s.atMs + 10, downpour).flash).toBe(1);
    expect(lightningNow(s.atMs + 80, downpour).flash).toBeLessThan(0.3);
    expect(lightningNow(s.atMs + 140, downpour).flash).toBeGreaterThan(0.5);
    expect(lightningNow(s.atMs + 600, downpour).flash).toBe(0);
    expect(lightningNow(s.atMs - 5, rain).flash).toBe(0);
    expect(flashEnvelope(-1)).toBe(0);
  });

  it('thunder lags the flash, louder when the strike was close, and each strike is heard once', () => {
    const s = strikesBetween(0, 100_000, downpour);
    const heard = thunderBetween(0, 100_000, downpour);
    expect(heard.length).toBeGreaterThanOrEqual(s.length - 1);
    for (const t of heard) expect(t.loudness).toBeGreaterThan(0.3);
    // polling in small steps hears exactly the same thunder as one big sweep
    const polled = [];
    for (let t = 0; t < 100_000; t += 16) polled.push(...thunderBetween(t, t + 16, downpour));
    expect(polled.length).toBe(heard.length);
    const first = heard[0]!;
    const strike = s.find((x) => x.atMs < first.arrivesAtMs && first.arrivesAtMs - x.atMs <= 4600)!;
    expect(first.arrivesAtMs).toBeGreaterThan(strike.atMs);
  });
});

describe('rainbow, mist and foliage', () => {
  const base = { soak: 0.9, rainLevel: 0, sinceRainEndedMs: 30_000, sunAboveHorizon: true, sunStrength: 0.9, isInterior: false };
  it('shows after the rain when the sun is out on wet ground, and not otherwise', () => {
    expect(rainbowStrength(base)).toBeGreaterThan(0.9);
    expect(rainbowStrength({ ...base, rainLevel: 0.5 })).toBe(0);
    expect(rainbowStrength({ ...base, sinceRainEndedMs: null })).toBe(0);
    expect(rainbowStrength({ ...base, sunAboveHorizon: false })).toBe(0);
    expect(rainbowStrength({ ...base, soak: 0.1 })).toBe(0);
    expect(rainbowStrength({ ...base, isInterior: true })).toBe(0);
    expect(rainbowStrength({ ...base, sinceRainEndedMs: 2000 })).toBeLessThan(rainbowStrength(base));
  });

  it('mist rises with wet ground, is thicker under a low sun, and never indoors', () => {
    expect(mistStrength(0, 0.2, false)).toBe(0);
    expect(mistStrength(0.9, 0.1, false)).toBeGreaterThan(mistStrength(0.9, 0.9, false));
    expect(mistStrength(0.9, 0.1, true)).toBe(0);
  });

  it('wet foliage sways slower and tints darker', () => {
    expect(heavySwayFactor(0)).toBe(1);
    expect(heavySwayFactor(1)).toBeGreaterThan(1.3);
    expect(heavyFoliageTint(0)).toBe(0xffffff);
    expect(heavyFoliageTint(1) & 0xff).toBeLessThan(0xff);
    expect(foliageHeaviness(0)).toBe(0);
    expect(foliageHeaviness(1)).toBe(1);
  });
});

describe('cabin window drops', () => {
  it('none when dry; more beads and drips as it gets wetter; drops stay near the window', () => {
    expect(windowDrops(100, 100, 1, 0, 1234)).toEqual([]);
    const light = windowDrops(100, 100, 1, 0.2, 1234).filter((d) => d.kind === 'glass').length;
    const heavy = windowDrops(100, 100, 1, 0.9, 1234).filter((d) => d.kind === 'glass').length;
    expect(heavy).toBeGreaterThan(light);
    for (let t = 0; t < 20_000; t += 137) {
      for (const d of windowDrops(100, 100, 1, 0.9, t)) {
        expect(Math.abs(d.x - 100)).toBeLessThanOrEqual(8);
        expect(d.y).toBeGreaterThanOrEqual(80);
        expect(d.y).toBeLessThanOrEqual(110);
      }
    }
  });
});
