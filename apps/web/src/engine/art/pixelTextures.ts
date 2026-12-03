import { BufferImageSource, Texture, type Sprite } from 'pixi.js';
import type { AssetDef, PixelRows, PixelsVisual } from '@lofi/shared';
import { picturesOf, pixelFrameAt, renderRows } from './pixelArt';

const cache = new Map<string, Texture>();

/** The texture for one picture of a pixels asset. Keyed by the pixels themselves, so edits are picked up. */
export function getPixelTexture(def: AssetDef, frame = 0): Texture {
  const visual = def.visual as PixelsVisual;
  const rows: PixelRows = picturesOf(visual)[frame]!;
  const key = JSON.stringify([visual.colors, rows]);
  let texture = cache.get(key);
  if (!texture) {
    const pix = renderRows(rows, visual.colors);
    const source = new BufferImageSource({
      resource: pix.data,
      width: pix.w,
      height: pix.h,
      alphaMode: 'premultiply-alpha-on-upload',
    });
    source.scaleMode = 'nearest';
    texture = new Texture({ source });
    cache.set(key, texture);
  }
  return texture;
}

export interface PixelSprite {
  sprite: Sprite;
  def: AssetDef;
  phase: number;
}

/** Advance animated pixel sprites to the frame for `nowMs`. */
export function stepPixelSprites(items: readonly PixelSprite[], nowMs: number): void {
  for (const { sprite, def, phase } of items) {
    if (sprite.destroyed) continue;
    const texture = getPixelTexture(def, pixelFrameAt(def.visual as PixelsVisual, nowMs, phase));
    if (sprite.texture !== texture) sprite.texture = texture;
  }
}
