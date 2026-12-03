import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogIndex } from '@lofi/shared';
import {
  buildCatalog,
  type CatalogInputFile,
} from '../src/engine/assets/catalogBuilder';

const CONTENT_SUBDIRS = ['defs', 'biomes', 'achievements'] as const;

function compareLex(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function collectJsonFiles(
  rootDir: string,
  currentDir: string,
  out: string[]
): void {
  if (!existsSync(currentDir)) return;

  const entries = readdirSync(currentDir, { withFileTypes: true });
  entries.sort((a, b) => compareLex(a.name, b.name));

  for (const entry of entries) {
    const fullPath = join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectJsonFiles(rootDir, fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      out.push(relative(rootDir, fullPath).replace(/\\/g, '/'));
    }
  }
}

/** Read all candidate content JSON files from an assets directory in deterministic path order. */
export function readCatalogInputFiles(assetsDir: string): CatalogInputFile[] {
  const relPaths: string[] = [];
  for (const subdir of CONTENT_SUBDIRS) {
    collectJsonFiles(assetsDir, join(assetsDir, subdir), relPaths);
  }
  relPaths.sort(compareLex);

  return relPaths.map((relPath) => ({
    path: relPath,
    text: readFileSync(join(assetsDir, relPath), 'utf-8'),
  }));
}

export interface GenerateCatalogOptions {
  assetsDir?: string;
  outputPath?: string;
}

export interface GenerateCatalogResult {
  outputPath: string;
  catalog: CatalogIndex;
}

/** Scan `assetsDir` (default `apps/web/public/assets`), build the catalog, and write `catalog.json`. */
export function generateCatalog(
  options: GenerateCatalogOptions = {}
): GenerateCatalogResult {
  const defaultAssetsDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../public/assets'
  );
  const assetsDir = options.assetsDir ?? defaultAssetsDir;
  const outputPath = options.outputPath ?? resolve(assetsDir, 'catalog.json');

  const files = readCatalogInputFiles(assetsDir);
  const catalog = buildCatalog(files);

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf-8');

  return { outputPath, catalog };
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('gen-catalog.ts') ||
    process.argv[1].endsWith('gen-catalog.js'))
) {
  const { outputPath, catalog } = generateCatalog();
  console.log(
    `[CatalogGenerator] Wrote ${outputPath} (${catalog.assets.length} assets, ${catalog.biomes.length} biomes, ${catalog.achievements.length} achievements, ${catalog.diagnostics.length} diagnostics)`
  );
  for (const diag of catalog.diagnostics) {
    if (diag.severity === 'error') {
      console.warn(`[CatalogGenerator] ${diag.path}: ${diag.message}`);
    }
  }
}
