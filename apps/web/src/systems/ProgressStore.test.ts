import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  DEFAULT_PROGRESS,
  PROGRESS_STORAGE_KEY,
  ProgressStore,
  getProgress,
  resetProgressStore,
  subscribeProgress,
  updateProgress,
  useProgress,
} from './ProgressStore';
import {
  BIOME_DISCOVERY_BONUS_POINTS,
  POMODORO_COMPLETION_POINTS,
} from './progression';

describe('ProgressStore', () => {
  beforeEach(() => {
    localStorage.clear();
    resetProgressStore();
    vi.restoreAllMocks();
  });

  it('with empty storage, getProgress() returns defaults without warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const progress = getProgress();

    expect(progress).toEqual({
      discoveredBiomes: [],
      unlockedMaterials: [],
      achievements: {},
      bonusPoints: 0,
      passiveMinutes: 0,
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // Acceptance criterion:
  // Corrupt stored JSON loads defaults without throwing; wrong-typed fields default individually.
  it('corrupt stored JSON loads defaults without throwing; wrong-typed fields default individually', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(PROGRESS_STORAGE_KEY, '{corrupt json');

    let progress = getProgress();
    expect(progress).toEqual(DEFAULT_PROGRESS);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Non-object JSON falls back to defaults without throwing
    resetProgressStore();
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify([1, 2, 3]));
    progress = getProgress();
    expect(progress).toEqual(DEFAULT_PROGRESS);
    expect(warnSpy).toHaveBeenCalledTimes(2);

    // Wrong-typed fields default individually while valid fields are preserved
    resetProgressStore();
    localStorage.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify({
        discoveredBiomes: ['forest', 42, '', 'lake'],
        unlockedMaterials: 'not-an-array',
        achievements: {
          first_biome: 1000,
          bad_ts: 'yesterday',
          negative_ts: -5,
        },
        bonusPoints: 'lots',
        passiveMinutes: 12.5,
        unknownKey: 'should-be-dropped',
      })
    );

    progress = getProgress();
    expect(progress).toEqual({
      discoveredBiomes: ['forest', 'lake'],
      unlockedMaterials: [],
      achievements: { first_biome: 1000 },
      bonusPoints: 0,
      passiveMinutes: 12.5,
    });
    expect(
      (progress as unknown as Record<string, unknown>).unknownKey
    ).toBeUndefined();
    expect(warnSpy).toHaveBeenCalledTimes(3);
  });

  // Acceptance criterion:
  // Discovering a biome twice unlocks its materials only once and awards the bonus only once.
  it('discovering a biome twice unlocks its materials only once and awards the bonus only once', () => {
    const store = new ProgressStore();
    const listener = vi.fn();
    store.subscribe(listener);

    const first = store.discoverBiome('lake', {
      unlocks: ['driftwood', 'lily_pad'],
    });
    expect(first).toEqual(['driftwood', 'lily_pad']);
    expect(store.get().discoveredBiomes).toEqual(['lake']);
    expect(store.get().unlockedMaterials).toEqual(['driftwood', 'lily_pad']);
    expect(store.get().bonusPoints).toBe(BIOME_DISCOVERY_BONUS_POINTS);
    expect(listener).toHaveBeenCalledTimes(1);

    const second = store.discoverBiome('lake', {
      unlocks: ['driftwood', 'lily_pad'],
    });
    expect(second).toEqual([]);
    expect(store.get().discoveredBiomes).toEqual(['lake']);
    expect(store.get().unlockedMaterials).toEqual(['driftwood', 'lily_pad']);
    expect(store.get().bonusPoints).toBe(BIOME_DISCOVERY_BONUS_POINTS);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  // Acceptance criterion:
  // State persists across a reload (test with localStorage mock).
  it('state persists across a reload (test with localStorage mock)', () => {
    const backing = new Map<string, string>();
    const mockStorage = {
      getItem: vi.fn((k: string) => backing.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => {
        backing.set(k, v);
      }),
      removeItem: vi.fn((k: string) => {
        backing.delete(k);
      }),
      clear: vi.fn(() => {
        backing.clear();
      }),
      key: vi.fn((idx: number) => Array.from(backing.keys())[idx] ?? null),
      get length() {
        return backing.size;
      },
    } as unknown as Storage;

    const origDescriptor =
      typeof window !== 'undefined'
        ? Object.getOwnPropertyDescriptor(window, 'localStorage')
        : undefined;

    vi.stubGlobal('localStorage', mockStorage);
    if (typeof window !== 'undefined') {
      Object.defineProperty(window, 'localStorage', {
        value: mockStorage,
        configurable: true,
      });
    }

    try {
      const beforeReload = new ProgressStore();
      beforeReload.discoverBiome('pub', { unlocks: ['oak_table'] });
      beforeReload.awardPassive(4);
      beforeReload.awardPomodoro();
      beforeReload.unlockAchievement('first_pomo', 5555);

      expect(backing.has(PROGRESS_STORAGE_KEY)).toBe(true);

      // Simulate reload by creating a fresh ProgressStore reading the mocked localStorage
      const afterReload = new ProgressStore();
      expect(afterReload.get()).toEqual({
        discoveredBiomes: ['pub'],
        unlockedMaterials: ['oak_table'],
        achievements: { first_pomo: 5555 },
        bonusPoints:
          BIOME_DISCOVERY_BONUS_POINTS + 4 + POMODORO_COMPLETION_POINTS,
        passiveMinutes: 4,
      });
    } finally {
      vi.unstubAllGlobals();
      if (typeof window !== 'undefined' && origDescriptor) {
        Object.defineProperty(window, 'localStorage', origDescriptor);
      }
    }
  });

  it('works in memory without throwing when localStorage.setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    const listener = vi.fn();
    const unsub = subscribeProgress(listener);

    expect(() => {
      updateProgress({ bonusPoints: 100 });
    }).not.toThrow();

    expect(getProgress().bonusPoints).toBe(100);
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('useProgress hook provides current progress and re-renders on update', () => {
    const store = new ProgressStore('hook-progress-test');
    const { result } = renderHook(() => useProgress(store));

    expect(result.current.bonusPoints).toBe(0);

    act(() => {
      store.awardPomodoro();
    });

    expect(result.current.bonusPoints).toBe(POMODORO_COMPLETION_POINTS);
  });

  it('returns deeply frozen state from get()', () => {
    const store = new ProgressStore();
    const state = store.get();

    expect(Object.isFrozen(state)).toBe(true);
    expect(Object.isFrozen(state.discoveredBiomes)).toBe(true);
    expect(Object.isFrozen(state.unlockedMaterials)).toBe(true);
    expect(Object.isFrozen(state.achievements)).toBe(true);

    expect(() => {
      (state as { bonusPoints: number }).bonusPoints = 999;
    }).toThrow();
  });

  it('tracks session biome discoveries in memory without persisting them across reload', () => {
    const store1 = new ProgressStore('session-biome-test');
    expect(store1.isBiomeDiscoveredInSession('lake')).toBe(false);

    store1.discoverBiome('lake');
    expect(store1.isBiomeDiscoveredInSession('lake')).toBe(true);
    expect(store1.get().discoveredBiomes).toEqual(['lake']);

    // Simulate reload: discoveredBiomes persists, session flag resets
    const store2 = new ProgressStore('session-biome-test');
    expect(store2.get().discoveredBiomes).toEqual(['lake']);
    expect(store2.isBiomeDiscoveredInSession('lake')).toBe(false);
  });
});
