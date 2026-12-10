import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useFocusFade } from './useFocusFade';

describe('useFocusFade', () => {
  afterEach(() => vi.useRealTimers());

  it('fades after the pointer rests, wakes when it moves, and never fades while inactive', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ active }) => useFocusFade(active, 1000), {
      initialProps: { active: true },
    });
    expect(result.current).toBe(false);
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current).toBe(true);
    act(() => void window.dispatchEvent(new Event('pointermove')));
    expect(result.current).toBe(false);
    rerender({ active: false });
    act(() => void vi.advanceTimersByTime(5000));
    expect(result.current).toBe(false);
  });
});
