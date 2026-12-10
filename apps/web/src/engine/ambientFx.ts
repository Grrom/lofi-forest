// Pure, Pixi-free wall-clock atmospheric FX math:
// canopy-edge sunbeams aligned to the real sun arc, rising fire embers, and contact shadow styles.

import { ART_PALETTE } from '@lofi/shared';
import type { DayNightState, SunState } from './dayNight';
import { DEFAULT_WIND_PROFILE, evaluateWind, type WindProfile } from './wind';

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Deterministic 0..1 hash (no Math.random so frames stay reproducible and peer-synced). */
function hash(a: number, b: number, c: number): number {
  let n = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------------------
// 1. Rising Fire Embers (Campfires & any 'fire' asset light)
// ---------------------------------------------------------------------------

export interface EmberSource {
  x: number;
  y: number;
  intensity?: number;
}

export interface EmberSample {
  x: number;
  y: number;
  alpha: number;
  color: string;
}

const EMBERS_PER_FIRE = 10;

export function sampleEmbers(
  sources: readonly EmberSource[],
  nowMs: number,
  windProfile: WindProfile = DEFAULT_WIND_PROFILE
): EmberSample[] {
  if (sources.length === 0) return [];
  const out: EmberSample[] = [];

  for (let sIdx = 0; sIdx < sources.length; sIdx++) {
    const src = sources[sIdx]!;
    const strength = Math.max(0, Math.min(2, src.intensity ?? 1));
    if (strength <= 0.05) continue;
    const w = evaluateWind(nowMs, src.x, windProfile, false);

    for (let i = 0; i < EMBERS_PER_FIRE; i++) {
      const seedA = hash(sIdx, i, 201);
      const seedB = hash(sIdx, i, 211);
      const seedC = hash(sIdx, i, 223);
      const lifeMs = 1500 + seedA * 1200;
      const offsetMs = seedB * lifeMs;
      const age = (((nowMs + offsetMs) % lifeMs) + lifeMs) % lifeMs;
      const u = age / lifeMs; // 0 at base -> 1 at top

      const rise = 28 + seedC * 24;
      const windBase = 8 + seedA * 10 + w.gust * (8 + seedA * 6);
      const driftX = windBase * u + Math.sin(u * Math.PI * 3 + seedB * 6.28) * (3.5 + w.gust * 0.8);
      const startJitterX = (seedB - 0.5) * 12;

      const x = Math.round(src.x + startJitterX + driftX);
      const y = Math.round(src.y - 4 - u * rise);

      const fadeIn = Math.min(1, u / 0.14);
      const fadeOut = Math.max(0, 1 - Math.max(0, (u - 0.55) / 0.45));
      const alpha = Math.min(1, fadeIn * fadeOut * (0.7 + 0.25 * strength));
      if (alpha <= 0.04) continue;

      const color =
        u < 0.24
          ? ART_PALETTE.light.inner
          : u < 0.68
            ? ART_PALETTE.light.outer
            : ART_PALETTE.light.ember;

      out.push({ x, y, alpha, color });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Canopy-Edge Sunbeams (anchored to real trees, oriented strictly to SunState)
// ---------------------------------------------------------------------------

export interface CanopyAnchor {
  /** World X of the tree trunk / canopy center. */
  x: number;
  /** World Y of the tree canopy mid-crown (above the ground). */
  y: number;
  /** Approximate canopy horizontal radius in px. */
  crownRx: number;
  /** Approximate canopy vertical radius in px. */
  crownRy: number;
  /** Stable integer seed (e.g., tile index). */
  seed: number;
}

export interface SunbeamSample {
  /** Top-center anchor at the tree canopy gap, in world px. */
  x: number;
  y: number;
  width: number;
  length: number;
  /** Matches sun.beamRotation exactly so sunbeams and cast shadows stay parallel. */
  rotation: number;
  alpha: number;
  color: string;
}

/**
 * Generates soft dappled sun shafts slipping past actual tree canopies along the
 * real sun arc vector (never randomly across open water or building roofs).
 */
export function sampleCanopySunbeams(
  canopies: readonly CanopyAnchor[],
  sun: SunState,
  view: ViewRect,
  nowMs: number,
  intensity: number,
  isGolden: boolean
): SunbeamSample[] {
  if (!sun.aboveHorizon || intensity <= 0.005 || canopies.length === 0) return [];

  const pad = 260;
  const minX = view.x - pad;
  const maxX = view.x + view.w + pad;
  const minY = view.y - pad;
  const maxY = view.y + view.h + pad;
  const color = isGolden ? ART_PALETTE.light.inner : ART_PALETTE.light.core;
  const out: SunbeamSample[] = [];

  for (const tree of canopies) {
    // Only ~40% of trees let a noticeable sunbeam shaft slip through so groves feel dappled
    if (hash(tree.seed, 1, 307) < 0.6) continue;
    if (tree.x < minX || tree.x > maxX || tree.y < minY || tree.y > maxY) continue;

    const phase = hash(tree.seed, 2, 337) * Math.PI * 2;
    // Gentle breeze sway matching the swaying canopy leaves
    const sway = Math.sin(nowMs * 0.0012 + phase) * 2.5;
    const breathe = 0.65 + 0.35 * Math.sin(nowMs * 0.00045 + phase * 1.3);

    // Anchor at the edge of the crown facing away from the sun so light streams from behind/through leaves
    const anchorX = tree.x + sun.shadowDirX * tree.crownRx * 0.42 + sway;
    const anchorY = tree.y - tree.crownRy * 0.15;

    const width = 26 + hash(tree.seed, 3, 317) * 22;
    const length = (90 + hash(tree.seed, 4, 331) * 45) * (0.75 + sun.shadowLength * 0.45);
    const alpha = Math.min(0.14, intensity * sun.shadowStrength * 0.15 * breathe);
    if (alpha <= 0.006) continue;

    out.push({
      x: anchorX,
      y: anchorY,
      width,
      length,
      rotation: sun.beamRotation,
      alpha,
      color,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// 3. Contact Shadow Style (keeps base contact shadows crisp at day, softer at night/rain)
// ---------------------------------------------------------------------------

export interface ShadowStyle {
  offsetX: number;
  offsetY: number;
  alpha: number;
}

export function computeShadowStyle(
  dayNight: DayNightState,
  weatherDarkness: number,
  isInterior: boolean
): ShadowStyle {
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  if (isInterior) {
    return { offsetX: 0, offsetY: 0, alpha: 0.72 };
  }
  const alpha = Math.max(0.42, Math.min(1, dayNight.shadowAlpha * (1 - overcast * 0.32)));
  // Base contact shadow stays directly under the object's feet while projected cast shadows sweep with the sun
  return { offsetX: 0, offsetY: 0, alpha };
}

// ---------------------------------------------------------------------------
// 4. Staggered Dusk / Dawn Lamp & Window Activation
// ---------------------------------------------------------------------------

/**
 * Deterministic 0..1 activation factor for street lanterns & cottage windows.
 * Off (0) at bright midday so glass reflects sky and sun shadows stay crisp;
 * switches on one by one with a gentle warm-up flicker through Golden Hour -> Twilight -> Night.
 */
function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function computeLampActivation(
  dayNight: DayNightState,
  seed: number,
  isInterior: boolean,
  _nowMs = 0
): number {
  if (isInterior) return 1;
  // Monotonic curve of warmLightBoost (zero high-frequency nowMs flutter so lamps never strobe at dusk/dawn)
  // Day=0.32 -> 0, Dawn=0.55 -> ~0.29, Golden=0.78 -> ~0.61, Twilight=1.15 -> 1
  const drive = Math.max(0, Math.min(1, (dayNight.warmLightBoost - 0.34) / 0.72));
  const threshold = 0.14 + hash(seed | 0, 17, 701) * 0.42; // 0.14..0.56 staggered across dusk
  const raw = (drive - threshold) / 0.18;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return smooth01(raw);
}

/**
 * Schmitt-trigger hysteresis for binary sprite texture toggling (lantern_post & cottage windows):
 * switches ON once activation reaches 0.22 and stays ON until activation drops back to <= 0.08,
 * eliminating rapid on/off chatter near transition thresholds.
 */
export function shouldLampBeLit(activation: number, currentlyLit: boolean): boolean {
  return currentlyLit ? activation > 0.08 : activation >= 0.22;
}

/**
 * Emitted lightmap/halo strength aligned with bulb activation so unlit daytime glass never casts
 * a bright ground pool before the lamp catches, and ramps smoothly from 0 without a step jump.
 */
export function computeLampGlowFactor(activation: number): number {
  if (activation <= 0.1) return 0;
  return smooth01((activation - 0.1) / 0.9);
}

/** Every campfire is banked down by day and lit at dusk together, so its flames, glow and embers all switch as one. */
export const FIRE_LIGHT_SEED = 4242;

export type FireLevel = 'full' | 'low' | 'out';

/**
 * The state of a campfire from how well it burns (0..1, see `fireVitality`): full flames, a low guttering fire, or out.
 * Remembers its previous state so it doesn't flicker between two when the value sits on a threshold.
 */
export function fireLevelFor(vitality: number, prev: FireLevel): FireLevel {
  const fullUp = prev === 'full' ? 0.55 : 0.65;
  if (vitality >= fullUp) return 'full';
  const lowUp = prev === 'out' ? 0.2 : 0.1;
  return vitality >= lowUp ? 'low' : 'out';
}

/** How strongly campfires burn right now [0..1]: 0 in daylight, ramping up through dusk, always 1 indoors. */
export function computeFireGlow(dayNight: DayNightState, isInterior: boolean, nowMs = 0): number {
  return computeLampGlowFactor(computeLampActivation(dayNight, FIRE_LIGHT_SEED, isInterior, nowMs));
}

// ---------------------------------------------------------------------------
// 5. Water Reflections (nearby lamp/fire shimmer + sunset/moonlight glints)
// ---------------------------------------------------------------------------

export interface WaterTileAnchor {
  /** World center X of the water tile (px). */
  x: number;
  /** World center Y of the water tile (px). */
  y: number;
  /** Stable integer seed (tile index). */
  seed: number;
}

export interface ReflectionLightInput {
  x: number;
  y: number;
  radius: number;
  color: string;
  intensity: number;
}

export interface WaterReflectionSample {
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  color: string;
}

/**
 * Computes rippling horizontal pixel reflection bars on visible water tiles:
 * warm golden reflections under nearby street lights, campfires, windows & fireflies,
 * plus subtle sunset/moonlight glints across open water.
 */
export function sampleWaterReflections(
  waterTiles: readonly WaterTileAnchor[],
  lights: readonly ReflectionLightInput[],
  dayNight: DayNightState,
  view: ViewRect,
  nowMs: number,
  isInterior = false
): WaterReflectionSample[] {
  if (isInterior || waterTiles.length === 0) return [];
  const pad = 48;
  const minX = view.x - pad;
  const maxX = view.x + view.w + pad;
  const minY = view.y - pad;
  const maxY = view.y + view.h + pad;

  const nightStrength = Math.max(0, Math.min(1, (dayNight.warmLightBoost - 0.4) / 0.9));
  const coolNight = smooth01((dayNight.hazeAlpha - 0.08) / 0.12);
  const warmEdge = !dayNight.sun.aboveHorizon
    ? 0
    : smooth01(Math.max(0, (dayNight.warmLightBoost - 0.38) / 0.32)) * (1 - coolNight);
  const skyGlintStrength = 0.09 + warmEdge * 0.13 + coolNight * 0.15;
  const skyGlintColor =
    coolNight >= 0.5
      ? ART_PALETTE.light.raindrop
      : warmEdge >= 0.35
        ? ART_PALETTE.light.inner
        : ART_PALETTE.water.shimmer;

  const out: WaterReflectionSample[] = [];
  const t = nowMs * 0.0026;

  for (const tile of waterTiles) {
    if (tile.x < minX || tile.x > maxX || tile.y < minY || tile.y > maxY) continue;

    // 1. Reflections from nearby glowing lights (street lanterns, campfires, windows, fireflies)
    let bestLight: ReflectionLightInput | null = null;
    let bestWeight = 0;
    for (const light of lights) {
      if (light.intensity <= 0.05) continue;
      const reach = Math.max(72, light.radius * 1.45);
      const dx = tile.x - light.x;
      const dy = tile.y - light.y;
      const dist = Math.hypot(dx * 1.12, dy < 0 ? dy * 1.25 : dy * 0.88);
      if (dist >= reach) continue;
      const w = (1 - dist / reach) * light.intensity;
      if (w > bestWeight) {
        bestWeight = w;
        bestLight = light;
      }
    }

    const lightFade = smooth01((bestWeight - 0.05) / 0.12);
    if (bestLight && lightFade > 0.01) {
      for (let b = 0; b < 3; b++) {
        const barFade = b < 2 ? 1 : smooth01((bestWeight - 0.28) / 0.18);
        if (barFade <= 0.01) continue;
        const phase = tile.seed * 0.73 + b * 2.1;
        const sway = Math.sin(t * 1.3 + phase) * 2.8;
        const pulse = 0.72 + 0.28 * Math.sin(t * 1.9 + phase * 1.4);
        const width = Math.max(6, Math.round((9 + bestWeight * 11 - b * 2) * pulse));
        const ry = Math.round(tile.y - 8 + b * 8 + Math.sin(t + phase) * 1.2);
        const rx = Math.round(tile.x + sway);
        const alpha = Math.min(0.46, bestWeight * (0.28 + 0.34 * nightStrength) * pulse * lightFade * barFade);
        if (alpha > 0.015) {
          out.push({ x: rx, y: ry, width, height: 2, alpha, color: bestLight.color });
        }
      }
    }

    // 2. Ambient sky / sunset / moonlight shimmer on sparse open water tiles (cross-fades smoothly under warm lights)
    const skyKeep = 1 - lightFade;
    if (skyKeep <= 0.02 || hash(tile.seed, 3, 733) > 0.42) continue;
    const phase = hash(tile.seed, 4, 739) * Math.PI * 2;
    const shimmer = 0.5 + 0.5 * Math.sin(t * 0.9 + phase);
    const glint = Math.max(0, (shimmer - 0.35) / 0.65);
    if (glint <= 0.01) continue;
    const sway = Math.sin(t * 1.1 + phase) * 2.2;
    const width = Math.round(6 + (0.35 + 0.65 * glint) * 8);
    const rx = Math.round(tile.x + (hash(tile.seed, 5, 743) - 0.5) * 10 + sway);
    const ry = Math.round(tile.y + (hash(tile.seed, 6, 751) - 0.5) * 14);
    const alpha = skyGlintStrength * glint * skyKeep;
    if (alpha <= 0.008) continue;
    out.push({
      x: rx,
      y: ry,
      width,
      height: 2,
      alpha,
      color: skyGlintColor,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// 6. Drifting Cloud Shadows (the clouds themselves are too high to be seen)
// ---------------------------------------------------------------------------

export interface CloudShadowSample {
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  /** Which of the cloud shapes cast it. */
  variant: number;
}

const CLOUD_CELL_W = 460;
const CLOUD_CELL_H = 340;
/** Share of clouds thick enough to cast a shadow. */
const SHADOW_SHARE = 0.4;

export const CLOUD_VARIANTS = 3;
export const CLOUD_MASK = { w: 128, h: 64 } as const;

/** Round puffs (centre x, centre y, radius) that make up each cloud shape. */
const PUFFS: ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> = [
  [[36, 36, 18], [52, 28, 22], [78, 26, 23], [96, 37, 18], [66, 40, 20]],
  [[32, 39, 15], [47, 33, 18], [68, 28, 21], [90, 32, 20], [104, 41, 13]],
  [[40, 33, 20], [62, 38, 19], [84, 30, 21], [101, 40, 15], [27, 41, 12]],
];

/** How thick one cloud shape is at each point, 0 to 1, thinning gently to nothing at its edges. Pure. */
export function cloudMask(variant: number): Float32Array {
  const { w, h } = CLOUD_MASK;
  const mask = new Float32Array(w * h);
  const puffs = PUFFS[variant % CLOUD_VARIANTS]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let clear = 1;
      for (const [cx, cy, r] of puffs) {
        // solid out to half the radius, then fading out by one and a quarter radii
        clear *= 1 - smooth01((1.25 - Math.hypot(x - cx, y - cy) / r) / 0.75);
      }
      // and always gone by the border of the picture
      const border = smooth01(Math.min(x, y, w - 1 - x, h - 1 - y) / 8);
      mask[y * w + x] = (1 - clear) * border;
    }
  }
  return mask;
}

/** Every cloud whose shadow is in view, at its place on the ground, drifting on wall-clock time. */
function cloudsInView(view: ViewRect, nowMs: number) {
  const driftX = (nowMs * 0.011) % (CLOUD_CELL_W * 16);
  const driftY = (nowMs * 0.0038) % (CLOUD_CELL_H * 16);

  const startCx = Math.floor((view.x - driftX - CLOUD_CELL_W) / CLOUD_CELL_W);
  const endCx = Math.ceil((view.x + view.w - driftX + CLOUD_CELL_W) / CLOUD_CELL_W);
  const startCy = Math.floor((view.y - driftY - CLOUD_CELL_H) / CLOUD_CELL_H);
  const endCy = Math.ceil((view.y + view.h - driftY + CLOUD_CELL_H) / CLOUD_CELL_H);

  const out: Array<{ x: number; y: number; width: number; height: number; variant: number; wx: number; wy: number }> = [];
  for (let cy = startCy; cy <= endCy; cy++) {
    for (let cx = startCx; cx <= endCx; cx++) {
      const wx = cx & 15, wy = cy & 15;
      if (hash(wx, wy, 809) < 0.42) continue;
      const x = cx * CLOUD_CELL_W + hash(wx, wy, 811) * CLOUD_CELL_W + driftX;
      const y = cy * CLOUD_CELL_H + hash(wx, wy, 821) * CLOUD_CELL_H + driftY;
      const width = 220 + hash(wx, wy, 823) * 190;
      const height = width / 2;
      if (
        x + width * 0.6 < view.x ||
        x - width * 0.6 > view.x + view.w ||
        y + height * 0.6 < view.y ||
        y - height * 0.6 > view.y + view.h
      ) {
        continue;
      }
      const variant = Math.floor(hash(wx, wy, 839) * CLOUD_VARIANTS);
      out.push({ x, y, width, height, variant, wx, wy });
    }
  }
  return out;
}

/**
 * The shadows on the ground: only the thicker clouds cast one, so a shadow passing over is an occasional thing.
 * Rendered into the offscreen multiply lightmap before additive lights so bright lamps cut cleanly through.
 */
export function sampleCloudShadows(
  dayNight: DayNightState,
  weatherDarkness: number,
  isInterior: boolean,
  view: ViewRect,
  nowMs: number
): CloudShadowSample[] {
  if (isInterior || !dayNight.sun.aboveHorizon) return [];
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  // Strongest in bright Day/Golden, softer in Dawn, fades out under full overcast rain
  const strength = dayNight.sun.shadowStrength * (1 - overcast * 0.72);
  if (strength <= 0.08) return [];

  return cloudsInView(view, nowMs)
    .filter((c) => hash(c.wx, c.wy, 829) < SHADOW_SHARE)
    .map(({ x, y, width, height, variant }) => ({ x, y, width, height, variant, alpha: Math.min(0.32, 0.3 * strength) }));
}

// ---------------------------------------------------------------------------
// 7. Dawn & Riverbank Mist Ribbons
// ---------------------------------------------------------------------------

export interface MistAnchor {
  x: number;
  y: number;
  seed: number;
}

export interface MistWispSample {
  x: number;
  y: number;
  width: number;
  height: number;
  alpha: number;
  color: string;
}

/**
 * Low translucent mist wisps hugging riverbanks and damp clearings at Dawn, Twilight/Night, and in Rain.
 * Burns off cleanly during bright midday sun.
 */
export function sampleMistWisps(
  anchors: readonly MistAnchor[],
  dayNight: DayNightState,
  weatherDarkness: number,
  isInterior: boolean,
  view: ViewRect,
  nowMs: number
): MistWispSample[] {
  if (isInterior || anchors.length === 0) return [];
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  // Continuous mist curve across the [0, 1) cycle (no 1-frame snap when dayNight.phase flips!)
  const p = ((dayNight.progress % 1) + 1) % 1;
  const dawnDist = Math.min(Math.abs(p - 0.08), 1 - Math.abs(p - 0.08));
  const dawnBell = smooth01(1 - dawnDist / 0.13) * 0.95;
  const duskNight = smooth01((dayNight.warmLightBoost - 0.62) / 0.58) * 0.68;
  const phaseFactor = Math.max(dawnBell, duskNight);
  const density = Math.min(1, Math.max(phaseFactor, overcast * 0.85));
  if (density <= 0.02) return [];

  const pad = 190;
  const minX = view.x - pad;
  const maxX = view.x + view.w + pad;
  const minY = view.y - pad;
  const maxY = view.y + view.h + pad;

  const color =
    dayNight.phase === 'dawn'
      ? ART_PALETTE.swatch.cream
      : ART_PALETTE.light.raindrop;

  const out: MistWispSample[] = [];
  for (const a of anchors) {
    if (a.x < minX || a.x > maxX || a.y < minY || a.y > maxY) continue;
    const p1 = hash(a.seed, 1, 853);
    const p2 = hash(a.seed, 2, 857);
    const drift = Math.sin(nowMs * (0.00028 + p1 * 0.00018) + p2 * Math.PI * 2) * 28;
    const bob = Math.cos(nowMs * 0.00035 + p1 * 6.28) * 5;
    const breathe = 0.65 + 0.35 * Math.sin(nowMs * 0.00042 + p2 * 5.1);

    const width = 120 + p1 * 90;
    const height = 34 + p2 * 20;
    const alpha = Math.min(0.18, (0.075 + p1 * 0.055) * density * breathe);
    if (alpha <= 0.015) continue;

    out.push({
      x: a.x + drift,
      y: a.y + bob,
      width,
      height,
      alpha,
      color,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 8. Cottage Chimney Smoke
// ---------------------------------------------------------------------------

export interface ChimneyAnchor {
  x: number;
  y: number;
  seed: number;
}

export interface SmokePuffSample {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  color: string;
}

const SMOKE_PUFFS_PER_CHIMNEY = 9;

/**
 * Cozy drifting pixel smoke puffs rising from cottage chimneys.
 * Always gently active, thickening slightly at Dawn, Twilight, Night, and in Rain.
 */
export function sampleChimneySmoke(
  chimneys: readonly ChimneyAnchor[],
  dayNight: DayNightState,
  isRaining: boolean,
  isInterior: boolean,
  nowMs: number,
  windProfile: WindProfile = DEFAULT_WIND_PROFILE
): SmokePuffSample[] {
  if (isInterior || chimneys.length === 0) return [];
  const cozyBoost = Math.min(
    1,
    0.48 + Math.max(isRaining ? 0.42 : 0, smooth01((dayNight.warmLightBoost - 0.34) / 0.8) * 0.52)
  );
  const color =
    dayNight.phase === 'night' || dayNight.phase === 'twilight'
      ? ART_PALETTE.stone.highlight
      : ART_PALETTE.swatch.cream;

  const out: SmokePuffSample[] = [];
  for (let cIdx = 0; cIdx < chimneys.length; cIdx++) {
    const c = chimneys[cIdx]!;
    const w = evaluateWind(nowMs, c.x, windProfile, false);
    for (let i = 0; i < SMOKE_PUFFS_PER_CHIMNEY; i++) {
      const sA = hash(c.seed, i, 877);
      const sB = hash(c.seed, i, 881);
      const lifeMs = 3600 + sA * 1800;
      const offsetMs = (i / SMOKE_PUFFS_PER_CHIMNEY) * lifeMs + sB * 400;
      const age = (((nowMs + offsetMs) % lifeMs) + lifeMs) % lifeMs;
      const u = age / lifeMs; // 0 at flue -> 1 aloft

      const rise = 46 - w.gust * 5 + sA * 24;
      const windCarry = (isRaining ? 28 : 18) + w.gust * 18;
      const windX = windCarry * Math.pow(u, 1.12);
      const curl = Math.sin(u * Math.PI * 2.4 + sB * 6.28) * (3 + u * 5 + w.gust * 1.0);

      const x = Math.round(c.x + (sB - 0.5) * 4 + windX + curl);
      const y = Math.round(c.y - 2 - u * rise);
      const radius = 3.2 + u * 5.8;

      const fadeIn = Math.min(1, u / 0.16);
      const fadeOut = Math.max(0, 1 - Math.max(0, (u - 0.35) / 0.65));
      const alpha = Math.min(0.42, fadeIn * fadeOut * 0.38 * cozyBoost);
      if (alpha <= 0.025) continue;

      out.push({ x, y, radius, alpha, color });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 9. Sunbeam Dust / Pollen Motes
// ---------------------------------------------------------------------------

export interface DustMoteSample {
  x: number;
  y: number;
  size: number;
  alpha: number;
  color: string;
}

const MOTES_PER_BEAM = 5;

/**
 * Tiny golden pollen/dust motes drifting lazily strictly inside active canopy sunbeam shafts.
 */
export function sampleSunbeamMotes(
  sunbeams: readonly SunbeamSample[],
  nowMs: number
): DustMoteSample[] {
  if (sunbeams.length === 0) return [];
  const out: DustMoteSample[] = [];

  for (let bIdx = 0; bIdx < sunbeams.length; bIdx++) {
    const beam = sunbeams[bIdx]!;
    if (beam.alpha <= 0.02) continue;
    // Direction along the beam axis (matches sun.beamRotation = atan2(-dx, dy))
    const axisX = -Math.sin(beam.rotation);
    const axisY = Math.cos(beam.rotation);
    const perpX = axisY;
    const perpY = -axisX;

    for (let i = 0; i < MOTES_PER_BEAM; i++) {
      const sA = hash(bIdx, i, 907);
      const sB = hash(bIdx, i, 911);
      const sC = hash(bIdx, i, 919);

      const cycleMs = 5200 + sA * 3400;
      const u = ((((nowMs + sB * cycleMs) % cycleMs) + cycleMs) % cycleMs) / cycleMs;
      const along = (0.14 + u * 0.74) * beam.length;
      const across =
        (sC - 0.5) * beam.width * 0.68 +
        Math.sin(nowMs * 0.0014 + sA * 6.28 + i) * 4.5;

      const x = Math.round(beam.x + axisX * along + perpX * across);
      const y = Math.round(beam.y + axisY * along + perpY * across);

      const fade = Math.sin(u * Math.PI);
      const twinkle = 0.62 + 0.38 * Math.sin(nowMs * 0.0042 + sB * 12.5);
      const alpha = Math.min(0.85, fade * twinkle * (beam.alpha * 3.8));
      if (alpha <= 0.04) continue;

      out.push({
        x,
        y,
        size: sC > 0.72 ? 2 : 1,
        alpha,
        color: sA > 0.4 ? ART_PALETTE.light.core : ART_PALETTE.light.inner,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 10. Lantern Moths (tiny pixel orbiters around lit street lamps at dusk/night)
// ---------------------------------------------------------------------------

export interface LanternMothSource {
  x: number;
  y: number;
  activation: number;
  seed: number;
}

export interface LanternMothSample {
  x: number;
  y: number;
  size: number;
  alpha: number;
  color: string;
}

/**
 * 2 tiny 1x1 / 2x1 warm-cream pixel moths fluttering around each lit street lantern head at dusk/night.
 */
export function sampleLanternMoths(
  lanterns: readonly LanternMothSource[],
  isRaining: boolean,
  isInterior: boolean,
  nowMs: number
): LanternMothSample[] {
  if (isInterior || isRaining || lanterns.length === 0) return [];
  const out: LanternMothSample[] = [];

  for (const lamp of lanterns) {
    const mothFade = smooth01((lamp.activation - 0.22) / 0.36);
    if (mothFade <= 0.01) continue;
    for (let i = 0; i < 2; i++) {
      const sA = hash(lamp.seed, i, 941);
      const sB = hash(lamp.seed, i, 947);
      const speed = (0.0022 + sA * 0.0014) * (i === 0 ? 1 : -1);
      const angle = nowMs * speed + sB * Math.PI * 2;
      const rx = 7 + sA * 6;
      const ry = 4 + sB * 4;
      const x = Math.round(lamp.x + Math.cos(angle) * rx + Math.sin(angle * 2.1) * 2);
      const y = Math.round(lamp.y + Math.sin(angle * 1.5) * ry);
      const wing = 0.65 + 0.35 * Math.sin(nowMs * 0.022 + sA * 10);
      const alpha = Math.min(0.9, mothFade * wing * 0.85);
      out.push({
        x,
        y,
        size: i === 0 ? 2 : 1,
        alpha,
        color: i === 0 ? ART_PALETTE.swatch.cream : ART_PALETTE.light.core,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 11. Warm / Cool Character Light Tinting
// ---------------------------------------------------------------------------

function lerpChannel(a: number, b: number, t: number): number {
  return Math.max(0, Math.min(255, Math.round(a + (b - a) * t)));
}

/**
 * Computes a subtle 0xRRGGBB tint for a character sprite based on nearby warm light pools
 * vs deep forest twilight/night shade so avatars feel physically grounded in the lighting.
 */
export function computeCharacterLightTint(
  x: number,
  y: number,
  lights: readonly ReflectionLightInput[],
  dayNight: DayNightState,
  isInterior: boolean
): number {
  let warmth = 0;
  for (const light of lights) {
    if (light.intensity <= 0.05) continue;
    const reach = Math.max(48, light.radius * 1.15);
    const dist = Math.hypot(x - light.x, y - light.y);
    if (dist >= reach) continue;
    const falloff = 1 - dist / reach;
    warmth += falloff * falloff * light.intensity;
  }
  warmth = Math.min(1, warmth);

  if (isInterior) {
    const w = Math.min(1, 0.25 + warmth * 0.55);
    const r = lerpChannel(255, 255, w);
    const g = lerpChannel(255, 240, w);
    const b = lerpChannel(255, 214, w);
    return (r << 16) | (g << 8) | b;
  }

  // Night shade coolness when standing far from any warm light source
  const nightness = Math.max(0, Math.min(1, (dayNight.warmLightBoost - 0.55) / 0.85));
  const coolFactor = nightness * (1 - Math.min(1, warmth * 1.35));

  // Start from pure neutral white, tint slightly warm amber in fire/lamp pools, cool moonlit blue in dark shade
  let r = lerpChannel(255, 214, coolFactor * 0.65);
  let g = lerpChannel(255, 224, coolFactor * 0.65);
  let b = lerpChannel(255, 252, coolFactor * 0.65);

  const warmBlend = warmth * (0.28 + 0.42 * nightness);
  r = lerpChannel(r, 255, warmBlend);
  g = lerpChannel(g, 232, warmBlend);
  b = lerpChannel(b, 194, warmBlend);

  return (r << 16) | (g << 8) | b;
}
