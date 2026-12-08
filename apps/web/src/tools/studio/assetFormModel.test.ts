import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ART_PALETTE, type AssetDef } from '@lofi/shared';
import { readCatalogInputFiles } from '../../../scripts/gen-catalog';
import { buildCatalog } from '../../engine/assets/catalogBuilder';
import { readPixelHex } from '../spriteStudio/spriteSheetModel';
import {
  ASSET_PALETTE_SWATCHES,
  assetJsonRelPath,
  assetPngRelPath,
  createEmptyAssetForm,
  defToForm,
  deleteAssetFromStudio,
  duplicateAssetForm,
  encodeRgbaToPngBase64,
  encodeRgbaToPngBytes,
  formToDef,
  formatAssetInventory,
  groupAssetsByCategory,
  hasAssetIdConflict,
  isAllowedPaletteColor,
  paintAssetPixel,
  parsePngDimensions,
  renderProceduralPreview,
  resizeRgbaBuffer,
  saveAssetToStudio,
  validateAssetForm,
  lookOfPicture,
} from './assetFormModel';

const ASSETS_DIR = resolve(__dirname, '../../../public/assets');

describe('assetFormModel', () => {
  // Acceptance criterion:
  // "Pure form-model functions (formToDef/defToForm) round-trip and are unit-tested."
  it('round-trips procedural and full-featured PNG AssetDefs via defToForm and formToDef', () => {
    const proceduralDef: AssetDef = {
      schemaVersion: 1,
      id: 'campfire',
      name: 'Campfire',
      category: 'prop',
      gid: 14,
      visual: { kind: 'procedural', generator: 'proc:campfire' },
      size: { w: 32, h: 60 },
      baseY: 60,
      collision: { x: 0, y: 28, w: 32, h: 32 },
    };

    expect(formToDef(defToForm(proceduralDef))).toEqual(proceduralDef);
    expect(validateAssetForm(defToForm(proceduralDef))).toEqual({
      ok: true,
      value: proceduralDef,
      warnings: [],
    });

    const pngDef: AssetDef = {
      schemaVersion: 1,
      id: 'lantern_post',
      name: 'Lantern Post',
      category: 'prop',
      visual: {
        kind: 'png',
        src: '/assets/defs/prop/lantern_post/lantern_post.png',
        frames: 4,
        frameW: 32,
        frameH: 48,
      },
      baseY: 44,
      size: { w: 32, h: 48 },
      gid: 42,
      collision: { x: 8, y: 34, w: 16, h: 12 },
      interaction: { sittable: true, toggleable: true },
      emitter: {
        kind: 'crackle',
        radius: 180,
        falloff: 1.5,
        volume: 0.65,
        pan: 0.5,
        variation: { offset: 0.2, pitch: 0.05 },
        src: '/assets/audio/lantern.ogg',
      },
      biomeUnlockId: 'forest',
      cabinPlaceable: true,
    };

    expect(formToDef(defToForm(pngDef))).toEqual(pngDef);
    expect(validateAssetForm(defToForm(pngDef))).toEqual({
      ok: true,
      value: pngDef,
      warnings: [],
    });
  });

  it('round-trips every migrated AssetDef in public/assets/defs without changes', () => {
    const catalog = buildCatalog(readCatalogInputFiles(ASSETS_DIR));
    expect(catalog.assets.length).toBeGreaterThan(0);

    for (const asset of catalog.assets) {
      const roundTripped = formToDef(defToForm(asset));
      expect(roundTripped).toEqual(asset);
      const validated = validateAssetForm(defToForm(asset));
      expect(validated.ok).toBe(true);
    }
  });

  // Acceptance criterion:
  // "Invalid form (bad slug, missing name) blocks save with a message."
  it('validates invalid forms (bad slug, missing name, invalid numbers) with inline error messages', () => {
    const badSlug = createEmptyAssetForm('Bad Slug!', 'prop');
    badSlug.name = 'Valid Name';
    const slugResult = validateAssetForm(badSlug);
    expect(slugResult.ok).toBe(false);
    if (!slugResult.ok) {
      expect(slugResult.error).toContain('"id"');
    }

    const missingName = createEmptyAssetForm('valid_slug', 'prop');
    missingName.name = '   ';
    const nameResult = validateAssetForm(missingName);
    expect(nameResult.ok).toBe(false);
    if (!nameResult.ok) {
      expect(nameResult.error).toContain('"name"');
    }

    const badBaseY = createEmptyAssetForm('valid_slug', 'prop');
    badBaseY.name = 'Valid';
    badBaseY.baseY = '-4';
    const baseYResult = validateAssetForm(badBaseY);
    expect(baseYResult.ok).toBe(false);
    if (!baseYResult.ok) {
      expect(baseYResult.error).toContain('baseY');
    }
  });

  // Acceptance criterion:
  // "Paint tool only allows palette colors."
  it('paintAssetPixel only allows colors from @lofi/shared ART_PALETTE', () => {
    const allPaletteHexes = Array.from(
      new Set(
        Object.values(ART_PALETTE).flatMap((ramp) =>
          Object.values(ramp as Record<string, string>).map((h) => h.toLowerCase())
        )
      )
    );
    expect(ASSET_PALETTE_SWATCHES.length).toBe(allPaletteHexes.length);
    for (const hex of allPaletteHexes) {
      expect(isAllowedPaletteColor(hex)).toBe(true);
    }

    expect(isAllowedPaletteColor('#123456')).toBe(false);
    expect(isAllowedPaletteColor('#ff00ff')).toBe(false);

    const buf = new Uint8ClampedArray(32 * 32 * 4);
    const validPaint = paintAssetPixel(buf, 32, 32, 4, 5, ART_PALETTE.light.inner.toUpperCase());
    expect(validPaint.ok).toBe(true);
    expect(readPixelHex(validPaint.rgba, 4, 5, 32, 32)).toBe('#ffc45c');
    expect(readPixelHex(buf, 4, 5, 32, 32)).toBeNull();

    const rejected = paintAssetPixel(validPaint.rgba, 32, 32, 1, 1, '#123456');
    expect(rejected.ok).toBe(false);
    expect(readPixelHex(rejected.rgba, 1, 1, 32, 32)).toBeNull();

    const erased = paintAssetPixel(validPaint.rgba, 32, 32, 4, 5, null);
    expect(erased.ok).toBe(true);
    expect(readPixelHex(erased.rgba, 4, 5, 32, 32)).toBeNull();
  });

  it('encodes valid PNG bytes and reads back IHDR dimensions', () => {
    const rgba = new Uint8ClampedArray(16 * 24 * 4);
    const painted = paintAssetPixel(rgba, 16, 24, 0, 0, ART_PALETTE.grass.mid);
    const pngBytes = encodeRgbaToPngBytes(16, 24, painted.rgba);
    expect(parsePngDimensions(pngBytes)).toEqual({ width: 16, height: 24 });
    expect(parsePngDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();

    const base64 = encodeRgbaToPngBase64(16, 24, painted.rgba);
    expect(base64.length).toBeGreaterThan(20);
  });

  it('renders procedural previews and resizes RGBA buffers cleanly', () => {
    const campfire = renderProceduralPreview('proc:campfire');
    expect(campfire).not.toBeNull();
    expect(campfire!.width).toBe(32);
    expect(campfire!.height).toBe(60);
    expect(campfire!.rgba.length).toBe(32 * 60 * 4);

    const unknown = renderProceduralPreview('proc:does_not_exist');
    expect(unknown).toBeNull();

    const small = new Uint8ClampedArray(2 * 2 * 4);
    small[0] = 255;
    small[3] = 255;
    const bigger = resizeRgbaBuffer(small, 2, 2, 4, 4);
    expect(bigger.length).toBe(4 * 4 * 4);
    expect(bigger[0]).toBe(255);
    expect(bigger[3]).toBe(255);
  });

  it('duplicates forms with unique IDs, clears gid, and groups assets by category', () => {
    const existing = new Set(['bench', 'bench_copy']);
    const bench: AssetDef = {
      schemaVersion: 1,
      id: 'bench',
      name: 'Wooden Bench',
      category: 'seat',
      gid: 13,
      visual: { kind: 'procedural', generator: 'proc:bench' },
      baseY: 22,
      size: { w: 32, h: 32 },
      interaction: { sittable: true },
    };

    const dup = duplicateAssetForm(bench, existing);
    expect(dup.id).toBe('bench_copy_2');
    expect(dup.name).toBe('Wooden Bench Copy');
    expect(dup.gid).toBe('');

    const grouped = groupAssetsByCategory([bench]);
    expect(grouped).toEqual([{ category: 'seat', assets: [bench] }]);
  });

  it('posts JSON and PNG to /__studio/save and deletes both via /__studio/delete', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    } as Response);

    const pngDef: AssetDef = {
      schemaVersion: 1,
      id: 'tea_cup',
      name: 'Tea Cup',
      category: 'decor',
      visual: {
        kind: 'png',
        src: '/assets/defs/decor/tea_cup/tea_cup.png',
        frameW: 16,
        frameH: 16,
      },
      baseY: 16,
      size: { w: 16, h: 16 },
    };

    const saveRes = await saveAssetToStudio({
      def: pngDef,
      pngBase64: 'AQID',
      fetchFn: fetchMock,
    });
    expect(saveRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/__studio/save');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      path: assetPngRelPath('decor', 'tea_cup', pngDef.visual.kind === 'png' ? pngDef.visual.src : undefined),
      base64: 'AQID',
    });
    expect(fetchMock.mock.calls[1][0]).toBe('/__studio/save');
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      path: assetJsonRelPath('decor', 'tea_cup'),
      text: `${JSON.stringify(pngDef, null, 2)}\n`,
    });

    fetchMock.mockClear();
    const deleteRes = await deleteAssetFromStudio(pngDef, fetchMock);
    expect(deleteRes).toEqual({
      ok: true,
      deletedPaths: [
        'defs/decor/tea_cup/asset.json',
        'defs/decor/tea_cup/tea_cup.png',
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe('/__studio/delete');
    expect(fetchMock.mock.calls[1][0]).toBe('/__studio/delete');
  });

  it('detects asset ID conflicts for new drafts and renames while allowing same-ID recategorization', () => {
    const existing = new Set(['grass_0', 'campfire']);
    expect(hasAssetIdConflict('campfire', existing, null)).toBe(true);
    expect(hasAssetIdConflict('new_lamp', existing, null)).toBe(false);
    expect(hasAssetIdConflict('grass_0', existing, 'campfire')).toBe(true);
    expect(hasAssetIdConflict('campfire', existing, 'campfire')).toBe(false);
  });

  it('skips deleting the old PNG on rename if no new PNG was written, and surfaces cleanup warnings', async () => {
    const oldPngDef: AssetDef = {
      schemaVersion: 1,
      id: 'tea_cup',
      name: 'Tea Cup',
      category: 'decor',
      visual: {
        kind: 'png',
        src: '/assets/defs/decor/tea_cup/tea_cup.png',
        frameW: 16,
        frameH: 16,
      },
      baseY: 16,
      size: { w: 16, h: 16 },
    };
    const renamedDef: AssetDef = {
      ...oldPngDef,
      id: 'tea_mug',
      visual: {
        kind: 'png',
        src: '/assets/defs/decor/tea_mug/tea_mug.png',
        frameW: 16,
        frameH: 16,
      },
    };

    // Case 1: without pngBase64, old PNG must NOT be deleted
    const fetchNoPng = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    } as Response);
    const noPngRes = await saveAssetToStudio({
      def: renamedDef,
      originalDef: oldPngDef,
      pngBase64: null,
      fetchFn: fetchNoPng,
    });
    expect(noPngRes.ok).toBe(true);
    const deleteBodiesNoPng = fetchNoPng.mock.calls
      .filter(([url]) => url === '/__studio/delete')
      .map(([, init]) => (JSON.parse(String(init?.body)) as { path: string }).path);
    expect(deleteBodiesNoPng).toEqual(['defs/decor/tea_cup/asset.json']);

    // Case 2: 404 on cleanup is fine (no warning), 500 surfaces warning
    const fetchCleanupErr = vi.fn<typeof fetch>(async (url, init) => {
      if (url === '/__studio/delete') {
        const body = JSON.parse(String(init?.body)) as { path: string };
        if (body.path.endsWith('asset.json')) {
          return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
        }
        return { ok: false, status: 500, json: async () => ({ error: 'Disk locked' }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    });
    const warnRes = await saveAssetToStudio({
      def: renamedDef,
      originalDef: oldPngDef,
      pngBase64: 'AQID',
      fetchFn: fetchCleanupErr,
    });
    expect(warnRes.ok).toBe(true);
    if (warnRes.ok) {
      expect(warnRes.warnings).toHaveLength(1);
      expect(warnRes.warnings[0]).toContain('defs/decor/tea_cup/tea_cup.png');
      expect(warnRes.warnings[0]).toContain('Disk locked');
    }
  });
});

