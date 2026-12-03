import { describe, expect, it } from 'vitest';
import type { AssetDef } from '@lofi/shared';
import { formatBulkJson, formatBulkPrompt, planBulkImport } from './bulkAssets';

const asset = (id: string, extra: Partial<AssetDef> = {}): AssetDef => ({
  schemaVersion: 1,
  id,
  name: id,
  category: 'prop',
  visual: { kind: 'procedural', generator: `proc:${id}` },
  baseY: 22,
  size: { w: 32, h: 32 },
  ...extra,
});

const current = [asset('stool', { gid: 1 }), asset('bench', { gid: 2 })];

function plan(text: string) {
  const result = planBulkImport(text, current);
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('bulk assets', () => {
  it('exports an array that imports back as unchanged', () => {
    expect(JSON.parse(formatBulkJson(current))).toHaveLength(2);
    expect(plan(formatBulkPrompt(current).split('What to change: ')[1]!).unchanged).toEqual(['stool', 'bench']);
  });

  it('reads a fenced reply with chatter and reports only real changes', () => {
    const { id, ...rest } = current[0]!;
    const reordered = { ...rest, id };
    const edited = { ...current[1]!, baseY: 20 };
    const result = plan(`Here [you] go:\n\`\`\`json\n${JSON.stringify([reordered, edited])}\n\`\`\`\nEnjoy!`);
    expect(result.unchanged).toEqual(['stool']);
    expect(result.changes.map((c) => [c.def.id, c.def.baseY, c.original?.baseY])).toEqual([['bench', 20, 22]]);
  });

  it('skips bad entries and keeps the good ones', () => {
    const result = plan(
      JSON.stringify([
        { id: 'broken' },
        asset('stool', { gid: 2 }),
        asset('bench', { gid: 2, category: 'seat' }),
        asset('lamp'),
        asset('lamp'),
      ])
    );
    expect(result.changes.map((c) => c.def.id)).toEqual(['lamp']);
    expect(result.errors).toHaveLength(4);
  });

  it('rejects a cut-off reply', () => {
    expect(planBulkImport('```json\n[{"id": "stool",', current).ok).toBe(false);
  });
});
