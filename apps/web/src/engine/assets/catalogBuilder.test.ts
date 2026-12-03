import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateCatalogIndex, type AssetDef, type BiomeDef, type AchievementDef } from '@lofi/shared';
import { buildCatalog, classifyCatalogFile } from './catalogBuilder';
import { generateCatalog } from '../../../scripts/gen-catalog';

function makeAsset(overrides: Partial<AssetDef> = {}): AssetDef {
  return {
    schemaVersion: 1,
    id: 'log_seat',
    name: 'Log Seat',
    category: 'seat',
    visual: { kind: 'procedural', generator: 'logSeat' },
    baseY: 24,
    size: { w: 32, h: 32 },
    ...overrides,
  };
}

function makeBiome(overrides: Partial<BiomeDef> = {}): BiomeDef {
  return {
    id: 'forest',
    name: 'Whispering Forest',
    ambience: {
      forest: 1,
      campfire: 0.5,
      rain: 0,
      pub: 0,
      rainFilterCutoff: 20000,
    },
    atmospherePreset: 'twilight',
    unlocks: ['log_seat'],
    ...overrides,
  };
}

function makeAchievement(overrides: Partial<AchievementDef> = {}): AchievementDef {
  return {
    id: 'world-traveler',
    name: 'World Traveler',
    description: 'Discover 3 biomes',
    trigger: { kind: 'biomes_discovered', count: 3 },
    ...overrides,
  };
}

