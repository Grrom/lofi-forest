import React, { useEffect, useState } from 'react';
import type { AchievementDef, CatalogIndex } from '@lofi/shared';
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
import { processAchievementEvent } from '../systems/achievements';

export type DiscoveryCatalogProp = Pick<CatalogIndex, 'biomes' | 'assets'> & {
  achievements?: AchievementDef[];
};

export interface BiomeDiscoveryToastProps {
  catalog?: DiscoveryCatalogProp | null;
  store?: ProgressStore;
  events?: GameEvents;
  durationMs?: number;
}

type ToastQueueItem =
  | { kind: 'biome'; id: string; data: BiomeDiscoveryToastData }
  | { kind: 'achievement'; id: string; achievement: AchievementDef };

const TOAST_CONTAINER_STYLE: React.CSSProperties = {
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
};

const TOAST_EYEBROW_STYLE: React.CSSProperties = {
  fontSize: '10px',
  color: '#9ae6b4',
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  marginBottom: '2px',
};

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
  const [queue, setQueue] = useState<ToastQueueItem[]>([]);

  useEffect(() => {
    const resolveCatalog = () =>
      catalog !== undefined ? catalog : assetLoader.getCatalog();

    const enqueueAchievements = (unlocked: AchievementDef[]) => {
      if (unlocked.length === 0) return;
      setQueue((prev) => [
        ...prev,
        ...unlocked.map((achievement) => ({
          kind: 'achievement' as const,
          id: `ach:${achievement.id}`,
          achievement,
        })),
      ]);
    };

    const unsubBiomeChanged = events.on('biomeChanged', ({ biome }) => {
      const resolvedCatalog = resolveCatalog();
      const toast = handleBiomeDiscovery(biome, {
        catalog: resolvedCatalog,
        store,
      });
      if (toast) {
        const unlocked = processAchievementEvent(
          {
            kind: 'biomeDiscovered',
            biome,
            catalogBiomes: resolvedCatalog?.biomes.map((b) => b.id),
            totalBiomes: resolvedCatalog?.biomes.length,
          },
          { catalog: resolvedCatalog, store }
        );
        setQueue((prev) => [
          ...prev,
          { kind: 'biome', id: toast.id, data: toast },
          ...unlocked.map((achievement) => ({
            kind: 'achievement' as const,
            id: `ach:${achievement.id}`,
            achievement,
          })),
        ]);
      }
    });

    const unsubBiomeDiscovered = events.on('biomeDiscovered', ({ toast }) => {
      if (store !== defaultProgressStore || catalog !== undefined) return;
      setQueue((prev) => {
        if (prev.some((item) => item.id === toast.id)) return prev;
        return [...prev, { kind: 'biome', id: toast.id, data: toast }];
      });
    });

    const unsubAchievement = events.on(
      'achievementUnlocked',
      ({ achievement }) => {
        const usesDefaultWiring =
          (store === defaultProgressStore && catalog === undefined) ||
          events !== gameEvents;
        if (!usesDefaultWiring) return;
        const id = `ach:${achievement.id}`;
        setQueue((prev) => {
          if (prev.some((item) => item.id === id)) return prev;
          return [...prev, { kind: 'achievement', id, achievement }];
        });
      }
    );

    const unsubSat = events.on('playerSat', ({ biome, raining }) => {
      if (raining === undefined) return;
      const unlocked = processAchievementEvent(
        { kind: 'sat', biome, raining },
        { catalog: resolveCatalog(), store }
      );
      enqueueAchievements(unlocked);
    });

    const unsubPomo = events.on(
      'pomodoroCompleted',
      ({ biome, discoveredInSession }) => {
        if (discoveredInSession === undefined) return;
        const unlocked = processAchievementEvent(
          { kind: 'pomodoroCompleted', biome, discoveredInSession },
          { catalog: resolveCatalog(), store }
        );
        enqueueAchievements(unlocked);
      }
    );

    return () => {
      unsubBiomeChanged();
      unsubBiomeDiscovered();
      unsubAchievement();
      unsubSat();
      unsubPomo();
    };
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

  if (activeToast.kind === 'achievement') {
    const { achievement } = activeToast;
    return (
      <div
        className="biome-discovery-toast achievement-toast"
        data-testid="achievement-toast"
        aria-live="polite"
        aria-label={`Achievement unlocked: ${achievement.name}`}
        style={TOAST_CONTAINER_STYLE}
      >
        <div style={TOAST_EYEBROW_STYLE}>Achievement Unlocked</div>
        <div
          className="achievement-toast-name"
          style={{
            fontSize: '14px',
            fontWeight: 'bold',
            marginBottom: '4px',
          }}
        >
          {achievement.name}
        </div>
        <div
          className="achievement-toast-description"
          style={{
            fontSize: '11px',
            color: '#c6e6c6',
          }}
        >
          {achievement.description}
        </div>
      </div>
    );
  }

  const biomeToast = activeToast.data;

  return (
    <div
      className="biome-discovery-toast"
      data-testid="biome-discovery-toast"
      aria-live="polite"
      aria-label={`New biome discovered: ${biomeToast.biomeName}`}
      style={TOAST_CONTAINER_STYLE}
    >
      <div style={TOAST_EYEBROW_STYLE}>New Biome Discovered</div>
      <div
        className="biome-discovery-name"
        style={{
          fontSize: '14px',
          fontWeight: 'bold',
          marginBottom: biomeToast.materials.length > 0 ? '8px' : 0,
        }}
      >
        {biomeToast.biomeName}
      </div>
      {biomeToast.materials.length > 0 && (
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
            {biomeToast.materials.map((item) => (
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
