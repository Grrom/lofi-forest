import { behaviorOf } from '@lofi/shared';
import { Sprite, type Container } from 'pixi.js';
import type { AssetDef } from '@lofi/shared';
import { GID } from './starterMapData';
import type { ParsedTiledMap } from './tiled';
import { art } from './art/artTextures';
import { hash3 } from './art/pix';
import {
  DIRT_VARIANTS,
  FLOOR_VARIANTS,
  GRASS_FLOWER_VARIANTS,
  GRASS_VARIANTS,
  SIDE,
  WALL_VARIANTS,
  WATER_FRAMES,
  WATER_FRAME_MS,
  WATER_VARIANTS,
} from './art/tiles';
import {
  CAMPFIRE_FRAMES,
  CAMPFIRE_FRAME_MS,
  CAMPFIRE_H,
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

const isWater = (gid: number) => gid === GID.WATER_0 || gid === GID.WATER_1;
const isGrass = (gid: number) => gid === GID.GRASS_0 || gid === GID.GRASS_1;
/** Fraction of open meadow that gets a tuft of tall grass. */
const TUFT_DENSITY = 0.045;

/**
 * The map's generated art: picks the picture for each tile (grass that isn't a stamp, shorelines where water meets land, a
 * fringe of meadow over path edges, a rug with one border), and keeps the living things moving: water, foam, the
 * campfire, flowers and grass in the breeze. Everything animates on wall-clock time, so it holds up in a background tab.
 */
export class WorldArt {
  readonly waterSprites: Sprite[] = [];
  currentWaterFrame = 0;

  private water: { sprite: Sprite; variant: number }[] = [];
  private shores: { sprite: Sprite; mask: number }[] = [];
  private fires: { sprite: Sprite; phase: number; frame: number }[] = [];
  private swayers: Swayer[] = [];

  constructor(
    private readonly map: ParsedTiledMap,
    private readonly overlay: Container,
    private readonly still = false
  ) {}

  private at(layer: number[], x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.map.width || y >= this.map.height ? -1 : layer[y * this.map.width + x];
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

    if (layer === 'ground') {
      switch (gen) {
        case 'proc:grass_0':
          return this.place(art.grass(pick(GRASS_VARIANTS, 1)), x, y, into);
        case 'proc:grass_1':
          return this.place(art.grassFlowers(pick(GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case 'proc:dirt_path': {
          const sprite = this.place(art.dirt(pick(DIRT_VARIANTS, 3)), x, y, into);
          const mask = this.sides(m.ground, x, y, isGrass);
          if (mask) this.place(art.dirtFringe(mask, pick(2, 4)), x, y, this.overlay);
          return sprite;
        }
        case 'proc:water_0':
        case 'proc:water_1': {
          const variant = pick(WATER_VARIANTS, 5);
          const sprite = this.place(art.water(variant, this.currentWaterFrame), x, y, into);
          this.waterSprites.push(sprite);
          this.water.push({ sprite, variant });
          const mask = this.sides(m.ground, x, y, (g) => g >= 0 && !isWater(g));
          if (mask) {
            const foam = this.place(art.shore(mask, this.currentWaterFrame), x, y, this.overlay);
            this.shores.push({ sprite: foam, mask });
          }
          return sprite;
        }
        case 'proc:wooden_floor':
          return this.place(art.floor(pick(FLOOR_VARIANTS, 6)), x, y, into);
        case 'proc:pier_planks':
          return this.place(art.pier(this.sides(m.ground, x, y, isWater)), x, y, into);
        default:
          return null;
      }
    }

    if (layer === 'decor') {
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
        sprite = this.place(art.wall(pick(WALL_VARIANTS, 9)), x, y, into);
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

    if (layer === 'ground') {
      switch (gid) {
        case GID.GRASS_0:
          return this.place(art.grass(pick(GRASS_VARIANTS, 1)), x, y, into);
        case GID.GRASS_1:
          return this.place(art.grassFlowers(pick(GRASS_FLOWER_VARIANTS, 2)), x, y, into);
        case GID.DIRT_PATH: {
          const sprite = this.place(art.dirt(pick(DIRT_VARIANTS, 3)), x, y, into);
          const mask = this.sides(m.ground, x, y, isGrass);
          if (mask) this.place(art.dirtFringe(mask, pick(2, 4)), x, y, this.overlay);
          return sprite;
        }
        case GID.WATER_0:
        case GID.WATER_1: {
          const variant = pick(WATER_VARIANTS, 5);
          const sprite = this.place(art.water(variant, this.currentWaterFrame), x, y, into);
          this.waterSprites.push(sprite);
          this.water.push({ sprite, variant });
          // foam where the lake meets land (a pier counts: it's something to lap against)
          const mask = this.sides(m.ground, x, y, (g) => g >= 0 && !isWater(g));
          if (mask) {
            const foam = this.place(art.shore(mask, this.currentWaterFrame), x, y, this.overlay);
            this.shores.push({ sprite: foam, mask });
          }
          return sprite;
        }
        case GID.WOODEN_FLOOR:
          return this.place(art.floor(pick(FLOOR_VARIANTS, 6)), x, y, into);
        case GID.PIER_PLANKS:
          return this.place(art.pier(this.sides(m.ground, x, y, isWater)), x, y, into);
        default:
          return null;
      }
    }

    if (layer === 'decor') {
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
        sprite = this.place(art.wall(pick(WALL_VARIANTS, 9)), x, y, into);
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

  update(nowMs: number): void {
    if (this.still) return;

    const wf = Math.floor(nowMs / WATER_FRAME_MS) % WATER_FRAMES;
    if (wf !== this.currentWaterFrame) {
      this.currentWaterFrame = wf;
      for (const w of this.water) w.sprite.texture = art.water(w.variant, wf);
      for (const s of this.shores) s.sprite.texture = art.shore(s.mask, wf);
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
