/** Pure pixel buffer helpers (no Pixi). Pixels are palette colors or empty, never translucent. */
export type Hex = string;

/** Material tones, from the lit top-left edge to the outline. */
export interface Tones {
  light: Hex;
  base: Hex;
  dark: Hex;
}

export type Mask = (x: number, y: number) => boolean;

export const rectMask =
  (x0: number, y0: number, w: number, h: number): Mask =>
  (x, y) =>
    x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;

export const ellipseMask =
  (cx: number, cy: number, rx: number, ry: number): Mask =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const union =
  (...masks: Mask[]): Mask =>
  (x, y) =>
    masks.some((m) => m(x, y));

export class PixelCanvas {
  public readonly pixels: Array<Hex | null>;

  constructor(
    public readonly width: number,
    public readonly height: number,
    fill: Hex | null = null
  ) {
    this.pixels = new Array<Hex | null>(width * height).fill(fill);
  }

  public get(x: number, y: number): Hex | null {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null;
    return this.pixels[y * this.width + x];
  }

  public set(x: number, y: number, color: Hex): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.pixels[y * this.width + x] = color;
  }

  public rect(x: number, y: number, w: number, h: number, color: Hex): void {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) this.set(px, py, color);
    }
  }

  public fill(mask: Mask, color: Hex): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (mask(x, y)) this.set(x, y, color);
      }
    }
  }

  /**
   * Cel-shades a shape with a top-left key light: a highlight band along the
   * top-left edge and a shadow crescent along the bottom-right edge.
   */
  public shade(mask: Mask, tones: Tones, band = 2): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (!mask(x, y)) continue;
        let color = tones.base;
        if (!mask(x + band, y + band)) color = tones.dark;
        else if (!mask(x - band, y - band)) color = tones.light;
        this.set(x, y, color);
      }
    }
  }

  /** Adds a 1px outline on every empty pixel that touches a filled one. */
  public outline(color: Hex): void {
    const edge: Array<[number, number]> = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          edge.push([x, y]);
        }
      }
    }
    for (const [x, y] of edge) this.set(x, y, color);
  }

  /** Draws another canvas on top, skipping its empty pixels. */
  public stamp(other: PixelCanvas, dx = 0, dy = 0): void {
    for (let y = 0; y < other.height; y++) {
      for (let x = 0; x < other.width; x++) {
        const color = other.get(x, y);
        if (color !== null) this.set(x + dx, y + dy, color);
      }
    }
  }

  /** Draws rows of characters; characters missing from the legend stay empty. */
  public static fromRows(rows: string[], legend: Record<string, Hex>): PixelCanvas {
    const canvas = new PixelCanvas(rows[0].length, rows.length);
    rows.forEach((row, y) => {
      [...row].forEach((ch, x) => {
        if (legend[ch]) canvas.set(x, y, legend[ch]);
      });
    });
    return canvas;
  }

  /** RGBA bytes with alpha strictly 0 or 255. */
  public toRGBA(): Uint8Array {
    const out = new Uint8Array(this.width * this.height * 4);
    this.pixels.forEach((color, i) => {
      if (color === null) return;
      const n = parseInt(color.slice(1), 16);
      out.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], i * 4);
    });
    return out;
  }
}
