import { describe, expect, it } from 'vitest';
import { RING_LIFE_MS, SINK_PX, SPLASH_LIFE_MS, ringShape, sampleSplash, sinkAt } from './swimFx';
import { swimsAt, type CollisionMap } from './collision';
import { createSplashBuffer, createWaterExitBuffer } from '../audio/synths';
import { EXIT_LIFE_MS, sampleDrips, sampleExitRings } from './swimFx';

describe('sinkAt', () => {
  it('eases down to the swimming depth when wading in', () => {
    expect(sinkAt(0, 'small')).toBe(0);
    expect(sinkAt(130, 'small')).toBeGreaterThan(0);
    expect(sinkAt(5000, 'small')).toBe(SINK_PX);
  });

  it('dunks deeper after a jump, then floats back up', () => {
    const depths = Array.from({ length: 80 }, (_, i) => sinkAt(i * 10, 'big'));
    expect(Math.max(...depths)).toBeGreaterThan(SINK_PX + 6);
    expect(sinkAt(5000, 'big')).toBe(SINK_PX);
  });
});

describe('sampleSplash', () => {
  it('throws water up, higher and in greater quantity for a jump', () => {
    const big = sampleSplash(250, 'big').pixels, small = sampleSplash(150, 'small').pixels;
    expect(big.length).toBeGreaterThan(small.length);
    expect(Math.min(...big.map((p) => p.y))).toBeLessThan(Math.min(...small.map((p) => p.y)));
  });

  it('has a frog-sized version that stays smaller than wading in', () => {
    const tiny = sampleSplash(130, 'tiny').pixels, small = sampleSplash(130, 'small').pixels;
    expect(tiny.length).toBeGreaterThan(0);
    expect(Math.min(...tiny.map((p) => p.y))).toBeGreaterThan(Math.min(...small.map((p) => p.y)));
    expect(sampleSplash(SPLASH_LIFE_MS.tiny, 'tiny')).toEqual({ pixels: [], rings: [] });
  });

  it('spreads rings and is over after its lifetime', () => {
    expect(sampleSplash(500, 'big').rings.length).toBeGreaterThan(1);
    expect(sampleSplash(SPLASH_LIFE_MS.big, 'big')).toEqual({ pixels: [], rings: [] });
  });

  it('is deterministic, and only rings with reduced motion', () => {
    expect(sampleSplash(300, 'big')).toEqual(sampleSplash(300, 'big'));
    expect(sampleSplash(200, 'big', true).pixels).toEqual([]);
  });
});

describe('ringShape', () => {
  it('matches the duck ring: grows from 7x3 and fades out', () => {
    expect(ringShape(0)).toEqual({ rx: 7, ry: 3, alpha: 0.5 });
    expect(ringShape(RING_LIFE_MS / 2)).toEqual({ rx: 11.5, ry: 5.5, alpha: 0.25 });
    expect(ringShape(RING_LIFE_MS)).toBeNull();
  });
});

describe('swimsAt', () => {
  const map: CollisionMap = {
    width: 2, height: 1, tileWidth: 32, tileHeight: 32,
    collision: new Uint8Array(2),
    water: [-1, 0],
  } as unknown as CollisionMap;

  it('needs the middle of the body over water, not just a foot', () => {
    expect(swimsAt(48, 16, map)).toBe(true);
    expect(swimsAt(28, 16, map)).toBe(false);
    expect(swimsAt(16, 16, map)).toBe(false);
  });
});

describe('createSplashBuffer', () => {
  const ctx = {
    sampleRate: 8000,
    createBuffer: (_c: number, size: number) => {
      const data = new Float32Array(size);
      return { length: size, getChannelData: () => data };
    },
  } as unknown as AudioContext;

  it('a jump makes a longer splash than wading in, and both stay in range and end silent', () => {
    const small = createSplashBuffer(ctx, false), big = createSplashBuffer(ctx, true);
    expect(big.length).toBeGreaterThan(small.length);
    for (const b of [small, big]) {
      const d = b.getChannelData(0);
      expect(d.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
      expect(d.some((v) => Math.abs(v) > 0.05)).toBe(true);
      expect(Math.abs(d[d.length - 1]!)).toBe(0);
    }
  });

  it('has some brightness without hiss: too much sounds crunchy, too little sounds muffled', () => {
    const sr = 44100;
    const hifi = { ...ctx, sampleRate: sr } as unknown as AudioContext;
    const highShare = (buffer: AudioBuffer) => {
      const a = 1 / (1 + (2 * Math.PI * 2500) / sr);
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0, high = 0, all = 0;
      for (const v of buffer.getChannelData(0)) {
        y1 = a * (y1 + v - x1); x1 = v;
        y2 = a * (y2 + y1 - x2); x2 = y1;
        high += y2 * y2;
        all += v * v;
      }
      return high / all;
    };
    for (const big of [false, true]) {
      const share = highShare(createSplashBuffer(hifi, big));
      expect(share).toBeGreaterThan(0.003);
      expect(share).toBeLessThan(0.025);
    }
    expect(highShare(createWaterExitBuffer(hifi))).toBeLessThan(0.04);
  });
});

describe('climbing out', () => {
  it('drips fall from the body for a moment and then stop', () => {
    expect(sampleDrips(300).length).toBeGreaterThan(3);
    expect(sampleDrips(300)).toEqual(sampleDrips(300));
    expect(sampleDrips(EXIT_LIFE_MS)).toEqual([]);
    expect(sampleDrips(300, true)).toEqual([]);
  });

  it('leaves rings that fade out', () => {
    expect(sampleExitRings(500)).toHaveLength(2);
    expect(sampleExitRings(EXIT_LIFE_MS)).toEqual([]);
  });

  it('has a sound that stays in range and ends silent', () => {
    const ctx = {
      sampleRate: 8000,
      createBuffer: (_c: number, size: number) => {
        const data = new Float32Array(size);
        return { length: size, getChannelData: () => data };
      },
    } as unknown as AudioContext;
    const d = createWaterExitBuffer(ctx).getChannelData(0);
    expect(d.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    expect(d.some((v) => Math.abs(v) > 0.05)).toBe(true);
    expect(Math.abs(d[d.length - 1]!)).toBe(0);
  });
});
