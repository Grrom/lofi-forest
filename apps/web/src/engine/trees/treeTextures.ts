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
import { pictureOverride } from '../art/pixelArt';

export interface TreeTextureSet {
  trunk: Texture;
  trunkSize: { w: number; h: number };
  /** canopy[wind][frame] */
  canopy: Texture[][];
  canopySize: { w: number; h: number; bottom: number; ground: number };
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
  // An asset's own pixels win over the painter
  const drawn = (name: string, paint: () => TreePixels): TreePixels => {
    const own = pictureOverride(name);
    return own ? { ...paint(), w: own.w, h: own.h, rgba: own.data } : paint();
  };
  const trunk = drawn(`tree:${key}:trunk`, () => renderTrunk(variant, shape));
  const buildWindRow = (wind: WindLevel): Texture[] => {
    const frames: Texture[] = [];
    for (let f = 0; f < SWAY_FRAMES; f++) {
      // Calm wind=0 uses catalog pictureOverride if authored; gust rows 1 & 2 render downwind-bent canopies
      const overrideKey = wind === 0 ? `tree:${key}:canopy:0:${f}` : `tree:${key}:canopy:gust${wind}:${f}`;
      frames.push(
        toTexture(
          drawn(overrideKey, () => renderCanopy(variant, shape, f, wind))
        )
      );
    }
    return frames;
  };
  const canopy: Texture[][] = new Array(WIND_LEVELS);
  for (let wind = 0; wind < WIND_LEVELS; wind++) {
    if (wind === 0) {
      canopy[0] = buildWindRow(0);
    } else {
      const wLevel = wind as WindLevel;
      Object.defineProperty(canopy, wLevel, {
        configurable: true,
        enumerable: true,
        get() {
          const frames = buildWindRow(wLevel);
          Object.defineProperty(canopy, wLevel, {
            value: frames,
            writable: false,
            configurable: true,
            enumerable: true,
          });
          return frames;
        },
      });
    }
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

/** Redraw on next use, leaving existing textures alive for sprites that hold them. */
export function forgetTreeTextures(): void {
  cache.clear();
}

export function clearTreeTextures(): void {
  for (const set of cache.values()) {
    set.trunk.destroy(true);
    for (let w = 0; w < set.canopy.length; w++) {
      const desc = Object.getOwnPropertyDescriptor(set.canopy, w);
      if (desc && Array.isArray(desc.value)) {
        for (const t of desc.value) t.destroy(true);
      }
    }
  }
  cache.clear();
}
