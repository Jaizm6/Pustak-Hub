/**
 * IndexedDB storage engine for the Pustak-Hub library (one record per item).
 * Stores:
 *   - books            (keyPath: 'id')
 *   - shelves          (keyPath: 'id')
 *   - vocab            (keyPath: 'id')
 *   - meta             (keyPath: 'key')
 *   - reading_activity (keyPath: 'date') [v2]
 */

import type { ReadingActivityEntry } from '../types/book';

export type LibraryStoreName = 'books' | 'shelves' | 'vocab';

export const LIBRARY_DB_NAME = 'pustak_library_db_v1';
export const LIBRARY_DB_VERSION = 2;

export const LIBRARY_STORES = {
  BOOKS: 'books' as const,
  SHELVES: 'shelves' as const,
  VOCAB: 'vocab' as const,
  META: 'meta' as const,
  READING_ACTIVITY: 'reading_activity' as const,
};

export interface LibraryMetaFlags {
  key: 'flags';
  migratedAt?: number;
  legacyBackupRenamedAt?: number;
  lastSuccessfulIdbRunAt?: number;
  legacyBackupsCleanedAt?: number;
  storagePersisted?: boolean;
}

export interface LibraryMetaLastWrite {
  key: 'lastWrite';
  timestamp: number;
  store: LibraryStoreName;
  writtenCount: number;
  deletedCount: number;
}

export interface LibraryStorageMetrics {
  backend: 'indexeddb' | 'localStorage';
  booksCount: number;
  shelvesCount: number;
  vocabCount: number;
  readingActivityCount?: number;
  totalRecords: number;
  totalBytes: number;
}

function getIndexedDBFactory(): IDBFactory | null {
  if (typeof globalThis !== 'undefined' && globalThis.indexedDB) {
    return globalThis.indexedDB;
  }
  if (typeof window !== 'undefined' && window.indexedDB) {
    return window.indexedDB;
  }
  return null;
}

export function isLibraryIdbAvailable(): boolean {
  return getIndexedDBFactory() !== null;
}

let cachedIdbFactory: IDBFactory | null = null;
let cachedDbPromise: Promise<IDBDatabase> | null = null;

function clearCachedDb(): void {
  cachedDbPromise = null;
}

export function openLibraryDb(): Promise<IDBDatabase> {
  const idb = getIndexedDBFactory();
  if (!idb) {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }
  if (cachedDbPromise && cachedIdbFactory === idb) {
    return cachedDbPromise;
  }
  if (cachedDbPromise && cachedIdbFactory !== idb) {
    clearCachedDb();
  }
  cachedIdbFactory = idb;

  const openPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = idb.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(LIBRARY_STORES.BOOKS)) {
        db.createObjectStore(LIBRARY_STORES.BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LIBRARY_STORES.SHELVES)) {
        db.createObjectStore(LIBRARY_STORES.SHELVES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LIBRARY_STORES.VOCAB)) {
        db.createObjectStore(LIBRARY_STORES.VOCAB, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LIBRARY_STORES.META)) {
        db.createObjectStore(LIBRARY_STORES.META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(LIBRARY_STORES.READING_ACTIVITY)) {
        db.createObjectStore(LIBRARY_STORES.READING_ACTIVITY, { keyPath: 'date' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {}
        if (cachedDbPromise === openPromise) clearCachedDb();
      };
      db.onclose = () => {
        if (cachedDbPromise === openPromise) clearCachedDb();
      };
      resolve(db);
    };
    request.onerror = () => {
      if (cachedDbPromise === openPromise) clearCachedDb();
      reject(request.error || new Error('Failed to open library IndexedDB'));
    };
  });

  cachedDbPromise = openPromise;
  return openPromise;
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  let db: IDBDatabase;
  try {
    db = await openLibraryDb();
    return await fn(db);
  } catch (err) {
    // If cached handle became invalid/closed, clear and retry once cleanly
    if (cachedDbPromise) {
      clearCachedDb();
      try {
        db = await openLibraryDb();
        return await fn(db);
      } catch {
        throw err;
      }
    }
    throw err;
  }
}

export async function idbGetAllRecords<T>(storeName: LibraryStoreName): Promise<T[]> {
  return withDb(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
        req.onerror = () => reject(req.error || new Error(`Failed reading ${storeName}`));
      })
  );
}

