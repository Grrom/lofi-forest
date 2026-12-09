import { describe, it, expect } from 'vitest';
import {
  WEATHER_SETTINGS,
  evaluateWeather,
  isValidWeatherSetting,
  nextWeatherSetting,
  windProfileForWeather,
} from './weather';

describe('weather simulation (built on top of wind base layer)', () => {
  it('keeps wind out of weather categories and cycles auto -> clear -> rain -> auto', () => {
    expect(WEATHER_SETTINGS).toEqual(['auto', 'clear', 'rain']);
    expect(isValidWeatherSetting('wind')).toBe(false);
    expect(isValidWeatherSetting('auto')).toBe(true);
    expect(isValidWeatherSetting('clear')).toBe(true);
    expect(isValidWeatherSetting('rain')).toBe(true);

    expect(nextWeatherSetting('auto')).toBe('clear');
    expect(nextWeatherSetting('clear')).toBe('rain');
    expect(nextWeatherSetting('rain')).toBe('auto');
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
