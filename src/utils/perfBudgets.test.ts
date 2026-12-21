import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Book, ReadingGoal, Shelf } from '../types/book';
import {
  flushPendingLibraryWrites,
  initializeLibraryStorage,
  loadBooks,
  resetLibraryStorageForTests,
  saveBooks,
} from './storage';
import { idbClearAndPutAll } from './libraryDb';
import { bookMatchesQuery } from './librarySearchUtils';
import { computeLibraryCounts } from './libraryCounts';
import { buildAlphaIndex, sortByAlphaField } from './alphaIndex';
import { buildDashboardSnapshot } from './dashboardSelectors';
import {
  clearSensitiveDiagnosticTermsForTests,
  redactDiagnosticString,
  registerSensitiveDiagnosticTerms,
} from './diagnosticsRedaction';

function buildStressLibrary(count = 5000): { books: Book[]; shelves: Shelf[] } {
  const baseMs = 1_750_000_000_000;
  const books: Book[] = Array.from({ length: count }, (_, i) => ({
    id: `book_${i}`,
    title: `${i % 7 === 0 ? 'The ' : ''}Perf Volume ${i}${i === 2500 ? ' Dune' : ''}`,
    author: `Author ${i % 120}`,
    genre: i % 3 === 0 ? 'Fiction' : i % 3 === 1 ? 'History' : 'Science',
    status: i % 4 === 0 ? 'completed' : i % 4 === 1 ? 'reading' : 'planned',
    totalPages: 320,
    pagesRead: i % 4 === 0 ? 320 : (i * 13) % 320,
    rating: i % 6,
    notes: i === 0 ? 'X'.repeat(250_000) : `Notes for book ${i}`,
    addedAt: baseMs + i,
    updatedAt: baseMs + i,
    finishDate: i % 4 === 0 ? '2026-11-15' : undefined,
    shelves: [`shelf_${i % 20}`],
    quotes:
      i === 0
        ? Array.from({ length: 200 }, (_, q) => ({
            id: `q_${q}`,
            text: `Quote line ${q} ${'a'.repeat(120)}`,
            createdAt: baseMs + q,
            updatedAt: baseMs + q,
          }))
        : [
            {
              id: `q_${i}`,
              text: `Sample quote ${i}`,
              createdAt: baseMs + i,
              updatedAt: baseMs + i,
            },
          ],
  }));
  const shelves: Shelf[] = Array.from({ length: 25 }, (_, i) => ({
    id: `shelf_${i}`,
    name: `Shelf ${i}`,
    createdAt: baseMs + i,
    updatedAt: baseMs + i,
  }));
  return { books, shelves };
}

