import { describe, expect, it } from 'vitest';
import { ART_PALETTE } from '@lofi/shared';
import { renderRows } from '../../engine/art/pixelArt';
import { lookFor } from '../../engine/character/look';
import {
  ALL_ACTIONS,
  ALL_FACINGS,
  NPC_POSES,
  NPC_SPECIES,
  STUDIO_FEET_X,
  STUDIO_FRAME_H,
  STUDIO_FRAME_W,
  STUDIO_RIG_SCALE,
  applyPixelEdit,
  formatAllFramesPoseSnippet,
  formatPoseSnippet,
  npcFrameKey,
  rgbaToPixelRowsAndPalette,
  parseSizedPixelsJson,
  paletteSwatchesOf,
  parseAllFramesPoseJson,
  parsePoseJson,
  readPixelHex,
  renderFrameBuffer,
  renderNpcFrameBuffer,
  resizeRgbaCanvas,
  screenDeltaToPoseDelta,
  computePlayerFeetAnchor,
  formatPixelsJson,
  parsePixelsJson,
  isValidRgbaLength,
} from './spriteSheetModel';

describe('spriteSheetModel', () => {
  it('renders 64x64 opaque frames and mirrors left facings relative to right facings', () => {
    const ne = renderFrameBuffer('run', 'up-right', 1, '#b85344', 'none');
    const nw = renderFrameBuffer('run', 'up-left', 1, '#b85344', 'none');

    expect(ne.width).toBe(STUDIO_FRAME_W);
    expect(ne.height).toBe(STUDIO_FRAME_H);
    expect(ne.mirrored).toBe(false);
    expect(nw.mirrored).toBe(true);

    // Every filled pixel in NE mirrors across x = STUDIO_FEET_X in NW
    let filled = 0;
    for (let y = 0; y < STUDIO_FRAME_H; y++) {
      for (let x = 0; x < STUDIO_FRAME_W; x++) {
        const hex = readPixelHex(ne.rgba, x, y);
        if (hex !== null) {
          filled++;
          const mx = STUDIO_FEET_X + (STUDIO_FEET_X - x);
          if (mx >= 0 && mx < STUDIO_FRAME_W) {
            expect(readPixelHex(nw.rgba, mx, y)).toBe(hex);
          }
        }
      }
    }
    expect(filled).toBeGreaterThan(100);
  });

  it('supports every action and facing without throwing', () => {
    for (const action of ALL_ACTIONS) {
      for (const facing of ALL_FACINGS) {
        const frame = renderFrameBuffer(action, facing, 0, '#1a1c23', 'beanie');
        expect(frame.rgba.length).toBe(STUDIO_FRAME_W * STUDIO_FRAME_H * 4);
      }
    }
  });

  it('applies pose overrides to rendered output', () => {
    const base = renderFrameBuffer('run', 'up-right', 1, '#b85344', 'none');
    const lifted = renderFrameBuffer('run', 'up-right', 1, '#b85344', 'none', { by: -16 });
    expect(lifted.pose.by).toBe(-16);
    expect(Array.from(lifted.rgba)).not.toEqual(Array.from(base.rgba));
  });

  it('paints, erases, and mirrors pixels without mutating the source buffer', () => {
    const base = new Uint8ClampedArray(STUDIO_FRAME_W * STUDIO_FRAME_H * 4);
    const painted = applyPixelEdit(base, 10, 12, '#b85344', true);
    expect(readPixelHex(base, 10, 12)).toBeNull();
    expect(readPixelHex(painted, 10, 12)).toBe('#b85344');
    expect(readPixelHex(painted, STUDIO_FRAME_W - 1 - 10, 12)).toBe('#b85344');

    const erased = applyPixelEdit(painted, 10, 12, null, false);
    expect(readPixelHex(erased, 10, 12)).toBeNull();
    expect(readPixelHex(erased, STUDIO_FRAME_W - 1 - 10, 12)).toBe('#b85344');
  });

  it('supports custom buffer dimensions in applyPixelEdit and readPixelHex', () => {
    const buf = new Uint8ClampedArray(32 * 16 * 4);
    const painted = applyPixelEdit(buf, 5, 3, '#6a8f63', true, 32, 16);
    expect(readPixelHex(painted, 5, 3, 32, 16)).toBe('#6a8f63');
    expect(readPixelHex(painted, 26, 3, 32, 16)).toBe('#6a8f63');
    expect(readPixelHex(painted, 5, 16, 32, 16)).toBeNull();
  });

  it('extracts unique palette swatches and formats pose snippets', () => {
    const swatches = paletteSwatchesOf(lookFor('#b85344', 'cap'));
    expect(swatches.length).toBeGreaterThan(8);
    expect(new Set(swatches).size).toBe(swatches.length);

    const json = formatPoseSnippet({ fx: 3.1234, lean: 2.5 });
    expect(JSON.parse(json)).toEqual({ fx: 3.12, lean: 2.5 });
  });

  it('converts screen drag deltas into pre-yaw pose deltas respecting mirror and yaw', () => {
    const side = screenDeltaToPoseDelta(STUDIO_RIG_SCALE * 4, -STUDIO_RIG_SCALE * 4, 4, 0, false);
    expect(side.dx).toBeCloseTo(1, 5);
    expect(side.dy).toBeCloseTo(-1, 5);
    expect(side.dz).toBeCloseTo(0, 5);

    const mirrored = screenDeltaToPoseDelta(STUDIO_RIG_SCALE * 4, 0, 4, 0, true);
    expect(mirrored.dx).toBeCloseTo(-1, 5);

    const diagYaw = (-84 * Math.PI) / 180;
    const diag = screenDeltaToPoseDelta(STUDIO_RIG_SCALE * 4, 0, 4, diagYaw, false);
    expect(diag.dx).toBeCloseTo(Math.cos(diagYaw), 5);
    expect(diag.dz).toBeCloseTo(-Math.sin(diagYaw), 5);
  });

  it('parses and validates editable pose JSON', () => {
    const valid = parsePoseJson(
      JSON.stringify({
        lean: 3.2,
        depthDim: false,
        footPitch: [-0.24, 0.63],
        elbows: [
          [-1.21, -0.85, 0.89],
          [-1.49, -0.85, -0.17],
        ],
      })
    );
    expect(valid).toEqual({
      ok: true,
      pose: {
        lean: 3.2,
        depthDim: false,
        footPitch: [-0.24, 0.63],
        elbows: [
          [-1.21, -0.85, 0.89],
          [-1.49, -0.85, -0.17],
        ],
      },
    });

    expect(parsePoseJson('{bad')).toMatchObject({ ok: false });
    expect(parsePoseJson('[]')).toMatchObject({ ok: false });
    expect(parsePoseJson('{"unknownKey": 1}')).toEqual({ ok: false, error: 'Unknown pose key "unknownKey"' });
    expect(parsePoseJson('{"lean": "fast"}')).toEqual({ ok: false, error: '"lean" must be a finite number' });
    expect(parsePoseJson('{"elbows": [[1, 2], [3, 4, 5]]}')).toEqual({
      ok: false,
      error: '"elbows" must be [[x, y, z], [x, y, z]]',
    });
  });

  it('formats and validates all-frames pose JSON arrays', () => {
    const json = formatAllFramesPoseSnippet([
      { lean: 2.5, fx: 1.234 },
      { lean: 3.0, fx: -1.5 },
    ]);
    const parsed = parseAllFramesPoseJson(json, 2);
    expect(parsed).toEqual({
      ok: true,
      poses: [
        { lean: 2.5, fx: 1.23 },
        { lean: 3, fx: -1.5 },
      ],
    });

    expect(parseAllFramesPoseJson('{}', 2)).toEqual({
      ok: false,
      error: 'Expected an array of 2 frame poses',
    });
    expect(parseAllFramesPoseJson('[{"lean": 1}]', 2)).toEqual({
      ok: false,
      error: 'Expected 2 frame poses, got 1',
    });
    expect(parseAllFramesPoseJson('[{"lean": 1}, {"bad": 2}]', 2)).toEqual({
      ok: false,
      error: 'Frame 1: Unknown pose key "bad"',
    });
  });

  describe('NPC rendering', () => {
    it('renders all duck poses for both species at non-zero size with opaque pixels', () => {
      for (const species of NPC_SPECIES.duck) {
        for (const pose of NPC_POSES.duck) {
          const { width, height, rgba } = renderNpcFrameBuffer('duck', species, pose);
          expect(width).toBeGreaterThan(0);
          expect(height).toBeGreaterThan(0);
          expect(rgba.length).toBe(width * height * 4);
          const hasOpaque = Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3]).some((a) => a > 0);
          expect(hasOpaque, `duck ${species} ${pose} should have opaque pixels`).toBe(true);
        }
      }
    });

    it('renders all frog poses at non-zero size with opaque pixels', () => {
      for (const pose of NPC_POSES.frog) {
        const { width, height, rgba } = renderNpcFrameBuffer('frog', null, pose);
        expect(width).toBeGreaterThan(0);
        expect(height).toBeGreaterThan(0);
        const hasOpaque = Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3]).some((a) => a > 0);
        expect(hasOpaque, `frog ${pose} should have opaque pixels`).toBe(true);
      }
    });

    it('renders all bird poses for both species at non-zero size with opaque pixels', () => {
      for (const species of NPC_SPECIES.bird) {
        for (const pose of NPC_POSES.bird) {
          const { width, height, rgba } = renderNpcFrameBuffer('bird', species, pose);
          expect(width).toBeGreaterThan(0);
          expect(height).toBeGreaterThan(0);
          const hasOpaque = Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3]).some((a) => a > 0);
          expect(hasOpaque, `bird ${species} ${pose} should have opaque pixels`).toBe(true);
        }
      }
    });

    it('renders all owl poses at non-zero size with opaque pixels', () => {
      for (const pose of NPC_POSES.owl) {
        const { width, height, rgba } = renderNpcFrameBuffer('owl', null, pose);
        expect(width).toBeGreaterThan(0);
        expect(height).toBeGreaterThan(0);
        const hasOpaque = Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3]).some((a) => a > 0);
        expect(hasOpaque, `owl ${pose} should have opaque pixels`).toBe(true);
      }
    });

    it('npcFrameKey builds correct keys and player key format is unchanged', () => {
      expect(npcFrameKey('duck', 'drake', 'swim')).toBe('npc:duck:drake:swim');
      expect(npcFrameKey('frog', null, 'sit')).toBe('npc:frog::sit');
      expect(npcFrameKey('bird', 'sparrow', 'peck')).toBe('npc:bird:sparrow:peck');
      expect(npcFrameKey('owl', null, 'blink')).toBe('npc:owl::blink');
      // Player key format unchanged: action|facing|frame — verify separator collision cannot occur
      expect('run|up-right|0'.startsWith('npc:')).toBe(false);
    });

    it('NPC_POSES and NPC_SPECIES contain expected values', () => {
      expect(NPC_POSES.duck).toContain('swim');
      expect(NPC_POSES.frog).toContain('croak');
      expect(NPC_POSES.bird).toContain('flyUp');
      expect(NPC_POSES.owl).toContain('blink');
      expect(NPC_SPECIES.duck).toContain('drake');
      expect(NPC_SPECIES.duck).toContain('hen');
      expect(NPC_SPECIES.bird).toContain('sparrow');
      expect(NPC_SPECIES.bird).toContain('robin');
      expect(NPC_SPECIES.frog).toBeNull();
      expect(NPC_SPECIES.owl).toBeNull();
    });
  });

  describe('pixel JSON serialization', () => {
    it('formatPixelsJson produces valid JSON that round-trips via parsePixelsJson', () => {
      const { width, height, rgba } = renderNpcFrameBuffer('duck', 'drake', 'stand');
      const json = formatPixelsJson(rgba, width, height);
      const parsed = JSON.parse(json);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBe(height);
      expect(parsed[0].length).toBe(width);

      const result = parsePixelsJson(json, width, height);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(Array.from(result.rgba)).toEqual(Array.from(rgba));
      }
    });

    it('round-trips a player frame buffer', () => {
      const { rgba } = renderFrameBuffer('run', 'right', 0, '#b85344', 'none');
      const { width: w, height: h } = { width: 64, height: 64 };
      const json = formatPixelsJson(rgba, w, h);
      const result = parsePixelsJson(json, w, h);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(Array.from(result.rgba)).toEqual(Array.from(rgba));
      }
    });

    it('formatPixelsJson produces null for transparent pixels and #rrggbb for opaque', () => {
      const rgba = new Uint8ClampedArray(2 * 1 * 4);
      // pixel (0,0): opaque red
      rgba[0] = 255; rgba[1] = 0; rgba[2] = 0; rgba[3] = 255;
      // pixel (1,0): transparent
      rgba[4] = 0; rgba[5] = 0; rgba[6] = 0; rgba[7] = 0;
      const json = formatPixelsJson(rgba, 2, 1);
      const parsed = JSON.parse(json);
      expect(parsed[0][0]).toBe('#ff0000');
      expect(parsed[0][1]).toBeNull();
    });

    it('parsePixelsJson rejects wrong row count', () => {
      const result = parsePixelsJson('[[null, null]]', 2, 3);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/Expected 3 rows, got 1/);
      }
    });

    it('parsePixelsJson rejects wrong column count', () => {
      const result = parsePixelsJson('[[null], [null], [null]]', 2, 3);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/Row 0: expected 2 cells, got 1/);
      }
    });

    it('parsePixelsJson rejects malformed hex strings', () => {
      const result = parsePixelsJson('[["#zzzzzz"]]', 1, 1);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/Row 0, col 0/);
      }
    });

    it('parsePixelsJson rejects non-array input', () => {
      const result = parsePixelsJson('{}', 2, 2);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/Expected an array/);
      }
    });

    it('parsePixelsJson rejects invalid JSON', () => {
      const result = parsePixelsJson('{bad', 2, 2);
      expect(result.ok).toBe(false);
    });
  });

  describe('resizeRgbaCanvas', () => {
    it('same-size resize is a no-op copy', () => {
      const src = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255]);
      const result = resizeRgbaCanvas(src, 2, 2, 2, 2);
      expect(Array.from(result)).toEqual(Array.from(src));
    });

    it('growing adds transparent rows/columns only at expected edges (top and sides)', () => {
      // 1x1 red pixel grown to 3x3 — should land at bottom-center (1,2)
      const src = new Uint8ClampedArray([255, 0, 0, 255]);
      const result = resizeRgbaCanvas(src, 1, 1, 3, 3);
      expect(result.length).toBe(3 * 3 * 4);
      // bottom-center: offsetX = floor((3-1)/2) = 1, offsetY = 3-1 = 2
      // pixel at (1,2) should be red
      const o = (2 * 3 + 1) * 4;
      expect(result[o]).toBe(255);
      expect(result[o + 1]).toBe(0);
      expect(result[o + 2]).toBe(0);
      expect(result[o + 3]).toBe(255);
      // all other pixels should be transparent
      for (let i = 0; i < result.length / 4; i++) {
        if (i === 2 * 3 + 1) continue;
        expect(result[i * 4 + 3]).toBe(0);
      }
    });

    it('shrinking crops from top/left-right without throwing', () => {
      // 3x3 all-green canvas shrunk to 1x1 — bottom-center crop: offsetX=floor((1-3)/2)=-1, offsetY=1-3=-2
      // src pixel (1,2) maps to dest (1+(-1), 2+(-2)) = (0,0) — that is green
      const src = new Uint8ClampedArray(3 * 3 * 4);
      for (let i = 0; i < 9; i++) {
        src[i * 4] = 0; src[i * 4 + 1] = 128; src[i * 4 + 2] = 0; src[i * 4 + 3] = 255;
      }
      const result = resizeRgbaCanvas(src, 3, 3, 1, 1);
      expect(result.length).toBe(4);
      expect(result[1]).toBe(128); // green
      expect(result[3]).toBe(255); // opaque
    });

    it('round-trip grow then shrink back restores original pixels when no extra area was painted', () => {
      const { rgba } = renderNpcFrameBuffer('duck', 'drake', 'stand');
      const duck = renderNpcFrameBuffer('duck', 'drake', 'stand');
      const grown = resizeRgbaCanvas(rgba, duck.width, duck.height, duck.width + 4, duck.height + 4);
      const restored = resizeRgbaCanvas(grown, duck.width + 4, duck.height + 4, duck.width, duck.height);
      expect(Array.from(restored)).toEqual(Array.from(rgba));
    });
  });

  describe('renderFrameBuffer parameterized canvas', () => {
    it('with no optional params behaves identically to the original fixed-size behavior', () => {
      const standard = renderFrameBuffer('run', 'right', 0, '#b85344', 'none');
      expect(standard.width).toBe(STUDIO_FRAME_W);
      expect(standard.height).toBe(STUDIO_FRAME_H);
      expect(standard.rgba.length).toBe(STUDIO_FRAME_W * STUDIO_FRAME_H * 4);
    });

    it('with explicit size params uses the provided dimensions', () => {
      const big = renderFrameBuffer('idle', 'down', 0, '#b85344', 'none', undefined, 80, 80, 40, 74);
      expect(big.width).toBe(80);
      expect(big.height).toBe(80);
      expect(big.rgba.length).toBe(80 * 80 * 4);
    });

    it('growing the canvas does not throw and produces at least some opaque pixels', () => {
      const big = renderFrameBuffer('run', 'right', 1, '#b85344', 'none', undefined, 80, 80, 40, 74);
      const hasOpaque = Array.from({ length: big.rgba.length / 4 }, (_, i) => big.rgba[i * 4 + 3]).some((a) => a > 0);
      expect(hasOpaque).toBe(true);
    });
  });

  describe('renderNpcFrameBuffer parameterized canvas', () => {
    it('with no destW/destH returns native dimensions (existing behavior)', () => {
      const native = renderNpcFrameBuffer('duck', 'drake', 'stand');
      expect(native.width).toBeGreaterThan(0);
      expect(native.height).toBeGreaterThan(0);
      expect(native.rgba.length).toBe(native.width * native.height * 4);
    });

    it('with explicit destW/destH returns the requested dimensions', () => {
      const native = renderNpcFrameBuffer('duck', 'drake', 'stand');
      const bigger = renderNpcFrameBuffer('duck', 'drake', 'stand', native.width + 4, native.height + 4);
      expect(bigger.width).toBe(native.width + 4);
      expect(bigger.height).toBe(native.height + 4);
      expect(bigger.rgba.length).toBe((native.width + 4) * (native.height + 4) * 4);
    });

    it('growing an NPC canvas preserves all original opaque pixels (they appear inside the new bounds)', () => {
      const native = renderNpcFrameBuffer('duck', 'drake', 'stand');
      const bigger = renderNpcFrameBuffer('duck', 'drake', 'stand', native.width + 4, native.height + 4);
      // Count opaque pixels in both — same number since we only added transparent area
      const countOpaque = (buf: Uint8ClampedArray) =>
        Array.from({ length: buf.length / 4 }, (_, i) => buf[i * 4 + 3]).filter((a) => a > 0).length;
      expect(countOpaque(bigger.rgba)).toBe(countOpaque(native.rgba));
    });
  });


  describe('computePlayerFeetAnchor', () => {
    it('at native size returns STUDIO_FEET_X and STUDIO_FEET_Y unchanged', () => {
      const { feetX, feetY } = computePlayerFeetAnchor(STUDIO_FRAME_W, STUDIO_FRAME_H);
      expect(feetX).toBe(STUDIO_FEET_X);
      expect(feetY).toBe(58); // STUDIO_FEET_Y
    });

    it('centers feetX horizontally for any width', () => {
      expect(computePlayerFeetAnchor(80, 64).feetX).toBe(40);
      expect(computePlayerFeetAnchor(32, 64).feetX).toBe(16);
    });

    it('preserves the 6-px bottom inset for any height', () => {
      expect(computePlayerFeetAnchor(64, 80).feetY).toBe(74); // 80 - 6
      expect(computePlayerFeetAnchor(64, 48).feetY).toBe(42); // 48 - 6
    });
  });

  describe('isValidRgbaLength', () => {
    it('returns true when length exactly matches frameW * frameH * 4', () => {
      const buf = new Uint8ClampedArray(4 * 4 * 4);
      expect(isValidRgbaLength(buf, 4, 4)).toBe(true);
    });

    it('returns false when length is too short', () => {
      const buf = new Uint8ClampedArray(4 * 4 * 4 - 1);
      expect(isValidRgbaLength(buf, 4, 4)).toBe(false);
    });

    it('returns false when length is too long', () => {
      const buf = new Uint8ClampedArray(4 * 4 * 4 + 4);
      expect(isValidRgbaLength(buf, 4, 4)).toBe(false);
    });

    it('returns true for a native STUDIO_FRAME_W x STUDIO_FRAME_H buffer', () => {
      const { rgba } = renderFrameBuffer('run', 'right', 0, '#b85344', 'none');
      expect(isValidRgbaLength(rgba, STUDIO_FRAME_W, STUDIO_FRAME_H)).toBe(true);
    });

    it('returns false when buffer sized for one dimension is checked against another', () => {
      const buf = new Uint8ClampedArray(32 * 48 * 4); // 32x48
      expect(isValidRgbaLength(buf, 64, 64)).toBe(false);
      expect(isValidRgbaLength(buf, 32, 48)).toBe(true);
    });
  });
});
describe('rgbaToPixelRowsAndPalette', () => {
  const buf = (cells: Array<string | null>) => {
    const out = new Uint8ClampedArray(cells.length * 4);
    cells.forEach((hex, i) => {
      if (!hex) return;
      const n = parseInt(hex.slice(1), 16);
      out.set([(n >>> 16) & 255, (n >>> 8) & 255, n & 255, 255], i * 4);
    });
    return out;
  };

  it('converts a solid palette color', () => {
    const hex = ART_PALETTE.swatch.cream;
    const out = rgbaToPixelRowsAndPalette(buf([hex, hex, hex, hex]), 2, 2);
    expect(out.rows).toEqual(['aa', 'aa']);
    expect(Object.keys(out.colors)).toEqual(['a']);
    expect(renderRows(out.rows, out.colors).data).toEqual(renderRows(['aa', 'aa'], { a: 'swatch.cream' }).data);
  });

  it('writes transparent pixels as dots', () => {
    expect(rgbaToPixelRowsAndPalette(buf([null, null]), 2, 1)).toEqual({ rows: ['..'], colors: {} });
  });

  it('assigns letters by first appearance and round-trips the pattern', () => {
    const a = ART_PALETTE.swatch.cream;
    const b = ART_PALETTE.swatch.mustard;
    const rgba = buf([b, null, a, a, b, null]);
    const out = rgbaToPixelRowsAndPalette(rgba, 3, 2);
    expect(out.rows).toEqual(['a.b', 'ba.']);
    expect(new Uint8ClampedArray(renderRows(out.rows, out.colors).data)).toEqual(rgba);
  });

  it('snaps a color with no palette match instead of throwing', () => {
    const out = rgbaToPixelRowsAndPalette(buf(['#ff00ff']), 1, 1);
    expect(out.rows).toEqual(['a']);
    expect(out.colors.a).toMatch(/^\w+\.\w+$/);
  });
});

describe('parseSizedPixelsJson', () => {
  const grid = (w: number, h: number) => JSON.stringify(Array.from({ length: h }, () => Array(w).fill('#000000')));

  it('takes width and height from the JSON', () => {
    expect(parseSizedPixelsJson(grid(16, 15))).toMatchObject({ ok: true, width: 16, height: 15 });
    expect(parseSizedPixelsJson(grid(20, 12))).toMatchObject({ ok: true, width: 20, height: 12 });
  });

  it.each(['[]', '[[]]', '{}', '[[null,null],[null]]', '[["red"]]', '[[null', grid(257, 1)])('rejects %s', (text) => {
    expect(parseSizedPixelsJson(text).ok).toBe(false);
  });
});
