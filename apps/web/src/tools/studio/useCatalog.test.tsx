/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import type { CatalogIndex } from '@lofi/shared';
import { useCatalog, type HotChannelLike, type UseCatalogOptions } from './useCatalog';

class FakeHotChannel implements HotChannelLike {
  private listeners = new Map<string, Set<(data?: unknown) => void>>();

  on(event: string, cb: (data?: unknown) => void): void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(cb);
  }

  off(event: string, cb: (data?: unknown) => void): void {
    this.listeners.get(event)?.delete(cb);
  }

  emit(event: string, data?: unknown): void {
    for (const cb of this.listeners.get(event) ?? []) {
      cb(data);
    }
  }

  listenerCount(event: string): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}

function makeCatalog(assetName: string): CatalogIndex {
  return {
    schemaVersion: 1,
    assets: [
      {
        schemaVersion: 1,
        id: 'lantern',
        name: assetName,
        category: 'prop',
        visual: { kind: 'procedural', generator: 'proc:lantern' },
        baseY: 32,
        size: { w: 32, h: 32 },
      },
    ],
    biomes: [],
    achievements: [],
    diagnostics: [],
  };
}

const CatalogProbe: React.FC<{ options: UseCatalogOptions }> = ({ options }) => {
  const { catalog, loading, error, lastEvent } = useCatalog(options);
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="error">{error ?? ''}</span>
      <span data-testid="asset-name">{catalog?.assets[0]?.name ?? ''}</span>
      <span data-testid="last-event">
        {lastEvent ? `${lastEvent.kind}:${lastEvent.ids.join(',')}` : ''}
      </span>
    </div>
  );
};

describe('useCatalog', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "useCatalog refetches when a lofi:content event arrives (test with a fake hot channel)."
  it('refetches when a lofi:content event arrives (test with a fake hot channel)', async () => {
    const hot = new FakeHotChannel();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeCatalog('Lantern v1'),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeCatalog('Lantern v2'),
      } as Response);

    const { unmount } = render(
      <CatalogProbe options={{ hot, fetchFn: fetchMock }} />
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading').textContent).toBe('false');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/assets/catalog.json');
    expect(screen.getByTestId('asset-name').textContent).toBe('Lantern v1');
    expect(hot.listenerCount('lofi:content')).toBe(1);

    await act(async () => {
      hot.emit('lofi:content', {
        kind: 'asset',
        ids: ['lantern'],
        paths: ['defs/prop/lantern/asset.json'],
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('asset-name').textContent).toBe('Lantern v2');
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('last-event').textContent).toBe('asset:lantern');

    unmount();
    expect(hot.listenerCount('lofi:content')).toBe(0);
  });

  it('reports an error when the catalog response is non-OK or malformed', async () => {
    const hot = new FakeHotChannel();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ invalid: true }),
      } as Response);

    render(<CatalogProbe options={{ hot, fetchFn: fetchMock }} />);

    await waitFor(() => {
      expect(screen.getByTestId('error').textContent).toContain('HTTP 404');
    });

    await act(async () => {
      hot.emit('lofi:content', { kind: 'catalog', ids: [], paths: [] });
    });

    await waitFor(() => {
      expect(screen.getByTestId('error').textContent).toContain('Malformed catalog');
    });
  });
});
