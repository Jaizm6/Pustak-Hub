import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_MAIN_CHUNK_BYTES = 450 * 1024;
export const TARGET_MAIN_CHUNK_BYTES = 350 * 1024;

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
    console.log(
      `[bundle-check] PASS: ${result.name} is ${result.sizeKb} kB (target < 350 kB, hard limit ${(
        result.maxBytes / 1024
      ).toFixed(0)} kB)`
    );
  } catch (err) {
    console.error(`[bundle-check] FAIL: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
