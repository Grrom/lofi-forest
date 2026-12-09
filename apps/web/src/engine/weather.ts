// Pure, Pixi-free wall-clock weather simulation.
// Weather ('clear', 'rain', and future weathers) sits on top of the base Wind layer (./wind.ts),
// supplying a WindProfile that modulates ambient breeze and occasional wind gusts.

import type { BiomeId } from '@lofi/shared';
import {
  evaluateWind,
  type WindProfile,
  type WindSnapshot,
} from './wind';

export type WeatherPhase = 'clear' | 'rain';
export type WeatherSetting = 'auto' | WeatherPhase;

export const WEATHER_SETTINGS: readonly WeatherSetting[] = [
  'auto',
  'clear',
  'rain',
];

export const WEATHER_LABELS: Record<WeatherPhase, string> = {
  clear: 'Clear',
  rain: 'Rain',
};

/** How each weather modulates the underlying Wind base layer (extensible for future weathers). */
export const WEATHER_WIND_PROFILES: Record<WeatherPhase, WindProfile> = {
  clear: { ambientBase: 0.05, gustScale: 1.0 },
  rain: { ambientBase: 0.14, gustScale: 1.15 },
};

export interface WeatherState {
  setting: WeatherSetting;
  /** Resolved outdoor weather phase (still reflects outdoor weather when indoors, for muffled audio). */
  phase: WeatherPhase;
  /** True when outdoor rain visuals/effects should run (suppressed indoors). */
  isRaining: boolean;
  /** Wind profile contributed by the current weather phase. */
  windProfile: WindProfile;
  /** Sampled wind snapshot (0 indoors, occasional rolling gusts outdoors). */
  wind: WindSnapshot;
}

export function isValidWeatherSetting(val: unknown): val is WeatherSetting {
  return val === 'auto' || val === 'clear' || val === 'rain';
}

export function nextWeatherSetting(current: WeatherSetting): WeatherSetting {
  const idx = WEATHER_SETTINGS.indexOf(current);
  if (idx < 0) return 'auto';
  return WEATHER_SETTINGS[(idx + 1) % WEATHER_SETTINGS.length]!;
}

export function windProfileForWeather(phase: WeatherPhase): WindProfile {
  return WEATHER_WIND_PROFILES[phase];
}

/**
 * Evaluate the active weather state and its combined wind snapshot from wall-clock time.
 * - In 'auto' mode: 'lake' resolves to Misty Lake's rain; other outdoor biomes default to 'clear'
 *   (while occasional wind gusts pass across all outdoor biomes via the base Wind layer).
 * - Explicit 'clear' | 'rain' overrides apply across all biomes.
 */
export function evaluateWeather(
  setting: WeatherSetting = 'auto',
  biome: BiomeId = 'forest',
  isInterior = false,
  nowMs = Date.now(),
  worldX = 0
): WeatherState {
  let phase: WeatherPhase;
  if (setting === 'clear') {
    phase = 'clear';
  } else if (setting === 'rain') {
    phase = 'rain';
  } else {
    phase = biome === 'lake' ? 'rain' : 'clear';
  }

  const windProfile = windProfileForWeather(phase);
  const wind = evaluateWind(nowMs, worldX, windProfile, isInterior);

  return {
    setting,
    phase,
    isRaining: !isInterior && phase === 'rain',
    windProfile,
    wind,
  };
}
