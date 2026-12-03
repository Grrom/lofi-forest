import {
  validateAchievementDef,
  validateAssetDef,
  validateBiomeDef,
  type AchievementDef,
  type AssetDef,
  type BiomeDef,
  type CatalogDiagnostic,
  type CatalogIndex,
  type ContentKind,
  type ValidationResult,
} from '@lofi/shared';

export interface CatalogInputFile {
  path: string;
  text: string;
}

const ASSET_DEF_PATH_RE = /(?:^|\/)defs\/[^/]+\/[^/]+\/asset\.json$/;
const BIOME_DEF_PATH_RE = /(?:^|\/)biomes\/(?:.+\/)?[^/]+\.json$/;
const ACHIEVEMENT_DEF_PATH_RE = /(?:^|\/)achievements\/(?:.+\/)?[^/]+\.json$/;

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

/**
 * Determine which content schema applies to a file path, or null if the path
 * is not a catalog content definition (e.g., maps, manifest, PNGs).
 */
export function classifyCatalogFile(path: string): ContentKind | null {
  const norm = normalizePath(path);
  if (ASSET_DEF_PATH_RE.test(norm)) return 'asset';
  if (BIOME_DEF_PATH_RE.test(norm)) return 'biome';
  if (ACHIEVEMENT_DEF_PATH_RE.test(norm)) return 'achievement';
  return null;
}

function compareById<T extends { id: string }>(a: T, b: T): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function pushWarnings(
  diagnostics: CatalogDiagnostic[],
  path: string,
  kind: ContentKind,
  warnings: string[]
): void {
  for (const warning of warnings) {
    diagnostics.push({
      path,
      message: warning,
      severity: 'warning',
      kind,
    });
  }
}

function validateAndCollectById<T extends { id: string }>(
  filePath: string,
  parsed: unknown,
  kind: ContentKind,
  validator: (input: unknown) => ValidationResult<T>,
  seenIds: Map<string, string>,
  target: T[],
  diagnostics: CatalogDiagnostic[]
): void {
  const res = validator(parsed);
  if (!res.ok) {
    diagnostics.push({
      path: filePath,
      message: res.error,
      severity: 'error',
      kind,
    });
    return;
  }

  const firstIdPath = seenIds.get(res.value.id);
  if (firstIdPath !== undefined) {
    diagnostics.push({
      path: filePath,
      message: `Duplicate ${kind} id "${res.value.id}" (already defined in "${firstIdPath}")`,
      severity: 'error',
      kind,
    });
    return;
  }

  seenIds.set(res.value.id, filePath);
  pushWarnings(diagnostics, filePath, kind, res.warnings);
  target.push(res.value);
}

/**
 * Pure catalog builder: parses and validates asset, biome, and achievement JSON
 * definitions into a sorted CatalogIndex. Invalid JSON, schema errors,
 * duplicate IDs, and duplicate tile gids are recorded in `diagnostics`
 * (first valid definition wins) without throwing.
 */
export function buildCatalog(files: readonly CatalogInputFile[]): CatalogIndex {
  const assets: AssetDef[] = [];
  const biomes: BiomeDef[] = [];
  const achievements: AchievementDef[] = [];
  const diagnostics: CatalogDiagnostic[] = [];

  const seenAssetIds = new Map<string, string>();
  const seenGids = new Map<number, string>();
  const seenBiomeIds = new Map<string, string>();
  const seenAchievementIds = new Map<string, string>();

  for (const file of files) {
    const kind = classifyCatalogFile(file.path);
    if (!kind) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(file.text);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      diagnostics.push({
        path: file.path,
        message: `Invalid JSON: ${reason}`,
        severity: 'error',
        kind,
      });
      continue;
    }

    if (kind === 'asset') {
      const res = validateAssetDef(parsed);
      if (!res.ok) {
        diagnostics.push({
          path: file.path,
          message: res.error,
          severity: 'error',
          kind: 'asset',
        });
        continue;
      }

      const firstIdPath = seenAssetIds.get(res.value.id);
      if (firstIdPath !== undefined) {
        diagnostics.push({
          path: file.path,
          message: `Duplicate asset id "${res.value.id}" (already defined in "${firstIdPath}")`,
          severity: 'error',
          kind: 'asset',
        });
        continue;
      }

      if (res.value.gid !== undefined) {
        const firstGidPath = seenGids.get(res.value.gid);
        if (firstGidPath !== undefined) {
          diagnostics.push({
            path: file.path,
            message: `Duplicate gid ${res.value.gid} (already defined in "${firstGidPath}")`,
            severity: 'error',
            kind: 'asset',
          });
          continue;
        }
      }

      seenAssetIds.set(res.value.id, file.path);
      if (res.value.gid !== undefined) {
        seenGids.set(res.value.gid, file.path);
      }
      pushWarnings(diagnostics, file.path, 'asset', res.warnings);
      assets.push(res.value);
    } else if (kind === 'biome') {
      validateAndCollectById(
        file.path,
        parsed,
        'biome',
        validateBiomeDef,
        seenBiomeIds,
        biomes,
        diagnostics
      );
    } else {
      validateAndCollectById(
        file.path,
        parsed,
        'achievement',
        validateAchievementDef,
        seenAchievementIds,
        achievements,
        diagnostics
      );
    }
  }

  assets.sort(compareById);
  biomes.sort(compareById);
  achievements.sort(compareById);

  return {
    schemaVersion: 1,
    assets,
    biomes,
    achievements,
    diagnostics,
  };
}
