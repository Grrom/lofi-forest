import React, { useEffect, useState } from 'react';
import type { CatalogIndex } from '@lofi/shared';
import { assetLoader } from '../engine/assets/AssetLoader';
import { gameEvents, type GameEvents } from '../engine/events';
import {
  defaultProgressStore,
  type ProgressStore,
} from '../systems/ProgressStore';
import {
  BIOME_TOAST_DURATION_MS,
  handleBiomeDiscovery,
  type BiomeDiscoveryToastData,
  type UnlockedMaterialItem,
} from '../systems/biomeDiscovery';

export interface BiomeDiscoveryToastProps {
  catalog?: Pick<CatalogIndex, 'biomes' | 'assets'> | null;
  store?: ProgressStore;
  events?: GameEvents;
  durationMs?: number;
}

function MaterialIcon({ item }: { item: UnlockedMaterialItem }) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [item.iconSrc]);

  if (!item.iconSrc || hasError) {
    return null;
  }

  return (
    <img
      src={item.iconSrc}
      alt={item.name}
      width={20}
      height={20}
      onError={() => setHasError(true)}
      style={{
        width: '20px',
        height: '20px',
        objectFit: 'contain',
        imageRendering: 'pixelated',
        flexShrink: 0,
      }}
    />
  );
}

export const BiomeDiscoveryToast: React.FC<BiomeDiscoveryToastProps> = ({
  catalog,
  store = defaultProgressStore,
  events = gameEvents,
  durationMs = BIOME_TOAST_DURATION_MS,
}) => {
  const [queue, setQueue] = useState<BiomeDiscoveryToastData[]>([]);

  useEffect(() => {
    const unsub = events.on('biomeChanged', ({ biome }) => {
      const resolvedCatalog =
        catalog !== undefined ? catalog : assetLoader.getCatalog();
      const toast = handleBiomeDiscovery(biome, {
        catalog: resolvedCatalog,
        store,
      });
      if (toast) {
        setQueue((prev) => [...prev, toast]);
      }
    });
    return unsub;
  }, [catalog, store, events]);

  const activeToast = queue[0] ?? null;

  useEffect(() => {
    if (!activeToast) return;
    const timer = setTimeout(() => {
      setQueue((prev) => prev.slice(1));
    }, durationMs);
    return () => {
      clearTimeout(timer);
    };
  }, [activeToast?.id, durationMs]);

  if (!activeToast) {
    return null;
  }

  return (
    <div
      className="biome-discovery-toast"
      data-testid="biome-discovery-toast"
      aria-live="polite"
      aria-label={`New biome discovered: ${activeToast.biomeName}`}
      style={{
        position: 'fixed',
        top: '16px',
        right: '16px',
        maxWidth: '280px',
        backgroundColor: '#1b2a1e',
        color: '#fffaeb',
        border: '1px solid #4a7c59',
        borderRadius: '6px',
        padding: '10px 14px',
        fontFamily: 'monospace',
        fontSize: '12px',
        boxShadow: '0 4px 12px rgba(0, 0, 0, 0.5)',
        zIndex: 9998,
        pointerEvents: 'none',
        userSelect: 'none',
      }}
    >
      <div
        style={{
          fontSize: '10px',
          color: '#9ae6b4',
          textTransform: 'uppercase',
          letterSpacing: '0.5px',
          marginBottom: '2px',
        }}
      >
        New Biome Discovered
      </div>
      <div
        className="biome-discovery-name"
        style={{
          fontSize: '14px',
          fontWeight: 'bold',
          marginBottom: activeToast.materials.length > 0 ? '8px' : 0,
        }}
      >
        {activeToast.biomeName}
      </div>
      {activeToast.materials.length > 0 && (
        <div
          className="biome-discovery-unlocks"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            borderTop: '1px solid #2d4a35',
            paddingTop: '6px',
          }}
        >
          <div style={{ fontSize: '10px', color: '#c6e6c6' }}>
            Unlocked Materials
          </div>
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
            }}
          >
            {activeToast.materials.map((item) => (
              <li
                key={item.id}
                className="biome-discovery-item"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <MaterialIcon item={item} />
                <span>{item.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default BiomeDiscoveryToast;
