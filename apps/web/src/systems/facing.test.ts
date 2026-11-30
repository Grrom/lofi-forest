import { describe, it, expect } from 'vitest';
import { facingFromVector } from './facing';

describe('facingFromVector', () => {
  it('maps the four axes', () => {
    expect(facingFromVector(1, 0)).toBe('right');
    expect(facingFromVector(-1, 0)).toBe('left');
    expect(facingFromVector(0, 1)).toBe('down');
    expect(facingFromVector(0, -1)).toBe('up');
  });

  it('maps the four diagonals (screen y is down)', () => {
    expect(facingFromVector(-1, -1)).toBe('up-left');
    expect(facingFromVector(1, -1)).toBe('up-right');
    expect(facingFromVector(-1, 1)).toBe('down-left');
    expect(facingFromVector(1, 1)).toBe('down-right');
  });

  it('snaps to the nearest of eight directions', () => {
    // 20° below the x axis is still right; 30° is down-right
    expect(facingFromVector(Math.cos(0.35), Math.sin(0.35))).toBe('right');
    expect(facingFromVector(Math.cos(0.52), Math.sin(0.52))).toBe('down-right');
  });

  it('keeps the fallback when not moving', () => {
    expect(facingFromVector(0, 0, 'up-left')).toBe('up-left');
  });
});
