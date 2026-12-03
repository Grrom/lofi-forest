import { describe, expect, it } from 'vitest';
import { checkCollision, moveWithCollision, steerAround, type CollisionMap } from './collision';

const field = (boxes: CollisionMap['boxes']): CollisionMap => ({
  width: 10,
  height: 10,
  tileWidth: 32,
  tileHeight: 32,
  collision: new Array(100).fill(0),
  boxes,
});

/** Hold "up" from (x, y) for a while, as the player does. */
function walkUp(map: CollisionMap, x: number, y: number) {
  let pos = { x, y };
  for (let i = 0; i < 80; i++) {
    const heading = steerAround(pos, 0, -1, map);
    pos = moveWithCollision(pos, heading.x * 2, heading.y * 2, map);
    expect(checkCollision(pos.x, pos.y, 10, map)).toBe(false);
  }
  return pos;
}

describe('steering round obstacles', () => {
  it('goes round something small, by the nearer side', () => {
    const map = field([{ x: 150, y: 150, w: 20, h: 20 }]);
    const left = walkUp(map, 154, 220);
    expect(left.y).toBeLessThan(140);
    expect(left.x).toBeLessThan(154);
    const right = walkUp(map, 166, 220);
    expect(right.y).toBeLessThan(140);
    expect(right.x).toBeGreaterThan(166);
  });

  it('walks straight into a wide wall without sliding along it', () => {
    const map = field([{ x: 60, y: 150, w: 200, h: 20 }]);
    const pos = walkUp(map, 160, 220);
    expect(pos.x).toBe(160);
    expect(pos.y).toBeCloseTo(180, 0);
  });

  it('leaves a clear heading alone', () => {
    expect(steerAround({ x: 100, y: 100 }, 3, 0, field([]))).toEqual({ x: 1, y: 0 });
  });
});
