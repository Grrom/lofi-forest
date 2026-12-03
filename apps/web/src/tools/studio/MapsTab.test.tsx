/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { CatalogIndex } from '@lofi/shared';
import type { TiledMapJson } from '../../engine/tiled';
import { MapsTab } from './MapsTab';
import { useCatalog, type HotChannelLike, type UseCatalogResult } from './useCatalog';

function createFakeHotChannel(): HotChannelLike & {
  emit: (event: string, data?: unknown) => void;
} {
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  return {
    on(event, cb) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(cb);
    },
    off(event, cb) {
      listeners.get(event)?.delete(cb);
    },
    emit(event, data) {
      for (const cb of listeners.get(event) ?? []) {
        cb(data);
      }
    },
  };
}

function makeTestCatalog(options?: {
  campfireName?: string;
  includeLantern?: boolean;
}): CatalogIndex {
  const campfireName = options?.campfireName ?? 'Campfire Hearth';
  const assets: CatalogIndex['assets'] = [
    {
      schemaVersion: 1,
      id: 'grass_0',
      name: 'Meadow Grass',
      category: 'terrain_tile',
      visual: { kind: 'procedural', generator: 'proc:grass_0' },
      baseY: 32,
      size: { w: 32, h: 32 },
      gid: 1,
    },
    {
      schemaVersion: 1,
      id: 'bench',
      name: 'Wooden Bench',
      category: 'seat',
      visual: { kind: 'procedural', generator: 'proc:bench' },
      baseY: 22,
      size: { w: 32, h: 32 },
      gid: 13,
    },
    {
      schemaVersion: 1,
      id: 'campfire',
      name: campfireName,
      category: 'prop',
      visual: { kind: 'procedural', generator: 'proc:campfire' },
      baseY: 60,
      size: { w: 32, h: 60 },
      gid: 14,
    },
  ];

  if (options?.includeLantern) {
    assets.push({
      schemaVersion: 1,
      id: 'lantern',
      name: 'Brass Lantern',
      category: 'prop',
      visual: {
        kind: 'png',
        src: '/assets/defs/prop/lantern/sprite.png',
        frameW: 32,
        frameH: 32,
      },
      baseY: 32,
      size: { w: 32, h: 32 },
    });
  }

  return {
    schemaVersion: 1,
    assets,
    biomes: [
      {
        id: 'forest',
        name: 'Whispering Forest',
        ambience: {
          forest: 0.8,
          campfire: 0.4,
          rain: 0.2,
          pub: 0,
          rainFilterCutoff: 1200,
        },
        atmospherePreset: 'forest_day',
        unlocks: ['campfire'],
      },
    ],
    achievements: [],
    diagnostics: [],
  };
}

function makeStaticCatalogState(catalog: CatalogIndex): UseCatalogResult {
  return {
    catalog,
    loading: false,
    error: null,
    lastEvent: null,
    refetch: vi.fn(async () => {}),
  };
}

const MapsTabWithLiveCatalog: React.FC<{
  hot: HotChannelLike;
  catalogFetchFn: typeof fetch;
  mapsFetchFn?: typeof fetch;
}> = ({ hot, catalogFetchFn, mapsFetchFn }) => {
  const catalogState = useCatalog({ hot, fetchFn: catalogFetchFn });
  return <MapsTab catalogState={catalogState} fetchFn={mapsFetchFn} />;
};

function fireCanvasPointer(
  el: HTMLElement,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX = 0,
  clientY = 0
) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY });
  fireEvent(el, ev);
}

