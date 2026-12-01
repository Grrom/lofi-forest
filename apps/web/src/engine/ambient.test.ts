import { describe, it, expect } from 'vitest';
import {
  GUST_INTERVAL_MS,
  TREE_CLUMPS,
  ellipseRows,
  ember,
  fallingLeaf,
  gustStrength,
  leafOffset,
} from './ambient';

describe('ambient motion', () => {
  it('builds each tree from 12-18 leaf clumps', () => {
    expect(TREE_CLUMPS.length).toBeGreaterThanOrEqual(12);
    expect(TREE_CLUMPS.length).toBeLessThanOrEqual(18);
  });

  it('moves leaf clumps by whole pixels as a wall-clock wave', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 20000; t += 50) {
      const o = leafOffset(100, t);
      expect(Number.isInteger(o.x) && Number.isInteger(o.y)).toBe(true);
      expect(o.x).toBeGreaterThanOrEqual(0);
      expect(o.x).toBeLessThanOrEqual(2);
      expect([0, 1]).toContain(o.y);
      seen.add(`${o.x},${o.y}`);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    const series = (x: number) =>
      Array.from({ length: 32 }, (_, i) => JSON.stringify(leafOffset(x, 3000 + i * 100))).join();
    expect(series(0)).not.toBe(series(60));
  });

  it('gusts periodically', () => {
    expect(gustStrength(1000)).toBeCloseTo(1);
    expect(gustStrength(5000)).toBe(0);
    expect(gustStrength(1000 + GUST_INTERVAL_MS)).toBeCloseTo(1);
  });

  it('keeps leaves and embers on integer pixels', () => {
    const leaf = fallingLeaf(0, 1000)!;
    expect(Number.isInteger(leaf.x) && Number.isInteger(leaf.y)).toBe(true);
    expect(fallingLeaf(0, 5000)).toBeNull();
    expect(ember(2, 600).y).toBeLessThanOrEqual(0);
    expect(Number.isInteger(ember(2, 617).x)).toBe(true);
  });

  it('makes a horizontal ellipse out of pixel rows', () => {
    const rows = ellipseRows(11, 4);
    expect(rows).toHaveLength(8);
    expect(Math.max(...rows.map((r) => r.halfWidth))).toBeGreaterThan(rows[0].halfWidth);
  });
});
