import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { ART_PALETTE, ATMOSPHERE_COLORS } from './index.js';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const preset = JSON.parse(read('../../../art/palette.json')) as {
  palette: Record<string, string>;
  ramps: string[][];
};
const guide = read('../../../docs/art-style.md');

const codeColors = Object.values(ART_PALETTE).flatMap((ramp): string[] => Object.values(ramp));
const sorted = (colors: string[]) => [...new Set(colors)].sort();

describe('art palette', () => {
  it('uses the same colors in code and the Pixelbolt preset', () => {
    expect(sorted(Object.values(preset.palette))).toEqual(sorted(codeColors));
  });

  it('uses the same colors in code and the art style guide', () => {
    // The guide names pure black only to forbid it.
    const guideHexes = (guide.match(/#[0-9a-f]{6}\b/g) ?? []).filter((c) => c !== '#000000');
    expect(sorted(guideHexes)).toEqual(sorted(codeColors));
    expect(guide).toContain(ATMOSPHERE_COLORS.contactShadow);
    expect(guide).toContain(ATMOSPHERE_COLORS.twilightTint);
  });

  it('puts each preset key in at most one ramp, using defined keys', () => {
    const rampKeys = preset.ramps.flat();
    expect(new Set(rampKeys).size).toBe(rampKeys.length);
    for (const key of rampKeys) expect(preset.palette).toHaveProperty(key);
  });
});
