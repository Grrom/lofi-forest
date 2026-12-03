import { describe, expect, it } from 'vitest';
import { WOOD_WALL_SIZES, wallLook, woodWall, type WoodWallKind } from './woodWalls';

const at = (...walls: [number, number][]) => (dx: number, dy: number) => walls.some(([x, y]) => x === dx && y === dy);

describe('wooden walls', () => {
  it('join side by side, and only the face is full width', () => {
    for (const kind of Object.keys(WOOD_WALL_SIZES) as WoodWallKind[]) {
      const { w, h } = WOOD_WALL_SIZES[kind];
      const face = woodWall(kind), edge = woodWall(kind, 'side');
      expect([face.w, face.h, edge.w, edge.h]).toEqual([w, h, w, h]);
      for (let y = 0; y < h; y++) expect([face.alphaAt(0, y), face.alphaAt(31, y), edge.alphaAt(0, y)]).toEqual([255, 255, 0]);
    }
  });

  it('shows the edge only for a run going north-south', () => {
    expect(wallLook(at())).toBe('front');
    expect(wallLook(at([0, 1]))).toBe('side');
    expect(wallLook(at([0, 1], [1, 0]))).toBe('corner');
    expect(woodWall('wall_wood', 'corner').data).not.toEqual(woodWall('wall_wood').data);
    expect(wallLook(at([0, -1]))).toBe('front');
  });
});
