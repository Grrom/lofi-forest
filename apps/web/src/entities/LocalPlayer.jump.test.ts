import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalPlayer } from './LocalPlayer';
import { parseTiledMap } from '../engine/tiled';
import { generateStarterMap } from '../engine/starterMapData';

describe('one press, one jump', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Press Space for `holdMs`, run 2 s of 60 Hz frames, and count the jumps. */
  function jumps(holdMs: number): number {
    vi.useFakeTimers({ now: 10_000 });
    const player = new LocalPlayer(parseTiledMap(generateStarterMap()));
    const ends = new Set<number>();
    player.handleKeyDown('Space');
    for (let t = 0; t < 2000; t += 16) {
      if (t >= holdMs) player.handleKeyUp('Space');
      player.update(0.016);
      ends.add(player.jumpEndsAtMs);
      vi.advanceTimersByTime(16);
    }
    player.destroy();
    return ends.size;
  }

  it('jumps once however long a press lasts, if it is released before landing', () => {
    for (const hold of [16, 100, 250, 400, 500]) expect(jumps(hold), `held ${hold} ms`).toBe(1);
  });

  it('ignores auto-repeat while the key is held', () => {
    vi.useFakeTimers({ now: 10_000 });
    const player = new LocalPlayer(parseTiledMap(generateStarterMap()));
    player.handleKeyDown('Space');
    vi.advanceTimersByTime(450);
    player.handleKeyDown('Space');
    player.handleKeyUp('Space');
    vi.advanceTimersByTime(100);
    player.update(0.016);
    expect(player.jumpEndsAtMs).toBe(10_520);
    player.destroy();
  });

  it('keeps jumping while Space is still held at landing', () => {
    expect(jumps(900)).toBe(2);
  });
});
