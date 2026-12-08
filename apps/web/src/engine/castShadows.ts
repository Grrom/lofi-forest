// Pure, Pixi-free 2D sprite-silhouette shadow projection for BOTH the directional
// Sun arc and 360-degree radial point/fire lights (campfires, lanterns, etc.).

import type { SunState } from './dayNight';
import type { ViewRect } from './ambientFx';

export interface SilhouetteCaster<TSource = unknown> {
  /** Backing sprite/object reference (opaque to pure projection math). */
  source: TSource;
  /** World X where the object meets the ground (foot center). */
  footX: number;
  /** World Y where the object meets the ground (footY / baseY). */
  footY: number;
  /** Normalized anchor inside the sprite texture corresponding to (footX, footY). */
  anchorX: number;
  anchorY: number;
  /** Horizontal flip of the source sprite (1 or -1). */
  flipX?: number;
  /** Optional base scale of the source sprite (default 1). */
  baseScaleX?: number;
  baseScaleY?: number;
  /** Optional local vertical lift above ground (e.g. jumping character). */
  liftPx?: number;
  /** Category for tuning shadow reach (e.g. tall trees vs low chairs). */
  kind?: 'tree' | 'building' | 'prop' | 'character';
}

export interface PointLightShadowSource {
  x: number;
  y: number;
  radius: number;
  strength: number;
  /** Dominance weight over Sun and other lights (0..5, default 1; 0 disables shadow casting). */
  shadowWeight?: number;
  /** Live flame flicker multiplier (~0.9..1.15) that animates shadow reach, opacity & boundary edge. */
  flickerScale?: number;
}

export interface SilhouetteTransform {
  scaleX: number;
  scaleY: number;
  skewX: number;
}

export interface ProjectedSilhouette<TSource = unknown> {
  source: TSource;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  alpha: number;
}

/**
 * Exact affine sprite transform (scaleX, scaleY, skewX) mapping every sprite pixel
 * at height `v` above its ground foot `(0, 0)` onto ground offset `(v * sx, v * sy)`.
 * Verified against PixiJS v8 Matrix: c = sin(skewX) * scaleY = -sx, d = cos(skewX) * scaleY = -sy.
 */
export function computeSilhouetteTransform(
  sx: number,
  sy: number,
  flipX = 1,
  baseScaleX = 1,
  baseScaleY = 1
): SilhouetteTransform {
  // Guard purely horizontal casts so a side-lit shadow retains readable 2D silhouette thickness
  const safeSy = Math.abs(sy) < 0.14 ? (sy >= 0 ? 0.14 : -0.14) : sy;
  const mag = Math.hypot(sx, safeSy);
  return {
    scaleX: flipX * baseScaleX,
    scaleY: -mag * baseScaleY,
    skewX: Math.atan2(sx, safeSy),
  };
}

function inView(x: number, y: number, view: ViewRect | null, pad: number): boolean {
  if (!view) return true;
  return x >= view.x - pad && x <= view.x + view.w + pad && y >= view.y - pad && y <= view.y + view.h + pad;
}

/**
 * Projects actual sprite silhouettes away from the physical sun arc.
 * Stretches long at Dawn & Golden Hour, shortens near Noon, and fades out in Rain/Night/Indoors.
 */
