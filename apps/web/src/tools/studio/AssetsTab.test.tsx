/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ART_PALETTE, validateAssetDef, type AssetDef, type CatalogIndex } from '@lofi/shared';
import { AssetsTab, type AssetsTabProps } from './AssetsTab';
import { useCatalog, type HotChannelLike } from './useCatalog';
import {
  ALLOWED_PALETTE_HEXES,
  encodeRgbaToPngBytes,
  paintAssetPixel,
  parsePngDimensions,
} from './assetFormModel';

function makeCatalog(extraAssets: AssetDef[] = []): CatalogIndex {
  return {
    schemaVersion: 1,
    assets: [
      {
        schemaVersion: 1,
        id: 'grass_0',
        name: 'Grass',
        category: 'terrain_tile',
        gid: 1,
        visual: { kind: 'procedural', generator: 'proc:grass_0' },
        size: { w: 32, h: 32 },
        baseY: 32,
      },
      {
        schemaVersion: 1,
        id: 'campfire',
        name: 'Campfire',
        category: 'prop',
        gid: 14,
        visual: { kind: 'procedural', generator: 'proc:campfire' },
        size: { w: 32, h: 60 },
        baseY: 60,
        collision: { x: 0, y: 28, w: 32, h: 32 },
      },
      ...extraAssets,
    ],
    biomes: [
      {
        id: 'forest',
        name: 'Whispering Forest',
        ambience: { forest: 0.8, campfire: 0.4, rain: 0.2, pub: 0, rainFilterCutoff: 1200 },
        atmospherePreset: 'forest_day',
        unlocks: ['campfire'],
      },
    ],
    achievements: [],
    diagnostics: [],
  };
}

const fakeHot: HotChannelLike = {
  on: () => {},
  off: () => {},
};

const AssetsTabHarness: React.FC<{ fetchFn: typeof fetch; decodeImageFn?: AssetsTabProps['decodeImageFn'] }> = ({
  fetchFn,
  decodeImageFn,
}) => {
  const catalogState = useCatalog({ hot: fakeHot, fetchFn });
  return <AssetsTab catalogState={catalogState} fetchFn={fetchFn} decodeImageFn={decodeImageFn} />;
};

