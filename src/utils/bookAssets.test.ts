import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  loadBooks,
  saveBooks,
  migrateBookAssetsOnce,
  stripHeavyAssetsForSync,
  prepareBooksForJsonExport,
} from './storage';

const BOOKS_KEY = 'pustak_books_v7';
const MIGRATED_KEY = 'pustak_assets_migrated_v1';
import {
  getBookCover,
  getBookText,
  setBookCover,
  setBookText,
  clearCoverLruCache,
} from './fileStore';
import { applyMergedPayloadSafely } from './syncMerge';
import { Book } from '../types/book';
import { PustakSyncPayload } from '../types/sync';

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

interface MockIDBOptions {
  corruptReadBackKey?: string;
}

function createMockIndexedDB(options: MockIDBOptions = {}) {
  const dbs = new Map<string, Map<string, Map<any, any>>>();

  const getDbStores = (name: string) => {
    let stores = dbs.get(name);
    if (!stores) {
      stores = new Map();
      dbs.set(name, stores);
    }
    return stores;
  };

  const makeReq = <T,>(executor: () => T) => {
    const req: any = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  };

  const factory: any = {
    open(name: string) {
      const openReq: any = {
        result: null,
        error: null,
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      queueMicrotask(() => {
        const stores = getDbStores(name);
        const db: any = {
          objectStoreNames: {
            contains: (storeName: string) => stores.has(storeName),
          },
          createObjectStore: (storeName: string) => {
            if (!stores.has(storeName)) {
              stores.set(storeName, new Map());
            }
            return {};
          },
          transaction: (storeName: string) => {
            if (!stores.has(storeName)) {
              stores.set(storeName, new Map());
            }
            const map = stores.get(storeName)!;
            const tx: any = {
              oncomplete: null,
              onerror: null,
              objectStore: () => ({
                put: (value: any, key?: any) =>
                  makeReq(() => {
                    const resolvedKey = key !== undefined ? key : value?.id ?? value?.bookId ?? String(map.size);
                    map.set(resolvedKey, value);
                    queueMicrotask(() => tx.oncomplete?.());
                    return resolvedKey;
                  }),
                get: (key: any) =>
                  makeReq(() => {
                    const val = map.get(key);
                    if (
                      options.corruptReadBackKey &&
                      key === options.corruptReadBackKey &&
                      typeof val === 'string'
                    ) {
                      return val.slice(0, Math.max(1, val.length - 5));
                    }
                    return val;
                  }),
                getAll: () => makeReq(() => Array.from(map.values())),
                delete: (key: any) =>
                  makeReq(() => {
                    map.delete(key);
                    queueMicrotask(() => tx.oncomplete?.());
                    return undefined;
                  }),
              }),
            };
            return tx;
          },
          close: () => {},
        };

        openReq.result = db;
        openReq.onupgradeneeded?.({ target: openReq });
        openReq.onsuccess?.({ target: openReq });
      });
      return openReq;
    },
    _dbs: dbs,
  };

  return factory;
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
    notes: 'Spice must flow',
    rating: 5,
    addedAt: 1000,
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

describe('book_assets IndexedDB migration and local asset protection', () => {
  const originalIndexedDB = globalThis.indexedDB;

  beforeEach(() => {
    clearCoverLruCache();
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    clearCoverLruCache();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true,
    });
  });

  it('migration is idempotent: moves data: covers & fileContent, keeps https covers, skips on second run', async () => {
    const mockIdb = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb,
      configurable: true,
      writable: true,
    });

    const dataCover = 'data:image/webp;base64,' + 'A'.repeat(240);
    const bookText = 'Chapter 1: Arrakis is a desert planet. '.repeat(25);
    const httpsCover = 'https://books.google.com/books/content?id=dune&img=1';

    const initialBooks: Book[] = [
      makeBook({ id: 'b-heavy', coverUrl: dataCover, fileContent: bookText }),
      makeBook({ id: 'b-https', title: 'Foundation', coverUrl: httpsCover }),
    ];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));

    const first = await migrateBookAssetsOnce();
    expect(first.status).toBe('migrated');
    expect(first.migratedBooks).toBe(1);
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1');

    const storedAfter = loadBooks();
    const heavyAfter = storedAfter.find((b) => b.id === 'b-heavy')!;
    const httpsAfter = storedAfter.find((b) => b.id === 'b-https')!;

    expect(heavyAfter.coverUrl).toBeNull();
    expect(heavyAfter.hasLocalCover).toBe(true);
    expect(heavyAfter.fileContent).toBeUndefined();
    expect(heavyAfter.hasLocalText).toBe(true);
    expect(httpsAfter.coverUrl).toBe(httpsCover);

    expect(await getBookCover('b-heavy', { bypassCache: true })).toBe(dataCover);
    expect(await getBookText('b-heavy')).toBe(bookText);

    // Pre-change safety snapshot was written to IndexedDB
    const snapDb = mockIdb._dbs.get('pustak_local_snapshots_v1');
    expect(snapDb?.get('pre_change_snapshots')?.size).toBeGreaterThanOrEqual(1);

    // Second run must be a no-op
    const rawBeforeSecond = localStorage.getItem(BOOKS_KEY);
    const second = await migrateBookAssetsOnce();
    expect(second.status).toBe('already_migrated');
    expect(second.migratedBooks).toBe(0);
    expect(localStorage.getItem(BOOKS_KEY)).toBe(rawBeforeSecond);
  });

  it('failed read-back leaves localStorage untouched and does not set migrated flag', async () => {
    const mockIdb = createMockIndexedDB({ corruptReadBackKey: 'b-corrupt:cover' });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb,
      configurable: true,
      writable: true,
    });

    const dataCover = 'data:image/webp;base64,' + 'B'.repeat(200);
    const initialBooks: Book[] = [
      makeBook({ id: 'b-corrupt', coverUrl: dataCover, fileContent: 'Some text' }),
    ];
    const rawBefore = JSON.stringify(initialBooks);
    localStorage.setItem(BOOKS_KEY, rawBefore);

    const res = await migrateBookAssetsOnce();
    expect(res.status).toBe('failed');
    expect(localStorage.getItem(BOOKS_KEY)).toBe(rawBefore);
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull();
  });

  it('IndexedDB unavailable keeps inline data intact and leaves migrated flag unset', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    const dataCover = 'data:image/jpeg;base64,' + 'C'.repeat(160);
    const initialBooks: Book[] = [
      makeBook({ id: 'b-no-idb', coverUrl: dataCover, fileContent: 'Inline book text' }),
    ];
    const rawBefore = JSON.stringify(initialBooks);
    localStorage.setItem(BOOKS_KEY, rawBefore);

    const res = await migrateBookAssetsOnce();
    expect(res.status).toBe('idb_unavailable');
    expect(localStorage.getItem(BOOKS_KEY)).toBe(rawBefore);
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull();
  });

  it('applyMergedPayloadSafely does not erase existing local assets when incoming item has none', async () => {
    const mockIdb = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb,
      configurable: true,
      writable: true,
    });

    const localCover = 'data:image/webp;base64,' + 'D'.repeat(120);
    const localText = 'Locally extracted full text';
    await setBookCover('b-local', localCover);
    await setBookText('b-local', localText);

    const localBook = makeBook({
      id: 'b-local',
      title: 'Old Title',
      coverUrl: null,
      hasLocalCover: true,
      hasLocalText: true,
      updatedAt: 10_000,
    });
    await saveBooks([localBook]);

    const remoteEdited = makeBook({
      id: 'b-local',
      title: 'Edited On Remote Device',
      coverUrl: null,
      hasLocalCover: undefined,
      hasLocalText: undefined,
      fileContent: undefined,
      updatedAt: 50_000,
    });
    const incomingPayload: PustakSyncPayload = {
      version: 1,
      updatedAt: new Date(50_000).toISOString(),
      deviceId: 'remote-dev',
      books: [remoteEdited],
      shelves: [],
      vocabWords: [],
      readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500, updatedAt: 10_000 },
      theme: 'dark',
    };

    const applied = await applyMergedPayloadSafely(incomingPayload);
    const appliedBook = applied.books.find((b) => b.id === 'b-local')!;
    const storedBook = loadBooks().find((b) => b.id === 'b-local')!;

    expect(appliedBook.title).toBe('Edited On Remote Device');
    expect(appliedBook.hasLocalCover).toBe(true);
    expect(appliedBook.hasLocalText).toBe(true);
    expect(storedBook.hasLocalCover).toBe(true);
    expect(storedBook.hasLocalText).toBe(true);

    // Underlying IndexedDB assets remain untouched
    expect(await getBookCover('b-local', { bypassCache: true })).toBe(localCover);
    expect(await getBookText('b-local')).toBe(localText);
  });

  it('stripHeavyAssetsForSync drops data: covers and fileContent while JSON export includes <=20KB cover without fileContent', async () => {
    const mockIdb = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb,
      configurable: true,
      writable: true,
    });

    const smallCover = 'data:image/webp;base64,' + 'E'.repeat(100);
    await setBookCover('b-exp', smallCover);
    await setBookText('b-exp', 'Secret heavy text');

    const bookWithInline = makeBook({
      id: 'b-exp',
      coverUrl: smallCover,
      hasLocalCover: true,
      fileContent: 'Secret heavy text',
      hasLocalText: true,
    });
    const bookWithHttps = makeBook({
      id: 'b-https',
      coverUrl: 'https://example.com/cover.jpg',
      fileContent: 'Inline text',
    });

    const synced1 = stripHeavyAssetsForSync(bookWithInline);
    expect(synced1.coverUrl).toBeNull();
    expect(synced1.fileContent).toBeUndefined();

    const synced2 = stripHeavyAssetsForSync(bookWithHttps);
    expect(synced2.coverUrl).toBe('https://example.com/cover.jpg');
    expect(synced2.fileContent).toBeUndefined();

    const exported = await prepareBooksForJsonExport([
      { ...bookWithInline, coverUrl: null, fileContent: undefined },
      bookWithHttps,
    ]);
    expect(exported[0].coverUrl).toBe(smallCover);
    expect(exported[0].fileContent).toBeUndefined();
    expect(exported[1].coverUrl).toBe('https://example.com/cover.jpg');
    expect(exported[1].fileContent).toBeUndefined();
  });

  it('migrates cover-only, text-only, and empty books without throwing and sets the migrated flag', async () => {
    const mockIdb = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockIdb,
      configurable: true,
      writable: true,
    });

    const coverOnlyData = 'data:image/webp;base64,' + 'F'.repeat(140);
    const textOnlyData = 'Full text for text-only book.';
    const initialBooks: Book[] = [
      makeBook({ id: 'b-cover-only', coverUrl: coverOnlyData, fileContent: undefined }),
      makeBook({ id: 'b-text-only', coverUrl: null, fileContent: textOnlyData }),
      makeBook({ id: 'b-empty', coverUrl: null, fileContent: undefined }),
    ];
    localStorage.setItem(BOOKS_KEY, JSON.stringify(initialBooks));

    const res = await migrateBookAssetsOnce();
    expect(res.status).toBe('migrated');
    expect(res.migratedBooks).toBe(2);
    expect(localStorage.getItem(MIGRATED_KEY)).toBe('1');

    const stored = loadBooks();
    const cBook = stored.find((b) => b.id === 'b-cover-only')!;
    const tBook = stored.find((b) => b.id === 'b-text-only')!;
    const eBook = stored.find((b) => b.id === 'b-empty')!;

    expect(cBook.coverUrl).toBeNull();
    expect(cBook.hasLocalCover).toBe(true);
    expect(cBook.hasLocalText).toBeUndefined();
    expect(await getBookCover('b-cover-only', { bypassCache: true })).toBe(coverOnlyData);

    expect(tBook.fileContent).toBeUndefined();
    expect(tBook.hasLocalText).toBe(true);
    expect(tBook.hasLocalCover).toBeUndefined();
    expect(await getBookText('b-text-only')).toBe(textOnlyData);

    expect(eBook.coverUrl).toBeNull();
    expect(eBook.fileContent).toBeUndefined();
    expect(eBook.hasLocalCover).toBeUndefined();
    expect(eBook.hasLocalText).toBeUndefined();
  });
});
