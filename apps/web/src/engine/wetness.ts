// Pure, Pixi-free "how wet is the world" model. Rain soaks the ground, the soak lingers, and a lot of things read it:
// the ground darkens, puddles form, trees drip, a campfire drowns, critters come out. One number, many readers, so no
// feature needs its own rain logic. Wall-clock driven: it advances by the time between steps, never by frame counts.

/** Seconds of full downpour it takes to soak the ground through (lighter rain takes longer: see `soakRate`). */
export const SOAK_FILL_SEC = 240;

/**
 * How long ground at each soak level takes to dry out completely, in seconds, joined by straight lines. A light shower
 * is gone in about a minute; ground soaked through by a long downpour keeps its puddles for several minutes, and the
 * wetter it is the slower the last of it goes.
 */
export const DRY_TIMES: readonly (readonly [soak: number, seconds: number])[] = [
  [0, 0],
  [0.25, 60],
  [0.6, 180],
  [1, 420],
];

/** Longest single step the model integrates in one go (seconds); a longer gap is split into steps of this size. */
const MAX_SUBSTEP_SEC = 1;
/** A gap longer than this (a tab left in the background, say) is treated as this long. */
const MAX_GAP_SEC = 900;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth01 = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

/** How fast rain at `intensity` (0..1) soaks the ground, in soak per second. Harder rain soaks much faster than light. */
export function soakRate(intensity: number): number {
  return Math.pow(clamp01(intensity), 1.3) / SOAK_FILL_SEC;
}

/** Seconds ground at `soak` would take to dry completely if the rain stopped now. */
export function dryingSeconds(soak: number): number {
  const s = clamp01(soak);
  for (let k = 1; k < DRY_TIMES.length; k++) {
    const [s1, t1] = DRY_TIMES[k]!;
    if (s <= s1) {
      const [s0, t0] = DRY_TIMES[k - 1]!;
      return t0 + ((s - s0) / (s1 - s0)) * (t1 - t0);
    }
  }
  return DRY_TIMES[DRY_TIMES.length - 1]![1];
}

/** Seconds it takes to lose one whole unit of soak at this level: the slope of the drying curve there. */
function drySecondsPerUnit(soak: number): number {
  const s = clamp01(soak);
  for (let k = 1; k < DRY_TIMES.length; k++) {
    const [s1, t1] = DRY_TIMES[k]!;
    if (s <= s1 + 1e-9) {
      const [s0, t0] = DRY_TIMES[k - 1]!;
      return (t1 - t0) / (s1 - s0);
    }
  }
  const [s0, t0] = DRY_TIMES[DRY_TIMES.length - 2]!;
  const [s1, t1] = DRY_TIMES[DRY_TIMES.length - 1]!;
  return (t1 - t0) / (s1 - s0);
}

export class WetnessModel {
  /** 0 bone dry .. 1 soaked through. */
  public soak = 0;
  private lastMs: number | null = null;

  /** Advance to `nowMs` with the outdoor rain at `intensity` (0 when it isn't raining). */
  public step(nowMs: number, intensity: number): number {
    if (this.lastMs === null) {
      this.lastMs = nowMs;
      return this.soak;
    }
    let remaining = Math.max(0, Math.min(MAX_GAP_SEC, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    while (remaining > 1e-9) {
      const dt = Math.min(MAX_SUBSTEP_SEC, remaining);
      remaining -= dt;
      if (intensity > 0) {
        this.soak = Math.min(1, this.soak + soakRate(intensity) * dt);
      } else if (this.soak > 0) {
        this.soak = Math.max(0, this.soak - dt / drySecondsPerUnit(this.soak));
      }
    }
    return this.soak;
  }

  public reset(soak = 0): void {
    this.soak = clamp01(soak);
    this.lastMs = null;
  }
}

/** How dark and glossy the ground surfaces look: they darken quickly in the first rain, then hold. */
export function groundWetness(soak: number): number {
  return smooth01(soak / 0.35);
}

/** How much of the puddle spots hold water: none until the ground is properly wet, all of them when soaked through. */
export function puddleCoverage(soak: number): number {
  return smooth01((soak - 0.2) / 0.6);
}

/** 0..1 size of a puddle with its own `threshold` (0..1) at a puddle coverage: low spots fill first, shallow ones last. */
export function puddleSize(coverage: number, threshold: number): number {
  return smooth01((coverage - threshold * 0.8) / 0.2);
}

/** How well a campfire burns in the wet: full on dry ground, guttering as the ground gets damp, and out well before it is soaked. */
export function fireVitality(soak: number): number {
  return 1 - smooth01((soak - 0.1) / 0.25);
}
