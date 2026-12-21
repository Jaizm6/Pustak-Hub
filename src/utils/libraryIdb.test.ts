import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  initializeLibraryStorage,
  migrateLibraryToIndexedDBOnce,
  getLibraryBackend,
  loadBooks,
  saveBooks,
  loadShelves,
  loadVocabWords,
  resetLibraryStorageForTests,
} from './storage';
import * as libraryDb from './libraryDb';
import { Book, Shelf, VocabWord } from '../types/book';

const BOOKS_KEY = 'pustak_books_v7';
const SHELVES_KEY = 'pustak_shelves_v5';
const VOCAB_KEY = 'folio_vocab_v1';
const IDB_MIGRATED_KEY = 'pustak_idb_library_v1';
const BOOKS_LEGACY_BACKUP = 'pustak_books_v7_legacy_backup';
const SHELVES_LEGACY_BACKUP = 'pustak_shelves_v5_legacy_backup';
const VOCAB_LEGACY_BACKUP = 'folio_vocab_v1_legacy_backup';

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

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 412,
    pagesRead: 100,
    status: 'reading',
    notes: 'Original notes',
    rating: 5,
    addedAt: 1000,
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

function makeShelf(overrides: Partial<Shelf> = {}): Shelf {
  return {
    id: 'shelf-1',
    name: 'Sci-Fi Classics',
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

function makeVocab(overrides: Partial<VocabWord> = {}): VocabWord {
  return {
    id: 'vocab-1',
    word: 'prescience',
    definition: 'knowledge of events before they happen',
    createdAt: 1000,
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

describe('IndexedDB library storage & migration', () => {
  const originalIndexedDB = globalThis.indexedDB;
  const originalWindow = globalThis.window;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetLibraryStorageForTests();
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: new IDBFactory(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetLibraryStorageForTests();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('migration copies all books, shelves, vocab (including tombstones/purged) and counts + IDs match', async () => {
    const books: Book[] = [
      makeBook({ id: 'b-live', title: 'Live Book', updatedAt: 20_000 }),
      makeBook({ id: 'b-deleted', title: 'In Bin', deletedAt: 21_000, updatedAt: 21_000 }),
      makeBook({ id: 'b-purged', title: 'Purged', deletedAt: 22_000, purgedAt: 23_000, updatedAt: 23_000, notes: '' }),
    ];
    const shelves: Shelf[] = [
      makeShelf({ id: 's-1', name: 'Favorites' }),
      makeShelf({ id: 's-purged', name: 'Gone', deletedAt: 15_000, purgedAt: 16_000, updatedAt: 16_000 }),
    ];
    const vocab: VocabWord[] = [
      makeVocab({ id: 'v-1', word: 'gom jabbar' }),
      makeVocab({ id: 'v-deleted', word: 'obsolete', deletedAt: 18_000, updatedAt: 18_000 }),
    ];

    localStorage.setItem(BOOKS_KEY, JSON.stringify(books));
    localStorage.setItem(SHELVES_KEY, JSON.stringify(shelves));
    localStorage.setItem(VOCAB_KEY, JSON.stringify(vocab));

    const res = await initializeLibraryStorage();
    expect(res.backend).toBe('indexeddb');
    expect(localStorage.getItem(IDB_MIGRATED_KEY)).toBe('1');

    const [idbBooks, idbShelves, idbVocab] = await Promise.all([
      libraryDb.idbGetAllRecords<Book>('books'),
      libraryDb.idbGetAllRecords<Shelf>('shelves'),
      libraryDb.idbGetAllRecords<VocabWord>('vocab'),
    ]);

    expect(idbBooks).toHaveLength(3);
    expect(new Set(idbBooks.map((b) => b.id))).toEqual(new Set(['b-live', 'b-deleted', 'b-purged']));
    expect(idbBooks.find((b) => b.id === 'b-purged')?.purgedAt).toBe(23_000);

    expect(idbShelves).toHaveLength(2);
    expect(new Set(idbShelves.map((s) => s.id))).toEqual(new Set(['s-1', 's-purged']));

    expect(idbVocab).toHaveLength(2);
    expect(new Set(idbVocab.map((v) => v.id))).toEqual(new Set(['v-1', 'v-deleted']));

    // Sync cache getters match migrated records
    expect(loadBooks()).toHaveLength(3);
    const loadedShelves = loadShelves();
    expect(loadedShelves.find((s) => s.id === 's-1')?.name).toBe('Favorites');
    expect(loadedShelves.find((s) => s.id === 's-purged')?.purgedAt).toBe(16_000);
    expect(loadVocabWords()).toHaveLength(2);
  });

  it('failed read-back leaves localStorage untouched and pustak_idb_library_v1 unset', async () => {
    const books = [makeBook({ id: 'b-1', title: 'Dune' }), makeBook({ id: 'b-2', title: 'Foundation' })];
    const shelves = [makeShelf({ id: 's-1', name: 'Core' })];
    const booksRaw = JSON.stringify(books);
    const shelvesRaw = JSON.stringify(shelves);
    localStorage.setItem(BOOKS_KEY, booksRaw);
    localStorage.setItem(SHELVES_KEY, shelvesRaw);

    const spy = vi.spyOn(libraryDb, 'idbGetRecordsByIds').mockImplementation(async (store, ids) => {
      const map = new Map<string, any>();
      for (const id of ids) {
        if (store === 'books' && id === 'b-2') {
          map.set(id, { id, title: 'TRUNCATED' });
        } else {
          map.set(id, books.find((b) => b.id === id) || shelves.find((s) => s.id === id));
        }
      }
      return map;
    });

    const mig = await migrateLibraryToIndexedDBOnce();
    expect(spy).toHaveBeenCalled();
    expect(mig.status).toBe('failed');
    expect(getLibraryBackend()).toBe('localStorage');
    expect(localStorage.getItem(IDB_MIGRATED_KEY)).toBeNull();
    expect(localStorage.getItem(BOOKS_KEY)).toBe(booksRaw);
    expect(localStorage.getItem(SHELVES_KEY)).toBe(shelvesRaw);
    expect(localStorage.getItem(BOOKS_LEGACY_BACKUP)).toBeNull();
  });

  it('a single edit writes exactly one record to IndexedDB', async () => {
    const initialBooks: Book[] = [
      makeBook({ id: 'b-1', title: 'Book One', updatedAt: 10_000 }),
      makeBook({ id: 'b-2', title: 'Book Two', updatedAt: 10_000 }),
      makeBook({ id: 'b-3', title: 'Book Three', updatedAt: 10_000 }),
    ];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));

    await initializeLibraryStorage();
    expect(getLibraryBackend()).toBe('indexeddb');

    const writeSpy = vi.spyOn(libraryDb, 'idbWriteRecords');
    const updatedList = initialBooks.map((b) =>
      b.id === 'b-2' ? { ...b, pagesRead: 250, updatedAt: 25_000 } : b
    );

    await saveBooks(updatedList);

    expect(writeSpy).toHaveBeenCalledTimes(1);
    const [storeName, recordsWritten, idsDeleted] = writeSpy.mock.calls[0];
    expect(storeName).toBe('books');
    expect(recordsWritten).toHaveLength(1);
    expect(recordsWritten[0].id).toBe('b-2');
    expect((recordsWritten[0] as Book).pagesRead).toBe(250);
    expect(idsDeleted).toEqual([]);
  });

  it('a stale write cannot overwrite a newer record in IndexedDB', async () => {
    const initialBooks: Book[] = [
      makeBook({ id: 'b-1', title: 'Newer Title', notes: 'Fresh notes', updatedAt: 50_000 }),
      makeBook({ id: 'b-2', title: 'Second Book', updatedAt: 40_000 }),
    ];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));
    await initializeLibraryStorage();

    // Attempt stale write with older updatedAt
    await saveBooks([
      makeBook({ id: 'b-1', title: 'Stale Title', notes: 'Old notes', updatedAt: 10_000 }),
    ]);

    const cached = loadBooks();
    expect(cached.find((b) => b.id === 'b-1')?.title).toBe('Newer Title');
    expect(cached.find((b) => b.id === 'b-2')?.title).toBe('Second Book');

    const idbRecords = await libraryDb.idbGetAllRecords<Book>('books');
    expect(idbRecords.find((b) => b.id === 'b-1')?.title).toBe('Newer Title');
    expect(idbRecords.find((b) => b.id === 'b-1')?.notes).toBe('Fresh notes');
  });

  it('pending debounced changes flush immediately on pagehide', async () => {
    const mockWindow = new EventTarget();
    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      configurable: true,
      writable: true,
    });

    const initialBooks = [makeBook({ id: 'b-1', title: 'Before Edit', updatedAt: 10_000 })];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));
    await initializeLibraryStorage();

    const editedBook = makeBook({ id: 'b-1', title: 'Flushed On Pagehide', pagesRead: 300, updatedAt: 30_000 });
    const savePromise = saveBooks([editedBook]);

    // Immediately fire pagehide without waiting for the 200ms debounce timer
    mockWindow.dispatchEvent(new Event('pagehide'));
    await savePromise;

    const idbRecords = await libraryDb.idbGetAllRecords<Book>('books');
    expect(idbRecords.find((b) => b.id === 'b-1')?.title).toBe('Flushed On Pagehide');
    expect(idbRecords.find((b) => b.id === 'b-1')?.pagesRead).toBe(300);
  });

  it('IndexedDB unavailable falls back to localStorage cleanly', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const seed = [makeBook({ id: 'b-fallback', title: 'LocalStorage Only', updatedAt: 10_000 })];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(seed));

    const boot = await initializeLibraryStorage();
    expect(boot.backend).toBe('localStorage');
    expect(getLibraryBackend()).toBe('localStorage');
    expect(localStorage.getItem(IDB_MIGRATED_KEY)).toBeNull();

    await saveBooks([
      ...seed,
      makeBook({ id: 'b-fallback-2', title: 'Saved To LocalStorage', updatedAt: 20_000 }),
    ]);

    const loaded = loadBooks();
    expect(loaded).toHaveLength(2);
    expect(JSON.parse(localStorage.getItem(BOOKS_KEY) || '[]')).toHaveLength(2);
  });

  it('legacy backup keys are kept (not deleted) after migration and removed only after 14 days of successful IndexedDB runs', async () => {
    const booksRaw = JSON.stringify([makeBook({ id: 'b-1', title: 'Keep Legacy Backup' })]);
    const shelvesRaw = JSON.stringify([makeShelf({ id: 's-1', name: 'Shelf Backup' })]);
    const vocabRaw = JSON.stringify([makeVocab({ id: 'v-1', word: 'backup' })]);

    localStorage.setItem(BOOKS_KEY, booksRaw);
    localStorage.setItem(SHELVES_KEY, shelvesRaw);
    localStorage.setItem(VOCAB_KEY, vocabRaw);

    await initializeLibraryStorage();

    // Original keys renamed to *_legacy_backup and preserved intact
    expect(localStorage.getItem(BOOKS_KEY)).toBeNull();
    expect(localStorage.getItem(SHELVES_KEY)).toBeNull();
    expect(localStorage.getItem(VOCAB_KEY)).toBeNull();
    expect(localStorage.getItem(BOOKS_LEGACY_BACKUP)).toBe(booksRaw);
    expect(localStorage.getItem(SHELVES_LEGACY_BACKUP)).toBe(shelvesRaw);
    expect(localStorage.getItem(VOCAB_LEGACY_BACKUP)).toBe(vocabRaw);

    // Simulate a boot 15 days later after a prior successful IDB run
    const fifteenDaysAgo = Date.now() - 15 * 24 * 60 * 60 * 1000;
    await libraryDb.idbSetMeta<libraryDb.LibraryMetaFlags>({
      key: 'flags',
      migratedAt: fifteenDaysAgo,
      legacyBackupRenamedAt: fifteenDaysAgo,
      lastSuccessfulIdbRunAt: fifteenDaysAgo + 60_000,
    });

    resetLibraryStorageForTests();
    const secondBoot = await initializeLibraryStorage();
    expect(secondBoot.backend).toBe('indexeddb');
    expect(localStorage.getItem(BOOKS_LEGACY_BACKUP)).toBeNull();
    expect(localStorage.getItem(SHELVES_LEGACY_BACKUP)).toBeNull();
    expect(localStorage.getItem(VOCAB_LEGACY_BACKUP)).toBeNull();
  });

  it('killing the migration between rename and flag does not lose or empty the library on next start', async () => {
    const books = [makeBook({ id: 'b-crash-1', title: 'Survives Kill' })];
    const shelves = [makeShelf({ id: 's-crash-1', name: 'Crash Shelf' })];
    const vocab = [makeVocab({ id: 'v-crash-1', word: 'resilient' })];

    // Simulate records already copied to IDB and legacy keys renamed, but process killed before flag was written
    await libraryDb.idbWriteRecords('books', books);
    await libraryDb.idbWriteRecords('shelves', shelves);
    await libraryDb.idbWriteRecords('vocab', vocab);
    localStorage.setItem(BOOKS_LEGACY_BACKUP, JSON.stringify(books));
    localStorage.removeItem(BOOKS_KEY);
    localStorage.removeItem(SHELVES_KEY);
    localStorage.removeItem(VOCAB_KEY);
    localStorage.removeItem(IDB_MIGRATED_KEY);

    const boot = await initializeLibraryStorage();
    expect(boot.backend).toBe('indexeddb');
    expect(localStorage.getItem(IDB_MIGRATED_KEY)).toBe('1');
    expect(loadBooks().map((b) => b.id)).toEqual(['b-crash-1']);
    expect(loadVocabWords().map((v) => v.id)).toEqual(['v-crash-1']);
    expect(await libraryDb.idbGetAllRecords<Book>('books')).toHaveLength(1);
  });

  it('pending debounced changes flush immediately on visibilitychange hidden', async () => {
    const mockDoc = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
    Object.defineProperty(globalThis, 'document', {
      value: mockDoc,
      configurable: true,
      writable: true,
    });

    const initialBooks = [makeBook({ id: 'b-vis-1', title: 'Before Hide', updatedAt: 10_000 })];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));
    await initializeLibraryStorage();

    const editedBook = makeBook({ id: 'b-vis-1', title: 'Flushed On VisibilityChange', pagesRead: 185, updatedAt: 40_000 });
    const savePromise = saveBooks([editedBook]);

    mockDoc.dispatchEvent(new Event('visibilitychange'));
    await savePromise;

    const idbRecords = await libraryDb.idbGetAllRecords<Book>('books');
    expect(idbRecords.find((b) => b.id === 'b-vis-1')?.title).toBe('Flushed On VisibilityChange');
    expect(idbRecords.find((b) => b.id === 'b-vis-1')?.pagesRead).toBe(185);
  });

  it('reopens the reused IndexedDB connection cleanly after browser close or versionchange without losing a save', async () => {
    const seed = [makeBook({ id: 'b-reopen-1', title: 'Initial', updatedAt: 10_000 })];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(seed));
    await initializeLibraryStorage();

    // Simulate browser abruptly closing the cached connection via onclose
    const db1 = await libraryDb.openLibraryDb();
    db1.onclose?.(new Event('close'));
    await saveBooks([
      makeBook({ id: 'b-reopen-1', title: 'Saved After Close', pagesRead: 210, updatedAt: 20_000 }),
    ]);

    let records = await libraryDb.idbGetAllRecords<Book>('books');
    expect(records.find((b) => b.id === 'b-reopen-1')?.title).toBe('Saved After Close');

    // Simulate schema upgrade / versionchange from another tab
    const db2 = await libraryDb.openLibraryDb();
    db2.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent);
    await saveBooks([
      makeBook({ id: 'b-reopen-1', title: 'Saved After VersionChange', pagesRead: 275, updatedAt: 30_000 }),
    ]);

    records = await libraryDb.idbGetAllRecords<Book>('books');
    expect(records.find((b) => b.id === 'b-reopen-1')?.title).toBe('Saved After VersionChange');
    expect(records.find((b) => b.id === 'b-reopen-1')?.pagesRead).toBe(275);
  });
});
