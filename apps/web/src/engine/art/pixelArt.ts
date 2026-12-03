// Reads `visual.kind: "pixels"` art, and holds the pictures assets supply for built-in behaviours. Pure: no Pixi.
import { ART_PALETTE, type PixelRows, type PixelsVisual } from '@lofi/shared';
import { Pix, type Rgb } from './pix';

export const DEFAULT_PIXEL_FRAME_MS = 200;

/** "wood.mid" -> 0x694936. The validator guarantees the name exists. */
export function paletteRgb(name: string): Rgb {
  const [group, tone] = name.split('.');
  const hex = (ART_PALETTE as Record<string, Record<string, string>>)[group!]![tone!]!;
  return parseInt(hex.slice(1), 16);
}

export function renderRows(rows: PixelRows, colors: PixelsVisual['colors']): Pix {
  const pix = new Pix(rows[0]!.length, rows.length);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '.') pix.set(x, y, paletteRgb(colors[row[x]!]!));
    }
  });
  return pix;
}

/** The pictures of a plain (behaviour-less) asset, or the named sets of one with behaviour. */
export function picturesOf(visual: PixelsVisual): PixelRows[] {
  if (visual.frames) return visual.frames;
  return visual.rows ? [visual.rows] : Object.values(visual.sets ?? {});
}

/** The frame to show at a wall-clock time; `phase` offsets neighbours so they don't move in step. */
export function pixelFrameAt(visual: PixelsVisual, nowMs: number, phase = 0): number {
  const step = Math.floor(nowMs / (visual.frameMs ?? DEFAULT_PIXEL_FRAME_MS));
  return (step + phase) % (visual.frames?.length ?? 1);
}

const overrides = new Map<string, Pix>();
let signature = '';

/**
 * Take the named pictures of every asset in a catalog. Built-in art uses them in place of its own painters.
 * Returns true when they differ from before, so texture caches can be dropped.
 */
export function setPictureOverrides(assets: readonly { visual: unknown }[]): boolean {
  const visuals = assets
    .map((a) => a.visual as PixelsVisual)
    .filter((v) => v.kind === 'pixels' && v.sets);
  const next = JSON.stringify(visuals);
  if (next === (signature || '[]')) return false;
  signature = next;
  overrides.clear();
  for (const visual of visuals) {
    for (const [key, rows] of Object.entries(visual.sets!)) {
      overrides.set(key, renderRows(rows, visual.colors));
    }
  }
  return true;
}

export function pictureOverride(key: string): Pix | undefined {
  return overrides.get(key);
}
