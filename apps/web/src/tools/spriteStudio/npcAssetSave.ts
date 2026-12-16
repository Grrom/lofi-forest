// Saves Sprite Studio NPC pixels as `defs/character/<id>/asset.json`. Its `visual.sets` keys are the keys the NPC
// entities pass to `textureOf`, so the catalog's picture overrides replace their procedural art.
import { validateAssetDef, type AssetDef } from '@lofi/shared';
import { assetJsonRelPath, saveAssetToStudio } from '../studio/assetFormModel';
import {
  LEGEND_CHARS,
  NPC_POSES,
  npcFrameKey,
  renderNpcFrameBuffer,
  resizeRgbaCanvas,
  rgbaToPixelRowsAndPalette,
  type NpcKind,
} from './spriteSheetModel';

type Size = { w: number; h: number };

/** `resizeRgbaCanvas` for row-strings: same bottom-center anchor. */
function resizeRows(rows: readonly string[], to: Size): string[] {
  const dx = Math.floor((to.w - rows[0]!.length) / 2);
  const dy = to.h - rows.length;
  return Array.from({ length: to.h }, (_, y) =>
    Array.from({ length: to.w }, (_, x) => rows[y - dy]?.[x - dx] ?? '.').join('')
  );
}

/** The validator requires a `behavior` on any pixels visual that has `sets`. */
export const NPC_BEHAVIOR = 'proc:npc';

/** The key the NPC's entity passes to `textureOf`. Unlike `npcFrameKey`, a missing species leaves no empty segment. */
export function npcTextureKey(kind: NpcKind, species: string | null, pose: string): string {
  return `npc:${kind}:${species ? `${species}:` : ''}${pose}`;
}

export function npcAssetId(kind: NpcKind, species: string | null): string {
  return `npc_${kind}${species ? `_${species}` : ''}`;
}

/** One legend is shared by all poses: each pose's own letters are remapped by palette name. */
export function buildNpcAssetDef(
  kind: NpcKind,
  species: string | null,
  setsEntries: Array<{ pose: string; rows: string[]; colors: Record<string, string> }>,
  size?: Size
): AssetDef {
  const letterOf = new Map<string, string>();
  const colors: Record<string, string> = {};
  const sets: Record<string, string[]> = {};
  for (const entry of setsEntries) {
    sets[npcTextureKey(kind, species, entry.pose)] = entry.rows.map((row) =>
      Array.from(row, (ch) => {
        if (ch === '.') return '.';
        const name = entry.colors[ch]!;
        let letter = letterOf.get(name);
        if (!letter) {
          letter = LEGEND_CHARS[letterOf.size];
          if (!letter) throw new Error(`More than ${LEGEND_CHARS.length} distinct colors in one NPC`);
          letterOf.set(name, letter);
          colors[letter] = name;
        }
        return letter;
      }).join('')
    );
  }
  const { width, height } = renderNpcFrameBuffer(kind, species, NPC_POSES[kind][0]);
  return {
    schemaVersion: 1,
    id: npcAssetId(kind, species),
    name: `${kind[0]!.toUpperCase()}${kind.slice(1)}${species ? ` (${species})` : ''}`,
    category: 'character',
    translucent: false,
    castsShadow: true,
    visual: { kind: 'pixels', behavior: NPC_BEHAVIOR, colors, sets },
    baseY: size?.h ?? height,
    size: size ?? { w: width, h: height },
  };
}

/** The def already on disk, or null if there is none. Throws rather than let a save replace a file it can't read. */
async function readSavedDef(path: string, fetchFn: typeof fetch): Promise<AssetDef | null> {
  const res = await fetchFn(`/assets/${path}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not read ${path} (HTTP ${res.status}); nothing was saved`);
  // Vite answers a missing public file with its HTML fallback page.
  if (res.headers.get('content-type')?.includes('text/html')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(await res.text());
  } catch {
    throw new Error(`${path} exists but is not valid JSON; nothing was saved`);
  }
  const validated = validateAssetDef(parsed);
  if (!validated.ok) throw new Error(`${path} exists but is invalid (${validated.error}); nothing was saved`);
  return validated.value;
}

export async function saveNpcPixels(options: {
  kind: NpcKind;
  species: string | null;
  pixelOverrides: Readonly<Record<string, Uint8ClampedArray>>;
  /** Studio's canvas size for this NPC, which its edited buffers are in. Null when it hasn't been resized. */
  canvasSize: Size | null;
  fetchFn?: typeof fetch;
}): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const { kind, species, pixelOverrides } = options;
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const path = assetJsonRelPath('character', npcAssetId(kind, species));
  try {
    const saved = await readSavedDef(path, fetchFn);
    const savedVisual = saved?.visual.kind === 'pixels' ? saved.visual : null;
    const first = renderNpcFrameBuffer(kind, species, NPC_POSES[kind][0]);
    // The entities anchor bottom-center, so any size works. Without a resize, an earlier save's size stands.
    const target = options.canvasSize ?? saved?.size ?? { w: first.width, h: first.height };
    const convert = (rgba: Uint8ClampedArray, from: Size) =>
      rgbaToPixelRowsAndPalette(resizeRgbaCanvas(rgba, from.w, from.h, target.w, target.h), target.w, target.h);
    const entries = NPC_POSES[kind].map((pose) => {
      const key = npcFrameKey(kind, species, pose);
      const native = renderNpcFrameBuffer(kind, species, pose);
      const edited = pixelOverrides[key];
      if (edited) {
        const from = options.canvasSize ?? { w: native.width, h: native.height };
        if (edited.length !== from.w * from.h * 4) throw new Error(`Pose "${pose}" is not ${from.w}×${from.h}; nothing was saved`);
        return { pose, ...convert(edited, from) };
      }
      // Not edited this session: keep what an earlier save put there, else the procedural art.
      const savedRows = savedVisual?.sets?.[npcTextureKey(kind, species, pose)];
      if (savedVisual && savedRows) return { pose, rows: resizeRows(savedRows, target), colors: savedVisual.colors as Record<string, string> };
      return { pose, ...convert(native.rgba, { w: native.width, h: native.height }) };
    });
    const res = await saveAssetToStudio({ def: buildNpcAssetDef(kind, species, entries, target), fetchFn });
    return res.ok ? { ok: true, path } : { ok: false, error: res.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
