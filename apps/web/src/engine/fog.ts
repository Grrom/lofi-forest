// Pure, Pixi-free fog. Fog is not a weather: it comes with the time of day (every dawn, and some nights), whatever the
// weather setting is. A pale veil over the whole view plus banks of fog drifting past in three depth layers. Everything is
// a function of wall-clock time and the camera, with no accumulated state, so the same moment always looks the same and
// every player sees the same fog roll by. The renderer draws what these functions say; nothing here imports Pixi.

import { DAY_CYCLE_DURATION_MS, type TimeOfDaySetting } from './dayNight';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

/** Fog banks in the pool, which the thickest fog all uses. */
export const FOG_BANK_COUNT = 30;
/** How fast the fog thickens or thins, in seconds from none to full. */
export const FOG_FADE_SEC = 8;
/** Alpha of the faint veil over the whole view at full density: just a haze, the banks make the fog itself. */
export const FOG_VEIL_MAX_ALPHA = 0.14;
/** Alpha of the thickest bank at full density. */
export const FOG_BANK_MAX_ALPHA = 0.85;

export interface FogLayer {
  /** How fast banks in this layer drift, px/s (far banks crawl, near ones move along). */
  drift: number;
  /** How much of the camera's movement the layer follows: far banks lag behind the ground, near ones slip past it. */
  parallax: number;
  /** Bank size relative to the view width. */
  size: number;
  /** Rest height as a fraction of the view height. */
  heightFrac: number;
  /** 0..1 opacity scale of the layer. */
  alpha: number;
}

export const FOG_LAYERS: readonly FogLayer[] = [
  { drift: 2.5, parallax: 0.55, size: 0.5, heightFrac: 0.42, alpha: 0.55 },
  { drift: 4.5, parallax: 0.85, size: 0.62, heightFrac: 0.62, alpha: 0.8 },
  { drift: 7, parallax: 1.15, size: 0.78, heightFrac: 0.82, alpha: 1 },
];

