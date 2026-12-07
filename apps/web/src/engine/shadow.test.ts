import { describe, it, expect } from 'vitest';
import { ellipseRows, SHADOW_LAYERS, SHADOW_LAYER_ALPHA } from './shadow';

describe('contact shadow', () => {
  it('is a horizontal ellipse of whole-pixel rows, widest in the middle', () => {
    const rows = ellipseRows(7, 3);
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => Number.isInteger(r.y) && Number.isInteger(r.halfWidth))).toBe(true);
    expect(Math.max(...rows.map((r) => r.halfWidth))).toBe(7);
    expect(rows[0].halfWidth).toBeLessThan(rows[3].halfWidth);
    expect(rows[0].halfWidth).toBe(rows[5].halfWidth);
  });
});

describe('soft shadow layers', () => {
  it('shrink inwards and stack up to the palette shadow strength', () => {
    expect(SHADOW_LAYERS.map((l) => l.grow)).toEqual([...SHADOW_LAYERS.map((l) => l.grow)].sort((a, b) => b - a));
    expect(1 - (1 - SHADOW_LAYER_ALPHA) ** SHADOW_LAYERS.length).toBeCloseTo(0.35);
  });
});
