import { woodWall } from '../../engine/art/woodWalls';
import { bush } from '../../engine/art/bushes';
import { tallGrass } from '../../engine/art/tallGrass';
import { cottage } from '../../engine/art/house';
import { boulder } from '../../engine/art/boulders';
import {
  behaviorOf,
  ASSET_CATEGORIES,
  type AssetCategory,
  type AssetDef,
} from '@lofi/shared';
import { PAL } from '../../engine/art/palette';
import { Pix } from '../../engine/art/pix';
import { picturesOf, renderRows } from '../../engine/art/pixelArt';
import * as propsArt from '../../engine/art/props';
import * as tilesArt from '../../engine/art/tiles';
import { renderCanopy, renderTrunk, type TreePixels } from '../../engine/trees/treeArt';

export interface AssetCategoryGroup {
  category: AssetCategory;
  label: string;
  assets: AssetDef[];
}

export const CATEGORY_LABELS: Record<AssetCategory, string> = {
  terrain_tile: 'Terrain Tiles',
  prop: 'Props',
  seat: 'Seats',
  decor: 'Decor',
  tree: 'Trees',
  audio_emitter: 'Audio Emitters',
  character: 'Characters',
  icon: 'Icons',
};

const CATEGORY_ORDER: readonly AssetCategory[] = [
  'terrain_tile',
  'prop',
  'seat',
  'decor',
  'tree',
  'audio_emitter',
  'character',
  'icon',
];

/** Group catalog assets by category in palette display order, omitting empty groups. */
export function groupAssetsByCategory(
  assets: readonly AssetDef[]
): AssetCategoryGroup[] {
  const buckets = new Map<AssetCategory, AssetDef[]>();
  for (const cat of ASSET_CATEGORIES) {
    buckets.set(cat, []);
  }

  for (const asset of assets) {
    const list = buckets.get(asset.category);
    if (list) {
      list.push(asset);
    }
  }

  const groups: AssetCategoryGroup[] = [];
  for (const category of CATEGORY_ORDER) {
    const items = buckets.get(category);
    if (items && items.length > 0) {
      groups.push({
        category,
        label: CATEGORY_LABELS[category],
        assets: items,
      });
    }
  }
  return groups;
}

function cropTreeTile(tree: TreePixels): Pix {
  const tile = tilesArt.TILE;
  const whole = new Pix(tree.w, tree.h);
  whole.data.set(tree.rgba);
  return whole.crop((tree.w - tile) >> 1, (tree.h - tile) >> 1, tile, tile);
}

const PROCEDURAL_PIX_FACTORIES: Record<string, () => Pix> = {
  'proc:grass_0': () => tilesArt.grass(0),
  'proc:grass_1': () => tilesArt.grassFlowers(0),
  'proc:dirt_path': () => tilesArt.dirt(0),
  'proc:sand_path': () => tilesArt.sand(0),
  'proc:stepping_stone': () => tilesArt.steppingStone(0),
  'proc:wall_wood': () => woodWall('wall_wood'),
  'proc:wall_wood_window': () => woodWall('wall_wood_window'),
  'proc:wall_wood_low': () => woodWall('wall_wood_low'),
  'proc:bush': () => bush(0, 0),
  'proc:tall_grass': () => tallGrass(0, 0),
  'proc:bush_medium': () => bush(0, 0, 'medium'),
  'proc:bush_large': () => bush(0, 0, 'large'),
  'proc:boulder_small': () => boulder('small'),
  'proc:boulder_medium': () => boulder('medium'),
  'proc:boulder_large': () => boulder('large'),
  'proc:cottage': () => cottage(),
  'proc:water_0': () => tilesArt.water(0, 0),
  'proc:water_1': () => tilesArt.water(0, 4),
  'proc:wooden_floor': () => tilesArt.woodenFloor(0),
  'proc:wall': () => tilesArt.wall(0),
  'proc:door': () => tilesArt.door(),
  'proc:tree_trunk': () => cropTreeTile(renderTrunk('oak', 0)),
  'proc:tree_canopy': () => cropTreeTile(renderCanopy('oak', 0, 0, 0)),
  'proc:log_seat': () => propsArt.logSeat(),
  'proc:stool': () => propsArt.stool(),
  'proc:bench': () => propsArt.bench(),
  'proc:campfire': () => propsArt.campfire(0),
  'proc:pier_planks': () => tilesArt.pier(0),
  'proc:rug': () => tilesArt.rug(0),
  'proc:flower': () => propsArt.flower(0, 0),
};

const CATEGORY_SWATCH: Record<AssetCategory, number> = {
  terrain_tile: PAL.grass.mid,
  prop: PAL.wood.mid,
  seat: PAL.pubWood.mid,
  decor: PAL.brick.mid,
  tree: PAL.foliage.mid,
  audio_emitter: PAL.light.inner,
  character: PAL.swatch.cream,
  icon: PAL.swatch.mustard,
};

function makeFallbackPix(def?: AssetDef): Pix {
  const w = Math.max(8, def?.size.w ?? tilesArt.TILE);
  const h = Math.max(8, def?.size.h ?? tilesArt.TILE);
  const pix = new Pix(w, h);
  const fill = def ? CATEGORY_SWATCH[def.category] : PAL.stone.mid;
  pix.rect(2, 2, w - 4, h - 4, fill);
  pix.outline(PAL.outline.character);
  return pix;
}

const pixCache = new Map<string, Pix>();
const offscreenCanvasCache = new Map<string, HTMLCanvasElement>();

/** Render a procedural `AssetDef` (or fallback swatch) into a pure RGBA `Pix` buffer. */
export function renderProceduralAssetPix(def?: AssetDef): Pix {
  if (def?.visual.kind === 'pixels') {
    const rows = picturesOf(def.visual)[0];
    if (rows) return renderRows(rows, def.visual.colors);
  }
  const behavior = def ? behaviorOf(def) : undefined;
  if (behavior) {
    const key = behavior;
    const cached = pixCache.get(key);
    if (cached) return cached;

    const factory = PROCEDURAL_PIX_FACTORIES[key];
    if (factory) {
      const pix = factory();
      pixCache.set(key, pix);
      return pix;
    }
  }
  return makeFallbackPix(def);
}

/** Return an offscreen `<canvas>` for a procedural or fallback asset, safe in jsdom without 2D ctx. */
export function getProceduralAssetCanvas(def?: AssetDef): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cacheKey =
    def && def.visual.kind === 'procedural'
      ? `proc:${def.visual.generator}`
      : def?.visual.kind === 'pixels'
        ? `pixels:${def.id}:${JSON.stringify(def.visual)}`
        : `fallback:${def?.id ?? 'unknown'}:${def?.size.w ?? 32}x${def?.size.h ?? 32}`;
  const existing = offscreenCanvasCache.get(cacheKey);
  if (existing) return existing;

  const pix = renderProceduralAssetPix(def);
  const canvas = document.createElement('canvas');
  canvas.width = pix.w;
  canvas.height = pix.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = new ImageData(new Uint8ClampedArray(pix.data), pix.w, pix.h);
  ctx.putImageData(imgData, 0, 0);
  offscreenCanvasCache.set(cacheKey, canvas);
  return canvas;
}