describe('buildCatalog', () => {
  // Acceptance criterion:
  // "Given valid files for two categories, the catalog lists both, sorted by id."
  it('lists valid assets from two categories sorted by id', () => {
    const zebraSeat = makeAsset({ id: 'zebra_bench', name: 'Zebra Bench', category: 'seat' });
    const acornProp = makeAsset({
      id: 'acorn_lamp',
      name: 'Acorn Lamp',
      category: 'prop',
      visual: { kind: 'png', src: 'acorn_lamp.png', frameW: 32, frameH: 32 },
    });

    const catalog = buildCatalog([
      { path: 'defs/seat/zebra_bench/asset.json', text: JSON.stringify(zebraSeat) },
      { path: 'defs/prop/acorn_lamp/asset.json', text: JSON.stringify(acornProp) },
    ]);

    expect(catalog.diagnostics).toEqual([]);
    expect(catalog.assets.map((a) => a.id)).toEqual(['acorn_lamp', 'zebra_bench']);
    expect(catalog.assets[0]).toEqual(acornProp);
    expect(catalog.assets[1]).toEqual(zebraSeat);
    expect(validateCatalogIndex(catalog).ok).toBe(true);
  });

  // Acceptance criterion:
  // "A malformed JSON file is excluded and appears in `diagnostics`; the build does not throw."
  it('excludes a malformed JSON file, records a diagnostic, and does not throw', () => {
    const validProp = makeAsset({ id: 'campfire_pit', name: 'Campfire Pit', category: 'prop' });

    const catalog = buildCatalog([
      { path: 'defs/prop/broken/asset.json', text: '{ "id": "broken", ' },
      { path: 'defs/prop/campfire_pit/asset.json', text: JSON.stringify(validProp) },
      { path: 'biomes/corrupt.json', text: 'not json at all' },
    ]);

    expect(catalog.assets.map((a) => a.id)).toEqual(['campfire_pit']);
    expect(catalog.biomes).toEqual([]);
    expect(catalog.diagnostics).toHaveLength(2);
    expect(catalog.diagnostics[0]).toMatchObject({
      path: 'defs/prop/broken/asset.json',
      severity: 'error',
      kind: 'asset',
    });
    expect(catalog.diagnostics[0].message).toContain('Invalid JSON');
    expect(catalog.diagnostics[1]).toMatchObject({
      path: 'biomes/corrupt.json',
      severity: 'error',
      kind: 'biome',
    });
    expect(validateCatalogIndex(catalog).ok).toBe(true);
  });

  it('excludes schema-invalid definitions and records validation reason in diagnostics', () => {
    const catalog = buildCatalog([
      {
        path: 'defs/prop/missing_name/asset.json',
        text: JSON.stringify({
          schemaVersion: 1,
          id: 'missing_name',
          category: 'prop',
          visual: { kind: 'procedural', generator: 'lantern' },
          baseY: 16,
          size: { w: 32, h: 32 },
        }),
      },
      {
        path: 'achievements/bad.json',
        text: JSON.stringify({ id: 'bad', name: 'Bad', description: 'Nope', trigger: { kind: 'unknown' } }),
      },
    ]);

    expect(catalog.assets).toEqual([]);
    expect(catalog.achievements).toEqual([]);
    expect(catalog.diagnostics).toHaveLength(2);
    expect(catalog.diagnostics[0]).toMatchObject({
      path: 'defs/prop/missing_name/asset.json',
      severity: 'error',
      kind: 'asset',
    });
    expect(catalog.diagnostics[0].message).toContain('name');
    expect(catalog.diagnostics[1]).toMatchObject({
      path: 'achievements/bad.json',
      severity: 'error',
      kind: 'achievement',
    });
  });

  // Acceptance criterion:
  // "Duplicate asset id and duplicate `gid` produce a diagnostic and the first wins."
  it('records diagnostics on duplicate asset id and duplicate gid, keeping the first valid entry', () => {
    const firstIdAsset = makeAsset({
      id: 'wooden_stool',
      name: 'First Stool',
      category: 'seat',
      gid: 10,
    });
    const duplicateIdAsset = makeAsset({
      id: 'wooden_stool',
      name: 'Second Stool',
      category: 'prop',
      gid: 11,
    });
    const firstGidTile = makeAsset({
      id: 'grass_tile',
      name: 'Grass Tile',
      category: 'terrain_tile',
      gid: 42,
    });
    const duplicateGidTile = makeAsset({
      id: 'moss_tile',
      name: 'Moss Tile',
      category: 'terrain_tile',
      gid: 42,
    });
    // Verify rejected duplicate id did not reserve gid 11
    const distinctAssetWithGid11 = makeAsset({
      id: 'stone_tile',
      name: 'Stone Tile',
      category: 'terrain_tile',
      gid: 11,
    });

    const catalog = buildCatalog([
      { path: 'defs/seat/wooden_stool/asset.json', text: JSON.stringify(firstIdAsset) },
      { path: 'defs/prop/wooden_stool_copy/asset.json', text: JSON.stringify(duplicateIdAsset) },
      { path: 'defs/terrain_tile/grass_tile/asset.json', text: JSON.stringify(firstGidTile) },
      { path: 'defs/terrain_tile/moss_tile/asset.json', text: JSON.stringify(duplicateGidTile) },
      { path: 'defs/terrain_tile/stone_tile/asset.json', text: JSON.stringify(distinctAssetWithGid11) },
    ]);

    expect(catalog.assets.map((a) => ({ id: a.id, name: a.name, gid: a.gid }))).toEqual([
      { id: 'grass_tile', name: 'Grass Tile', gid: 42 },
      { id: 'stone_tile', name: 'Stone Tile', gid: 11 },
      { id: 'wooden_stool', name: 'First Stool', gid: 10 },
    ]);

    expect(catalog.diagnostics).toHaveLength(2);
    expect(catalog.diagnostics[0]).toMatchObject({
      path: 'defs/prop/wooden_stool_copy/asset.json',
      severity: 'error',
      kind: 'asset',
    });
    expect(catalog.diagnostics[0].message).toContain('wooden_stool');
    expect(catalog.diagnostics[1]).toMatchObject({
      path: 'defs/terrain_tile/moss_tile/asset.json',
      severity: 'error',
      kind: 'asset',
    });
    expect(catalog.diagnostics[1].message).toContain('42');
  });

  it('collects and sorts biomes and achievements, emits warnings for unknown fields, and ignores non-content files', () => {
    const lake = makeBiome({ id: 'lake', name: 'Quiet Lake' });
    const forest = makeBiome({ id: 'forest', name: 'Whispering Forest' });
    const rainSit = makeAchievement({ id: 'rain-sitter', trigger: { kind: 'sit_in_rain' } });
    const alpha = makeAchievement({ id: 'alpha-explorer', trigger: { kind: 'biomes_discovered', all: true } });
    const futureProp = { ...makeAsset({ id: 'lantern', category: 'prop' }), extraHint: 'warm' };

    const catalog = buildCatalog([
      { path: 'maps/starter.tmj', text: '{"width":40}' },
      { path: 'manifest.json', text: '{}' },
      { path: 'defs/prop/lantern/sprite.png', text: 'binary' },
      { path: 'biomes/lake.json', text: JSON.stringify(lake) },
      { path: 'biomes/forest.json', text: JSON.stringify(forest) },
      { path: 'achievements/rain-sitter.json', text: JSON.stringify(rainSit) },
      { path: 'achievements/alpha.json', text: JSON.stringify(alpha) },
      { path: 'defs/prop/lantern/asset.json', text: JSON.stringify(futureProp) },
    ]);

    expect(catalog.biomes.map((b) => b.id)).toEqual(['forest', 'lake']);
    expect(catalog.achievements.map((a) => a.id)).toEqual(['alpha-explorer', 'rain-sitter']);
    expect(catalog.assets.map((a) => a.id)).toEqual(['lantern']);
    expect(catalog.diagnostics).toEqual([
      {
        path: 'defs/prop/lantern/asset.json',
        message: 'Unknown field "extraHint"',
        severity: 'warning',
        kind: 'asset',
      },
    ]);
    expect(classifyCatalogFile('apps/web/public/assets/defs/biomes/test/asset.json')).toBe('asset');
  });
});

