import { BOULDER_VARIANTS, type BoulderSize } from './art/boulders';
import { COTTAGE_EAVE, COTTAGE_H } from './art/house';
import { behaviorOf } from '@lofi/shared';
import { Sprite, type Container } from 'pixi.js';
import type { AssetDef } from '@lofi/shared';
import { GID } from './starterMapData';
import type { ParsedTiledMap } from './tiled';
import { art } from './art/artTextures';
import { hash3 } from './art/pix';
import { tileVariant } from './art/pixelArt';
import {
  DIRT_VARIANTS,
  FLOOR_VARIANTS,
  GRASS_FLOWER_VARIANTS,
  GRASS_VARIANTS,
  CORNER,
  SAND_VARIANTS,
  STONE_VARIANTS,
  SIDE,
  WALL_VARIANTS,
  WATER_FRAMES,
  WATER_FRAME_MS,
  WATER_SPAN,
  type BankGround,
  SPILL_VARIANTS,
  type SpillGround,
} from './art/tiles';
import { BUSH_FRAMES, BUSH_FRAME_MS, BUSH_SHAKE_FRAME_MS, BUSH_SHAKE_MS, BUSH_VARIANTS, BUSH_SIZES, type BushSize } from './art/bushes';
import { TALL_GRASS_FRAMES, TALL_GRASS_H, TALL_GRASS_PARTED, TALL_GRASS_VARIANTS, TALL_GRASS_W, tallGrassFrame } from './art/tallGrass';
import { WOOD_WALL_SIZES, isWoodWall, wallLook, type WoodWallKind } from './art/woodWalls';
import { bankAt, isWater, neighbourMask } from '../systems/shore';
import {
  CAMPFIRE_FRAMES,
  CAMPFIRE_FRAME_MS,
  CAMPFIRE_H,
  LANTERN_POST_H,
  FLOWER_KINDS,
  SWAY_FRAMES_SMALL,
  SWAY_FRAME_MS_SMALL,
  TUFT_VARIANTS,
} from './art/props';

export const SEAT_SORT_LIFT_PX = 10;

export type TileLayerName = 'ground' | 'decor' | 'entities';

interface Swayer {
  sprite: Sprite;
  kind: 'flower' | 'tuft';
  variant: number;
  phase: number;
  frame: number;
}

const isGrass = (gid: number) => gid === GID.GRASS_0 || gid === GID.GRASS_1;
/** Share of the map's tile corners inside a patch, and the patch grain in tiles. */
const PATCH_COVER = 0.32;
const PATCH_GRAIN = 3;

/** Smooth noise over tile corners, so patches are a few tiles across and the same on every load. */
function inPatch(x: number, y: number, seed: number): boolean {
  const gx = Math.floor(x / PATCH_GRAIN), gy = Math.floor(y / PATCH_GRAIN);
  const u = x / PATCH_GRAIN - gx, v = y / PATCH_GRAIN - gy;
  const n = (dx: number, dy: number) => hash3(gx + dx, gy + dy, seed);
  const value = (n(0, 0) * (1 - u) + n(1, 0) * u) * (1 - v) + (n(0, 1) * (1 - u) + n(1, 1) * u) * v;
  return value < PATCH_COVER + (hash3(x, y, seed + 1) - 0.5) * 0.2;
}

/** Which corners of tile (x, y) lie in a patch. */
export function patchMask(x: number, y: number, seed: number): number {
  return (
    (inPatch(x, y, seed) ? CORNER.NW : 0) |
    (inPatch(x + 1, y, seed) ? CORNER.NE : 0) |
    (inPatch(x + 1, y + 1, seed) ? CORNER.SE : 0) |
    (inPatch(x, y + 1, seed) ? CORNER.SW : 0)
  );
}

/** Fraction of open meadow that gets a tuft of tall grass. */
const TUFT_DENSITY = 0.045;

/**
 * The map's generated art: picks the picture for each tile (grass that isn't a stamp, shorelines where water meets land, a
 * spill of higher ground over lower, a rug with one border), and keeps the living things moving: water, foam, the
 * campfire, flowers and grass in the breeze. Everything animates on wall-clock time, so it holds up in a background tab.
 */
export class WorldArt {
  readonly waterSprites: Sprite[] = [];
  currentWaterFrame = 0;

