import { woodWall } from '../art/woodWalls';
import { bush } from '../art/bushes';
import { boulder } from '../art/boulders';
import { COTTAGE_DOOR, cottage } from '../art/house';
import { BufferImageSource, Texture } from 'pixi.js';
import type { EmoteId, HatId } from '@lofi/shared';
import { art, emoteAnim, hatOverlay, statusAnim, textureOf, type IconAnim } from '../art/artTextures';
import { Pix } from '../art/pix';
import * as tiles from '../art/tiles';
import * as props from '../art/props';
import { renderCanopy, renderTrunk, type TreePixels } from '../trees/treeArt';
import { getCharacterFrame } from '../character/characterTextures';

const TILE = tiles.TILE;

export type RGBA = [number, number, number, number];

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

/** One tile of a tree, cut from the middle of the generated trunk or crown. */
function makeTreeTile(key: string, tree: () => TreePixels): Texture {
  return textureOf(key, () => {
    const t = tree(), whole = new Pix(t.w, t.h);
    whole.data.set(t.rgba);
    return whole.crop((t.w - TILE) >> 1, (t.h - TILE) >> 1, TILE, TILE);
  });
}

const makeTreeTrunk = () => makeTreeTile('placeholder:trunk', () => renderTrunk('oak', 0));
const makeTreeCanopy = () => makeTreeTile('placeholder:canopy', () => renderCanopy('oak', 0, 0, 0));

const makeCharBase = () => getCharacterFrame({ baseId: 'default', hatId: 'none', colorHex: '' }, 'idle', 'front', 0).texture;
/** The rigged body bakes its clothes in; custom bases get an empty layer on the character grid. */
const makeCharClothing = () => textureOf('placeholder:clothing', () => new Pix(32, 48));

/** The first sixteen map tiles on a 4 x 4 sheet. */
function makeTilesetForest(): Texture {
  return textureOf('placeholder:tileset', () => {
    const sheet = new Pix(TILE * 4, TILE * 4);
    const painters = [
      () => tiles.grass(0), () => tiles.grassFlowers(0), () => tiles.dirt(0), () => tiles.water(0, 0),
      () => tiles.water(0, 4), () => tiles.woodenFloor(0), () => tiles.wall(0), () => tiles.door(),
      () => tiles.dirt(1), () => tiles.grass(1), () => props.logSeat(), () => props.stool(),
      () => props.bench(), () => tiles.grass(2), () => tiles.pier(0), () => tiles.rug(0),
    ];
    painters.forEach((paint, i) => sheet.stamp(paint(), (i % 4) * TILE, Math.floor(i / 4) * TILE));
    return sheet;
  });
}

type TextureFactory = () => Texture;

const GENERAL_FACTORIES: Record<string, TextureFactory> = {
  char_base: makeCharBase,
  char_clothing: makeCharClothing,
  tileset_forest: makeTilesetForest,
  smile: () => emoteAnim('sparkle').textures[0],
};

// The world's art is drawn in engine/art; these are the still versions (first frame) that stand in for a sprite the
// manifest doesn't supply. The renderer swaps in the animated and neighbour-aware versions where it can.
const TILE_FACTORIES: Record<string, TextureFactory> = {
  grass_0: () => art.grass(0),
  grass_1: () => art.grassFlowers(0),
  dirt_path: () => art.dirt(0),
  sand_path: () => art.sand(0),
  stepping_stone: () => art.steppingStone(0),
  wall_wood: () => textureOf('placeholder:wall_wood', () => woodWall('wall_wood').crop(0, 32, TILE, TILE)),
  wall_wood_window: () => textureOf('placeholder:wall_wood_window', () => woodWall('wall_wood_window').crop(0, 20, TILE, TILE)),
  wall_wood_low: () => textureOf('placeholder:wall_wood_low', () => woodWall('wall_wood_low').crop(0, 8, TILE, TILE)),
  bush: () => art.bush(0, 0),
  bush_medium: () => textureOf('placeholder:bush_medium', () => bush(0, 0, 'medium').crop(8, 10, TILE, TILE)),
  bush_large: () => textureOf('placeholder:bush_large', () => bush(0, 0, 'large').crop(16, 24, TILE, TILE)),
  tall_grass: () => art.tallGrass(0, 0),
  boulder_small: () => art.boulder('small', 0),
  boulder_medium: () => textureOf('placeholder:boulder_medium', () => boulder('medium').crop(0, 4, TILE, TILE)),
  boulder_large: () => textureOf('placeholder:boulder_large', () => boulder('large').crop(16, 40, TILE, TILE)),
  cottage: () => textureOf('placeholder:cottage', () => cottage().crop(COTTAGE_DOOR.x, COTTAGE_DOOR.y, TILE, TILE)),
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
  lantern_post: () => art.lanternPost(),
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
      'sand_path',
      'stepping_stone',
      'cottage',
      'boulder_small',
      'boulder_medium',
      'boulder_large',
      'bush',
      'bush_medium',
      'bush_large',
      'wall_wood',
      'wall_wood_window',
      'wall_wood_low',
      'tall_grass',
      'lantern_post',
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
