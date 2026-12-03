import React, { useMemo } from 'react';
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

export interface CabinDecorPanelProps {
  isDecorating: boolean;
  selectedAssetId: string | null;
  itemCount: number;
  onToggleDecorating: () => void;
  onSelectAsset: (assetId: string | null) => void;
  catalog?: CabinCatalogLike;
  store?: ProgressStore;
}

export function CabinDecorPanel({
  isDecorating,
  selectedAssetId,
  itemCount,
  onToggleDecorating,
  onSelectAsset,
  catalog,
  store = defaultProgressStore,
}: CabinDecorPanelProps) {
  const progress = useProgress(store);
  const resolvedCatalog = catalog ?? assetLoader.getCatalog();

  const unlockedDecor = useMemo(
    () => getUnlockedCabinDecor(resolvedCatalog, progress.unlockedMaterials),
    [resolvedCatalog, progress.unlockedMaterials]
  );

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
      </div>

      {isDecorating && (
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
              Explore biomes to unlock decor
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
