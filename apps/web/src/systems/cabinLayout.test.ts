import { describe, it, expect } from 'vitest';
import type { AssetDef, CatalogIndex } from '@lofi/shared';
import {
  CABIN_STORAGE_KEY,
  createEmptyCabinLayout,
  DEFAULT_CABIN_GRID,
  getUnlockedCabinDecor,
  loadCabinLayout,
  loadCabinPermissionMode,
  MAX_CABIN_ITEMS,
  moveItem,
  parseStoredCabinLayout,
  placeItem,
  removeItem,
  saveCabinLayout,
  saveCabinPermissionMode,
  validateLayout,
} from './cabinLayout';

function makeAsset(overrides: Partial<AssetDef> & { id: string }): AssetDef {
  return {
    schemaVersion: 1,
    name: overrides.id,
    category: 'decor',
    visual: { kind: 'procedural', generator: `proc:${overrides.id}` },
    baseY: 32,
    size: { w: 32, h: 32 },
    ...overrides,
  };
}

const sampleCatalog: CatalogIndex = {
  assets: [
    makeAsset({ id: 'flower', name: 'Wildflowers', cabinPlaceable: true, biomeUnlockId: 'forest' }),
    makeAsset({ id: 'rug', name: 'Rug', cabinPlaceable: true, biomeUnlockId: 'pub' }),
    makeAsset({ id: 'bench', name: 'Wooden Bench', category: 'seat', cabinPlaceable: true, biomeUnlockId: 'lake' }),
    makeAsset({ id: 'wall', name: 'Wall', category: 'prop', cabinPlaceable: false }),
    makeAsset({ id: 'grass_0', name: 'Grass', category: 'terrain_tile' }),
  ],
  biomes: [],
  achievements: [],
  diagnostics: [],
};

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('cabinLayout', () => {
  // Acceptance criterion:
  // "Placing a locked asset, an off-grid cell, an occupied cell, or the 65th item is rejected (tests)."
  it('rejects placing a locked asset, a non-cabinPlaceable asset, an off-grid cell, an occupied cell, or the 65th item', () => {
    const empty = createEmptyCabinLayout();
    const unlocked = new Set(['flower']);

    // 1. Locked asset is rejected
    const lockedRes = placeItem(empty, 'rug', 0, 0, sampleCatalog, unlocked);
    expect(lockedRes.ok).toBe(false);
    if (!lockedRes.ok) expect(lockedRes.error).toBe('locked');

    // 2. Non-cabinPlaceable asset is rejected
    const nonPlaceableRes = placeItem(
      empty,
      'wall',
      0,
      0,
      sampleCatalog,
      new Set(['wall', 'flower'])
    );
    expect(nonPlaceableRes.ok).toBe(false);
    if (!nonPlaceableRes.ok) expect(nonPlaceableRes.error).toBe('not_placeable');

    // 3. Off-grid cells are rejected
    for (const [gx, gy] of [
      [-1, 0],
      [0, -1],
      [DEFAULT_CABIN_GRID.width, 0],
      [0, DEFAULT_CABIN_GRID.height],
      [1.5, 2],
    ]) {
      const offGridRes = placeItem(empty, 'flower', gx, gy, sampleCatalog, unlocked);
      expect(offGridRes.ok).toBe(false);
      if (!offGridRes.ok) expect(offGridRes.error).toBe('off_grid');
    }

    // 4. Valid placement succeeds, then placing on the same occupied cell is rejected
    const first = placeItem(empty, 'flower', 2, 3, sampleCatalog, unlocked);
    expect(first.ok).toBe(true);
    expect(first.layout.items).toEqual([{ assetId: 'flower', gx: 2, gy: 3 }]);

    const occupiedRes = placeItem(first.layout, 'flower', 2, 3, sampleCatalog, unlocked);
    expect(occupiedRes.ok).toBe(false);
    if (!occupiedRes.ok) expect(occupiedRes.error).toBe('occupied');

    // 5. Placing up to 64 items succeeds, and the 65th item is rejected
    let layout = createEmptyCabinLayout();
    let placed = 0;
    for (let gy = 0; gy < DEFAULT_CABIN_GRID.height && placed < MAX_CABIN_ITEMS; gy++) {
      for (let gx = 0; gx < DEFAULT_CABIN_GRID.width && placed < MAX_CABIN_ITEMS; gx++) {
        const res = placeItem(layout, 'flower', gx, gy, sampleCatalog, unlocked);
        expect(res.ok).toBe(true);
        layout = res.layout;
        placed++;
      }
    }
    expect(layout.items).toHaveLength(64);

    // 65th item on an open in-bounds cell (e.g. gx=11, gy=7) is rejected with cap_reached
    const sixtyFifth = placeItem(layout, 'flower', 11, 7, sampleCatalog, unlocked);
    expect(sixtyFifth.ok).toBe(false);
    if (!sixtyFifth.ok) expect(sixtyFifth.error).toBe('cap_reached');
    expect(sixtyFifth.layout.items).toHaveLength(64);
  });

  it('supports moveItem and removeItem with grid and occupancy checks', () => {
    const unlocked = new Set(['flower', 'rug']);
    let layout = placeItem(createEmptyCabinLayout(), 'flower', 1, 1, sampleCatalog, unlocked).layout;
    layout = placeItem(layout, 'rug', 2, 1, sampleCatalog, unlocked).layout;

    // Move into occupied cell fails
    const blockedMove = moveItem(layout, 1, 1, 2, 1);
    expect(blockedMove.ok).toBe(false);
    if (!blockedMove.ok) expect(blockedMove.error).toBe('occupied');

    // Move off-grid fails
    const offGridMove = moveItem(layout, 1, 1, -1, 0);
    expect(offGridMove.ok).toBe(false);
    if (!offGridMove.ok) expect(offGridMove.error).toBe('off_grid');

    // Valid move succeeds
    const moved = moveItem(layout, 1, 1, 4, 5);
    expect(moved.ok).toBe(true);
    expect(moved.layout.items).toEqual([
      { assetId: 'flower', gx: 4, gy: 5 },
      { assetId: 'rug', gx: 2, gy: 1 },
    ]);

    // Remove existing item succeeds, removing empty cell fails
    const removed = removeItem(moved.layout, 4, 5);
    expect(removed.ok).toBe(true);
    expect(removed.layout.items).toEqual([{ assetId: 'rug', gx: 2, gy: 1 }]);

    const missingRemove = removeItem(removed.layout, 4, 5);
    expect(missingRemove.ok).toBe(false);
    if (!missingRemove.ok) expect(missingRemove.error).toBe('not_found');
  });

  it('validateLayout drops locked, non-placeable, off-grid, overlapping, and over-cap items', () => {
    const raw = {
      items: [
        { assetId: 'flower', gx: 0, gy: 0 }, // valid
        { assetId: 'flower', gx: 0, gy: 0 }, // duplicate cell
        { assetId: 'rug', gx: 1, gy: 0 }, // locked
        { assetId: 'wall', gx: 2, gy: 0 }, // not placeable
        { assetId: 'flower', gx: 99, gy: 0 }, // off-grid
        { assetId: 'flower', gx: 1, gy: 1 }, // valid
      ],
    };

    const res = validateLayout(raw, sampleCatalog, new Set(['flower']));
    expect(res.layout.items).toEqual([
      { assetId: 'flower', gx: 0, gy: 0 },
      { assetId: 'flower', gx: 1, gy: 1 },
    ]);
    expect(res.droppedCount).toBe(4);
    expect(res.warnings).toHaveLength(4);
  });

  it('getUnlockedCabinDecor filters catalog to unlocked cabinPlaceable assets', () => {
    expect(getUnlockedCabinDecor(sampleCatalog, [])).toEqual([]);
    expect(
      getUnlockedCabinDecor(sampleCatalog, ['flower', 'wall']).map((a) => a.id)
    ).toEqual(['flower']);
    expect(
      getUnlockedCabinDecor(sampleCatalog, ['flower', 'bench', 'rug']).map((a) => a.id)
    ).toEqual(['flower', 'rug', 'bench']);
  });

  // Acceptance criterion:
  // "Layout persists and reloads; corrupt storage falls back to empty without throwing."
  it('layout persists under lofi-forest:cabin:v1 and reloads; corrupt storage falls back to empty without throwing', () => {
    const storage = createMemoryStorage();
    const layout = {
      items: [
        { assetId: 'flower', gx: 1, gy: 2 },
        { assetId: 'rug', gx: 3, gy: 4 },
      ],
    };

    expect(saveCabinLayout(layout, storage)).toBe(true);
    expect(storage.getItem(CABIN_STORAGE_KEY)).toBeTruthy();

    const reloaded = loadCabinLayout(storage);
    expect(reloaded).toEqual(layout);

    // Corrupt JSON falls back to empty without throwing
    storage.setItem(CABIN_STORAGE_KEY, '{not valid json');
    expect(() => loadCabinLayout(storage)).not.toThrow();
    expect(loadCabinLayout(storage)).toEqual({ items: [] });

    // Non-object / wrong shape falls back to empty without throwing
    expect(parseStoredCabinLayout('null')).toEqual({ items: [] });
    expect(parseStoredCabinLayout('42')).toEqual({ items: [] });
    expect(parseStoredCabinLayout('{"items":"oops"}')).toEqual({ items: [] });

    // Throwing storage falls back to empty without throwing
    const throwingStorage = {
      ...storage,
      getItem: () => {
        throw new Error('storage blocked');
      },
    } as Storage;
    expect(() => loadCabinLayout(throwingStorage)).not.toThrow();
    expect(loadCabinLayout(throwingStorage)).toEqual({ items: [] });
  });

  // Acceptance criteria:
  // - Default selected option is "Just look around" ('look').
  // - Selecting "Let friends decorate" updates stored mode in cabin storage.
  it('persists cabin permission mode in lofi-forest:cabin:v1 alongside layout and defaults to look', () => {
    const storage = createMemoryStorage();

    // Empty storage defaults to 'look'
    expect(loadCabinPermissionMode(storage)).toBe('look');

    // Corrupt storage falls back to 'look' without throwing
    storage.setItem(CABIN_STORAGE_KEY, '{bad-json');
    expect(loadCabinPermissionMode(storage)).toBe('look');

    // Save layout then save mode -> both are preserved in cabin storage
    const layout = { items: [{ assetId: 'flower', gx: 2, gy: 3 }] };
    expect(saveCabinLayout(layout, storage)).toBe(true);
    expect(saveCabinPermissionMode('decorate', storage)).toBe(true);
    expect(loadCabinPermissionMode(storage)).toBe('decorate');
    expect(loadCabinLayout(storage)).toEqual(layout);

    // Subsequent saveCabinLayout preserves the stored permission mode
    const updatedLayout = { items: [{ assetId: 'rug', gx: 1, gy: 1 }] };
    expect(saveCabinLayout(updatedLayout, storage)).toBe(true);
    expect(loadCabinPermissionMode(storage)).toBe('decorate');
    expect(loadCabinLayout(storage)).toEqual(updatedLayout);
  });
});