  private water: { sprite: Sprite; variant: number }[] = [];
  private shores: { sprite: Sprite; mask: number }[] = [];
  private banks: { sprite: Sprite; mask: number; ground: BankGround }[] = [];
  private fires: { sprite: Sprite; phase: number; frame: number }[] = [];
  private swayers: Swayer[] = [];
  private bushes: { sprite: Sprite; variant: number; phase: number; size: BushSize; tiles: number[]; shakeUntil: number }[] = [];

  private grasses: { sprite: Sprite; variant: number; phase: number; tile: number; brushedAt: number }[] = [];
  private stoodOn: number | null = null;

  constructor(
    private readonly map: ParsedTiledMap,
    private readonly overlay: Container,
    private readonly still = false
  ) {}

  private at(layer: number[], x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.map.width || y >= this.map.height ? -1 : layer[y * this.map.width + x];
  }

  /** A building drawn over its whole footprint, from the tile at its front left corner. */
  private cottage(x: number, y: number, into: Container): Sprite {
    const { tileWidth, tileHeight } = this.map;
    return this.place(art.cottage(), x - COTTAGE_EAVE / tileWidth, y + 1 - COTTAGE_H / tileHeight, into, false);
  }

  /** A rock standing on its tile and reaching up (and, for the large one, right) from it. */
  private boulder(size: BoulderSize, x: number, y: number, into: Container): Sprite {
    const v = Math.floor(hash3(x, y, 14) * BOULDER_VARIANTS);
    const texture = art.boulder(size, v);
    return this.place(texture, x, y + 1 - texture.height / this.map.tileHeight, into, false);
  }

  private woodWall(kind: WoodWallKind, x: number, y: number, into: Container): Sprite {
    const look = wallLook((dx, dy) => isWoodWall(this.at(this.map.entities, x + dx, y + dy)));
    const { h } = WOOD_WALL_SIZES[kind];
    return this.place(art.woodWall(kind, look), x, y + 1 - h / this.map.tileHeight, into, false);
  }

  /** A bush stands on its tile's bottom edge; a large one spreads over the tile to its right too. */
  private bush(size: BushSize, x: number, y: number, into: Container): Sprite {
    const variant = Math.floor(hash3(x, y, 15) * BUSH_VARIANTS), phase = Math.floor(hash3(x, y, 16) * BUSH_FRAMES);
    const texture = art.bush(variant, 0, size);
    const { w, h } = BUSH_SIZES[size];
    const span = Math.floor(w / this.map.tileWidth);
    // the medium one overhangs its tile evenly on both sides
    const left = x - (w / this.map.tileWidth - span) / 2;
    const sprite = this.place(texture, left, y + 1 - h / this.map.tileHeight, into, false);
    const tiles = Array.from({ length: span }, (_, i) => y * this.map.width + x + i);
    this.bushes.push({ sprite, size, variant, phase, tiles, shakeUntil: 0 });
    return sprite;
  }

  /**
   * Tall grass: a row behind the middle of the tile and a row at its bottom edge, so whoever stands in it is waist deep.
   * Returns the front row, which the caller sorts by the tile's bottom.
   */
  private tallGrass(x: number, y: number, into: Container): Sprite {
    const { tileWidth, tileHeight } = this.map;
    const row = (seed: number, foot: number): Sprite => {
      const variant = Math.floor(hash3(x, y, seed) * TALL_GRASS_VARIANTS);
      const phase = Math.floor(hash3(x, y, seed + 1) * TALL_GRASS_FRAMES);
      // nudged off the grid; the sort height stays put
      const dx = Math.round((hash3(x, y, seed + 40) - 0.5) * 10) - (TALL_GRASS_W - tileWidth) / 2, dy = -Math.floor(hash3(x, y, seed + 41) * 6);
      const sprite = this.place(
        art.tallGrass(variant, 0), x + dx / tileWidth, y + (foot + dy - TALL_GRASS_H) / tileHeight, into, false);
      (sprite as any).footY = y * tileHeight + foot;
      sprite.zIndex = Math.round(y * tileHeight + foot);
      this.grasses.push({ sprite, variant, phase, tile: y * this.map.width + x, brushedAt: -Infinity });
      return sprite;
    };
    row(17, Math.round(tileWidth / 2));
    return row(19, tileHeight);
  }

