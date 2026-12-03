import { BufferImageSource, Texture } from 'pixi.js';
import type { PlayerAction } from '@lofi/shared';
import { renderPose } from './rig';
import { poseFor, type RigView } from './poses';
import { lookFor } from './look';

/** Every frame sits in the same box with the feet at the same spot, so frames swap without jitter. */
// The character stands inside 32 x 48; the frame is larger so jumps, raised arms and long strides never clip.
export const FRAME_W = 64;
export const FRAME_H = 64;
export const FEET_X = 32;
export const FEET_Y = 58;
/** Rig scale: about 45 px tall standing, with a head a third of that. */
export const RIG_SCALE = 1.3;

export interface CharacterFrame {
  texture: Texture;
  /** Top of the head, relative to the feet, y down. */
  crown: { x: number; y: number };
}

const cache = new Map<string, CharacterFrame>();

/** The rendered frame for one outfit colour, action, view and frame index, made on first use and kept. */
export function getCharacterFrame(
  colorHex: string | undefined,
  hatId: string | undefined,
  action: PlayerAction,
  view: RigView,
  i: number
): CharacterFrame {
  const key = `${colorHex ?? ''}|${hatId ?? ''}|${action}|${view}|${i}`;
  let frame = cache.get(key);
  if (frame) return frame;

  const p = renderPose(poseFor(action, view, i), lookFor(colorHex, hatId), RIG_SCALE);
  const buffer = new Uint8Array(FRAME_W * FRAME_H * 4);
  for (let j = 0; j < p.n; j++) {
    const x = FEET_X + p.xs[j], y = FEET_Y + p.ys[j];
    if (x < 0 || y < 0 || x >= FRAME_W || y >= FRAME_H) continue;
    const c = p.color[j], o = (y * FRAME_W + x) * 4;
    buffer[o] = (c >>> 16) & 255;
    buffer[o + 1] = (c >>> 8) & 255;
    buffer[o + 2] = c & 255;
    buffer[o + 3] = 255;
  }
  const source = new BufferImageSource({
    resource: buffer,
    width: FRAME_W,
    height: FRAME_H,
    alphaMode: 'premultiply-alpha-on-upload',
  });
  source.scaleMode = 'nearest';
  frame = { texture: new Texture({ source }), crown: { x: p.crown[0], y: p.crown[1] } };
  cache.set(key, frame);
  return frame;
}

export function clearCharacterFrames(): void {
  for (const f of cache.values()) f.texture.destroy(true);
  cache.clear();
}

if (import.meta.hot) {
  import.meta.hot.dispose(clearCharacterFrames);
}
