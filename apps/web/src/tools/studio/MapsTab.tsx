import React, { useMemo } from 'react';
import { CatalogPlaceholderShell, studioPanelStyles } from './CatalogPlaceholderShell';
import type { UseCatalogResult } from './useCatalog';

export interface MapsTabProps {
  catalogState: UseCatalogResult;
}

/** Placeholder Maps tab reading live catalog biomes and terrain tiles, refreshing on `lofi:content`. */
export const MapsTab: React.FC<MapsTabProps> = ({ catalogState }) => {
  const { catalog, loading } = catalogState;

  const terrainTiles = useMemo(
    () => catalog?.assets.filter((asset) => asset.category === 'terrain_tile') ?? [],
    [catalog]
  );

  return (
    <CatalogPlaceholderShell
      title="Maps"
      description="Live preview of biomes and terrain tiles from /assets/catalog.json. Updates automatically on lofi:content."
      catalogState={catalogState}
    >
      <section style={studioPanelStyles.card}>
        <h3 style={studioPanelStyles.sectionTitle}>Biomes ({catalog?.biomes.length ?? 0})</h3>
        {!catalog && loading ? (
          <p style={studioPanelStyles.muted}>Loading catalog…</p>
        ) : !catalog || catalog.biomes.length === 0 ? (
          <p style={studioPanelStyles.muted}>No biomes in catalog.</p>
        ) : (
          <ul style={studioPanelStyles.list}>
            {catalog.biomes.map((biome) => (
              <li key={biome.id} style={studioPanelStyles.listItem}>
                <div>
                  <strong>{biome.name}</strong>{' '}
                  <span style={studioPanelStyles.muted}>({biome.id})</span>
                </div>
                <div style={studioPanelStyles.muted}>
                  preset: {biome.atmospherePreset} · unlocks: {biome.unlocks.length}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section style={studioPanelStyles.card}>
        <h3 style={studioPanelStyles.sectionTitle}>Terrain Tiles ({terrainTiles.length})</h3>
        {terrainTiles.length === 0 ? (
          <p style={studioPanelStyles.muted}>No terrain tiles in catalog.</p>
        ) : (
          <ul style={studioPanelStyles.list}>
            {terrainTiles.map((tile) => (
              <li key={tile.id} style={studioPanelStyles.listItem}>
                <div>
                  <strong>{tile.name}</strong>{' '}
                  <span style={studioPanelStyles.muted}>({tile.id})</span>
                </div>
                <div style={studioPanelStyles.muted}>
                  {tile.gid !== undefined ? `gid ${tile.gid}` : 'no gid'} · {tile.visual.kind}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </CatalogPlaceholderShell>
  );
};