export function projectSunSilhouettes<TSource>(
  casters: readonly SilhouetteCaster<TSource>[],
  sun: SunState,
  weatherDarkness: number,
  isInterior: boolean,
  view: ViewRect | null = null
): ProjectedSilhouette<TSource>[] {
  if (isInterior || !sun.aboveHorizon || sun.shadowStrength <= 0.02) return [];
  const overcast = Math.max(0, Math.min(1, weatherDarkness));
  const effStrength = sun.shadowStrength * (1 - overcast * 0.85);
  if (effStrength <= 0.02) return [];

  const out: ProjectedSilhouette<TSource>[] = [];
  const baseAlpha = Math.min(0.32, 0.28 * effStrength);

  for (const c of casters) {
    if (!inView(c.footX, c.footY, view, 240)) continue;

    // Slightly calmer vertical stretch on huge buildings/trees so silhouettes stay crisp & grounded
    const kindFactor = c.kind === 'building' ? 0.36 : c.kind === 'tree' ? 0.42 : c.kind === 'prop' ? 0.88 : 0.6;
    const reach = kindFactor * sun.shadowLength;
    const sx = sun.shadowDirX * reach;
    const sy = sun.shadowDirY * 0.56 * reach;

    const lift = c.liftPx ?? 0;
    const liftScale = lift > 0 ? Math.max(0.65, 1 - lift / 90) : 1;
    const tf = computeSilhouetteTransform(
      sx * liftScale,
      sy * liftScale,
      c.flipX ?? 1,
      c.baseScaleX ?? 1,
      c.baseScaleY ?? 1
    );

    out.push({
      source: c.source,
      x: c.footX + sun.shadowDirX * lift * 0.35,
      y: c.footY + sun.shadowDirY * lift * 0.2,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      scaleX: tf.scaleX,
      scaleY: tf.scaleY,
      skewX: tf.skewX,
      alpha: baseAlpha * liftScale,
    });
  }

  return out;
}

/**
 * Projects 360-degree sprite silhouettes directly away from every nearby campfire or point light.
 * Chairs, boulders, trees, and players cast their actual shapes outward from the flames.
 */
export function projectPointLightSilhouettes<TSource>(
  casters: readonly SilhouetteCaster<TSource>[],
  lights: readonly PointLightShadowSource[],
  nightFactor: number,
  view: ViewRect | null = null
): ProjectedSilhouette<TSource>[] {
  if (lights.length === 0 || casters.length === 0) return [];
  const nf = Math.max(0, Math.min(1, nightFactor));
  const out: ProjectedSilhouette<TSource>[] = [];

  for (const light of lights) {
    if (light.strength <= 0.05 || light.radius <= 8) continue;
    const maxDist = light.radius * 1.18;
    if (!inView(light.x, light.y, view, maxDist + 120)) continue;

    for (const c of casters) {
      const dx = c.footX - light.x;
      const dy = c.footY - light.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 6 || dist >= maxDist) continue;

      const dirX = dx / dist;
      const dirY = dy / dist;
      const prox = 1 - dist / maxDist;

      const kindFactor = c.kind === 'building' ? 0.35 : c.kind === 'tree' ? 0.48 : c.kind === 'prop' ? 1.05 : 0.76;
      const reach = kindFactor * (0.55 + 0.85 * prox);
      const sx = dirX * reach;
      const sy = dirY * 0.68 * reach;

      const alpha = Math.min(0.38, prox * (0.12 + 0.3 * nf) * light.strength);
      if (alpha <= 0.025) continue;

      const lift = c.liftPx ?? 0;
      const liftScale = lift > 0 ? Math.max(0.65, 1 - lift / 90) : 1;
      const tf = computeSilhouetteTransform(
        sx * liftScale,
        sy * liftScale,
        c.flipX ?? 1,
        c.baseScaleX ?? 1,
        c.baseScaleY ?? 1
      );

      out.push({
        source: c.source,
        x: c.footX + dirX * lift * 0.3,
        y: c.footY + dirY * lift * 0.2,
        anchorX: c.anchorX,
        anchorY: c.anchorY,
        scaleX: tf.scaleX,
        scaleY: tf.scaleY,
        skewX: tf.skewX,
        alpha: alpha * liftScale,
      });
    }
  }

  return out;
}

export interface DominantShadowOptions {
  sun: SunState;
  weatherDarkness: number;
  isInterior: boolean;
  lights: readonly PointLightShadowSource[];
  nightFactor: number;
  view?: ViewRect | null;
}

/**
 * Projects at most ONE silhouette shadow per caster from the strongest / closest light source.
 * Competing lights disperse (wash out) weaker shadows and softly lighten the winning shadow
 * proportional to their fill irradiance — avoiding messy crossed double shadows.
 */
