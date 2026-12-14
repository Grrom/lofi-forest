// Pixel pictures written as rows of letters, for the bird critters.

import { Pix, type Rgb } from '../engine/art/pix';

/** One string per pixel row, bottom-aligned in the picture. `.` is empty; other letters are the legend's colours. */
export function pixFromRows(rows: readonly string[], legend: Record<string, Rgb>, w: number, h: number): Pix {
  const p = new Pix(w, h);
  const top = h - rows.length;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = legend[row[x]!];
      if (c !== undefined) p.set(x, top + y, c);
    }
  });
  return p;
}
