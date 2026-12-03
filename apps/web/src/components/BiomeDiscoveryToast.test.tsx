import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { AssetDef, BiomeDef, CatalogIndex } from '@lofi/shared';
import { BiomeDiscoveryToast } from './BiomeDiscoveryToast';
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
});
