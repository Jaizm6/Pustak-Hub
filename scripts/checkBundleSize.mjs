import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_MAIN_CHUNK_BYTES = 360 * 1024;
export const TARGET_MAIN_CHUNK_BYTES = 350 * 1024;

export const FORBIDDEN_COLD_START_MODULES = [
  'vendor-zod',
  'googleBooks',
  'IsbnScannerModal',
  'MarkdownPreview',
  'notionLibrary',
  'ExchangeModal',
  'DashboardView',
  'dashboardSelectors',
  'AddBookModal',
  'BookDetailPage',
  'SettingsModal',
];

export function findMainEntryChunk(assetsDir) {
  if (!fs.existsSync(assetsDir)) {
    throw new Error(`Build assets directory not found: ${assetsDir}`);
  }
  const files = fs
    .readdirSync(assetsDir)
    .filter((name) => /^index-[^.]+\.js$/.test(name));

  if (files.length === 0) {
    throw new Error(`No main entry chunk (index-*.js) found in ${assetsDir}`);
  }

  let largest = { name: files[0], size: 0, fullPath: '' };
  for (const name of files) {
    const fullPath = path.join(assetsDir, name);
    const stat = fs.statSync(fullPath);
    if (stat.size > largest.size) {
      largest = { name, size: stat.size, fullPath };
    }
  }
  return largest;
}

export function assertNoHeavyColdStartPreloads(
  indexHtmlPath = path.resolve(process.cwd(), 'dist', 'index.html'),
  forbidden = FORBIDDEN_COLD_START_MODULES
) {
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(`Build index.html not found: ${indexHtmlPath}`);
  }
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const preloadMatches = Array.from(
    html.matchAll(/(?:href|src)=["']\/assets\/([^"'/?#]+\.js)["']/gi),
    (m) => m[1]
  );
  const violations = [];
  for (const asset of preloadMatches) {
    for (const marker of forbidden) {
      if (asset.includes(marker)) {
        violations.push(`${asset} (matched forbidden cold-start module "${marker}")`);
      }
    }
  }
  if (violations.length > 0) {
    throw new Error(
      `Cold-start preload check failed: heavy modules leaked into index.html:\n  - ${violations.join('\n  - ')}`
    );
  }
  return preloadMatches;
}

export function assertMainChunkWithinBudget(
  assetsDir = path.resolve(process.cwd(), 'dist', 'assets'),
  maxBytes = MAX_MAIN_CHUNK_BYTES
) {
  const mainChunk = findMainEntryChunk(assetsDir);
  const sizeKb = (mainChunk.size / 1024).toFixed(2);
  const budgetKb = (maxBytes / 1024).toFixed(0);
  if (mainChunk.size > maxBytes) {
    throw new Error(
      `Bundle size check failed: ${mainChunk.name} is ${sizeKb} kB, exceeding the ${budgetKb} kB budget.`
    );
  }
  return { ...mainChunk, sizeKb: Number(sizeKb), maxBytes };
}

const isDirectRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  try {
    const result = assertMainChunkWithinBudget();
    const preloads = assertNoHeavyColdStartPreloads();
    console.log(
      `[bundle-check] PASS: ${result.name} is ${result.sizeKb} kB (target < 350 kB, hard limit ${(
        result.maxBytes / 1024
      ).toFixed(0)} kB); ${preloads.length} cold-start scripts, 0 forbidden heavy modules.`
    );
  } catch (err) {
    console.error(`[bundle-check] FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
