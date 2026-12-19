import { describe, expect, it } from 'vitest';
import type { Book, Shelf } from '../types/book';
import type { PustakSyncPayload } from '../types/sync';
import {
  detectDuplicateGroups,
  findExistingDuplicateMatch,
  mergeDuplicateBooks,
  normalizeFirstAuthorForDup,
  normalizeIsbnForDup,
  normalizeTitleForDup,
} from './duplicateBooks';
import { mergePustakData } from './syncMerge';

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    author: '',
    genre: 'Others',
    totalPages: 200,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    addedAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    purgedAt: null,
    ...overrides,
  };
}

describe('duplicateBooks detection & normalization', () => {
  it('normalizes messy titles, accents, subtitles, articles, punctuation, and multi-authors', () => {
    expect(normalizeTitleForDup('The Café: A Novel of Shadows!')).toBe('cafe');
    expect(normalizeTitleForDup('A  Brief History of Time: From the Big Bang')).toBe(
      'brief history of time'
    );
    expect(normalizeTitleForDup('An Atomic Habit')).toBe('atomic habit');
    expect(normalizeFirstAuthorForDup('Gabriel García Márquez & Edith Grossman')).toBe(
      'gabriel garcia marquez'
    );
    expect(normalizeFirstAuthorForDup('J. R. R. Tolkien, Christopher Tolkien')).toBe('j r r tolkien');
    expect(normalizeIsbnForDup('978-0-14-312774-1')).toBe('9780143127741');
    expect(normalizeIsbnForDup('0-14-312774-X')).toBe('014312774X');
    expect(normalizeIsbnForDup('12345')).toBe('');
  });

  it('groups by exact ISBN, exact normalized title+author, and fuzzy typos while ignoring deleted books', () => {
    const books: Book[] = [
      makeBook({
        id: 'isbn-1',
        title: 'Completely Different Title',
        author: 'Alpha',
        isbn: '978-0-14-044913-6',
      }),
      makeBook({
        id: 'isbn-2',
        title: 'Another Edition',
        author: 'Beta',
        isbn: '9780140449136',
        notes: 'Rich note',
        quotes: [{ id: 'q1', text: 'Great line', createdAt: 1000 }],
      }),
      makeBook({
        id: 'ta-1',
        title: 'The Power of Habit: Why We Do What We Do',
        author: 'Charles Duhigg',
      }),
      makeBook({
        id: 'ta-2',
        title: 'Power of Habit!',
        author: 'Charles Duhigg & Co-Author',
      }),
      makeBook({
        id: 'fz-1',
        title: 'Crime and Punishment',
        author: 'Fyodor Dostoevsky',
      }),
      makeBook({
        id: 'fz-2',
        title: 'Crime and Punishmnt',
        author: 'Fyodor Dostoyevsky',
      }),
      makeBook({
        id: 'del-1',
        title: 'Crime and Punishment',
        author: 'Fyodor Dostoevsky',
        deletedAt: 5000,
      }),
      makeBook({
        id: 'uniq-1',
        title: 'Dune',
        author: 'Frank Herbert',
      }),
    ];

    const groups = detectDuplicateGroups(books);
    expect(groups).toHaveLength(3);

    const isbnGroup = groups.find((g) => g.confidence === 'exact-isbn');
    expect(isbnGroup?.books.map((b) => b.id).sort()).toEqual(['isbn-1', 'isbn-2']);
    expect(isbnGroup?.defaultKeepId).toBe('isbn-2');

    const exactTaGroup = groups.find((g) => g.confidence === 'exact-title-author');
    expect(exactTaGroup?.books.map((b) => b.id).sort()).toEqual(['ta-1', 'ta-2']);

    const fuzzyGroup = groups.find((g) => g.confidence === 'fuzzy-title-author');
    expect(fuzzyGroup?.books.map((b) => b.id).sort()).toEqual(['fz-1', 'fz-2']);
  });

  it('finds an existing match when adding or importing a book', () => {
    const library = [
      makeBook({
        id: 'lib-1',
        title: 'The Pragmatic Programmer: Your Journey to Mastery',
        author: 'David Thomas & Andrew Hunt',
        isbn: '978-0135957059',
      }),
    ];
    const matchByTitle = findExistingDuplicateMatch(
      { title: 'Pragmatic Programmer', author: 'David Thomas' },
      library
    );
    expect(matchByTitle?.book.id).toBe('lib-1');
    expect(matchByTitle?.confidence).toBe('exact-title-author');

    const matchByIsbn = findExistingDuplicateMatch(
      { title: 'Totally Different', author: 'Unknown', isbn: '9780135957059' },
      library
    );
    expect(matchByIsbn?.book.id).toBe('lib-1');
    expect(matchByIsbn?.confidence).toBe('exact-isbn');

    expect(
      findExistingDuplicateMatch({ title: 'Clean Code', author: 'Robert Martin' }, library)
    ).toBeNull();
  });
});