describe('pixel assets in the form', () => {
  it('keeps the drawing through defToForm and formToDef', () => {
    const def = {
      schemaVersion: 1,
      id: 'rock',
      name: 'Rock',
      category: 'prop' as const,
      visual: { kind: 'pixels' as const, colors: { a: 'stone.mid' }, rows: ['a'] },
      baseY: 32,
      size: { w: 32, h: 32 },
    };

    expect(formToDef(defToForm(def))).toEqual(def);
  });
});

describe('formatAssetInventory', () => {
  it('lists each asset with how its art is stored, and the next free GID', () => {
    const base = { schemaVersion: 1, category: 'prop' as const, size: { w: 1, h: 1 }, baseY: 1 };
    const visual = { kind: 'pixels' as const, colors: { a: 'stone.mid' } };
    const list = formatAssetInventory([
      { ...base, id: 'rock', name: 'Rock', gid: 4, visual: { ...visual, rows: ['a'] } },
      {
        ...base,
        id: 'wall',
        name: 'Wall',
        visual: { ...visual, behavior: 'proc:wall', sets: { 'wall:0': ['a'], 'wall:1': ['a'] } },
      },
    ]);

    expect(list).toContain('next free GID is 5');
    expect(list).toContain('| rock | Rock | prop | 4 | 1×1 | still |');
    expect(list).toContain('proc:wall; sets: wall:0 … wall:1 (2)');
  });
});