export function projectDominantSilhouettes<TSource>(
  casters: readonly SilhouetteCaster<TSource>[],
  opts: DominantShadowOptions
): ProjectedSilhouette<TSource>[] {
  const { sun, isInterior, lights, view = null } = opts;
  const overcast = Math.max(0, Math.min(1, opts.weatherDarkness));
  const nf = Math.max(0, Math.min(1, opts.nightFactor));
  const sunEff = !isInterior && sun.aboveHorizon ? sun.shadowStrength * (1 - overcast * 0.85) : 0;

  if (sunEff <= 0.02 && lights.length === 0) return [];

  const out: ProjectedSilhouette<TSource>[] = [];

  for (const c of casters) {
    if (!inView(c.footX, c.footY, view, 240)) continue;

    let bestE = 0;
    let secondE = 0;
    let totalE = 0;
    let bestSx = 0;
    let bestSy = 0;
    let bestDirX = 0;
    let bestDirY = 0;
    let bestBaseAlpha = 0;

    // 1. Directional Sun candidate (steady)
    if (sunEff > 0.02) {
      const sunE = sunEff * 0.72;
      totalE += sunE;
      bestE = sunE;
      const kindFactor = c.kind === 'building' ? 0.36 : c.kind === 'tree' ? 0.42 : c.kind === 'prop' ? 0.88 : 0.6;
      const reach = kindFactor * sun.shadowLength;
      bestSx = sun.shadowDirX * reach;
      bestSy = sun.shadowDirY * 0.56 * reach;
      bestDirX = sun.shadowDirX;
      bestDirY = sun.shadowDirY;
      bestBaseAlpha = Math.min(0.32, 0.28 * sunEff);
    }

    // 2. Competing local point / fire light candidates (weighted by editable shadowWeight + lively flame flicker)
    for (const light of lights) {
      const weight = light.shadowWeight ?? 1;
      if (weight <= 0 || light.strength <= 0.05 || light.radius <= 8) continue;
      const flicker = light.flickerScale ?? 1;
      const effRadius = light.radius * (1 + (flicker - 1) * 0.45);
      const maxDist = effRadius * 1.18;
      const dx = c.footX - light.x;
      const dy = c.footY - light.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 6 || dist >= maxDist) continue;

      const prox = 1 - dist / maxDist;
      const lightE = (prox * 1.45 + prox * prox * 1.75) * light.strength * weight * (0.62 + 0.68 * nf) * (1 + (flicker - 1) * 0.35);
      totalE += lightE;

      if (lightE > bestE) {
        secondE = bestE;
        bestE = lightE;
        const dirX = dx / dist;
        const dirY = dy / dist;
        const kindFactor = c.kind === 'building' ? 0.35 : c.kind === 'tree' ? 0.48 : c.kind === 'prop' ? 1.05 : 0.76;
        const reach = kindFactor * (0.55 + 0.85 * prox) * (1 + (flicker - 1) * 0.65);
        bestSx = dirX * reach;
        bestSy = dirY * 0.68 * reach;
        bestDirX = dirX;
        bestDirY = dirY;
        bestBaseAlpha = Math.min(0.4, prox * (0.22 + 0.2 * nf) * light.strength * (1 + (flicker - 1) * 0.5));
      } else if (lightE > secondE) {
        secondE = lightE;
      }
    }

    if (bestE <= 0.02 || bestBaseAlpha <= 0.02) continue;

    // Smooth handoff & fill dispersion: when two lights are nearly equal in strength, they wash each other out
    // smoothly through zero instead of abruptly snapping direction.
    const otherE = Math.max(0, totalE - bestE);
    const dominance = Math.min(1, (bestE - secondE) / Math.max(0.001, bestE * 0.45));
    const fillDispersion = (bestE / (bestE + otherE * 0.42)) * dominance;
    const lift = c.liftPx ?? 0;
    const liftScale = lift > 0 ? Math.max(0.65, 1 - lift / 90) : 1;
    const alpha = bestBaseAlpha * fillDispersion * liftScale;
    if (alpha <= 0.02) continue;

    const tf = computeSilhouetteTransform(
      bestSx * liftScale,
      bestSy * liftScale,
      c.flipX ?? 1,
      c.baseScaleX ?? 1,
      c.baseScaleY ?? 1
    );

    out.push({
      source: c.source,
      x: c.footX + bestDirX * lift * 0.32,
      y: c.footY + bestDirY * lift * 0.2,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      scaleX: tf.scaleX,
      scaleY: tf.scaleY,
      skewX: tf.skewX,
      alpha,
    });
  }

  return out;
}
