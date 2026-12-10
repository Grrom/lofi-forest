// Turning an uploaded picture into pixel art: scale it down and snap every pixel to a palette colour. Pure.
import { ART_PALETTE } from '@lofi/shared';

export interface SourceImage {
  width: number;
  height: number;
  /** RGBA bytes, row by row, as in `ImageData`. */
  data: Uint8ClampedArray;
}

export interface PixelateOptions {
  /** The size of the picture to make. */
  width: number;
  height: number;
  /** Make the colour around the edges (that of the top-left corner) see-through. */
  removeBackground?: boolean;
  /** Crop the see-through margin before scaling, so the subject fills the picture. */
  trim?: boolean;
  /** Put a 1px dark edge around the subject. */
  outline?: boolean;
  /** Use at most this many palette colours (the outline's is extra). */
  maxColors?: number;
}

/** A palette colour name such as "wood.mid" for each pixel, or null where it is empty. */
export type PixelGrid = (string | null)[][];

const OUTLINE = 'outline.character';
/** How far (in OKLab) a pixel may be from the corner's colour and still count as background. */
const BACKGROUND_TOLERANCE = 0.08;

type Lab = [number, number, number];

function toLab(r: number, g: number, b: number): Lab {
  const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const distance = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const SWATCHES = Object.entries(ART_PALETTE).flatMap(([group, tones]) =>
  Object.entries(tones as Record<string, string>).map(([tone, hex]) => {
    const n = parseInt(hex.slice(1), 16);
    return { name: `${group}.${tone}`, lab: toLab(n >> 16, (n >> 8) & 255, n & 255) };
  })
);

function nearest(lab: Lab, swatches: typeof SWATCHES): string {
  let best = swatches[0]!;
  for (const s of swatches) if (distance(lab, s.lab) < distance(lab, best.lab)) best = s;
  return best.name;
}

const labAt = ({ data }: SourceImage, i: number): Lab => toLab(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);

/** 1 for each pixel that shows. */
function opaqueMask(image: SourceImage, removeBackground: boolean): Uint8Array {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]! >= 128 ? 1 : 0;
  // an image with a see-through corner has no background colour to remove
  if (!removeBackground || !mask[0]) return mask;

  // flood in from the edges, so the same colour inside the subject stays
  const key = labAt(image, 0);
  const seen = new Uint8Array(mask.length);
  const queue: number[] = [];
  const visit = (i: number) => {
    if (seen[i]) return;
    seen[i] = 1;
    if (mask[i] && distance(labAt(image, i), key) > BACKGROUND_TOLERANCE) return;
    mask[i] = 0;
    queue.push(i);
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < mask.length - width) visit(i + width);
  }
  return mask;
}

function bounds(mask: Uint8Array, width: number) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
  mask.forEach((on, i) => {
    if (!on) return;
    const x = i % width;
    const y = Math.floor(i / width);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  });
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Fit the image into the picture, keeping its shape, standing on the bottom edge and centred. Small images are not
 * enlarged. Each pixel takes the palette colour that most of the pixels it covers are nearest to, which keeps
 * edges crisp where averaging would blur them.
 */
export function pixelate(image: SourceImage, options: PixelateOptions): PixelGrid {
  const { width, height, removeBackground = false, trim = false, outline = false, maxColors } = options;
  const grid: PixelGrid = Array.from({ length: height }, () => Array<string | null>(width).fill(null));
  const mask = opaqueMask(image, removeBackground);
  const box = trim ? bounds(mask, image.width) : { x: 0, y: 0, w: image.width, h: image.height };
  if (!box) return grid;

  const margin = outline ? 1 : 0;
  const scale = Math.min(1, Math.max(1, width - margin * 2) / box.w, Math.max(1, height - margin * 2) / box.h);
  const w = Math.max(1, Math.round(box.w * scale));
  const h = Math.max(1, Math.round(box.h * scale));
  const left = Math.floor((width - w) / 2);
  const top = Math.max(0, height - h - margin);

  const names = new Map<number, string>();
  const nameAt = (i: number) => {
    const p = i * 4;
    const rgb = (image.data[p]! << 16) | (image.data[p + 1]! << 8) | image.data[p + 2]!;
    let name = names.get(rgb);
    if (!name) names.set(rgb, (name = nearest(labAt(image, i), SWATCHES)));
    return name;
  };

  for (let y = 0; y < h; y++) {
    const sy0 = box.y + Math.floor((y * box.h) / h);
    const sy1 = box.y + Math.floor(((y + 1) * box.h) / h);
    for (let x = 0; x < w; x++) {
      const sx0 = box.x + Math.floor((x * box.w) / w);
      const sx1 = box.x + Math.floor(((x + 1) * box.w) / w);
      const votes = new Map<string, number>();
      let shown = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = sy * image.width + sx;
          if (!mask[i]) continue;
          shown++;
          const name = nameAt(i);
          votes.set(name, (votes.get(name) ?? 0) + 1);
        }
      }
      if (shown * 2 < (sy1 - sy0) * (sx1 - sx0)) continue;
      const winner = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      if (grid[top + y]?.[left + x] !== undefined) grid[top + y]![left + x] = winner;
    }
  }

  if (maxColors) limitColors(grid, maxColors);
  return outline ? outlined(grid) : grid;
}

/** Keep the most used colours and move the other pixels to the nearest of those. */
function limitColors(grid: PixelGrid, max: number): void {
  const counts = new Map<string, number>();
  for (const row of grid) for (const name of row) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  if (counts.size <= max) return;
  const keep = new Set([...counts].sort((a, b) => b[1] - a[1]).slice(0, max).map(([name]) => name));
  const kept = SWATCHES.filter((s) => keep.has(s.name));
  const moved = new Map(SWATCHES.map((s) => [s.name, keep.has(s.name) ? s.name : nearest(s.lab, kept)]));
  for (const row of grid) {
    row.forEach((name, x) => {
      if (name) row[x] = moved.get(name)!;
    });
  }
}

function outlined(grid: PixelGrid): PixelGrid {
  return grid.map((row, y) =>
    row.map((name, x) => {
      if (name) return name;
      const touches = grid[y - 1]?.[x] || grid[y + 1]?.[x] || row[x - 1] || row[x + 1];
      return touches ? OUTLINE : null;
    })
  );
}
