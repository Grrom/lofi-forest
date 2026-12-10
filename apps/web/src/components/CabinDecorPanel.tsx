import React, { useId, useMemo } from 'react';
import type { CabinPermissionMode } from '@lofi/shared';
import { assetLoader } from '../engine/assets/AssetLoader';
import {
  defaultProgressStore,
  useProgress,
  type ProgressStore,
} from '../systems/ProgressStore';
import {
  getUnlockedCabinDecor,
  MAX_CABIN_ITEMS,
  type CabinCatalogLike,
} from '../systems/cabinLayout';
import type { CabinRole } from '../systems/cabinVisit';

export interface CabinDecorPanelProps {
  isDecorating: boolean;
  selectedAssetId: string | null;
  itemCount: number;
  onToggleDecorating: () => void;
  onSelectAsset: (assetId: string | null) => void;
  catalog?: CabinCatalogLike;
  store?: ProgressStore;
  role?: CabinRole;
  permissionMode?: CabinPermissionMode;
  onChangePermissionMode?: (mode: CabinPermissionMode) => void;
  hostUnlockedIds?: readonly string[];
  hostName?: string | null;
}

export function formatVisitorCabinLabel(
  permissionMode: CabinPermissionMode,
  hostName?: string | null
): string {
  const trimmed = hostName?.trim();
  const owner = trimmed && trimmed.length > 0 ? trimmed : 'a friend';
  return permissionMode === 'decorate'
    ? `You're visiting ${owner}'s cabin. Feel free to help decorate!`
    : `You're visiting ${owner}'s cabin. Just looking around.`;
}

export function CabinDecorPanel({
  isDecorating,
  selectedAssetId,
  itemCount,
  onToggleDecorating,
  onSelectAsset,
  catalog,
  store = defaultProgressStore,
  role = 'solo',
  permissionMode = 'look',
  onChangePermissionMode,
  hostUnlockedIds,
  hostName,
}: CabinDecorPanelProps) {
  const lookHintId = useId();
  const decorateHintId = useId();
  const progress = useProgress(store);
  const resolvedCatalog = catalog ?? assetLoader.getCatalog();

  const unlockedDecor = useMemo(() => {
    const allowedIds =
      role === 'visitor' ? (hostUnlockedIds ?? []) : progress.unlockedMaterials;
    return getUnlockedCabinDecor(resolvedCatalog, allowedIds);
  }, [resolvedCatalog, role, hostUnlockedIds, progress.unlockedMaterials]);

  const canDecorate = role !== 'visitor' || permissionMode === 'decorate';
  const showPalette = isDecorating && canDecorate;

  return (
    <div
      className="cabin-decor-panel hud-panel hud-column"
    >
      <div className="hud-title">
        <span>
          Cabin ({itemCount}/{MAX_CABIN_ITEMS})
        </span>
        {canDecorate && (
          <button
            type="button"
            className="cabin-decorate-toggle hud-btn"
            onClick={onToggleDecorating}
            aria-pressed={isDecorating}
            aria-label="Toggle Cabin Decorating"
          >
            {isDecorating ? 'Done' : 'Decorate'}
          </button>
        )}
      </div>

      {role === 'host' && (
        <div
          className="cabin-permission-controls hud-column"
          role="group"
          aria-label="Visitor Cabin Permission"
        >
          <div>
            <button
              type="button"
              className={`hud-btn cabin-mode-btn${permissionMode === 'look' ? ' selected' : ''}`}
              onClick={() => onChangePermissionMode?.('look')}
              aria-pressed={permissionMode === 'look'}
              aria-describedby={lookHintId}
            >
              Just look around
            </button>
            <div
              id={lookHintId}
              className="cabin-mode-hint hud-muted"
            >
              Friends can visit but not change anything.
            </div>
          </div>

          <div>
            <button
              type="button"
              className={`hud-btn cabin-mode-btn${permissionMode === 'decorate' ? ' selected' : ''}`}
              onClick={() => onChangePermissionMode?.('decorate')}
              aria-pressed={permissionMode === 'decorate'}
              aria-describedby={decorateHintId}
            >
              Let friends decorate
            </button>
            <div
              id={decorateHintId}
              className="cabin-mode-hint hud-muted"
            >
              Friends can add, move and remove items.
            </div>
          </div>
        </div>
      )}

      {role === 'visitor' && (
        <div
          className="cabin-visitor-mode-status hud-muted"
        >
          {formatVisitorCabinLabel(permissionMode, hostName)}
        </div>
      )}

      {showPalette && (
        <div
          className="cabin-decor-palette hud-wrap"
          role="group"
          aria-label="Cabin Decor Palette"
        >
          <button
            type="button"
            className="cabin-decor-item erase hud-btn"
            onClick={() => onSelectAsset(null)}
            aria-pressed={selectedAssetId === null}
          >
            Remove
          </button>
          {unlockedDecor.length === 0 ? (
            <span
              className="cabin-decor-empty hud-muted"
            >
              {role === 'visitor'
                ? 'Host has no decor unlocked'
                : 'Explore biomes to unlock decor'}
            </span>
          ) : (
            unlockedDecor.map((asset) => {
              const selected = selectedAssetId === asset.id;
              return (
                <button
                  key={asset.id}
                  type="button"
                  className={`hud-btn cabin-decor-item${selected ? ' selected' : ''}`}
                  data-asset-id={asset.id}
                  onClick={() => onSelectAsset(asset.id)}
                  aria-pressed={selected}
                >
                  {asset.name}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
