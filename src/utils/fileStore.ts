import { useEffect, useState } from 'react';
import type { Book } from '../types/book';
import { logger } from './logger';

const DB_NAME = 'folio_books_storage_v1';
const STORE_NAME = 'book_files';
const ASSETS_STORE = 'book_assets';
const DB_VERSION = 2;

const COVER_LRU_MAX = 200;

interface StoredFileRecord {
  bookId: string;
  blob: Blob;
  fileName: string;
  fileType: string;
  updatedAt: number;
}

// In-memory LRU cache for book covers (max 200)
const coverLruCache = new Map<string, string | null>();
const inFlightCoverLoads = new Map<string, Promise<string | null>>();
const coverSubscribers = new Map<string, Set<() => void>>();

function getIndexedDB(): IDBFactory | null {
  if (typeof indexedDB !== 'undefined' && indexedDB) return indexedDB;
  if (typeof window !== 'undefined' && window.indexedDB) return window.indexedDB;
  return null;
}

export function isBookAssetsAvailable(): boolean {
  return getIndexedDB() !== null;
}

function lruGetCover(bookId: string): string | null | undefined {
  if (!coverLruCache.has(bookId)) return undefined;
  const val = coverLruCache.get(bookId) ?? null;
  coverLruCache.delete(bookId);
  coverLruCache.set(bookId, val);
  return val;
}

function lruSetCover(bookId: string, value: string | null): void {
  if (coverLruCache.has(bookId)) {
    coverLruCache.delete(bookId);
  }
  coverLruCache.set(bookId, value);
  while (coverLruCache.size > COVER_LRU_MAX) {
    const oldestKey = coverLruCache.keys().next().value;
    if (oldestKey === undefined) break;
    coverLruCache.delete(oldestKey);
  }
}

export function getCachedBookCover(bookId: string): string | null | undefined {
  return lruGetCover(bookId);
}

export function clearCoverLruCache(): void {
  coverLruCache.clear();
  inFlightCoverLoads.clear();
}

export function subscribeBookCover(bookId: string, listener: () => void): () => void {
  let set = coverSubscribers.get(bookId);
  if (!set) {
    set = new Set();
    coverSubscribers.set(bookId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      coverSubscribers.delete(bookId);
    }
  };
}

function notifyBookCoverChange(bookId: string): void {
  const set = coverSubscribers.get(bookId);
  if (!set) return;
  set.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const idb = getIndexedDB();
    if (!idb) {
      return reject(new Error('IndexedDB not supported'));
    }

    const request = idb.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(ASSETS_STORE)) {
        db.createObjectStore(ASSETS_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

function coverAssetKey(bookId: string): string {
  return `${bookId}:cover`;
}

function textAssetKey(bookId: string): string {
  return `${bookId}:text`;
}

async function readAssetFromDb(key: string): Promise<string | null> {
  const db = await openDB();
  try {
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const store = tx.objectStore(ASSETS_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result;
        resolve(typeof res === 'string' ? res : null);
      };
      req.onerror = () => reject(req.error || new Error(`Failed to read asset ${key}`));
    });
  } finally {
    if (typeof db.close === 'function') db.close();
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014;
  }
  if (err instanceof Error) {
    return err.name === 'QuotaExceededError' || /quota\s*exceeded/i.test(err.message);
  }
  return false;
}

async function writeAssetToDb(key: string, value: string | null): Promise<void> {
  const db = await openDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readwrite');
      const store = tx.objectStore(ASSETS_STORE);
      const req = value === null ? store.delete(key) : store.put(value, key);
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      const fail = (err: unknown) => {
        if (!settled) {
          settled = true;
          const quota = isQuotaError(err);
          logger.error(
            'storage',
            quota ? 'IDB_QUOTA_EXCEEDED' : 'STORAGE_WRITE_FAIL',
            err instanceof Error ? err.message : 'Asset write failed',
            { bytes: value ? value.length : 0 }
          );
          reject(err instanceof Error ? err : new Error(`Failed to write asset ${key}`));
        }
      };
      tx.oncomplete = done;
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error || new Error(`Asset transaction aborted for ${key}`));
      req.onerror = () => fail(req.error);
    });
  } finally {
    if (typeof db.close === 'function') db.close();
  }
}

/**
 * Retrieve a book's local cover (data: URL) from LRU cache or IndexedDB `book_assets`.
 */
