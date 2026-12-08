// Pure, Pixi-free Day/Night cycle and ambient lighting composition.
// Driven solely by wall-clock Date.now() so all peers in a room see the same sky.

import type { BiomeId } from '@lofi/shared';

export type TimeOfDayPhase = 'dawn' | 'day' | 'golden' | 'twilight' | 'night';
export type TimeOfDaySetting = 'auto' | TimeOfDayPhase;

export const TIME_OF_DAY_ORDER: readonly TimeOfDaySetting[] = [
  'auto',
  'dawn',
  'day',
  'golden',
  'twilight',
  'night',
];

export const TIME_OF_DAY_LABELS: Record<TimeOfDaySetting, string> = {
  auto: 'Auto',
  dawn: 'Dawn',
  day: 'Day',
  golden: 'Golden',
  twilight: 'Twilight',
  night: 'Night',
};

/** Full accelerated day/night cycle duration (20 minutes, synced across peers via Date.now()). */
export const DAY_CYCLE_DURATION_MS = 20 * 60 * 1000;

export type RgbTuple = readonly [number, number, number];

export interface SunState {
  /** True while the sun is above the horizon (Dawn -> Day -> Golden Hour). */
  aboveHorizon: boolean;
  /** Unit 2D vector pointing AWAY from the sun (the direction cast shadows & beams travel). */
  shadowDirX: number;
  shadowDirY: number;
  /** Shadow length multiplier (longer at low Dawn/Golden elevation, shorter near Noon). */
  shadowLength: number;
  /** Directional sun shadow opacity multiplier (0 at night/horizon, peaks in Day & Golden). */
  shadowStrength: number;
  /** Pixi sprite rotation (rad) aligning a downward shaft strictly with (shadowDirX, shadowDirY). */
  beamRotation: number;
}

export interface DayNightState {
  /** Normalized cycle progress in [0, 1). */
  progress: number;
  /** Nearest named phase for HUD display and semantic checks. */
  phase: TimeOfDayPhase;
  /** Multiplicative ambient light color (0..255 per channel). */
  ambientRgb: RgbTuple;
  /** Packed 0xRRGGBB tint for PixiJS multiply overlay. */
  ambientTint: number;
  /** Strength of cool twilight/night haze (0..1). */
  hazeAlpha: number;
  /** Multiplier for warm point lights (campfires, cottage windows). */
  warmLightBoost: number;
  /** Alpha for interior daylight/moonlight window shafts (0..1). */
  windowBeamAlpha: number;
  /** Packed 0xRRGGBB color for interior window shafts. */
  windowBeamTint: number;
  /** Alpha multiplier for outdoor forest sunbeams. */
  sunbeamAlpha: number;
  /** Density/alpha multiplier for dusk/night fireflies. */
  fireflyAlpha: number;
  /** Contact shadow strength multiplier. */
  shadowAlpha: number;
  /** Real directional sun arc state for projected shadows and canopy sunbeams. */
  sun: SunState;
}

interface Keyframe {
  t: number;
  phase: TimeOfDayPhase;
  ambientRgb: RgbTuple;
  hazeAlpha: number;
  warmLightBoost: number;
  windowBeamAlpha: number;
  windowBeamRgb: RgbTuple;
  sunbeamAlpha: number;
  fireflyAlpha: number;
  shadowAlpha: number;
}

/**
 * Cozy Eastward/Stardew-inspired keyframe loop:
 * Dawn (0.08) -> Day (0.30) -> Golden Hour (0.56) -> Twilight (0.72) -> Night (0.88)
 */
const KEYFRAMES: readonly Keyframe[] = [
  {
    t: 0.08,
    phase: 'dawn',
    ambientRgb: [236, 214, 224],
    hazeAlpha: 0.06,
    warmLightBoost: 0.55,
    windowBeamAlpha: 0.28,
    windowBeamRgb: [255, 218, 176],
    sunbeamAlpha: 0.28,
    fireflyAlpha: 0.15,
    shadowAlpha: 0.85,
  },
  {
    t: 0.30,
    phase: 'day',
    ambientRgb: [255, 255, 250],
    hazeAlpha: 0.0,
    warmLightBoost: 0.32,
    windowBeamAlpha: 0.36,
    windowBeamRgb: [255, 243, 168],
    sunbeamAlpha: 0.5,
    fireflyAlpha: 0.0,
    shadowAlpha: 1.0,
  },
  {
    t: 0.56,
    phase: 'golden',
    ambientRgb: [255, 214, 166],
    hazeAlpha: 0.04,
    warmLightBoost: 0.78,
    windowBeamAlpha: 0.5,
    windowBeamRgb: [255, 196, 92],
    sunbeamAlpha: 0.72,
    fireflyAlpha: 0.25,
    shadowAlpha: 1.0,
  },
  {
    t: 0.72,
    phase: 'twilight',
    ambientRgb: [154, 166, 218],
    hazeAlpha: 0.16,
    warmLightBoost: 1.15,
    windowBeamAlpha: 0.24,
    windowBeamRgb: [184, 212, 227],
    sunbeamAlpha: 0.0,
    fireflyAlpha: 0.8,
    shadowAlpha: 0.7,
  },
  {
    t: 0.88,
    phase: 'night',
    ambientRgb: [110, 128, 184],
    hazeAlpha: 0.24,
    warmLightBoost: 1.45,
    windowBeamAlpha: 0.22,
    windowBeamRgb: [184, 212, 227],
    sunbeamAlpha: 0.0,
    fireflyAlpha: 1.0,
    shadowAlpha: 0.55,
  },
];