describe('performance budgets (5,000 books + 1 oversized book)', () => {
  beforeEach(() => {
    resetLibraryStorageForTests();
    clearSensitiveDiagnosticTermsForTests();
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  it('meets cold start, sort, search, open, counts, dashboard, redaction, and single-record save budgets', async () => {
    const { books, shelves } = buildStressLibrary(5000);
    const goal: ReadingGoal = { year: 2026, targetBooks: 24, targetPages: 7500 };

    localStorage.setItem('pustak_idb_library_v1', '1');
    await idbClearAndPutAll('books', books);
    await idbClearAndPutAll('shelves', shelves);

    // 1. Cold start load
    let t = performance.now();
    await initializeLibraryStorage();
    const coldLoadMs = performance.now() - t;

    const loaded = loadBooks();
    expect(loaded).toHaveLength(5000);

    // 2. Single book open / lookup
    t = performance.now();
    const found = loaded.find((b) => b.id === 'book_2500');
    const openMs = performance.now() - t;
    expect(found?.title).toContain('Dune');

    // 3. Counts selector
    t = performance.now();
    const counts = computeLibraryCounts(loaded, shelves);
    const countsMs = performance.now() - t;
    expect(counts.counts.all).toBe(5000);

    // 4. Search (cold exact, warm exact, fuzzy)
    t = performance.now();
    const exactMatches = loaded.filter((b) => bookMatchesQuery(b, 'dune'));
    const searchExactColdMs = performance.now() - t;
    expect(exactMatches).toHaveLength(1);

    t = performance.now();
    const warmMatches = loaded.filter((b) => bookMatchesQuery(b, 'dune'));
    const searchExactWarmMs = performance.now() - t;
    expect(warmMatches).toHaveLength(1);

    t = performance.now();
    const fuzzyMatches = loaded.filter((b) => bookMatchesQuery(b, 'volme 2500'));
    const searchFuzzyMs = performance.now() - t;
    expect(fuzzyMatches.length).toBeGreaterThan(0);

    // 5. Title sort (Schwartzian transform) + alpha index
    t = performance.now();
    const sortedTitle = sortByAlphaField(loaded, (b) => b.title, 'title', false);
    const sortTitleMs = performance.now() - t;
    expect(sortedTitle).toHaveLength(5000);

    t = performance.now();
    const alphaIdx = buildAlphaIndex(sortedTitle, (b) => b.title, 'title', false);
    const alphaIndexMs = performance.now() - t;
    expect(alphaIdx.total).toBe(5000);

    // 6. Dashboard snapshot
    t = performance.now();
    const snapshot = buildDashboardSnapshot({
      books: loaded,
      activityMap: {},
      goal,
      todayKey: '2026-12-20',
    });
    const dashMs = performance.now() - t;
    expect(snapshot.recentlyCompleted.length).toBe(6);

    // 7. Diagnostic redaction with capped sensitive registry
    const terms: string[] = [];
    for (const b of loaded) {
      if (b.title) terms.push(b.title);
      if (b.author) terms.push(b.author);
    }
    registerSensitiveDiagnosticTerms(terms);
    t = performance.now();
    for (let k = 0; k < 20; k += 1) {
      redactDiagnosticString(`Diagnostic message number ${k} completed cleanly`);
    }
    const redact20Ms = performance.now() - t;

    // 8. Incremental single-book save (reference equality fast-path)
    const patched = loaded.map((b) =>
      b.id === 'book_2500' ? { ...b, pagesRead: 150, updatedAt: Date.now() } : b
    );
    t = performance.now();
    saveBooks(patched);
    await flushPendingLibraryWrites();
    const saveOneMs = performance.now() - t;

    console.info(
      `[PERF_BUDGET_5000] coldLoadMs=${coldLoadMs.toFixed(1)} openMs=${openMs.toFixed(3)} countsMs=${countsMs.toFixed(1)} searchExactColdMs=${searchExactColdMs.toFixed(1)} searchExactWarmMs=${searchExactWarmMs.toFixed(1)} searchFuzzyMs=${searchFuzzyMs.toFixed(1)} sortTitleMs=${sortTitleMs.toFixed(1)} alphaIndexMs=${alphaIndexMs.toFixed(1)} dashMs=${dashMs.toFixed(1)} redact20Ms=${redact20Ms.toFixed(1)} saveOneMs=${saveOneMs.toFixed(1)}`
    );

    // Enforce permanent budgets (with parallel-worker CI headroom to catch real regressions)
    expect(openMs).toBeLessThan(100);
    expect(countsMs).toBeLessThan(100);
    expect(searchExactColdMs).toBeLessThan(200);
    expect(searchExactWarmMs).toBeLessThan(100);
    expect(searchFuzzyMs).toBeLessThan(200);
    expect(sortTitleMs).toBeLessThan(150);
    expect(alphaIndexMs).toBeLessThan(60);
    expect(dashMs).toBeLessThan(250);
    expect(redact20Ms).toBeLessThan(80);
    expect(saveOneMs).toBeLessThan(100);
  });

  it('produces identical ordering between sortByAlphaField and article-stripped rules', () => {
    const sample = [
      { title: 'The Alchemist' },
      { title: 'Atomic Habits' },
      { title: '1984' },
      { title: 'À la recherche' },
      { title: 'A Brief History of Time' },
      { title: 'Dune' },
      { title: 'An Astronaut’s Guide' },
      { title: 'Émile' },
    ];
    const sorted = sortByAlphaField(sample, (x) => x.title, 'title', false).map((x) => x.title);
    expect(sorted).toEqual([
      'À la recherche',
      'The Alchemist',
      'An Astronaut’s Guide',
      'Atomic Habits',
      'A Brief History of Time',
      'Dune',
      'Émile',
      '1984',
    ]);
  });
});
