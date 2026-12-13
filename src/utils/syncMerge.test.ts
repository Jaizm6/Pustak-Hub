import { describe, it, expect } from 'vitest';
import { mergeBooksSilent, mergeEntityList, mergePustakData } from './syncMerge';
import { Book, Shelf } from '../types/book';
import { PustakSyncPayload } from '../types/sync';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 412,
    pagesRead: 100,
    status: 'reading',
    notes: 'Great worldbuilding',
    rating: 5,
    addedAt: 1000,
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

function makePayload(books: Book[], shelves: Shelf[] = []): PustakSyncPayload {
  return {
    version: 1,
    updatedAt: new Date(30_000).toISOString(),
    deviceId: 'dev-1',
    books,
    shelves,
    vocabWords: [],
    readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500, updatedAt: 10_000 },
  };
}

describe('syncMerge (active sync engine)', () => {
  it('purged remote beats older local edit', () => {
    const local = [makeBook({ notes: 'Older local note', updatedAt: 15_000 })];
    const remote = [
      makeBook({
        notes: '',
        synopsis: undefined,
        coverUrl: null,
        deletedAt: 20_000,
        purgedAt: 20_000,
        updatedAt: 20_000,
      }),
    ];

    const { merged } = mergeBooksSilent(local, remote);

    expect(merged).toHaveLength(1);
    expect(merged[0].purgedAt).toBe(20_000);
    expect(merged[0].deletedAt).toBe(20_000);
    expect(merged[0].notes).toBe('');
  });

  it('purged remote beats NEWER local edit and cannot be undone by restore', () => {
    const localEdited = [
      makeBook({
        title: 'Dune (Edited Later)',
        notes: 'Newer local edit after remote purge',
        deletedAt: null,
        purgedAt: null,
        updatedAt: 50_000,
      }),
    ];
    const remotePurged = [
      makeBook({
        notes: '',
        coverUrl: null,
        deletedAt: 20_000,
        purgedAt: 20_000,
        updatedAt: 20_000,
      }),
    ];

    const { merged } = mergeBooksSilent(localEdited, remotePurged);
    expect(merged).toHaveLength(1);
    expect(merged[0].purgedAt).toBe(20_000);
    expect(merged[0].deletedAt).toBe(20_000);
    expect(merged[0].notes).toBe('');

    // Also verify sticky purge in mergeEntityList for shelves
    const localShelf: Shelf[] = [
      { id: 's1', name: 'Restored Shelf', deletedAt: null, purgedAt: null, updatedAt: 60_000 },
    ];
    const remoteShelf: Shelf[] = [
      { id: 's1', name: 'Restored Shelf', deletedAt: 20_000, purgedAt: 20_000, updatedAt: 20_000 },
    ];
    const mergedShelves = mergeEntityList(localShelf, remoteShelf);
    expect(mergedShelves[0].purgedAt).toBe(20_000);
    expect(mergedShelves[0].deletedAt).toBe(20_000);
  });

  it('deleted (not purged) loses to newer edit', () => {
    const local = [makeBook({ deletedAt: 20_000, purgedAt: null, updatedAt: 20_000 })];
    const remote = [
      makeBook({
        notes: 'Edited after delete',
        deletedAt: null,
        purgedAt: null,
        updatedAt: 30_000,
      }),
    ];

    const { merged } = mergeBooksSilent(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0].deletedAt).toBeNull();
    expect(merged[0].purgedAt).toBeNull();
    expect(merged[0].notes).toBe('Edited after delete');
  });

  it('deleted (not purged) beats older edit', () => {
    const local = [makeBook({ notes: 'Older edit', deletedAt: null, purgedAt: null, updatedAt: 15_000 })];
    const remote = [makeBook({ deletedAt: 25_000, purgedAt: null, updatedAt: 25_000 })];

    const { merged } = mergeBooksSilent(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0].deletedAt).toBe(25_000);
    expect(merged[0].purgedAt).toBeNull();
  });

  it('restore-from-bin propagates when restore timestamp is newer than delete', () => {
    const localRestored = makePayload([
      makeBook({ deletedAt: null, purgedAt: null, updatedAt: 35_000 }),
    ]);
    const remoteDeleted = makePayload([
      makeBook({ deletedAt: 20_000, purgedAt: null, updatedAt: 20_000 }),
    ]);

    const merged = mergePustakData(localRestored, remoteDeleted);
    expect(merged.books).toHaveLength(1);
    expect(merged.books[0].deletedAt).toBeNull();
    expect(merged.books[0].purgedAt).toBeNull();
  });

  it('tombstone-only item is hidden from active library and purged item is hidden from Bin', () => {
    const local = [
      makeBook({ id: 'live-1', title: 'Live Book', deletedAt: null, purgedAt: null }),
    ];
    const remote = [
      makeBook({ id: 'bin-1', title: 'Binned Book', deletedAt: 20_000, purgedAt: null, updatedAt: 20_000 }),
      makeBook({ id: 'purged-1', title: 'Purged Book', notes: '', deletedAt: 20_000, purgedAt: 25_000, updatedAt: 25_000 }),
    ];

    const { merged } = mergeBooksSilent(local, remote);
    const activeBooks = merged.filter((b) => !b.deletedAt);
    const binBooks = merged.filter((b) => Boolean(b.deletedAt) && !b.purgedAt);

    expect(activeBooks.map((b) => b.id)).toEqual(['live-1']);
    expect(binBooks.map((b) => b.id)).toEqual(['bin-1']);
  });
});
