/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CollisionBox, dragBox } from './CollisionBox';

const box = { x: 4, y: 28, w: 20, h: 20 };

describe('dragBox', () => {
  it('moves the box and keeps it on the picture', () => {
    expect(dragBox(box, 'move', 3, -8, 32, 60)).toEqual({ x: 7, y: 20, w: 20, h: 20 });
    expect(dragBox(box, 'move', 99, 99, 32, 60)).toEqual({ x: 12, y: 40, w: 20, h: 20 });
  });

  it('resizes from the held edges without inverting', () => {
    expect(dragBox(box, 'nw', 2, 3, 32, 60)).toEqual({ x: 6, y: 31, w: 18, h: 17 });
    expect(dragBox(box, 'se', 99, 99, 32, 60)).toEqual({ x: 4, y: 28, w: 28, h: 32 });
    expect(dragBox(box, 'w', 99, 99, 32, 60)).toEqual({ x: 23, y: 28, w: 1, h: 20 });
  });
});

describe('CollisionBox', () => {
  beforeEach(() => {
    if (typeof globalThis.PointerEvent === 'undefined') vi.stubGlobal('PointerEvent', MouseEvent);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('reports drags in asset pixels and stops on release', () => {
    const onChange = vi.fn();
    render(<CollisionBox box={box} zoom={4} width={32} height={60} onChange={onChange} />);
    const body = screen.getByTestId('collision-box');
    fireEvent.pointerDown(body, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(body, { clientX: 112, clientY: 92 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 7, y: 26, w: 20, h: 20 });
    fireEvent.pointerUp(body);
    fireEvent.pointerMove(body, { clientX: 140, clientY: 140 });
    expect(onChange).toHaveBeenCalledTimes(1);

    const handle = screen.getByTestId('collision-handle-e');
    fireEvent.pointerDown(handle, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(handle, { clientX: 8, clientY: 40 });
    expect(onChange).toHaveBeenLastCalledWith({ x: 4, y: 28, w: 22, h: 20 });

    fireEvent.keyDown(body, { key: 'ArrowLeft', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith({ x: 4, y: 28, w: 19, h: 20 });
  });
});
