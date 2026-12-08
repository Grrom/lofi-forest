import type { AssetDef } from '@lofi/shared';
import type { Texture } from 'pixi.js';
import { art } from '../art/artTextures';
import { getTilePlaceholder } from './placeholders';

export type ProceduralTextureGenerator = (def: AssetDef) => Texture;

/**
 * Built-in procedural texture generators for migrated world assets.
 * Reuses the existing procedural drawing code unchanged.
 */
export const PROCEDURAL_GENERATORS: Readonly<Record<string, ProceduralTextureGenerator>> = {
  'proc:grass_0': () => art.grass(0),
  'proc:grass_1': () => art.grassFlowers(0),
  'proc:dirt_path': () => art.dirt(0),
  'proc:sand_path': () => art.sand(0),
  'proc:stepping_stone': () => art.steppingStone(0),
  'proc:wall_wood': () => getTilePlaceholder('wall_wood'),
  'proc:wall_wood_window': () => getTilePlaceholder('wall_wood_window'),
  'proc:wall_wood_low': () => getTilePlaceholder('wall_wood_low'),
  'proc:bush': () => art.bush(0, 0),
  'proc:tall_grass': () => art.tallGrass(0, 0),
  'proc:bush_medium': () => getTilePlaceholder('bush_medium'),
  'proc:bush_large': () => getTilePlaceholder('bush_large'),
  'proc:boulder_small': () => getTilePlaceholder('boulder_small'),
  'proc:boulder_medium': () => getTilePlaceholder('boulder_medium'),
  'proc:boulder_large': () => getTilePlaceholder('boulder_large'),
  'proc:cottage': () => getTilePlaceholder('cottage'),
  'proc:water_0': () => art.water(0, 0),
  'proc:water_1': () => art.water(0, 4),
  'proc:wooden_floor': () => art.floor(0),
  'proc:wall': () => art.wall(0),
  'proc:door': () => art.door(),
  'proc:tree_trunk': () => getTilePlaceholder('tree_trunk'),
  'proc:tree_canopy': () => getTilePlaceholder('tree_canopy'),
  'proc:log_seat': () => art.logSeat(),
  'proc:stool': () => art.stool(),
  'proc:bench': () => art.bench(),
  'proc:campfire': () => art.campfire(0),
  'proc:lantern_post': () => art.lanternPost(),
  'proc:pier_planks': () => art.pier(0),
  'proc:rug': () => art.rug(0),
  'proc:flower': () => art.flower(0, 0),
};

export interface GeneratorRegistry {
  registerGenerator(name: string, fn: ProceduralTextureGenerator): void;
}

/** Register every built-in procedural asset generator on the given loader/registry. */
export function registerProceduralGenerators(registry: GeneratorRegistry): void {
  for (const [name, fn] of Object.entries(PROCEDURAL_GENERATORS)) {
    registry.registerGenerator(name, fn);
  }
}
