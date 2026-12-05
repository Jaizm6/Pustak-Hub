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
const DB_VERSION = 1;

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

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'bookId' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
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
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.count(bookId);
      req.onsuccess = () => resolve(req.result > 0);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/**
 * Delete a book file from storage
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
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(bookId);
  } catch (e) {
    console.warn('deleteBookFile error:', e);
  }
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
