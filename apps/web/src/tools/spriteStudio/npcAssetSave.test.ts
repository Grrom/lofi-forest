import { describe, expect, it } from 'vitest';
import { validateAssetDef, type AssetDef } from '@lofi/shared';
import { renderRows, setPictureOverrides, pictureOverride } from '../../engine/art/pixelArt';
import { buildNpcAssetDef, npcAssetId, npcTextureKey, saveNpcPixels } from './npcAssetSave';
import {
  NPC_POSES,
  NPC_SPECIES,
  renderNpcFrameBuffer,
  rgbaToPixelRowsAndPalette,
  type NpcKind,
} from './spriteSheetModel';

const subjects = (['duck', 'frog', 'bird', 'owl'] as NpcKind[]).flatMap((kind) =>
  (NPC_SPECIES[kind] ?? [null]).map((species) => ({ kind, species: species as string | null }))
);

/** A fake dev server: serves `existing` (or Vite's HTML fallback) and records what is posted. */
function fakeServer(existing: string | null, saveError?: string) {
  const posted: Array<{ path: string; text: string }> = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/__studio/save') {
      if (saveError) return Response.json({ ok: false, error: saveError }, { status: 500 });
      posted.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }
    return existing === null
      ? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
      : new Response(existing, { headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { posted, fetchFn, def: () => JSON.parse(posted.at(-1)!.text) as AssetDef };
}

const solid = (rgb: [number, number, number]) => {
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([...rgb, 255], i);
  return rgba;
};

const drake = { kind: 'duck' as const, species: 'drake', canvasSize: null };
const picture = (def: AssetDef, key: string) => {
  if (def.visual.kind !== 'pixels') throw new Error('not pixels');
  return renderRows(def.visual.sets![key]!, def.visual.colors).data;
};

describe('npcTextureKey', () => {
  // Literal copies of the keys in DuckNpc.ts, BirdNpc.ts, FrogNpc.ts and OwlNpc.ts.
  it.each([
    ['duck', 'hen', 'stand', 'npc:duck:hen:stand'],
    ['bird', 'robin', 'peck', 'npc:bird:robin:peck'],
    ['frog', null, 'sit', 'npc:frog:sit'],
    ['owl', null, 'blink', 'npc:owl:blink'],
  ] as const)('%s %s %s -> %s', (kind, species, pose, key) => {
    expect(npcTextureKey(kind, species, pose)).toBe(key);
  });
});

describe('buildNpcAssetDef', () => {
  it('builds a valid character def keyed by the texture key', () => {
    const def = buildNpcAssetDef('duck', 'drake', [{ pose: 'stand', rows: ['a.'], colors: { a: 'wood.mid' } }]);
    expect(def).toEqual({
      schemaVersion: 1,
      id: 'npc_duck_drake',
      name: 'Duck (drake)',
      category: 'character',
      translucent: false,
      castsShadow: true,
      visual: { kind: 'pixels', behavior: 'proc:npc', colors: { a: 'wood.mid' }, sets: { 'npc:duck:drake:stand': ['a.'] } },
      baseY: 16,
      size: { w: 16, h: 16 },
    });
    expect(validateAssetDef(def).ok).toBe(true);
  });

  it('merges per-pose legends that use the same letter for different colors', () => {
    const def = buildNpcAssetDef('frog', null, [
      { pose: 'sit', rows: ['a'], colors: { a: 'wood.mid' } },
      { pose: 'leap', rows: ['ab'], colors: { a: 'stone.mid', b: 'wood.mid' } },
    ]);
    expect(def.visual).toMatchObject({
      colors: { a: 'wood.mid', b: 'stone.mid' },
      sets: { 'npc:frog:sit': ['a'], 'npc:frog:leap': ['ba'] },
    });
  });
});

describe('saveNpcPixels', () => {
  it.each(subjects)('saves every $kind $species pose losslessly when nothing is edited', async ({ kind, species }) => {
    const server = fakeServer(null);
    const res = await saveNpcPixels({ kind, species, pixelOverrides: {}, canvasSize: null, fetchFn: server.fetchFn });
    expect(res).toEqual({ ok: true, path: `defs/character/${npcAssetId(kind, species)}/asset.json` });
    const def = server.def();
    setPictureOverrides([def]);
    for (const pose of NPC_POSES[kind]) {
      expect(new Uint8ClampedArray(pictureOverride(npcTextureKey(kind, species, pose))!.data)).toEqual(
        renderNpcFrameBuffer(kind, species, pose).rgba
      );
    }
    setPictureOverrides([]);
  });

  it('saves the edited pixels for an edited pose', async () => {
    const server = fakeServer(null);
    const key = 'npc:duck:drake:stand';
    await saveNpcPixels({ ...drake, pixelOverrides: { [key]: solid([0, 0, 0]) }, fetchFn: server.fetchFn });
    const rgba = solid([0, 0, 0]);
    const { rows, colors } = rgbaToPixelRowsAndPalette(rgba, 16, 16);
    expect(picture(server.def(), key)).toEqual(renderRows(rows, colors).data);
  });

  it('keeps poses from an earlier save that were not edited this session', async () => {
    const first = fakeServer(null);
    await saveNpcPixels({ ...drake, pixelOverrides: { 'npc:duck:drake:stand': solid([0, 0, 0]) }, fetchFn: first.fetchFn });
    const second = fakeServer(first.posted[0]!.text);
    await saveNpcPixels({ ...drake, pixelOverrides: { 'npc:duck:drake:swim': solid([255, 255, 255]) }, fetchFn: second.fetchFn });
    expect(picture(second.def(), 'npc:duck:drake:stand')).toEqual(picture(first.def(), 'npc:duck:drake:stand'));
    expect(picture(second.def(), 'npc:duck:drake:swim')).not.toEqual(picture(first.def(), 'npc:duck:drake:swim'));
  });

  it.each(['{ nope', '{}'])('refuses to overwrite a file it cannot read: %s', async (text) => {
    const server = fakeServer(text);
    const res = await saveNpcPixels({ ...drake, pixelOverrides: {}, fetchFn: server.fetchFn });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('nothing was saved') });
    expect(server.posted).toEqual([]);
  });

  it('saves every pose at a taller canvas size, bottom-aligned', async () => {
    const server = fakeServer(null);
    const edited = new Uint8ClampedArray(16 * 19 * 4);
    edited.set([0, 0, 0, 255], 0); // one pixel in the new top row
    const key = 'npc:duck:drake:stand';
    const res = await saveNpcPixels({ ...drake, canvasSize: { w: 16, h: 19 }, pixelOverrides: { [key]: edited }, fetchFn: server.fetchFn });
    expect(res.ok).toBe(true);
    const def = server.def();
    expect(def).toMatchObject({ baseY: 19, size: { w: 16, h: 19 } });
    if (def.visual.kind !== 'pixels') throw new Error('not pixels');
    for (const rows of Object.values(def.visual.sets!)) expect(rows).toHaveLength(19);
    expect(def.visual.sets![key]![0]![0]).not.toBe('.');
    const native = renderNpcFrameBuffer('duck', 'drake', 'swim').rgba;
    const swim = new Uint8ClampedArray(picture(def, 'npc:duck:drake:swim'));
    expect(swim.slice(0, 16 * 3 * 4).every((v) => v === 0)).toBe(true);
    expect(swim.slice(16 * 3 * 4)).toEqual(native);
  });

  it('keeps an earlier save\'s size when saving again without resizing', async () => {
    const first = fakeServer(null);
    await saveNpcPixels({ ...drake, canvasSize: { w: 16, h: 19 }, pixelOverrides: {}, fetchFn: first.fetchFn });
    const second = fakeServer(first.posted[0]!.text);
    await saveNpcPixels({ ...drake, pixelOverrides: { 'npc:duck:drake:swim': solid([0, 0, 0]) }, fetchFn: second.fetchFn });
    expect(second.def().size).toEqual({ w: 16, h: 19 });
    expect(picture(second.def(), 'npc:duck:drake:stand')).toEqual(picture(first.def(), 'npc:duck:drake:stand'));
  });

  it('resizes an earlier save\'s poses when the canvas size changes', async () => {
    const first = fakeServer(null);
    await saveNpcPixels({ ...drake, pixelOverrides: {}, fetchFn: first.fetchFn });
    const second = fakeServer(first.posted[0]!.text);
    await saveNpcPixels({ ...drake, canvasSize: { w: 16, h: 18 }, pixelOverrides: {}, fetchFn: second.fetchFn });
    const swim = new Uint8ClampedArray(picture(second.def(), 'npc:duck:drake:swim'));
    expect(swim.slice(16 * 2 * 4)).toEqual(new Uint8ClampedArray(picture(first.def(), 'npc:duck:drake:swim')));
  });

  it('refuses a buffer that does not match the canvas size', async () => {
    const server = fakeServer(null);
    const res = await saveNpcPixels({ ...drake, pixelOverrides: { 'npc:duck:drake:swim': new Uint8ClampedArray(17 * 16 * 4) }, fetchFn: server.fetchFn });
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining('"swim"') });
    expect(server.posted).toEqual([]);
  });

  it('surfaces the server error', async () => {
    const res = await saveNpcPixels({ ...drake, pixelOverrides: {}, fetchFn: fakeServer(null, 'disk full').fetchFn });
    expect(res).toEqual({ ok: false, error: 'disk full' });
  });
});
