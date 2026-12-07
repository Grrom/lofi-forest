import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LightOverlay, dragLight, type EditableLight } from './LightOverlay';

const baseLight: EditableLight = {
  kind: 'point',
  x: 16,
  y: 20,
  radius: 40,
  color: '#ff9d42',
  intensity: 1,
  spillDx: 0,
  spillDy: 14,
};

describe('LightOverlay', () => {
  beforeEach(() => {
    if (typeof globalThis.PointerEvent === 'undefined') vi.stubGlobal('PointerEvent', MouseEvent);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  it('moves center, resizes radius along all cardinal edges, resizes beam length, and moves spill', () => {
    expect(dragLight(baseLight, 'move', 5, -3)).toMatchObject({ x: 21, y: 17, radius: 40, spillDx: 0, spillDy: 14 });
    expect(dragLight(baseLight, 'e', 10, 0).radius).toBe(50);
    expect(dragLight(baseLight, 'w', -8, 0).radius).toBe(48);
    expect(dragLight(baseLight, 's', 0, 6).radius).toBe(46);
    expect(dragLight(baseLight, 'n', 0, -12).radius).toBe(52);
    expect(dragLight(baseLight, 'e', -999, 0).radius).toBe(1);
    expect(dragLight(baseLight, 'spill', 6, 4)).toMatchObject({ x: 16, y: 20, spillDx: 6, spillDy: 18 });

    const beam: EditableLight = { ...baseLight, kind: 'beam', radius: 48 };
    expect(dragLight(beam, 'beam-end', 0, 12).radius).toBe(60);
    expect(dragLight(beam, 'beam-end', 0, -999).radius).toBe(8);
  });

  it('drags center, radius handle, and spill handle scaled by preview zoom', () => {
    const onChange = vi.fn();
    const onSelect = vi.fn();
    render(
      <LightOverlay
        lights={[baseLight]}
        selectedIndex={0}
        zoom={4}
        onSelect={onSelect}
        onChange={onChange}
      />
    );

    // Drag center by +12 screen px at 4x zoom -> +3 asset px
    const moveHandle = screen.getByTestId('light-move-0');
    fireEvent.pointerDown(moveHandle, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(moveHandle, { clientX: 112, clientY: 92, pointerId: 1 });
    fireEvent.pointerUp(moveHandle, { pointerId: 1 });
    expect(onChange).toHaveBeenLastCalledWith(0, expect.objectContaining({ x: 19, y: 18 }));

    // Drag east handle outward by +20 screen px at 4x zoom -> radius +5
    const east = screen.getByTestId('light-handle-0-e');
    fireEvent.pointerDown(east, { clientX: 200, clientY: 100, pointerId: 2 });
    fireEvent.pointerMove(east, { clientX: 220, clientY: 100, pointerId: 2 });
    fireEvent.pointerUp(east, { pointerId: 2 });
    expect(onChange).toHaveBeenLastCalledWith(0, expect.objectContaining({ radius: 45 }));

    // Drag spill handle by (-8, +16) screen px at 4x zoom -> spillDx -2, spillDy +4
    const spill = screen.getByTestId('light-spill-0');
    fireEvent.pointerDown(spill, { clientX: 100, clientY: 150, pointerId: 3 });
    fireEvent.pointerMove(spill, { clientX: 92, clientY: 166, pointerId: 3 });
    fireEvent.pointerUp(spill, { pointerId: 3 });
    expect(onChange).toHaveBeenLastCalledWith(0, expect.objectContaining({ spillDx: -2, spillDy: 18 }));
  });

  it('nudges with arrow keys and resizes radius with Shift+Arrow', () => {
    const onChange = vi.fn();
    render(
      <LightOverlay
        lights={[baseLight]}
        selectedIndex={0}
        zoom={2}
        onSelect={() => {}}
        onChange={onChange}
      />
    );

    const moveHandle = screen.getByTestId('light-move-0');
    fireEvent.keyDown(moveHandle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(0, expect.objectContaining({ x: 17, y: 20 }));

    fireEvent.keyDown(moveHandle, { key: 'ArrowRight', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith(0, expect.objectContaining({ radius: 41 }));
  });
});
