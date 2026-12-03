import React from 'react';
import { CatalogPlaceholderShell, studioPanelStyles } from './CatalogPlaceholderShell';
import type { UseCatalogResult } from './useCatalog';

export interface AssetsTabProps {
  catalogState: UseCatalogResult;
}

/** Placeholder Assets tab reading live catalog entries and refreshing on `lofi:content`. */
export const AssetsTab: React.FC<AssetsTabProps> = ({ catalogState }) => {
  const { catalog, loading } = catalogState;

  return (
    <CatalogPlaceholderShell
      title="Assets"
      description="Live preview of /assets/catalog.json asset definitions. Updates automatically on lofi:content."
      catalogState={catalogState}
    >
      <section style={studioPanelStyles.card}>
        <h3 style={studioPanelStyles.sectionTitle}>Assets ({catalog?.assets.length ?? 0})</h3>
        {!catalog && loading ? (
          <p style={studioPanelStyles.muted}>Loading catalog…</p>
        ) : !catalog || catalog.assets.length === 0 ? (
          <p style={studioPanelStyles.muted}>No assets in catalog.</p>
        ) : (
          <ul style={studioPanelStyles.list}>
            {catalog.assets.map((asset) => (
              <li key={asset.id} style={studioPanelStyles.listItem}>
                <div>
                  <strong>{asset.name}</strong>{' '}
                  <span style={studioPanelStyles.muted}>({asset.id})</span>
                </div>
                <div style={studioPanelStyles.muted}>
                  {asset.category} · {asset.visual.kind}
                  {asset.gid !== undefined ? ` · gid ${asset.gid}` : ''}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </CatalogPlaceholderShell>
  );
};
