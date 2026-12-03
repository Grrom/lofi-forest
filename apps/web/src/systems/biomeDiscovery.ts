import { behaviorOf } from '@lofi/shared';
import { picturesOf, renderRows } from '../engine/art/pixelArt';
import type { AssetDef, CatalogIndex } from '@lofi/shared';
import type { Pix } from '../engine/art/pix';
import * as props from '../engine/art/props';
import * as tiles from '../engine/art/tiles';
import * as icons from '../engine/art/icons';
import { defaultProgressStore, type ProgressStore } from './ProgressStore';

export const BIOME_TOAST_DURATION_MS = 5000;

export interface UnlockedMaterialItem {
  id: string;
  name: string;
  iconSrc: string | null;
}

export interface BiomeDiscoveryToastData {
  id: string;
  biomeId: string;
  biomeName: string;
  materials: UnlockedMaterialItem[];
}

export interface DiscoverBiomeOptions {
  catalog?: Pick<CatalogIndex, 'biomes' | 'assets'> | null;
  store?: ProgressStore;
}

const PROCEDURAL_ICON_PAINTERS: Record<string, () => Pix> = {
  logSeat: () => props.logSeat(),
  stool: () => props.stool(),
  bench: () => props.bench(),
  campfire: () =>
    props
      .campfire(0)
      .crop(0, props.CAMPFIRE_H - tiles.TILE, tiles.TILE, tiles.TILE),
  flower: () => props.flower(0, 0),
  tuft: () => props.tuft(0, 0),
  grass: () => tiles.grass(0),
  grassFlowers: () => tiles.grassFlowers(0),
  dirt: () => tiles.dirt(0),
  water: () => tiles.water(0, 0),
  woodenFloor: () => tiles.woodenFloor(0),
  wall: () => tiles.wall(0),
  door: () => tiles.door(),
  pier: () => tiles.pier(0),
  rug: () => tiles.rug(0),
  heart: () => icons.heartIcon().frames[0],
  coffee: () => icons.coffeeIcon().frames[0],
  music: () => icons.musicIcon().frames[0],
  wave: () => icons.waveIcon().frames[0],
  zzz: () => icons.zzzIcon().frames[0],
  sparkle: () => icons.sparkleIcon().frames[0],
  book: () => icons.bookIcon().frames[0],
};

const proceduralIconCache = new Map<string, string>();
let toastSequence = 0;

function hexByte(value: number): string {
  return value.toString(16).padStart(2, '0');
}

/**
 * Converts a pure RGBA `Pix` buffer into a crisp SVG data URL without requiring
 * a 2D canvas context.
 */
export function pixToSvgDataUrl(pix: Pix): string {
  const rects: string[] = [];
  for (let y = 0; y < pix.h; y++) {
    let x = 0;
    while (x < pix.w) {
      const offset = (y * pix.w + x) * 4;
      const r = pix.data[offset];
      const g = pix.data[offset + 1];
      const b = pix.data[offset + 2];
      const a = pix.data[offset + 3];
      if (a === 0) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < pix.w) {
        const nextOffset = (y * pix.w + x + run) * 4;
        if (
          pix.data[nextOffset] === r &&
          pix.data[nextOffset + 1] === g &&
          pix.data[nextOffset + 2] === b &&
          pix.data[nextOffset + 3] === a
        ) {
          run++;
        } else {
          break;
        }
      }
      const fill = `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
      const opacity =
        a < 255 ? ` fill-opacity="${(a / 255).toFixed(3)}"` : '';
      rects.push(
        `<rect x="${x}" y="${y}" width="${run}" height="1" fill="${fill}"${opacity}/>`
      );
      x += run;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pix.w} ${pix.h}" shape-rendering="crispEdges">${rects.join('')}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Resolves a display icon URL for an AssetDef, or null when missing/unsupported
 * so callers can degrade to name-only rendering.
 */
export function resolveAssetIconSrc(
  asset?: AssetDef | null
): string | null {
  if (!asset) return null;

  if (asset.visual.kind === 'png') {
    const rawSrc = asset.visual.src?.trim();
    if (!rawSrc) return null;
    if (
      rawSrc.startsWith('/') ||
      rawSrc.startsWith('http://') ||
      rawSrc.startsWith('https://') ||
      rawSrc.startsWith('data:')
    ) {
      return rawSrc;
    }
    const cleanRel = rawSrc.replace(/^(\.\/)+/, '');
    return `/assets/defs/${asset.category}/${asset.id}/${cleanRel}`;
  }

  if (asset.visual.kind === 'pixels') {
    const rows = picturesOf(asset.visual)[0];
    if (rows) return pixToSvgDataUrl(renderRows(rows, asset.visual.colors));
  }

  const generator = behaviorOf(asset);
  if (
    !generator ||
    !Object.prototype.hasOwnProperty.call(PROCEDURAL_ICON_PAINTERS, generator)
  ) {
    return null;
  }

  const cached = proceduralIconCache.get(generator);
  if (cached) return cached;

  const url = pixToSvgDataUrl(PROCEDURAL_ICON_PAINTERS[generator]());
  proceduralIconCache.set(generator, url);
  return url;
}

/**
 * Collects all material IDs unlocked by a biome, combining the biome's `unlocks`
 * list with any catalog assets tagged with `biomeUnlockId === biomeId`.
 */
export function collectBiomeUnlockIds(
  biomeId: string,
  catalog?: Pick<CatalogIndex, 'biomes' | 'assets'> | null
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const add = (id: string | undefined) => {
    if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  };

  const biomeDef = catalog?.biomes.find((b) => b.id === biomeId);
  if (Array.isArray(biomeDef?.unlocks)) {
    for (const id of biomeDef.unlocks) {
      add(id);
    }
  }

  if (Array.isArray(catalog?.assets)) {
    for (const asset of catalog.assets) {
      if (asset.biomeUnlockId === biomeId) {
        add(asset.id);
      }
    }
  }

  return result;
}

/**
 * Handles entering a biome: on first discovery, records the biome and its
 * newly unlocked materials in the ProgressStore and returns toast data.
 * Returns null if the biome was already discovered or invalid.
 */
export function handleBiomeDiscovery(
  biomeId: string,
  options: DiscoverBiomeOptions = {}
): BiomeDiscoveryToastData | null {
  if (typeof biomeId !== 'string' || biomeId.length === 0) {
    return null;
  }

  const store = options.store ?? defaultProgressStore;
  if (store.get().discoveredBiomes.includes(biomeId)) {
    return null;
  }

  const catalog = options.catalog ?? null;
  const biomeDef = catalog?.biomes.find((b) => b.id === biomeId);
  const unlockIds = collectBiomeUnlockIds(biomeId, catalog);
  const newlyUnlockedIds = store.discoverBiome(biomeId, { unlocks: unlockIds });

  const materials: UnlockedMaterialItem[] = newlyUnlockedIds.map((id) => {
    const asset = catalog?.assets.find((a) => a.id === id);
    return {
      id,
      name: asset?.name || id,
      iconSrc: resolveAssetIconSrc(asset),
    };
  });

  toastSequence += 1;
  return {
    id: `${biomeId}:${toastSequence}`,
    biomeId,
    biomeName: biomeDef?.name || biomeId,
    materials,
  };
}