  /** A piece of the lake, with its bank where it meets land and foam where it laps a pier. */
  private waterTile(x: number, y: number, into: Container): Sprite {
    const m = this.map;
    const look = (x % WATER_SPAN) + (y % WATER_SPAN) * WATER_SPAN;
    const sprite = this.place(art.water(look, this.currentWaterFrame), x, y, into);
    this.waterSprites.push(sprite);
    this.water.push({ sprite, variant: look });

    const pier = this.sides(m.ground, x, y, (g) => g === GID.PIER_PLANKS);
    if (pier) {
      const foam = this.place(art.shore(pier, this.currentWaterFrame), x, y, this.overlay);
      this.shores.push({ sprite: foam, mask: pier });
    }

    const { mask, kind } = bankAt(m.ground, m.width, m.height, x, y);
    if (mask) {
      const edge = this.place(art.bank(mask, this.currentWaterFrame, kind), x, y, this.overlay);
      this.banks.push({ sprite: edge, mask, ground: kind });
    }
    return sprite;
  }

  private place(texture: Sprite['texture'], x: number, y: number, into: Container, fit = true): Sprite {
    const sprite = new Sprite(texture);
    sprite.x = x * this.map.tileWidth;
    sprite.y = y * this.map.tileHeight;
    if (fit) {
      sprite.width = this.map.tileWidth;
      sprite.height = this.map.tileHeight;
    }
    into.addChild(sprite);
    return sprite;
  }

  /** Lay a patch over tile (x, y) if one reaches it. Patches go on before fringes, so path edges stay on top. */
  private patch(texture: (mask: number) => Sprite['texture'], x: number, y: number, seed: number): void {
    const mask = patchMask(x, y, seed);
    if (mask) this.place(texture(mask), x, y, this.overlay);
  }

  /** Meadow tile with any deeper-grass patch over it. */
  private meadow(texture: Sprite['texture'], x: number, y: number, into: Container): Sprite {
    const sprite = this.place(texture, x, y, into);
    this.patch(art.grassPatch, x, y, 1200);
    return sprite;
  }

  /** Bare earth: its blotches, then whatever lies higher spilling over from the tiles round it. */
  private earth(texture: Sprite['texture'], x: number, y: number, into: Container): Sprite {
    const sprite = this.place(texture, x, y, into);
    this.patch(art.dirtPatch, x, y, 1300);
    const { ground, width, height } = this.map;
    const variant = Math.floor(hash3(x, y, 4) * SPILL_VARIANTS);
    // sand lies lowest, then dirt, then meadow
    const higher: [SpillGround, (gid: number) => boolean][] = [['grass', isGrass]];
    if (this.at(ground, x, y) === GID.SAND_PATH) higher.unshift(['dirt', (gid) => gid === GID.DIRT_PATH]);
    for (const [kind, test] of higher) {
      const mask = neighbourMask(ground, width, height, x, y, test);
      if (mask) this.place(art.spill(mask, kind, variant), x, y, this.overlay);
    }
    return sprite;
  }

  /** Mask of the sides of (x, y) whose neighbour satisfies `test`. */
  private sides(layer: number[], x: number, y: number, test: (gid: number) => boolean): number {
    const n = (dx: number, dy: number) => test(this.at(layer, x + dx, y + dy));
    return (n(0, -1) ? SIDE.N : 0) | (n(1, 0) ? SIDE.E : 0) | (n(0, 1) ? SIDE.S : 0) | (n(-1, 0) ? SIDE.W : 0);
  }

