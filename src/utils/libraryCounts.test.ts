import { describe, expect, it } from 'vitest';
import type { Book } from '../types/book';
import { computeLibraryCounts } from './libraryCounts';

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    author: 'Author',
    genre: 'Fiction',
    totalPages: 200,
    pagesRead: 0,
    status: 'planned',
    rating: 0,
    notes: '',
    addedAt: 1000,
    ...overrides,
  };
}

describe('computeLibraryCounts shared selector', () => {
  it('computes consistent status, favorite, shelf counts and total pages read while skipping deleted books', () => {
    const books: Book[] = [
      makeBook({ id: 'b1', title: 'Reading One', status: 'reading', totalPages: 300, pagesRead: 120, isFavorite: true, shelves: ['s1'] }),
      makeBook({ id: 'b2', title: 'Finished One', status: 'completed', totalPages: 250, pagesRead: 200, shelves: ['s1', 's2'] }),
      makeBook({ id: 'b3', title: 'Planned One', status: 'planned', totalPages: 400, pagesRead: 0 }),
      makeBook({ id: 'b4', title: 'Paused One', status: 'paused', totalPages: 180, pagesRead: 50, isFavorite: true }),
      makeBook({ id: 'b5', title: 'Deleted Book', status: 'completed', totalPages: 999, pagesRead: 999, deletedAt: 500 }),
      makeBook({ id: 'b6', title: 'Purged Book', status: 'reading', totalPages: 500, pagesRead: 250, purgedAt: 500 }),
    ];

    const { counts, totalPagesRead } = computeLibraryCounts(books, [
      { id: 's1' },
      { id: 's2' },
      { id: 's3' },
    ]);

    expect(counts.all).toBe(4);
    expect(counts.reading).toBe(1);
    expect(counts.completed).toBe(1);
    expect(counts.planned).toBe(1);
    expect(counts.paused).toBe(1);
    expect(counts.favorites).toBe(2);
    expect(counts.s1).toBe(2);
    expect(counts.s2).toBe(1);
    expect(counts.s3).toBe(0);
    // 120 (reading) + 250 (completed uses totalPages) + 0 (planned) + 50 (paused) = 420
    expect(totalPagesRead).toBe(420);
  });
});
