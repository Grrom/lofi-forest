import { describe, it, expect } from 'vitest';
import {
  moveWithCollision,
  checkCollision,
  circleAABBOverlap,
  isTileSolid,
  touchesWater,
  paceAt,
  WATER_PACE,
  type CollisionMap,
  PLAYER_COLLISION_RADIUS,
} from './collision';

describe('collision system', () => {
  // Acceptance criterion:
  // Tests (collision): moving diagonally into a vertical wall keeps the vertical component; the player never ends up overlapping a solid tile.
  it('moving diagonally into a vertical wall keeps the vertical component; the player never ends up overlapping a solid tile', () => {
    // 4x4 tile map (each tile 16x16 px)
    // Vertical wall at tileX = 2 (x = 32..48) for tileY = 0..3
    const width = 4;
    const height = 4;
    const tileWidth = 16;
    const tileHeight = 16;
    const collision = new Array(width * height).fill(0);

    for (let ty = 0; ty < height; ty++) {
      collision[ty * width + 2] = 1; // Vertical solid wall at x = 32
    }

    const map: CollisionMap = {
      width,
      height,
      tileWidth,
      tileHeight,
      collision,
    };

    // Radius is 5.
    // Start at x = 20, y = 20. Circle right edge is at 25 < 32. Not colliding.
    const startPos = { x: 20, y: 20 };
    expect(checkCollision(startPos.x, startPos.y, PLAYER_COLLISION_RADIUS, map)).toBe(false);

    // Try moving diagonally right-down: dx = +15, dy = +10
    // Unconstrained target would be x = 35 (inside wall!), y = 30.
    const result = moveWithCollision(startPos, 15, 10, map);

    // 1. The vertical component is kept: y must have increased by full dy = 10 (from 20 to 30)
    expect(result.y).toBe(30);

    // 2. The player must stop at or before wall boundary (32 - 5 = 27)
    expect(result.x).toBeLessThanOrEqual(27.001);
    expect(result.x).toBeGreaterThan(startPos.x);

    // 3. The player NEVER ends up overlapping a solid tile
    expect(checkCollision(result.x, result.y, PLAYER_COLLISION_RADIUS, map)).toBe(false);
  });

  it('moving diagonally into a horizontal wall keeps the horizontal component without overlapping', () => {
    // Horizontal wall at tileY = 2 (y = 32..48)
    const width = 4;
    const height = 4;
    const map: CollisionMap = {
      width,
      height,
      tileWidth: 16,
      tileHeight: 16,
      collision: [
        0, 0, 0, 0,
        0, 0, 0, 0,
        1, 1, 1, 1,
        0, 0, 0, 0,
      ],
    };

    const startPos = { x: 10, y: 20 };
    // Move dx = +12, dy = +15 (down into horizontal wall)
    const result = moveWithCollision(startPos, 12, 15, map);

    // Horizontal component kept
    expect(result.x).toBe(22);
    // Vertical stops before y = 32 - 5 = 27
    expect(result.y).toBeLessThanOrEqual(27.001);
    expect(checkCollision(result.x, result.y, PLAYER_COLLISION_RADIUS, map)).toBe(false);
  });

  it('moving into an internal corner stops both axes at boundaries without overlapping', () => {
    // Corner at tileX=2, tileY=2 with walls at X=2 and Y=2
    const width = 4;
    const height = 4;
    const collision = new Array(width * height).fill(0);
    for (let ty = 0; ty < height; ty++) collision[ty * width + 2] = 1;
    for (let tx = 0; tx < width; tx++) collision[2 * width + tx] = 1;

    const map: CollisionMap = {
      width,
      height,
      tileWidth: 16,
      tileHeight: 16,
      collision,
    };

    const startPos = { x: 20, y: 20 };
    const result = moveWithCollision(startPos, 15, 15, map);

    expect(result.x).toBeLessThanOrEqual(27.001);
    expect(result.y).toBeLessThanOrEqual(27.001);
    expect(checkCollision(result.x, result.y, PLAYER_COLLISION_RADIUS, map)).toBe(false);
  });
});

describe('water and swim mechanics', () => {
  /** A 3×1 map: grass | water (bank.W) | open water. */
  function waterMap(): CollisionMap {
    // bank mask -1 = dry, 0..255 = water tile (0 = fully wet centre)
    return {
      width: 3,
      height: 1,
      tileWidth: 32,
      tileHeight: 32,
      collision: [0, 1, 1],
      water: [-1, 0b00010000, 0], // tile 1: bank W mask; tile 2: fully wet
    };
  }

  it('water tiles no longer block movement — the player can walk into them', () => {
    const map = waterMap();
    // Start just left of the water tile boundary (x = 20), walk right 60 steps of 1px
    let x = 20;
    for (let i = 0; i < 60; i++) x = moveWithCollision({ x, y: 16 }, 1, 0, map).x;
    // Should have moved well past the tile boundary (32) into the water
    expect(x).toBeGreaterThan(32);
  });

  it('touchesWater returns true when feet are on a fully-wet tile', () => {
    const map = waterMap();
    // Centre of the third tile (fully wet, bank mask 0 = isWet is true for all positions)
    // We use tile 2 (x = 64..96, centre = 80) — but that tile has bank mask 0 which means no land at all,
    // so isWet(...) returns true.  Test at centre of that tile.
    expect(touchesWater(80, 16, map)).toBe(true);
  });

  it('touchesWater returns false when feet are on a dry tile', () => {
    const map = waterMap();
    expect(touchesWater(16, 16, map)).toBe(false);
  });

  it('paceAt returns WATER_PACE when feet are on a fully-wet tile', () => {
    const map = waterMap();
    expect(paceAt(80, 16, map)).toBe(WATER_PACE);
  });

  it('paceAt returns normal pace on dry land', () => {
    const map = waterMap();
    expect(paceAt(16, 16, map)).toBe(1);
  });
});
