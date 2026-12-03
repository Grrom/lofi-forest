import type { BiomeDef, BiomeId } from '@lofi/shared';

export type AmbientChannel = 'forest' | 'campfire' | 'rain' | 'pub';

export interface ZoneMixResult {
  forest: number;
  campfire: number;
  rain: number;
  pub: number;
  rainLowPass: boolean;
  rainFilterCutoff: number;
}

export const ZONE_MIX_TABLE: Record<BiomeId, ZoneMixResult> = {
  forest: {
    forest: 1,
    campfire: 0.6,
    rain: 0,
    pub: 0,
    rainLowPass: false,
    rainFilterCutoff: 20000,
  },
  lake: {
    rain: 1,
    forest: 0.4,
    campfire: 0,
    pub: 0,
    rainLowPass: false,
    rainFilterCutoff: 20000,
  },
  pub: {
    pub: 1,
    campfire: 1,
    rain: 0.35,
    forest: 0,
    rainLowPass: true,
    rainFilterCutoff: 900,
  },
};

export const DEFAULT_ZONE_MIX: ZoneMixResult = ZONE_MIX_TABLE.forest;

let registeredBiomeMixes: Map<string, ZoneMixResult> | null = null;

/** Convert a validated BiomeDef into a ZoneMixResult. */
export function biomeDefToZoneMix(def: BiomeDef): ZoneMixResult {
  const { forest, campfire, rain, pub, rainFilterCutoff, rainLowPass } = def.ambience;
  return {
    forest,
    campfire,
    rain,
    pub,
    rainFilterCutoff,
    rainLowPass: rainLowPass ?? rainFilterCutoff < 20000,
  };
}

/** Register loaded catalog biome definitions for zoneMix lookups, or clear with null. */
export function setBiomeDefs(biomes: readonly BiomeDef[] | null): void {
  if (!biomes || biomes.length === 0) {
    registeredBiomeMixes = null;
    return;
  }
  const map = new Map<string, ZoneMixResult>();
  for (const def of biomes) {
    map.set(def.id, biomeDefToZoneMix(def));
  }
  registeredBiomeMixes = map;
}

/**
 * Pure zoneMix(biome, biomes?) returns the mix gains and rain low-pass state for a given biome:
 * - Reads from explicit `biomes` (or registered biome defs) when present
 * - Falls back to the built-in ZONE_MIX_TABLE (forest, lake, pub)
 * - Unknown biome falls back to DEFAULT_ZONE_MIX (forest)
 */
export function zoneMix(
  biome: BiomeId,
  biomes?: readonly BiomeDef[]
): ZoneMixResult {
  if (biomes && biomes.length > 0) {
    const match = biomes.find((b) => b.id === biome);
    if (match) {
      return biomeDefToZoneMix(match);
    }
  }

  if (registeredBiomeMixes && registeredBiomeMixes.has(biome)) {
    return registeredBiomeMixes.get(biome)!;
  }

  return Object.prototype.hasOwnProperty.call(ZONE_MIX_TABLE, biome)
    ? ZONE_MIX_TABLE[biome]
    : DEFAULT_ZONE_MIX;
}
