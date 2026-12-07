import React, { useRef } from 'react';
import { ART_PALETTE, type AssetLightKind } from '@lofi/shared';

export interface EditableLight {
  kind: AssetLightKind;
  x: number;
  y: number;
  radius: number;
  color: string;
  intensity: number;
  spillDx?: number;
  spillDy?: number;
}

export type LightHandle = 'move' | 'n' | 'e' | 's' | 'w' | 'beam-end' | 'spill';

const CARDINAL_HANDLES: readonly ('n' | 'e' | 's' | 'w')[] = ['n', 'e', 's', 'w'];
const HANDLE_PX = 8;

function hexToRgba(hex: string, alpha: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : ART_PALETTE.light.bloom;
  const n = parseInt(clean.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Pure light handle drag update in asset pixels.
 * - 'move': translates (x, y); spill offsets stay relative to the light.
 * - 'n' | 'e' | 's' | 'w': resizes radius outward/inward (>= 1 px).
 * - 'beam-end': resizes beam shaft length (>= 8 px).
 * - 'spill': translates (spillDx, spillDy) ground spill target.
 */
export function dragLight(
  light: EditableLight,
  handle: LightHandle,
  dx: number,
  dy: number
): EditableLight {
  if (handle === 'move') {
    return { ...light, x: light.x + dx, y: light.y + dy };
  }
  if (handle === 'spill') {
    return {
      ...light,
      spillDx: (light.spillDx ?? 0) + dx,
      spillDy: (light.spillDy ?? 0) + dy,
    };
  }
  if (handle === 'beam-end') {
    return { ...light, radius: Math.max(8, light.radius + dy) };
  }
  const delta =
    handle === 'e' ? dx : handle === 'w' ? -dx : handle === 's' ? dy : -dy;
  return { ...light, radius: Math.max(1, light.radius + delta) };
}

interface Props {
  lights: EditableLight[];
  selectedIndex: number;
  zoom: number;
  onSelect: (index: number) => void;
  onChange: (index: number, light: EditableLight) => void;
}

/**
 * Interactive light overlay over the Studio asset preview:
 * - Drag center handle to move (x, y)
 * - Drag cardinal perimeter handles (or beam end) to resize radius
 * - Drag spill diamond handle (when spillDx/spillDy is set) to move ground light spill
 * - Arrow keys nudge position; Shift+Arrow resizes radius
 */
export const LightOverlay: React.FC<Props> = ({
  lights,
  selectedIndex,
  zoom,
  onSelect,
  onChange,
}) => {
  const dragRef = useRef<{
    index: number;
    handle: LightHandle;
    clientX: number;
    clientY: number;
    light: EditableLight;
  } | null>(null);

  const makePointer = (index: number, handle: LightHandle, light: EditableLight) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      onSelect(index);
      dragRef.current = {
        index,
        handle,
        clientX: e.clientX,
        clientY: e.clientY,
        light,
      };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const from = dragRef.current;
      if (!from || from.index !== index || from.handle !== handle) return;
      const dx = Math.round((e.clientX - from.clientX) / zoom);
      const dy = Math.round((e.clientY - from.clientY) / zoom);
      onChange(index, dragLight(from.light, from.handle, dx, dy));
    },
    onPointerUp: () => {
      dragRef.current = null;
    },
    onPointerCancel: () => {
      dragRef.current = null;
    },
  });

  const makeKeyDown = (index: number, light: EditableLight) => (e: React.KeyboardEvent) => {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const by = step[e.key];
    if (!by) return;
    e.preventDefault();
    if (e.shiftKey) {
      const delta = by[0] !== 0 ? by[0] : -by[1];
      onChange(index, { ...light, radius: Math.max(1, light.radius + delta) });
    } else {
      onChange(index, dragLight(light, 'move', by[0], by[1]));
    }
  };

  return (
    <>
      {lights.map((light, idx) => {
        const isSelected = idx === selectedIndex || lights.length === 1;
        const color = /^#[0-9a-fA-F]{6}$/.test(light.color)
          ? light.color
          : light.kind === 'window'
            ? ART_PALETTE.light.inner
            : ART_PALETTE.light.bloom;
        const cx = light.x * zoom;
        const cy = light.y * zoom;
        const rPx = Math.max(1, light.radius) * zoom;
        const ringColor = isSelected ? ART_PALETTE.light.core : ART_PALETTE.light.inner;
        const glowAlpha = Math.min(0.45, Math.max(0.12, 0.24 * light.intensity));
        const hasSpill = light.spillDx !== undefined || light.spillDy !== undefined;
        const sx = (light.x + (light.spillDx ?? 0)) * zoom;
        const sy = (light.y + (light.spillDy ?? 0)) * zoom;

        return (
          <React.Fragment key={idx}>
            {/* Visual reach preview (never blocks collision/baseY drags underneath) */}
            {light.kind === 'beam' ? (
              (() => {
                const len = rPx;
                const slant = Math.round(len * 0.5);
                const pad = 20 * zoom;
                const minX = cx - 10 * zoom;
                const maxX = cx + 10 * zoom + slant;
                const minY = cy;
                const maxY = cy + len;
                const svgW = Math.max(1, maxX - minX + pad * 2);
                const svgH = Math.max(1, maxY - minY + pad * 2);
                const ox = minX - pad;
                const oy = minY - pad;
                const pts = [
                  `${cx - 10 * zoom - ox},${cy - oy}`,
                  `${cx + 10 * zoom - ox},${cy - oy}`,
                  `${cx + 10 * zoom + slant - ox},${cy + len - oy}`,
                  `${cx - 10 * zoom + slant * 0.7 - ox},${cy + len - oy}`,
                ].join(' ');
                return (
                  <svg
                    data-testid={`light-ring-${idx}`}
                    style={{
                      position: 'absolute',
                      left: ox,
                      top: oy,
                      width: svgW,
                      height: svgH,
                      pointerEvents: 'none',
                      overflow: 'visible',
                      zIndex: 2,
                    }}
                  >
                    <polygon
                      points={pts}
                      fill={hexToRgba(color, glowAlpha)}
                      stroke={ringColor}
                      strokeWidth={isSelected ? 1.5 : 1}
                      strokeDasharray="4 3"
                    />
                  </svg>
                );
              })()
            ) : (
              <div
                data-testid={`light-ring-${idx}`}
                style={{
                  position: 'absolute',
                  left: cx - rPx,
                  top: cy - rPx,
                  width: rPx * 2,
                  height: rPx * 2,
                  borderRadius: '50%',
                  border: `${isSelected ? 1.5 : 1}px dashed ${ringColor}`,
                  background: `radial-gradient(circle, ${hexToRgba(color, glowAlpha)} 0%, ${hexToRgba(color, glowAlpha * 0.35)} 55%, rgba(0,0,0,0) 100%)`,
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                  zIndex: 2,
                }}
              />
            )}

            {/* Optional ground spill preview + connector line */}
            {hasSpill && light.kind !== 'beam' && (
              <>
                <div
                  data-testid={`light-spill-ring-${idx}`}
                  style={{
                    position: 'absolute',
                    left: sx - rPx * 0.9,
                    top: sy - rPx * 0.45,
                    width: rPx * 1.8,
                    height: rPx * 0.9,
                    borderRadius: '50%',
                    border: `1px dotted ${ringColor}`,
                    background: `radial-gradient(ellipse, ${hexToRgba(color, glowAlpha * 0.7)} 0%, rgba(0,0,0,0) 100%)`,
                    boxSizing: 'border-box',
                    pointerEvents: 'none',
                    zIndex: 2,
                  }}
                />
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Light ${idx + 1} ground spill`}
                  data-testid={`light-spill-${idx}`}
                  title={`Light #${idx + 1} spill (${light.spillDx ?? 0}, ${light.spillDy ?? 0}) — drag to move`}
                  {...makePointer(idx, 'spill', light)}
                  style={{
                    position: 'absolute',
                    left: sx - 5,
                    top: sy - 5,
                    width: 10,
                    height: 10,
                    background: ART_PALETTE.light.outer,
                    border: `1.5px solid ${ART_PALETTE.outline.character}`,
                    transform: 'rotate(45deg)',
                    cursor: 'move',
                    touchAction: 'none',
                    boxSizing: 'border-box',
                    zIndex: isSelected ? 6 : 5,
                  }}
                />
              </>
            )}

            {/* Center move anchor handle */}
            <div
              role="group"
              tabIndex={0}
              aria-label={`Light ${idx + 1}`}
              data-testid={`light-move-${idx}`}
              title={`Light #${idx + 1} (${light.kind}) at (${light.x}, ${light.y}), r=${light.radius} — drag to move, arrows nudge, Shift+arrows resize`}
              onKeyDown={makeKeyDown(idx, light)}
              {...makePointer(idx, 'move', light)}
              style={{
                position: 'absolute',
                left: cx - 7,
                top: cy - 7,
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: color,
                border: `2px solid ${isSelected ? '#ffffff' : ART_PALETTE.outline.character}`,
                boxShadow: isSelected ? `0 0 8px ${color}` : 'none',
                color: ART_PALETTE.outline.character,
                fontSize: 9,
                fontWeight: 700,
                lineHeight: '10px',
                textAlign: 'center',
                userSelect: 'none',
                cursor: 'move',
                touchAction: 'none',
                boxSizing: 'border-box',
                zIndex: isSelected ? 7 : 5,
              }}
            >
              {idx + 1}
            </div>

            {/* Resize handles on selected light */}
            {isSelected &&
              (light.kind === 'beam' ? (
                <div
                  data-testid={`light-handle-${idx}-beam-end`}
                  title="Drag to resize beam length"
                  {...makePointer(idx, 'beam-end', light)}
                  style={{
                    position: 'absolute',
                    left: cx + Math.round(rPx * 0.5) - HANDLE_PX / 2,
                    top: cy + rPx - HANDLE_PX / 2,
                    width: HANDLE_PX,
                    height: HANDLE_PX,
                    background: ART_PALETTE.light.core,
                    border: `1px solid ${ART_PALETTE.outline.character}`,
                    cursor: 'ns-resize',
                    touchAction: 'none',
                    boxSizing: 'border-box',
                    zIndex: 7,
                  }}
                />
              ) : (
                CARDINAL_HANDLES.map((dir) => {
                  const hx = dir === 'e' ? cx + rPx : dir === 'w' ? cx - rPx : cx;
                  const hy = dir === 's' ? cy + rPx : dir === 'n' ? cy - rPx : cy;
                  const cursor = dir === 'n' || dir === 's' ? 'ns-resize' : 'ew-resize';
                  return (
                    <div
                      key={dir}
                      data-testid={`light-handle-${idx}-${dir}`}
                      title={`Drag to resize light #${idx + 1} radius`}
                      {...makePointer(idx, dir, light)}
                      style={{
                        position: 'absolute',
                        left: hx - HANDLE_PX / 2,
                        top: hy - HANDLE_PX / 2,
                        width: HANDLE_PX,
                        height: HANDLE_PX,
                        background: ART_PALETTE.light.core,
                        border: `1px solid ${ART_PALETTE.outline.character}`,
                        cursor,
                        touchAction: 'none',
                        boxSizing: 'border-box',
                        zIndex: 7,
                      }}
                    />
                  );
                })
              ))}
          </React.Fragment>
        );
      })}
    </>
  );
};
