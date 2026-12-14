import { useEffect, useState } from 'react';
import type { Book } from '../types/book';

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjsLib) => {
      if (typeof window !== 'undefined') {
        try {
          pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url
          ).toString();
        } catch {
          pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
        }
      }
      return pdfjsLib;
    });
  }
  return pdfjsPromise;
}

const DB_NAME = 'folio_books_storage_v1';
const STORE_NAME = 'book_files';
const ASSETS_STORE = 'book_assets';
const DB_VERSION = 2;

const COVER_LRU_MAX = 60;

interface StoredFileRecord {
  bookId: string;
  blob: Blob;
  fileName: string;
  fileType: string;
  updatedAt: number;
}

// In-memory cache for fast blob URLs
const objectUrlCache = new Map<string, string>();
const blobCache = new Map<string, Blob>();

// In-memory LRU cache for book covers (max 60)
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

  const [localCover, setLocalCover] = useState<string | null | undefined>(() =>
    bookId && hasLocalCover ? getCachedBookCover(bookId) : undefined
  );

  useEffect(() => {
    if (!bookId) {
      setLocalCover(undefined);
      return;
    }

    let cancelled = false;
    const syncFromCache = () => {
      if (!cancelled) {
        setLocalCover(getCachedBookCover(bookId));
      }
    };

    const unsubscribe = subscribeBookCover(bookId, syncFromCache);

    if (hasLocalCover) {
      const cached = getCachedBookCover(bookId);
      if (cached !== undefined) {
        setLocalCover(cached);
      } else if (needsLocal) {
        setLocalCover(undefined);
        void getBookCover(bookId).then((loaded) => {
          if (!cancelled) {
            setLocalCover(loaded);
          }
        });
      }
    } else {
      setLocalCover(undefined);
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bookId, hasLocalCover, needsLocal]);

  const src =
    (typeof localCover === 'string' && localCover ? localCover : null) || inlineUrl || null;
  const isMissingLocalCover = Boolean(needsLocal && localCover === null);

  return { src, isMissingLocalCover };
}

/**
 * Save a book file (PDF, EPUB, TXT) to IndexedDB
 */
export async function saveBookFile(
  bookId: string,
  fileOrBlob: File | Blob,
  fileName?: string
): Promise<string> {
  try {
    const db = await openDB();
    const name = fileName || (fileOrBlob instanceof File ? fileOrBlob.name : 'document.pdf');
    const type = fileOrBlob.type || 'application/pdf';

    const record: StoredFileRecord = {
      bookId,
      blob: fileOrBlob,
      fileName: name,
      fileType: type,
      updatedAt: Date.now(),
    };

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to save file'));
    });
    if (typeof db.close === 'function') db.close();

    // Update memory cache
    blobCache.set(bookId, fileOrBlob);
    const prevUrl = objectUrlCache.get(bookId);
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
    const newUrl = URL.createObjectURL(fileOrBlob);
    objectUrlCache.set(bookId, newUrl);
    return newUrl;
  } catch (err) {
    console.warn('saveBookFile fallback:', err);
    // Fallback: memory only
    blobCache.set(bookId, fileOrBlob);
    const newUrl = URL.createObjectURL(fileOrBlob);
    objectUrlCache.set(bookId, newUrl);
    return newUrl;
  }
}

/**
 * Retrieve a book file and its object URL from IndexedDB or memory cache
 */
export async function getBookFile(
  bookId: string
): Promise<{ blob: Blob; url: string; fileName: string; fileType: string } | null> {
  // Check memory cache first
  const cachedBlob = blobCache.get(bookId);
  if (cachedBlob) {
    let url = objectUrlCache.get(bookId);
    if (!url) {
      url = URL.createObjectURL(cachedBlob);
      objectUrlCache.set(bookId, url);
    }
    return {
      blob: cachedBlob,
      url,
      fileName: cachedBlob instanceof File ? cachedBlob.name : 'document.pdf',
      fileType: cachedBlob.type || 'application/pdf',
    };
  }

  try {
    const db = await openDB();
    const record = await new Promise<StoredFileRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(bookId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (typeof db.close === 'function') db.close();

    if (!record || !record.blob) return null;

    blobCache.set(bookId, record.blob);
    const url = URL.createObjectURL(record.blob);
    objectUrlCache.set(bookId, url);

    return {
      blob: record.blob,
      url,
      fileName: record.fileName || 'document.pdf',
      fileType: record.fileType || 'application/pdf',
    };
  } catch (err) {
    console.warn('getBookFile error:', err);
    return null;
  }
}

/**
 * Check if a book file exists in storage
 */
export async function hasBookFile(bookId: string): Promise<boolean> {
  if (blobCache.has(bookId)) return true;
  try {
    const db = await openDB();
    const exists = await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.count(bookId);
      req.onsuccess = () => resolve(req.result > 0);
      req.onerror = () => resolve(false);
    });
    if (typeof db.close === 'function') db.close();
    return exists;
  } catch {
    return false;
  }
}

/**
 * Delete a book file and its local assets from storage
 */
export async function deleteBookFile(bookId: string): Promise<void> {
  const url = objectUrlCache.get(bookId);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrlCache.delete(bookId);
  }
  blobCache.delete(bookId);

  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(bookId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    if (typeof db.close === 'function') db.close();
  } catch (e) {
    console.warn('deleteBookFile error:', e);
  }

  await deleteBookAssets(bookId);
}

export function getCachedFileUrl(bookId: string): string | null {
  return objectUrlCache.get(bookId) || null;
}

export function setCachedFileBlob(bookId: string, blob: Blob): string {
  blobCache.set(bookId, blob);
  const prev = objectUrlCache.get(bookId);
  if (prev) URL.revokeObjectURL(prev);
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(bookId, url);
  return url;
}

/**
 * Extract clean text and page count from a PDF Blob
 */
export async function extractTextFromPdf(
  blob: Blob,
  maxPages: number = 50
): Promise<{ text: string; pages: string[]; totalPages: number }> {
  try {
    const pdfjsLib = await getPdfJs();
    const arrayBuffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    const pagesText: string[] = [];
    const pagesToRead = Math.min(totalPages, maxPages);

    for (let i = 1; i <= pagesToRead; i++) {
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      const pageStrings = textContent.items
        .map((item: any) => ('str' in item ? item.str : ''))
        .filter(Boolean);
      const joined = pageStrings.join(' ').replace(/\s+/g, ' ').trim();
      pagesText.push(joined);
    }

    const fullText = pagesText.join('\n\n');
    return {
      text: fullText,
      pages: pagesText,
      totalPages,
    };
  } catch (err) {
    console.warn('extractTextFromPdf error:', err);
    return { text: '', pages: [], totalPages: 0 };
  }
}
