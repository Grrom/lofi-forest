import {
  MAX_CABIN_ITEMS,
  type AssetDef,
  type CabinItem,
  type CabinLayout,
  type CabinPermissionMode,
  type CatalogIndex,
} from '@lofi/shared';
import {
  CABIN_GRID_HEIGHT,
  CABIN_GRID_OFFSET_X,
  CABIN_GRID_OFFSET_Y,
  CABIN_GRID_WIDTH,
} from '../engine/cabinMapData';

export const CABIN_STORAGE_KEY = 'lofi-forest:cabin:v1';
export { MAX_CABIN_ITEMS, type CabinItem, type CabinLayout };

export interface CabinGrid {
  width: number;
  height: number;
  offsetX?: number;
  offsetY?: number;
}

export const DEFAULT_CABIN_GRID: Readonly<Required<CabinGrid>> = Object.freeze({
  width: CABIN_GRID_WIDTH,
  height: CABIN_GRID_HEIGHT,
  offsetX: CABIN_GRID_OFFSET_X,
  offsetY: CABIN_GRID_OFFSET_Y,
});

export type CabinEditError =
  | 'off_grid'
  | 'occupied'
  | 'not_placeable'
  | 'locked'
  | 'cap_reached'
  | 'not_found';

export type CabinEditResult =
  | { ok: true; layout: CabinLayout }
  | { ok: false; error: CabinEditError; layout: CabinLayout };

export interface CabinValidationResult {
  layout: CabinLayout;
  droppedCount: number;
  warnings: string[];
}

export type CabinCatalogLike =
  | Pick<CatalogIndex, 'assets'>
  | readonly AssetDef[]
  | null
  | undefined;

export type UnlockedAssetsLike =
  | ReadonlySet<string>
  | readonly string[]
  | null
  | undefined;

export interface CabinLayoutOptions {
  grid?: CabinGrid;
  maxItems?: number;
}

function getAssetsList(catalog: CabinCatalogLike): readonly AssetDef[] {
  if (!catalog) return [];
  if (Array.isArray(catalog)) return catalog;
  if ('assets' in catalog && Array.isArray(catalog.assets)) {
    return catalog.assets;
  }
  return [];
}

function toAssetMap(catalog: CabinCatalogLike): Map<string, AssetDef> {
  const map = new Map<string, AssetDef>();
  for (const asset of getAssetsList(catalog)) {
    map.set(asset.id, asset);
  }
  return map;
}

function toUnlockedSet(unlocked: UnlockedAssetsLike): Set<string> {
  if (!unlocked) return new Set();
  if (unlocked instanceof Set) return new Set(unlocked);
  return new Set(unlocked);
}

export function createEmptyCabinLayout(): CabinLayout {
  return { items: [] };
}

export function isInCabinGrid(
  gx: number,
  gy: number,
  grid: CabinGrid = DEFAULT_CABIN_GRID
): boolean {
  return (
    Number.isInteger(gx) &&
    Number.isInteger(gy) &&
    gx >= 0 &&
    gx < grid.width &&
    gy >= 0 &&
    gy < grid.height
  );
}

/**
 * Returns all catalog assets that are marked `cabinPlaceable` and currently unlocked.
 */
export function getUnlockedCabinDecor(
  catalog: CabinCatalogLike,
  unlocked: UnlockedAssetsLike
): AssetDef[] {
  const unlockedSet = toUnlockedSet(unlocked);
  return getAssetsList(catalog).filter(
    (asset) => asset.cabinPlaceable === true && unlockedSet.has(asset.id)
  );
}

/**
 * Places a decor item on the cabin grid.
 * Rejects non-cabinPlaceable assets, locked assets, off-grid cells, occupied cells, and items beyond the cap.
 */
