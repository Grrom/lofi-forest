import { describe, it, expect } from 'vitest';
import type { PlayerAction } from '@lofi/shared';
import { renderPose } from './rig';
import { CLIPS, RIG_VIEWS, frameAt, mirrorOf, poseFor, viewOf } from './poses';
import { lookFor, parseHex, rampOf } from './look';
import { FEET_X, FEET_Y, FRAME_W, RIG_SCALE } from './characterTextures';

const look = lookFor('#4a90e2');
const bounds = (p: ReturnType<typeof renderPose>) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < p.n; i++) {
    x0 = Math.min(x0, p.xs[i]); x1 = Math.max(x1, p.xs[i]);
    y0 = Math.min(y0, p.ys[i]); y1 = Math.max(y1, p.ys[i]);
  }
  return { x0, x1, y0, y1 };
};

describe('character rig', () => {
  it('every action and view renders a figure that fits the frame with its feet on the ground', () => {
    for (const action of Object.keys(CLIPS) as PlayerAction[]) {
      for (const view of RIG_VIEWS) {
        for (let i = 0; i < CLIPS[action].frames; i++) {
          const p = renderPose(poseFor(action, view, i), look, RIG_SCALE);
          const b = bounds(p);
          expect(p.n).toBeGreaterThan(80);
          // reaches the ground (a jump's airborne frames tuck the legs up, so they only have to stay close to it)
          expect(b.y1).toBeGreaterThanOrEqual(action === 'jump' || action === 'runjump' ? -6 : 0);
          expect(b.y1).toBeLessThanOrEqual(2);
          expect(b.y0).toBeGreaterThanOrEqual(-FEET_Y);
          expect(b.x0).toBeGreaterThanOrEqual(-FEET_X);
          expect(b.x1).toBeLessThan(FRAME_W - FEET_X);
        }
      }
    }
  });

  it('uses the outfit colour for the shirt and draws an ink outline', () => {
    const p = renderPose(poseFor('idle', 'front', 0), look, RIG_SCALE);
    const colors = new Set(p.color);
    expect(look.shirt.some((c) => colors.has(c))).toBe(true);
    expect(colors.has(look.ink)).toBe(true);
  });

  it('sitting puts the head lower than standing', () => {
    const stand = renderPose(poseFor('idle', 'side', 0), look, RIG_SCALE);
    const sit = renderPose(poseFor('sit', 'side', 0), look, RIG_SCALE);
    expect(sit.crown[1]).toBeGreaterThan(stand.crown[1]);
  });

  it('renders the same pixels for the same pose', () => {
    const a = renderPose(poseFor('walk', 'front', 3), look, RIG_SCALE);
    const b = renderPose(poseFor('walk', 'front', 3), look, RIG_SCALE);
    expect(Array.from(a.color)).toEqual(Array.from(b.color));
    expect(Array.from(a.xs)).toEqual(Array.from(b.xs));
  });
});

describe('character poses', () => {
  it('maps facings to views and mirrors only left', () => {
    expect(viewOf('down')).toBe('front');
    expect(viewOf('up')).toBe('back');
    expect(viewOf('left')).toBe('side');
    expect(viewOf('right')).toBe('side');
    expect(mirrorOf('left')).toBe(true);
    expect(mirrorOf('right')).toBe(false);
  });

  it('maps diagonals to three-quarter views, mirroring the left-hand ones', () => {
    expect(viewOf('down-right')).toBe('frontSide');
    expect(viewOf('down-left')).toBe('frontSide');
    expect(viewOf('up-right')).toBe('backSide');
    expect(viewOf('up-left')).toBe('backSide');
    expect(mirrorOf('down-left')).toBe(true);
    expect(mirrorOf('up-left')).toBe(true);
    expect(mirrorOf('down-right')).toBe(false);
    expect(mirrorOf('up-right')).toBe(false);
  });

  it('three-quarter walks look different from the straight views', () => {
    const key = (v: (typeof RIG_VIEWS)[number]) => {
      const p = renderPose(poseFor('walk', v, 2), look, RIG_SCALE);
      return Array.from(p.xs).join(',') + '|' + Array.from(p.color).join(',');
    };
    const keys = RIG_VIEWS.map(key);
    expect(new Set(keys).size).toBe(RIG_VIEWS.length);
  });

  it('frameAt steps through the loop on wall-clock time and wraps', () => {
    const { frames, frameMs } = CLIPS.walk;
    expect(frameAt('walk', 0)).toBe(0);
    expect(frameAt('walk', frameMs - 1)).toBe(0);
    expect(frameAt('walk', frameMs)).toBe(1);
    expect(frameAt('walk', frameMs * frames)).toBe(0);
    expect(frameAt('walk', -50)).toBe(0);
  });

  it('walk frames differ from each other', () => {
    const a = renderPose(poseFor('walk', 'side', 0), look, RIG_SCALE);
    const b = renderPose(poseFor('walk', 'side', 2), look, RIG_SCALE);
    expect(Array.from(a.xs)).not.toEqual(Array.from(b.xs));
  });
});

describe('character look', () => {
  it('parses hex colours and falls back on bad input', () => {
    expect(parseHex('#c2410c')).toBe(0xc2410c);
    expect(parseHex('fff')).toBe(0xffffff);
    expect(parseHex('nope')).toBeNull();
    expect(lookFor('nope').shirt).toEqual(lookFor(undefined).shirt);
  });

  it('a ramp runs from light to dark around the base colour', () => {
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    const r = rampOf(0x4a90e2);
    expect(r[1]).toBe(0x4a90e2);
    expect(lum(r[0])).toBeGreaterThan(lum(r[1]));
    expect(lum(r[2])).toBeLessThan(lum(r[1]));
    expect(lum(r[3])).toBeLessThan(lum(r[2]));
  });
});