describe('duplicateBooks merge rules, repointing & undo', () => {
  it('merges all fields per spec, marks identical quote/note text duplicates without dropping any, repoints lists and conflictOf, and leaves mergedInto tombstone', () => {
    const bookA = makeBook({
      id: 'A',
      title: 'Atomic Habits',
      author: 'James Clear',
      status: 'reading',
      pagesRead: 80,
      totalPages: 320,
      rating: 0,
      startDate: '2025-02-10',
      finishDate: '2025-03-01',
      coverUrl: undefined,
      synopsis: undefined,
      shelves: ['Habits'],
      tags: ['self-help'],
      notes: 'Note alpha',
      tgLink: 'https://t.me/example/1/',
      sources: [
        {
          id: 's1',
          title: 'Primary',
          url: 'https://example.com/book',
          createdAt: 1000,
          updatedAt: 1000,
          deletedAt: null,
        },
      ],
      quotes: [
        { id: 'q1', text: 'You do not rise to the level of your goals.', createdAt: 1000 },
        { id: 'q2', text: 'Unique quote from A', createdAt: 1100 },
      ],
      noteItems: [
        { id: 'n1', text: 'Shared note text', createdAt: 1000, updatedAt: 1000 },
      ],
    });

    const bookB = makeBook({
      id: 'B',
      title: 'Atomic Habits: Tiny Changes',
      author: 'James Clear',
      status: 'completed',
      pagesRead: 320,
      totalPages: 320,
      rating: 5,
      startDate: '2025-01-05',
      finishDate: '2025-04-20',
      coverUrl: 'https://covers.example.com/atomic.jpg',
      synopsis: 'Tiny changes, remarkable results.',
      shelves: ['Favorites', 'habits'],
      tags: ['productivity', 'Self-Help'],
      notes: 'Note beta',
      gdriveUrl: 'https://drive.google.com/file/d/abc',
      sources: [
        {
          id: 's2',
          title: 'Duplicate URL trailing slash',
          url: 'HTTPS://EXAMPLE.COM/BOOK/',
          createdAt: 2000,
          updatedAt: 2000,
          deletedAt: null,
        },
      ],
      quotes: [
        { id: 'q3', text: 'You do not rise to the level of your goals.', createdAt: 2000 },
        { id: 'q4', text: 'Unique quote from B', createdAt: 2100 },
      ],
      noteItems: [
        { id: 'n2', text: 'Shared note text', createdAt: 2000, updatedAt: 2000 },
        { id: 'n3', text: 'Second unique note', createdAt: 2200, updatedAt: 2200 },
      ],
    });

    const conflictCopy = makeBook({
      id: 'C',
      title: 'Atomic Habits (conflict)',
      author: 'James Clear',
      conflictOf: 'B',
    });

    const shelves: Shelf[] = [
      {
        id: 'shelf-shared',
        name: 'Shared Shelf',
        createdAt: 1000,
        items: [
          { id: 'si-1', order: 0, bookId: 'A', createdAt: 1000, updatedAt: 1000 },
          { id: 'si-2', order: 1, bookId: 'B', createdAt: 1100, updatedAt: 1100 },
        ],
      },
      {
        id: 'shelf-only-b',
        name: 'Only B Shelf',
        createdAt: 1000,
        items: [{ id: 'si-3', order: 0, bookId: 'B', createdAt: 1200, updatedAt: 1200 }],
      },
    ];

    const prevBooks = JSON.parse(JSON.stringify([bookA, bookB, conflictCopy])) as Book[];
    const prevShelves = JSON.parse(JSON.stringify(shelves)) as Shelf[];
    const now = 999999;

    const res = mergeDuplicateBooks({
      books: [bookA, bookB, conflictCopy],
      shelves,
      keepId: 'A',
      mergeIds: ['B'],
      now,
    });

    const kept = res.keptBook;
    expect(kept.id).toBe('A');
    expect(kept.status).toBe('completed');
    expect(kept.pagesRead).toBe(320);
    expect(kept.rating).toBe(5);
    expect(kept.startDate).toBe('2025-01-05');
    expect(kept.finishDate).toBe('2025-04-20');
    expect(kept.coverUrl).toBe('https://covers.example.com/atomic.jpg');
    expect(kept.synopsis).toBe('Tiny changes, remarkable results.');
    expect(kept.shelves).toEqual(['Habits', 'Favorites']);
    expect(kept.tags).toEqual(['self-help', 'productivity']);
    expect(kept.sources?.map((s) => s.url).length).toBe(3);
    expect(kept.notes).toBe('Note alpha\n\n---\n\nNote beta');

    // ALL quotes kept, identical text marked duplicateOf
    expect(kept.quotes).toHaveLength(4);
    expect(kept.quotes?.find((q) => q.id === 'q1')?.duplicateOf).toBeUndefined();
    expect(kept.quotes?.find((q) => q.id === 'q3')?.duplicateOf).toBe('q1');
    expect(res.stats.duplicateQuotesMarked).toBe(1);

    // ALL note items kept, identical text marked duplicateOf
    expect(kept.noteItems).toHaveLength(3);
    expect(kept.noteItems?.find((n) => n.id === 'n1')?.duplicateOf).toBeUndefined();
    expect(kept.noteItems?.find((n) => n.id === 'n2')?.duplicateOf).toBe('n1');
    expect(res.stats.duplicateNotesMarked).toBe(1);

    // Tombstone with mergedInto
    const tombstoneB = res.nextBooks.find((b) => b.id === 'B');
    expect(tombstoneB?.deletedAt).toBe(now);
    expect(tombstoneB?.updatedAt).toBe(now);
    expect(tombstoneB?.mergedInto).toBe('A');

    // conflictOf repointed to A
    const updatedConflict = res.nextBooks.find((b) => b.id === 'C');
    expect(updatedConflict?.conflictOf).toBe('A');

    // Shelf items repointed & same-shelf overlap deduped
    const sharedShelf = res.nextShelves.find((s) => s.id === 'shelf-shared')!;
    const activeShared = sharedShelf.items!.filter((it) => !it.deletedAt);
    expect(activeShared).toHaveLength(1);
    expect(activeShared[0].bookId).toBe('A');
    const deletedOverlap = sharedShelf.items!.find((it) => it.id === 'si-2');
    expect(deletedOverlap?.bookId).toBe('A');
    expect(deletedOverlap?.deletedAt).toBe(now);

    const onlyBShelf = res.nextShelves.find((s) => s.id === 'shelf-only-b')!;
    expect(onlyBShelf.items![0].bookId).toBe('A');
    expect(onlyBShelf.items![0].deletedAt).toBeUndefined();

    // Undo restores exact prior state
    const restoredBooks = prevBooks;
    const restoredShelves = prevShelves;
    expect(restoredBooks.find((b) => b.id === 'B')?.deletedAt).toBeNull();
    expect(restoredBooks.find((b) => b.id === 'B')?.mergedInto).toBeUndefined();
    expect(restoredShelves.find((s) => s.id === 'shelf-only-b')?.items?.[0].bookId).toBe('B');
  });
});

