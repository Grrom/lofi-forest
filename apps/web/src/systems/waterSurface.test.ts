import { afterEach, describe, expect, it } from 'vitest';
import type { Graphics } from 'pixi.js';
import { isSurfaceWater, setWaterSurface } from './waterSurface';
import { drawSurfaceRing } from '../entities/FishNpc';

describe('ripples stay in the water', () => {
  afterEach(() => setWaterSurface(null));
  // dry tile on the left, open water on the right
  const map = { width: 2, height: 1, tileWidth: 32, tileHeight: 32, water: [-1, 0] };

  const ring = (cx: number, originX = 0) => {
    const xs: number[] = [];
    const g = { rect: (x: number) => (xs.push(x), { fill: () => {} }) } as unknown as Graphics;
    drawSurfaceRing(g, cx, 16, 12, 6, 1, originX, 0);
    return xs;
  };

  it('knows land from water', () => {
    setWaterSurface(map);
    expect(isSurfaceWater(16, 16)).toBe(false);
    expect(isSurfaceWater(48, 16)).toBe(true);
    expect(isSurfaceWater(-5, 16)).toBe(false);
    setWaterSurface({ ...map, water: undefined });
    expect(isSurfaceWater(48, 16)).toBe(false);
  });

  it('cuts off the part of a ring that would cross onto land', () => {
    const whole = ring(36);
    setWaterSurface(map);
    const clipped = ring(36);
    expect(clipped.length).toBeGreaterThan(0);
    expect(clipped.length).toBeLessThan(whole.length);
    expect(Math.min(...clipped)).toBeGreaterThanOrEqual(32);
  });

  it('draws nothing for a ring entirely on land', () => {
    setWaterSurface(map);
    expect(ring(16, -100)).toEqual([]);
  });

  it('clips in world space for graphics that move with their owner', () => {
    setWaterSurface(map);
    expect(Math.min(...ring(-4, 40))).toBeGreaterThanOrEqual(-8);
  });
});
