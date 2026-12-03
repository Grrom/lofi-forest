/** The maps the game loads. Which `.tmj` file fills each one is set in `manifest.json`. */
export const MAP_SLOTS = ['starter', 'cabin'] as const;
export type MapSlot = (typeof MAP_SLOTS)[number];

export interface MapManifest {
  maps?: Record<string, { src: string }>;
}

/** The `.tmj` file name (without extension) that a slot currently loads. */
export function mapFileForSlot(manifest: MapManifest | null | undefined, slot: string): string {
  const src = manifest?.maps?.[slot]?.src;
  return src?.split('/').pop()?.replace(/\.tmj$/i, '') || slot;
}

/** A copy of the manifest with `slot` pointing at `maps/<fileId>.tmj`. */
export function withMapSource<T extends MapManifest>(manifest: T, slot: MapSlot, fileId: string): T {
  return {
    ...manifest,
    maps: { ...manifest.maps, [slot]: { src: `/assets/maps/${fileId}.tmj` } },
  };
}
