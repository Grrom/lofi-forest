import { afterEach, describe, expect, it } from 'vitest';
import { art, forgetArtTextures } from './artTextures';
import { setPictureOverrides } from './pixelArt';

const asset = (sets: Record<string, string[]>) => ({
  visual: { kind: 'pixels', behavior: 'proc:cottage', colors: { a: 'wood.mid' }, sets },
});

describe('cottage texture', () => {
  afterEach(() => {
    setPictureOverrides([]);
    forgetArtTextures();
  });

  it('shows the asset picture by day too, unless it has a day picture', () => {
    setPictureOverrides([asset({ cottage: ['aa'] })]);
    expect(art.cottage(false).source.pixelWidth).toBe(2);

    setPictureOverrides([asset({ cottage: ['aa'], 'cottage:day': ['aaa'] })]);
    forgetArtTextures();
    expect(art.cottage(false).source.pixelWidth).toBe(3);
    expect(art.cottage(true).source.pixelWidth).toBe(2);
  });
});
