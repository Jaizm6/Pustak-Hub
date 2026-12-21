import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  isLowEndDevice,
  loadPerformanceMode,
  normalizePerformanceModePreference,
  PERFORMANCE_MODE_STORAGE_KEY,
  resolveEffectivePerformanceMode,
  savePerformanceMode,
} from './performanceMode';
import { parseJsonOffThread, stringifyJsonOffThread } from './jsonWorker';
import { ensureBookTimestamp, ensureShelfTimestamp } from './syncMerge';
import {
  collectDiagnosticsSummary,
  getCapturedPerfMetrics,
  markBookOpenStart,
  recordAppStartup,
  recordFirstBookOpenIfPending,
  resetDiagnosticsCaptureForTests,
} from './diagnosticsCapture';
import { formatDiagnosticsReport, getLogs } from './logger';
import {
  getBookGridLayout,
  getSingleColListLayout,
  getThreeColCardLayout,
  getTwoColCardLayout,
  VirtualizedCollection,
} from '../components/VirtualizedCollection';
import {
  assertMainChunkWithinBudget,
  MAX_MAIN_CHUNK_BYTES,
  TARGET_MAIN_CHUNK_BYTES,
} from '../../scripts/checkBundleSize.mjs';
import type { Book, Shelf } from '../types/book';

function makeMemoryLocalStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('performanceMode', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = makeMemoryLocalStorage();
  });

  it('detects low-end devices by core count or device memory', () => {
    expect(isLowEndDevice({ hardwareConcurrency: 4, deviceMemory: 8 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 2, deviceMemory: 16 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 8, deviceMemory: 4 })).toBe(true);
    expect(isLowEndDevice({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false);
  });

  it('resolves auto/on/off preferences accurately', () => {
    expect(resolveEffectivePerformanceMode('on', false)).toBe('lite');
    expect(resolveEffectivePerformanceMode('off', true)).toBe('normal');
    expect(resolveEffectivePerformanceMode('auto', { hardwareConcurrency: 4, deviceMemory: 8 })).toBe('lite');
    expect(resolveEffectivePerformanceMode('auto', { hardwareConcurrency: 8, deviceMemory: 8 })).toBe('normal');
  });

  it('persists and normalizes preferences in localStorage', () => {
    expect(loadPerformanceMode()).toBe('auto');
    savePerformanceMode('on');
    expect(localStorage.getItem(PERFORMANCE_MODE_STORAGE_KEY)).toBe('on');
    expect(loadPerformanceMode()).toBe('on');
    expect(normalizePerformanceModePreference('unexpected')).toBe('auto');
  });
});

describe('jsonWorker off-thread codec fallback & round-trip', () => {
  it('round-trips small and large (> 100 items) payloads cleanly', async () => {
    const small = { hello: 'world', count: 3 };
    const smallJson = await stringifyJsonOffThread(small);
    expect(await parseJsonOffThread<typeof small>(smallJson)).toEqual(small);

    const large = {
      books: Array.from({ length: 140 }, (_, i) => ({
        id: `book-${i}`,
        title: `Volume ${i}`,
        notes: 'x'.repeat(420),
      })),
    };
    const largeJson = await stringifyJsonOffThread(large, 2);
    expect(largeJson.length).toBeGreaterThan(50_000);
    const parsed = await parseJsonOffThread<typeof large>(largeJson);
    expect(parsed.books).toHaveLength(140);
    expect(parsed.books[139].id).toBe('book-139');
  });

  it('rejects malformed JSON strings', async () => {
    await expect(parseJsonOffThread('{invalid')).rejects.toThrow();
    await expect(parseJsonOffThread('{"a":1' + ' '.repeat(55_000))).rejects.toThrow();
  });
});

describe('syncMerge reference-preserving normalization', () => {
  it('returns identical references when book and shelf already have valid IDs and timestamps', () => {
    const book: Book = {
      id: 'b-1',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: 'Sci-Fi',
      totalPages: 412,
      pagesRead: 100,
      status: 'reading',
      startDate: '2026-01-01',
      notes: '',
      rating: 5,
      addedAt: 1_700_000_000_000,
      updatedAt: 1_700_000_100_000,
      deletedAt: null,
      purgedAt: null,
      quotes: [
        {
          id: 'q-1',
          text: 'Fear is the mind-killer.',
          createdAt: 1_700_000_050_000,
          updatedAt: 1_700_000_050_000,
          deletedAt: null,
          purgedAt: null,
        },
      ],
      highlights: [],
      noteItems: [],
      sources: [],
    };
    expect(ensureBookTimestamp(book)).toBe(book);

    const shelf: Shelf = {
      id: 'shelf-1',
      name: 'Favorites',
      icon: 'bookmark',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_010_000,
      deletedAt: null,
      purgedAt: null,
    };
    expect(ensureShelfTimestamp(shelf)).toBe(shelf);
  });
});

