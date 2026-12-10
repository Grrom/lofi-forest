// Pure, Pixi-free wall-clock weather simulation.
// Weather ('clear', 'rain', and future weathers) sits on top of the base Wind layer (./wind.ts),
// supplying a WindProfile that modulates ambient breeze and occasional wind gusts.

import type { BiomeId } from '@lofi/shared';
import {
  evaluateWind,
  type WindProfile,
  type WindSnapshot,
} from './wind';

export type WeatherPhase = 'clear' | 'drizzle' | 'rain' | 'downpour';
export type WeatherSetting = 'auto' | WeatherPhase;

export const WEATHER_SETTINGS: readonly WeatherSetting[] = [
  'auto',
  'clear',
  'drizzle',
  'rain',
  'downpour',
];

export const WEATHER_LABELS: Record<WeatherPhase, string> = {
  clear: 'Clear',
  drizzle: 'Drizzle',
  rain: 'Rain',
  downpour: 'Downpour',
};

/** How hard each weather rains, 0..1: how many drops fall, and how fast. */
export const RAIN_INTENSITY: Record<WeatherPhase, number> = {
  clear: 0,
  drizzle: 0.3,
  rain: 0.65,
  downpour: 1,
};

/** True for every weather that rains. */
export function isRainyPhase(phase: WeatherPhase): boolean {
  return RAIN_INTENSITY[phase] > 0;
}

/** Loudness of the rain sound for a weather phase, 0..1 (before any muffling indoors). */
export const RAIN_AUDIO_GAIN: Record<WeatherPhase, number> = {
  clear: 0,
  drizzle: 0.45,
  rain: 0.75,
  downpour: 1,
};

/** How each weather modulates the underlying Wind base layer (extensible for future weathers). */
export const WEATHER_WIND_PROFILES: Record<WeatherPhase, WindProfile> = {
  clear: { ambientBase: 0.05, gustScale: 1.0 },
  drizzle: { ambientBase: 0.09, gustScale: 1.05 },
  rain: { ambientBase: 0.17, gustScale: 1.25 },
  downpour: { ambientBase: 0.3, gustScale: 1.5 },
};

export interface WeatherState {
  setting: WeatherSetting;
  /** Resolved outdoor weather phase (still reflects outdoor weather when indoors, for muffled audio). */
  phase: WeatherPhase;
  /** True when outdoor rain visuals/effects should run (suppressed indoors). */
  isRaining: boolean;
  /** How hard it is raining outdoors, 0..1 (0 indoors and when clear). */
  rainIntensity: number;
  /** Wind profile contributed by the current weather phase. */
  windProfile: WindProfile;
  /** Sampled wind snapshot (0 indoors, occasional rolling gusts outdoors). */
  wind: WindSnapshot;
}

export function isValidWeatherSetting(val: unknown): val is WeatherSetting {
  return typeof val === 'string' && (WEATHER_SETTINGS as readonly string[]).includes(val);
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
 * - Any explicit phase (clear, drizzle, rain, downpour) overrides apply across all biomes.
 */
export function evaluateWeather(
  setting: WeatherSetting = 'auto',
  biome: BiomeId = 'forest',
  isInterior = false,
  nowMs = Date.now(),
  worldX = 0
): WeatherState {
  let phase: WeatherPhase;
  if (setting !== 'auto') {
    phase = setting;
  } else {
    phase = biome === 'lake' ? 'rain' : 'clear';
  }

  const windProfile = windProfileForWeather(phase);
  const wind = evaluateWind(nowMs, worldX, windProfile, isInterior);

  return {
    setting,
    phase,
    isRaining: !isInterior && isRainyPhase(phase),
    rainIntensity: isInterior ? 0 : RAIN_INTENSITY[phase],
    windProfile,
    wind,
  };
}
