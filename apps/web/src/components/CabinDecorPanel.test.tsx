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

  it('host sees permission mode controls and can always decorate even in look mode', () => {
    const store = new ProgressStore('test-cabin-host-progress');
    store.discoverBiome('forest', { unlocks: ['flower'] });
    const onChangePermissionMode = vi.fn();

    render(
      <CabinDecorPanel
        isDecorating={false}
        selectedAssetId={null}
        itemCount={1}
        onToggleDecorating={vi.fn()}
        onSelectAsset={vi.fn()}
        catalog={catalog}
        store={store}
        role="host"
        permissionMode="look"
        onChangePermissionMode={onChangePermissionMode}
      />
    );

    // Host can always click Decorate even when visitor mode is 'look'
    expect(screen.getByRole('button', { name: /toggle cabin decorating/i })).toBeTruthy();

    const lookBtn = screen.getByRole('button', { name: 'Just look around' });
    const decorateBtn = screen.getByRole('button', { name: 'Let friends decorate' });
    expect(lookBtn.getAttribute('aria-pressed')).toBe('true');
    expect(decorateBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(decorateBtn);
    expect(onChangePermissionMode).toHaveBeenCalledWith('decorate');
  });

  it('visitor cannot decorate in look mode, and in decorate mode only sees host unlocked cabinPlaceable items', () => {
    // Visitor has 'bench' unlocked locally, NOT 'rug'
    const visitorStore = new ProgressStore('test-cabin-visitor-progress');
    visitorStore.discoverBiome('lake', { unlocks: ['bench'] });

    const { rerender } = render(
      <CabinDecorPanel
        isDecorating={false}
        selectedAssetId={null}
        itemCount={2}
        onToggleDecorating={vi.fn()}
        onSelectAsset={vi.fn()}
        catalog={catalog}
        store={visitorStore}
        role="visitor"
        permissionMode="look"
        hostUnlockedIds={['rug', 'wall']}
      />
    );

    // In look mode, visitor sees "Just look around" and cannot toggle decorating
    expect(screen.getByText('Just look around')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /toggle cabin decorating/i })).toBeNull();

    // Switching to decorate mode lets visitor decorate, using only host's unlocked cabinPlaceable items
    rerender(
      <CabinDecorPanel
        isDecorating={true}
        selectedAssetId={null}
        itemCount={2}
        onToggleDecorating={vi.fn()}
        onSelectAsset={vi.fn()}
        catalog={catalog}
        store={visitorStore}
        role="visitor"
        permissionMode="decorate"
        hostUnlockedIds={['rug', 'wall']}
      />
    );

    expect(screen.getByRole('button', { name: /toggle cabin decorating/i })).toBeTruthy();
    // Host unlocked 'rug' -> shown
    expect(screen.getByText('Rug')).toBeTruthy();
    // Visitor unlocked 'bench', host did not -> hidden (visitor unlocks do not matter)
    expect(screen.queryByText('Wooden Bench')).toBeNull();
    // 'wall' is not cabinPlaceable -> hidden even if in hostUnlockedIds
    expect(screen.queryByText('Wall')).toBeNull();
  });
});
