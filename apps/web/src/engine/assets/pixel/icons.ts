/** 16×16 emote bubbles and world icons, plus tiny particle glyphs (pure, no Pixi). */
import { ART_PALETTE as P } from '@lofi/shared';
import { PixelCanvas, ellipseMask, rectMask, union } from './canvas';

const SIZE = 16;
const OUTLINE = P.outline.character;

function icon(draw: (c: PixelCanvas) => void, outline: string = OUTLINE): () => PixelCanvas {
  return () => {
    const c = new PixelCanvas(SIZE, SIZE);
    draw(c);
    c.outline(outline);
    return c;
  };
}

const heart = icon((c) => {
  c.shade(
    union(ellipseMask(5, 6, 3.6, 3.4), ellipseMask(10, 6, 3.6, 3.4), (x, y) => y >= 6 && Math.abs(x - 7.5) <= 13.5 - y),
    { light: P.brick.highlight, base: P.swatch.rust, dark: P.brick.shadow }
  );
  c.rect(4, 5, 2, 1, P.swatch.cream);
});

const coffee = icon((c) => {
  for (const x of [5, 8]) {
    c.rect(x + 1, 1, 1, 1, P.swatch.cream);
    c.rect(x, 2, 1, 2, P.swatch.cream);
  }
  const mug = { light: P.light.inner, base: P.swatch.mustard, dark: P.wood.highlight };
  c.shade(rectMask(3, 6, 8, 7), mug);
  c.rect(11, 7, 3, 1, P.swatch.mustard);
  c.rect(13, 8, 1, 3, P.swatch.mustard);
  c.rect(11, 11, 3, 1, P.swatch.mustard);
  c.rect(4, 6, 6, 1, P.wood.shadow);
});

const music = icon((c) => {
  const tones = { light: P.brick.highlight, base: P.swatch.berry, dark: P.brick.deep };
  c.shade(union(rectMask(5, 2, 8, 2), rectMask(5, 2, 2, 10), rectMask(11, 2, 2, 9)), tones, 1);
  c.shade(union(ellipseMask(4, 11.5, 2.5, 2), ellipseMask(10, 10.5, 2.5, 2)), tones, 1);
});

const wave = icon((c) => {
  const tones = { light: P.skin.highlight, base: P.skin.base, dark: P.skin.shadow };
  c.shade(
    union(rectMask(5, 7, 7, 7), rectMask(5, 3, 1, 5), rectMask(7, 2, 1, 6), rectMask(9, 2, 1, 6), rectMask(11, 4, 1, 5), rectMask(3, 8, 2, 3)),
    tones,
    1
  );
  c.rect(2, 3, 1, 3, P.water.shimmer);
  c.rect(14, 6, 1, 4, P.water.shimmer);
});

const zzz = icon((c) => {
  const color = P.water.shimmer;
  c.rect(7, 2, 7, 2, color);
  for (let i = 0; i < 3; i++) c.rect(11 - i * 2, 4 + i, 2, 1, color);
  c.rect(7, 7, 7, 2, color);
  c.rect(2, 9, 5, 1, color);
  for (let i = 0; i < 3; i++) c.set(5 - i, 10 + i, color);
  c.rect(2, 13, 5, 1, color);
});

const sparkle = icon((c) => {
  c.fill(
    (x, y) => {
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      return (dx < 1 && dy < 7) || (dy < 1 && dx < 7) || dx + dy <= 4;
    },
    P.light.inner
  );
  c.rect(6, 6, 4, 4, P.light.core);
}, P.wood.deep);

const smile = icon((c) => {
  c.shade(ellipseMask(7.5, 7.5, 6.5, 6.5), {
    light: P.light.core,
    base: P.light.inner,
    dark: P.light.outer,
  });
  c.rect(5, 5, 1, 3, OUTLINE);
  c.rect(10, 5, 1, 3, OUTLINE);
  c.rect(6, 11, 4, 1, OUTLINE);
  c.set(5, 10, OUTLINE);
  c.set(10, 10, OUTLINE);
});

const book = icon((c) => {
  c.rect(1, 3, 14, 10, P.swatch.rust);
  c.rect(2, 3, 5, 9, P.swatch.cream);
  c.rect(9, 3, 5, 9, P.swatch.cream);
  c.rect(7, 4, 2, 9, P.brick.shadow);
  for (const y of [5, 7, 9]) {
    c.rect(3, y, 3, 1, P.stone.mid);
    c.rect(10, y, 3, 1, P.stone.mid);
  }
});

export const EMOTE_PAINTERS: Record<string, () => PixelCanvas> = {
  heart,
  coffee,
  music,
  wave,
  zzz,
  sparkle,
};

export const ICON_PAINTERS: Record<string, () => PixelCanvas> = {
  smile,
  book,
  coffee_cup: coffee,
  coffee,
};

/** Tiny "z" drifting above a sleeper: 1px strokes at native scale. */
export function zzzGlyph(): PixelCanvas {
  return PixelCanvas.fromRows(['zzzzz', '...z.', '..z..', '.z...', 'zzzzz'], {
    z: P.water.shimmer,
  });
}
