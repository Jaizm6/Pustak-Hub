import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  clearIdbLibraryLoadFailure,
  createPreChangeSafetySnapshot,
  getIdbLibraryLoadFailure,
  getLatestSafetySnapshot,
  initializeLibraryStorage,
  loadBooks,
  resetLibraryStorageForTests,
  restoreFromLatestSafetySnapshot,
  saveBooks,
} from './storage';
import * as libraryDb from './libraryDb';
import {
  evaluateLightStartupHealth,
  runDiagnosticsSelfTest,
  runLightStartupHealthCheck,
} from './diagnosticsHealth';
import { flushLogs, getLogs, resetLoggerForTests } from './logger';
import {
  clearNoteDraft,
  getRecoverableNoteDraft,
  loadNoteDraft,
  saveNoteDraft,
} from './noteDrafts';
import type { Book } from '../types/book';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeSampleBook(id: string, title = 'Sample Book'): Book {
  return {
    id,
    title,
    author: 'Sample Author',
    genre: 'Non-Fiction',
    totalPages: 250,
    pagesRead: 40,
    status: 'reading',
    notes: '',
    rating: 0,
    format: 'epub',
    addedAt: 1700000000000,
    updatedAt: 1700000000000,
    deletedAt: null,
  };
}

describe('diagnostics self-heal, startup checks, note drafts, and self-test', () => {
  beforeEach(async () => {
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    (globalThis as unknown as { localStorage: Storage }).localStorage = createMemoryStorage();
    resetLibraryStorageForTests();
    await resetLoggerForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetLibraryStorageForTests();
    await resetLoggerForTests();
  });

  it('retries a failed library write once and logs the heal attempt', async () => {
    localStorage.setItem('pustak_books_v7', JSON.stringify([makeSampleBook('b1')]));
    await initializeLibraryStorage();

    const origWrite = libraryDb.idbWriteRecords;
    let calls = 0;
    vi.spyOn(libraryDb, 'idbWriteRecords').mockImplementation(async (store, records, deletedIds) => {
      calls++;
      if (calls === 1) {
        throw new Error('Transient IDB write glitch');
      }
      return origWrite(store, records, deletedIds);
    });

    const b2 = makeSampleBook('b2', 'Recovered Write');
    await saveBooks([makeSampleBook('b1'), b2], { replaceAll: true, reason: 'test_retry' });

    const logs = getLogs({ area: 'storage' });
    expect(logs.some((l) => l.code === 'STORAGE_WRITE_RETRY')).toBe(true);
    expect(logs.some((l) => l.code === 'STORAGE_WRITE_RETRY_OK')).toBe(true);
    expect(loadBooks().some((b) => b.id === 'b2')).toBe(true);
  });

  it('records IDB load failure and restores from latest safety snapshot only when confirmed', async () => {
    // Seed a safety snapshot with 2 books
    localStorage.setItem(
      'pustak_books_v7',
      JSON.stringify([makeSampleBook('b1', 'Book One'), makeSampleBook('b2', 'Book Two')])
    );
    await createPreChangeSafetySnapshot('before_test_crash');

    // Simulate broken IDB library load on startup
    localStorage.setItem('pustak_idb_library_v1', '1');
    localStorage.setItem('pustak_books_v7', JSON.stringify([]));
    vi.spyOn(libraryDb, 'idbGetAllRecords').mockRejectedValue(new Error('Corrupt IDB backing store'));

    const bootRes = await initializeLibraryStorage();
    expect(bootRes.backend).toBe('localStorage');
    expect(getIdbLibraryLoadFailure().failed).toBe(true);

    // Must not restore automatically
    expect(loadBooks()).toHaveLength(0);
    expect(getLogs().some((l) => l.code === 'IDB_LOAD_FAIL')).toBe(true);

    const snapSummary = await getLatestSafetySnapshot();
    expect(snapSummary).not.toBeNull();
    expect(snapSummary!.booksCount).toBe(2);

    // User-confirmed restore
    const restored = await restoreFromLatestSafetySnapshot();
    expect(restored.books).toHaveLength(2);
    expect(getIdbLibraryLoadFailure().failed).toBe(false);
    clearIdbLibraryLoadFailure();
    expect(getLogs().some((l) => l.code === 'SNAPSHOT_RESTORE_OK')).toBe(true);
  });

  it('evaluates light startup health checks and logs FAIL lines only', async () => {
    const pureFails = evaluateLightStartupHealth({
      idbLoadFailed: true,
      idbLoadError: 'open failed',
      duplicateBookIds: 2,
      duplicateShelfIds: 0,
      storageAvailable: true,
      quotaUsageRatio: 0.97,
    });
    expect(pureFails).toHaveLength(3);
    expect(pureFails.every((l) => l.status === 'FAIL')).toBe(true);

    await initializeLibraryStorage();
    const cleanRun = await runLightStartupHealthCheck();
    expect(cleanRun.failLines).toHaveLength(0);

    // Now force duplicate IDs in storage to verify FAIL logging
    localStorage.setItem(
      'pustak_books_v7',
      JSON.stringify([makeSampleBook('dup1'), makeSampleBook('dup1')])
    );
    resetLibraryStorageForTests();
    const failRun = await runLightStartupHealthCheck();
    expect(failRun.failLines.some((l) => l.section === 'Integrity')).toBe(true);
    await flushLogs();
    expect(getLogs().some((l) => l.code === 'STARTUP_HEALTH_FAIL')).toBe(true);
  });

  it('runs 5-line diagnostics self-test with PASS/FAIL status per line', async () => {
    localStorage.setItem('pustak_books_v7', JSON.stringify([makeSampleBook('b1')]));
    await initializeLibraryStorage();

    const result = await runDiagnosticsSelfTest();
    expect(result.lines).toHaveLength(5);
    expect(result.lines.map((l) => l.name)).toEqual([
      'IndexedDB Available',
      'Write & Read-Back Test',
      'Load Timing',
      'Storage Quota',
      'Persistent Storage',
    ]);
    for (const line of result.lines) {
      expect(['PASS', 'FAIL']).toContain(line.status);
    }
    expect(result.lines[0].status).toBe('PASS');
    expect(result.lines[1].status).toBe('PASS');
    expect(result.lines[2].status).toBe('PASS');
  });

  it('persists, recovers, and clears note-editor drafts without leaking text', () => {
    saveNoteDraft('book_99', 'Unsaved reflection paragraph', 1700000005000);
    expect(loadNoteDraft('book_99')?.text).toBe('Unsaved reflection paragraph');

    // Recoverable when different from saved notes
    const recovered = getRecoverableNoteDraft('book_99', 'Older saved notes');
    expect(recovered?.text).toBe('Unsaved reflection paragraph');

    // Not recoverable when already saved identically
    expect(getRecoverableNoteDraft('book_99', 'Unsaved reflection paragraph')).toBeNull();

    clearNoteDraft('book_99');
    expect(loadNoteDraft('book_99')).toBeNull();
  });
});