describe('gen-catalog CLI & build wiring', () => {
  it('generateCatalog scans defs, biomes, and achievements directories and writes catalog.json without throwing on malformed files', () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'lofi-catalog-'));
    try {
      mkdirSync(join(tmpRoot, 'defs/seat/log_seat'), { recursive: true });
      mkdirSync(join(tmpRoot, 'defs/prop/broken'), { recursive: true });
      mkdirSync(join(tmpRoot, 'biomes'), { recursive: true });
      mkdirSync(join(tmpRoot, 'achievements'), { recursive: true });

      writeFileSync(
        join(tmpRoot, 'defs/seat/log_seat/asset.json'),
        JSON.stringify(makeAsset({ id: 'log_seat', category: 'seat' })),
        'utf-8'
      );
      writeFileSync(join(tmpRoot, 'defs/prop/broken/asset.json'), '{bad json', 'utf-8');
      writeFileSync(join(tmpRoot, 'biomes/forest.json'), JSON.stringify(makeBiome()), 'utf-8');
      writeFileSync(
        join(tmpRoot, 'achievements/world-traveler.json'),
        JSON.stringify(makeAchievement()),
        'utf-8'
      );

      const { outputPath, catalog } = generateCatalog({ assetsDir: tmpRoot });
      expect(outputPath).toBe(join(tmpRoot, 'catalog.json'));

      const written = JSON.parse(readFileSync(outputPath, 'utf-8'));
      expect(written).toEqual(catalog);
      expect(written.assets.map((a: AssetDef) => a.id)).toEqual(['log_seat']);
      expect(written.biomes.map((b: BiomeDef) => b.id)).toEqual(['forest']);
      expect(written.achievements.map((a: AchievementDef) => a.id)).toEqual(['world-traveler']);
      expect(written.diagnostics).toHaveLength(1);
      expect(written.diagnostics[0].path).toBe('defs/prop/broken/asset.json');
      expect(validateCatalogIndex(written).ok).toBe(true);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  // Acceptance criterion:
  // "`catalog.json` is gitignored and `pnpm build` generates it."
  it('catalog.json is listed in .gitignore and wired into web dev and build scripts', () => {
    const repoRoot = resolve(__dirname, '../../../../..');
    const gitignore = readFileSync(join(repoRoot, '.gitignore'), 'utf-8');
    expect(gitignore).toContain('apps/web/public/assets/catalog.json');

    const webPkg = JSON.parse(readFileSync(join(repoRoot, 'apps/web/package.json'), 'utf-8'));
    expect(webPkg.scripts.dev).toContain('gen-catalog.ts');
    expect(webPkg.scripts.build).toContain('gen-catalog.ts');
  });
});
