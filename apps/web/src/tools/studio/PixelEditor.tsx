import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ART_PALETTE, type PixelsVisual } from '@lofi/shared';
import { colorAt, lineCells, paintCells, pictureRows, regionCells, type Cell } from './pixelEditorModel';

type Tool = 'pencil' | 'eraser' | 'fill' | 'eyedropper';
const TOOLS: Tool[] = ['pencil', 'eraser', 'fill', 'eyedropper'];
const ZOOMS = [2, 4, 6, 8, 12, 16];
const HISTORY = 50;

const SWATCHES = Object.entries(ART_PALETTE).flatMap(([group, tones]) =>
  Object.entries(tones as Record<string, string>).map(([tone, hex]) => ({ name: `${group}.${tone}`, hex }))
);
const HEX = Object.fromEntries(SWATCHES.map((s) => [s.name, s.hex]));

export interface PixelEditorProps {
  visual: PixelsVisual;
  /** Which picture is being edited. */
  picture: number;
  background: string;
  onChange: (visual: PixelsVisual) => void;
}

/** Draw on a `pixels` asset, in palette colours only. Saving the asset writes the changes. */
export const PixelEditor: React.FC<PixelEditorProps> = ({ visual, picture, background, onChange }) => {
  const rows = pictureRows(visual, picture);
  const width = rows?.[0]?.length ?? 0;
  const height = rows?.length ?? 0;
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState(() => Object.values(visual.colors)[0] ?? SWATCHES[0]!.name);
  const [mirror, setMirror] = useState(false);
  const [grid, setGrid] = useState(true);
  const [zoom, setZoom] = useState(() => (Math.max(width, height) > 96 ? 4 : Math.max(width, height) > 48 ? 8 : 12));
  const [history, setHistory] = useState<{ past: PixelsVisual[]; future: PixelsVisual[] }>({ past: [], future: [] });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ last: Cell } | null>(null);
  // pointer moves can arrive faster than renders: always paint on the newest drawing
  const latest = useRef(visual);
  latest.current = visual;

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !rows) return;
    ctx.clearRect(0, 0, width * zoom, height * zoom);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const name = visual.colors[row[x]!];
        if (!name) continue;
        ctx.fillStyle = HEX[name]!;
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
      }
    });
    if (!grid || zoom < 4) return;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let x = 0; x <= width; x++) ctx.fillRect(x * zoom, 0, 1, height * zoom);
    for (let y = 0; y <= height; y++) ctx.fillRect(0, y * zoom, width * zoom, 1);
  }, [visual.colors, rows, width, height, zoom, grid]);

  const used = useMemo(() => new Set(Object.values(visual.colors)), [visual.colors]);

  if (!rows) return null;

  const commit = (next: PixelsVisual) => {
    latest.current = next;
    onChange(next);
  };
  const remember = () => {
    // taken now: the updater may run after the edit has replaced `latest`
    const before = latest.current;
    setHistory((h) => ({ past: [...h.past.slice(1 - HISTORY), before], future: [] }));
  };

  const cellOf = (e: React.PointerEvent<HTMLCanvasElement>): Cell | null => {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * width : e.clientX / zoom);
    const y = Math.floor(rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * height : e.clientY / zoom);
    return x >= 0 && y >= 0 && x < width && y < height ? [x, y] : null;
  };

  const pointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = cellOf(e);
    if (!cell) return;
    if (tool === 'eyedropper') {
      const picked = colorAt(latest.current, picture, cell);
      if (picked) setColor(picked);
      setTool(picked ? 'pencil' : 'eraser');
      return;
    }
    const cells = tool === 'fill' ? regionCells(pictureRows(latest.current, picture)!, cell) : [cell];
    const next = paintCells(latest.current, picture, cells, tool === 'eraser' ? null : color, mirror);
    // a drag may change something even if its first pixel doesn't, so it always gets an undo step
    if (tool !== 'fill' || next !== latest.current) {
      remember();
      commit(next);
    }
    if (tool === 'fill') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stroke.current = { last: cell };
  };

  const pointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = stroke.current && cellOf(e);
    if (!cell) return;
    const next = paintCells(latest.current, picture, lineCells(stroke.current!.last, cell), tool === 'eraser' ? null : color, mirror);
    if (next !== latest.current) commit(next);
    stroke.current = { last: cell };
  };

  const endStroke = () => {
    stroke.current = null;
  };

  const step = (back: boolean) => {
    const from = back ? history.past : history.future;
    const target = from.at(-1);
    if (!target) return;
    const here = latest.current;
    setHistory(
      back
        ? { past: history.past.slice(0, -1), future: [...history.future, here] }
        : { past: [...history.past, here], future: history.future.slice(0, -1) }
    );
    commit(target);
  };

  return (
    <div style={styles.column}>
      <div style={styles.row}>
        {TOOLS.map((t) => (
          <button key={t} type="button" aria-pressed={tool === t} style={button(tool === t)} onClick={() => setTool(t)}>
            {t}
          </button>
        ))}
        <button type="button" style={button(false)} disabled={!history.past.length} onClick={() => step(true)}>
          Undo
        </button>
        <button type="button" style={button(false)} disabled={!history.future.length} onClick={() => step(false)}>
          Redo
        </button>
        <label>
          <input type="checkbox" checked={mirror} onChange={(e) => setMirror(e.target.checked)} /> Mirror X
        </label>
        <label>
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Grid
        </label>
        <label>
          Zoom{' '}
          <select aria-label="Editor zoom" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
            {ZOOMS.map((z) => (
              <option key={z} value={z}>
                {z}x
              </option>
            ))}
          </select>
        </label>
        <span>
          {width}×{height}
        </span>
      </div>

      <div style={{ ...styles.canvasWrap, background }}>
        <canvas
          ref={canvasRef}
          aria-label="Pixel editor canvas"
          width={width * zoom}
          height={height * zoom}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          style={{ display: 'block', cursor: 'crosshair', touchAction: 'none', imageRendering: 'pixelated' }}
        />
      </div>

      <div>
        Colour: <code>{color}</code> (outlined dots are already in this asset)
      </div>
      <div style={styles.row} role="group" aria-label="Pixel editor palette">
        {SWATCHES.map((s) => (
          <button
            key={s.name}
            type="button"
            title={s.name}
            aria-label={`Paint ${s.name}`}
            aria-pressed={color === s.name}
            onClick={() => {
              setColor(s.name);
              if (tool === 'eraser' || tool === 'eyedropper') setTool('pencil');
            }}
            style={{
              width: 20,
              height: 20,
              padding: 0,
              background: s.hex,
              cursor: 'pointer',
              borderRadius: used.has(s.name) ? '50%' : 2,
              border: used.has(s.name) ? '2px solid #e3dac9' : '1px solid #3b404a',
              outline: color === s.name ? '2px solid #ffc45c' : 'none',
            }}
          />
        ))}
      </div>
    </div>
  );
};

const button = (active: boolean): React.CSSProperties => ({
  padding: '3px 8px',
  fontSize: 11,
  cursor: 'pointer',
  background: active ? '#ffc45c' : '#2b303a',
  color: active ? '#14161a' : '#e3dac9',
  border: '1px solid #3b404a',
  borderRadius: 4,
});

const styles: Record<string, React.CSSProperties> = {
  column: { display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11, minWidth: 0 },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  canvasWrap: { overflow: 'auto', maxHeight: 520, border: '1px solid #3b404a', padding: 4 },
};
