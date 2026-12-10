import { describe, it, expect } from 'vitest';
import {
  ROOT_MARGIN,
  SHAPES_PER_VARIANT,
  SWAY_FRAMES,
  SWAY_FRAME_MS,
  TREE_VARIANTS,
  canopyMetrics,
  renderCanopy,
  renderTrunk,
  swayFrameAt,
  treeLook,
  windAt,
  type WindLevel,
} from './treeArt';

const alphaAt = (p: { w: number; rgba: Uint8Array }, x: number, y: number) => p.rgba[(y * p.w + x) * 4 + 3];
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

describe('tree art', () => {
  it('every variant, shape, frame and wind fits its canvas with a clear border', () => {
    for (const v of TREE_VARIANTS) {
      for (let s = 0; s < SHAPES_PER_VARIANT; s++) {
        for (const wind of [0, 1, 2] as WindLevel[]) {
          for (let f = 0; f < SWAY_FRAMES; f++) {
            const p = renderCanopy(v, s, f, wind);
            let count = 0;
            for (let y = 0; y < p.h; y++) {
              for (let x = 0; x < p.w; x++) {
                if (!alphaAt(p, x, y)) continue;
                count++;
                // nothing touches the edge, so nothing is cut off mid-sway
                expect(x > 0 && y > 0 && x < p.w - 1 && y < p.h - 1, `${v}/${s}/${wind}/${f} at ${x},${y}`).toBe(true);
              }
            }
            expect(count).toBeGreaterThan(400);
          }
        }
      }
    }
  });

  it('is deterministic', () => {
    const a = renderCanopy('oak', 1, 3, 1), b = renderCanopy('oak', 1, 3, 1);
    expect(same(a.rgba, b.rgba)).toBe(true);
    expect(same(renderTrunk('pine', 2).rgba, renderTrunk('pine', 2).rgba)).toBe(true);
  });

  it('sways: frames of a cycle differ, and a gust moves further than calm', () => {
    for (const v of TREE_VARIANTS) {
      const frames = Array.from({ length: SWAY_FRAMES }, (_, f) => renderCanopy(v, 0, f, 0).rgba);
      expect(new Set(frames.map((r) => Array.from(r).join(','))).size).toBeGreaterThan(3);
      expect(same(renderCanopy(v, 0, 2, 0).rgba, renderCanopy(v, 0, 2, 1).rgba)).toBe(false);
    }
    // the cycle closes: frame 0 is the pose the loop returns to
    const sway = (wind: WindLevel) => {
      const centre = (f: number) => {
        const p = renderCanopy('oak', 0, f, wind);
        let sum = 0, n = 0;
        for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (alphaAt(p, x, y)) { sum += x; n++; }
        return sum / n;
      };
      const xs = Array.from({ length: SWAY_FRAMES }, (_, f) => centre(f));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(sway(1)).toBeGreaterThan(sway(0));
    expect(sway(2)).toBeGreaterThan(sway(1));
  });

  it('sways as a travelling wave: the crown top swings further than its base', () => {
    const extent = (f: number, rows: (y: number, h: number) => boolean) => {
      const p = renderCanopy('oak', 0, f, 0);
      let sum = 0, n = 0;
      for (let y = 0; y < p.h; y++) {
        if (!rows(y, p.h)) continue;
        for (let x = 0; x < p.w; x++) if (alphaAt(p, x, y)) { sum += x; n++; }
      }
      return sum / n;
    };
    const range = (rows: (y: number, h: number) => boolean) => {
      const xs = Array.from({ length: SWAY_FRAMES }, (_, f) => extent(f, rows));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(range((y, h) => y < h * 0.4)).toBeGreaterThan(range((y, h) => y > h * 0.7));
  });

  it('shapes of one variant are different trees', () => {
    for (const v of TREE_VARIANTS) {
      const keys = Array.from({ length: SHAPES_PER_VARIANT }, (_, s) => Array.from(renderCanopy(v, s, 0, 0).rgba).join(','));
      expect(new Set(keys).size).toBe(SHAPES_PER_VARIANT);
    }
  });

  it('trunks stand on their roots with a clear margin and no shadow baked in', () => {
    for (const v of TREE_VARIANTS) {
      for (let shape = 0; shape < SHAPES_PER_VARIANT; shape++) {
        const t = renderTrunk(v, shape);
        expect(alphaAt(t, t.w / 2, t.h - 1)).toBe(0); // below the roots
        expect(alphaAt(t, t.w / 2, t.h - ROOT_MARGIN - 2), `${v}/${shape}`).toBe(255);
        for (let y = 0; y < t.h; y++) expect(alphaAt(t, 0, y) + alphaAt(t, t.w - 1, y)).toBe(0);
        for (let x = 0; x < t.w; x++) expect(alphaAt(t, x, 0)).toBe(0);
      }
    }
  });

  it('every tree is one piece: the crown overlaps its trunk and limbs', () => {
    for (const v of TREE_VARIANTS) {
      const trunk = renderTrunk(v, 0), crown = renderCanopy(v, 0, 0, 0), m = canopyMetrics(v, 0);
      let shared = 0;
      for (let y = 0; y < trunk.h; y++) {
        for (let x = 0; x < trunk.w; x++) {
          const cx = x - trunk.w / 2 + crown.w / 2, cy = y - trunk.h + m.ground;
          if (cx >= 0 && cy >= 0 && cx < crown.w && cy < crown.h && alphaAt(trunk, x, y) && alphaAt(crown, cx, cy)) shared++;
        }
      }
      expect(shared, v).toBeGreaterThan(50);
    }
  });

  it('there are five kinds, each far taller than a character', () => {
    expect(TREE_VARIANTS).toEqual(['oak', 'pine', 'willow', 'birch', 'cedar']);
    for (const v of TREE_VARIANTS) {
      const crown = renderCanopy(v, 0, 0, 0);
      let top = 0;
      while (!crown.rgba.subarray(top * crown.w * 4, (top + 1) * crown.w * 4).some((n) => n)) top++;
      expect(canopyMetrics(v, 0).ground - ROOT_MARGIN - top, v).toBeGreaterThan(176);
    }
  });

  it('a pine ends in a sharp point that widens downward', () => {
    for (let shape = 0; shape < SHAPES_PER_VARIANT; shape++) {
      const p = renderCanopy('pine', shape, 0, 0);
      const width = (y: number) => Array.from({ length: p.w }, (_, x) => alphaAt(p, x, y)).filter(Boolean).length;
      let top = 0;
      while (!width(top)) top++;
      expect(width(top)).toBeLessThanOrEqual(4);
      expect(width(top + 6)).toBeLessThanOrEqual(8);
      expect(width(top + 30)).toBeGreaterThan(width(top + 6) * 2);
    }
  });


  it("anti-aliases trunk and canopy silhouettes and internal overlaps with hue-true woodland ramps", () => {
    const offHue = new Set([0x2a2d38, 0x1a1c23, 0x1d1f26, 0x525864, 0x3b404a]); // shirt/hair/pants swatches
    for (const v of TREE_VARIANTS) {
      const trunk = renderTrunk(v, 0);
      const canopy = renderCanopy(v, 0, 0, 0);
      const trunkColors = new Set<number>();
      const canopyColors = new Set<number>();

      for (let i = 0; i < trunk.w * trunk.h; i++) {
        if (trunk.rgba[i * 4 + 3] === 0) continue;
        expect(trunk.rgba[i * 4 + 3]).toBe(255);
        const c = (trunk.rgba[i * 4]! << 16) | (trunk.rgba[i * 4 + 1]! << 8) | trunk.rgba[i * 4 + 2]!;
        expect(offHue.has(c), `${v} trunk off-hue ${c.toString(16)}`).toBe(false);
        trunkColors.add(c);
      }
      for (let i = 0; i < canopy.w * canopy.h; i++) {
        if (canopy.rgba[i * 4 + 3] === 0) continue;
        expect(canopy.rgba[i * 4 + 3]).toBe(255);
        const c = (canopy.rgba[i * 4]! << 16) | (canopy.rgba[i * 4 + 1]! << 8) | canopy.rgba[i * 4 + 2]!;
        expect(offHue.has(c), `${v} canopy off-hue ${c.toString(16)}`).toBe(false);
        canopyColors.add(c);
      }
      // Intermediate AA bridge tones expand each sprite beyond its raw 4-tone cel ramp + 1 ink
      expect(trunkColors.size, `${v} trunk tones`).toBeGreaterThanOrEqual(6);
      expect(canopyColors.size, `${v} canopy tones`).toBeGreaterThanOrEqual(5);
    }

    // Pine canopies keep forest-green outlines (#18221e / #2a4237 / #2e4f42) rather than harsh black character ink (#14161a)
    const pine = renderCanopy("pine", 0, 0, 0);
    for (let i = 0; i < pine.w * pine.h; i++) {
      if (pine.rgba[i * 4 + 3] === 0) continue;
      const c = (pine.rgba[i * 4]! << 16) | (pine.rgba[i * 4 + 1]! << 8) | pine.rgba[i * 4 + 2]!;
      expect(c).not.toBe(0x14161a);
    }
  });

  it('birch has pale bark and the others brown', () => {
    const brightness = (v: 'birch' | 'oak') => {
      const t = renderTrunk(v, 0);
      let sum = 0, n = 0;
      for (let i = 0; i < t.w * t.h; i++) {
        if (t.rgba[i * 4 + 3] !== 255) continue;
        sum += t.rgba[i * 4] + t.rgba[i * 4 + 1] + t.rgba[i * 4 + 2];
        n++;
      }
      return sum / n;
    };
    expect(brightness('birch')).toBeGreaterThan(brightness('oak'));
  });
});

describe('tree placement, wind and timing', () => {
  it('the same tile always grows the same tree, and a grove is oak and willow only', () => {
    expect(treeLook(48, 22)).toEqual(treeLook(48, 22));
    const kinds = new Set<string>();
    for (let x = 40; x < 80; x += 3) for (let y = 18; y < 48; y += 3) kinds.add(treeLook(x, y).variant);
    expect([...kinds].sort()).toEqual(['oak', 'willow']);
    const look = treeLook(10, 10);
    expect(look.shape).toBeGreaterThanOrEqual(0);
    expect(look.shape).toBeLessThan(SHAPES_PER_VARIANT);
    expect(look.phase).toBeGreaterThanOrEqual(0);
    expect(look.phase).toBeLessThan(SWAY_FRAMES);
  });

  it('sway frames step on wall-clock time, wrap, and shift by phase', () => {
    expect(swayFrameAt(0, 0)).toBe(0);
    expect(swayFrameAt(SWAY_FRAME_MS - 1, 0)).toBe(0);
    expect(swayFrameAt(SWAY_FRAME_MS, 0)).toBe(1);
    expect(swayFrameAt(SWAY_FRAME_MS * SWAY_FRAMES, 0)).toBe(0);
    expect(swayFrameAt(0, 3)).toBe(3);
    expect(swayFrameAt(SWAY_FRAME_MS * 6, 5)).toBe(11 % SWAY_FRAMES);
    for (let t = 0; t < 20000; t += 777) {
      const f = swayFrameAt(t, 7);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(SWAY_FRAMES);
    }
  });

  it('wind comes and goes, and reaches trees further east later', () => {
    let calm = 0, gust = 0;
    for (let t = 0; t < 240000; t += 250) (windAt(t, 50) ? gust++ : calm++);
    expect(calm).toBeGreaterThan(0);
    expect(gust).toBeGreaterThan(0);
    expect(gust).toBeLessThan(calm); // mostly a gentle sway
    let differs = false;
    for (let t = 0; t < 240000 && !differs; t += 250) differs = windAt(t, 40) !== windAt(t, 70);
    expect(differs).toBe(true);

    // Occasional gusts reach both level 1 (breeze edge) and level 2 (gust crest)
    const seenLevels = new Set<WindLevel>();
    for (let t = 0; t < 260000; t += 250) seenLevels.add(windAt(t, 50));
    expect(seenLevels.has(0)).toBe(true);
    expect(seenLevels.has(1)).toBe(true);
    expect(seenLevels.has(2)).toBe(true);
  });
});
