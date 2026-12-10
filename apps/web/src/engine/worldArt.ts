import { BOULDER_VARIANTS, type BoulderSize } from './art/boulders';
import { COTTAGE_EAVE, COTTAGE_H } from './art/house';
import { behaviorOf } from '@lofi/shared';
import { Sprite, type Container } from 'pixi.js';
import type { AssetDef } from '@lofi/shared';
import { GID } from './starterMapData';
import { DEFAULT_WIND_PROFILE, evaluateWind, type GustLevel, type WindProfile } from './wind';
import { foliageHeaviness, heavyFoliageTint, heavySwayFactor } from './storm';
import type { ParsedTiledMap } from './tiled';
import { art } from './art/artTextures';
import { FIRE_LIGHT_SEED, computeLampActivation, fireLevelFor, shouldLampBeLit, type FireLevel } from './ambientFx';
import type { DayNightState } from './dayNight';
import { hash3 } from './art/pix';
import { pictureOverride, tileVariant } from './art/pixelArt';
import {
  DIRT_SPAN,
  DIRT_VARIANTS,
  FLOOR_VARIANTS,
  GRASS_FLOWER_VARIANTS,
  GRASS_SPAN,
  GRASS_VARIANTS,
  CORNER,
  SAND_SPAN,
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
import { TALL_GRASS_FRAMES, TALL_GRASS_FRAME_MS, TALL_GRASS_H, TALL_GRASS_PARTED, TALL_GRASS_VARIANTS, TALL_GRASS_W, tallGrassFrame } from './art/tallGrass';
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
  LOG_SEAT_VARIANTS,
  TUFT_VARIANTS,
} from './art/props';
import {
  MEADOW_SPRIG_VARIANTS,
  PATH_ACCENT_VARIANTS,
  WOODLAND_FLOOR_VARIANTS,
} from './art/groundDecor';

export const SEAT_SORT_LIFT_PX = 10;

/** Deterministic mossy lantern post selection: riverside & woodland posts naturally grow moss and ivy. */
export function isMossyLanternPost(
  map: ParsedTiledMap,
  x: number,
  y: number
): boolean {
  const at = (layer: number[], tx: number, ty: number) =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height ? 0 : layer[ty * map.width + tx] ?? 0;

  // Keep lamps right beside a cottage frontage neat & tended
  for (let dy = -3; dy <= 1; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (at(map.entities, x + dx, y + dy) === GID.COTTAGE) return false;
    }
  }
  // Riverside / bridge-side lamps always gather lush damp moss
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const g = at(map.ground, x + dx, y + dy);
      if (g === GID.WATER_0 || g === GID.WATER_1 || g === GID.PIER_PLANKS) return true;
    }
  }
  return hash3(x, y, 313) < 0.5;
}


export type TileLayerName = 'ground' | 'decor' | 'entities';

interface Swayer {
  sprite: Sprite;
  kind: 'flower' | 'tuft' | 'sprig';
  variant: number;
  phase: number;
  phaseAcc: number;
  frame: number;
  gust: GustLevel;
  tileX: number;
}

const isGrass = (gid: number) => gid === GID.GRASS_0 || gid === GID.GRASS_1;
/** Share of the map's tile corners inside a patch, and the patch grain in tiles. */
const PATCH_COVER = 0.32;
const PATCH_GRAIN = 3;

/** Smooth noise over tile corners, so patches are a few tiles across and the same on every load. */
function inPatch(x: number, y: number, seed: number, grain = PATCH_GRAIN, cover = PATCH_COVER): boolean {
  const gx = Math.floor(x / grain), gy = Math.floor(y / grain);
  const u = x / grain - gx, v = y / grain - gy;
  const n = (dx: number, dy: number) => hash3(gx + dx, gy + dy, seed);
  const value = (n(0, 0) * (1 - u) + n(1, 0) * u) * (1 - v) + (n(0, 1) * (1 - u) + n(1, 1) * u) * v;
  return value < cover + (hash3(x, y, seed + 1) - 0.5) * 0.18;
}

/** Which corners of tile (x, y) lie in a patch (optional `allowCorner` keeps patches smoothly away from path edges). */
export function patchMask(
  x: number,
  y: number,
  seed: number,
  grain = PATCH_GRAIN,
  cover = PATCH_COVER,
  allowCorner?: (cx: number, cy: number) => boolean
): number {
  const ok = (cx: number, cy: number) => (!allowCorner || allowCorner(cx, cy)) && inPatch(cx, cy, seed, grain, cover);
  return (
    (ok(x, y) ? CORNER.NW : 0) |
    (ok(x + 1, y) ? CORNER.NE : 0) |
    (ok(x + 1, y + 1) ? CORNER.SE : 0) |
    (ok(x, y + 1) ? CORNER.SW : 0)
  );
}

