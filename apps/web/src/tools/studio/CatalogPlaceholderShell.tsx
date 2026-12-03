import React from 'react';
import type { UseCatalogResult } from './useCatalog';

export const studioPanelStyles: Record<string, React.CSSProperties> = {
  container: {
    padding: 20,
    maxWidth: 960,
    margin: '0 auto',
    color: '#e3dac9',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 14,
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    margin: 0,
    fontSize: 18,
    color: '#fff3a8',
  },
  badge: {
    fontSize: 11,
    padding: '2px 8px',
    borderRadius: 4,
    border: '1px solid #4e5561',
    background: '#2a2d38',
    color: '#9ca3ab',
  },
  button: {
    padding: '5px 12px',
    fontSize: 12,
    borderRadius: 4,
    border: '1px solid #ffc45c',
    background: '#573826',
    color: '#fff3a8',
    cursor: 'pointer',
  },
  statusBar: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 12,
    fontSize: 12,
    color: '#9ca3ab',
    padding: '8px 12px',
    borderRadius: 6,
    background: '#1a1c23',
    border: '1px solid #2b303a',
    marginBottom: 14,
  },
  errorBox: {
    padding: '10px 12px',
    borderRadius: 6,
    border: '1px solid #b85344',
    background: 'rgba(184, 83, 68, 0.16)',
    color: '#ffd0c7',
    fontSize: 12,
    marginBottom: 14,
  },
  card: {
    background: '#1a1c23',
    border: '1px solid #2b303a',
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  sectionTitle: {
    margin: '0 0 10px 0',
    fontSize: 13,
    color: '#ffc45c',
    textTransform: 'uppercase',
  },
  list: {
    listStyle: 'none',
    padding: 0,
    margin: 0,
    display: 'grid',
    gap: 6,
  },
  listItem: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    padding: '6px 10px',
    borderRadius: 4,
    background: '#14161a',
    border: '1px solid #2b303a',
    fontSize: 12,
  },
  muted: {
    color: '#9ca3ab',
    fontSize: 11,
  },
};

interface CatalogPlaceholderShellProps {
  title: string;
  description: string;
  catalogState: UseCatalogResult;
  children: React.ReactNode;
}

/** Shared placeholder frame displaying live catalog status and `lofi:content` reload metadata. */
export const CatalogPlaceholderShell: React.FC<CatalogPlaceholderShellProps> = ({
  title,
  description,
  catalogState,
  children,
}) => {
  const { catalog, loading, error, lastEvent, refetch } = catalogState;

  return (
    <div style={studioPanelStyles.container}>
      <div style={studioPanelStyles.header}>
        <div style={studioPanelStyles.titleGroup}>
          <h2 style={studioPanelStyles.title}>{title}</h2>
          <span style={studioPanelStyles.badge}>Placeholder</span>
        </div>
        <button
          type="button"
          style={studioPanelStyles.button}
          onClick={() => void refetch()}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh catalog'}
        </button>
      </div>

      <p style={{ ...studioPanelStyles.muted, marginTop: 0, marginBottom: 12 }}>{description}</p>

      <div style={studioPanelStyles.statusBar}>
        <span>Status: {loading ? 'Loading…' : error ? 'Error' : 'Live'}</span>
        {catalog && (
          <span>
            Catalog: {catalog.assets.length} assets · {catalog.biomes.length} biomes ·{' '}
            {catalog.achievements.length} achievements · {catalog.diagnostics.length} diagnostics
          </span>
        )}
        {lastEvent && (
          <span>
            Last reload: {lastEvent.kind}
            {lastEvent.ids.length > 0 ? ` (${lastEvent.ids.join(', ')})` : ''}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" style={studioPanelStyles.errorBox}>
          {error}
        </div>
      )}

      {children}
    </div>
  );
};
