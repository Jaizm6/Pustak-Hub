import type { Book, Shelf } from '../types/book';

export interface LibraryCountsResult {
  counts: Record<string, number>;
  totalPagesRead: number;
}

/**
 * Single shared selector for library counts and total pages read.
 * Used identically by status tabs, Quick Status chips, Bookshelves header, and Reading Goals.
 */
export function computeLibraryCounts(
  activeBooks: ReadonlyArray<Book>,
  activeShelves: ReadonlyArray<Pick<Shelf, 'id'>>
): LibraryCountsResult {
  const counts: Record<string, number> = {
    all: 0,
    reading: 0,
    planned: 0,
    completed: 0,
    paused: 0,
    abandoned: 0,
    favorites: 0,
  };

  for (let i = 0; i < activeShelves.length; i += 1) {
    counts[activeShelves[i].id] = 0;
  }

  let totalPagesRead = 0;
  for (let i = 0; i < activeBooks.length; i += 1) {
    const b = activeBooks[i];
    if (b.deletedAt || b.purgedAt) continue;

    counts.all += 1;
    if (b.status && counts[b.status] !== undefined) {
      counts[b.status] += 1;
    }
    if (b.isFavorite) {
      counts.favorites += 1;
    }
    if (Array.isArray(b.shelves)) {
      for (let j = 0; j < b.shelves.length; j += 1) {
        const sId = b.shelves[j];
        counts[sId] = (counts[sId] || 0) + 1;
      }
    }

    if (b.status === 'completed') {
      totalPagesRead += b.totalPages || b.pagesRead || 0;
    } else {
      totalPagesRead += b.pagesRead || 0;
    }
  }

  return { counts, totalPagesRead };
}
