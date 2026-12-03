import { describe, expect, it } from 'vitest';
import { lookFor } from '../../engine/character/look';
import {
  ALL_ACTIONS,
  ALL_FACINGS,
  STUDIO_FEET_X,
  STUDIO_FRAME_H,
  STUDIO_FRAME_W,
  STUDIO_RIG_SCALE,
  applyPixelEdit,
  formatAllFramesPoseSnippet,
  formatPoseSnippet,
  paletteSwatchesOf,
  parseAllFramesPoseJson,
  parsePoseJson,
  readPixelHex,
  renderFrameBuffer,
  screenDeltaToPoseDelta,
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
});