  /**
   * Draw tile (x, y) of `layer` from a catalog AssetDef when it uses a built-in
   * procedural world generator, returning its sprite or null if unhandled.
   */
  tileFromDef(
    layer: TileLayerName,
    def: AssetDef,
    x: number,
    y: number,
    into: Container
  ): Sprite | null {
    const gen = behaviorOf(def);
    if (!gen) return null;

    const m = this.map;
    const pick = (n: number, seed: number) => Math.floor(hash3(x, y, seed) * n);
    const variant = (key: (v: number) => string, common: number, seed: number) => tileVariant(key, common, x, y, seed);

    if (layer === 'ground') {
      switch (gen) {
        case 'proc:grass_0':
          return this.meadow(art.grass(variant((v) => `grass:${v}`, GRASS_VARIANTS, 1)), x, y, into);
        case 'proc:grass_1':
          return this.meadow(art.grassFlowers(variant((v) => `grassFlowers:${v}`, GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case 'proc:dirt_path': return this.earth(art.dirt(variant((v) => `dirt:${v}`, DIRT_VARIANTS, 3)), x, y, into);
        case 'proc:sand_path':
          return this.earth(art.sand(variant((v) => `sand:${v}`, SAND_VARIANTS, 12)), x, y, into);
        case 'proc:water_0':
        case 'proc:water_1':
          return this.waterTile(x, y, into);
        case 'proc:wooden_floor':
          return this.place(art.floor(variant((v) => `floor:${v}`, FLOOR_VARIANTS, 6)), x, y, into);
        case 'proc:pier_planks':
          {
          const mask = this.sides(m.ground, x, y, isWater);
          const look = variant((v) => (v ? `pier:${mask}:${v}` : `pier:${mask}`), 1, 11);
          return this.place(art.pier(mask, look), x, y, into);
        }
        default:
          return null;
      }
    }

    if (layer === 'decor') {
      if (gen === 'proc:stepping_stone') return this.place(art.steppingStone(variant((v) => `stone:${v}`, STONE_VARIANTS, 13)), x, y, into);
      if (gen === 'proc:rug') {
        const rugGid = def.gid ?? GID.RUG;
        return this.place(art.rug(this.sides(m.decor, x, y, (g) => g !== rugGid)), x, y, into);
      }
      if (gen === 'proc:flower') {
        const kind = pick(FLOWER_KINDS, 7);
        const phase = pick(SWAY_FRAMES_SMALL, 8);
        const sprite = this.place(art.flower(kind, 0), x, y, into);
        this.swayers.push({ sprite, kind: 'flower', variant: kind, phase, frame: 0 });
        return sprite;
      }
      return null;
    }

    // entities: sort by baseY from the asset definition
    let sprite: Sprite | null = null;
    switch (gen) {
      case 'proc:wall':
        sprite = this.place(art.wall(variant((v) => `wall:${v}`, WALL_VARIANTS, 9)), x, y, into);
        break;
      case 'proc:wall_wood':
      case 'proc:wall_wood_window':
      case 'proc:wall_wood_low':
        sprite = this.woodWall(gen.slice(5) as WoodWallKind, x, y, into);
        break;
      case 'proc:tall_grass':
        sprite = this.tallGrass(x, y, into);
        break;
      case 'proc:bush':
        sprite = this.bush('small', x, y, into);
        break;
      case 'proc:bush_medium':
        sprite = this.bush('medium', x, y, into);
        break;
      case 'proc:bush_large':
        sprite = this.bush('large', x, y, into);
        break;
      case 'proc:boulder_small':
        sprite = this.boulder('small', x, y, into);
        break;
      case 'proc:boulder_medium':
        sprite = this.boulder('medium', x, y, into);
        break;
      case 'proc:boulder_large':
        sprite = this.boulder('large', x, y, into);
        break;
      case 'proc:cottage':
        sprite = this.cottage(x, y, into);
        break;
      case 'proc:door':
        sprite = this.place(art.door(), x, y, into);
        break;
      case 'proc:log_seat':
        sprite = this.place(art.logSeat(), x, y, into);
        break;
      case 'proc:stool':
        sprite = this.place(art.stool(), x, y, into);
        break;
      case 'proc:bench':
        sprite = this.place(art.bench(), x, y, into);
        break;
      case 'proc:campfire': {
        sprite = this.place(art.campfire(0), x, y + 1 - def.size.h / m.tileHeight, into, false);
        this.fires.push({ sprite, phase: pick(CAMPFIRE_FRAMES, 10), frame: 0 });
        break;
      }
      case 'proc:lantern_post':
        sprite = this.place(art.lanternPost(), x, y + 1 - def.size.h / m.tileHeight, into, false);
        break;
      default:
        return null;
    }

    const lift = def.size.h - def.baseY;
    const footY = (y + 1) * m.tileHeight - lift;
    (sprite as any).footY = footY;
    sprite.zIndex = Math.round(footY);
    return sprite;
  }

  /**
   * Draw tile (x, y) of `layer` with generated art and return its sprite, or null if the tile isn't one this draws (the
   * caller then draws it as a plain tile). Entity sprites get their sort height so they pass in front of and behind players.
   */
  tile(layer: TileLayerName, gid: number, x: number, y: number, into: Container): Sprite | null {
    const m = this.map;
    const pick = (n: number, seed: number) => Math.floor(hash3(x, y, seed) * n);
    const variant = (key: (v: number) => string, common: number, seed: number) => tileVariant(key, common, x, y, seed);

    if (layer === 'ground') {
      switch (gid) {
        case GID.GRASS_0:
          return this.meadow(art.grass(variant((v) => `grass:${v}`, GRASS_VARIANTS, 1)), x, y, into);
        case GID.GRASS_1:
          return this.meadow(art.grassFlowers(variant((v) => `grassFlowers:${v}`, GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case GID.DIRT_PATH: return this.earth(art.dirt(variant((v) => `dirt:${v}`, DIRT_VARIANTS, 3)), x, y, into);
        case GID.SAND_PATH:
          return this.earth(art.sand(variant((v) => `sand:${v}`, SAND_VARIANTS, 12)), x, y, into);
        case GID.WATER_0:
        case GID.WATER_1:
          return this.waterTile(x, y, into);
        case GID.WOODEN_FLOOR:
          return this.place(art.floor(variant((v) => `floor:${v}`, FLOOR_VARIANTS, 6)), x, y, into);
        case GID.PIER_PLANKS:
          {
          const mask = this.sides(m.ground, x, y, isWater);
          const look = variant((v) => (v ? `pier:${mask}:${v}` : `pier:${mask}`), 1, 11);
          return this.place(art.pier(mask, look), x, y, into);
        }
        default:
          return null;
      }
    }

    if (layer === 'decor') {
      if (gid === GID.STEPPING_STONE) return this.place(art.steppingStone(variant((v) => `stone:${v}`, STONE_VARIANTS, 13)), x, y, into);
      if (gid === GID.RUG) {
        return this.place(art.rug(this.sides(m.decor, x, y, (g) => g !== GID.RUG)), x, y, into);
      }
      if (gid === GID.FLOWER) {
        const kind = pick(FLOWER_KINDS, 7), phase = pick(SWAY_FRAMES_SMALL, 8);
        const sprite = this.place(art.flower(kind, 0), x, y, into);
        this.swayers.push({ sprite, kind: 'flower', variant: kind, phase, frame: 0 });
        return sprite;
      }
      return null;
    }

    // entities: they sort by their feet
    let sprite: Sprite | null = null;
    switch (gid) {
      case GID.WALL:
        sprite = this.place(art.wall(variant((v) => `wall:${v}`, WALL_VARIANTS, 9)), x, y, into);
        break;
      case GID.WALL_WOOD:
        sprite = this.woodWall('wall_wood', x, y, into);
        break;
      case GID.WALL_WOOD_WINDOW:
        sprite = this.woodWall('wall_wood_window', x, y, into);
        break;
      case GID.WALL_WOOD_LOW:
        sprite = this.woodWall('wall_wood_low', x, y, into);
        break;
      case GID.TALL_GRASS:
        sprite = this.tallGrass(x, y, into);
        break;
      case GID.BUSH:
        sprite = this.bush('small', x, y, into);
        break;
      case GID.BUSH_MEDIUM:
        sprite = this.bush('medium', x, y, into);
        break;
      case GID.BUSH_LARGE:
        sprite = this.bush('large', x, y, into);
        break;
      case GID.BOULDER_SMALL:
        sprite = this.boulder('small', x, y, into);
        break;
      case GID.BOULDER_MEDIUM:
        sprite = this.boulder('medium', x, y, into);
        break;
      case GID.BOULDER_LARGE:
        sprite = this.boulder('large', x, y, into);
        break;
      case GID.COTTAGE:
        sprite = this.cottage(x, y, into);
        break;
      case GID.DOOR:
        sprite = this.place(art.door(), x, y, into);
        break;
      case GID.LOG_SEAT:
        sprite = this.place(art.logSeat(), x, y, into);
        break;
      case GID.STOOL:
        sprite = this.place(art.stool(), x, y, into);
        break;
      case GID.BENCH:
        sprite = this.place(art.bench(), x, y, into);
        break;
      case GID.CAMPFIRE: {
        // taller than its tile: the flames rise above it, the base fills the tile
        sprite = this.place(art.campfire(0), x, y + 1 - CAMPFIRE_H / m.tileHeight, into, false);
        this.fires.push({ sprite, phase: pick(CAMPFIRE_FRAMES, 10), frame: 0 });
        break;
      }
      case GID.LANTERN_POST:
        sprite = this.place(art.lanternPost(), x, y + 1 - LANTERN_POST_H / m.tileHeight, into, false);
        break;
      default:
        return null;
    }
    // low seats sort above their bottom edge so whoever sits on them is drawn in front
    const lift = gid === GID.LOG_SEAT || gid === GID.STOOL || gid === GID.BENCH ? SEAT_SORT_LIFT_PX : 0;
    const footY = (y + 1) * m.tileHeight - lift;
    (sprite as any).footY = footY;
    sprite.zIndex = Math.round(footY);
    return sprite;
  }

  /** Tufts of tall grass on open meadow, so a field has something moving in it. */
  scatterTufts(into: Container): void {
    const m = this.map;
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        const i = y * m.width + x;
        if (m.ground[i] !== GID.GRASS_0 || m.decor[i] > 0 || m.entities[i] > 0 || m.canopy[i] > 0) continue;
        if (hash3(x, y, 555) >= TUFT_DENSITY) continue;
        const variant = Math.floor(hash3(x, y, 556) * TUFT_VARIANTS), phase = Math.floor(hash3(x, y, 557) * SWAY_FRAMES_SMALL);
        const sprite = this.place(art.tuft(variant, 0), x, y, into);
        this.swayers.push({ sprite, kind: 'tuft', variant, phase, frame: 0 });
      }
    }
  }

  /** Someone brushed through the bush or tall grass on tile (x, y): it moves for a moment. */
  rustle(x: number, y: number, nowMs: number): void {
    for (const b of this.bushes) if (b.tiles.includes(y * this.map.width + x)) b.shakeUntil = nowMs + BUSH_SHAKE_MS;
    for (const g of this.grasses) if (g.tile === y * this.map.width + x) g.brushedAt = nowMs;
  }

  /**
   * The tile someone has their feet on, or null. Its grass stays pushed apart for as long as they are there, and
   * springs back once they leave.
   */
  stand(tile: { x: number; y: number } | null, nowMs: number): void {
    const at = tile ? tile.y * this.map.width + tile.x : null;
    if (at === this.stoodOn) return;
    for (const g of this.grasses) if (g.tile === this.stoodOn) g.brushedAt = nowMs;
    this.stoodOn = at;
  }

  update(nowMs: number): void {
    if (this.still) {
      for (const g of this.grasses) g.sprite.texture = art.tallGrass(g.variant, g.tile === this.stoodOn ? TALL_GRASS_PARTED : 0);
      return;
    }

    const wf = Math.floor(nowMs / WATER_FRAME_MS) % WATER_FRAMES;
    if (wf !== this.currentWaterFrame) {
      this.currentWaterFrame = wf;
      for (const w of this.water) w.sprite.texture = art.water(w.variant, wf);
      for (const s of this.shores) s.sprite.texture = art.shore(s.mask, wf);
      for (const b of this.banks) b.sprite.texture = art.bank(b.mask, wf, b.ground);
    }

    const gust = Math.floor(nowMs / BUSH_FRAME_MS);
    const shake = Math.floor(nowMs / BUSH_SHAKE_FRAME_MS);
    for (const b of this.bushes) {
      b.sprite.texture = art.bush(b.variant, ((nowMs < b.shakeUntil ? shake : gust) + b.phase) % BUSH_FRAMES, b.size);
    }

    for (const g of this.grasses) {
      const frame = g.tile === this.stoodOn ? TALL_GRASS_PARTED : tallGrassFrame(nowMs, g.phase, g.brushedAt);
      g.sprite.texture = art.tallGrass(g.variant, frame);
    }

    for (const f of this.fires) {
      const frame = (Math.floor(nowMs / CAMPFIRE_FRAME_MS) + f.phase) % CAMPFIRE_FRAMES;
      if (frame !== f.frame) {
        f.frame = frame;
        f.sprite.texture = art.campfire(frame);
      }
    }

    const sway = Math.floor(nowMs / SWAY_FRAME_MS_SMALL);
    for (const s of this.swayers) {
      const frame = (sway + s.phase) % SWAY_FRAMES_SMALL;
      if (frame !== s.frame) {
        s.frame = frame;
        s.sprite.texture = s.kind === 'flower' ? art.flower(s.variant, frame) : art.tuft(s.variant, frame);
      }
    }
  }
}