export function placeItem(
  layout: CabinLayout,
  assetId: string,
  gx: number,
  gy: number,
  catalog: CabinCatalogLike,
  unlocked: UnlockedAssetsLike,
  options?: CabinLayoutOptions
): CabinEditResult {
  const grid = options?.grid ?? DEFAULT_CABIN_GRID;
  const maxItems = options?.maxItems ?? MAX_CABIN_ITEMS;

  const assetMap = toAssetMap(catalog);
  const asset = assetMap.get(assetId);
  if (!asset || asset.cabinPlaceable !== true) {
    return { ok: false, error: 'not_placeable', layout };
  }

  const unlockedSet = toUnlockedSet(unlocked);
  if (!unlockedSet.has(assetId)) {
    return { ok: false, error: 'locked', layout };
  }

  if (!isInCabinGrid(gx, gy, grid)) {
    return { ok: false, error: 'off_grid', layout };
  }

  if (layout.items.length >= maxItems) {
    return { ok: false, error: 'cap_reached', layout };
  }

  const occupied = layout.items.some(
    (item) => item.gx === gx && item.gy === gy
  );
  if (occupied) {
    return { ok: false, error: 'occupied', layout };
  }

  return {
    ok: true,
    layout: {
      items: [...layout.items, { assetId, gx, gy }],
    },
  };
}

/**
 * Moves an existing item from (fromGx, fromGy) to (toGx, toGy).
 */
export function moveItem(
  layout: CabinLayout,
  fromGx: number,
  fromGy: number,
  toGx: number,
  toGy: number,
  options?: Pick<CabinLayoutOptions, 'grid'>
): CabinEditResult {
  const grid = options?.grid ?? DEFAULT_CABIN_GRID;

  const idx = layout.items.findIndex(
    (item) => item.gx === fromGx && item.gy === fromGy
  );
  if (idx === -1) {
    return { ok: false, error: 'not_found', layout };
  }

  if (!isInCabinGrid(toGx, toGy, grid)) {
    return { ok: false, error: 'off_grid', layout };
  }

  if (fromGx === toGx && fromGy === toGy) {
    return { ok: true, layout };
  }

  const occupied = layout.items.some(
    (item, i) => i !== idx && item.gx === toGx && item.gy === toGy
  );
  if (occupied) {
    return { ok: false, error: 'occupied', layout };
  }

  const nextItems = layout.items.map((item, i) =>
    i === idx ? { ...item, gx: toGx, gy: toGy } : item
  );
  return { ok: true, layout: { items: nextItems } };
}

/**
 * Removes the item at (gx, gy), if present.
 */
export function removeItem(
  layout: CabinLayout,
  gx: number,
  gy: number
): CabinEditResult {
  const exists = layout.items.some((item) => item.gx === gx && item.gy === gy);
  if (!exists) {
    return { ok: false, error: 'not_found', layout };
  }

  return {
    ok: true,
    layout: {
      items: layout.items.filter((item) => !(item.gx === gx && item.gy === gy)),
    },
  };
}

/**
 * Validates a layout against the catalog, unlocked asset list, grid bounds, overlap, and size cap.
 * Invalid items are dropped and counted; never throws.
 */
export function validateLayout(
  rawLayout: unknown,
  catalog: CabinCatalogLike,
  unlocked: UnlockedAssetsLike,
  options?: CabinLayoutOptions
): CabinValidationResult {
  const grid = options?.grid ?? DEFAULT_CABIN_GRID;
  const maxItems = options?.maxItems ?? MAX_CABIN_ITEMS;
  const warnings: string[] = [];

  if (
    typeof rawLayout !== 'object' ||
    rawLayout === null ||
    !Array.isArray((rawLayout as Record<string, unknown>).items)
  ) {
    return {
      layout: createEmptyCabinLayout(),
      droppedCount: 0,
      warnings: ['Layout is not a valid object with an items array.'],
    };
  }

  const rawItems = (rawLayout as { items: unknown[] }).items;
  const assetMap = toAssetMap(catalog);
  const unlockedSet = toUnlockedSet(unlocked);
  const occupied = new Set<string>();
  const validItems: CabinItem[] = [];
  let droppedCount = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const entry = rawItems[i];
    if (typeof entry !== 'object' || entry === null) {
      droppedCount++;
      warnings.push(`items[${i}]: not an object`);
      continue;
    }

    const { assetId, gx, gy } = entry as Record<string, unknown>;
    if (typeof assetId !== 'string' || assetId.length === 0) {
      droppedCount++;
      warnings.push(`items[${i}]: invalid assetId`);
      continue;
    }
    if (typeof gx !== 'number' || typeof gy !== 'number' || !isInCabinGrid(gx, gy, grid)) {
      droppedCount++;
      warnings.push(`items[${i}]: off-grid coordinates (${String(gx)}, ${String(gy)})`);
      continue;
    }

    const asset = assetMap.get(assetId);
    if (!asset || asset.cabinPlaceable !== true) {
      droppedCount++;
      warnings.push(`items[${i}]: asset "${assetId}" is not cabinPlaceable`);
      continue;
    }

    if (!unlockedSet.has(assetId)) {
      droppedCount++;
      warnings.push(`items[${i}]: asset "${assetId}" is locked`);
      continue;
    }

    const cellKey = `${gx},${gy}`;
    if (occupied.has(cellKey)) {
      droppedCount++;
      warnings.push(`items[${i}]: cell (${gx}, ${gy}) is already occupied`);
      continue;
    }

    if (validItems.length >= maxItems) {
      droppedCount++;
      warnings.push(`items[${i}]: exceeds max cabin item cap (${maxItems})`);
      continue;
    }

    occupied.add(cellKey);
    validItems.push({ assetId, gx, gy });
  }

  return {
    layout: { items: validItems },
    droppedCount,
    warnings,
  };
}

function getDefaultStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Parses raw JSON from localStorage into a structurally safe CabinLayout.
 * Corrupt or malformed input falls back to an empty layout without throwing.
 */
export function parseStoredCabinLayout(
  raw: string | null | undefined,
  options?: CabinLayoutOptions
): CabinLayout {
  if (!raw) {
    return createEmptyCabinLayout();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createEmptyCabinLayout();
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !Array.isArray((parsed as Record<string, unknown>).items)
  ) {
    return createEmptyCabinLayout();
  }

  const grid = options?.grid ?? DEFAULT_CABIN_GRID;
  const maxItems = options?.maxItems ?? MAX_CABIN_ITEMS;
  const occupied = new Set<string>();
  const items: CabinItem[] = [];

  for (const entry of (parsed as { items: unknown[] }).items) {
    if (items.length >= maxItems) break;
    if (typeof entry !== 'object' || entry === null) continue;
    const { assetId, gx, gy } = entry as Record<string, unknown>;
    if (typeof assetId !== 'string' || assetId.length === 0) continue;
    if (typeof gx !== 'number' || typeof gy !== 'number') continue;
    if (!isInCabinGrid(gx, gy, grid)) continue;
    const cellKey = `${gx},${gy}`;
    if (occupied.has(cellKey)) continue;
    occupied.add(cellKey);
    items.push({ assetId, gx, gy });
  }

  return { items };
}

export function parseStoredCabinPermissionMode(
  raw: string | null | undefined
): CabinPermissionMode | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const mode = (parsed as Record<string, unknown>).mode;
    return mode === 'look' || mode === 'decorate' ? mode : null;
  } catch {
    return null;
  }
}

export function loadCabinPermissionMode(
  storage: Storage | null = getDefaultStorage(),
  key: string = CABIN_STORAGE_KEY
): CabinPermissionMode {
  if (!storage) return 'look';
  try {
    return parseStoredCabinPermissionMode(storage.getItem(key)) ?? 'look';
  } catch {
    return 'look';
  }
}

export function saveCabinPermissionMode(
  mode: CabinPermissionMode,
  storage: Storage | null = getDefaultStorage(),
  key: string = CABIN_STORAGE_KEY
): boolean {
  if (!storage) return false;
  try {
    const layout = loadCabinLayout(storage, key);
    storage.setItem(key, JSON.stringify({ items: layout.items, mode }));
    return true;
  } catch {
    return false;
  }
}

export function loadCabinLayout(
  storage: Storage | null = getDefaultStorage(),
  key: string = CABIN_STORAGE_KEY,
  options?: CabinLayoutOptions
): CabinLayout {
  if (!storage) return createEmptyCabinLayout();
  try {
    const raw = storage.getItem(key);
    return parseStoredCabinLayout(raw, options);
  } catch {
    return createEmptyCabinLayout();
  }
}

export function saveCabinLayout(
  layout: CabinLayout,
  storage: Storage | null = getDefaultStorage(),
  key: string = CABIN_STORAGE_KEY
): boolean {
  if (!storage) return false;
  let existingMode: CabinPermissionMode | null = null;
  try {
    existingMode = parseStoredCabinPermissionMode(storage.getItem(key));
  } catch {
    existingMode = null;
  }
  try {
    const payload = existingMode
      ? { items: layout.items, mode: existingMode }
      : { items: layout.items };
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}
