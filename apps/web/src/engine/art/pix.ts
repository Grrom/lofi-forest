// A tiny pixel-painting kit for the generated art: a straight-alpha RGBA canvas with the handful of operations pixel art
// needs (plots, runs, rectangles, discs, outlines) and a deterministic hash for texture. Pure: no Pixi.

export type Rgb = number; // 0xRRGGBB
/** Lit to dark. */
export type Ramp = readonly [Rgb, Rgb, Rgb, Rgb];

export const rgb = (r: number, g: number, b: number): Rgb => (r << 16) | (g << 8) | b;

/** Mix two colours; t = 0 is a, t = 1 is b. */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Four tones from one colour: a highlight, the colour, and two shades that lean warm-dark rather than grey. */
export function rampOf(base: Rgb, light = 0xfff4e0, shade = 0x1e1028): Ramp {
  return [mix(base, light, 0.3), base, mix(base, shade, 0.32), mix(base, shade, 0.58)];
}

/** A stable number in [0, 1) from three integers. */
export function hash3(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class Pix {
  readonly data: Uint8Array;

  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8Array(w * h * 4);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Plot one pixel, replacing what's there. */
  set(x: number, y: number, c: Rgb, a = 255): this {
    x = Math.round(x);
    y = Math.round(y);
    if (!this.inside(x, y)) return this;
    const o = (y * this.w + x) * 4;
    this.data[o] = (c >>> 16) & 255;
    this.data[o + 1] = (c >>> 8) & 255;
    this.data[o + 2] = c & 255;
    this.data[o + 3] = a;
    return this;
  }

  /** Clear a rectangle. */
  erase(x: number, y: number, w: number, h: number): this {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (this.inside(x + i, y + j)) this.data[((y + j) * this.w + x + i) * 4 + 3] = 0;
    return this;
  }

  /** Lay a translucent colour over what's there (a shadow, a glow). */
  blend(x: number, y: number, c: Rgb, a: number): this {
    x = Math.round(x);
    y = Math.round(y);
    if (!this.inside(x, y) || a <= 0) return this;
    const o = (y * this.w + x) * 4, dst = this.data[o + 3];
    if (dst === 0) return this.set(x, y, c, a);
    const k = a / 255;
    this.data[o] = Math.round(this.data[o] * (1 - k) + ((c >>> 16) & 255) * k);
    this.data[o + 1] = Math.round(this.data[o + 1] * (1 - k) + ((c >>> 8) & 255) * k);
    this.data[o + 2] = Math.round(this.data[o + 2] * (1 - k) + (c & 255) * k);
    this.data[o + 3] = Math.max(dst, a);
    return this;
  }

  /** The colour at a pixel, or -1 where it is empty. */
  get(x: number, y: number): number {
    if (!this.inside(x, y)) return -1;
    const o = (y * this.w + x) * 4;
    return this.data[o + 3] === 0 ? -1 : (this.data[o] << 16) | (this.data[o + 1] << 8) | this.data[o + 2];
  }

  alphaAt(x: number, y: number): number {
    return this.inside(x, y) ? this.data[(y * this.w + x) * 4 + 3] : 0;
  }

  fill(c: Rgb): this {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) this.set(x, y, c);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb, a = 255): this {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c, a);
    return this;
  }

  hline(x: number, y: number, len: number, c: Rgb, a = 255): this {
    return this.rect(x, y, len, 1, c, a);
  }

  vline(x: number, y: number, len: number, c: Rgb, a = 255): this {
    return this.rect(x, y, 1, len, c, a);
  }

  /** Bresenham line. */
  line(x0: number, y0: number, x1: number, y1: number, c: Rgb): this {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return this;
  }

  /**
   * A shaded ellipse lit from the top left, in the four tones of a ramp. `pick` (optional) can swap a pixel's colour for
   * texture: it gets the pixel, its tone index and a 0..1 shade value.
   */
  ball(cx: number, cy: number, rx: number, ry: number, ramp: Ramp, pick?: (x: number, y: number, tone: number) => Rgb | null): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry, d2 = dx * dx + dy * dy;
        if (d2 > 1) continue;
        const dz = Math.sqrt(1 - d2), lit = dx * -0.5 + dy * -0.65 + dz * 0.58;
        const tone = lit > 0.72 ? 0 : lit > 0.32 ? 1 : lit > -0.12 ? 2 : 3;
        this.set(x, y, pick?.(x, y, tone) ?? ramp[tone]);
      }
    }
    return this;
  }

  /** Put `c` on every empty pixel that touches a filled one (4-neighbour): an outline around what's drawn. */
  outline(c: Rgb): this {
    const ring: number[] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.alphaAt(x, y) > 0) continue;
        if (this.alphaAt(x - 1, y) > 128 || this.alphaAt(x + 1, y) > 128 || this.alphaAt(x, y - 1) > 128 || this.alphaAt(x, y + 1) > 128) ring.push(y * this.w + x);
      }
    }
    for (const i of ring) this.set(i % this.w, (i / this.w) | 0, c);
    return this;
  }

  /** Draw another canvas on top of this one at (x, y). */
  stamp(other: Pix, x: number, y: number): this {
    for (let j = 0; j < other.h; j++) {
      for (let i = 0; i < other.w; i++) {
        const o = (j * other.w + i) * 4, a = other.data[o + 3];
        if (a === 0) continue;
        const c = (other.data[o] << 16) | (other.data[o + 1] << 8) | other.data[o + 2];
        if (a === 255) this.set(x + i, y + j, c);
        else this.blend(x + i, y + j, c, a);
      }
    }
    return this;
  }

  /** A copy of part of this canvas. */
  crop(x: number, y: number, w: number, h: number): Pix {
    const out = new Pix(w, h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        if (!this.inside(x + i, y + j)) continue;
        const o = ((y + j) * this.w + x + i) * 4, q = (j * w + i) * 4;
        out.data.set(this.data.subarray(o, o + 4), q);
      }
    }
    return out;
  }

  clone(): Pix {
    const p = new Pix(this.w, this.h);
    p.data.set(this.data);
    return p;
  }
}