export async function idbGetRecordsByIds<T>(
  storeName: LibraryStoreName,
  ids: string[]
): Promise<Map<string, T | undefined>> {
  if (ids.length === 0) return new Map();
  return withDb(
    (db) =>
      new Promise<Map<string, T | undefined>>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const result = new Map<string, T | undefined>();

        for (const id of ids) {
          const req = store.get(id);
          req.onsuccess = () => {
            result.set(id, req.result as T | undefined);
          };
          req.onerror = () => {
            reject(req.error || new Error(`Failed reading ${storeName}:${id}`));
          };
        }

        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || new Error(`Read transaction failed for ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`Read transaction aborted for ${storeName}`));
      })
  );
}

export async function idbWriteRecords<T extends { id: string }>(
  storeName: LibraryStoreName,
  recordsToPut: T[],
  idsToDelete: string[] = []
): Promise<void> {
  if (recordsToPut.length === 0 && idsToDelete.length === 0) return;

  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction([storeName, LIBRARY_STORES.META], 'readwrite');
        const store = tx.objectStore(storeName);
        const metaStore = tx.objectStore(LIBRARY_STORES.META);

        for (const record of recordsToPut) {
          store.put(record);
        }
        for (const id of idsToDelete) {
          store.delete(id);
        }

        const lastWrite: LibraryMetaLastWrite = {
          key: 'lastWrite',
          timestamp: Date.now(),
          store: storeName,
          writtenCount: recordsToPut.length,
          deletedCount: idsToDelete.length,
        };
        metaStore.put(lastWrite);

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Write transaction failed for ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`Write transaction aborted for ${storeName}`));
      })
  );
}

export async function idbClearAndPutAll<T extends { id: string }>(
  storeName: LibraryStoreName,
  records: T[]
): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction([storeName, LIBRARY_STORES.META], 'readwrite');
        const store = tx.objectStore(storeName);
        const metaStore = tx.objectStore(LIBRARY_STORES.META);

        store.clear();
        for (const record of records) {
          store.put(record);
        }
        metaStore.put({
          key: 'lastWrite',
          timestamp: Date.now(),
          store: storeName,
          writtenCount: records.length,
          deletedCount: 0,
        } satisfies LibraryMetaLastWrite);

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Replace transaction failed for ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`Replace transaction aborted for ${storeName}`));
      })
  );
}

export async function idbGetMeta<T>(key: string): Promise<T | null> {
  return withDb(
    (db) =>
      new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.META, 'readonly');
        const req = tx.objectStore(LIBRARY_STORES.META).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => reject(req.error || new Error(`Failed reading meta:${key}`));
      })
  );
}

export async function idbSetMeta<T extends { key: string }>(record: T): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.META, 'readwrite');
        tx.objectStore(LIBRARY_STORES.META).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Failed writing meta:${record.key}`));
        tx.onabort = () => reject(tx.error || new Error(`Aborted writing meta:${record.key}`));
      })
  );
}

export async function idbGetAllReadingActivity(): Promise<ReadingActivityEntry[]> {
  return withDb(
    (db) =>
      new Promise<ReadingActivityEntry[]>((resolve, reject) => {
        if (!db.objectStoreNames.contains(LIBRARY_STORES.READING_ACTIVITY)) {
          resolve([]);
          return;
        }
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readonly');
        const req = tx.objectStore(LIBRARY_STORES.READING_ACTIVITY).getAll();
        req.onsuccess = () =>
          resolve(Array.isArray(req.result) ? (req.result as ReadingActivityEntry[]) : []);
        req.onerror = () => reject(req.error || new Error('Failed reading reading_activity'));
      })
  );
}

export async function idbGetReadingActivity(date: string): Promise<ReadingActivityEntry | null> {
  return withDb(
    (db) =>
      new Promise<ReadingActivityEntry | null>((resolve, reject) => {
        if (!db.objectStoreNames.contains(LIBRARY_STORES.READING_ACTIVITY)) {
          resolve(null);
          return;
        }
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readonly');
        const req = tx.objectStore(LIBRARY_STORES.READING_ACTIVITY).get(date);
        req.onsuccess = () => resolve((req.result as ReadingActivityEntry | undefined) ?? null);
        req.onerror = () => reject(req.error || new Error(`Failed reading reading_activity:${date}`));
      })
  );
}

export async function idbPutReadingActivity(entry: ReadingActivityEntry): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readwrite');
        tx.objectStore(LIBRARY_STORES.READING_ACTIVITY).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Failed writing reading_activity:${entry.date}`));
        tx.onabort = () => reject(tx.error || new Error(`Aborted writing reading_activity:${entry.date}`));
      })
  );
}

export async function idbDeleteReadingActivity(date: string): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readwrite');
        tx.objectStore(LIBRARY_STORES.READING_ACTIVITY).delete(date);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Failed deleting reading_activity:${date}`));
        tx.onabort = () => reject(tx.error || new Error(`Aborted deleting reading_activity:${date}`));
      })
  );
}

export async function idbPutAllReadingActivity(entries: ReadingActivityEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readwrite');
        const store = tx.objectStore(LIBRARY_STORES.READING_ACTIVITY);
        for (const entry of entries) {
          store.put(entry);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed writing reading_activity batch'));
        tx.onabort = () => reject(tx.error || new Error('Aborted writing reading_activity batch'));
      })
  );
}

export async function idbReplaceAllReadingActivity(entries: ReadingActivityEntry[]): Promise<void> {
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LIBRARY_STORES.READING_ACTIVITY, 'readwrite');
        const store = tx.objectStore(LIBRARY_STORES.READING_ACTIVITY);
        store.clear();
        for (const entry of entries) {
          store.put(entry);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed replacing reading_activity'));
        tx.onabort = () => reject(tx.error || new Error('Aborted replacing reading_activity'));
      })
  );
}

export async function idbMeasureLibraryStorage(): Promise<LibraryStorageMetrics> {
  const [books, shelves, vocab, readingActivity] = await Promise.all([
    idbGetAllRecords<unknown>('books'),
    idbGetAllRecords<unknown>('shelves'),
    idbGetAllRecords<unknown>('vocab'),
    idbGetAllReadingActivity().catch(() => [] as ReadingActivityEntry[]),
  ]);
  const measureBytes = (arr: unknown[]): number => {
    let total = 0;
    for (const item of arr) {
      const json = JSON.stringify(item);
      total += typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length;
    }
    return total;
  };
  return {
    backend: 'indexeddb',
    booksCount: books.length,
    shelvesCount: shelves.length,
    vocabCount: vocab.length,
    readingActivityCount: readingActivity.length,
    totalRecords: books.length + shelves.length + vocab.length,
    totalBytes: measureBytes(books) + measureBytes(shelves) + measureBytes(vocab) + measureBytes(readingActivity),
  };
}
