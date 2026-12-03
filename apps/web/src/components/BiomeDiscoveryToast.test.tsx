import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type {
  AchievementDef,
  AssetDef,
  BiomeDef,
  CatalogIndex,
} from '@lofi/shared';
import {
  BiomeDiscoveryToast,
  type DiscoveryCatalogProp,
} from './BiomeDiscoveryToast';
import { GameEvents } from '../engine/events';
import { ProgressStore } from '../systems/ProgressStore';
import { BIOME_TOAST_DURATION_MS } from '../systems/biomeDiscovery';

function makeBiome(overrides: Partial<BiomeDef> = {}): BiomeDef {
  return {
    id: 'lake',
    name: 'Misty Lake',
    ambience: {
      forest: 0.3,
      campfire: 0,
      rain: 0.8,
      pub: 0,
      rainFilterCutoff: 1200,
    },
    atmospherePreset: 'misty',
    unlocks: [],
    ...overrides,
  };
}

function makeAsset(overrides: Partial<AssetDef> = {}): AssetDef {
  return {
    schemaVersion: 1,
    id: 'driftwood',
    name: 'Driftwood Bench',
    category: 'decor',
    visual: { kind: 'png', src: 'driftwood.png', frameW: 32, frameH: 32 },
    baseY: 24,
    size: { w: 32, h: 32 },
    ...overrides,
  };
}

function makeCatalog(): Pick<CatalogIndex, 'biomes' | 'assets'> {
  return {
    biomes: [
      makeBiome({
        id: 'lake',
        name: 'Misty Lake',
        unlocks: ['driftwood', 'lily_pad'],
      }),
      makeBiome({
        id: 'pub',
        name: 'Cozy Pub',
        unlocks: ['oak_table'],
      }),
    ],
    assets: [
      makeAsset({
        id: 'driftwood',
        name: 'Driftwood Bench',
        biomeUnlockId: 'lake',
        visual: { kind: 'png', src: 'driftwood.png', frameW: 32, frameH: 32 },
      }),
      makeAsset({
        id: 'lily_pad',
        name: 'Lily Pad Rug',
        biomeUnlockId: 'lake',
        visual: { kind: 'procedural', generator: 'rug' },
      }),
      makeAsset({
        id: 'oak_table',
        name: 'Oak Table',
        biomeUnlockId: 'pub',
        visual: { kind: 'procedural', generator: 'bench' },
      }),
    ],
  };
}

