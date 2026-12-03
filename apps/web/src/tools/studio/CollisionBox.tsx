import React, { useRef } from 'react';

export type Box = { x: number; y: number; w: number; h: number };
/** Which part is held: the whole box, or the edges named by compass letters. */
export type BoxHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const HANDLES: Exclude<BoxHandle, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const HANDLE_PX = 8;

/**
 * The box after dragging `handle` by (dx, dy) asset pixels. It stays on the picture (a box typed in beyond it keeps its
 * reach) and never gets thinner than one pixel.
 */
export function dragBox(box: Box, handle: BoxHandle, dx: number, dy: number, width: number, height: number): Box {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  let left = box.x, top = box.y, right = box.x + box.w, bottom = box.y + box.h;
  const minX = Math.min(0, left), minY = Math.min(0, top);
  const maxX = Math.max(width, right), maxY = Math.max(height, bottom);
  if (handle === 'move') {
    const x = clamp(left + dx, minX, maxX - box.w);
    const y = clamp(top + dy, minY, maxY - box.h);
    return { x, y, w: box.w, h: box.h };
  }
  if (handle.includes('w')) left = clamp(left + dx, minX, right - 1);
  if (handle.includes('e')) right = clamp(right + dx, left + 1, maxX);
  if (handle.includes('n')) top = clamp(top + dy, minY, bottom - 1);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + 1, maxY);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

interface Props {
  box: Box;
  zoom: number;
  width: number;
  height: number;
  onChange: (box: Box) => void;
}

/**
 * The collision box over the asset preview: drag inside to move it, drag a handle to resize. Arrow keys move it, and
 * with Shift they resize it. The handles sit above other markers on the preview; the body sits below them.
 */
export const CollisionBox: React.FC<Props> = ({ box, zoom, width, height, onChange }) => {
  const drag = useRef<{ handle: BoxHandle; clientX: number; clientY: number; box: Box } | null>(null);

  const pointer = (handle: BoxHandle) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      drag.current = { handle, clientX: e.clientX, clientY: e.clientY, box };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const from = drag.current;
      if (!from) return;
      const dx = Math.round((e.clientX - from.clientX) / zoom);
      const dy = Math.round((e.clientY - from.clientY) / zoom);
      onChange(dragBox(from.box, from.handle, dx, dy, width, height));
    },
    onPointerUp: () => {
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  });

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const by = step[e.key];
    if (!by) return;
    e.preventDefault();
    onChange(dragBox(box, e.shiftKey ? 'se' : 'move', by[0], by[1], width, height));
  };

  return (
    <>
      <div
        role="group"
        tabIndex={0}
        aria-label="Collision box"
        data-testid="collision-box"
        onKeyDown={onKeyDown}
        {...pointer('move')}
        style={{
          position: 'absolute',
          left: box.x * zoom,
          top: box.y * zoom,
          width: box.w * zoom,
          height: box.h * zoom,
          border: '1px dashed #5ad2f4',
          background: 'rgba(90, 210, 244, 0.14)',
          boxSizing: 'border-box',
          cursor: 'move',
          touchAction: 'none',
        }}
      />
      {HANDLES.map((h) => {
        const fx = h.includes('w') ? 0 : h.includes('e') ? 1 : 0.5;
        const fy = h.includes('n') ? 0 : h.includes('s') ? 1 : 0.5;
        return (
          <div
            key={h}
            data-testid={`collision-handle-${h}`}
            {...pointer(h)}
            style={{
              position: 'absolute',
              left: (box.x + box.w * fx) * zoom - HANDLE_PX / 2,
              top: (box.y + box.h * fy) * zoom - HANDLE_PX / 2,
              width: HANDLE_PX,
              height: HANDLE_PX,
              background: '#5ad2f4',
              border: '1px solid #14161a',
              boxSizing: 'border-box',
              cursor: `${h}-resize`,
              touchAction: 'none',
              zIndex: 1,
            }}
          />
        );
      })}
    </>
  );
};
