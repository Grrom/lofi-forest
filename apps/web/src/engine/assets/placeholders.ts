import { BufferImageSource, Texture } from 'pixi.js';
import type { EmoteId, HatId } from '@lofi/shared';
import { art, emoteAnim, hatOverlay, statusAnim, type IconAnim } from '../art/artTextures';

export type RGBA = [number, number, number, number];

export const TRANSPARENT: RGBA = [0, 0, 0, 0];

// Cozy palette definitions
export const PALETTE = {
  // Deep greens
  greenDarkest: [20, 42, 22, 255] as RGBA,
  greenDark: [30, 63, 32, 255] as RGBA,
  greenBase: [45, 90, 39, 255] as RGBA,
  greenMid: [62, 125, 52, 255] as RGBA,
  greenLight: [86, 158, 70, 255] as RGBA,
  greenSprout: [123, 198, 98, 255] as RGBA,

  // Warm browns
  brownDarkest: [33, 21, 9, 255] as RGBA,
  brownDark: [52, 35, 17, 255] as RGBA,
  brownBase: [74, 51, 25, 255] as RGBA,
  brownMid: [110, 76, 39, 255] as RGBA,
  brownLight: [140, 98, 57, 255] as RGBA,
  brownPale: [181, 131, 81, 255] as RGBA,

  // Lantern orange & warm lights
  orangeDark: [194, 65, 12, 255] as RGBA,
  orangeBase: [234, 88, 12, 255] as RGBA,
  orangeBright: [255, 152, 0, 255] as RGBA,
  orangeLight: [255, 204, 128, 255] as RGBA,
  warmWhite: [255, 250, 235, 255] as RGBA,

  // Water blues
  waterDeep: [35, 68, 96, 255] as RGBA,
  waterBase: [59, 111, 158, 255] as RGBA,
  waterLight: [86, 145, 200, 255] as RGBA,
  waterFoam: [175, 215, 245, 255] as RGBA,

  // Stone & neutrals
  stoneDark: [45, 45, 50, 255] as RGBA,
  stoneMid: [75, 75, 82, 255] as RGBA,
  stoneLight: [120, 120, 130, 255] as RGBA,

  // Emote accents
  heartRed: [217, 56, 72, 255] as RGBA,
  heartLight: [248, 113, 113, 255] as RGBA,
  starGold: [247, 183, 49, 255] as RGBA,
  starLight: [254, 240, 138, 255] as RGBA,
  musicPurple: [136, 84, 208, 255] as RGBA,
  musicLight: [192, 132, 252, 255] as RGBA,
  zzzLavender: [153, 128, 250, 255] as RGBA,
  skinTone: [245, 205, 121, 255] as RGBA,
  skinShadow: [224, 168, 92, 255] as RGBA,
  blushRed: [231, 127, 103, 255] as RGBA,
};

export function createProceduralTexture(
  width: number,
  height: number,
  getPixel: (x: number, y: number) => RGBA
): Texture {
  const buffer = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const [r, g, b, a] = getPixel(x, y);
      buffer[idx] = r;
      buffer[idx + 1] = g;
      buffer[idx + 2] = b;
      buffer[idx + 3] = a;
    }
  }
  const source = new BufferImageSource({
    resource: buffer,
    width,
    height,
    alphaMode: 'premultiply-alpha-on-upload',
  });
  return new Texture({ source });
}

// 9. Tree trunk
function makeTreeTrunk(): Texture {
  return createProceduralTexture(16, 16, (x, y) => {
    if (x < 3 || x > 12) return TRANSPARENT;
    if (x === 3 || x === 12) return PALETTE.brownDarkest;
    if (x === 6 || x === 10) return PALETTE.brownDark;
    if (x === 7) return PALETTE.brownPale;
    return PALETTE.brownBase;
  });
}

