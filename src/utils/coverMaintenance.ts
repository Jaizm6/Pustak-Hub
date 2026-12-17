import { Book } from '../types/book';
import { fetchVerifiedBookMetadata, isGenericSynopsis } from './googleBooks';
import { getBookCover, isBookAssetsAvailable, setBookCover } from './fileStore';
import {
  COVER_DEFAULT_QUALITY,
  COVER_MAX_HEIGHT,
  COVER_MAX_WIDTH,
  COVER_TARGET_MAX_BYTES,
  compressCoverUrl,
  estimateDataUrlBytes,
  isDataCoverUrl,
  isHttpsCoverUrl,
  kbSize,
  saveBooks,
} from './storage';

/**
 * Batch compresses all book covers in the library to max 200x300 WebP (<=20KB)
 * and stores data: covers in IndexedDB book_assets (keeping https:// URLs inline).
 */
export async function compressAllBookCovers(
  books: Book[],
  onProgress?: (current: number, total: number) => void
): Promise<{ updatedBooks: Book[]; compressedCount: number; savedKb: number }> {
  let compressedCount = 0;
  let totalSavedBytes = 0;

  const updatedBooks: Book[] = [];

  for (let i = 0; i < books.length; i++) {
    const book = { ...books[i] };
    if (onProgress) {
      onProgress(i + 1, books.length);
    }

    const localCover = book.hasLocalCover ? await getBookCover(book.id) : null;
    const sourceCover = localCover || book.coverUrl || null;

    if (sourceCover) {
      const origSize = kbSize(sourceCover);
      const isExternalOrLarge =
        !sourceCover.startsWith('data:image/webp') ||
        estimateDataUrlBytes(sourceCover) > COVER_TARGET_MAX_BYTES;

      if (isExternalOrLarge) {
        try {
          const compressed = await compressCoverUrl(
            sourceCover,
            COVER_MAX_WIDTH,
            COVER_DEFAULT_QUALITY,
            COVER_MAX_HEIGHT
          );
          if (compressed && isDataCoverUrl(compressed)) {
            const newSize = kbSize(compressed);
            if (isBookAssetsAvailable()) {
              await setBookCover(book.id, compressed);
              book.hasLocalCover = true;
              if (isDataCoverUrl(book.coverUrl)) {
                book.coverUrl = null;
              }
              totalSavedBytes += Math.max(0, origSize - newSize);
              book.updatedAt = Date.now();
              compressedCount++;
            } else if (newSize < origSize || !sourceCover.startsWith('data:')) {
              totalSavedBytes += Math.max(0, origSize - newSize);
              book.coverUrl = compressed;
              book.updatedAt = Date.now();
              compressedCount++;
            }
          }
        } catch (e) {
          console.warn(`Failed to compress cover for "${book.title}":`, e);
        }
      }
    }

    updatedBooks.push(book);
  }

  await saveBooks(updatedBooks);
  return { updatedBooks, compressedCount, savedKb: totalSavedBytes };
}

/**
 * Returns true if the book's cover was manually uploaded by the user
 * (data:image/ upload or explicitly tagged coverSource: 'manual') so automated
 * refreshes never overwrite user-curated covers.
 */
export function isManualCover(
  book: Pick<Book, 'coverUrl' | 'coverSource' | 'hasLocalCover'>
): boolean {
  if (book.coverSource === 'manual') return true;
  if (isDataCoverUrl(book.coverUrl)) return true;
  if (book.hasLocalCover && !isHttpsCoverUrl(book.coverUrl)) return true;
  return false;
}

/**
 * Attempts to fetch a strictly title-verified, high-resolution 2:3 publisher book cover
 * from Apple Books, Google Books, and OpenLibrary.
 */
export async function fetchOnlineCover(
  title: string,
  author: string,
  isbn?: string
): Promise<string | null> {
  if (!title || title.trim().length < 2) return null;
  try {
    const meta = await fetchVerifiedBookMetadata(title, author, isbn);
    return meta.coverUrl;
  } catch (e) {
    console.warn('Verified cover fetch failed:', e);
    return null;
  }
}

/**
 * Checks books in the library and fetches strictly title-verified high-res covers
 * (plus real publisher synopses when only boilerplate/empty text exists).
 * Never overwrites manually uploaded covers.
 */
export async function fetchAllMissingCovers(
  books: Book[],
  onProgress?: (current: number, total: number, bookTitle: string) => void,
  options?: { reverifyExternal?: boolean }
): Promise<{ updatedBooks: Book[]; fetchedCount: number; savedKb: number }> {
  let fetchedCount = 0;
  let completed = 0;
  const totalSavedBytes = 0;
  const updatedBooks: Book[] = books.map((b) => ({ ...b }));
  const concurrency = 4;
  const reverifyExternal = Boolean(options?.reverifyExternal);

  for (let start = 0; start < updatedBooks.length; start += concurrency) {
    const batch = updatedBooks.slice(start, start + concurrency);
    await Promise.all(
      batch.map(async (book) => {
        const manual = isManualCover(book);
        const missingCover = (!book.coverUrl || !book.coverUrl.trim()) && !book.hasLocalCover;
        const needsCover = !manual && (missingCover || reverifyExternal);
        const needsSynopsis = isGenericSynopsis(book.synopsis);

        if (needsCover || needsSynopsis) {
          try {
            const meta = await fetchVerifiedBookMetadata(
              book.title,
              book.author || '',
              book.isbn
            );
            let changed = false;
            if (needsCover && meta.coverUrl && meta.coverUrl !== book.coverUrl) {
              book.coverUrl = meta.coverUrl;
              book.coverSource = 'online';
              fetchedCount++;
              changed = true;
            }
            if (needsSynopsis && meta.synopsis && meta.synopsis.length > 40) {
              book.synopsis = meta.synopsis;
              changed = true;
            }
            if (!book.publishedYear && meta.publishedYear) {
              book.publishedYear = meta.publishedYear;
              changed = true;
            }
            if (!book.isbn && meta.isbn) {
              book.isbn = meta.isbn;
              changed = true;
            }
            if (changed) {
              book.updatedAt = new Date().toISOString();
            }
          } catch (e) {
            console.warn(`Failed verified metadata fetch for "${book.title}":`, e);
          }
        }
        completed++;
        if (onProgress) {
          onProgress(completed, updatedBooks.length, book.title);
        }
      })
    );
  }

  await saveBooks(updatedBooks);
  return { updatedBooks, fetchedCount, savedKb: totalSavedBytes };
}