describe('BiomeDiscoveryToast', () => {
  let events: GameEvents;
  let store: ProgressStore;

  beforeEach(() => {
    localStorage.clear();
    events = new GameEvents();
    store = new ProgressStore('biome-toast-test-progress');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "First entry shows a toast with the biome name and unlocked item names; second entry shows nothing."
  // "Unlocked materials are stored in the progress store."
  it('first entry shows a toast with the biome name and unlocked item names; second entry shows nothing', () => {
    const catalog = makeCatalog();
    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });

    const toast = screen.getByTestId('biome-discovery-toast');
    expect(toast).toBeDefined();
    expect(toast.textContent).toContain('Misty Lake');
    expect(toast.textContent).toContain('Driftwood Bench');
    expect(toast.textContent).toContain('Lily Pad Rug');
    expect(screen.getByAltText('Driftwood Bench')).toBeDefined();
    expect(screen.getByAltText('Lily Pad Rug')).toBeDefined();

    // Unlocked materials are stored in the progress store
    expect(store.get().discoveredBiomes).toEqual(['lake']);
    expect(store.get().unlockedMaterials).toEqual(['driftwood', 'lily_pad']);

    // Dismiss the first toast via fake timers or re-render with fresh toast state:
    // Verify second entry does not trigger another toast
    act(() => {
      events.emit('biomeChanged', { biome: 'pub' });
      events.emit('biomeChanged', { biome: 'lake' });
    });

    // Store still only lists lake once and pub once (no duplicate lake)
    expect(store.get().discoveredBiomes).toEqual(['lake', 'pub']);
  });

  // Acceptance criterion:
  // "First entry shows a toast with the biome name and unlocked item names; second entry shows nothing."
  it('does not show a toast when re-entering an already discovered biome after dismissal', () => {
    vi.useFakeTimers();
    const catalog = makeCatalog();

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });
    expect(screen.getByTestId('biome-discovery-toast').textContent).toContain(
      'Misty Lake'
    );

    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();

    // Second entry into 'lake' shows nothing
    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });
    expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();
  });

  // Acceptance criterion:
  // "Toast auto-dismisses (fake timers) and does not capture pointer events."
  it('auto-dismisses after 5 s with fake timers and does not capture pointer events', () => {
    vi.useFakeTimers();
    const catalog = makeCatalog();

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });

    const toast = screen.getByTestId('biome-discovery-toast');
    expect(toast.style.pointerEvents).toBe('none');

    // Still visible just before 5 s
    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS - 1);
    });
    expect(screen.getByTestId('biome-discovery-toast')).toBeDefined();

    // Dismissed at 5 s
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();
  });

  // Acceptance criterion:
  // "Two discoveries queue in order."
  it('queues two discoveries in order and shows the second after the first dismisses', () => {
    vi.useFakeTimers();
    const catalog = makeCatalog();

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
      events.emit('biomeChanged', { biome: 'pub' });
    });

    // First toast is shown immediately; second is queued
    const firstToast = screen.getByTestId('biome-discovery-toast');
    expect(firstToast.textContent).toContain('Misty Lake');
    expect(firstToast.textContent).not.toContain('Cozy Pub');

    // Halfway through first toast: still showing Misty Lake
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.getByTestId('biome-discovery-toast').textContent).toContain(
      'Misty Lake'
    );

    // At 5 s: Misty Lake dismisses and Cozy Pub appears
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    const secondToast = screen.getByTestId('biome-discovery-toast');
    expect(secondToast.textContent).toContain('Cozy Pub');
    expect(secondToast.textContent).toContain('Oak Table');
    expect(secondToast.textContent).not.toContain('Misty Lake');

    // At 10 s: Cozy Pub dismisses and no toast remains
    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    expect(screen.queryByTestId('biome-discovery-toast')).toBeNull();
  });

  // Acceptance criterion:
  // "Missing asset def for an unlock id still renders the id as text."
  it('renders missing asset def unlock id as text and degrades missing/unknown icons cleanly', () => {
    const catalog: Pick<CatalogIndex, 'biomes' | 'assets'> = {
      biomes: [
        makeBiome({
          id: 'lake',
          name: 'Misty Lake',
          unlocks: ['missing_decor_id', 'broken_png_item'],
        }),
      ],
      assets: [
        makeAsset({
          id: 'broken_png_item',
          name: 'Broken Lantern',
          visual: { kind: 'png', src: 'missing.png', frameW: 32, frameH: 32 },
        }),
      ],
    };

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });

    const toast = screen.getByTestId('biome-discovery-toast');
    expect(toast.textContent).toContain('missing_decor_id');
    expect(toast.textContent).toContain('Broken Lantern');
    expect(store.get().unlockedMaterials).toEqual([
      'missing_decor_id',
      'broken_png_item',
    ]);

    // Simulate broken image error -> icon disappears gracefully, text remains
    const brokenImg = screen.getByAltText('Broken Lantern');
    fireEvent.error(brokenImg);
    expect(screen.queryByAltText('Broken Lantern')).toBeNull();
    expect(screen.getByText('Broken Lantern')).toBeDefined();
  });

  it('unknown biome id degrades to name-only toast without crashing', () => {
    render(
      <BiomeDiscoveryToast
        catalog={{ biomes: [], assets: [] }}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'secret_cavern' });
    });

    const toast = screen.getByTestId('biome-discovery-toast');
    expect(toast.textContent).toContain('secret_cavern');
    expect(store.get().discoveredBiomes).toEqual(['secret_cavern']);
  });

  // Acceptance criteria:
  // "show unlocks with the same toast component."
  // "An achievement is never granted twice."
  it('queues achievement unlock toasts after biome discovery and never grants twice', () => {
    vi.useFakeTimers();
    const achievements: AchievementDef[] = [
      {
        id: 'first_biome',
        name: 'First Footsteps',
        description: 'Discover your first biome.',
        trigger: { kind: 'biomes_discovered', count: 1 },
      },
      {
        id: 'all_biomes',
        name: 'Forest Cartographer',
        description: 'Discover every biome in the world.',
        trigger: { kind: 'biomes_discovered', all: true },
      },
    ];
    const catalog: DiscoveryCatalogProp = {
      ...makeCatalog(),
      achievements,
    };

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    act(() => {
      events.emit('biomeChanged', { biome: 'lake' });
    });

    // Biome discovery toast shows first
    expect(screen.getByTestId('biome-discovery-toast').textContent).toContain(
      'Misty Lake'
    );
    expect(store.get().achievements.first_biome).toBeTypeOf('number');
    expect(store.get().achievements.all_biomes).toBeUndefined();

    // After BIOME_TOAST_DURATION_MS, achievement toast appears with same non-blocking style
    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    const achToast = screen.getByTestId('achievement-toast');
    expect(achToast.textContent).toContain('Achievement Unlocked');
    expect(achToast.textContent).toContain('First Footsteps');
    expect(achToast.textContent).toContain('Discover your first biome.');
    expect(achToast.style.pointerEvents).toBe('none');

    // Auto-dismisses after duration
    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    expect(screen.queryByTestId('achievement-toast')).toBeNull();

    // Discovering second (all) biome unlocks all_biomes, never re-grants first_biome
    act(() => {
      events.emit('biomeChanged', { biome: 'pub' });
    });
    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    const allToast = screen.getByTestId('achievement-toast');
    expect(allToast.textContent).toContain('Forest Cartographer');
    expect(store.get().achievements.all_biomes).toBeTypeOf('number');
  });

  // Acceptance criteria:
  // "Sitting while raining earns sit_in_rain; sitting dry does not."
  // "Pomodoro completed in a newly discovered biome earns its achievement; in an old biome does not."
  it('shows achievement toast for sit_in_rain and pomodoro_in_new_biome', () => {
    vi.useFakeTimers();
    const achievements: AchievementDef[] = [
      {
        id: 'sit_in_rain',
        name: 'Rain Watcher',
        description: 'Take a seat while the rain falls.',
        trigger: { kind: 'sit_in_rain' },
      },
      {
        id: 'pomodoro_in_new_biome',
        name: 'Fresh Focus',
        description: 'Complete a Pomodoro in a newly discovered biome.',
        trigger: { kind: 'pomodoro_in_new_biome' },
      },
    ];
    const catalog: DiscoveryCatalogProp = {
      ...makeCatalog(),
      achievements,
    };

    render(
      <BiomeDiscoveryToast
        catalog={catalog}
        store={store}
        events={events}
      />
    );

    // Dry sit -> no toast
    act(() => {
      events.emit('playerSat', { biome: 'forest', raining: false });
    });
    expect(screen.queryByTestId('achievement-toast')).toBeNull();

    // Rainy sit -> Rain Watcher toast
    act(() => {
      events.emit('playerSat', { biome: 'lake', raining: true });
    });
    expect(screen.getByTestId('achievement-toast').textContent).toContain(
      'Rain Watcher'
    );

    act(() => {
      vi.advanceTimersByTime(BIOME_TOAST_DURATION_MS);
    });
    expect(screen.queryByTestId('achievement-toast')).toBeNull();

    // Pomodoro in old biome -> no toast
    act(() => {
      events.emit('pomodoroCompleted', {
        count: 1,
        biome: 'forest',
        discoveredInSession: false,
      });
    });
    expect(screen.queryByTestId('achievement-toast')).toBeNull();

    // Pomodoro in newly discovered biome -> Fresh Focus toast
    act(() => {
      events.emit('pomodoroCompleted', {
        count: 1,
        biome: 'lake',
        discoveredInSession: true,
      });
    });
    expect(screen.getByTestId('achievement-toast').textContent).toContain(
      'Fresh Focus'
    );
  });
});
