// The shared palette (docs/art-style.md, Section 4) as the 0xRRGGBB numbers the painters use. Pure: no Pixi.

import { ART_PALETTE } from '@lofi/shared';

type Numbers<T> = { [K in keyof T]: { [J in keyof T[K]]: number } };

export const PAL = Object.fromEntries(
  Object.entries(ART_PALETTE).map(([group, tones]) => [
    group,
    Object.fromEntries(Object.entries(tones).map(([tone, hex]) => [tone, parseInt((hex as string).slice(1), 16)])),
  ])
) as unknown as Numbers<typeof ART_PALETTE>;

/** The one translucent colour a sprite may carry: the contact shadow, rgba(15, 18, 30, 0.35). */
export const SHADOW = 0x0f121e;
export const SHADOW_ALPHA = 89;