export async function getBookCover(
  bookId: string,
  options?: { bypassCache?: boolean }
): Promise<string | null> {
  if (!bookId) return null;

  if (!options?.bypassCache) {
    const cached = lruGetCover(bookId);
    if (cached !== undefined) return cached;

    const existingPromise = inFlightCoverLoads.get(bookId);
    if (existingPromise) return existingPromise;
  }

  const loadPromise = (async (): Promise<string | null> => {
    try {
      const val = await readAssetFromDb(coverAssetKey(bookId));
      if (!options?.bypassCache) {
        lruSetCover(bookId, val);
      }
      return val;
    } catch {
      return null;
    } finally {
      if (!options?.bypassCache) {
        inFlightCoverLoads.delete(bookId);
      }
    }
  })();

  if (!options?.bypassCache) {
    inFlightCoverLoads.set(bookId, loadPromise);
  }
  return loadPromise;
}

/**
 * Store or delete a book's local cover in IndexedDB `book_assets` at `${bookId}:cover`.
 */
export async function setBookCover(bookId: string, dataUrl: string | null): Promise<void> {
  if (!bookId) return;
  const normalized = dataUrl && dataUrl.trim() ? dataUrl.trim() : null;
  await writeAssetToDb(coverAssetKey(bookId), normalized);
  if (normalized === null) {
    coverLruCache.delete(bookId);
  } else {
    lruSetCover(bookId, normalized);
  }
  notifyBookCoverChange(bookId);
}

/**
 * Retrieve a book's extracted text from IndexedDB `book_assets` at `${bookId}:text`.
 * Loaded lazily on demand (only when the Reader or text download opens it).
 */
export async function getBookText(bookId: string): Promise<string | null> {
  if (!bookId) return null;
  try {
    return await readAssetFromDb(textAssetKey(bookId));
  } catch {
    return null;
  }
}

/**
 * Store or delete a book's extracted text in IndexedDB `book_assets` at `${bookId}:text`.
 */
export async function setBookText(bookId: string, text: string | null): Promise<void> {
  if (!bookId) return;
  const normalized = text && text.length > 0 ? text : null;
  await writeAssetToDb(textAssetKey(bookId), normalized);
}

/**
 * Read-only inspection of `book_assets` and `book_files` for health diagnostics.
 * Never writes, migrates, or deletes any records.
 */
export async function inspectBookAssetsReadOnly(): Promise<{
  available: boolean;
  keys: Set<string>;
  assetBytes: number;
  assetCount: number;
  fileBytes: number;
}> {
  if (!isBookAssetsAvailable()) {
    return { available: false, keys: new Set(), assetBytes: 0, assetCount: 0, fileBytes: 0 };
  }
  try {
    const db = await openDB();
    try {
      const keys = new Set<string>();
      let assetBytes = 0;
      let assetCount = 0;
      let fileBytes = 0;
      const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

      if (db.objectStoreNames.contains(ASSETS_STORE)) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(ASSETS_STORE, 'readonly');
          const store = tx.objectStore(ASSETS_STORE);
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (!cursor) return;
            const k = String(cursor.key);
            keys.add(k);
            assetCount += 1;
            if (typeof cursor.value === 'string') {
              assetBytes += encoder ? encoder.encode(cursor.value).length : cursor.value.length;
            }
            cursor.continue();
          };
          cursorReq.onerror = () => reject(cursorReq.error || new Error('Failed scanning book_assets'));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('book_assets readonly tx failed'));
        });
      }

      if (db.objectStoreNames.contains(STORE_NAME)) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).getAll();
          req.onsuccess = () => {
            const records = Array.isArray(req.result) ? (req.result as StoredFileRecord[]) : [];
            for (const rec of records) {
              if (rec?.blob && typeof rec.blob.size === 'number') {
                fileBytes += rec.blob.size;
              }
            }
          };
          req.onerror = () => reject(req.error || new Error('Failed reading book_files'));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('book_files readonly tx failed'));
        });
      }

      return { available: true, keys, assetBytes, assetCount, fileBytes };
    } finally {
      if (typeof db.close === 'function') db.close();
    }
  } catch {
    return { available: false, keys: new Set(), assetBytes: 0, assetCount: 0, fileBytes: 0 };
  }
}

/**
 * Delete both local cover and text assets for a book (used on permanent purge).
 */
export async function deleteBookAssets(bookId: string): Promise<void> {
  if (!bookId) return;
  coverLruCache.delete(bookId);
  inFlightCoverLoads.delete(bookId);
  notifyBookCoverChange(bookId);
  try {
    await writeAssetToDb(coverAssetKey(bookId), null);
    await writeAssetToDb(textAssetKey(bookId), null);
  } catch (e) {
    console.warn('deleteBookAssets error:', e);
  }
}

/**
 * Non-blocking React hook for resolving a book's cover image.
 * - Inline https:// (or legacy data:) URLs render synchronously.
 * - Local IndexedDB covers check the 60-item LRU cache synchronously, otherwise render
 *   the placeholder immediately and load lazily in the background without blocking lists/grids.
 * - Reports `isMissingLocalCover: true` when `hasLocalCover` is set (e.g. synced from another device)
 *   but no local asset exists on this device.
 */
