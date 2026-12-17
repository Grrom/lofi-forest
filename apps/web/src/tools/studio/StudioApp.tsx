import React, { useState } from 'react';
import { SpriteStudioApp, SpriteStudioErrorBoundary } from '../spriteStudio/SpriteStudioApp';
import { WardrobeStudio } from '../spriteStudio/WardrobeStudio';
import { AssetsTab } from './AssetsTab';
import { MapsTab } from './MapsTab';
import { useCatalog, type UseCatalogOptions } from './useCatalog';

export type StudioTab = 'characters' | 'wardrobe' | 'assets' | 'maps';

export const STUDIO_TABS: ReadonlyArray<{ id: StudioTab; label: string }> = [
  { id: 'characters', label: 'Characters' },
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'assets', label: 'Assets' },
  { id: 'maps', label: 'Maps' },
];

export interface StudioAppProps {
  initialTab?: StudioTab;
  catalogOptions?: UseCatalogOptions;
}

/** Multi-tab dev Studio shell (Characters, Assets, Maps). */
export const StudioApp: React.FC<StudioAppProps> = ({
  initialTab = 'characters',
  catalogOptions,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab);
  const [spriteStudioResetKey, setSpriteStudioResetKey] = useState(0);
  const catalogState = useCatalog(catalogOptions);

  return (
    <div style={styles.shell}>
      <header style={styles.topBar}>
        <div style={styles.brand}>
          <strong>lofi-forest</strong> <span style={{ color: '#9ca3ab' }}>Studio</span>
        </div>
        <nav role="tablist" aria-label="Studio sections" style={styles.tabList}>
          {STUDIO_TABS.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`studio-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`studio-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                style={tabButtonStyle(selected)}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <div
        role="tabpanel"
        id={`studio-panel-${activeTab}`}
        aria-labelledby={`studio-tab-${activeTab}`}
        style={styles.panel}
      >
        {activeTab === 'characters' && (
          <SpriteStudioErrorBoundary
            key={spriteStudioResetKey}
            onReset={() => setSpriteStudioResetKey((k) => k + 1)}
          >
            <SpriteStudioApp />
          </SpriteStudioErrorBoundary>
        )}
        {activeTab === 'wardrobe' && <WardrobeStudio />}
        {activeTab === 'assets' && (
          <AssetsTab catalogState={catalogState} fetchFn={catalogOptions?.fetchFn} />
        )}
        {activeTab === 'maps' && <MapsTab catalogState={catalogState} />}
      </div>
    </div>
  );
};

function tabButtonStyle(active: boolean): React.CSSProperties {
  return {
    padding: '5px 12px',
    fontSize: 12,
    borderRadius: 4,
    border: active ? '1px solid #ffc45c' : '1px solid #3b404a',
    background: active ? '#573826' : '#2a2d38',
    color: active ? '#fff3a8' : '#e3dac9',
    cursor: 'pointer',
    fontFamily: 'inherit',
  };
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: '#14161a',
    color: '#e3dac9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  topBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    padding: '8px 14px',
    background: '#1a1c23',
    borderBottom: '1px solid #2b303a',
    flexShrink: 0,
  },
  brand: {
    fontSize: 14,
  },
  tabList: {
    display: 'flex',
    gap: 6,
  },
  panel: {
    flex: 1,
    minHeight: 0,
    overflow: 'auto',
  },
};
