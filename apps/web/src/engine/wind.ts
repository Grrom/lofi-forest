// Pure, Pixi-free wall-clock wind & occasional gentle gust simulation.
// Wind is an ambient base layer independent of Weather: weathers (clear, rain, and future
// snow/storm/fog) supply a WindProfile multiplier rather than treating wind as a weather type.

export type GustLevel = 0 | 1 | 2;

export interface WindProfile {
  /** Subtle ambient air movement between gusts [0..0.35]. */
  ambientBase: number;
  /** Multiplier on occasional gust intensity (1 = normal clear-day gentle gusts, >1 = stormier weather). */
  gustScale: number;
}

export const DEFAULT_WIND_PROFILE: WindProfile = {
  ambientBase: 0.04,
  gustScale: 1.0,
};

/** Base wall-clock window for occasional gentle gusts (~56 s average spacing with 25% calm windows). */
export const GUST_WINDOW_MS = 42_000;
export const GUST_SKIP_CHANCE = 0.25;

/** Milliseconds for a gust front to drift 1 world pixel west-to-east (~2.0 s across 640 px viewport). */
export const WIND_TRAVEL_MS_PER_PX = 3.2;

export interface WindSnapshot {
  /** Subtle background breeze [0..0.35]. */
  ambient: number;
  /** Current occasional gust envelope [0..1] at this worldX and timestamp (0 between gusts). */
  gust: number;
  /** Combined [0..1] wind strength (ambient + gust). */
  strength: number;
  /** True while a gentle gust is passing over worldX. */
  isGusting: boolean;
  /** Discrete 0 (calm) | 1 (light breeze) | 2 (gentle gust crest) level for pixel-art frame selection. */
  level: GustLevel;
}

/** Deterministic [0, 1) hash from two integer seeds. */
function hash2(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Evaluate the occasional gentle gust envelope [0..1] within a single gust window at localMs.
 * Long, unhurried fade-in and fade-out with a soft peak (0.44..0.64) so breezes feel calm and cozy.
 */
function gustEnvelopeForWindow(windowIndex: number, localMs: number): number {
  if (hash2(windowIndex, 101) < GUST_SKIP_CHANCE) return 0;
  const centerMs = (0.24 + hash2(windowIndex, 107) * 0.52) * GUST_WINDOW_MS;
  const attackMs = 2500 + hash2(windowIndex, 113) * 900;  // 2.5..3.4 s slow swell in
  const crestMs = 2000 + hash2(windowIndex, 127) * 1600;  // 2.0..3.6 s gentle crest
  const releaseMs = 2800 + hash2(windowIndex, 131) * 1000; // 2.8..3.8 s soft sigh out

  const startMs = centerMs - attackMs - crestMs * 0.5;
  const crestStartMs = startMs + attackMs;
  const crestEndMs = crestStartMs + crestMs;
  const endMs = crestEndMs + releaseMs;

  if (localMs <= startMs || localMs >= endMs) return 0;

  const peak = 0.44 + hash2(windowIndex, 137) * 0.2; // 0.44..0.64: gentle lofi breeze

  let env: number;
  if (localMs < crestStartMs) {
    env = smooth01((localMs - startMs) / attackMs);
  } else if (localMs <= crestEndMs) {
    env = 1;
  } else {
    env = 1 - smooth01((localMs - crestEndMs) / releaseMs);
  }

  // Very subtle, slow breath inside the crest (no fast chatter across level thresholds)
  const breath =
    0.96 +
    0.04 *
      Math.sin((localMs - startMs) * 0.0022 + hash2(windowIndex, 149) * Math.PI * 2);

  return Math.max(0, Math.min(1, env * peak * breath));
}

export function gustLevelFromValue(gust: number): GustLevel {
  if (gust >= 0.46) return 2;
  if (gust >= 0.16) return 1;
  return 0;
}

/**
 * Sample the wind state at wall-clock time nowMs and horizontal coordinate worldX.
 * Higher worldX (eastward) receives each gust slightly later, creating a gentle wave across the map.
 */
export function evaluateWind(
  nowMs = Date.now(),
  worldX = 0,
  profile: WindProfile = DEFAULT_WIND_PROFILE,
  isInterior = false
): WindSnapshot {
  if (isInterior) {
    return { ambient: 0, gust: 0, strength: 0, isGusting: false, level: 0 };
  }

  const shiftedMs = nowMs - worldX * WIND_TRAVEL_MS_PER_PX;
  const windowIndex = Math.floor(shiftedMs / GUST_WINDOW_MS);
  const localMs =
    ((shiftedMs % GUST_WINDOW_MS) + GUST_WINDOW_MS) % GUST_WINDOW_MS;

  const rawGust = gustEnvelopeForWindow(windowIndex, localMs);
  const gust = Math.max(0, Math.min(1, rawGust * Math.max(0, profile.gustScale)));

  const ambientBreath = 0.7 + 0.3 * Math.sin(shiftedMs / 5200);
  const ambient = Math.max(
    0,
    Math.min(0.35, profile.ambientBase * ambientBreath)
  );
  const strength = Math.max(0, Math.min(1, ambient * (1 - gust * 0.6) + gust));
  const level = gustLevelFromValue(gust);

  return {
    ambient,
    gust,
    strength,
    isGusting: level > 0,
    level,
  };
}

/** The strongest sideways push the wind gives something light and airborne, in px/s, at full wind strength. */
export const WIND_MAX_DRIFT_PX_PER_SEC = 220;

/**
 * How hard the wind pushes an airborne thing sideways at worldX, in px/s (positive = eastward). This is the one way
 * anything that falls or floats (rain, and any weather or particle after it) feels the wind: it reads the same wind
 * field as the trees, so a gust rolling across the map pushes all of it in the same place at the same time.
 * `weight` is how readily the thing is carried: 1 for light things, less for heavier ones.
 */
export function windDriftAt(
  nowMs: number,
  worldX: number,
  profile: WindProfile = DEFAULT_WIND_PROFILE,
  isInterior = false,
  weight = 1
): number {
  return evaluateWind(nowMs, worldX, profile, isInterior).strength * WIND_MAX_DRIFT_PX_PER_SEC * weight;
}
