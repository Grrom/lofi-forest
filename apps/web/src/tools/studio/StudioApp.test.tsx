/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import type { CatalogIndex } from '@lofi/shared';
import { StudioApp } from './StudioApp';
import { StorageManager } from '../../systems/StorageManager';
import type { HotChannelLike } from './useCatalog';

function createFakeHotChannel(): HotChannelLike & {
  emit: (event: string, data?: unknown) => void;
} {
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  return {
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(cb);
    },
    off(event, cb) {
      listeners.get(event)?.delete(cb);
    },
    emit(event, data) {
      for (const cb of listeners.get(event) ?? []) {
        cb(data);
      }
    },
  };
}

function makeCatalog(assetName: string): CatalogIndex {
  return {
    schemaVersion: 1,
    assets: [
      {
        schemaVersion: 1,
        id: 'grass_tile',
        name: 'Meadow Grass',
        category: 'terrain_tile',
        visual: { kind: 'procedural', generator: 'tile:grass' },
        baseY: 32,
        size: { w: 32, h: 32 },
        gid: 1,
      },
      {
        schemaVersion: 1,
        id: 'campfire',
        name: assetName,
        category: 'prop',
        visual: { kind: 'procedural', generator: 'prop:campfire' },
        baseY: 32,
        size: { w: 32, h: 32 },
      },
    ],
    biomes: [
      {
        id: 'forest',
        name: 'Whispering Forest',
        ambience: {
          forest: 0.8,
          campfire: 0.4,
          rain: 0.2,
          pub: 0,
          rainFilterCutoff: 1200,
        },
        atmospherePreset: 'forest_day',
        unlocks: ['campfire'],
      },
    ],
    achievements: [],
    diagnostics: [],
  };
}

describe('StudioApp', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "Tab shell renders three tabs and switches content (component test)."
  it('renders its tabs (Characters, Wardrobe, Assets, Maps) and switches content', async () => {
    const hot = createFakeHotChannel();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeCatalog('Campfire Hearth'),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeCatalog('Roaring Campfire'),
      } as Response);

    render(<StudioApp catalogOptions={{ hot, fetchFn: fetchMock }} />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Characters',
      'Wardrobe',
      'Assets',
      'Maps',
    ]);

    const charactersTab = screen.getByRole('tab', { name: 'Characters' });
    const assetsTab = screen.getByRole('tab', { name: 'Assets' });
    const mapsTab = screen.getByRole('tab', { name: 'Maps' });

    // Default tab is Characters, mounting the existing Sprite Studio app unchanged
    expect(charactersTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Sprite Studio')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Play Animation' })).toBeDefined();

    // Switch to Assets tab
    fireEvent.click(assetsTab);
    expect(assetsTab.getAttribute('aria-selected')).toBe('true');
    expect(charactersTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Play Animation' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Assets' })).toBeDefined();

    await waitFor(() => {
      expect(screen.getByText('Campfire Hearth')).toBeDefined();
    });

    // Live reload on lofi:content updates the Assets tab content
    await act(async () => {
      hot.emit('lofi:content', {
        kind: 'asset',
        ids: ['campfire'],
        paths: ['defs/prop/campfire/asset.json'],
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Roaring Campfire')).toBeDefined();
    });
    expect(screen.getByText(/Last reload: asset \(campfire\)/)).toBeDefined();

    // Switch to Maps tab
    fireEvent.click(mapsTab);
    expect(mapsTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Maps' })).toBeDefined();
    expect(screen.getByText('Whispering Forest')).toBeDefined();
    expect(screen.getByText('Meadow Grass')).toBeDefined();

    // Switch back to Characters tab
    fireEvent.click(charactersTab);
    expect(charactersTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Sprite Studio')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Maps' })).toBeNull();
  });

  describe('Wardrobe tab', () => {
    const open = () => {
      localStorage.clear();
      StorageManager.reset();
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue({ ok: true, json: async () => makeCatalog('x') } as Response);
      render(<StudioApp initialTab="wardrobe" catalogOptions={{ hot: createFakeHotChannel(), fetchFn }} />);
    };

    it('shows the character in all eight facings', () => {
      open();
      expect(screen.getByText('All 8 facings · idle')).toBeDefined();
    });

    it('dresses the character locally and only saves it with "Wear in game"', () => {
      open();
      fireEvent.click(screen.getByRole('button', { name: 'Hoodie' }));
      fireEvent.click(screen.getByRole('button', { name: 'Color: Denim' }));
      expect(StorageManager.get().profile.outfit.wear).toBeUndefined();
      fireEvent.click(screen.getByRole('button', { name: 'Wear in game' }));
      expect(StorageManager.get().profile.outfit.wear).toBe('t=hoodie,tc=denim');
    });

    it('offers each gender', () => {
      open();
      fireEvent.click(screen.getByRole('button', { name: 'Gender' }));
      for (const name of ['Neutral', 'Male', 'Female']) {
        expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0);
      }
    });

    it('lists every hat under the hat slot', () => {
      open();
      fireEvent.click(screen.getByRole('button', { name: 'Hat' }));
      for (const name of ['Bucket', 'Straw', 'Beret', 'Headphones', 'Cat ears', 'Frog', 'Mushroom', 'Witch']) {
        expect(screen.getByRole('button', { name })).toBeDefined();
      }
    });
  });
});
