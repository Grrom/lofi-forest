import { describe, it, expect } from 'vitest';
import { createMockAudioContext } from './mockAudioContext';
import {
  createCrackleBuffer,
  createRustleBuffer,
  createThunderBuffer,
  createWallaBuffer,
  createWindBuffer,
} from './synths';

function measureBufferStats(buf: AudioBuffer) {
  const data = buf.getChannelData(0);
  let maxAbs = 0;
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    const a = Math.abs(v);
    if (a > maxAbs) maxAbs = a;
    sumSq += v * v;
  }
  return {
    maxAbs,
    rms: Math.sqrt(sumSq / data.length),
  };
}

function measureModulationDepth(buf: AudioBuffer, chunkSamples: number): number {
  const data = buf.getChannelData(0);
  const chunkRms: number[] = [];
  for (let start = 0; start + chunkSamples <= data.length; start += chunkSamples) {
    let sumSq = 0;
    for (let i = 0; i < chunkSamples; i++) {
      const v = data[start + i];
      sumSq += v * v;
    }
    chunkRms.push(Math.sqrt(sumSq / chunkSamples));
  }
  const mean = chunkRms.reduce((acc, v) => acc + v, 0) / chunkRms.length;
  const min = Math.min(...chunkRms);
  const max = Math.max(...chunkRms);
  return mean > 0 ? (max - min) / mean : 0;
}

describe('audio/synths', () => {
  // Acceptance criterion:
  // "Crackle and walla buffer builders return non-silent buffers of the requested length; walla liveliness changes modulation depth (tests)."
  it('createCrackleBuffer returns a non-silent buffer of the requested length', () => {
    const ctx = createMockAudioContext();

    const bufDefault = createCrackleBuffer(ctx);
    expect(bufDefault.length).toBe(Math.floor(ctx.sampleRate * 4));
    expect(measureBufferStats(bufDefault).maxAbs).toBeGreaterThan(0);

    const bufCustom = createCrackleBuffer(ctx, 1.5);
    expect(bufCustom.length).toBe(Math.floor(ctx.sampleRate * 1.5));
    const stats = measureBufferStats(bufCustom);
    expect(stats.maxAbs).toBeGreaterThan(0);
    expect(stats.maxAbs).toBeLessThanOrEqual(1);
    expect(stats.rms).toBeGreaterThan(0);

    // Even a very short buffer is guaranteed non-silent
    const bufShort = createCrackleBuffer(ctx, 0.01);
    expect(bufShort.length).toBe(Math.floor(ctx.sampleRate * 0.01));
    expect(measureBufferStats(bufShort).maxAbs).toBeGreaterThan(0);
  });

  // Acceptance criterion:
  // "Crackle and walla buffer builders return non-silent buffers of the requested length; walla liveliness changes modulation depth (tests)."
  it('createWallaBuffer returns a non-silent buffer of the requested length and liveliness changes modulation depth', () => {
    const ctx = createMockAudioContext();

    const cafeBuf = createWallaBuffer(ctx, 0.1, 4);
    const pubBuf = createWallaBuffer(ctx, 0.95, 4);

    expect(cafeBuf.length).toBe(Math.floor(ctx.sampleRate * 4));
    expect(pubBuf.length).toBe(Math.floor(ctx.sampleRate * 4));

    const cafeStats = measureBufferStats(cafeBuf);
    const pubStats = measureBufferStats(pubBuf);
    expect(cafeStats.maxAbs).toBeGreaterThan(0);
    expect(cafeStats.maxAbs).toBeLessThanOrEqual(1);
    expect(cafeStats.rms).toBeGreaterThan(0);
    expect(pubStats.maxAbs).toBeGreaterThan(0);
    expect(pubStats.maxAbs).toBeLessThanOrEqual(1);
    expect(pubStats.rms).toBeGreaterThan(0);

    // Short custom length check
    const shortBuf = createWallaBuffer(ctx, 0.6, 1.25);
    expect(shortBuf.length).toBe(Math.floor(ctx.sampleRate * 1.25));
    expect(measureBufferStats(shortBuf).rms).toBeGreaterThan(0);

    // Higher liveliness (pub) produces noticeably deeper amplitude modulation than low liveliness (cafe)
    const chunkSamples = Math.floor(ctx.sampleRate * 0.1); // 100 ms chunks
    const cafeDepth = measureModulationDepth(cafeBuf, chunkSamples);
    const pubDepth = measureModulationDepth(pubBuf, chunkSamples);
    expect(pubDepth).toBeGreaterThan(cafeDepth * 1.5);
  });
});

