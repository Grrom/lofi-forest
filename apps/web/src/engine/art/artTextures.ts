import { woodWall, type WallLook, type WoodWallKind } from './woodWalls';
import { bush, type BushSize } from './bushes';
import { tallGrass } from './tallGrass';
import { cottage } from './house';
import { boulder, type BoulderSize } from './boulders';
import { BufferImageSource, Texture } from 'pixi.js';
import type { Pix } from './pix';
import { pictureOverride } from './pixelArt';
import * as tiles from './tiles';
import * as props from './props';
import * as groundDecor from './groundDecor';
import * as icons from './icons';

const cache = new Map<string, Texture>();

/** Turn painted pixels into a texture, once per key. Pixel art: no smoothing. */
export function textureOf(key: string, make: () => Pix): Texture {
  let t = cache.get(key);
  if (!t) {
    // An asset's own pixels win over the built-in painter
    const p = pictureOverride(key) ?? make();
    const source = new BufferImageSource({
      resource: p.data,
      width: p.w,
      height: p.h,
      alphaMode: 'premultiply-alpha-on-upload',
    });
    source.scaleMode = 'nearest';
    t = new Texture({ source });
    cache.set(key, t);
  }
  return t;
}

/** Redraw on next use, leaving existing textures alive for sprites that hold them. */
export function forgetArtTextures(): void {
  cache.clear();
}

export function clearArtTextures(): void {
  for (const t of cache.values()) t.destroy(true);
  cache.clear();
}

