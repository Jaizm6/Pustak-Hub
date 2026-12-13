import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadBooks,
  saveBooks,
  loadShelves,
  saveShelves,
  loadVocabWords,
  saveVocabWords,
} from './storage';
import { applyMergedPayloadSafely, mergePustakData } from './syncMerge';
import { Book, Shelf, VocabWord } from '../types/book';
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

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 412,
    pagesRead: 100,
    status: 'reading',
    notes: 'Original notes',
    rating: 5,
    addedAt: 1000,
    updatedAt: 10_000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

function makePayload(books: Book[], shelves: Shelf[] = [], vocabWords: VocabWord[] = []): PustakSyncPayload {
  return {
    version: 1,
    updatedAt: new Date(20_000).toISOString(),
    deviceId: 'dev-test',
    books,
    shelves,
    vocabWords,
    readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500, updatedAt: 10_000 },
    theme: 'dark',
  };
}

describe('storage write safety and mid-sync apply', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('a stale write cannot overwrite a newer stored item', async () => {
    const newerBook = makeBook({
      id: 'book-1',
      title: 'Newer Stored Title',
      notes: 'Fresh edit',
      updatedAt: 50_000,
    });
    const concurrentBook = makeBook({
      id: 'book-2',
      title: 'Concurrent Addition',
      updatedAt: 40_000,
    });

    await saveBooks([newerBook, concurrentBook]);

    const staleBook = makeBook({
      id: 'book-1',
      title: 'Stale Overwrite Attempt',
      notes: 'Old notes',
      updatedAt: 10_000,
    });

    await saveBooks([staleBook]);

    const persisted = loadBooks();
    expect(persisted).toHaveLength(2);
    const b1 = persisted.find((b) => b.id === 'book-1');
    const b2 = persisted.find((b) => b.id === 'book-2');
    expect(b1?.title).toBe('Newer Stored Title');
    expect(b1?.notes).toBe('Fresh edit');
    expect(b2?.title).toBe('Concurrent Addition');

    const newerShelf: Shelf = { id: 'shelf:1', name: 'Updated Shelf', updatedAt: 50_000 };
    await saveShelves([newerShelf]);
    await saveShelves([{ id: 'shelf:1', name: 'Stale Shelf', updatedAt: 10_000 }]);
    expect(loadShelves().find((s) => s.id === 'shelf:1')?.name).toBe('Updated Shelf');

    const deletedVocab: VocabWord = {
      id: 'vocab-1',
      word: 'ephemeral',
      definition: 'short-lived',
      createdAt: 1000,
      updatedAt: 60_000,
      deletedAt: 60_000,
    };
    await saveVocabWords([deletedVocab]);
    await saveVocabWords([
      {
        id: 'vocab-1',
        word: 'ephemeral',
        definition: 'short-lived',
        createdAt: 1000,
        updatedAt: 10_000,
        deletedAt: null,
      },
    ]);
    expect(loadVocabWords().find((v) => v.id === 'vocab-1')?.deletedAt).toBe(60_000);
  });

  it('an edit made mid-sync survives apply', async () => {
    const beforeSyncBook = makeBook({
      id: 'book-1',
      title: 'Before Sync',
      pagesRead: 50,
      updatedAt: 10_000,
    });
    await saveBooks([beforeSyncBook]);

    // Sync starts from T=10_000 snapshot and merges a remote book
    const syncStartLocal = makePayload([beforeSyncBook]);
    const remotePayload = makePayload([
      beforeSyncBook,
      makeBook({
        id: 'book-remote',
        title: 'From Remote Device',
        updatedAt: 15_000,
      }),
    ]);
    const staleSyncMerged = mergePustakData(syncStartLocal, remotePayload);

    // Mid-sync: user edits book-1 and adds book-mid while network sync is in flight
    const midSyncEdited = makeBook({
      id: 'book-1',
      title: 'Mid-Sync Local Edit',
      pagesRead: 220,
      updatedAt: 25_000,
    });
    const midSyncAdded = makeBook({
      id: 'book-mid',
      title: 'Added Mid-Sync',
      updatedAt: 26_000,
    });
    await saveBooks([midSyncEdited, midSyncAdded]);

    // Sync finishes and applies the merged payload via applyMergedPayloadSafely
    const applied = await applyMergedPayloadSafely(staleSyncMerged);

    const persisted = loadBooks();
    expect(applied.books.find((b) => b.id === 'book-1')?.title).toBe('Mid-Sync Local Edit');
    expect(persisted.find((b) => b.id === 'book-1')?.pagesRead).toBe(220);
    expect(persisted.find((b) => b.id === 'book-mid')?.title).toBe('Added Mid-Sync');
    expect(persisted.find((b) => b.id === 'book-remote')?.title).toBe('From Remote Device');
    expect(localStorage.getItem('pustak_pre_change_snapshot_v1')).not.toBeNull();
  });
});
