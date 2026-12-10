// Pure, Pixi-free rain simulation. Rain is a cloud of falling drops in three depth layers that splash where they land.
// It has no wind logic of its own: each step it is handed a `drift(worldX)` sampler (see `windDriftAt` in ./wind.ts, the
// same wind that bends the trees), so a gust that rolls across the forest slants the rain in that band too, and anything
// else that falls or floats can be pushed by the very same function. Deterministic: a seeded generator and no wall clock
// of its own, so the same steps always make the same rain.

export interface RainView {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RainLayer {
  /** Fall speed relative to the base speed: far drops are slow, near ones fast. */
  speed: number;
  /** Streak length in px. */
  length: number;
  /** 0..1 opacity of the layer's streaks. */
  alpha: number;
  /** Whether drops in this layer leave a splash where they land. */
  splash: boolean;
}

export const RAIN_LAYERS: readonly RainLayer[] = [
  { speed: 0.7, length: 2, alpha: 0.4, splash: false },
  { speed: 0.9, length: 3, alpha: 0.65, splash: true },
  { speed: 1.15, length: 4, alpha: 0.9, splash: true },
];

/** Drops in the pool, which a full downpour all uses. */
export const RAIN_MAX_DROPS = 900;
/**
 * Drops falling at each intensity (drizzle 0.3, rain 0.65, downpour 1), joined by straight lines: drizzle is light, rain
 * is a steady shower of about half the pool, and a downpour uses all of it.
 */
const DROPS_AT: readonly (readonly [intensity: number, drops: number])[] = [
  [0, 0],
  [0.3, 126],
  [0.65, 480],
  [1, RAIN_MAX_DROPS],
];
/** 0 up to drizzle, 1 at a downpour: how far into the heavy end an intensity is (rain sits about half way). */
const heaviness = (intensity: number) => Math.max(0, Math.min(1, (intensity - 0.3) / 0.7));

export const RAIN_BASE_SPEED = 540;
/** Margin past the view edges where drops live, so the screen edge never shows a gap when the wind pushes them in. */
const MARGIN = 24;
/** Wind is sampled this many times across the view each step; drops use the nearest column. */
const WIND_COLUMNS = 16;
export const SPLASH_MS = 180;
const MAX_SPLASHES = 220;

export interface RainDrop {
  x: number;
  y: number;
  /** Fall speed, px/s. */
  vy: number;
  /** Sideways speed from the wind this step, px/s. */
  vx: number;
  layer: number;
  /** Where the drop lands, as a fraction of the view height. */
  landFrac: number;
}

export interface RainSplash {
  x: number;
  y: number;
  bornMs: number;
}

export interface RainSim {
  drops: RainDrop[];
  splashes: RainSplash[];
  rngState: number;
}

function next(sim: RainSim): number {
  // mulberry32: tiny, fast and fully deterministic
  let t = (sim.rngState = (sim.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pickLayer(r: number): number {
  return r < 0.35 ? 0 : r < 0.75 ? 1 : 2;
}

export function createRain(seed = 1): RainSim {
  const sim: RainSim = { drops: [], splashes: [], rngState: seed | 0 };
  for (let i = 0; i < RAIN_MAX_DROPS; i++) {
    sim.drops.push({ x: 0, y: 0, vy: 0, vx: 0, layer: pickLayer(next(sim)), landFrac: 0.2 + next(sim) * 0.8 });
  }
  return sim;
}

/** How many of the drops are falling at an intensity in 0..1. */
export function activeDropCount(intensity: number): number {
  const i = Math.max(0, Math.min(1, intensity));
  for (let k = 1; k < DROPS_AT.length; k++) {
    const [i1, n1] = DROPS_AT[k]!;
    if (i <= i1) {
      const [i0, n0] = DROPS_AT[k - 1]!;
      return Math.round(n0 + ((i - i0) / (i1 - i0)) * (n1 - n0));
    }
  }
  return RAIN_MAX_DROPS;
}

/** Streak length of a drop: rain stretches the nearer layers a pixel, and a downpour the nearest by two. */
export function streakLength(layer: number, intensity: number): number {
  const rainy = intensity > 0.5 ? 1 : 0;
  const downpour = intensity > 0.95 ? 1 : 0;
  return RAIN_LAYERS[layer]!.length + (layer >= 1 ? rainy : 0) + (layer === 2 ? downpour : 0);
}

/** How much more opaque the streaks get with heavier rain: 1 for drizzle, about 1.15 for rain, 1.3 for a downpour. */
export function streakOpacityBoost(intensity: number): number {
  return 1 + 0.3 * heaviness(intensity);
}

function spawn(sim: RainSim, d: RainDrop, view: RainView, intensity: number, anywhere: boolean): void {
  d.x = view.x - MARGIN + next(sim) * (view.w + MARGIN * 2);
  d.y = anywhere ? view.y + next(sim) * view.h : view.y - next(sim) * view.h * 0.35 - 2;
  d.landFrac = 0.2 + next(sim) * 0.8;
  // gentle rain falls a little slower than a downpour
  d.vy = RAIN_BASE_SPEED * RAIN_LAYERS[d.layer]!.speed * (0.8 + 0.25 * intensity + 0.3 * heaviness(intensity)) * (0.92 + next(sim) * 0.16);
}

/**
 * Advance the rain `dtSec` seconds. `view` is the camera rectangle in world px, `intensity` 0..1, and `drift(worldX)`
 * the wind's sideways push in px/s at that x (0 for none). Splashes made this step are stamped with `nowMs`.
 */
export function stepRain(
  sim: RainSim,
  dtSec: number,
  view: RainView,
  intensity: number,
  drift: (worldX: number) => number,
  nowMs: number
): void {
  const active = activeDropCount(intensity);
  if (active === 0) {
    sim.splashes.length = 0;
    return;
  }
  const dt = Math.max(0, Math.min(0.1, dtSec));
  const columns: number[] = [];
  for (let c = 0; c < WIND_COLUMNS; c++) columns.push(drift(view.x + ((c + 0.5) / WIND_COLUMNS) * view.w));

  for (let i = 0; i < active; i++) {
    const d = sim.drops[i]!;
    // a drop that has never been placed (or fell out of the world, e.g. after a camera jump) is put back in the sky
    if (d.vy === 0) {
      spawn(sim, d, view, intensity, true);
      continue;
    }
    const col = Math.max(0, Math.min(WIND_COLUMNS - 1, Math.floor(((d.x - view.x) / view.w) * WIND_COLUMNS)));
    d.vx = columns[col]!;
    d.x += d.vx * dt;
    d.y += d.vy * dt;

    // wrap sideways so the density stays even however the wind blows or the camera moves
    const span = view.w + MARGIN * 2;
    const left = view.x - MARGIN;
    if (d.x < left || d.x > left + span) d.x = left + (((d.x - left) % span) + span) % span;

    const landY = view.y + d.landFrac * view.h;
    const lost = d.y > view.y + view.h + MARGIN || d.y < view.y - view.h * 1.5;
    if (d.y >= landY || lost) {
      if (!lost && RAIN_LAYERS[d.layer]!.splash && sim.splashes.length < MAX_SPLASHES) {
        sim.splashes.push({ x: Math.round(d.x), y: Math.round(landY), bornMs: nowMs });
      }
      spawn(sim, d, view, intensity, lost);
    }
    // the wind a drop is in is the wind where it ends up (after wrapping or respawning too)
    d.vx = columns[Math.max(0, Math.min(WIND_COLUMNS - 1, Math.floor(((d.x - view.x) / view.w) * WIND_COLUMNS)))]!;
  }
  // splashes are short-lived
  sim.splashes = sim.splashes.filter((s) => nowMs - s.bornMs < SPLASH_MS);
}

/** Splash frame 0..2 for how far through its life a splash is. */
export function splashFrame(splash: RainSplash, nowMs: number): number {
  return Math.min(2, Math.floor(((nowMs - splash.bornMs) / SPLASH_MS) * 3));
}
