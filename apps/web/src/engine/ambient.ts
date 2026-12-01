/** Wall-clock environmental motion: wind, falling leaves, embers (pure, no Pixi). */

export function ellipseRows(rx: number, ry: number): Array<{ y: number; halfWidth: number }> {
  const rows: Array<{ y: number; halfWidth: number }> = [];
  for (let y = -ry; y < ry; y++) {
    const halfWidth = Math.round(rx * Math.sqrt(1 - ((y + 0.5) / ry) ** 2));
    if (halfWidth > 0) rows.push({ y, halfWidth });
  }
  return rows;
}

export const WIND_PERIOD_MS = 1600;
export const GUST_INTERVAL_MS = 9000;
export const GUST_DURATION_MS = 2000;
/** Phase lag per pixel of x, so the wave travels downwind (towards +x). */
const WAVE_NUMBER = 0.04;
const ORBIT: ReadonlyArray<{ x: number; y: number }> = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** 0..1 strength of the periodic wind gust. */
export function gustStrength(nowMs: number): number {
  const t = nowMs % GUST_INTERVAL_MS;
  return t < GUST_DURATION_MS ? Math.sin((t / GUST_DURATION_MS) * Math.PI) : 0;
}

/**
 * Offset of one leaf clump: a 1px orbit on an integer 2×2 grid, with an extra
 * downwind push at the peak of a gust.
 */
export function leafOffset(worldX: number, nowMs: number): { x: number; y: number } {
  const phase = (nowMs / WIND_PERIOD_MS) * Math.PI * 2 - worldX * WAVE_NUMBER;
  const step = ORBIT[((Math.floor(phase / (Math.PI / 2)) % 4) + 4) % 4];
  const push = gustStrength(nowMs - worldX * 2) > 0.5 ? 1 : 0;
  return { x: step.x + push, y: step.y };
}

export interface ClumpSpec {
  x: number;
  y: number;
  variant: number;
}

/** Fixed canopy layout relative to the trunk base, painted back to front. */
export const TREE_CLUMPS: ReadonlyArray<ClumpSpec> = [
  [-14, -108], [10, -110], [-30, -94], [-4, -98], [24, -94],
  [-34, -76], [-16, -82], [12, -84], [32, -74], [-24, -62],
  [2, -68], [22, -60], [-8, -54], [10, -50],
].map(([x, y], i) => ({ x, y, variant: i % 3 }));

export const LEAF_CYCLE_MS = 6000;
const LEAF_FALL_MS = 3500;

/** A 2×2 leaf drifting from the canopy to the ground, or null between falls. */
export function fallingLeaf(seed: number, nowMs: number): { x: number; y: number } | null {
  const t = (nowMs + seed * 1371) % LEAF_CYCLE_MS;
  if (t >= LEAF_FALL_MS) return null;
  const p = t / LEAF_FALL_MS;
  const startX = ((seed * 29) % 61) - 30;
  return {
    x: Math.round(startX + p * 28 + Math.sin(p * Math.PI * 5 + seed) * 4),
    y: Math.round(-60 + p * 60),
  };
}

export const EMBER_LIFE_MS = 1200;

/** A 1×1 ember rising from a fire, relative to the flame. */
export function ember(seed: number, nowMs: number): { x: number; y: number } {
  const t = (nowMs + seed * 397) % EMBER_LIFE_MS;
  const p = t / EMBER_LIFE_MS;
  return {
    x: Math.round(((seed * 7) % 11) - 5 + Math.sin(p * Math.PI * 3 + seed) * 2),
    y: Math.round(-p * 28),
  };
}