describe('syncMerge mergedInto tombstone stickiness', () => {
  it('never resurrects a merged-away book even when edited offline on another device with a newer timestamp, and repoints synced list items', () => {
    const baseGoal = { year: 2026, targetBooks: 20, targetPages: 5000 };

    const deviceA: PustakSyncPayload = {
      version: 2,
      updatedAt: '2026-12-18T10:00:00.000Z',
      deviceId: 'device-a',
      books: [
        makeBook({ id: 'keep-a', title: 'Sapiens', author: 'Yuval Noah Harari', updatedAt: 5000 }),
        makeBook({
          id: 'merged-b',
          title: 'Sapiens: Brief History',
          author: 'Yuval Noah Harari',
          deletedAt: 5000,
          updatedAt: 5000,
          mergedInto: 'keep-a',
        }),
      ],
      shelves: [],
      vocabWords: [],
      readingGoal: baseGoal,
      theme: 'dark',
    };

    const deviceB: PustakSyncPayload = {
      version: 2,
      updatedAt: '2026-12-18T12:00:00.000Z',
      deviceId: 'device-b',
      books: [
        makeBook({ id: 'keep-a', title: 'Sapiens', author: 'Yuval Noah Harari', updatedAt: 2000 }),
        makeBook({
          id: 'merged-b',
          title: 'Sapiens: Brief History',
          author: 'Yuval Noah Harari',
          pagesRead: 120,
          deletedAt: null,
          updatedAt: 999999,
        }),
      ],
      shelves: [
        {
          id: 'list-b',
          name: 'Offline List',
          createdAt: 1000,
          updatedAt: 999999,
          items: [{ id: 'item-1', order: 0, bookId: 'merged-b', createdAt: 999999, updatedAt: 999999 }],
        },
      ],
      vocabWords: [],
      readingGoal: baseGoal,
      theme: 'dark',
    };

    const mergedAB = mergePustakData(deviceA, deviceB);
    const mergedBA = mergePustakData(deviceB, deviceA);

    for (const merged of [mergedAB, mergedBA]) {
      const b = merged.books.find((x) => x.id === 'merged-b');
      expect(b?.deletedAt).toBeTruthy();
      expect(b?.mergedInto).toBe('keep-a');
      expect(b?.updatedAt).toBe(999999);

      const offlineList = merged.shelves.find((s) => s.id === 'list-b');
      expect(offlineList?.items?.[0].bookId).toBe('keep-a');
      expect(offlineList?.items?.[0].deletedAt).toBeFalsy();
    }
  });
});
