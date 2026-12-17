import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_TRIGGER_KINDS,
  ASSET_CATEGORIES,
  CONTENT_KINDS,
  DIAGNOSTIC_SEVERITIES,
  EMITTER_KINDS,
  isSlug,
  SLUG_REGEX,
  validateAchievementDef,
  validateAssetDef,
  validateBiomeDef,
  validateCatalogIndex,
  validateEmitterDefaults,
  type AchievementDef,
  type AssetDef,
  type BiomeDef,
  type CatalogIndex,
  type EmitterDefaults,
} from '../index.js';

const validEmitter: EmitterDefaults = {
  kind: 'crackle',
  radius: 240,
  falloff: 1.5,
  volume: 0.7,
  pan: 0.8,
  variation: { offset: 0.5, pitch: 0.05 },
};

const minimalAssetProcedural: AssetDef = {
  schemaVersion: 1,
  id: 'log_seat',
  name: 'Log Seat',
  category: 'seat',
  visual: { kind: 'procedural', generator: 'logSeat' },
  baseY: 24,
  size: { w: 32, h: 32 },
};

const minimalAssetPng: AssetDef = {
  schemaVersion: 1,
  id: 'cozy-lantern',
  name: 'Cozy Lantern',
  category: 'decor',
  visual: {
    kind: 'png',
    src: 'lantern.png',
    frames: 4,
    frameW: 32,
    frameH: 32,
  },
  baseY: 30,
  size: { w: 32, h: 32 },
  gid: 18,
  collision: { x: 6, y: 20, w: 20, h: 10 },
  interaction: { toggleable: true },
  emitter: validEmitter,
  biomeUnlockId: 'forest',
  cabinPlaceable: true,
};

const minimalBiome: BiomeDef = {
  id: 'forest',
  name: 'Whispering Forest',
  ambience: {
    forest: 1,
    campfire: 0.6,
    rain: 0,
    pub: 0,
    rainFilterCutoff: 20000,
  },
  atmospherePreset: 'twilight',
  unlocks: ['log_seat', 'cozy-lantern'],
};

const minimalAchievement: AchievementDef = {
  id: 'world-traveler',
  name: 'World Traveler',
  description: 'Discover 3 biomes',
  trigger: { kind: 'biomes_discovered', count: 3 },
};

const minimalCatalog: CatalogIndex = {
  assets: [],
  biomes: [],
  achievements: [],
  diagnostics: [],
};

