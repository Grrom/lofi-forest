import React, { useMemo } from 'react';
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
}: CabinDecorPanelProps) {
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
      className="cabin-decor-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '8px',
        backgroundColor: 'rgba(20, 28, 22, 0.9)',
        border: '1px solid #4a7c59',
        borderRadius: '4px',
        fontFamily: 'monospace',
        color: '#fffaeb',
        maxWidth: '240px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <span style={{ fontSize: '12px', fontWeight: 'bold' }}>
          Cabin ({itemCount}/{MAX_CABIN_ITEMS})
        </span>
        {canDecorate && (
          <button
            type="button"
            className="cabin-decorate-toggle"
            onClick={onToggleDecorating}
            aria-pressed={isDecorating}
            aria-label="Toggle Cabin Decorating"
            style={{
              padding: '3px 8px',
              fontFamily: 'monospace',
              fontSize: '11px',
              cursor: 'pointer',
              backgroundColor: isDecorating ? '#4a7c59' : '#2b3f2f',
              color: '#fffaeb',
              border: '1px solid #4a7c59',
              borderRadius: '3px',
            }}
          >
            {isDecorating ? 'Done' : 'Decorate'}
          </button>
        )}
      </div>

      {role === 'host' && (
        <div
          className="cabin-permission-controls"
          role="group"
          aria-label="Visitor Cabin Permission"
          style={{
            display: 'flex',
            gap: '4px',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className={`cabin-mode-btn${permissionMode === 'look' ? ' selected' : ''}`}
            onClick={() => onChangePermissionMode?.('look')}
            aria-pressed={permissionMode === 'look'}
            style={{
              padding: '3px 6px',
              fontFamily: 'monospace',
              fontSize: '10px',
              cursor: 'pointer',
              backgroundColor: permissionMode === 'look' ? '#4a7c59' : '#1b2a1e',
              color: '#fffaeb',
              border: '1px solid #4a7c59',
              borderRadius: '3px',
            }}
          >
            Just look around
          </button>
          <button
            type="button"
            className={`cabin-mode-btn${permissionMode === 'decorate' ? ' selected' : ''}`}
            onClick={() => onChangePermissionMode?.('decorate')}
            aria-pressed={permissionMode === 'decorate'}
            style={{
              padding: '3px 6px',
              fontFamily: 'monospace',
              fontSize: '10px',
              cursor: 'pointer',
              backgroundColor: permissionMode === 'decorate' ? '#4a7c59' : '#1b2a1e',
              color: '#fffaeb',
              border: '1px solid #4a7c59',
              borderRadius: '3px',
            }}
          >
            Let friends decorate
          </button>
        </div>
      )}

      {role === 'visitor' && (
        <div
          className="cabin-visitor-mode-status"
          style={{ fontSize: '11px', color: '#a8b8a8' }}
        >
          {permissionMode === 'decorate'
            ? 'Let friends decorate'
            : 'Just look around'}
        </div>
      )}

      {showPalette && (
        <div
          className="cabin-decor-palette"
          role="group"
          aria-label="Cabin Decor Palette"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '4px',
          }}
        >
          <button
            type="button"
            className="cabin-decor-item erase"
            onClick={() => onSelectAsset(null)}
            aria-pressed={selectedAssetId === null}
            style={{
              padding: '4px 6px',
              fontFamily: 'monospace',
              fontSize: '11px',
              cursor: 'pointer',
              backgroundColor: selectedAssetId === null ? '#782d2d' : '#1b2a1e',
              color: '#fffaeb',
              border: '1px solid #4a7c59',
              borderRadius: '3px',
            }}
          >
            Remove
          </button>
          {unlockedDecor.length === 0 ? (
            <span
              className="cabin-decor-empty"
              style={{ fontSize: '11px', color: '#a8b8a8' }}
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
                  className={`cabin-decor-item${selected ? ' selected' : ''}`}
                  data-asset-id={asset.id}
                  onClick={() => onSelectAsset(asset.id)}
                  aria-pressed={selected}
                  style={{
                    padding: '4px 6px',
                    fontFamily: 'monospace',
                    fontSize: '11px',
                    cursor: 'pointer',
                    backgroundColor: selected ? '#4a7c59' : '#1b2a1e',
                    color: '#fffaeb',
                    border: '1px solid #4a7c59',
                    borderRadius: '3px',
                  }}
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
