import { describe, it, expect } from 'vitest';
import {
  RAIN_INTENSITY,
  WEATHER_SETTINGS,
  evaluateWeather,
  autoWeatherPhase,
  isValidWeatherSetting,
  nextWeatherSetting,
  windProfileForWeather,
} from './weather';

describe('weather simulation (built on top of wind base layer)', () => {
  it('keeps wind out of weather categories and cycles auto -> clear -> drizzle -> rain -> downpour -> auto', () => {
    expect(WEATHER_SETTINGS).toEqual(['auto', 'clear', 'drizzle', 'rain', 'downpour']);
    expect(isValidWeatherSetting('wind')).toBe(false);
    expect(isValidWeatherSetting('auto')).toBe(true);
    expect(isValidWeatherSetting('clear')).toBe(true);
    expect(isValidWeatherSetting('rain')).toBe(true);

    expect(nextWeatherSetting('auto')).toBe('clear');
    expect(nextWeatherSetting('clear')).toBe('drizzle');
    expect(nextWeatherSetting('drizzle')).toBe('rain');
    expect(nextWeatherSetting('rain')).toBe('downpour');
    expect(nextWeatherSetting('downpour')).toBe('auto');
    expect(isValidWeatherSetting('drizzle')).toBe(true);
    expect(isValidWeatherSetting('downpour')).toBe(true);
  });

  it('rains harder from drizzle to rain to downpour, only outdoors, and blows harder too', () => {
    expect(RAIN_INTENSITY.clear).toBe(0);
    expect(RAIN_INTENSITY.drizzle).toBeGreaterThan(0);
    expect(RAIN_INTENSITY.rain).toBeGreaterThan(RAIN_INTENSITY.drizzle);
    expect(RAIN_INTENSITY.downpour).toBeGreaterThan(RAIN_INTENSITY.rain);
    for (const phase of ['drizzle', 'rain', 'downpour'] as const) {
      const outdoors = evaluateWeather(phase, false, 1000);
      expect(outdoors.isRaining).toBe(true);
      expect(outdoors.rainIntensity).toBe(RAIN_INTENSITY[phase]);
      const indoors = evaluateWeather(phase, true, 1000);
      expect(indoors.isRaining).toBe(false);
      expect(indoors.rainIntensity).toBe(0);
    }
    expect(evaluateWeather('clear', false, 1000).isRaining).toBe(false);
    const gust = (p: 'drizzle' | 'rain' | 'downpour') => windProfileForWeather(p).gustScale;
    expect(gust('rain')).toBeGreaterThan(gust('drizzle'));
    expect(gust('downpour')).toBeGreaterThan(gust('rain'));
  });

  it('provides weather-specific WindProfiles that modulate the underlying wind system', () => {
    const clearProfile = windProfileForWeather('clear');
    const rainProfile = windProfileForWeather('rain');
    expect(rainProfile.gustScale).toBeGreaterThan(clearProfile.gustScale);
    expect(rainProfile.ambientBase).toBeGreaterThan(clearProfile.ambientBase);

    const indoorRain = evaluateWeather('rain', true, 1000);
    expect(indoorRain.phase).toBe('rain');
    expect(indoorRain.isRaining).toBe(false);
    expect(indoorRain.wind.strength).toBe(0);
  });

  it('randomizes auto weather over wall-clock time: mostly clear, every phase occurs', () => {
    const counts = { clear: 0, drizzle: 0, rain: 0, downpour: 0 };
    const minutes = 60 * 24 * 60;
    for (let m = 0; m < minutes; m++) counts[autoWeatherPhase(m * 60_000)]++;
    expect(counts.clear / minutes).toBeGreaterThan(0.5);
    expect(counts.clear / minutes).toBeLessThan(0.8);
    expect(counts.drizzle / minutes).toBeGreaterThan(0.05);
    expect(counts.rain / minutes).toBeGreaterThan(0.05);
    expect(counts.downpour / minutes).toBeGreaterThan(0.02);
  });

  it('resolves auto from the time alone, and explicit settings ignore it', () => {
    for (let m = 0; m < 600; m += 7) {
      const now = m * 60_000;
      expect(evaluateWeather('auto', false, now).phase).toBe(autoWeatherPhase(now));
      expect(evaluateWeather('clear', false, now).phase).toBe('clear');
    }
  });

  it('builds up gradually instead of jumping between clear and heavy rain', () => {
    const order = ['clear', 'drizzle', 'rain', 'downpour'];
    let prev = order.indexOf(autoWeatherPhase(0));
    for (let ms = 1000; ms < 3 * 24 * 3600_000; ms += 1000) {
      const cur = order.indexOf(autoWeatherPhase(ms));
      expect(Math.abs(cur - prev)).toBeLessThanOrEqual(1);
      prev = cur;
    }
  });
});
