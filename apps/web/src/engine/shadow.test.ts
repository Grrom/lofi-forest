import { describe, it, expect } from 'vitest';
import { ellipseRows } from './shadow';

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
