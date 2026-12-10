import { describe, it, expect } from 'vitest';
import {
  RAIN_INTENSITY,
  WEATHER_SETTINGS,
  evaluateWeather,
  isValidWeatherSetting,
  nextWeatherSetting,
  windProfileForWeather,
} from './weather';

describe('weather simulation (built on top of wind base layer)', () => {
  it('keeps wind out of weather categories and cycles auto -> clear -> fog -> drizzle -> rain -> downpour -> auto', () => {
    expect(WEATHER_SETTINGS).toEqual(['auto', 'clear', 'fog', 'drizzle', 'rain', 'downpour']);
    expect(isValidWeatherSetting('wind')).toBe(false);
    expect(isValidWeatherSetting('auto')).toBe(true);
    expect(isValidWeatherSetting('clear')).toBe(true);
    expect(isValidWeatherSetting('rain')).toBe(true);

    expect(nextWeatherSetting('auto')).toBe('clear');
    expect(nextWeatherSetting('clear')).toBe('fog');
    expect(nextWeatherSetting('fog')).toBe('drizzle');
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
      const outdoors = evaluateWeather(phase, 'forest', false, 1000);
      expect(outdoors.isRaining).toBe(true);
      expect(outdoors.rainIntensity).toBe(RAIN_INTENSITY[phase]);
      const indoors = evaluateWeather(phase, 'forest', true, 1000);
      expect(indoors.isRaining).toBe(false);
      expect(indoors.rainIntensity).toBe(0);
    }
    expect(evaluateWeather('clear', 'forest', false, 1000).isRaining).toBe(false);
    const gust = (p: 'drizzle' | 'rain' | 'downpour') => windProfileForWeather(p).gustScale;
    expect(gust('rain')).toBeGreaterThan(gust('drizzle'));
    expect(gust('downpour')).toBeGreaterThan(gust('rain'));
  });

  it('provides weather-specific WindProfiles that modulate the underlying wind system', () => {
    const clearProfile = windProfileForWeather('clear');
    const rainProfile = windProfileForWeather('rain');
    expect(rainProfile.gustScale).toBeGreaterThan(clearProfile.gustScale);
    expect(rainProfile.ambientBase).toBeGreaterThan(clearProfile.ambientBase);

    const forestAuto = evaluateWeather('auto', 'forest', false, 1000);
    expect(forestAuto.phase).toBe('clear');
    expect(forestAuto.isRaining).toBe(false);

    const lakeAuto = evaluateWeather('auto', 'lake', false, 1000);
    expect(lakeAuto.phase).toBe('rain');
    expect(lakeAuto.isRaining).toBe(true);

    const indoorRain = evaluateWeather('rain', 'forest', true, 1000);
    expect(indoorRain.phase).toBe('rain');
    expect(indoorRain.isRaining).toBe(false);
    expect(indoorRain.wind.strength).toBe(0);
  });
});
