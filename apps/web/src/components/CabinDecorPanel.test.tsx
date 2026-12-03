/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import type { AssetDef, CatalogIndex } from '@lofi/shared';
import { CabinDecorPanel } from './CabinDecorPanel';
import { ProgressStore } from '../systems/ProgressStore';

function makeAsset(overrides: Partial<AssetDef> & { id: string; name: string }): AssetDef {
  return {
    schemaVersion: 1,
    category: 'decor',
    visual: { kind: 'procedural', generator: `proc:${overrides.id}` },
    baseY: 32,
    size: { w: 32, h: 32 },
    cabinPlaceable: true,
    ...overrides,
  };
}

const catalog: CatalogIndex = {
  assets: [
    makeAsset({ id: 'flower', name: 'Wildflowers', biomeUnlockId: 'forest' }),
    makeAsset({ id: 'bench', name: 'Wooden Bench', category: 'seat', biomeUnlockId: 'lake' }),
    makeAsset({ id: 'rug', name: 'Rug', biomeUnlockId: 'pub' }),
    makeAsset({ id: 'wall', name: 'Wall', category: 'prop', cabinPlaceable: false }),
  ],
  biomes: [],
  achievements: [],
  diagnostics: [],
};

describe('CabinDecorPanel', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  // Acceptance criterion:
  // "Unlocking a biome makes its decor appear in the palette."
  it('unlocking a biome makes its decor appear in the palette', () => {
    const store = new ProgressStore('test-cabin-palette-progress');
    const onSelectAsset = vi.fn();

    render(
      <CabinDecorPanel
        isDecorating={true}
        selectedAssetId={null}
        itemCount={0}
        onToggleDecorating={vi.fn()}
        onSelectAsset={onSelectAsset}
        catalog={catalog}
        store={store}
      />
    );

    // Initially no biomes unlocked, so no biome decor appears
    expect(screen.queryByText('Wooden Bench')).toBeNull();
    expect(screen.queryByText('Rug')).toBeNull();
    expect(screen.getByText('Explore biomes to unlock decor')).toBeTruthy();

    // Unlocking the lake biome makes its decor ('bench') appear in the palette
    act(() => {
      store.discoverBiome('lake', { unlocks: ['bench'] });
    });

    const benchBtn = screen.getByText('Wooden Bench');
    expect(benchBtn).toBeTruthy();
    expect(screen.queryByText('Rug')).toBeNull();

    // Clicking the decor item selects it
    fireEvent.click(benchBtn);
    expect(onSelectAsset).toHaveBeenCalledWith('bench');

    // Unlocking the pub biome makes its decor ('rug') appear too
    act(() => {
      store.discoverBiome('pub', { unlocks: ['rug'] });
    });

    expect(screen.getByText('Rug')).toBeTruthy();
    // Non-cabinPlaceable assets never appear even if unlocked
    act(() => {
      store.discoverBiome('fortress', { unlocks: ['wall'] });
    });
    expect(screen.queryByText('Wall')).toBeNull();
  });
});