describe('AssetsTab', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    if (typeof globalThis.PointerEvent === 'undefined') {
      vi.stubGlobal('PointerEvent', MouseEvent);
    }
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Acceptance criterion:
  // "Editing `baseY` and saving posts a valid asset JSON to the save API (mock fetch)."
  it('edits baseY (via pointer drag and input) and posts valid asset JSON to /__studio/save', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      if (input === '/__studio/save') {
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ ok: false }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);

    // Select Campfire from palette
    await waitFor(() => {
      expect(screen.getByText('Campfire')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Campfire'));

    // Procedural asset shows generator read-only
    const generatorInput = screen.getByLabelText('Generator (read-only)') as HTMLInputElement;
    expect(generatorInput.readOnly).toBe(true);
    expect(generatorInput.value).toBe('proc:campfire');

    // Drag the baseY anchor marker up by 20px at default 4x zoom (-5 asset pixels)
    const marker = screen.getByTestId('basey-marker');
    fireEvent.pointerDown(marker, { clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(marker, { clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(marker, { clientY: 180, pointerId: 1 });

    const baseYInput = screen.getByLabelText('baseY') as HTMLInputElement;
    expect(baseYInput.value).toBe('55');

    // Also refine via numeric input
    fireEvent.change(baseYInput, { target: { value: '52' } });
    expect(baseYInput.value).toBe('52');

    // Save
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      const saveCalls = fetchMock.mock.calls.filter(([url]) => url === '/__studio/save');
      expect(saveCalls).toHaveLength(1);
    });

    const saveCall = fetchMock.mock.calls.find(([url]) => url === '/__studio/save')!;
    const payload = JSON.parse(String(saveCall[1]?.body)) as { path: string; text: string };
    expect(payload.path).toBe('defs/prop/campfire/asset.json');

    const parsed = JSON.parse(payload.text) as AssetDef;
    const validated = validateAssetDef(parsed);
    expect(validated.ok).toBe(true);
    expect(parsed.baseY).toBe(52);
  });

  // Acceptance criterion:
  // "Invalid form (bad slug, missing name) blocks save with a message."
  it('blocks save with an inline error message for bad slug or missing name', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Campfire')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Campfire'));

    // Bad slug
    const idInput = screen.getByLabelText('ID') as HTMLInputElement;
    fireEvent.change(idInput, { target: { value: 'Not A Valid Slug!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    const slugAlert = await screen.findByRole('alert');
    expect(slugAlert.textContent).toMatch(/slug/i);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/__studio/save')).toHaveLength(0);

    // Fix slug, clear name
    fireEvent.change(idInput, { target: { value: 'valid_campfire' } });
    const nameInput = screen.getByLabelText('Name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    const nameAlert = await screen.findByRole('alert');
    expect(nameAlert.textContent).toMatch(/name/i);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/__studio/save')).toHaveLength(0);
  });

  // Acceptance criterion:
  // "Creating a png asset posts both the JSON and the PNG."
  it('creates a new png asset, paints on grid, and posts both PNG and JSON to /__studio/save', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      if (input === '/__studio/save') {
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ ok: false }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Grass')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New Asset' }));

    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'cozy_lantern' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Cozy Lantern' } });

    // Paint a pixel using a palette color
    const swatchBtn = screen.getByRole('button', {
      name: /Color light\.inner #ffc45c/i,
    });
    fireEvent.click(swatchBtn);

    const paintCanvas = screen.getByLabelText('Asset pixel paint canvas');
    fireEvent.pointerDown(paintCanvas, { clientX: 16, clientY: 16, pointerId: 1 });
    fireEvent.pointerUp(paintCanvas, { clientX: 16, clientY: 16, pointerId: 1 });

    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      const saveCalls = fetchMock.mock.calls.filter(([url]) => url === '/__studio/save');
      expect(saveCalls).toHaveLength(2);
    });

    const saveBodies = fetchMock.mock.calls
      .filter(([url]) => url === '/__studio/save')
      .map(([, init]) => JSON.parse(String(init?.body)) as { path: string; text?: string; base64?: string });

    const pngSave = saveBodies.find((b) => b.path.endsWith('.png'));
    const jsonSave = saveBodies.find((b) => b.path.endsWith('asset.json'));

    expect(pngSave).toBeDefined();
    expect(pngSave!.path).toBe('defs/prop/cozy_lantern/cozy_lantern.png');
    expect(typeof pngSave!.base64).toBe('string');
    const decodedBytes = new Uint8Array(Buffer.from(pngSave!.base64!, 'base64'));
    expect(parsePngDimensions(decodedBytes)).toEqual({ width: 32, height: 32 });
    // Painted at (16, 16) with default paintZoom=8 -> pixel (2, 2) with #ffc45c
    const expectedPaint = paintAssetPixel(
      new Uint8ClampedArray(32 * 32 * 4),
      32,
      32,
      2,
      2,
      ART_PALETTE.light.inner
    );
    expect(decodedBytes).toEqual(encodeRgbaToPngBytes(32, 32, expectedPaint.rgba));

    expect(jsonSave).toBeDefined();
    expect(jsonSave!.path).toBe('defs/prop/cozy_lantern/asset.json');
    const savedDef = JSON.parse(jsonSave!.text!) as AssetDef;
    expect(validateAssetDef(savedDef).ok).toBe(true);
    expect(savedDef.visual).toEqual({
      kind: 'png',
      src: '/assets/defs/prop/cozy_lantern/cozy_lantern.png',
      frameW: 32,
      frameH: 32,
    });
  });

  // Acceptance criterion:
  // "Paint tool only allows palette colors."
  it('renders only ART_PALETTE swatches with no free color picker', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async () => ({
      ok: true,
      status: 200,
      json: async () => catalog,
    }) as Response);

    const { container } = render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Grass')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New Asset' }));

    // Ensure no free <input type="color"> exists
    expect(container.querySelector('input[type="color"]')).toBeNull();

    const paletteGroup = screen.getByRole('group', { name: 'Asset paint palette' });
    const buttons = Array.from(paletteGroup.querySelectorAll('button'));
    expect(buttons.length).toBe(ALLOWED_PALETTE_HEXES.size);
    for (const btn of buttons) {
      const color = btn.getAttribute('data-color');
      expect(color).toBeTruthy();
      expect(ALLOWED_PALETTE_HEXES.has(color!)).toBe(true);
    }
    expect(
      buttons.some((b) => b.getAttribute('data-color') === ART_PALETTE.swatch.rust)
    ).toBe(true);
  });

  it('turns an uploaded image into a pixels asset and saves it', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      new Response(JSON.stringify(url === '/__studio/save' ? { ok: true } : catalog), { status: 200 })
    );
    // one wood-coloured pixel
    const decode = async () => ({ width: 1, height: 1, data: new Uint8ClampedArray([0x69, 0x49, 0x36, 255]) });
    render(<AssetsTabHarness fetchFn={fetchMock as unknown as typeof fetch} decodeImageFn={decode} />);
    await waitFor(() => expect(screen.getByText('Grass')).toBeDefined());

    fireEvent.click(screen.getByRole('button', { name: '+ New Asset' }));
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'stump' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Stump' } });
    fireEvent.change(screen.getByLabelText('Upload image to pixelate'), {
      target: { files: [new File(['x'], 'stump.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(screen.getByLabelText('Pixelated width')).toBeDefined());
    fireEvent.change(screen.getByLabelText('Pixelated width'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Pixelated height'), { target: { value: '2' } });
    // a single colour would otherwise be taken for the background
    fireEvent.click(screen.getByLabelText('Remove background'));
    fireEvent.click(screen.getByRole('button', { name: 'Use these pixels' }));

    expect(screen.getByLabelText('Pixel editor canvas')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url === '/__studio/save')).toBe(true));
    const saved = fetchMock.mock.calls.find(([url]) => url === '/__studio/save')!;
    const def = JSON.parse(JSON.parse(String(saved[1]?.body)).text) as AssetDef;
    expect(def.visual).toEqual({ kind: 'pixels', colors: { a: 'wood.mid' }, rows: ['..', 'a.'] });
    expect(def.size).toEqual({ w: 2, h: 2 });
    expect(def.baseY).toBe(2);
  });

  it('imports a PNG file, updates dimensions, and deletes PNG + JSON on Delete', async () => {
    const existingPngAsset: AssetDef = {
      schemaVersion: 1,
      id: 'tea_pot',
      name: 'Tea Pot',
      category: 'decor',
      visual: {
        kind: 'png',
        src: '/assets/defs/decor/tea_pot/tea_pot.png',
        frameW: 16,
        frameH: 16,
      },
      size: { w: 16, h: 16 },
      baseY: 16,
    };
    const catalog = makeCatalog([existingPngAsset]);
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Tea Pot')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Tea Pot'));

    // Import a 24x24 PNG
    const pngBytes = encodeRgbaToPngBytes(24, 24, new Uint8ClampedArray(24 * 24 * 4));
    const pngAb = pngBytes.buffer.slice(
      pngBytes.byteOffset,
      pngBytes.byteOffset + pngBytes.byteLength
    ) as ArrayBuffer;
    const file = new File([pngAb], 'tea_pot_new.png', { type: 'image/png' });
    // Ensure arrayBuffer is present in jsdom
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => pngAb,
    });

    const fileInput = screen.getByLabelText('Import PNG') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect((screen.getByLabelText('Frame W') as HTMLInputElement).value).toBe('24');
      expect((screen.getByLabelText('Frame H') as HTMLInputElement).value).toBe('24');
    });

    // Delete asset -> deletes both asset.json and tea_pot.png
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      const deleteCalls = fetchMock.mock.calls.filter(([url]) => url === '/__studio/delete');
      expect(deleteCalls).toHaveLength(2);
    });

    const deletePaths = fetchMock.mock.calls
      .filter(([url]) => url === '/__studio/delete')
      .map(([, init]) => (JSON.parse(String(init?.body)) as { path: string }).path);
    expect(deletePaths).toEqual([
      'defs/decor/tea_pot/asset.json',
      'defs/decor/tea_pot/tea_pot.png',
    ]);
  });

  it('duplicates an asset and saves collision, interaction, emitter, and tag fields', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Campfire')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Campfire'));

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect((screen.getByLabelText('ID') as HTMLInputElement).value).toBe('campfire_copy');
    expect((screen.getByLabelText('GID') as HTMLInputElement).value).toBe('');

    // Enable interaction, emitter, and tags
    fireEvent.click(screen.getByLabelText('Toggleable'));
    fireEvent.click(screen.getByLabelText('Enable spatial audio emitter'));
    fireEvent.change(screen.getByLabelText('Biome Unlock ID'), { target: { value: 'forest' } });
    fireEvent.click(screen.getByLabelText('Cabin placeable'));

    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      const saveCalls = fetchMock.mock.calls.filter(([url]) => url === '/__studio/save');
      expect(saveCalls).toHaveLength(1);
    });

    const payload = JSON.parse(
      String(fetchMock.mock.calls.find(([url]) => url === '/__studio/save')![1]?.body)
    ) as { path: string; text: string };
    expect(payload.path).toBe('defs/prop/campfire_copy/asset.json');
    const saved = JSON.parse(payload.text) as AssetDef;
    expect(validateAssetDef(saved).ok).toBe(true);
    expect(saved.interaction).toEqual({ toggleable: true });
    expect(saved.emitter?.kind).toBe('loop');
    expect(saved.biomeUnlockId).toBe('forest');
    expect(saved.cabinPlaceable).toBe(true);
  });

  it('renaming an existing PNG asset posts the PNG to the new path before deleting the old one', async () => {
    const existingPngAsset: AssetDef = {
      schemaVersion: 1,
      id: 'tea_pot',
      name: 'Tea Pot',
      category: 'decor',
      visual: {
        kind: 'png',
        src: '/assets/defs/decor/tea_pot/tea_pot.png',
        frameW: 16,
        frameH: 16,
      },
      size: { w: 16, h: 16 },
      baseY: 16,
    };
    const catalog = makeCatalog([existingPngAsset]);
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Tea Pot')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Tea Pot'));

    // Rename id without touching pixels -> PNG must still be written to new path before old PNG is deleted
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'tea_kettle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      const mutationCalls = fetchMock.mock.calls.filter(
        ([url]) => url === '/__studio/save' || url === '/__studio/delete'
      );
      expect(mutationCalls).toHaveLength(4);
    });

    const mutationLog = fetchMock.mock.calls
      .filter(([url]) => url === '/__studio/save' || url === '/__studio/delete')
      .map(([url, init]) => ({
        url,
        body: JSON.parse(String(init?.body)) as { path: string; base64?: string; text?: string },
      }));

    expect(mutationLog.map((m) => [m.url, m.body.path])).toEqual([
      ['/__studio/save', 'defs/decor/tea_kettle/tea_kettle.png'],
      ['/__studio/save', 'defs/decor/tea_kettle/asset.json'],
      ['/__studio/delete', 'defs/decor/tea_pot/asset.json'],
      ['/__studio/delete', 'defs/decor/tea_pot/tea_pot.png'],
    ]);
    expect(typeof mutationLog[0].body.base64).toBe('string');
    const writtenPngBytes = new Uint8Array(Buffer.from(mutationLog[0].body.base64!, 'base64'));
    expect(parsePngDimensions(writtenPngBytes)).toEqual({ width: 16, height: 16 });
  });

  it('blocks saving when a new draft, duplicate, or rename collides with an existing catalog ID', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Campfire')).toBeDefined();
    });

    // 1. New draft taking existing ID "campfire"
    fireEvent.click(screen.getByRole('button', { name: '+ New Asset' }));
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'campfire' } });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Duplicate Fire' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    const newDraftAlert = await screen.findByRole('alert');
    expect(newDraftAlert.textContent).toMatch(/already exists/i);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/__studio/save')).toHaveLength(0);

    // 2. Renaming existing asset "Campfire" to "grass_0"
    fireEvent.click(screen.getByText('Campfire'));
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'grass_0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    const renameAlert = await screen.findByRole('alert');
    expect(renameAlert.textContent).toMatch(/already exists/i);
    expect(fetchMock.mock.calls.filter(([url]) => url === '/__studio/save')).toHaveLength(0);

    // 3. Recategorizing existing asset "Campfire" without changing its ID is allowed
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'campfire' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'decor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => url === '/__studio/save')).toHaveLength(1);
    });
  });

  it('surfaces a status warning when rename cleanup fails with a non-404 error', async () => {
    const catalog = makeCatalog();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      if (input === '/assets/catalog.json') {
        return { ok: true, status: 200, json: async () => catalog } as Response;
      }
      if (input === '/__studio/delete') {
        return { ok: false, status: 500, json: async () => ({ error: 'EACCES' }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });

    render(<AssetsTabHarness fetchFn={fetchMock} />);
    await waitFor(() => {
      expect(screen.getByText('Campfire')).toBeDefined();
    });
    fireEvent.click(screen.getByText('Campfire'));
    fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'campfire_v2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/Cleanup warning/i);
    expect(status.textContent).toMatch(/EACCES/);
  });

  it('edits a separate collision box for each tree type', async () => {
    const trunk: AssetDef = {
      schemaVersion: 1,
      id: 'tree_trunk',
      name: 'Tree Trunk',
      category: 'tree',
      visual: {
        kind: 'pixels',
        behavior: 'proc:tree_trunk',
        colors: {},
        sets: { 'tree:oak:0:trunk': ['....'], 'tree:pine:0:trunk': ['....'] },
      },
      size: { w: 32, h: 32 },
      baseY: 32,
      variants: { oak: { collision: { x: 1, y: 0, w: 2, h: 1 } } },
    };
    const catalog = { ...makeCatalog(), assets: [trunk] };
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(catalog))) as unknown as typeof fetch;
    render(<AssetsTabHarness fetchFn={fetchFn} />);

    const picture = await screen.findByLabelText('Preview picture');
    expect((screen.getByLabelText('Col X') as HTMLInputElement).value).toBe('1');

    fireEvent.change(picture, { target: { value: '1' } });
    expect(screen.queryByLabelText('Col X')).toBeNull();
    fireEvent.click(screen.getByLabelText('Enable collision box'));
    fireEvent.change(screen.getByLabelText('Col X'), { target: { value: '3' } });

    fireEvent.change(picture, { target: { value: '0' } });
    expect((screen.getByLabelText('Col X') as HTMLInputElement).value).toBe('1');
    fireEvent.change(picture, { target: { value: '1' } });
    expect((screen.getByLabelText('Col X') as HTMLInputElement).value).toBe('3');
  });

  it('draws on a pixels asset, undoes, and saves the edited picture', async () => {
    const dot: AssetDef = {
      schemaVersion: 1,
      id: 'dot',
      name: 'Dot',
      category: 'prop',
      visual: { kind: 'pixels', colors: { a: 'wood.mid' }, rows: ['a.', '..'] },
      size: { w: 2, h: 2 },
      baseY: 2,
    };
    const posted: AssetDef[] = [];
    const fetchFn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('/__studio/save')) {
        const body = JSON.parse(String(init?.body));
        posted.push(JSON.parse(body.text));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify(makeCatalog([dot])), { status: 200 });
    }) as unknown as typeof fetch;
    render(<AssetsTabHarness fetchFn={fetchFn} />);

    fireEvent.click(await screen.findByText('Dot'));
    const canvas = screen.getByLabelText('Pixel editor canvas');
    const zoom = Number((screen.getByLabelText('Editor zoom') as HTMLSelectElement).value);
    const tap = (x: number, y: number) => {
      fireEvent.pointerDown(canvas, { clientX: x * zoom + 1, clientY: y * zoom + 1 });
      fireEvent.pointerUp(canvas);
    };
    fireEvent.click(screen.getByLabelText('Paint water.mid'));
    tap(1, 0);
    tap(1, 1);
    fireEvent.click(screen.getByText('Undo'));
    fireEvent.click(screen.getByText('Save Asset'));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.visual).toEqual({ kind: 'pixels', colors: { a: 'wood.mid', b: 'water.mid' }, rows: ['ab', '..'] });
  });
});