export const PHASE_PROGRESS: Record<TimeOfDayPhase, number> = {
  dawn: 0.08,
  day: 0.30,
  golden: 0.56,
  twilight: 0.72,
  night: 0.88,
};

export function isTimeOfDaySetting(value: unknown): value is TimeOfDaySetting {
  return (
    value === 'auto' ||
    value === 'dawn' ||
    value === 'day' ||
    value === 'golden' ||
    value === 'twilight' ||
    value === 'night'
  );
}

export function nextTimeOfDaySetting(current: TimeOfDaySetting): TimeOfDaySetting {
  const idx = TIME_OF_DAY_ORDER.indexOf(current);
  return TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length]!;
}

export function packRgb(rgb: RgbTuple): number {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0])));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1])));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2])));
  return (r << 16) | (g << 8) | b;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function multiplyRgb(a: RgbTuple, b: RgbTuple): RgbTuple {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

const SUNRISE_PROGRESS = 0.02;
const SUNSET_PROGRESS = 0.65;

/**
 * Computes the physical sun arc across [SUNRISE_PROGRESS, SUNSET_PROGRESS]:
 * - Dawn (~0.08): low sun on the left/east -> long shadows stretching right-down
 * - Midday (~0.33): high sun slightly upper-left -> compact shadows pointing down-right
 * - Golden Hour (~0.56): low sun on the right/west -> long shadows stretching left-down
 * - Twilight/Night: sun below horizon -> no directional sun shadow
 */
export function evaluateSunArc(progress: number): SunState {
  const p = ((progress % 1) + 1) % 1;
  if (p <= SUNRISE_PROGRESS || p >= SUNSET_PROGRESS) {
    return {
      aboveHorizon: false,
      shadowDirX: 0,
      shadowDirY: 1,
      shadowLength: 0,
      shadowStrength: 0,
      beamRotation: 0,
    };
  }

  // u in (0, 1) from sunrise (0) -> noon (0.5) -> sunset (1)
  const u = (p - SUNRISE_PROGRESS) / (SUNSET_PROGRESS - SUNRISE_PROGRESS);
  // Elevation peaks at noon (sin curve: 0 at horizon, 1 at zenith)
  const elevation = Math.sin(u * Math.PI);
  // Sun sweeps from left (-x) at dawn to right (+x) at sunset -> shadows sweep from right (+x) to left (-x)
  const rawX = Math.cos(u * Math.PI) * 0.96;
  const rawY = 0.36 + elevation * 0.58;
  const len = Math.hypot(rawX, rawY) || 1;
  const shadowDirX = rawX / len;
  const shadowDirY = rawY / len;

  // Low sun casts longer shadows (up to ~1.55x); high noon casts shorter (~0.62x)
  const shadowLength = 0.62 + (1 - elevation) * 0.95;
  // Fade smoothly near sunrise and sunset horizons
  const horizonFade = smoothstep(Math.min(u / 0.14, (1 - u) / 0.14));
  const shadowStrength = horizonFade * (0.55 + 0.4 * elevation);
  // Pixi rotation of downward (0, +1) vector to align with (shadowDirX, shadowDirY)
  const beamRotation = Math.atan2(-shadowDirX, shadowDirY);

  return {
    aboveHorizon: true,
    shadowDirX,
    shadowDirY,
    shadowLength,
    shadowStrength,
    beamRotation,
  };
}

/** Normalized [0, 1) cycle progress for a setting and wall-clock timestamp. */
export function getDayProgress(setting: TimeOfDaySetting, nowMs: number): number {
  if (setting !== 'auto') return PHASE_PROGRESS[setting];
  const mod = ((nowMs % DAY_CYCLE_DURATION_MS) + DAY_CYCLE_DURATION_MS) % DAY_CYCLE_DURATION_MS;
  return mod / DAY_CYCLE_DURATION_MS;
}

/** Nearest named phase along the circular [0, 1) day cycle. */
export function phaseForProgress(progress: number): TimeOfDayPhase {
  const p = ((progress % 1) + 1) % 1;
  let best = KEYFRAMES[0]!;
  let bestDist = Infinity;
  for (const kf of KEYFRAMES) {
    const raw = Math.abs(p - kf.t);
    const dist = Math.min(raw, 1 - raw);
    if (dist < bestDist) {
      bestDist = dist;
      best = kf;
    }
  }
  return best.phase;
}

/** Evaluate interpolated outdoor day/night lighting parameters at `nowMs`. */
export function evaluateDayNight(
  setting: TimeOfDaySetting,
  nowMs = Date.now()
): DayNightState {
  const progress = getDayProgress(setting, nowMs);

  let prev = KEYFRAMES[KEYFRAMES.length - 1]!;
  let next = KEYFRAMES[0]!;
  for (let i = 0; i < KEYFRAMES.length; i++) {
    const kf = KEYFRAMES[i]!;
    if (progress < kf.t) {
      next = kf;
      prev = KEYFRAMES[(i - 1 + KEYFRAMES.length) % KEYFRAMES.length]!;
      break;
    }
    if (i === KEYFRAMES.length - 1) {
      prev = kf;
      next = KEYFRAMES[0]!;
    }
  }

  const span = next.t > prev.t ? next.t - prev.t : 1 - prev.t + next.t;
  const rawElapsed = progress >= prev.t ? progress - prev.t : 1 - prev.t + progress;
  const u = smoothstep(span > 0 ? rawElapsed / span : 0);

  const ambientRgb = lerpRgb(prev.ambientRgb, next.ambientRgb, u);
  const windowBeamRgb = lerpRgb(prev.windowBeamRgb, next.windowBeamRgb, u);

  return {
    progress,
    phase: setting === 'auto' ? phaseForProgress(progress) : setting,
    ambientRgb,
    ambientTint: packRgb(ambientRgb),
    hazeAlpha: lerp(prev.hazeAlpha, next.hazeAlpha, u),
    warmLightBoost: lerp(prev.warmLightBoost, next.warmLightBoost, u),
    windowBeamAlpha: lerp(prev.windowBeamAlpha, next.windowBeamAlpha, u),
    windowBeamTint: packRgb(windowBeamRgb),
    sunbeamAlpha: lerp(prev.sunbeamAlpha, next.sunbeamAlpha, u),
    fireflyAlpha: lerp(prev.fireflyAlpha, next.fireflyAlpha, u),
    shadowAlpha: lerp(prev.shadowAlpha, next.shadowAlpha, u),
    sun: evaluateSunArc(progress),
  };
}

const BIOME_GRADE: Record<BiomeId, RgbTuple> = {
  forest: [255, 255, 250],
  lake: [236, 245, 255],
  pub: [248, 228, 204],
};

const RAIN_GRADE: RgbTuple = [212, 224, 244];
const INTERIOR_SHELTER_RGB: RgbTuple = [244, 224, 200];

export interface ComposeLightingOptions {
  dayNight: DayNightState;
  biome: BiomeId;
  /** 0..1 smooth rain/focus darkening factor from Atmosphere.stepTint. */
  weatherDarkness: number;
  /** True when inside the cozy cabin interior. */
  isInterior: boolean;
}

export interface ComposedLighting {
  ambientRgb: RgbTuple;
  ambientTint: number;
  warmLightBoost: number;
  windowBeamAlpha: number;
  windowBeamTint: number;
}

/**
 * Combines Day/Night lighting with biome grading, rain/focus darkening, and
 * cabin interior shelter so the atmosphere pass stays warm and readable.
 */
export function composeLighting(opts: ComposeLightingOptions): ComposedLighting {
  const { dayNight, biome, isInterior } = opts;
  const darkness = Math.max(0, Math.min(1, opts.weatherDarkness));

  if (isInterior) {
    // Cabin feels sheltered and warm: dampens outer night cold while still shifting gently
    const sheltered = lerpRgb(INTERIOR_SHELTER_RGB, dayNight.ambientRgb, 0.28);
    const focusDim = lerpRgb(sheltered, multiplyRgb(sheltered, [224, 228, 240]), darkness * 0.4);
    return {
      ambientRgb: focusDim,
      ambientTint: packRgb(focusDim),
      warmLightBoost: Math.max(0.85, dayNight.warmLightBoost),
      windowBeamAlpha: dayNight.windowBeamAlpha * (1 - darkness * 0.35),
      windowBeamTint: dayNight.windowBeamTint,
    };
  }

  const biomeTinted = multiplyRgb(dayNight.ambientRgb, BIOME_GRADE[biome] ?? BIOME_GRADE.forest);
  const finalRgb = lerpRgb(biomeTinted, multiplyRgb(biomeTinted, RAIN_GRADE), darkness * 0.65);

  return {
    ambientRgb: finalRgb,
    ambientTint: packRgb(finalRgb),
    // Rain/focus gently boosts warm lights too so fires pop in the rain
    warmLightBoost: dayNight.warmLightBoost + darkness * 0.25,
    windowBeamAlpha: dayNight.windowBeamAlpha * (1 - darkness * 0.5),
    windowBeamTint: dayNight.windowBeamTint,
  };
}
