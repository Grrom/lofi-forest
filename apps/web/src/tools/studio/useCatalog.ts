import { useCallback, useEffect, useRef, useState } from 'react';
import { validateCatalogIndex, type CatalogIndex } from '@lofi/shared';

export const CATALOG_URL = '/assets/catalog.json';
export const CONTENT_EVENT_NAME = 'lofi:content';

export interface LofiContentEventData {
  kind: 'asset' | 'map' | 'biome' | 'catalog';
  ids: string[];
  paths: string[];
}

export interface HotChannelLike {
  on(event: string, cb: (data?: unknown) => void): void;
  off?(event: string, cb: (data?: unknown) => void): void;
}

export interface UseCatalogOptions {
  url?: string;
  hot?: HotChannelLike | null;
  fetchFn?: typeof fetch;
}

export interface UseCatalogResult {
  catalog: CatalogIndex | null;
  loading: boolean;
  error: string | null;
  lastEvent: LofiContentEventData | null;
  refetch: () => Promise<void>;
}

function parseContentEventData(payload: unknown): LofiContentEventData | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Record<string, unknown>;
  const kind = record.kind;
  if (kind !== 'asset' && kind !== 'map' && kind !== 'biome' && kind !== 'catalog') {
    return null;
  }
  const ids = Array.isArray(record.ids)
    ? record.ids.filter((id): id is string => typeof id === 'string')
    : [];
  const paths = Array.isArray(record.paths)
    ? record.paths.filter((path): path is string => typeof path === 'string')
    : [];
  return { kind, ids, paths };
}

/**
 * Fetch the live catalog (`/assets/catalog.json`) and automatically refetch
 * whenever the dev server emits a `lofi:content` HMR custom event.
 */
export function useCatalog(options: UseCatalogOptions = {}): UseCatalogResult {
  const { url = CATALOG_URL, hot, fetchFn } = options;

  const [catalog, setCatalog] = useState<CatalogIndex | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState<LofiContentEventData | null>(null);

  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refetch = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const doFetch = fetchFn ?? fetch;

    if (mountedRef.current) {
      setLoading(true);
    }

    try {
      const res = await doFetch(url);
      if (!res.ok) {
        if (mountedRef.current && requestId === requestIdRef.current) {
          setError(`Failed to load catalog (HTTP ${res.status})`);
          setLoading(false);
        }
        return;
      }

      const raw: unknown = await res.json();
      const validated = validateCatalogIndex(raw);
      if (!mountedRef.current || requestId !== requestIdRef.current) return;

      if (!validated.ok) {
        setError(`Malformed catalog: ${validated.error}`);
        setLoading(false);
        return;
      }

      setCatalog(validated.value);
      setError(null);
      setLoading(false);
    } catch (err) {
      if (mountedRef.current && requestId === requestIdRef.current) {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    }
  }, [url, fetchFn]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  useEffect(() => {
    const hotChannel = hot !== undefined ? hot : import.meta.hot;
    if (!hotChannel) return;

    const handleContent = (payload?: unknown) => {
      if (!mountedRef.current) return;
      const parsed = parseContentEventData(payload);
      if (parsed) {
        setLastEvent(parsed);
      }
      void refetch();
    };

    hotChannel.on(CONTENT_EVENT_NAME, handleContent);
    return () => {
      hotChannel.off?.(CONTENT_EVENT_NAME, handleContent);
    };
  }, [hot, refetch]);

  return { catalog, loading, error, lastEvent, refetch };
}
