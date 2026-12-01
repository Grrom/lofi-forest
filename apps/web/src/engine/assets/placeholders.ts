import { BufferImageSource, Texture } from 'pixi.js';
import type { EmoteId, Facing, HatId, PlayerAction } from '@lofi/shared';
import { PixelCanvas } from './pixel/canvas';
import { TILE_PAINTERS } from './pixel/tiles';
import { EMOTE_PAINTERS, ICON_PAINTERS, zzzGlyph } from './pixel/icons';
import { HAT_PAINTERS, paintBase, paintHat, paintShirt, type ShirtId } from './pixel/character';

export type RGBA = [number, number, number, number];

export function createProceduralTexture(
  width: number,
  height: number,
  getPixel: (x: number, y: number) => RGBA
): Texture {
  const buffer = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      buffer.set(getPixel(x, y), (y * width + x) * 4);
    }
  }
  return textureFromRGBA(buffer, width, height);
}

function textureFromRGBA(buffer: Uint8Array, width: number, height: number): Texture {
  const source = new BufferImageSource({
    resource: buffer,
    width,
    height,
    alphaMode: 'premultiply-alpha-on-upload',
  });
  return new Texture({ source });
}

// Lazy memoization cache
const placeholderCache = new Map<string, Texture>();

function cached(key: string, paint: () => PixelCanvas): Texture {
  let texture = placeholderCache.get(key);
  if (!texture) {
    const canvas = paint();
    texture = textureFromRGBA(canvas.toRGBA(), canvas.width, canvas.height);
    placeholderCache.set(key, texture);
  }
  return texture;
}

export function getCharacterPlaceholder(
  facing: Facing = 'down',
  action: PlayerAction = 'idle',
  frame = 0
): Texture {
  return cached(`char:${facing}:${action}:${frame}`, () => paintBase(facing, action, frame));
}

export function getClothingPlaceholder(
  shirt: ShirtId = 'default',
  facing: Facing = 'down',
  action: PlayerAction = 'idle',
  frame = 0
): Texture {
  return cached(`shirt:${shirt}:${facing}:${action}:${frame}`, () =>
    paintShirt(shirt, facing, action, frame)
  );
}

export function getHatPlaceholder(
  id: HatId | string,
  facing: Facing = 'down'
): Texture | undefined {
  const norm = id.startsWith('hat_') ? id.slice(4) : id;
  if (!Object.hasOwn(HAT_PAINTERS, norm)) return undefined;
  return cached(`hat:${norm}:${facing}`, () => paintHat(norm, facing));
}

export function getEmotePlaceholder(id: EmoteId | string): Texture | undefined {
  const norm = id.startsWith('emote_') ? id.slice(6) : id;
  if (!Object.hasOwn(EMOTE_PAINTERS, norm)) return undefined;
  return cached(`emote:${norm}`, EMOTE_PAINTERS[norm]);
}

export function getZzzPlaceholder(): Texture {
  return cached('zzz_glyph', zzzGlyph);
}

/** Tile keys in map GID order (GID 1 is the first entry). */
const TILE_KEYS = [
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

export function getTilePlaceholder(tileId: string | number): Texture {
  if (typeof tileId === 'number') {
    return getTilePlaceholder(TILE_KEYS[tileId % TILE_KEYS.length]);
  }
  const norm = tileId.startsWith('tile_') ? tileId.slice(5) : tileId;
  if (!Object.hasOwn(TILE_PAINTERS, norm)) return getTilePlaceholder('grass_0');
  return cached(`tile:${norm}`, TILE_PAINTERS[norm]);
}

/** The first 16 map tiles laid out as a 4×4 sheet. */
function paintTilesetForest(): PixelCanvas {
  const sheet = new PixelCanvas(128, 128);
  TILE_KEYS.slice(0, 16).forEach((key, i) => {
    sheet.stamp(TILE_PAINTERS[key](), (i % 4) * 32, Math.floor(i / 4) * 32);
  });
  return sheet;
}

const GENERAL_FACTORIES: Record<string, () => Texture> = {
  char_base: () => getCharacterPlaceholder(),
  char_clothing: () => getClothingPlaceholder(),
  tileset_forest: () => cached('tileset_forest', paintTilesetForest),
};

function lookup(key: string): Texture | undefined {
  if (Object.hasOwn(GENERAL_FACTORIES, key)) return GENERAL_FACTORIES[key]();
  if (Object.hasOwn(ICON_PAINTERS, key)) return cached(`icon:${key}`, ICON_PAINTERS[key]);
  if (Object.hasOwn(TILE_PAINTERS, key)) return getTilePlaceholder(key);
  if (key.startsWith('hat_')) return getHatPlaceholder(key);
  if (key.startsWith('emote_')) return getEmotePlaceholder(key);
  if (key.startsWith('tile_')) return getTilePlaceholder(key);
  if (key.startsWith('status_')) return lookup(key.slice(7));
  return getEmotePlaceholder(key) ?? getHatPlaceholder(key);
}

export function getPlaceholderTexture(key: string): Texture {
  return lookup(key) ?? getTilePlaceholder('grass_0');
}

// Backward-compatible lazy access proxy
export const PLACEHOLDER_TEXTURES: Record<string, Texture> = new Proxy(
  {} as Record<string, Texture>,
  {
    get(_target, prop: string) {
      if (prop === 'hat_flower') return getHatPlaceholder('flower')!;
      return getPlaceholderTexture(prop);
    },
  }
);