/** Every generated texture the world draws, by what it is. Each is made on first use and kept. */
export const art = {
  zzzGlyph: () => textureOf('zzzGlyph', () => icons.zzzGlyph()),
  grass: (v: number) => textureOf(`grass:${v}`, () => tiles.grass(v)),
  grassField: (cell: number) => textureOf(`grassField:${cell}`, () => tiles.grassField(cell)),
  grassFlowers: (v: number) => textureOf(`grassFlowers:${v}`, () => tiles.grassFlowers(v)),
  dirt: (v: number) => textureOf(`dirt:${v}`, () => tiles.dirt(v)),
  dirtField: (cell: number) => textureOf(`dirtField:${cell}`, () => tiles.dirtField(cell)),
  spill: (mask: number, ground: tiles.SpillGround, v = 0) =>
    textureOf(`spill:${ground}:${mask}:${v}`, () => tiles.spill(mask, ground, v)),
  sand: (v: number) => textureOf(`sand:${v}`, () => tiles.sand(v)),
  sandField: (cell: number) => textureOf(`sandField:${cell}`, () => tiles.sandField(cell)),
  bush: (v: number, f: number, size: BushSize = 'small', gust: 0 | 1 | 2 = 0) =>
    textureOf(
      gust ? `${size === 'small' ? 'bush' : `bush_${size}`}:g${gust}:${v}:${f}` : `${size === 'small' ? 'bush' : `bush_${size}`}:${v}:${f}`,
      () => bush(v, f, size, gust)
    ),
  tallGrass: (v: number, f: number, gust: 0 | 1 | 2 = 0) =>
    textureOf(
      gust ? `tall_grass:g${gust}:${v}:${f}` : `tall_grass:${v}:${f}`,
      () => tallGrass(v, f, gust)
    ),
  woodWall: (kind: WoodWallKind, look: WallLook = 'front') =>
    textureOf(`${kind}:${look}`, () => woodWall(kind, look)),
  boulder: (size: BoulderSize, v: number) => textureOf(`boulder_${size}:${v}`, () => boulder(size, v)),
  /** An asset with its own cottage picture but none for daytime shows that one around the clock. */
  cottage: (lit = true) =>
    textureOf(lit ? 'cottage' : 'cottage:day', () => (lit ? undefined : pictureOverride('cottage')) ?? cottage(lit)),
  steppingStone: (v: number) => textureOf(`stone:${v}`, () => tiles.steppingStone(v)),
  grassPatch: (mask: number) => textureOf(`grassPatch:${mask}`, () => tiles.grassPatch(mask)),
  grassSunPatch: (mask: number) => textureOf(`grassSunPatch:${mask}`, () => tiles.grassSunPatch(mask)),
  dirtPatch: (mask: number) => textureOf(`dirtPatch:${mask}`, () => tiles.dirtPatch(mask)),
  sandPatch: (mask: number) => textureOf(`sandPatch:${mask}`, () => tiles.sandPatch(mask)),
  water: (v: number, f: number) => textureOf(`water:${v}:${f}`, () => tiles.water(v, f)),
  bank: (mask: number, f: number, ground: tiles.BankGround) =>
    textureOf(`bank:${ground}:${mask}:${f}`, () => tiles.bank(mask, f, ground)),
  shore: (mask: number, f: number) => textureOf(`shore:${mask}:${f}`, () => tiles.shore(mask, f)),
  floor: (v = 0) => textureOf(`floor:${v}`, () => tiles.woodenFloor(v)),
  wall: (v = 0) => textureOf(`wall:${v}`, () => tiles.wall(v)),
  door: () => textureOf('door', () => tiles.door()),
  // accents (v > 0) exist only as asset pictures
  pier: (mask: number, v = 0) => textureOf(v ? `pier:${mask}:${v}` : `pier:${mask}`, () => tiles.pier(mask)),
  rug: (mask: number) => textureOf(`rug:${mask}`, () => tiles.rug(mask)),
  logSeat: (v = 0) => textureOf(v ? `logSeat:${v}` : 'logSeat', () => props.logSeat(v)),
  stool: () => textureOf('stool', () => props.stool()),
  bench: () => textureOf('bench', () => props.bench()),
  campfire: (f: number) => textureOf(`campfire:${f}`, () => props.campfire(f)),
  /** The campfire by day: stones, ash and logs with the fire out. */
  /** The campfire guttering in the rain. */
  campfireLow: (f: number) => textureOf(`campfire:low:${f}`, () => props.campfireLow(f)),
  campfireOut: () => textureOf('campfire:out', () => props.campfireOut()),
  /** The campfire's base alone, 32 x 32, for places that need a plain tile. */
  campfireTile: () => textureOf('campfire:tile', () => props.campfire(0).crop(0, props.CAMPFIRE_H - tiles.TILE, tiles.TILE, tiles.TILE)),
  lanternPost: (lit = true, mossy = false) =>
    textureOf(
      mossy ? (lit ? 'lantern_post:mossy' : 'lantern_post:mossy:day') : lit ? 'lantern_post' : 'lantern_post:day',
      () => props.lanternPost(lit, mossy)
    ),
  flower: (kind: number, f: number, gust: 0 | 1 | 2 = 0) =>
    textureOf(gust ? `flower:g${gust}:${kind}:${f}` : `flower:${kind}:${f}`, () => props.flower(kind, f, gust)),
  tuft: (v: number, f: number, gust: 0 | 1 | 2 = 0) =>
    textureOf(gust ? `tuft:g${gust}:${v}:${f}` : `tuft:${v}:${f}`, () => props.tuft(v, f, gust)),
  woodlandFloor: (v: number) => textureOf(`woodlandFloor:${v}`, () => groundDecor.woodlandFloor(v)),
  pathAccent: (v: number) => textureOf(`pathAccent:${v}`, () => groundDecor.pathAccent(v)),
  meadowSprig: (v: number, f: number, gust: 0 | 1 | 2 = 0) =>
    textureOf(gust ? `meadowSprig:g${gust}:${v}:${f}` : `meadowSprig:${v}:${f}`, () => groundDecor.meadowSprig(v, f, gust)),
};

/** An icon's frames as textures, with the order and pace to show them in. */
export interface IconAnim {
  textures: Texture[];
  seq: number[];
  frameMs: number;
}

const anims = new Map<string, IconAnim>();

function animOf(key: string, make: () => icons.IconSet): IconAnim {
  let a = anims.get(key);
  if (!a) {
    const set = make();
    a = { textures: set.frames.map((f, i) => textureOf(`${key}:${i}`, () => f)), seq: set.seq, frameMs: set.frameMs };
    anims.set(key, a);
  }
  return a;
}

export const emoteAnim = (id: keyof typeof icons.EMOTE_ICONS) => animOf(`emote:${id}`, icons.EMOTE_ICONS[id]);
export const statusAnim = (id: keyof typeof icons.STATUS_ICONS) => animOf(`status:${id}`, icons.STATUS_ICONS[id]);

/** The frame of an icon animation to show at a moment. */
export function animFrameAt(a: IconAnim, nowMs: number, phase = 0): Texture {
  const step = Math.floor(nowMs / a.frameMs) + phase;
  return a.textures[a.seq[((step % a.seq.length) + a.seq.length) % a.seq.length]];
}

export const hatOverlay = (id: keyof typeof icons.HAT_OVERLAYS) => textureOf(`hat:${id}`, icons.HAT_OVERLAYS[id]);