describe('createRustleBuffer', () => {
  it('produces non-silent samples within range', () => {
    const data = new Float32Array(8000);
    const ctx = { sampleRate: 8000, createBuffer: () => ({ getChannelData: () => data }) };
    createRustleBuffer(ctx as unknown as AudioContext, 1);

    expect(data.some((v) => v !== 0)).toBe(true);
    expect(data.every((v) => Math.abs(v) <= 1)).toBe(true);
  });
});

describe('createWindBuffer', () => {
  it('produces a non-silent, gust-modulated wind loop bounded within [-1, 1]', () => {
    const ctx = createMockAudioContext();
    const buf = createWindBuffer(ctx, 4);
    expect(buf.length).toBe(Math.floor(ctx.sampleRate * 4));
    const stats = measureBufferStats(buf);
    expect(stats.maxAbs).toBeGreaterThan(0.05);
    expect(stats.maxAbs).toBeLessThanOrEqual(1);
    expect(stats.rms).toBeGreaterThan(0.01);

    const chunkSamples = Math.floor(ctx.sampleRate * 0.25);
    const modDepth = measureModulationDepth(buf, chunkSamples);
    expect(modDepth).toBeGreaterThan(0.25);
  });
});

describe('createThunderBuffer', () => {
  it('is a soft rumble: no clipping and almost no energy in the crispy highs', () => {
    const ctx = createMockAudioContext();
    const buf = createThunderBuffer(ctx as unknown as AudioContext, 3);
    const data = buf.getChannelData(0);
    const dt = 1 / buf.sampleRate;
    const a = dt / (1 / (2 * Math.PI * 1000) + dt);
    let low = 0, total = 0, high = 0;
    for (const x of data) {
      low += a * (x - low);
      total += x * x;
      high += (x - low) ** 2;
    }
    expect(measureBufferStats(buf).maxAbs).toBeLessThan(0.91);
    expect(high / total).toBeLessThan(0.05);
  });

  it('is audible on laptop speakers: has real energy above 200 Hz', () => {
    const ctx = createMockAudioContext();
    const buf = createThunderBuffer(ctx as unknown as AudioContext, 4);
    const data = buf.getChannelData(0);
    const dt = 1 / buf.sampleRate;
    const a = dt / (1 / (2 * Math.PI * 200) + dt);
    const n = Math.floor(buf.sampleRate * 1.5);
    let l1 = 0, l2 = 0, energy = 0;
    for (let i = 0; i < n; i++) {
      l1 += a * (data[i]! - l1);
      const h1 = data[i]! - l1;
      l2 += a * (h1 - l2);
      energy += (h1 - l2) ** 2;
    }
    expect(10 * Math.log10(energy / n)).toBeGreaterThan(-24);
  });

  it('cracks loudly at the start, then rumbles away quietly and stays in range', () => {
    const ctx = createMockAudioContext();
    const buf = createThunderBuffer(ctx as unknown as AudioContext, 3);
    const data = buf.getChannelData(0);
    const peak = (from: number, to: number) => {
      let m = 0;
      for (let i = from; i < to; i++) m = Math.max(m, Math.abs(data[i]!));
      return m;
    };
    const sr = buf.sampleRate;
    expect(measureBufferStats(buf).maxAbs).toBeLessThanOrEqual(1);
    expect(peak(0, Math.floor(sr * 0.5))).toBeGreaterThan(peak(Math.floor(sr * 2.5), data.length));
    expect(peak(0, data.length)).toBeGreaterThan(0.1);
  });
});
