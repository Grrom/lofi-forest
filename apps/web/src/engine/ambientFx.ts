// Pure, Pixi-free wall-clock atmospheric FX math:
// canopy-edge sunbeams aligned to the real sun arc, rising fire embers, and contact shadow styles.

import { ART_PALETTE } from '@lofi/shared';
import type { DayNightState, SunState } from './dayNight';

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
  nowMs: number
): EmberSample[] {
  if (sources.length === 0) return [];
  const out: EmberSample[] = [];

  for (let sIdx = 0; sIdx < sources.length; sIdx++) {
    const src = sources[sIdx]!;
    const strength = Math.max(0, Math.min(2, src.intensity ?? 1));
    if (strength <= 0.05) continue;

    for (let i = 0; i < EMBERS_PER_FIRE; i++) {
      const seedA = hash(sIdx, i, 201);
      const seedB = hash(sIdx, i, 211);
      const seedC = hash(sIdx, i, 223);
      const lifeMs = 1500 + seedA * 1200;
      const offsetMs = seedB * lifeMs;
      const age = (((nowMs + offsetMs) % lifeMs) + lifeMs) % lifeMs;
      const u = age / lifeMs; // 0 at base -> 1 at top

      const rise = 28 + seedC * 24;
      const driftX = (8 + seedA * 10) * u + Math.sin(u * Math.PI * 3 + seedB * 6.28) * 3.5;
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
  if (!sun.aboveHorizon || intensity <= 0.02 || canopies.length === 0) return [];

  const pad = 160;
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
