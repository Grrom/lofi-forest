// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Graphics } from 'pixi.js';
import { PlayerAvatar } from './PlayerAvatar';
import { SINK_PX } from '../systems/swimFx';

describe('PlayerAvatar in water', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(900_000 * 2);
  });
  afterEach(() => vi.useRealTimers());

  const make = () => new PlayerAvatar({ outfit: { baseId: 'default', hatId: 'none', colorHex: '#4f8f6f' } as never, name: null });
  const layer = (a: PlayerAvatar, label: string) => a.children.find((c) => c.label === label) as Graphics | undefined;
  const drawn = (g: Graphics | undefined) => (g?.context.instructions.length ?? 0);

  it('hides the body below the waterline and lowers it, then restores it on land', () => {
    const a = make();
    expect(a.baseSprite.mask).toBeFalsy();
    a.setAction('swim');
    expect(a.submerged).toBe(true);
    expect(a.baseSprite.mask).toBeTruthy();
    vi.advanceTimersByTime(1800);
    a.update(0.016);
    expect(a.baseSprite.y).toBeGreaterThanOrEqual(SINK_PX);
    expect(a.shadow.visible).toBe(false);

    a.setAction('walk');
    a.update(0.016);
    expect(a.submerged).toBe(false);
    expect(a.baseSprite.mask).toBeFalsy();
    expect(a.baseSprite.y).toBe(0);
    expect(a.shadow.visible).toBe(true);
  });

  it('splashes on landing a jump in the water', () => {
    const a = make();
    a.setAction('jump');
    a.setAction('swim');
    vi.advanceTimersByTime(200);
    a.update(0.016);
    expect(drawn(layer(a, 'waterFront'))).toBeGreaterThan(20);
  });

  it('does not splash for someone first seen already swimming', () => {
    const a = new PlayerAvatar({ action: 'swim', name: null });
    expect(a.submerged).toBe(true);
    a.update(0.016);
    // only the two waterline strips
    expect(drawn(layer(a, 'waterFront'))).toBe(2);
  });

  it('drips after climbing out, but not after sitting down', () => {
    const out = (next: 'walk' | 'sit') => {
      const a = new PlayerAvatar({ action: 'swim', name: null });
      a.update(0.016);
      a.setAction(next);
      vi.advanceTimersByTime(300);
      a.update(0.016);
      return drawn(layer(a, 'waterFront'));
    };
    expect(out('walk')).toBeGreaterThan(3);
    expect(out('sit')).toBe(0);
  });

  it('reflects only what is above the waterline while swimming, and the whole body on land', () => {
    const a = new PlayerAvatar({ action: 'swim', name: null });
    a.update(0.016);
    const wet = a.waterReflector();
    expect(wet.source).not.toBe(a.baseSprite);
    expect(wet.source.texture.frame.height).toBeLessThan(a.baseSprite.texture.frame.height - SINK_PX);
    expect(wet.anchorY).toBe(1);
    a.setAction('walk');
    a.update(0.016);
    expect(a.waterReflector().source).toBe(a.baseSprite);
  });

  it('stays in the water while celebrating there', () => {
    const a = make();
    a.setAction('swim');
    a.celebrate();
    expect(a.submerged).toBe(true);
  });

  it('leaves ripples behind while moving, which fade after they leave the water', () => {
    const a = new PlayerAvatar({ action: 'swim', name: null });
    for (let i = 0; i < 20; i++) {
      a.x += 4;
      vi.advanceTimersByTime(60);
      a.update(0.06);
    }
    expect(drawn(layer(a, 'waterBack'))).toBeGreaterThan(0);
    a.setAction('walk');
    vi.advanceTimersByTime(2000);
    a.update(0.016);
    expect(drawn(layer(a, 'waterBack'))).toBe(0);
  });
});
