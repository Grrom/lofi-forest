import { BufferImageSource, Texture } from 'pixi.js';
import {
  SWAY_FRAMES,
  WIND_LEVELS,
  canopyMetrics,
  renderCanopy,
  renderTrunk,
  type TreePixels,
  type TreeVariant,
  type WindLevel,
} from './treeArt';

export interface TreeTextureSet {
  trunk: Texture;
  trunkSize: { w: number; h: number };
  /** canopy[wind][frame] */
  canopy: Texture[][];
  canopySize: { w: number; h: number; bottom: number };
}

const cache = new Map<string, TreeTextureSet>();

function toTexture(p: TreePixels): Texture {
  const source = new BufferImageSource({
    resource: p.rgba,
    width: p.w,
    height: p.h,
    alphaMode: 'premultiply-alpha-on-upload',
  });
  source.scaleMode = 'nearest';
  return new Texture({ source });
}

/** Every frame of one tree shape, drawn the first time it's needed and kept. */
export function getTreeTextures(variant: TreeVariant, shape: number): TreeTextureSet {
  const key = `${variant}:${shape}`;
  let set = cache.get(key);
  if (set) return set;
  const trunk = renderTrunk(variant, shape);
  const canopy: Texture[][] = [];
  for (let wind = 0; wind < WIND_LEVELS; wind++) {
    const frames: Texture[] = [];
    for (let f = 0; f < SWAY_FRAMES; f++) frames.push(toTexture(renderCanopy(variant, shape, f, wind as WindLevel)));
    canopy.push(frames);
  }
  set = {
    trunk: toTexture(trunk),
    trunkSize: { w: trunk.w, h: trunk.h },
    canopy,
    canopySize: canopyMetrics(variant, shape),
  };
  cache.set(key, set);
  return set;
}

export function clearTreeTextures(): void {
  for (const set of cache.values()) {
    set.trunk.destroy(true);
    for (const frames of set.canopy) for (const t of frames) t.destroy(true);
  }
  cache.clear();
}
