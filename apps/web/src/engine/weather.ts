// Pure, Pixi-free wall-clock weather simulation.
// Weather ('clear', 'rain', and future weathers) sits on top of the base Wind layer (./wind.ts),
// supplying a WindProfile that modulates ambient breeze and occasional wind gusts.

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

/** Spacing of the random points that automatic weather drifts between. */
export const AUTO_WEATHER_KNOT_MS = 6 * 60_000;
/** Cloud levels (0..1) at which automatic weather turns to each rainy phase. */
const AUTO_THRESHOLDS = { drizzle: 0.6, rain: 0.7, downpour: 0.82 };

function knotValue(knot: number): number {
  let n = Math.imul(knot | 0, 374761393) ^ 0x5eed1e5;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = Math.imul(n ^ (n >>> 16), 668265263);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

/**
 * The automatic weather at a wall-clock moment: smoothed noise over time, cut into phases. Random but deterministic, so
 * every player sees the same sky, and continuous, so a downpour builds up through drizzle and rain.
 */
export function autoWeatherPhase(nowMs: number): WeatherPhase {
  const t = nowMs / AUTO_WEATHER_KNOT_MS;
  const knot = Math.floor(t);
  const f = t - knot;
  const a = knotValue(knot);
  const cloud = a + (knotValue(knot + 1) - a) * f * f * (3 - 2 * f);
  if (cloud >= AUTO_THRESHOLDS.downpour) return 'downpour';
  if (cloud >= AUTO_THRESHOLDS.rain) return 'rain';
  if (cloud >= AUTO_THRESHOLDS.drizzle) return 'drizzle';
  return 'clear';
}

/**
 * Evaluate the active weather state and its combined wind snapshot from wall-clock time.
 * 'auto' is randomized over time (see autoWeatherPhase); an explicit phase overrides it. Weather is the same in every biome.
 */
export function evaluateWeather(
  setting: WeatherSetting = 'auto',
  isInterior = false,
  nowMs = Date.now(),
  worldX = 0
): WeatherState {
  const phase = setting === 'auto' ? autoWeatherPhase(nowMs) : setting;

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
