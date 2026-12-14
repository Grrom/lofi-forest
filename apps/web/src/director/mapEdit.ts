/** Painting a map from the director, on the Studio's map model. */
import type { AssetDef } from '@lofi/shared';
import {
  createMap,
  deleteObject,
  findObjectAt,
  getTile,
  paintTile,
  placeObject,
  setSpawn,
  type MapDocument,
} from '../tools/studio/mapModel';

type Brush = Pick<AssetDef, 'id' | 'category' | 'gid' | 'size'>;

export function blankMap(width: number, height: number, groundGid: number): MapDocument {
  const doc = createMap({ id: 'director', width, height, defaultGroundGid: groundGid });
  return setSpawn(doc, Math.floor(width / 2) * doc.tileWidth, Math.floor(height / 2) * doc.tileHeight);
}

/** The pair a tree is made of, when the brush is a trunk or a crown. */
function treeParts(asset: Brush, assets: readonly Brush[]): { trunk: Brush; crown: Brush | undefined } | null {
  if (asset.category !== 'tree') return null;
  const trunk = assets.find((a) => a.id === 'tree_trunk') ?? asset;
  return { trunk, crown: assets.find((a) => a.id === 'tree_canopy') };
}

/** Put `asset` on tile (tx, ty), on whichever layer its kind belongs. */
export function paintAsset(
  doc: MapDocument,
  asset: Brush,
  tx: number,
  ty: number,
  assets: readonly Brush[]
): MapDocument {
  if (tx < 0 || ty < 0 || tx >= doc.width || ty >= doc.height) return doc;
  const tree = treeParts(asset, assets);
  if (tree?.trunk.gid !== undefined) {
    // a tree stands on (tx, ty) with its crown on the tile above
    const withTrunk = paintTile(doc, 'entities', tx, ty, tree.trunk.gid);
    return tree.crown?.gid !== undefined && ty > 0 ? paintTile(withTrunk, 'canopy', tx, ty - 1, tree.crown.gid) : withTrunk;
  }
  if (asset.gid !== undefined) {
    const layer = asset.category === 'terrain_tile' ? 'ground' : asset.category === 'decor' ? 'decor' : 'entities';
    return paintTile(doc, layer, tx, ty, asset.gid);
  }
  const x = tx * doc.tileWidth;
  const y = ty * doc.tileHeight;
  if (doc.objects.some((o) => o.assetId === asset.id && o.x === x && o.y === y)) return doc;
  return placeObject(doc, { assetId: asset.id, x, y, width: asset.size.w, height: asset.size.h });
}

/** Take away the topmost thing on the tile: an object, then a crown, then an entity, then decor. Ground stays. */
export function eraseAt(doc: MapDocument, tx: number, ty: number): MapDocument {
  const hit = findObjectAt(doc, tx * doc.tileWidth + doc.tileWidth / 2, ty * doc.tileHeight + doc.tileHeight / 2);
  if (hit) return deleteObject(doc, hit.id);
  for (const layer of ['canopy', 'entities', 'decor'] as const) {
    if (getTile(doc, layer, tx, ty) !== 0) {
      const next = paintTile(doc, layer, tx, ty, 0);
      // felling a trunk takes its crown with it
      return layer === 'entities' ? paintTile(next, 'canopy', tx, ty - 1, 0) : next;
    }
  }
  return doc;
}
