import { BufferImageSource, Texture } from 'pixi.js';
import type { Outfit, PlayerAction } from '@lofi/shared';
import { renderPose } from './rig';
import { poseFor, type RigView } from './poses';
import { lookForOutfit } from './look';

/** Every frame sits in the same box with the feet at the same spot, so frames swap without jitter. */
// The character stands inside 32 x 48; the frame is larger so jumps, raised arms and long strides never clip.
export const FRAME_W = 64;
export const FRAME_H = 64;
export const FEET_X = 32;
export const FEET_Y = 58;
/** Rig scale: about 45 px tall standing, with a head a third of that. */
export const RIG_SCALE = 1.3;

/** How many frames are kept before the least recently used are freed (16 KB each). */
export const MAX_CACHED_FRAMES = 2048;
/** A frame used this recently is never freed: a reflection or the previous render may still be showing it. */
export const FRAME_GRACE_MS = 10_000;

export interface CharacterFrame {
  texture: Texture;
  /** Top of the head, relative to the feet, y down. */
  crown: { x: number; y: number };
}

interface Entry {
  frame: CharacterFrame;
  usedAt: number;
}

// insertion order is recency order: a hit moves its entry to the end
const cache = new Map<string, Entry>();
/** How many avatars are showing each frame right now. */
const held = new Map<string, number>();

export function characterFrameKey(outfit: Outfit, action: PlayerAction, view: RigView, i: number): string {
  return `${outfit.colorHex}|${outfit.hatId}|${outfit.wear ?? ''}|${action}|${view}|${i}`;
}

/** Keep a frame from being freed while a sprite shows it. Pair with `releaseCharacterFrame`. */
export function holdCharacterFrame(key: string): void {
  held.set(key, (held.get(key) ?? 0) + 1);
}

export function releaseCharacterFrame(key: string): void {
  const n = (held.get(key) ?? 0) - 1;
  if (n > 0) held.set(key, n);
  else held.delete(key);
}

function evict(now: number): void {
  if (cache.size <= MAX_CACHED_FRAMES) return;
  for (const [key, entry] of cache) {
    if (cache.size <= MAX_CACHED_FRAMES || now - entry.usedAt < FRAME_GRACE_MS) return;
    if (held.has(key)) continue;
    entry.frame.texture.destroy(true);
    cache.delete(key);
  }
}

/** The rendered frame for one outfit, action, view and frame index, made on first use and kept while it's in use. */
export function getCharacterFrame(outfit: Outfit, action: PlayerAction, view: RigView, i: number): CharacterFrame {
  const key = characterFrameKey(outfit, action, view, i);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit) {
    hit.usedAt = now;
    cache.delete(key);
    cache.set(key, hit);
    return hit.frame;
  }

  const p = renderPose(poseFor(action, view, i), lookForOutfit(outfit), RIG_SCALE);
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
  const frame: CharacterFrame = { texture: new Texture({ source }), crown: { x: p.crown[0], y: p.crown[1] } };
  cache.set(key, { frame, usedAt: now });
  evict(now);
  return frame;
}

export function clearCharacterFrames(): void {
  for (const e of cache.values()) e.frame.texture.destroy(true);
  cache.clear();
  held.clear();
}

if (import.meta.hot) {
  import.meta.hot.dispose(clearCharacterFrames);
}
