/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { CollisionPoint } from '@lofi/shared';
import { CollisionShape, boundsOf, moveShape } from './CollisionShape';

const triangle: CollisionPoint[] = [[4, 4], [20, 4], [4, 20]];

describe('CollisionShape', () => {
  beforeEach(() => {
    if (typeof globalThis.PointerEvent === 'undefined') vi.stubGlobal('PointerEvent', MouseEvent);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps a moved shape on the picture', () => {
    expect(boundsOf(triangle)).toEqual({ x: 4, y: 4, w: 16, h: 16 });
    expect(moveShape(triangle, 99, -99, 32, 32)).toEqual([[16, 0], [32, 0], [16, 16]]);
  });

  it('moves, adds and removes corners', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CollisionShape points={triangle} zoom={4} width={32} height={32} onChange={onChange} />
    );
    fireEvent.pointerDown(screen.getByLabelText('Corner 2'), { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 8, clientY: 12 });
    expect(onChange).toHaveBeenLastCalledWith([[4, 4], [22, 7], [4, 20]]);
    fireEvent.pointerUp(window);
    fireEvent.pointerMove(window, { clientX: 40, clientY: 40 });
    expect(onChange).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByTestId('collision-mid-0'), { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 0, clientY: -8 });
    expect(onChange).toHaveBeenLastCalledWith([[4, 4], [12, 2], [20, 4], [4, 20]]);
    fireEvent.pointerUp(window);

    // a triangle keeps its corners; four can lose one
    onChange.mockClear();
    fireEvent.doubleClick(screen.getByLabelText('Corner 1'));
    expect(onChange).not.toHaveBeenCalled();
    rerender(
      <CollisionShape points={[...triangle, [2, 10]]} zoom={4} width={32} height={32} onChange={onChange} />
    );
    fireEvent.doubleClick(screen.getByLabelText('Corner 4'));
    expect(onChange).toHaveBeenLastCalledWith(triangle);
  });
});
