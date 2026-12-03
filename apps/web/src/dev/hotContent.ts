import { assetLoader } from '../engine/assets/AssetLoader';
import { gameEngine } from '../engine/game';

export type ContentEventKind = 'asset' | 'map' | 'biome' | 'catalog';

export interface LofiContentEvent {
  kind: ContentEventKind;
  ids: string[];
  paths: string[];
}

export type ReloadAction =
  | { type: 'refreshAssets'; ids: string[] }
  | { type: 'reloadMap'; id: string }
  | { type: 'reloadBiomes' };

export interface HotContentRuntime {
  reloadCatalog: () => Promise<unknown>;
  invalidateAssets: (ids: Iterable<string>) => void;
  rebuildMapRenderer: () => void;
  hotReloadMap: (mapId: string) => Promise<boolean>;
  refreshBiomes: () => void;
}

export interface ViteHotLike {
  on: (event: string, cb: (data: LofiContentEvent) => void) => void;
  off?: (event: string, cb: (data: LofiContentEvent) => void) => void;
  dispose?: (cb: () => void) => void;
}

function dedupeStrings(values: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    if (typeof val === 'string' && val.length > 0 && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  }
  return result;
}

function normalizePath(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

function classifyPaths(paths: readonly string[]): {
  assetIds: string[];
  mapIds: string[];
  hasBiomes: boolean;
} {
  const assetIds = new Set<string>();
  const mapIds = new Set<string>();
  let hasBiomes = false;

  for (const rawPath of paths) {
    const norm = normalizePath(rawPath);
    if (!norm) continue;
    const segments = norm.split('/');
    const fileName = segments[segments.length - 1];

    if (segments[0] === 'defs' && segments.length >= 4 && segments[2]) {
      assetIds.add(segments[2]);
    } else if (segments[0] === 'maps' && fileName.toLowerCase().endsWith('.tmj')) {
      const id = fileName.slice(0, -4);
      if (id) mapIds.add(id);
    } else if (segments[0] === 'biomes' && fileName.toLowerCase().endsWith('.json')) {
      hasBiomes = true;
    }
  }

  return {
    assetIds: Array.from(assetIds),
    mapIds: Array.from(mapIds),
    hasBiomes,
  };
}

/**
 * Pure planner mapping a `lofi:content` dev HMR event into ordered reload actions.
 */
export function planReload(event: LofiContentEvent | null | undefined): ReloadAction[] {
  if (!event || typeof event !== 'object') {
    return [];
  }

  const ids = dedupeStrings(event.ids);
  const paths = dedupeStrings(event.paths);
  const fromPaths = classifyPaths(paths);

  switch (event.kind) {
    case 'asset': {
      const assetIds = ids.length > 0 ? ids : fromPaths.assetIds;
      return [{ type: 'refreshAssets', ids: assetIds }];
    }

    case 'map': {
      const mapIds = ids.length > 0 ? ids : fromPaths.mapIds;
      return mapIds.map((id) => ({ type: 'reloadMap', id }));
    }

    case 'biome':
      return [{ type: 'reloadBiomes' }];

    case 'catalog': {
      const actions: ReloadAction[] = [];
      if (fromPaths.assetIds.length > 0) {
        actions.push({ type: 'refreshAssets', ids: fromPaths.assetIds });
      }
      if (fromPaths.hasBiomes) {
        actions.push({ type: 'reloadBiomes' });
      }
      for (const mapId of fromPaths.mapIds) {
        actions.push({ type: 'reloadMap', id: mapId });
      }
      if (actions.length === 0) {
        actions.push({ type: 'refreshAssets', ids });
        actions.push({ type: 'reloadBiomes' });
      }
      return actions;
    }

    default:
      return [];
  }
}

export function createDefaultHotContentRuntime(): HotContentRuntime {
  return {
    reloadCatalog: () => assetLoader.reloadCatalog(),
    invalidateAssets: (ids) => assetLoader.invalidate(ids),
    rebuildMapRenderer: () => gameEngine.rebuildMapRenderer(),
    hotReloadMap: (mapId) => gameEngine.hotReloadMap(mapId),
    refreshBiomes: () => gameEngine.refreshBiomes(),
  };
}

/**
 * Executes planned hot-reload actions against the game runtime.
 */
export async function applyReloadActions(
  actions: readonly ReloadAction[],
  runtime: HotContentRuntime = createDefaultHotContentRuntime()
): Promise<void> {
  let catalogReloaded = false;

  for (const action of actions) {
    try {
      if (action.type === 'refreshAssets') {
        if (!catalogReloaded) {
          await runtime.reloadCatalog();
          catalogReloaded = true;
        }
        runtime.invalidateAssets(action.ids);
        runtime.rebuildMapRenderer();
        runtime.refreshBiomes();
      } else if (action.type === 'reloadBiomes') {
        if (!catalogReloaded) {
          await runtime.reloadCatalog();
          catalogReloaded = true;
        }
        runtime.refreshBiomes();
      } else if (action.type === 'reloadMap') {
        await runtime.hotReloadMap(action.id);
      }
    } catch (err) {
      console.warn(`[hotContent] Failed to apply action "${action.type}":`, err);
    }
  }
}

export async function handleHotContentEvent(
  event: LofiContentEvent,
  runtime: HotContentRuntime = createDefaultHotContentRuntime()
): Promise<ReloadAction[]> {
  const actions = planReload(event);
  await applyReloadActions(actions, runtime);
  return actions;
}

export function registerHotContent(
  hot: ViteHotLike | undefined = import.meta.hot,
  runtime?: HotContentRuntime
): () => void {
  if (!hot) return () => {};
  const listener = (data: LofiContentEvent) => {
    void handleHotContentEvent(data, runtime);
  };
  hot.on('lofi:content', listener);
  const cleanup = () => {
    hot.off?.('lofi:content', listener);
  };
  hot.dispose?.(cleanup);
  return cleanup;
}

if (import.meta.hot) {
  registerHotContent(import.meta.hot);
}