// 10. Tree canopy (32×32 crisp leafy treetop)
function makeTreeCanopy(): Texture {
  return createProceduralTexture(32, 32, (x, y) => {
    const cx = 15.5;
    const cy = 15.5;
    const dx = x - cx;
    const dy = y - cy;
    const distSq = dx * dx + dy * dy;

    // Radius ~ 14 with bumpy foliage outline
    const angle = Math.atan2(dy, dx);
    const wobble = Math.sin(angle * 7) * 1.5;
    const maxR = 13.5 + wobble;

    if (distSq > maxR * maxR) return TRANSPARENT;
    if (distSq > (maxR - 1.5) * (maxR - 1.5)) return PALETTE.greenDarkest;
    if (distSq > (maxR - 3.5) * (maxR - 3.5)) return PALETTE.greenDark;

    // Top-left highlight, bottom-right shadow
    if (dx + dy < -6 && distSq < 9 * 9) return PALETTE.greenSprout;
    if (dx + dy < 0) return PALETTE.greenLight;
    if (dx + dy > 8) return PALETTE.greenDark;
    return PALETTE.greenBase;
  });
}

// 18. Character Base (16×16 cute chibi sprite)
function makeCharBase(): Texture {
  return createProceduralTexture(16, 16, (x, y) => {
    // Head (y: 2..8, x: 4..11)
    if (y >= 2 && y <= 8 && x >= 4 && x <= 11) {
      // Hair outline
      if (y === 2 || ((x === 4 || x === 11) && y <= 5)) return PALETTE.brownDarkest;
      // Eyes at (6, 5) and (9, 5)
      if (y === 5 && (x === 6 || x === 9)) return PALETTE.brownDarkest;
      // Cheeks at (5, 6) and (10, 6)
      if (y === 6 && (x === 5 || x === 10)) return PALETTE.blushRed;
      return PALETTE.skinTone;
    }
    // Body / Tunic (y: 9..12, x: 4..11)
    if (y >= 9 && y <= 12 && x >= 4 && x <= 11) {
      if (x === 4 || x === 11 || y === 12) return PALETTE.greenDark;
      return PALETTE.greenBase;
    }
    // Boots (y: 13..15, x: 5..6 & 9..10)
    if (y >= 13 && y <= 15 && ((x >= 5 && x <= 6) || (x >= 9 && x <= 10))) {
      return PALETTE.brownDarkest;
    }
    return TRANSPARENT;
  });
}

// 18b. Character Clothing Layer (16×16 white tunic ready for tinting)
function makeCharClothing(): Texture {
  return createProceduralTexture(16, 16, (x, y) => {
    // Body / Tunic (y: 9..12, x: 4..11)
    if (y >= 9 && y <= 12 && x >= 4 && x <= 11) {
      if (x === 4 || x === 11 || y === 12) return [200, 200, 200, 255];
      return [255, 255, 255, 255];
    }
    return TRANSPARENT;
  });
}

function makeEmoteSmile(): Texture {
  return createProceduralTexture(16, 16, (x, y) => {
    const dx = x - 7.5;
    const dy = y - 7.5;
    if (dx * dx + dy * dy <= 6 * 6) {
      // Outline edge
      if (dx * dx + dy * dy >= 5 * 5) return PALETTE.orangeDark;
      // Eyes
      if ((x === 5 || x === 10) && (y === 6 || y === 7)) return PALETTE.brownDarkest;
      // Blush
      if ((x === 4 || x === 11) && y === 8) return PALETTE.blushRed;
      // Smile curve
      if (y === 10 && x >= 6 && x <= 9) return PALETTE.brownDarkest;
      if (y === 9 && (x === 5 || x === 10)) return PALETTE.brownDarkest;
      return PALETTE.starGold;
    }
    return TRANSPARENT;
  });
}