describe('MapsTab', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "Palette updates when the catalog changes (component test)."
  it('groups palette by category and updates live (along with placed instances) when catalog changes', async () => {
    const hot = createFakeHotChannel();
    const catalogFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeTestCatalog({ campfireName: 'Campfire Hearth', includeLantern: false }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => makeTestCatalog({ campfireName: 'Roaring Campfire', includeLantern: true }),
      } as Response);

    const mapsFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, maps: ['cabin', 'starter'] }),
    } as Response);

    render(
      <MapsTabWithLiveCatalog
        hot={hot}
        catalogFetchFn={catalogFetch}
        mapsFetchFn={mapsFetch}
      />
    );

    // Wait for initial catalog load and verify category groups
    await waitFor(() => {
      expect(screen.getByText('Campfire Hearth')).toBeDefined();
    });

    const terrainGroup = screen.getByRole('group', { name: 'Terrain Tiles' });
    const propsGroup = screen.getByRole('group', { name: 'Props' });
    const seatsGroup = screen.getByRole('group', { name: 'Seats' });
    expect(within(terrainGroup).getByText('Meadow Grass')).toBeDefined();
    expect(within(propsGroup).getByText('Campfire Hearth')).toBeDefined();
    expect(within(seatsGroup).getByText('Wooden Bench')).toBeDefined();
    expect(screen.queryByText('Brass Lantern')).toBeNull();

    // Place a campfire prop on the canvas before catalog updates
    fireEvent.click(within(propsGroup).getByText('Campfire Hearth'));
    fireEvent.click(screen.getByRole('button', { name: 'Place' }));
    const canvas = screen.getByTestId('map-builder-canvas');
    fireCanvasPointer(canvas, 'pointerdown', 64, 96);
    fireCanvasPointer(canvas, 'pointerup', 64, 96);

    const inspector = screen.getByLabelText('Props Inspector');
    expect(within(inspector).getAllByText('Campfire Hearth (campfire)').length).toBeGreaterThan(0);

    // Emit lofi:content when Studio saves an updated/new sprite
    await act(async () => {
      hot.emit('lofi:content', {
        kind: 'asset',
        ids: ['campfire', 'lantern'],
        paths: ['defs/prop/campfire/asset.json', 'defs/prop/lantern/asset.json'],
      });
    });

    // Palette updates with the new/renamed asset, and the placed instance reflects the change without reload
    await waitFor(() => {
      expect(within(propsGroup).getByText('Roaring Campfire')).toBeDefined();
    });
    expect(within(propsGroup).getByText('Brass Lantern')).toBeDefined();
    expect(within(inspector).getAllByText('Roaring Campfire (campfire)').length).toBeGreaterThan(0);
    expect(within(inspector).getByText('(64, 96)')).toBeDefined();
  });

  it('supports painting, erasing, placing/moving/deleting props, and undo/redo in the UI', async () => {
    const catalog = makeTestCatalog();
    const mapsFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, maps: ['cabin', 'starter'] }),
    } as Response);

    render(<MapsTab catalogState={makeStaticCatalogState(catalog)} fetchFn={mapsFetch} />);
    await waitFor(() => expect(mapsFetch).toHaveBeenCalledWith('/__studio/maps', undefined));

    const undoBtn = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
    const redoBtn = screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement;
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);

    const canvas = screen.getByTestId('map-builder-canvas');

    // Paint on ground layer
    fireEvent.click(screen.getByRole('button', { name: 'Paint' }));
    fireCanvasPointer(canvas, 'pointerdown', 32, 32);
    fireCanvasPointer(canvas, 'pointerup', 32, 32);
    expect(undoBtn.disabled).toBe(false);

    // Erase on ground layer
    fireEvent.click(screen.getByRole('button', { name: 'Erase' }));
    fireCanvasPointer(canvas, 'pointerdown', 32, 32);
    fireCanvasPointer(canvas, 'pointerup', 32, 32);

    // Switch layer to decor
    fireEvent.click(screen.getByRole('button', { name: 'decor' }));
    expect(screen.getByRole('button', { name: 'decor' }).getAttribute('aria-pressed')).toBe('true');

    // Switch to Place tool and place a bench prop
    fireEvent.click(screen.getByText('Wooden Bench'));
    fireEvent.click(screen.getByRole('button', { name: 'Place' }));
    fireCanvasPointer(canvas, 'pointerdown', 64, 64);
    fireCanvasPointer(canvas, 'pointerup', 64, 64);

    expect(screen.getByText(/Props: 1/)).toBeDefined();
    const xInput = screen.getByLabelText('Selected prop X') as HTMLInputElement;
    expect(xInput.value).toBe('64');

    // Drag-move prop with pointer on canvas
    fireCanvasPointer(canvas, 'pointerdown', 70, 70);
    fireCanvasPointer(canvas, 'pointermove', 134, 102);
    fireCanvasPointer(canvas, 'pointerup', 134, 102);
    expect((screen.getByLabelText('Selected prop X') as HTMLInputElement).value).toBe('128');
    expect((screen.getByLabelText('Selected prop Y') as HTMLInputElement).value).toBe('96');

    // Undo move -> back to 64
    fireEvent.click(undoBtn);
    expect((screen.getByLabelText('Selected prop X') as HTMLInputElement).value).toBe('64');
    expect(redoBtn.disabled).toBe(false);

    // Redo move -> back to 128
    fireEvent.click(redoBtn);
    expect((screen.getByLabelText('Selected prop X') as HTMLInputElement).value).toBe('128');

    // Delete prop via Delete Prop button
    fireEvent.click(screen.getByRole('button', { name: 'Delete Prop' }));
    expect(screen.getByText(/Props: 0/)).toBeDefined();

    // Undo delete -> prop returns
    fireEvent.click(undoBtn);
    expect(screen.getByText(/Props: 1/)).toBeDefined();
  });

  it('opens existing maps including starter.tmj and saves to public/assets/maps/<id>.tmj via the save API', async () => {
    const catalog = makeTestCatalog();
    const starterSample: TiledMapJson = {
      width: 4,
      height: 3,
      tilewidth: 32,
      tileheight: 32,
      layers: [
        { name: 'ground', type: 'tilelayer', data: new Array(12).fill(1) },
        { name: 'decor', type: 'tilelayer', data: new Array(12).fill(0) },
        { name: 'entities', type: 'tilelayer', data: new Array(12).fill(0) },
        { name: 'canopy', type: 'tilelayer', data: new Array(12).fill(0) },
        { name: 'collision', type: 'tilelayer', data: new Array(12).fill(0) },
        { name: 'objects', type: 'objectgroup', objects: [] },
      ],
    };

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/__studio/maps') {
        return {
          ok: true,
          json: async () => ({ ok: true, maps: ['cabin', 'starter'] }),
        } as Response;
      }
      if (url === '/assets/maps/starter.tmj') {
        return {
          ok: true,
          json: async () => starterSample,
        } as Response;
      }
      if (url === '/__studio/save') {
        return {
          ok: true,
          json: async () => ({ ok: true, path: 'maps/starter_edit.tmj' }),
        } as Response;
      }
      return { ok: false, status: 404 } as Response;
    });

    render(<MapsTab catalogState={makeStaticCatalogState(catalog)} fetchFn={fetchMock} />);

    // Open starter.tmj
    const select = screen.getByLabelText('Open existing map') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'starter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    await waitFor(() => {
      expect(screen.getByText(/Opened maps\/starter\.tmj \(4x3\)/)).toBeDefined();
    });

    // Save under a new id via /__studio/save
    const mapIdInput = screen.getByLabelText('Map ID') as HTMLInputElement;
    fireEvent.change(mapIdInput, { target: { value: 'starter_edit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save .tmj' }));

    await waitFor(() => {
      expect(screen.getByText('Saved maps/starter_edit.tmj')).toBeDefined();
    });

    const saveCall = fetchMock.mock.calls.find(
      ([url]) => url === '/__studio/save'
    );
    expect(saveCall).toBeDefined();
    const init = saveCall![1]!;
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body)) as { path: string; text: string };
    expect(body.path).toBe('maps/starter_edit.tmj');
    const savedTmj = JSON.parse(body.text) as TiledMapJson;
    expect(savedTmj.width).toBe(4);
    expect(savedTmj.height).toBe(3);
    expect(savedTmj.layers.find((l) => l.name === 'ground')?.data).toEqual(
      new Array(12).fill(1)
    );
  });
});

describe('MapsTab TMJ editor', () => {
  afterEach(cleanup);

  it('shows the open map as TMJ and rejects invalid edits', () => {
    const catalogState = {
      catalog: makeTestCatalog(),
      loading: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as UseCatalogResult;
    render(<MapsTab catalogState={catalogState} fetchFn={vi.fn(() => new Promise<Response>(() => {}))} />);

    fireEvent.click(screen.getByRole('button', { name: 'Edit TMJ' }));
    const area = screen.getByLabelText('TMJ source') as HTMLTextAreaElement;
    expect(JSON.parse(area.value).type).toBe('map');

    fireEvent.change(area, { target: { value: '{' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByText(/Invalid JSON/)).toBeTruthy();
  });
});
