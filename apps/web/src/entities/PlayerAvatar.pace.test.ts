import { describe, expect, it, vi } from 'vitest';
import { PlayerAvatar } from './PlayerAvatar';

describe('PlayerAvatar pace', () => {
  it('slows the walk cycle without jumping to another pose', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const avatar = new PlayerAvatar({ action: 'idle' });
    avatar.setAction('walk');
    const start = () => (avatar as unknown as { actionStartTime: number }).actionStartTime;
    avatar.setPace(0.5, 1000);
    // 1000 ms of full-pace walking is the same pose as 2000 ms at half pace
    expect((1000 - start()) * 0.5).toBe(1000);
    avatar.setPace(1, 1400);
    expect(1400 - start()).toBe(1200);
    vi.useRealTimers();
  });
});