// Tileset forest placeholder (compiled 64×64 texture of tiles)
function makeTilesetForest(): Texture {
  return createProceduralTexture(64, 64, (x, y) => {
    // 4x4 grid of 16x16 tiles
    const tileCol = Math.floor(x / 16);
    const tileRow = Math.floor(y / 16);
    const tx = x % 16;
    const ty = y % 16;

    if (tileRow === 0 && tileCol === 0) {
      return (tx + ty * 7) % 11 === 0 ? PALETTE.greenLight : PALETTE.greenBase;
    }
    if (tileRow === 0 && tileCol === 1) {
      return (tx * 7 + ty * 13) % 19 === 0 ? PALETTE.brownPale : PALETTE.brownMid;
    }
    if (tileRow === 1 && tileCol === 0) {
      return (tx + ty) % 6 === 0 ? PALETTE.waterDeep : PALETTE.waterBase;
    }
    if (tileRow === 1 && tileCol === 1) {
      return ty % 4 === 0 ? PALETTE.brownDarkest : PALETTE.brownMid;
    }
    return (tx + ty) % 2 === 0 ? PALETTE.greenBase : PALETTE.brownMid;
  });
}

type TextureFactory = () => Texture;

const GENERAL_FACTORIES: Record<string, TextureFactory> = {
  char_base: makeCharBase,
  char_clothing: makeCharClothing,
  tileset_forest: makeTilesetForest,
  smile: makeEmoteSmile,
};

// The world's art is drawn in engine/art; these are the still versions (first frame) that stand in for a sprite the
// manifest doesn't supply. The renderer swaps in the animated and neighbour-aware versions where it can.
const TILE_FACTORIES: Record<string, TextureFactory> = {
  grass_0: () => art.grass(0),
  grass_1: () => art.grassFlowers(0),
  dirt_path: () => art.dirt(0),
  water_0: () => art.water(0, 0),
  water_1: () => art.water(0, 4),
  wooden_floor: () => art.floor(0),
  wall: () => art.wall(0),
  door: () => art.door(),
  tree_trunk: makeTreeTrunk,
  tree_canopy: makeTreeCanopy,
  log_seat: () => art.logSeat(),
  stool: () => art.stool(),
  bench: () => art.bench(),
  campfire: () => art.campfireTile(),
  pier_planks: () => art.pier(0),
  rug: () => art.rug(0),
  flower: () => art.flower(0, 0),
};

const HAT_FACTORIES: Record<string, TextureFactory> = {
  none: () => hatOverlay('none'),
  beanie: () => hatOverlay('beanie'),
  cap: () => hatOverlay('cap'),
  flower: () => hatOverlay('flower'),
};

const EMOTE_FACTORIES: Record<string, TextureFactory> = {
  heart: () => emoteAnim('heart').textures[0],
  coffee: () => emoteAnim('coffee').textures[0],
  music: () => emoteAnim('music').textures[0],
  wave: () => emoteAnim('wave').textures[0],
  zzz: () => emoteAnim('zzz').textures[0],
  sparkle: () => emoteAnim('sparkle').textures[0],
};

const STATUS_FACTORIES: Record<string, TextureFactory> = {
  book: () => statusAnim('book').textures[0],
  coffee_cup: () => statusAnim('coffee').textures[0],
  coffee: () => statusAnim('coffee').textures[0],
};

// Lazy memoization cache
const placeholderCache = new Map<string, Texture>();

export function getHatPlaceholder(id: HatId | string): Texture | undefined {
  const norm = id.startsWith('hat_') ? id.slice(4) : id;
  const factory = HAT_FACTORIES[norm];
  if (!factory) return undefined;
  const cacheKey = `hat_${norm}`;
  if (!placeholderCache.has(cacheKey)) {
    placeholderCache.set(cacheKey, factory());
  }
  return placeholderCache.get(cacheKey)!;
}

export function getEmotePlaceholder(id: EmoteId | string): Texture | undefined {
  const norm = id.startsWith('emote_') ? id.slice(6) : id;
  const factory = EMOTE_FACTORIES[norm];
  if (!factory) return undefined;
  const cacheKey = `emote_${norm}`;
  if (!placeholderCache.has(cacheKey)) {
    placeholderCache.set(cacheKey, factory());
  }
  return placeholderCache.get(cacheKey)!;
}

/** The animation behind an emote's placeholder, if it has one. */
export function getEmoteAnimation(id: EmoteId | string): IconAnim | undefined {
  const norm = id.startsWith('emote_') ? id.slice(6) : id;
  return norm in EMOTE_FACTORIES ? emoteAnim(norm as EmoteId) : undefined;
}

