import { describe, it, expect, beforeEach } from 'vitest';
import type { AssetDef, BiomeDef, CatalogIndex } from '@lofi/shared';
import {
  PROGRESS_STORAGE_KEY,
  ProgressStore,
} from './ProgressStore';
import {
  collectBiomeUnlockIds,
  handleBiomeDiscovery,
  resolveAssetIconSrc,
} from './biomeDiscovery';

function makeBiome(overrides: Partial<BiomeDef> = {}): BiomeDef {
  return {
    id: 'lake',
    name: 'Misty Lake',
    ambience: {
      forest: 0.4,
      campfire: 0,
      rain: 1,
      pub: 0,
      rainFilterCutoff: 20000,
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

describe('biomeDiscovery', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('resolveAssetIconSrc resolves PNG paths, procedural icons, and null for unknown generators', () => {
    const relPng = makeAsset({
      id: 'reed_lamp',
      category: 'decor',
      visual: { kind: 'png', src: './reed_lamp.png', frameW: 32, frameH: 32 },
    });
    expect(resolveAssetIconSrc(relPng)).toBe(
      '/assets/defs/decor/reed_lamp/reed_lamp.png'
    );

    const absPng = makeAsset({
      visual: { kind: 'png', src: '/assets/custom/icon.png', frameW: 32, frameH: 32 },
    });
    expect(resolveAssetIconSrc(absPng)).toBe('/assets/custom/icon.png');

    const procKnown = makeAsset({
      id: 'log_seat',
      visual: { kind: 'procedural', generator: 'logSeat' },
    });
    expect(resolveAssetIconSrc(procKnown)).toMatch(
      /^data:image\/svg\+xml;utf8,/
    );

    const procUnknown = makeAsset({
      id: 'mystery_prop',
      visual: { kind: 'procedural', generator: 'nonexistent_gen' },
    });
    expect(resolveAssetIconSrc(procUnknown)).toBeNull();
    expect(resolveAssetIconSrc(undefined)).toBeNull();
  });

  it('collectBiomeUnlockIds merges biome unlocks and biomeUnlockId assets without duplicates', () => {
    const catalog: Pick<CatalogIndex, 'biomes' | 'assets'> = {
      biomes: [
        makeBiome({ id: 'lake', unlocks: ['driftwood', 'lily_pad'] }),
      ],
      assets: [
        makeAsset({ id: 'driftwood', biomeUnlockId: 'lake' }),
        makeAsset({ id: 'reed_lantern', name: 'Reed Lantern', biomeUnlockId: 'lake' }),
        makeAsset({ id: 'oak_table', name: 'Oak Table', biomeUnlockId: 'pub' }),
      ],
    };

    expect(collectBiomeUnlockIds('lake', catalog)).toEqual([
      'driftwood',
      'lily_pad',
      'reed_lantern',
    ]);
  });

  // Acceptance criterion:
  // "Unlocked materials are stored in the progress store."
  // "First entry shows a toast with the biome name and unlocked item names; second entry shows nothing."
  it('calls discoverBiome, persists unlocked materials, and returns null on second entry', () => {
    const store = new ProgressStore('test-biome-discovery-store');
    const catalog: Pick<CatalogIndex, 'biomes' | 'assets'> = {
      biomes: [
        makeBiome({
          id: 'lake',
          name: 'Misty Lake',
          unlocks: ['driftwood', 'missing_item'],
        }),
      ],
      assets: [
        makeAsset({
          id: 'driftwood',
          name: 'Driftwood Bench',
          biomeUnlockId: 'lake',
        }),
      ],
    };

    const first = handleBiomeDiscovery('lake', { catalog, store });
    expect(first).not.toBeNull();
    expect(first?.biomeName).toBe('Misty Lake');
    expect(first?.materials).toEqual([
      {
        id: 'driftwood',
        name: 'Driftwood Bench',
        iconSrc: '/assets/defs/decor/driftwood/driftwood.png',
      },
      {
        id: 'missing_item',
        name: 'missing_item',
        iconSrc: null,
      },
    ]);

    expect(store.get().discoveredBiomes).toEqual(['lake']);
    expect(store.get().unlockedMaterials).toEqual([
      'driftwood',
      'missing_item',
    ]);

    // Verify persisted in localStorage
    const reloaded = new ProgressStore('test-biome-discovery-store');
    expect(reloaded.get().discoveredBiomes).toEqual(['lake']);
    expect(reloaded.get().unlockedMaterials).toEqual([
      'driftwood',
      'missing_item',
    ]);

    // Second entry returns null and leaves store unchanged
    const second = handleBiomeDiscovery('lake', { catalog, store });
    expect(second).toBeNull();
    expect(store.get().discoveredBiomes).toEqual(['lake']);
  });

  it('degrades unknown biome ids to biome id as name without crashing', () => {
    const store = new ProgressStore(PROGRESS_STORAGE_KEY);
    const toast = handleBiomeDiscovery('hidden_glade', {
      catalog: { biomes: [], assets: [] },
      store,
    });

    expect(toast).not.toBeNull();
    expect(toast?.biomeName).toBe('hidden_glade');
    expect(toast?.materials).toEqual([]);
    expect(store.get().discoveredBiomes).toEqual(['hidden_glade']);
  });
});
