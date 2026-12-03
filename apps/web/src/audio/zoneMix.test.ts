import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateBiomeDef, type BiomeDef } from '@lofi/shared';
import {
  DEFAULT_ZONE_MIX,
  setBiomeDefs,
  zoneMix,
  ZONE_MIX_TABLE,
} from './zoneMix';

const BIOMES_DIR = resolve(__dirname, '../../public/assets/biomes');

describe('zoneMix', () => {
  afterEach(() => {
    setBiomeDefs(null);
  });

  // Acceptance criterion:
  // Tests: zoneMix returns the table above, and the pub enables the rain low-pass.
  it('zoneMix returns the table above, and the pub enables the rain low-pass', () => {
    // Forest: forest 1, campfire 0.6, rain 0, pub 0, rainLowPass: false
    const forestMix = zoneMix('forest');
    expect(forestMix.forest).toBe(1);
    expect(forestMix.campfire).toBe(0.6);
    expect(forestMix.rain).toBe(0);
    expect(forestMix.pub).toBe(0);
    expect(forestMix.rainLowPass).toBe(false);
    expect(forestMix.rainFilterCutoff).toBe(20000);

    // Lake: rain 1, forest 0.4, campfire 0, pub 0, rainLowPass: false
    const lakeMix = zoneMix('lake');
    expect(lakeMix.rain).toBe(1);
    expect(lakeMix.forest).toBe(0.4);
    expect(lakeMix.campfire).toBe(0);
    expect(lakeMix.pub).toBe(0);
    expect(lakeMix.rainLowPass).toBe(false);
    expect(lakeMix.rainFilterCutoff).toBe(20000);

    // Pub: pub 1, campfire 1, rain 0.35 through a 900 Hz low-pass, forest 0
    const pubMix = zoneMix('pub');
    expect(pubMix.pub).toBe(1);
    expect(pubMix.campfire).toBe(1);
    expect(pubMix.rain).toBe(0.35);
    expect(pubMix.forest).toBe(0);
    expect(pubMix.rainLowPass).toBe(true);
    expect(pubMix.rainFilterCutoff).toBe(900);
  });

  // Acceptance criterion:
  // Unknown biome id in audio mix falls back to the default mix (test).
  it('unknown biome id falls back to the default mix', () => {
    expect(zoneMix('snowy_peak')).toEqual(DEFAULT_ZONE_MIX);
    expect(zoneMix('snowy_peak')).toEqual(ZONE_MIX_TABLE.forest);
    expect(zoneMix('toString')).toEqual(DEFAULT_ZONE_MIX);
  });

  it('reads ambience mix values from migrated biome defs and supports custom biome defs with fallback', () => {
    const biomeFiles = ['forest.json', 'lake.json', 'pub.json'];
    const loadedBiomes: BiomeDef[] = biomeFiles.map((file) => {
      const raw: unknown = JSON.parse(readFileSync(resolve(BIOMES_DIR, file), 'utf-8'));
      const res = validateBiomeDef(raw);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.error);
      return res.value;
    });

    // Migrated biome JSONs match the built-in table values
    expect(zoneMix('forest', loadedBiomes)).toEqual(ZONE_MIX_TABLE.forest);
    expect(zoneMix('lake', loadedBiomes)).toEqual(ZONE_MIX_TABLE.lake);
    expect(zoneMix('pub', loadedBiomes)).toEqual(ZONE_MIX_TABLE.pub);

    // Custom biome def overrides/extends the table via both parameter and setBiomeDefs
    const customBiome: BiomeDef = {
      id: 'cabin',
      name: 'Cozy Cabin',
      ambience: {
        forest: 0.1,
        campfire: 0.8,
        rain: 0.5,
        pub: 0.2,
        rainLowPass: true,
        rainFilterCutoff: 1200,
      },
      atmospherePreset: 'cabin',
      unlocks: [],
    };
    expect(zoneMix('cabin', [customBiome])).toEqual({
      forest: 0.1,
      campfire: 0.8,
      rain: 0.5,
      pub: 0.2,
      rainLowPass: true,
      rainFilterCutoff: 1200,
    });

    setBiomeDefs([customBiome]);
    expect(zoneMix('cabin')).toEqual({
      forest: 0.1,
      campfire: 0.8,
      rain: 0.5,
      pub: 0.2,
      rainLowPass: true,
      rainFilterCutoff: 1200,
    });
    // Built-in biomes still fall back to ZONE_MIX_TABLE when not in registered defs
    expect(zoneMix('pub')).toEqual(ZONE_MIX_TABLE.pub);

    // Clearing biome defs falls back to DEFAULT_ZONE_MIX for unknown biomes
    setBiomeDefs(null);
    expect(zoneMix('cabin')).toEqual(DEFAULT_ZONE_MIX);
  });
});