describe('Issue #42 Acceptance Criteria: Shared content schemas and validators', () => {
  // Acceptance criterion:
  // "Types and validators are exported from `@lofi/shared` index and covered by Vitest tests."
  it('exports types, constants, and validators from @lofi/shared index', () => {
    expect(ASSET_CATEGORIES).toEqual([
      'terrain_tile',
      'prop',
      'tree',
      'seat',
      'character',
      'decor',
      'audio_emitter',
      'icon',
    ]);
    expect(EMITTER_KINDS).toEqual(['loop', 'crackle', 'walla', 'chatter', 'rustle']);
    expect(ACHIEVEMENT_TRIGGER_KINDS).toEqual([
      'biomes_discovered',
      'sit_in_rain',
      'pomodoro_in_new_biome',
    ]);
    expect(DIAGNOSTIC_SEVERITIES).toEqual(['error', 'warning']);
    expect(CONTENT_KINDS).toEqual([
      'asset',
      'biome',
      'achievement',
      'catalog',
    ]);
    expect(typeof validateAssetDef).toBe('function');
    expect(typeof validateEmitterDefaults).toBe('function');
    expect(typeof validateBiomeDef).toBe('function');
    expect(typeof validateAchievementDef).toBe('function');
    expect(typeof validateCatalogIndex).toBe('function');
    expect(SLUG_REGEX).toBeInstanceOf(RegExp);
    expect(isSlug('forest_clearing-1')).toBe(true);
    expect(isSlug('Bad Slug')).toBe(false);
    expect(isSlug('../escape')).toBe(false);
  });

  // Acceptance criterion:
  // "Each validator accepts a minimal valid example and rejects wrong types, bad slugs and missing required fields with a readable message."
  describe('validateAssetDef', () => {
    it('accepts minimal procedural and full png AssetDef examples', () => {
      const resProc = validateAssetDef(minimalAssetProcedural);
      expect(resProc).toEqual({
        ok: true,
        value: minimalAssetProcedural,
        warnings: [],
      });

      const resPng = validateAssetDef(minimalAssetPng);
      expect(resPng).toEqual({
        ok: true,
        value: minimalAssetPng,
        warnings: [],
      });
    });

    it('rejects non-objects, wrong types, bad slugs, and missing required fields', () => {
      for (const bad of [null, [], 'str', 42]) {
        const res = validateAssetDef(bad);
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/object/i);
      }

      const missingId = { ...minimalAssetProcedural } as Record<string, unknown>;
      delete missingId.id;
      const resMissingId = validateAssetDef(missingId);
      expect(resMissingId.ok).toBe(false);
      if (!resMissingId.ok) expect(resMissingId.error).toContain('id');

      const badSlug = validateAssetDef({ ...minimalAssetProcedural, id: 'Bad/Slug' });
      expect(badSlug.ok).toBe(false);
      if (!badSlug.ok) expect(badSlug.error).toContain('slug');

      const badCategory = validateAssetDef({
        ...minimalAssetProcedural,
        category: 'weapon',
      });
      expect(badCategory.ok).toBe(false);
      if (!badCategory.ok) expect(badCategory.error).toContain('category');

      const badGid = validateAssetDef({ ...minimalAssetProcedural, gid: 0 });
      expect(badGid.ok).toBe(false);
      if (!badGid.ok) expect(badGid.error).toContain('gid');

      const badFloatGid = validateAssetDef({ ...minimalAssetProcedural, gid: 1.5 });
      expect(badFloatGid.ok).toBe(false);
      if (!badFloatGid.ok) expect(badFloatGid.error).toContain('gid');

      const badSchemaVersion = validateAssetDef({
        ...minimalAssetProcedural,
        schemaVersion: '1',
      });
      expect(badSchemaVersion.ok).toBe(false);
      if (!badSchemaVersion.ok) expect(badSchemaVersion.error).toContain('schemaVersion');

      const badSize = validateAssetDef({
        ...minimalAssetProcedural,
        size: { w: -10, h: 32 },
      });
      expect(badSize.ok).toBe(false);
      if (!badSize.ok) expect(badSize.error).toContain('size.w');

      const badCollision = validateAssetDef({
        ...minimalAssetProcedural,
        collision: { x: 0, y: 0, w: 0, h: 10 },
      });
      expect(badCollision.ok).toBe(false);
      if (!badCollision.ok) expect(badCollision.error).toContain('collision.w');

      const badInteraction = validateAssetDef({
        ...minimalAssetProcedural,
        interaction: { sittable: 'yes' },
      });
      expect(badInteraction.ok).toBe(false);
      if (!badInteraction.ok) expect(badInteraction.error).toContain('sittable');

      const badUnlockId = validateAssetDef({
        ...minimalAssetProcedural,
        biomeUnlockId: 'Not A Slug!',
      });
      expect(badUnlockId.ok).toBe(false);
      if (!badUnlockId.ok) expect(badUnlockId.error).toContain('biomeUnlockId');

      const badPlaceable = validateAssetDef({
        ...minimalAssetProcedural,
        cabinPlaceable: 'true',
      });
      expect(badPlaceable.ok).toBe(false);
      if (!badPlaceable.ok) expect(badPlaceable.error).toContain('cabinPlaceable');
    });

    // Acceptance criterion:
    // "Invalid `visual.kind` is rejected."
    it('rejects invalid visual.kind and invalid visual fields', () => {
      const missingVisual = { ...minimalAssetProcedural } as Record<string, unknown>;
      delete missingVisual.visual;
      expect(validateAssetDef(missingVisual).ok).toBe(false);

      const unknownKind = validateAssetDef({
        ...minimalAssetProcedural,
        visual: { kind: 'svg', src: 'x.svg' },
      });
      expect(unknownKind.ok).toBe(false);
      if (!unknownKind.ok) expect(unknownKind.error).toContain('visual.kind');

      const numericKind = validateAssetDef({
        ...minimalAssetProcedural,
        visual: { kind: 123 },
      });
      expect(numericKind.ok).toBe(false);
      if (!numericKind.ok) expect(numericKind.error).toContain('visual.kind');

      const missingPngDims = validateAssetDef({
        ...minimalAssetProcedural,
        visual: { kind: 'png', src: 'a.png', frameW: 32 },
      });
      expect(missingPngDims.ok).toBe(false);
      if (!missingPngDims.ok) expect(missingPngDims.error).toContain('frameH');

      const missingGen = validateAssetDef({
        ...minimalAssetProcedural,
        visual: { kind: 'procedural', generator: '' },
      });
      expect(missingGen.ok).toBe(false);
      if (!missingGen.ok) expect(missingGen.error).toContain('generator');
    });
  });

  describe('validateEmitterDefaults', () => {
    it('accepts minimal valid EmitterDefaults with and without src', () => {
      expect(validateEmitterDefaults(validEmitter)).toEqual({
        ok: true,
        value: validEmitter,
        warnings: [],
      });

      const withSrc = { ...validEmitter, kind: 'loop' as const, src: 'vinyl.ogg' };
      expect(validateEmitterDefaults(withSrc)).toEqual({
        ok: true,
        value: withSrc,
        warnings: [],
      });
    });

    it('rejects wrong types, out-of-range values, and missing required fields', () => {
      expect(validateEmitterDefaults(null).ok).toBe(false);

      const badKind = validateEmitterDefaults({ ...validEmitter, kind: 'music' });
      expect(badKind.ok).toBe(false);
      if (!badKind.ok) expect(badKind.error).toContain('kind');

      const badRadius = validateEmitterDefaults({ ...validEmitter, radius: 0 });
      expect(badRadius.ok).toBe(false);
      if (!badRadius.ok) expect(badRadius.error).toContain('radius');

      const badVolume = validateEmitterDefaults({ ...validEmitter, volume: 1.5 });
      expect(badVolume.ok).toBe(false);
      if (!badVolume.ok) expect(badVolume.error).toContain('volume');

      const badPan = validateEmitterDefaults({ ...validEmitter, pan: -0.1 });
      expect(badPan.ok).toBe(false);
      if (!badPan.ok) expect(badPan.error).toContain('pan');

      const missingVariation = { ...validEmitter } as Record<string, unknown>;
      delete missingVariation.variation;
      const resMissingVar = validateEmitterDefaults(missingVariation);
      expect(resMissingVar.ok).toBe(false);
      if (!resMissingVar.ok) expect(resMissingVar.error).toContain('variation');

      const badVariationPitch = validateEmitterDefaults({
        ...validEmitter,
        variation: { offset: 0.1, pitch: 'high' },
      });
      expect(badVariationPitch.ok).toBe(false);
      if (!badVariationPitch.ok) expect(badVariationPitch.error).toContain('variation.pitch');
    });
  });

  describe('validateBiomeDef', () => {
    it('accepts a minimal valid BiomeDef', () => {
      expect(validateBiomeDef(minimalBiome)).toEqual({
        ok: true,
        value: minimalBiome,
        warnings: [],
      });
    });

    it('rejects wrong types, bad slugs, and missing required fields', () => {
      expect(validateBiomeDef('forest').ok).toBe(false);

      const badId = validateBiomeDef({ ...minimalBiome, id: 'Bad Biome' });
      expect(badId.ok).toBe(false);
      if (!badId.ok) expect(badId.error).toContain('slug');

      const badPreset = validateBiomeDef({
        ...minimalBiome,
        atmospherePreset: 'Not Valid!',
      });
      expect(badPreset.ok).toBe(false);
      if (!badPreset.ok) expect(badPreset.error).toContain('atmospherePreset');

      const badGain = validateBiomeDef({
        ...minimalBiome,
        ambience: { ...minimalBiome.ambience, rain: 2 },
      });
      expect(badGain.ok).toBe(false);
      if (!badGain.ok) expect(badGain.error).toContain('ambience.rain');

      const badCutoff = validateBiomeDef({
        ...minimalBiome,
        ambience: { ...minimalBiome.ambience, rainFilterCutoff: 0 },
      });
      expect(badCutoff.ok).toBe(false);
      if (!badCutoff.ok) expect(badCutoff.error).toContain('rainFilterCutoff');

      const badUnlock = validateBiomeDef({
        ...minimalBiome,
        unlocks: ['valid_id', 'INVALID'],
      });
      expect(badUnlock.ok).toBe(false);
      if (!badUnlock.ok) expect(badUnlock.error).toContain('unlocks[1]');

      const missingUnlocks = { ...minimalBiome } as Record<string, unknown>;
      delete missingUnlocks.unlocks;
      const resMissingUnlocks = validateBiomeDef(missingUnlocks);
      expect(resMissingUnlocks.ok).toBe(false);
      if (!resMissingUnlocks.ok) expect(resMissingUnlocks.error).toContain('unlocks');
    });

    it('accepts optional roomTone with kind walla and liveliness in [0, 1]', () => {
      const withRoomTone: BiomeDef = {
        ...minimalBiome,
        id: 'pub',
        roomTone: { kind: 'walla', liveliness: 0.75 },
      };
      expect(validateBiomeDef(withRoomTone)).toEqual({
        ok: true,
        value: withRoomTone,
        warnings: [],
      });

      const withSrc: BiomeDef = {
        ...withRoomTone,
        roomTone: { kind: 'walla', liveliness: 0.5, src: '/assets/audio/walla.ogg' },
      };
      expect(validateBiomeDef(withSrc)).toEqual({
        ok: true,
        value: withSrc,
        warnings: [],
      });

      const badKind = validateBiomeDef({
        ...minimalBiome,
        roomTone: { kind: 'speech', liveliness: 0.5 },
      });
      expect(badKind.ok).toBe(false);
      if (!badKind.ok) expect(badKind.error).toContain('roomTone.kind');

      const badLiveliness = validateBiomeDef({
        ...minimalBiome,
        roomTone: { kind: 'walla', liveliness: 1.5 },
      });
      expect(badLiveliness.ok).toBe(false);
      if (!badLiveliness.ok) expect(badLiveliness.error).toContain('roomTone.liveliness');

      const badType = validateBiomeDef({
        ...minimalBiome,
        roomTone: 'walla',
      });
      expect(badType.ok).toBe(false);
    });
  });

  describe('validateAchievementDef', () => {
    it('accepts all three AchievementTrigger variants', () => {
      expect(validateAchievementDef(minimalAchievement)).toEqual({
        ok: true,
        value: minimalAchievement,
        warnings: [],
      });

      const allBiomes: AchievementDef = {
        id: 'cartographer',
        name: 'Cartographer',
        description: 'Discover all biomes',
        trigger: { kind: 'biomes_discovered', all: true },
      };
      expect(validateAchievementDef(allBiomes)).toEqual({
        ok: true,
        value: allBiomes,
        warnings: [],
      });

      const rainSitter: AchievementDef = {
        id: 'rain-watcher',
        name: 'Rain Watcher',
        description: 'Sit in the rain',
        trigger: { kind: 'sit_in_rain' },
      };
      expect(validateAchievementDef(rainSitter)).toEqual({
        ok: true,
        value: rainSitter,
        warnings: [],
      });

      const pomoExplorer: AchievementDef = {
        id: 'pomo-explorer',
        name: 'Focus Explorer',
        description: 'Complete a Pomodoro in a new biome',
        trigger: { kind: 'pomodoro_in_new_biome' },
      };
      expect(validateAchievementDef(pomoExplorer)).toEqual({
        ok: true,
        value: pomoExplorer,
        warnings: [],
      });
    });

    it('rejects wrong types, bad slugs, invalid triggers, and missing required fields', () => {
      expect(validateAchievementDef(123).ok).toBe(false);

      const badSlug = validateAchievementDef({
        ...minimalAchievement,
        id: 'bad slug',
      });
      expect(badSlug.ok).toBe(false);
      if (!badSlug.ok) expect(badSlug.error).toContain('slug');

      const missingDesc = { ...minimalAchievement } as Record<string, unknown>;
      delete missingDesc.description;
      const resMissingDesc = validateAchievementDef(missingDesc);
      expect(resMissingDesc.ok).toBe(false);
      if (!resMissingDesc.ok) expect(resMissingDesc.error).toContain('description');

      const badTriggerKind = validateAchievementDef({
        ...minimalAchievement,
        trigger: { kind: 'jump_100_times' },
      });
      expect(badTriggerKind.ok).toBe(false);
      if (!badTriggerKind.ok) expect(badTriggerKind.error).toContain('trigger.kind');

      const bothCountAndAll = validateAchievementDef({
        ...minimalAchievement,
        trigger: { kind: 'biomes_discovered', count: 2, all: true },
      });
      expect(bothCountAndAll.ok).toBe(false);
      if (!bothCountAndAll.ok) expect(bothCountAndAll.error).toContain('both');

      const neitherCountNorAll = validateAchievementDef({
        ...minimalAchievement,
        trigger: { kind: 'biomes_discovered' },
      });
      expect(neitherCountNorAll.ok).toBe(false);
      if (!neitherCountNorAll.ok) expect(neitherCountNorAll.error).toContain('count');

      const allFalse = validateAchievementDef({
        ...minimalAchievement,
        trigger: { kind: 'biomes_discovered', all: false },
      });
      expect(allFalse.ok).toBe(false);
      if (!allFalse.ok) expect(allFalse.error).toContain('trigger.all');
    });
  });

  describe('validateCatalogIndex', () => {
    it('accepts an empty catalog and a populated catalog with diagnostics', () => {
      expect(validateCatalogIndex(minimalCatalog)).toEqual({
        ok: true,
        value: minimalCatalog,
        warnings: [],
      });

      const populated: CatalogIndex = {
        schemaVersion: 1,
        assets: [minimalAssetProcedural, minimalAssetPng],
        biomes: [minimalBiome],
        achievements: [minimalAchievement],
        diagnostics: [
          {
            path: 'defs/prop/broken/asset.json',
            message: 'Missing required field "name"',
            severity: 'error',
            kind: 'asset',
          },
        ],
      };

      expect(validateCatalogIndex(populated)).toEqual({
        ok: true,
        value: populated,
        warnings: [],
      });
    });

    it('rejects missing fields, wrong types, and invalid nested entries', () => {
      expect(validateCatalogIndex(null).ok).toBe(false);

      const missingBiomes = { ...minimalCatalog } as Record<string, unknown>;
      delete missingBiomes.biomes;
      const resMissing = validateCatalogIndex(missingBiomes);
      expect(resMissing.ok).toBe(false);
      if (!resMissing.ok) expect(resMissing.error).toContain('biomes');

      const invalidAssetInCatalog = validateCatalogIndex({
        ...minimalCatalog,
        assets: [{ ...minimalAssetProcedural, id: 'INVALID' }],
      });
      expect(invalidAssetInCatalog.ok).toBe(false);
      if (!invalidAssetInCatalog.ok) {
        expect(invalidAssetInCatalog.error).toContain('assets[0]');
      }

      const invalidDiag = validateCatalogIndex({
        ...minimalCatalog,
        diagnostics: [{ path: 'x.json', message: 'oops', severity: 'fatal' }],
      });
      expect(invalidDiag.ok).toBe(false);
      if (!invalidDiag.ok) expect(invalidDiag.error).toContain('diagnostics[0]');
    });
  });

  // Acceptance criterion:
  // "A def with an unknown extra field is accepted with a warning (forward compat), not a crash."
  describe('Forward compatibility: unknown extra fields produce warnings without crashing', () => {
    it('accepts AssetDef with top-level and nested unknown extra fields and emits warnings', () => {
      const res = validateAssetDef({
        ...minimalAssetProcedural,
        futureTag: 'cozy',
        visual: { kind: 'procedural', generator: 'logSeat', futureParam: 123 },
        size: { w: 32, h: 32, z: 0 },
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual(minimalAssetProcedural);
        expect(res.warnings).toEqual([
          'Unknown field "futureTag"',
          'Unknown field "visual.futureParam"',
          'Unknown field "size.z"',
        ]);
      }
    });

    it('accepts EmitterDefaults with unknown extra fields and emits warnings', () => {
      const res = validateEmitterDefaults({
        ...validEmitter,
        reverbSend: 0.4,
        variation: { offset: 0.5, pitch: 0.05, gainJitter: 0.1 },
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual(validEmitter);
        expect(res.warnings).toEqual([
          'Unknown field "reverbSend"',
          'Unknown field "variation.gainJitter"',
        ]);
      }
    });

    it('accepts BiomeDef with unknown extra fields and emits warnings', () => {
      const res = validateBiomeDef({
        ...minimalBiome,
        musicMood: 'chill',
        ambience: { ...minimalBiome.ambience, wind: 0.2 },
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual(minimalBiome);
        expect(res.warnings).toEqual([
          'Unknown field "musicMood"',
          'Unknown field "ambience.wind"',
        ]);
      }
    });

    it('accepts AchievementDef with unknown extra fields and emits warnings', () => {
      const res = validateAchievementDef({
        ...minimalAchievement,
        iconId: 'trophy',
        trigger: { kind: 'biomes_discovered', count: 3, includeHidden: false },
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual(minimalAchievement);
        expect(res.warnings).toEqual([
          'Unknown field "iconId"',
          'Unknown field "trigger.includeHidden"',
        ]);
      }
    });

    it('validates asset lights arrays and rejects invalid kinds, radius, or colors', () => {
      const valid = validateAssetDef({
        ...minimalAssetProcedural,
        lights: [
          { kind: 'fire', x: 16, y: 44, radius: 105, color: '#FF9D42', intensity: 1, spillDx: 0, spillDy: 12, flicker: 0.6, shadowWeight: 2.2 },
          { kind: 'window', x: 49, y: 165, radius: 38, spillDx: 0, spillDy: 38 },
        ],
      });
      expect(valid.ok).toBe(true);
      if (valid.ok) {
        expect(valid.value.lights).toHaveLength(2);
        expect(valid.value.lights![0]!.color).toBe('#ff9d42');
      }

      const badKind = validateAssetDef({
        ...minimalAssetProcedural,
        lights: [{ kind: 'laser', x: 0, y: 0, radius: 30 }],
      });
      expect(badKind.ok).toBe(false);

      const badColor = validateAssetDef({
        ...minimalAssetProcedural,
        lights: [{ kind: 'point', x: 0, y: 0, radius: 30, color: 'orange' }],
      });
      expect(badColor.ok).toBe(false);

      const badRadius = validateAssetDef({
        ...minimalAssetProcedural,
        lights: [{ kind: 'point', x: 0, y: 0, radius: 0 }],
      });
      expect(badRadius.ok).toBe(false);

      const withShadow = validateAssetDef({ ...minimalAssetProcedural, castsShadow: true });
      expect(withShadow.ok).toBe(true);
      if (withShadow.ok) expect(withShadow.value.castsShadow).toBe(true);

      const badShadow = validateAssetDef({ ...minimalAssetProcedural, castsShadow: 'yes' });
      expect(badShadow.ok).toBe(false);
    });

    it('accepts CatalogIndex with unknown extra fields and propagates nested warnings', () => {
      const res = validateCatalogIndex({
        ...minimalCatalog,
        generatedAt: '2026-12-03T00:00:00Z',
        assets: [{ ...minimalAssetProcedural, futureField: true }],
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.assets).toEqual([minimalAssetProcedural]);
        expect(res.warnings).toEqual([
          'Unknown field "generatedAt"',
          'Unknown field "assets[0].futureField"',
        ]);
      }
    });
  });
});

describe('emitter gatedBy', () => {
  const base = { kind: 'crackle', radius: 100, falloff: 1, volume: 1, pan: 0.5, variation: { offset: 0, pitch: 0 } };

  it('accepts a known gate and rejects an unknown one', () => {
    const okRes = validateEmitterDefaults({ ...base, gatedBy: 'fire' });
    expect(okRes.ok && okRes.value.gatedBy).toBe('fire');
    expect(validateEmitterDefaults({ ...base, gatedBy: 'moon' }).ok).toBe(false);
  });
});