/** Fraction of open meadow that gets a tuft of tall grass. */
const TUFT_DENSITY = 0.062;
const MEADOW_SPRIG_DENSITY = 0.04;
const WOODLAND_FLOOR_DENSITY = 0.62;
const PATH_ACCENT_DENSITY = 0.3;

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
  private firesLit = true;
  private fireLevel: FireLevel = 'full';
  private swayers: Swayer[] = [];
  private bushes: { sprite: Sprite; variant: number; phase: number; phaseAcc: number; frame: number; gust: GustLevel; size: BushSize; tiles: number[]; tileX: number; shakeUntil: number }[] = [];

  private grasses: { sprite: Sprite; variant: number; phase: number; phaseAcc: number; gust: GustLevel; tile: number; brushedAt: number }[] = [];
  private stoodOn: number | null = null;
  private lastUpdateMs: number | null = null;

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
    this.bushes.push({ sprite, size, variant, phase, phaseAcc: phase, frame: -1, gust: 0, tiles, tileX: x, shakeUntil: 0 });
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
      this.grasses.push({ sprite, variant, phase, phaseAcc: phase, gust: 0, tile: y * this.map.width + x, brushedAt: -Infinity });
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

  /** True only if all 4 tiles touching corner (cx, cy) are grass, so patches taper cleanly before path/water edges. */
  private isGrassCorner(cx: number, cy: number): boolean {
    const g = this.map.ground;
    return (
      isGrass(this.at(g, cx - 1, cy - 1)) &&
      isGrass(this.at(g, cx, cy - 1)) &&
      isGrass(this.at(g, cx - 1, cy)) &&
      isGrass(this.at(g, cx, cy))
    );
  }

  /** Meadow tile with 100%-opaque cel-shaded sunlit clearings and cool deeper-grass hollows. */
  private meadow(texture: Sprite['texture'], x: number, y: number, into: Container): Sprite {
    const sprite = this.place(texture, x, y, into);
    const allow = (cx: number, cy: number) => this.isGrassCorner(cx, cy);
    const sunMask = patchMask(x, y, 1250, 4, 0.22, allow);
    if (sunMask) this.place(art.grassSunPatch(sunMask), x, y, this.overlay);
    const shadeMask = patchMask(x, y, 1200, PATCH_GRAIN, PATCH_COVER, allow);
    if (shadeMask) this.place(art.grassPatch(shadeMask), x, y, this.overlay);
    return sprite;
  }

  /** Continuous 4x4 seamless meadow turf so neighbouring grass tiles never show a straight 32px seam. */
  private grassTexture(x: number, y: number): Sprite['texture'] {
    const cell = (((x % GRASS_SPAN) + GRASS_SPAN) % GRASS_SPAN) + (((y % GRASS_SPAN) + GRASS_SPAN) % GRASS_SPAN) * GRASS_SPAN;
    return art.grassField(cell);
  }

  /** True only if all 4 tiles touching corner (cx, cy) match `gid`, preventing 90° patch cutoffs at transitions. */
  private isUniformGroundCorner(cx: number, cy: number, gid: number): boolean {
    const g = this.map.ground;
    return (
      this.at(g, cx - 1, cy - 1) === gid &&
      this.at(g, cx, cy - 1) === gid &&
      this.at(g, cx - 1, cy) === gid &&
      this.at(g, cx, cy) === gid
    );
  }

  private dirtTexture(x: number, y: number): Sprite['texture'] {
    const cell = (((x % DIRT_SPAN) + DIRT_SPAN) % DIRT_SPAN) + (((y % DIRT_SPAN) + DIRT_SPAN) % DIRT_SPAN) * DIRT_SPAN;
    return art.dirtField(cell);
  }

  private sandTexture(x: number, y: number): Sprite['texture'] {
    const cell = (((x % SAND_SPAN) + SAND_SPAN) % SAND_SPAN) + (((y % SAND_SPAN) + SAND_SPAN) % SAND_SPAN) * SAND_SPAN;
    return art.sandField(cell);
  }

  /** Bare earth: soft seamless hollows, then whatever lies higher spilling smoothly over from neighbouring tiles. */
  private earth(texture: Sprite['texture'], x: number, y: number, into: Container): Sprite {
    const sprite = this.place(texture, x, y, into);
    const { ground, width, height } = this.map;
    const here = this.at(ground, x, y);
    const earthMask = patchMask(x, y, 1300, PATCH_GRAIN, PATCH_COVER, (cx, cy) =>
      this.isUniformGroundCorner(cx, cy, here)
    );
    if (earthMask) {
      const patchTex = here === GID.SAND_PATH ? art.sandPatch(earthMask) : art.dirtPatch(earthMask);
      this.place(patchTex, x, y, this.overlay);
    }
    const variant = Math.floor(hash3(x, y, 4) * SPILL_VARIANTS);
    // sand lies lowest, then dirt, then meadow
    const higher: [SpillGround, (gid: number) => boolean][] = [['grass', isGrass]];
    if (here === GID.SAND_PATH) higher.unshift(['dirt', (gid) => gid === GID.DIRT_PATH]);
    for (const [kind, test] of higher) {
      const mask = neighbourMask(ground, width, height, x, y, test);
      if (mask) this.place(art.spill(mask, kind, variant), x, y, this.overlay);
    }
    return sprite;
  }

  /** Pick among the 3 cozy log seat variations when catalog variants are loaded (keeps starter-map fallback clean). */
  private logSeatLook(x: number, y: number): number {
    if (!pictureOverride('logSeat:1')) return 0;
    return Math.floor(hash3(x, y, 120) * LOG_SEAT_VARIANTS);
  }

  /** Pick weathered & mossy wooden bridge tile variants (~62% lush mossy planks when catalog variants exist). */
  private pierLook(mask: number, x: number, y: number): number {
    if (!pictureOverride(`pier:${mask}:4`)) {
      return tileVariant((v) => (v ? `pier:${mask}:${v}` : `pier:${mask}`), 1, x, y, 11);
    }
    const r = hash3(x, y, 114);
    const mossyChoices = [2, 4, 5];
    if (r < 0.62) {
      return mossyChoices[(x * 2 + y * 3 + Math.floor(hash3(x, y, 115) * 2)) % mossyChoices.length]!;
    }
    if (r < 0.8) {
      return hash3(x, y, 116) < 0.5 ? 1 : 3;
    }
    return 0;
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
          return this.meadow(this.grassTexture(x, y), x, y, into);
        case 'proc:grass_1':
          return this.meadow(art.grassFlowers(variant((v) => `grassFlowers:${v}`, GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case 'proc:dirt_path': return this.earth(this.dirtTexture(x, y), x, y, into);
        case 'proc:sand_path':
          return this.earth(this.sandTexture(x, y), x, y, into);
        case 'proc:water_0':
        case 'proc:water_1':
          return this.waterTile(x, y, into);
        case 'proc:wooden_floor':
          return this.place(art.floor(variant((v) => `floor:${v}`, FLOOR_VARIANTS, 6)), x, y, into);
        case 'proc:pier_planks': {
          const mask = this.sides(m.ground, x, y, isWater);
          const look = this.pierLook(mask, x, y);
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
        this.swayers.push({ sprite, kind: 'flower', variant: kind, phase, phaseAcc: phase, frame: -1, gust: 0, tileX: x });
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
        sprite = this.place(art.logSeat(this.logSeatLook(x, y)), x, y, into);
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
        sprite = this.place(art.lanternPost(true, isMossyLanternPost(m, x, y)), x, y + 1 - def.size.h / m.tileHeight, into, false);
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
          return this.meadow(this.grassTexture(x, y), x, y, into);
        case GID.GRASS_1:
          return this.meadow(art.grassFlowers(variant((v) => `grassFlowers:${v}`, GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case GID.DIRT_PATH: return this.earth(art.dirt(variant((v) => `dirt:${v}`, DIRT_VARIANTS, 3)), x, y, into);
        case GID.SAND_PATH:
          return this.earth(this.sandTexture(x, y), x, y, into);
        case GID.WATER_0:
        case GID.WATER_1:
          return this.waterTile(x, y, into);
        case GID.WOODEN_FLOOR:
          return this.place(art.floor(variant((v) => `floor:${v}`, FLOOR_VARIANTS, 6)), x, y, into);
        case GID.PIER_PLANKS: {
          const mask = this.sides(m.ground, x, y, isWater);
          const look = this.pierLook(mask, x, y);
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
        this.swayers.push({ sprite, kind: 'flower', variant: kind, phase, phaseAcc: phase, frame: -1, gust: 0, tileX: x });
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
        sprite = this.place(art.logSeat(this.logSeatLook(x, y)), x, y, into);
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
        sprite = this.place(art.lanternPost(true, isMossyLanternPost(m, x, y)), x, y + 1 - LANTERN_POST_H / m.tileHeight, into, false);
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

  /**
   * Tufts of tall grass on open meadow, plus micro-biome woodland floor overlays around trees & boulders,
   * swaying meadow sprigs (clover/dandelions), and subtle weathered accents along dirt & sand paths.
   */
  scatterTufts(into: Container): void {
    const m = this.map;
    const isWoodlandAnchor = (gid: number) =>
      gid === GID.TREE_TRUNK ||
      gid === GID.BOULDER_SMALL ||
      gid === GID.BOULDER_MEDIUM ||
      gid === GID.BOULDER_LARGE;

    const nearWoodlandAnchor = (tx: number, ty: number): boolean => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (isWoodlandAnchor(this.at(m.entities, tx + dx, ty + dy))) return true;
        }
      }
      return false;
    };

    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        const i = y * m.width + x;
        const g = m.ground[i];
        const hasDecor = m.decor[i] > 0;
        const hasEntity = m.entities[i] > 0;
        const hasCanopy = m.canopy[i] > 0;

        // 1. Dirt / sand path weathered accents (pebbles, stray grass blades, fallen twigs/leaves)
        if ((g === GID.DIRT_PATH || g === GID.SAND_PATH) && !hasDecor && !hasEntity) {
          if (hash3(x, y, 571) < PATH_ACCENT_DENSITY) {
            const v = Math.floor(hash3(x, y, 572) * PATH_ACCENT_VARIANTS);
            this.place(art.pathAccent(v), x, y, into);
          }
          continue;
        }

        if (!isGrass(g) || hasDecor) continue;

        // 2. Woodland floor micro-biome around tree trunks & boulders (moss, fallen leaves, mushrooms, twigs)
        const woodlandHere = !hasEntity && (hasCanopy || nearWoodlandAnchor(x, y));
        if (woodlandHere) {
          if (hash3(x, y, 561) < WOODLAND_FLOOR_DENSITY) {
            const v = Math.floor(hash3(x, y, 562) * WOODLAND_FLOOR_VARIANTS);
            this.place(art.woodlandFloor(v), x, y, into);
          }
          continue;
        }

        if (g !== GID.GRASS_0 || hasEntity || hasCanopy) continue;

        // 3. Open meadow swaying tufts & clover/dandelion sprigs
        const r = hash3(x, y, 555);
        if (r < TUFT_DENSITY) {
          const variant = Math.floor(hash3(x, y, 556) * TUFT_VARIANTS);
          const phase = Math.floor(hash3(x, y, 557) * SWAY_FRAMES_SMALL);
          const sprite = this.place(art.tuft(variant, 0), x, y, into);
          this.swayers.push({ sprite, kind: 'tuft', variant, phase, phaseAcc: phase, frame: -1, gust: 0, tileX: x });
        } else if (r < TUFT_DENSITY + MEADOW_SPRIG_DENSITY) {
          const variant = Math.floor(hash3(x, y, 558) * MEADOW_SPRIG_VARIANTS);
          const phase = Math.floor(hash3(x, y, 559) * SWAY_FRAMES_SMALL);
          const sprite = this.place(art.meadowSprig(variant, 0), x, y, into);
          this.swayers.push({ sprite, kind: 'sprig', variant, phase, phaseAcc: phase, frame: -1, gust: 0, tileX: x });
        }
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

  /** Light the campfires at dusk and bank them down by day, the same way (and with the same hysteresis) as the lamps. */
  updateFires(dayNight: DayNightState, isInterior: boolean, nowMs: number, vitality = 1): void {
    this.firesLit = shouldLampBeLit(computeLampActivation(dayNight, FIRE_LIGHT_SEED, isInterior, nowMs), this.firesLit);
    // in the wet the fire gutters low, and goes out once the ground is soaked; it relights by itself as the ground dries
    this.fireLevel = fireLevelFor(vitality, this.fireLevel);
  }

  update(nowMs: number, windProfile: WindProfile = DEFAULT_WIND_PROFILE, isInterior = false, soak = 0): void {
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

    const tw = this.map.tileWidth || 32;
    const rawDt = this.lastUpdateMs === null ? 0 : nowMs - this.lastUpdateMs;
    this.lastUpdateMs = nowMs;
    const validDt = rawDt > 0 && rawDt <= 2000;

    // wet bushes and grass hang heavy: slower sway, darker and cooler
    const heavy = isInterior ? 0 : foliageHeaviness(soak);
    const swayFactor = heavySwayFactor(heavy);
    const leafTint = heavyFoliageTint(heavy);

    const shake = Math.floor(nowMs / BUSH_SHAKE_FRAME_MS);
    for (const b of this.bushes) {
      if (b.sprite.tint !== leafTint) b.sprite.tint = leafTint;
      const gust: GustLevel = isInterior ? 0 : evaluateWind(nowMs, b.tileX * tw, windProfile, false).level;
      const frameMs = (gust === 2 ? 250 : gust === 1 ? 285 : BUSH_FRAME_MS) * swayFactor;
      if (validDt) {
        b.phaseAcc = (b.phaseAcc + rawDt / frameMs) % BUSH_FRAMES;
      } else {
        b.phaseAcc = ((Math.floor(nowMs / frameMs) + b.phase) % BUSH_FRAMES + BUSH_FRAMES) % BUSH_FRAMES;
      }
      const bushFrame =
        nowMs < b.shakeUntil
          ? (((shake + b.phase) % BUSH_FRAMES) + BUSH_FRAMES) % BUSH_FRAMES
          : Math.floor(b.phaseAcc) % BUSH_FRAMES;
      if (bushFrame !== b.frame || gust !== b.gust) {
        b.frame = bushFrame;
        b.gust = gust;
        b.sprite.texture = art.bush(b.variant, bushFrame, b.size, gust);
      }
    }

    for (const g of this.grasses) {
      if (g.sprite.tint !== leafTint) g.sprite.tint = leafTint;
      const tileX = g.tile % Math.max(1, this.map.width);
      const gust: GustLevel = isInterior ? 0 : evaluateWind(nowMs, tileX * tw, windProfile, false).level;
      const grassFrameMs = (gust === 2 ? 115 : gust === 1 ? 132 : TALL_GRASS_FRAME_MS) * swayFactor;
      if (validDt) {
        g.phaseAcc = (g.phaseAcc + rawDt / grassFrameMs) % TALL_GRASS_FRAMES;
      } else {
        g.phaseAcc = ((Math.floor(nowMs / grassFrameMs) + g.phase) % TALL_GRASS_FRAMES + TALL_GRASS_FRAMES) % TALL_GRASS_FRAMES;
      }
      const brushedFrame = tallGrassFrame(nowMs, g.phase, g.brushedAt, gust > 0);
      const isBrushedOrParted = g.tile === this.stoodOn || (nowMs - g.brushedAt >= 0 && nowMs - g.brushedAt < 560);
      const frame = g.tile === this.stoodOn ? TALL_GRASS_PARTED : isBrushedOrParted ? brushedFrame : Math.floor(g.phaseAcc) % TALL_GRASS_FRAMES;
      const effGust: GustLevel = frame === TALL_GRASS_PARTED ? 0 : gust;
      g.gust = effGust;
      g.sprite.texture = art.tallGrass(g.variant, frame, effGust);
    }

    for (const f of this.fires) {
      // by day, or drowned in the rain, the fire is out: one still picture of cold ash and logs
      const level: FireLevel = this.firesLit ? this.fireLevel : 'out';
      const tick = (Math.floor(nowMs / CAMPFIRE_FRAME_MS) + f.phase) % CAMPFIRE_FRAMES;
      const frame = level === 'out' ? -2 : level === 'low' ? tick + 100 : tick;
      if (frame !== f.frame) {
        f.frame = frame;
        f.sprite.texture = level === 'out' ? art.campfireOut() : level === 'low' ? art.campfireLow(tick) : art.campfire(tick);
      }
    }

    for (const s of this.swayers) {
      const gust: GustLevel = isInterior ? 0 : evaluateWind(nowMs, s.tileX * tw, windProfile, false).level;
      const frameMs = gust === 2 ? 310 : gust === 1 ? 360 : SWAY_FRAME_MS_SMALL;
      if (validDt) {
        s.phaseAcc = (s.phaseAcc + rawDt / frameMs) % SWAY_FRAMES_SMALL;
      } else {
        s.phaseAcc = ((Math.floor(nowMs / frameMs) + s.phase) % SWAY_FRAMES_SMALL + SWAY_FRAMES_SMALL) % SWAY_FRAMES_SMALL;
      }
      const frame = Math.floor(s.phaseAcc) % SWAY_FRAMES_SMALL;
      if (frame !== s.frame || gust !== s.gust) {
        s.frame = frame;
        s.gust = gust;
        s.sprite.texture =
          s.kind === 'flower'
            ? art.flower(s.variant, frame, gust)
            : s.kind === 'sprig'
              ? art.meadowSprig(s.variant, frame, gust)
              : art.tuft(s.variant, frame, gust);
      }
    }
  }
}
