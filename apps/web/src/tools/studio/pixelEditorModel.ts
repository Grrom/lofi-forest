// Editing the drawing of a `pixels` asset: its pictures are rows of characters, one palette colour per character.
// Every edit returns a new visual and leaves the others' pictures and colour keys alone. Pure.
import type { PixelRows, PixelsVisual } from '@lofi/shared';

const KEYS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const EMPTY = '.';

/** The pictures of a visual, by name: its named sets, its frames, or its one drawing. */
export function pictureNames(visual: PixelsVisual): string[] {
  if (visual.frames) return visual.frames.map((_, i) => `frame ${i + 1}`);
  if (visual.rows) return ['picture'];
  return Object.keys(visual.sets ?? {});
}

export function pictureRows(visual: PixelsVisual, index: number): PixelRows | undefined {
  if (visual.frames) return visual.frames[index];
  if (visual.rows) return index === 0 ? visual.rows : undefined;
  return Object.values(visual.sets ?? {})[index];
}

function withRows(visual: PixelsVisual, index: number, rows: PixelRows): PixelsVisual {
  if (visual.frames) return { ...visual, frames: visual.frames.map((f, i) => (i === index ? rows : f)) };
  if (visual.rows) return { ...visual, rows };
  const name = pictureNames(visual)[index]!;
  return { ...visual, sets: { ...visual.sets, [name]: rows } };
}

/** The character for a palette colour name, adding one to the colour map if the asset hasn't used it yet. */
function keyFor(colors: PixelsVisual['colors'], name: string): { key: string; colors: PixelsVisual['colors'] } | null {
  const found = Object.keys(colors).find((k) => colors[k] === name);
  if (found) return { key: found, colors };
  const key = [...KEYS].find((k) => !(k in colors));
  return key ? { key, colors: { ...colors, [key]: name } } : null;
}

export type Cell = readonly [x: number, y: number];

/** The cells on a straight line, so a fast drag leaves no gaps. */
export function lineCells([x0, y0]: Cell, [x1, y1]: Cell): Cell[] {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = steps ? i / steps : 0;
    return [Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t)] as const;
  });
}

/** The cells joined to `start` (edge to edge) that share its colour. */
export function regionCells(rows: PixelRows, [x, y]: Cell): Cell[] {
  const target = rows[y]?.[x];
  if (target === undefined) return [];
  const out: Cell[] = [[x, y]];
  const seen = new Set([`${x},${y}`]);
  for (const [cx, cy] of out) {
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as Cell[]) {
      if (rows[ny]?.[nx] !== target || seen.has(`${nx},${ny}`)) continue;
      seen.add(`${nx},${ny}`);
      out.push([nx, ny]);
    }
  }
  return out;
}

/**
 * Paint cells of one picture in a palette colour ("wood.mid"), or erase them (null). `mirror` paints the other half
 * too. Returns the same visual when nothing changes.
 */
export function paintCells(
  visual: PixelsVisual,
  index: number,
  cells: readonly Cell[],
  name: string | null,
  mirror = false
): PixelsVisual {
  const rows = pictureRows(visual, index);
  if (!rows) return visual;
  const picked = name === null ? { key: EMPTY, colors: visual.colors } : keyFor(visual.colors, name);
  if (!picked) return visual;
  const grid = rows.map((r) => r.split(''));
  let changed = false;
  for (const [x, y] of cells) {
    for (const px of mirror ? [x, (grid[0]?.length ?? 0) - 1 - x] : [x]) {
      if (grid[y]?.[px] === undefined || grid[y]![px] === picked.key) continue;
      grid[y]![px] = picked.key;
      changed = true;
    }
  }
  return changed ? withRows({ ...visual, colors: picked.colors }, index, grid.map((r) => r.join(''))) : visual;
}

/** Replace a whole picture with palette colour names (null is empty). */
export function replacePicture(visual: PixelsVisual, index: number, grid: (string | null)[][]): PixelsVisual {
  let { colors } = visual;
  const rows = grid.map((row) =>
    row
      .map((name) => {
        if (name === null) return EMPTY;
        const picked = keyFor(colors, name);
        if (!picked) return EMPTY;
        colors = picked.colors;
        return picked.key;
      })
      .join('')
  );
  return withRows({ ...visual, colors }, index, rows);
}

/** The palette colour name at a cell, or null where it is empty. */
export function colorAt(visual: PixelsVisual, index: number, [x, y]: Cell): string | null {
  const key = pictureRows(visual, index)?.[y]?.[x];
  return key === undefined || key === EMPTY ? null : (visual.colors[key] ?? null);
}
