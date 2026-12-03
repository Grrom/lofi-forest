import { ART_PALETTE, validateAssetDef, type AssetDef } from '@lofi/shared';

/** Assets bigger than this start unticked: a chatbot reply cannot carry them back. */
export const BULK_LARGE_BYTES = 100 * 1024;

export function bulkAssetBytes(asset: AssetDef): number {
  return JSON.stringify(asset, null, 2).length;
}

/** The assets as one JSON array. */
export function formatBulkJson(assets: readonly AssetDef[]): string {
  return JSON.stringify(assets, null, 2);
}

/** Instructions followed by the array, ready to paste into a chatbot. */
export function formatBulkPrompt(assets: readonly AssetDef[]): string {
  const names = Object.entries(ART_PALETTE).flatMap(([group, ramp]) =>
    Object.keys(ramp).map((name) => `${group}.${name}`)
  );
  return [
    'Edit the game assets in the JSON array below.',
    'Reply with one ```json code block holding an array of only the assets you changed, each one complete.',
    'Keep every "id", "category" and "gid". Never abbreviate or elide pixel rows.',
    'Each pixel row keeps its length; "." is transparent and every other character is a key of "visual.colors".',
    `"visual.colors" values must be one of: ${names.join(', ')}.`,
    '',
    'What to change: ',
    '',
    '```json',
    formatBulkJson(assets),
    '```',
  ].join('\n');
}

export interface BulkChange {
  def: AssetDef;
  /** The asset being replaced, or `null` for a new one. */
  original: AssetDef | null;
}

export type BulkPlan =
  | { ok: true; changes: BulkChange[]; unchanged: string[]; errors: string[] }
  | { ok: false; error: string };

function parseArray(text: string): unknown[] | null {
  const fenced = Array.from(text.matchAll(/```[a-z]*\s*\n([\s\S]*?)```/gi), (m) => m[1]!);
  const candidates = [text, ...fenced, text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)];
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate.trim());
      if (Array.isArray(value)) return value;
    } catch {
      // Try the next candidate
    }
  }
  return null;
}

/** JSON with sorted keys, so reordered fields do not count as a change. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v
  );
}

/** Work out what a pasted reply would write. Nothing is saved here. */
export function planBulkImport(text: string, current: readonly AssetDef[]): BulkPlan {
  const items = parseArray(text);
  if (!items) {
    return { ok: false, error: 'No complete JSON array found. The reply may have been cut off.' };
  }

  const byId = new Map(current.map((a) => [a.id, a]));
  const gidOwner = new Map<number, string>();
  for (const a of current) if (a.gid !== undefined) gidOwner.set(a.gid, a.id);

  const seen = new Set<string>();
  const changes: BulkChange[] = [];
  const unchanged: string[] = [];
  const errors: string[] = [];

  items.forEach((item, index) => {
    const label = (item as { id?: unknown } | null)?.id;
    const name = typeof label === 'string' ? label : `item ${index + 1}`;
    const result = validateAssetDef(item);
    if (!result.ok) {
      errors.push(`${name}: ${result.error}`);
      return;
    }
    const def = result.value;
    if (seen.has(def.id)) {
      errors.push(`${def.id}: appears more than once`);
      return;
    }
    seen.add(def.id);

    const original = byId.get(def.id) ?? null;
    if (original && canonical(original) === canonical(def)) {
      unchanged.push(def.id);
      return;
    }
    // A bulk edit never moves files, so the category (the folder) is fixed
    if (original && original.category !== def.category) {
      errors.push(`${def.id}: category changed from ${original.category} to ${def.category}`);
      return;
    }
    if (def.visual.kind === 'png' && original?.visual.kind !== 'png') {
      errors.push(`${def.id}: PNG art cannot be imported as JSON`);
      return;
    }
    if (def.gid !== undefined) {
      const owner = gidOwner.get(def.gid);
      if (owner !== undefined && owner !== def.id) {
        errors.push(`${def.id}: gid ${def.gid} already belongs to ${owner}`);
        return;
      }
      gidOwner.set(def.gid, def.id);
    }
    changes.push({ def, original });
  });

  return { ok: true, changes, unchanged, errors };
}