function hash(a: number, b: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * How thick bank `i` is, 0..1, and fixed for the bank: a few dense banks, a good number in between, and plenty of thin
 * wisps, so the fog is patchy with clearer gaps. Skewed low so thin wisps still outnumber dense banks.
 */
export function fogBankThickness(i: number): number {
  const t = hash(i, 7);
  return 0.12 + 0.88 * Math.pow(t, 1.5);
}

/** The layer a bank belongs to: banks are dealt out far, middle, near, far, ... */
export const fogBankLayer = (i: number) => i % FOG_LAYERS.length;

/** How many banks show at a density in 0..1: none with no fog, all of them in the thickest. */
export function activeFogBanks(density: number): number {
  const d = clamp01(density);
  return d <= 0.01 ? 0 : Math.max(6, Math.round(d * FOG_BANK_COUNT));
}

/** Alpha of the veil over the whole view at a density. */
export function fogVeilAlpha(density: number): number {
  return clamp01(density) * FOG_VEIL_MAX_ALPHA;
}

/** Move a level toward its target by `dtSec` of the fade (none to full takes FOG_FADE_SEC): fog rolls in and burns off slowly. */
export function approachFog(level: number, target: number, dtSec: number): number {
  const step = Math.max(0, dtSec) / FOG_FADE_SEC;
  return target > level ? Math.min(target, level + step) : Math.max(target, level - step);
}

export interface FogBank {
  /** Top-left of the bank relative to the camera's top-left corner, in px. */
  x: number;
  y: number;
  /** Size in px. */
  w: number;
  h: number;
  layer: number;
  /** 0..1 final opacity multiplier (density, layer and a slow swell). Multiply by FOG_BANK_MAX_ALPHA. */
  alpha: number;
}

/**
 * Where bank `i` is at `nowMs`, for a camera at (camX) and a view of viewW x viewH px. Banks drift sideways at their
 * layer's speed, trail the camera by the layer's parallax, wrap around the view and swell and thin slowly.
 */
export function fogBank(i: number, nowMs: number, camX: number, viewW: number, viewH: number, density: number): FogBank {
  const layerIndex = fogBankLayer(i);
  const layer = FOG_LAYERS[layerIndex]!;
  const thickness = fogBankThickness(i);
  // dense banks are big and tall, thin wisps are long and flat
  const w = Math.round(viewW * layer.size * (0.6 + hash(i, 1) * 0.5 + thickness * 0.35));
  const h = Math.round(w * (0.14 + thickness * 0.3 + hash(i, 2) * 0.1));
  const span = viewW + w;
  const phase = hash(i, 3) * span;
  const raw = phase + (nowMs / 1000) * layer.drift - camX * layer.parallax;
  const x = Math.round((((raw % span) + span) % span) - w);
  const bob = Math.sin(nowMs / 5200 + hash(i, 4) * 6.28) * viewH * 0.02;
  const y = Math.round(viewH * (layer.heightFrac + (hash(i, 5) - 0.5) * 0.22) + bob - h / 2);
  // each bank thickens and thins on its own slow rhythm, so the patches shift as they drift
  const swell = 0.65 + 0.35 * Math.sin(nowMs / (3400 + hash(i, 8) * 3000) + hash(i, 6) * 6.28);
  return { x, y, w, h, layer: layerIndex, alpha: clamp01(density) * layer.alpha * thickness * swell };
}

// ---------------------------------------------------------------------------------------------------- dawn fog

/** Where in the day cycle (0..1) the dawn fog starts to form: a little before the sun comes up. */
export const DAWN_FOG_START = 0.9;
/** The fog is at its thickest from sunrise until here. */
export const DAWN_FOG_PEAK_END = 0.1;
/** The fog has burned off completely by here, well before the full-day sun. */
export const DAWN_FOG_END = 0.28;
/** Density of the thickest dawn fog (a day's fog is between 60% and all of this). */
export const DAWN_FOG_MAX = 0.8;

/**
 * Fog of the dawn at a point in the day cycle (progress 0..1): it forms in the cool, still hours before sunrise, hangs
 * thickest around sunrise and burns off as the sun climbs. `dayIndex` varies each dawn (some are thicker than others);
 * pass null for a full-strength dawn.
 */
export function dawnFogDensity(progress: number, dayIndex: number | null = null): number {
  const p = ((progress % 1) + 1) % 1;
  let shape: number;
  if (p >= DAWN_FOG_START) shape = smooth((p - DAWN_FOG_START) / (1 - DAWN_FOG_START));
  else if (p <= DAWN_FOG_PEAK_END) shape = 1;
  else if (p < DAWN_FOG_END) shape = 1 - smooth((p - DAWN_FOG_PEAK_END) / (DAWN_FOG_END - DAWN_FOG_PEAK_END));
  else shape = 0;
  const strength = dayIndex === null ? 1 : 0.6 + 0.4 * hash(dayIndex, 11);
  return shape * strength * DAWN_FOG_MAX;
}

/** Where in the day cycle (0..1) a foggy night starts to gather: as twilight deepens. */
export const NIGHT_FOG_START = 0.7;
/** It is fully in by here. */
export const NIGHT_FOG_FULL = 0.78;
/** Past the end of the cycle, a foggy night thins away over this much of the next one (the dawn fog takes over). */
export const NIGHT_FOG_TAIL_END = 0.1;
/** Share of nights that have fog. */
export const NIGHT_FOG_CHANCE = 0.35;
/** Density of the thickest night fog: lighter than the dawn's, a low haze in the dark. */
export const NIGHT_FOG_MAX = 0.7;

/** Whether the night that begins in cycle `nightIndex` is a foggy one. */
export function isFoggyNight(nightIndex: number): boolean {
  return hash(nightIndex, 13) < NIGHT_FOG_CHANCE;
}

/**
 * Fog of the night at a point in the day cycle: on some nights it gathers as twilight deepens, hangs through the dark
 * and thins away into the dawn. `nightIndex` is the cycle the night began in (so after midnight of the cycle it is the
 * previous one); pass null for a night that is surely foggy, at full strength.
 */
export function nightFogDensity(progress: number, nightIndex: number | null = null): number {
  const p = ((progress % 1) + 1) % 1;
  let shape = 0;
  if (p >= NIGHT_FOG_START) shape = smooth((p - NIGHT_FOG_START) / (NIGHT_FOG_FULL - NIGHT_FOG_START));
  else if (p < NIGHT_FOG_TAIL_END) shape = 1 - smooth(p / NIGHT_FOG_TAIL_END);
  if (shape === 0) return 0;
  if (nightIndex === null) return shape * NIGHT_FOG_MAX;
  if (!isFoggyNight(nightIndex)) return 0;
  return shape * (0.6 + 0.4 * hash(nightIndex, 14)) * NIGHT_FOG_MAX;
}

/**
 * The fog the day cycle brings at `nowMs`: the fog of every dawn, and on some nights fog in the dark too. It belongs to
 * the time of day, not to the weather, so it does not depend on the weather setting; only rain washes it away. A dawn or
 * a night picked by hand is a full-strength one.
 */
export function dayCycleFogDensity(timeOfDay: TimeOfDaySetting, progress: number, nowMs: number, rainIntensity: number): number {
  if (rainIntensity > 0) return 0;
  if (timeOfDay !== 'auto') return Math.max(dawnFogDensity(progress, null), nightFogDensity(progress, null));
  // the dawn belongs to the cycle it comes at the start of: the night before it counts toward the next day. A night
  // belongs to the cycle it begins in, so its small hours after the cycle turns over still count toward the last one.
  const cycle = Math.floor(nowMs / DAY_CYCLE_DURATION_MS);
  const late = progress >= 0.5;
  return Math.max(dawnFogDensity(progress, late ? cycle + 1 : cycle), nightFogDensity(progress, late ? cycle : cycle - 1));
}

// ---------------------------------------------------------------------------------------------------- terrain

/** Water is looked up on a grid of cells this wide. */
export const FOG_CELL_PX = 32;
/** How far around a spot water counts toward the fog there, in cells. */
const WATER_REACH_CELLS = 3;
/** Most pools of ground fog drawn at once. */
export const FOG_POOL_MAX = 32;

export interface FogPool {
  x: number;
  y: number;
  seed: number;
}

export interface FogTerrain {
  water: Set<number>;
  /** Where fog collects over the water: one spot every few cells, fixed in the world. */
  pools: FogPool[];
}

const cellKey = (cx: number, cy: number) => (cx + 8192) * 16384 + (cy + 8192);

/** The map's water as a grid, built once. Fog gathers over water and thins over dry land. */
export function createFogTerrain(waterTiles: readonly { x: number; y: number }[]): FogTerrain {
  const water = new Set<number>();
  const pools: FogPool[] = [];
  for (const t of waterTiles) {
    const cx = Math.floor(t.x / FOG_CELL_PX);
    const cy = Math.floor(t.y / FOG_CELL_PX);
    const key = cellKey(cx, cy);
    if (water.has(key)) continue;
    water.add(key);
    if (((cx % 4) + 4) % 4 === 0 && ((cy % 3) + 3) % 3 === 0) pools.push({ x: t.x, y: t.y, seed: key });
  }
  return { water, pools };
}

/** 0..1: how much water is around a world point. 1 in open water, about half along a shore, 0 well inland. */
export function waterProximity(terrain: FogTerrain, x: number, y: number): number {
  if (terrain.water.size === 0) return 0;
  const cx = Math.floor(x / FOG_CELL_PX);
  const cy = Math.floor(y / FOG_CELL_PX);
  let count = 0;
  for (let dy = -WATER_REACH_CELLS; dy <= WATER_REACH_CELLS; dy++) {
    for (let dx = -WATER_REACH_CELLS; dx <= WATER_REACH_CELLS; dx++) {
      if (terrain.water.has(cellKey(cx + dx, cy + dy))) count++;
    }
  }
  const side = WATER_REACH_CELLS * 2 + 1;
  return clamp01((count / (side * side)) * 1.2);
}

/** Smooth value noise in 0..1 over the world that slowly drifts on the wind, so patches of fog form and break up. */
export function fogNoise(x: number, y: number, nowMs: number): number {
  const scale = 160;
  const fx = (x - (nowMs / 1000) * 6) / scale;
  const fy = (y + (nowMs / 1000) * 2) / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const u = smooth(fx - x0);
  const v = smooth(fy - y0);
  const top = hash(x0, y0) * (1 - u) + hash(x0 + 1, y0) * u;
  const bottom = hash(x0, y0 + 1) * (1 - u) + hash(x0 + 1, y0 + 1) * u;
  return top * (1 - v) + bottom * v;
}

/**
 * How thick the fog is at a world point relative to the fog elsewhere: about 0.35 well inland on a clear patch, up to
 * about 2.1 over open water in a thick patch. Banks and pools are scaled by this where they are.
 */
export function fogFieldMultiplier(terrain: FogTerrain, x: number, y: number, nowMs: number): number {
  const water = waterProximity(terrain, x, y);
  return (0.5 + 1.1 * water) * (0.7 + 0.6 * fogNoise(x, y, nowMs));
}

export interface FogViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FogPoolBank {
  /** Top-left in world px. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0..1, multiply by FOG_BANK_MAX_ALPHA. */
  alpha: number;
}

/** The pools of ground fog over the water that are in view: low and wide, fixed in the world, swelling and thinning slowly. */
export function fogPoolsInView(terrain: FogTerrain, view: FogViewRect, nowMs: number, density: number, max = FOG_POOL_MAX): FogPoolBank[] {
  const d = clamp01(density);
  if (d <= 0.01) return [];
  const out: FogPoolBank[] = [];
  const margin = 110;
  for (const pool of terrain.pools) {
    if (pool.x < view.x - margin || pool.x > view.x + view.w + margin || pool.y < view.y - margin || pool.y > view.y + view.h + margin) continue;
    const w = Math.round(150 + hash(pool.seed, 21) * 90);
    const h = Math.round(42 + hash(pool.seed, 22) * 22);
    const swell = 0.6 + 0.4 * Math.sin(nowMs / (3800 + hash(pool.seed, 23) * 2600) + hash(pool.seed, 24) * 6.28);
    const bob = Math.sin(nowMs / 6100 + hash(pool.seed, 25) * 6.28) * 2;
    out.push({ x: Math.round(pool.x - w / 2), y: Math.round(pool.y - h / 2 + bob), w, h, alpha: d * 0.75 * swell });
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- light in fog

export interface FogLightInput {
  x: number;
  y: number;
  radius: number;
  color: string;
  intensity: number;
}

export interface FogLightHalo {
  x: number;
  y: number;
  radius: number;
  color: string;
  /** 0..1, multiply by FOG_HALO_MAX_ALPHA. */
  alpha: number;
}

/** Most halos drawn at once. */
export const FOG_HALO_MAX = 10;
/** Alpha of the brightest halo. */
export const FOG_HALO_MAX_ALPHA = 0.5;
/** A halo is this much wider than the light's own reach: the light scatters off the fog past where it lights the ground. */
export const FOG_HALO_SPREAD = 1.3;

/**
 * Light scattering in the fog: every lit light that is in view gets a soft halo in its own colour, wider and brighter the
 * thicker the fog (none in clear air, where the light only lights the ground). The strongest few are kept.
 */
export function fogLightHalos(lights: readonly FogLightInput[], level: number, view: FogViewRect, max = FOG_HALO_MAX): FogLightHalo[] {
  const d = clamp01(level);
  if (d <= 0.01) return [];
  const out: FogLightHalo[] = [];
  for (const l of lights) {
    if (l.intensity < 0.05) continue;
    const radius = l.radius * (FOG_HALO_SPREAD + 0.5 * d);
    if (l.x < view.x - radius || l.x > view.x + view.w + radius || l.y < view.y - radius || l.y > view.y + view.h + radius) continue;
    out.push({ x: l.x, y: l.y, radius, color: l.color, alpha: clamp01(d * 0.9 * Math.min(1, l.intensity)) });
  }
  out.sort((a, b) => b.alpha * b.radius - a.alpha * a.radius);
  return out.slice(0, max);
}