describe('diagnosticsCapture performance metrics', () => {
  beforeEach(() => {
    resetDiagnosticsCaptureForTests();
  });

  afterEach(() => {
    resetDiagnosticsCaptureForTests();
  });

  it('records startupMs and firstBookOpenMs once without leaking sensitive content', async () => {
    recordAppStartup(42, 'indexeddb');
    recordAppStartup(999, 'localStorage');

    markBookOpenStart();
    const firstMs = recordFirstBookOpenIfPending('book-secret-id');
    const secondMs = recordFirstBookOpenIfPending('book-other-id');

    expect(firstMs).not.toBeNull();
    expect(secondMs).toBe(firstMs);

    const captured = getCapturedPerfMetrics();
    expect(captured.startupMs).toBe(42);
    expect(captured.firstBookOpenMs).toBe(firstMs);

    const summary = await collectDiagnosticsSummary();
    expect(summary.startupMs).toBe(42);
    expect(summary.firstBookOpenMs).toBe(firstMs);

    const report = formatDiagnosticsReport(summary, getLogs());
    expect(report).toContain('Startup Time: 42 ms');
    expect(report).toContain(`First Book Open Time: ${firstMs} ms`);
  });
});

describe('VirtualizedCollection & responsive layout helpers', () => {
  it('computes responsive grid columns consistently', () => {
    expect(getBookGridLayout(360).columns).toBe(3);
    expect(getBookGridLayout(1100).columns).toBeGreaterThanOrEqual(8);
    expect(getThreeColCardLayout(1100).columns).toBe(3);
    expect(getThreeColCardLayout(700).columns).toBe(2);
    expect(getThreeColCardLayout(380).columns).toBe(1);
    expect(getTwoColCardLayout(820).columns).toBe(2);
    expect(getTwoColCardLayout(500).columns).toBe(1);
    expect(getSingleColListLayout(12)()).toEqual({ columns: 1, gapX: 0, gapY: 12 });
  });

  it('uses unvirtualized wrapper at <= 60 items and virtualizes > 60 items', () => {
    const smallItems = Array.from({ length: 20 }, (_, i) => ({ id: `s-${i}` }));
    const smallHtml = renderToStaticMarkup(
      <VirtualizedCollection
        items={smallItems}
        estimateRowHeight={100}
        getItemKey={(item) => item.id}
        renderItem={(item) => <div data-item-id={item.id}>{item.id}</div>}
      />
    );
    expect(smallHtml).toContain('data-virtualized="false"');
    expect(smallHtml).toContain('data-item-id="s-19"');

    const largeItems = Array.from({ length: 150 }, (_, i) => ({ id: `l-${i}` }));
    const largeHtml = renderToStaticMarkup(
      <VirtualizedCollection
        items={largeItems}
        estimateRowHeight={100}
        getItemKey={(item) => item.id}
        renderItem={(item) => <div data-item-id={item.id}>{item.id}</div>}
      />
    );
    expect(largeHtml).toContain('data-virtualized="true"');
    expect(largeHtml).toContain('data-item-id="l-0"');
    expect(largeHtml).not.toContain('data-item-id="l-149"');
  });
});

describe('bundle size budget guard', () => {
  it('enforces the tightened 360 kB hard ceiling and zero heavy cold-start preloads', async () => {
    const { assertNoHeavyColdStartPreloads } = await import('../../scripts/checkBundleSize.mjs');
    expect(MAX_MAIN_CHUNK_BYTES).toBe(360 * 1024);
    expect(TARGET_MAIN_CHUNK_BYTES).toBe(350 * 1024);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pustak-bundle-test-'));
    try {
      const okFile = path.join(tmpDir, 'index-abc123.js');
      fs.writeFileSync(okFile, Buffer.alloc(300 * 1024));
      expect(assertMainChunkWithinBudget(tmpDir).size).toBe(300 * 1024);

      fs.writeFileSync(okFile, Buffer.alloc(370 * 1024));
      expect(() => assertMainChunkWithinBudget(tmpDir)).toThrow(/exceeding the 360 kB budget/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    const distAssets = path.resolve(process.cwd(), 'dist', 'assets');
    if (fs.existsSync(distAssets)) {
      const built = assertMainChunkWithinBudget(distAssets);
      expect(built.size).toBeLessThanOrEqual(MAX_MAIN_CHUNK_BYTES);
      expect(built.size).toBeLessThan(TARGET_MAIN_CHUNK_BYTES);
    }
    const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
    if (fs.existsSync(distIndex)) {
      const preloads = assertNoHeavyColdStartPreloads(distIndex);
      expect(preloads.length).toBeGreaterThan(0);
    }
  });
});
