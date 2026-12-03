import React, { useEffect, useRef } from 'react';
import type { CollisionPoint } from '@lofi/shared';

const HANDLE_PX = 8;

/** The box around a shape, never thinner than a pixel. */
export function boundsOf(points: CollisionPoint[]) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One point dragged by (dx, dy) asset pixels, kept on the picture. */
export function movePoint(
  points: CollisionPoint[], index: number, dx: number, dy: number, width: number, height: number
): CollisionPoint[] {
  return points.map((p, i): CollisionPoint =>
    i === index ? [clamp(p[0] + dx, 0, width), clamp(p[1] + dy, 0, height)] : p
  );
}

/** The whole shape dragged, stopping where its bounds meet the picture's edge. */
export function moveShape(
  points: CollisionPoint[], dx: number, dy: number, width: number, height: number
): CollisionPoint[] {
  const b = boundsOf(points);
  const mx = clamp(dx, Math.min(0, -b.x), Math.max(0, width - b.x - b.w));
  const my = clamp(dy, Math.min(0, -b.y), Math.max(0, height - b.y - b.h));
  return points.map((p): CollisionPoint => [p[0] + mx, p[1] + my]);
}

interface Props {
  points: CollisionPoint[];
  zoom: number;
  width: number;
  height: number;
  onChange: (points: CollisionPoint[]) => void;
}

/**
 * A free-form collision shape over the asset preview. Drag inside to move it, drag a square to move that corner, drag a
 * round dot to add a corner there, and double-click (or press Delete on) a corner to remove it.
 */
export const CollisionShape: React.FC<Props> = ({ points, zoom, width, height, onChange }) => {
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  /** Follow the pointer from here, applying `move` to the shape as it was when the drag began. */
  const drag = (e: React.PointerEvent, move: (dx: number, dy: number) => CollisionPoint[]) => {
    e.preventDefault();
    stop.current();
    const fromX = e.clientX, fromY = e.clientY;
    const onMove = (m: PointerEvent) =>
      onChange(move(Math.round((m.clientX - fromX) / zoom), Math.round((m.clientY - fromY) / zoom)));
    const end = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stop.current = end;
  };

  const remove = (index: number) => {
    if (points.length > 3) onChange(points.filter((_, i) => i !== index));
  };

  const arrows: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  };

  const handle = (at: [number, number], round: boolean): React.CSSProperties => ({
    position: 'absolute',
    left: at[0] * zoom - HANDLE_PX / 2,
    top: at[1] * zoom - HANDLE_PX / 2,
    width: HANDLE_PX,
    height: HANDLE_PX,
    borderRadius: round ? '50%' : 0,
    background: round ? '#14161a' : '#5ad2f4',
    border: `1px solid ${round ? '#5ad2f4' : '#14161a'}`,
    boxSizing: 'border-box',
    cursor: round ? 'copy' : 'move',
    touchAction: 'none',
    zIndex: 1,
  });

  return (
    <>
      <svg
        width={width * zoom}
        height={height * zoom}
        style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
      >
        <polygon
          role="group"
          tabIndex={0}
          aria-label="Collision shape"
          data-testid="collision-shape"
          points={points.map((p) => `${p[0] * zoom},${p[1] * zoom}`).join(' ')}
          fill="rgba(90, 210, 244, 0.14)"
          stroke="#5ad2f4"
          strokeDasharray="4 3"
          style={{ pointerEvents: 'auto', cursor: 'move', touchAction: 'none' }}
          onPointerDown={(e) => drag(e, (dx, dy) => moveShape(points, dx, dy, width, height))}
          onKeyDown={(e) => {
            const by = arrows[e.key];
            if (!by) return;
            e.preventDefault();
            onChange(moveShape(points, by[0], by[1], width, height));
          }}
        />
      </svg>
      {points.map((p, i) => {
        const next = points[(i + 1) % points.length]!;
        const mid: CollisionPoint = [Math.round((p[0] + next[0]) / 2), Math.round((p[1] + next[1]) / 2)];
        const added = [...points.slice(0, i + 1), mid, ...points.slice(i + 1)];
        return (
          <React.Fragment key={i}>
            <div
              data-testid={`collision-mid-${i}`}
              title="Drag to add a corner"
              style={handle(mid, true)}
              onPointerDown={(e) => {
                onChange(added);
                drag(e, (dx, dy) => movePoint(added, i + 1, dx, dy, width, height));
              }}
            />
            <div
              role="button"
              tabIndex={0}
              aria-label={`Corner ${i + 1}`}
              title="Drag to move, double-click to remove"
              style={handle(p, false)}
              onPointerDown={(e) => drag(e, (dx, dy) => movePoint(points, i, dx, dy, width, height))}
              onDoubleClick={() => remove(i)}
              onKeyDown={(e) => {
                const by = arrows[e.key];
                if (by) onChange(movePoint(points, i, by[0], by[1], width, height));
                else if (e.key === 'Delete' || e.key === 'Backspace') remove(i);
                else return;
                e.preventDefault();
              }}
            />
          </React.Fragment>
        );
      })}
    </>
  );
};