/** The animation behind a status icon's placeholder ('book', 'coffee'), if it has one. */
export function getStatusAnimation(id: string): IconAnim | undefined {
  const norm = id === 'coffee_cup' ? 'coffee' : id;
  return norm === 'book' || norm === 'coffee' ? statusAnim(norm) : undefined;
}

export function getTilePlaceholder(tileId: string | number): Texture {
  if (typeof tileId === 'number') {
    const tileKeys = [
      'grass_0',
      'grass_1',
      'dirt_path',
      'water_0',
      'water_1',
      'wooden_floor',
      'wall',
      'door',
      'tree_trunk',
      'tree_canopy',
      'log_seat',
      'stool',
      'bench',
      'campfire',
      'pier_planks',
      'rug',
      'flower',
    ];
    const key = tileKeys[tileId % tileKeys.length];
    return getTilePlaceholder(key);
  }

  const norm = tileId.startsWith('tile_') ? tileId.slice(5) : tileId;
  const cacheKey = `tile_${norm}`;
  if (placeholderCache.has(cacheKey)) {
    return placeholderCache.get(cacheKey)!;
  }
  const factory = TILE_FACTORIES[norm];
  if (factory) {
    const tex = factory();
    placeholderCache.set(cacheKey, tex);
    return tex;
  }
  return getTilePlaceholder('grass_0');
}

export function getPlaceholderTexture(key: string): Texture {
  if (placeholderCache.has(key)) {
    return placeholderCache.get(key)!;
  }

  // 1. General factories (char_base, tileset_forest)
  if (GENERAL_FACTORIES[key]) {
    const tex = GENERAL_FACTORIES[key]();
    placeholderCache.set(key, tex);
    return tex;
  }

  // 2. Status icons (book, coffee_cup, coffee)
  if (STATUS_FACTORIES[key]) {
    const tex = STATUS_FACTORIES[key]();
    placeholderCache.set(key, tex);
    return tex;
  }

  // 3. Tile factories
  if (TILE_FACTORIES[key]) {
    const tex = TILE_FACTORIES[key]();
    placeholderCache.set(key, tex);
    return tex;
  }

  // 4. Prefixed or specific lookups
  if (key === 'hat_flower' || key.startsWith('hat_')) {
    const hat = getHatPlaceholder(key);
    if (hat) return hat;
  }
  if (key.startsWith('emote_')) {
    const emote = getEmotePlaceholder(key);
    if (emote) return emote;
  }
  if (key.startsWith('tile_')) {
    return getTilePlaceholder(key);
  }
  if (key.startsWith('status_')) {
    const sub = key.slice(7);
    if (STATUS_FACTORIES[sub]) {
      return getPlaceholderTexture(sub);
    }
  }

  // 5. Emote by ID (wave, heart, etc.)
  if (EMOTE_FACTORIES[key]) {
    const emote = getEmotePlaceholder(key);
    if (emote) return emote;
  }

  // 6. Hat by ID (none, beanie, cap; flower handled earlier)
  if (HAT_FACTORIES[key]) {
    const hat = getHatPlaceholder(key);
    if (hat) return hat;
  }

  // Default fallback
  return getPlaceholderTexture('grass_0');
}

// Backward-compatible lazy access proxy
export const PLACEHOLDER_TEXTURES: Record<string, Texture> = new Proxy(
  {} as Record<string, Texture>,
  {
    get(_target, prop: string) {
      if (prop === 'hat_flower') return getHatPlaceholder('flower')!;
      return getPlaceholderTexture(prop);
    },
    has(_target, prop: string) {
      return Boolean(
        GENERAL_FACTORIES[prop] ||
          TILE_FACTORIES[prop] ||
          HAT_FACTORIES[prop] ||
          EMOTE_FACTORIES[prop] ||
          STATUS_FACTORIES[prop] ||
          prop === 'hat_flower'
      );
    },
  }
);
