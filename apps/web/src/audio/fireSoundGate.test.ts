import { describe, expect, it } from 'vitest';
import { evaluateDayNight } from '../engine/dayNight';
import { FIRE_SOUND_FADE_MS, FIRE_SOUND_LEVELS, FireSoundGate } from './fireSoundGate';
import { mapEmittersFromParsedMap } from './emitters';
import { EmitterManager } from './AudioEngine';
import type { AssetLoader } from '../engine/assets/AssetLoader';

const day = evaluateDayNight('day', 0);
const night = evaluateDayNight('night', 0);

describe('FireSoundGate', () => {
  it('is silent by day and full on a dry night', () => {
    expect(new FireSoundGate().update(day, false, 1, 0)).toBe(0);
    expect(new FireSoundGate().update(night, false, 1, 0)).toBe(1);
  });

  it('is quieter when the fire gutters and silent when it is out', () => {
    expect(new FireSoundGate().update(night, false, 0.4, 0)).toBe(FIRE_SOUND_LEVELS.low);
    expect(new FireSoundGate().update(night, false, 0, 0)).toBe(0);
  });

  it('keeps indoor hearths on by day', () => {
    expect(new FireSoundGate().update(day, true, 1, 0)).toBe(1);
  });

  it('fades on wall-clock time', () => {
    const gate = new FireSoundGate();
    gate.update(night, false, 1, 0);
    expect(gate.update(night, false, 0, FIRE_SOUND_FADE_MS / 2)).toBeCloseTo(0.5);
    expect(gate.update(night, false, 0, FIRE_SOUND_FADE_MS)).toBe(0);
  });
});

describe('gated emitters', () => {
  it('gates map campfires by fire', () => {
    const [cf] = mapEmittersFromParsedMap({ campfires: [{ id: 1, name: 'cf', x: 0, y: 0 }] });
    expect(cf!.spec.gatedBy).toBe('fire');
  });

  it('multiplies the gate level into gated emitters only', async () => {
    const param = () => ({ value: 0 });
    const node = () => ({ gain: param(), pan: param(), connect() {}, disconnect() {} });
    const ctx = { currentTime: 0, createGain: node, createStereoPanner: node } as unknown as AudioContext;
    const loader = { getCatalog: () => null } as unknown as AssetLoader;
    const mgr = new EmitterManager(loader);
    mgr.setContext(ctx, { environment: node() } as never);
    const base = { x: 0, y: 0, channel: 'environment' as const, radius: 100, buffer: null };
    await mgr.register('fire', { ...base, gatedBy: 'fire' });
    await mgr.register('plain', base);

    let level = 0;
    mgr.setGateProvider(() => level);
    mgr.updateListener(0, 0);
    expect(mgr.get('fire')!.gainNode!.gain.value).toBe(0);
    expect(mgr.get('plain')!.gainNode!.gain.value).toBe(1);

    level = 0.4;
    mgr.updateListener(0, 0);
    expect(mgr.get('fire')!.gainNode!.gain.value).toBeCloseTo(0.4);
  });
});