export function useBookCover(
  book?: Pick<Book, 'id' | 'coverUrl' | 'hasLocalCover'> | null
): { src: string | null; isMissingLocalCover: boolean } {
  const bookId = book?.id || '';
  const inlineUrl = book?.coverUrl && book.coverUrl.trim() ? book.coverUrl.trim() : null;
  const hasLocalCover = Boolean(book?.hasLocalCover);
  const needsLocal = Boolean(bookId && hasLocalCover && !inlineUrl);

  const [localState, setLocalState] = useState<{
    bookId: string;
    value: string | null | undefined;
  }>(() => ({
    bookId,
    value: bookId && hasLocalCover ? getCachedBookCover(bookId) : undefined,
  }));

  useEffect(() => {
    if (!bookId) {
      setLocalState({ bookId: '', value: undefined });
      return;
    }

    let cancelled = false;
    const syncFromCache = () => {
      if (!cancelled) {
        setLocalState({ bookId, value: getCachedBookCover(bookId) });
      }
    };

    const unsubscribe = subscribeBookCover(bookId, syncFromCache);

    if (hasLocalCover) {
      const cached = getCachedBookCover(bookId);
      if (cached !== undefined) {
        setLocalState((prev) =>
          prev.bookId === bookId && prev.value === cached ? prev : { bookId, value: cached }
        );
      } else if (needsLocal) {
        setLocalState((prev) =>
          prev.bookId === bookId && prev.value === undefined ? prev : { bookId, value: undefined }
        );
        void getBookCover(bookId).then((loaded) => {
          if (!cancelled) {
            setLocalState({ bookId, value: loaded });
          }
        });
      }
    } else {
      setLocalState((prev) =>
        prev.bookId === bookId && prev.value === undefined ? prev : { bookId, value: undefined }
      );
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bookId, hasLocalCover, needsLocal]);

  // Synchronous cache lookup when a reused card slot switches to a different bookId
  const localCover =
    localState.bookId === bookId
      ? localState.value
      : bookId && hasLocalCover
        ? getCachedBookCover(bookId)
        : undefined;

  const src =
    (typeof localCover === 'string' && localCover ? localCover : null) || inlineUrl || null;
  const isMissingLocalCover = Boolean(needsLocal && localCover === null);

  return { src, isMissingLocalCover };
}

/**
 * Read-only measurement of legacy stored book files in IndexedDB `folio_books_storage_v1` (`book_files`).
 * Never modifies or deletes any stored files.
 */
export async function getStoredBookFilesMetrics(): Promise<{
  count: number;
  totalBytes: number;
}> {
  if (!isBookAssetsAvailable()) {
    return { count: 0, totalBytes: 0 };
  }
  try {
    const db = await openDB();
    try {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        return { count: 0, totalBytes: 0 };
      }
      return await new Promise<{ count: number; totalBytes: number }>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const records = Array.isArray(req.result) ? (req.result as StoredFileRecord[]) : [];
          let totalBytes = 0;
          for (const rec of records) {
            if (rec?.blob && typeof rec.blob.size === 'number') {
              totalBytes += rec.blob.size;
            }
          }
          resolve({ count: records.length, totalBytes });
        };
        req.onerror = () => reject(req.error || new Error('Failed reading stored book files'));
      });
    } finally {
      if (typeof db.close === 'function') db.close();
    }
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

/**
 * Explicitly remove all legacy stored book files from `folio_books_storage_v1` (`book_files`).
 * Called only after explicit user confirmation in Settings -> Storage.
 * Leaves `book_assets` (covers, etc.) untouched.
 */
export async function clearStoredBookFiles(): Promise<void> {
  if (!isBookAssetsAvailable()) return;
  const db = await openDB();
  try {
    if (!db.objectStoreNames.contains(STORE_NAME)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed clearing stored book files'));
      tx.onabort = () => reject(tx.error || new Error('Clear stored book files aborted'));
      req.onerror = () => reject(req.error || new Error('Failed clearing stored book files'));
    });
  } finally {
    if (typeof db.close === 'function') db.close();
  }
}

/**
 * Delete a book file and its local assets from storage (used on permanent bin purge).
 */
export async function deleteBookFile(bookId: string): Promise<void> {
  try {
    const db = await openDB();
    try {
      if (db.objectStoreNames.contains(STORE_NAME)) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(bookId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
      }
    } finally {
      if (typeof db.close === 'function') db.close();
    }
  } catch (e) {
    console.warn('deleteBookFile error:', e);
  }

  await deleteBookAssets(bookId);
}
