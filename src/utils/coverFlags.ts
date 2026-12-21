import type { Book } from '../types/book';

export function isDataCoverUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith('data:');
}

export function isHttpsCoverUrl(url?: string | null): boolean {
  return typeof url === 'string' && /^https:\/\//i.test(url.trim());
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