describe('per-look collision boxes', () => {
  it('round-trips each tree type and finds the type of a picture', () => {
    const def = {
      schemaVersion: 1,
      id: 'tree_trunk',
      name: 'Tree Trunk',
      category: 'tree' as const,
      visual: { kind: 'procedural' as const, generator: 'proc:tree_trunk' },
      baseY: 32,
      size: { w: 32, h: 32 },
      variants: { oak: { collision: { x: 30, y: 87, w: 68, h: 26 } }, pine: { baseY: 30, collision: { x: 0, y: 0, w: 4, h: 4, points: [[0, 0], [4, 0], [0, 4]] as Array<[number, number]> } } },
    };
    const result = validateAssetForm(defToForm(def));
    expect(result.ok && result.value.variants).toEqual(def.variants);
    expect(lookOfPicture('tree:cedar:1:trunk')).toBe('cedar');
    expect(lookOfPicture('tree:cedar:1:canopy:0:0')).toBeNull();
  });

  it('round-trips asset lights through defToForm and formToDef', () => {
    const def: AssetDef = {
      schemaVersion: 1,
      id: 'lantern',
      name: 'Lantern',
      category: 'prop',
      visual: { kind: 'procedural', generator: 'proc:lantern' },
      baseY: 32,
      size: { w: 32, h: 32 },
      castsShadow: true,
      lights: [
        { kind: 'point', x: 16, y: 12, radius: 64, color: '#ffc45c', intensity: 1.2, spillDx: 0, spillDy: 18, flicker: 0.2, shadowWeight: 2.2 },
      ],
    };
    const form = defToForm(def);
    expect(form.lights).toHaveLength(1);
    const out = formToDef(form);
    expect(out.castsShadow).toBe(true);
    expect(out.lights).toEqual(def.lights);
    expect(validateAssetForm(form).ok).toBe(true);
  });
});
