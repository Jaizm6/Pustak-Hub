import { describe, expect, it } from 'vitest';
import type { Book, Shelf } from '../types/book';
import { CURRENT_SYNC_PAYLOAD_VERSION, type PustakSyncPayload } from '../types/sync';
import {
  buildShelfItemsFromPreviewRows,
  createBookFromPlaceholderItem,
  duplicateCuratedShelf,
  exportCuratedShelfToMarkdown,
  findBestBookMatch,
  getShelfReadingProgress,
  matchParsedLinesToBooks,
  mergeCuratedShelves,
  mergeShelfListItems,
  parseCuratedTextLines,
  reorderCustomShelvesOrder,
  reorderShelfItemsList,
  resolveShelfEntries,
  validateOptionalSourceUrl,
} from './curatedLists';
import { mergePustakData } from './syncMerge';
import { isValidSyncPayload } from './syncProviders';

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    author: 'Unknown Author',
    genre: 'Non-Fiction',
    totalPages: 250,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    format: 'paperback',
    addedAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe('parseCuratedTextLines (offline parser)', () => {
  it('parses dash, em-dash, en-dash, pipe, by, numbered, bulleted, and bare title lines', () => {
    const raw = `
      1. Atomic Habits - James Clear
      2) Deep Work — Cal Newport
      - Meditations – Marcus Aurelius
      * Sapiens | Yuval Noah Harari
      • The Creative Act by Rick Rubin
      - [x] "Show Your Work!" - Austin Kleon (2014)
      3. Catch-22 - Joseph Heller
      4. Stand by Me by Stephen King
      ---
      Dune
      #5 The 4-Hour Workweek by Timothy Ferriss
    `;

    const parsed = parseCuratedTextLines(raw);
    expect(parsed.map((p) => ({ title: p.title, author: p.author }))).toEqual([
      { title: 'Atomic Habits', author: 'James Clear' },
      { title: 'Deep Work', author: 'Cal Newport' },
      { title: 'Meditations', author: 'Marcus Aurelius' },
      { title: 'Sapiens', author: 'Yuval Noah Harari' },
      { title: 'The Creative Act', author: 'Rick Rubin' },
      { title: 'Show Your Work!', author: 'Austin Kleon' },
      { title: 'Catch-22', author: 'Joseph Heller' },
      { title: 'Stand by Me', author: 'Stephen King' },
      { title: 'Dune', author: '' },
      { title: 'The 4-Hour Workweek', author: 'Timothy Ferriss' },
    ]);
  });

  it('handles messy whitespace, dividers, and empty input cleanly', () => {
    expect(parseCuratedTextLines('')).toEqual([]);
    expect(parseCuratedTextLines('\n  ***  \n  ---  \n\n')).toEqual([]);
    const messy = parseCuratedTextLines('   [ ]   07.   The Almanack of Naval Ravikant — Eric Jorgenson   [EPUB]  ');
    expect(messy).toEqual([
      {
        rawLine: '[ ]   07.   The Almanack of Naval Ravikant — Eric Jorgenson   [EPUB]',
        title: 'The Almanack of Naval Ravikant',
        author: 'Eric Jorgenson',
      },
    ]);
  });
});

describe('fuzzy matching and preview row classification', () => {
  const library: Book[] = [
    makeBook({ id: 'b1', title: 'The Obstacle Is the Way', author: 'Ryan Holiday' }),
    makeBook({ id: 'b2', title: 'Atomic Habits: Tiny Changes, Remarkable Results', author: 'James Clear' }),
    makeBook({ id: 'b3', title: 'Café Monde', author: 'Ángel Martín' }),
    makeBook({ id: 'b4', title: 'Deleted Book', author: 'Ghost', deletedAt: 5000 }),
  ];

  it('matches normalized title+author regardless of case, punctuation, diacritics, and leading articles', () => {
    expect(findBestBookMatch('obstacle is the way!', 'ryan holiday', library)?.book.id).toBe('b1');
    expect(findBestBookMatch('Atomic Habits', 'Clear', library)?.book.id).toBe('b2');
    expect(findBestBookMatch('Cafe Monde', 'Angel Martin', library)?.book.id).toBe('b3');
    // Deleted books are excluded from matching
    expect(findBestBookMatch('Deleted Book', 'Ghost', library)).toBeNull();
  });

  it('classifies matched, placeholder, and duplicate rows accurately', () => {
    const existingEntries = resolveShelfEntries(library, {
      id: 'shelf:1',
      name: 'Mindset',
      items: [
        {
          id: 'item-existing',
          order: 0,
          bookId: 'b1',
          createdAt: 1000,
          updatedAt: 1000,
        },
      ],
    });

    const parsed = parseCuratedTextLines(`
      1. Atomic Habits - James Clear
      2. Obstacle Is the Way - Ryan Holiday
      3. Meditations - Marcus Aurelius
      4. Atomic Habits - James Clear
      5. Meditations - Marcus Aurelius
    `);

    const rows = matchParsedLinesToBooks(parsed, library, existingEntries);
    expect(rows.map((r) => r.status)).toEqual([
      'matched',
      'duplicate',
      'placeholder',
      'duplicate',
      'duplicate',
    ]);
    expect(rows[1].duplicateReason).toBe('in_list');
    expect(rows[3].duplicateReason).toBe('in_paste');
    expect(rows[4].duplicateReason).toBe('in_paste');
    expect(rows.map((r) => r.included)).toEqual([true, false, true, false, false]);

    const built = buildShelfItemsFromPreviewRows(rows, 0, 2000);
    expect(built.linkedBookIds).toEqual(['b2']);
    expect(built.items).toHaveLength(2);
    expect(built.items[0].bookId).toBe('b2');
    expect(built.items[1].placeholderTitle).toBe('Meditations');
    expect(built.items[1].placeholderAuthor).toBe('Marcus Aurelius');
  });
});

describe('curated list progress, conversion, reorder, duplicate, export & source validation', () => {
  it('computes live "x of y read" across linked books and placeholders', () => {
    const books: Book[] = [
      makeBook({ id: 'b1', title: 'Book One', status: 'completed', shelves: ['shelf:c1'] }),
      makeBook({ id: 'b2', title: 'Book Two', status: 'reading', shelves: ['shelf:c1'] }),
    ];
    const shelf: Shelf = {
      id: 'shelf:c1',
      name: 'Reading Roadmap',
      color: 'sky',
      items: [
        { id: 'i1', order: 0, bookId: 'b1', createdAt: 1, updatedAt: 1 },
        { id: 'i2', order: 1, bookId: 'b2', createdAt: 2, updatedAt: 2 },
        { id: 'i3', order: 2, placeholderTitle: 'Future Book', placeholderAuthor: 'Someone', createdAt: 3, updatedAt: 3 },
      ],
    };

    const progress = getShelfReadingProgress(books, shelf);
    expect(progress.readCount).toBe(1);
    expect(progress.totalCount).toBe(3);
    expect(progress.placeholderCount).toBe(1);
    expect(progress.label).toBe('1 of 3 read');
  });

  it('converts a placeholder into a planned To Read book and links it cleanly', () => {
    const placeholderItem = {
      id: 'item-p1',
      order: 0,
      placeholderTitle: 'Poor Charlie’s Almanack',
      placeholderAuthor: 'Peter Kaufman',
      createdAt: 100,
      updatedAt: 100,
    };
    const shelf: Shelf = {
      id: 'shelf:custom_1',
      name: 'Investing',
      items: [placeholderItem],
    };

    const { newBook, updatedShelf } = createBookFromPlaceholderItem(shelf, placeholderItem, 'book-new-1', 5000);
    expect(newBook.id).toBe('book-new-1');
    expect(newBook.title).toBe('Poor Charlie’s Almanack');
    expect(newBook.author).toBe('Peter Kaufman');
    expect(newBook.status).toBe('planned');
    expect(newBook.shelves).toEqual(['shelf:custom_1']);
    expect(updatedShelf.items?.[0].bookId).toBe('book-new-1');
    expect(updatedShelf.items?.[0].updatedAt).toBe(5000);
  });

  it('reorders items, reorders custom lists, duplicates lists, exports markdown, and validates source URLs', () => {
    const items = [
      { id: 'a', order: 0, bookId: 'b1', createdAt: 1, updatedAt: 1 },
      { id: 'b', order: 1, bookId: 'b2', createdAt: 2, updatedAt: 2 },
      { id: 'c', order: 2, placeholderTitle: 'Third', createdAt: 3, updatedAt: 3 },
    ];
    const reorderedItems = reorderShelfItemsList(items, 0, 2, 9999);
    expect(reorderedItems.map((i) => i.id)).toEqual(['b', 'c', 'a']);
    expect(reorderedItems.map((i) => i.order)).toEqual([0, 1, 2]);

    const shelves: Shelf[] = [
      { id: 's1', name: 'First', order: 0 },
      { id: 's2', name: 'Second', order: 1 },
    ];
    const reorderedShelves = reorderCustomShelvesOrder(shelves, 's2', 's1', 8888);
    expect(reorderedShelves.find((s) => s.id === 's2')?.order).toBe(0);
    expect(reorderedShelves.find((s) => s.id === 's1')?.order).toBe(1);

    const books = [
      makeBook({ id: 'b1', title: 'Book One', author: 'Author A', status: 'completed', shelves: ['s1'] }),
    ];
    const sourceShelf: Shelf = {
      id: 's1',
      name: 'Classics',
      icon: '🏛️',
      color: 'purple',
      sourceNote: 'Seen on @library_archive',
      sourceUrl: 'https://example.com/list',
      items: [
        { id: 'i1', order: 0, bookId: 'b1', createdAt: 1, updatedAt: 1 },
        { id: 'i2', order: 1, placeholderTitle: 'Letters from a Stoic', placeholderAuthor: 'Seneca', createdAt: 2, updatedAt: 2 },
      ],
    };

    const { duplicatedShelf, linkedBookIds } = duplicateCuratedShelf(sourceShelf, books, 's-copy', 7000);
    expect(duplicatedShelf.id).toBe('s-copy');
    expect(duplicatedShelf.name).toBe('Classics (Copy)');
    expect(duplicatedShelf.color).toBe('purple');
    expect(linkedBookIds).toEqual(['b1']);
    expect(duplicatedShelf.items).toHaveLength(2);
    expect(duplicatedShelf.items?.[0].id).not.toBe('i1');

    const md = exportCuratedShelfToMarkdown(sourceShelf, books);
    expect(md).toContain('# 🏛️ Classics');
    expect(md).toContain('Seen on @library_archive');
    expect(md).toContain('1 of 2 read');
    expect(md).toContain('1. [x] **Book One** — Author A');
    expect(md).toContain('2. [ ] **Letters from a Stoic** — Seneca *(Placeholder)*');

    expect(validateOptionalSourceUrl('').ok).toBe(true);
    expect(validateOptionalSourceUrl('instagram.com/p/123').url).toBe('https://instagram.com/p/123');
    expect(validateOptionalSourceUrl('javascript:alert(1)').ok).toBe(false);
  });
});

describe('two-device sync merge & backward compatibility (v1 / v2)', () => {
  it('merges concurrent additions and tombstones on the same list across two devices', () => {
    const deviceAShelf: Shelf = {
      id: 'shelf:shared',
      name: 'Weekend Reads',
      updatedAt: '2026-05-01T10:00:00.000Z',
      items: [
        { id: 'i1', order: 0, bookId: 'b1', createdAt: 1000, updatedAt: 1000 },
        { id: 'i2', order: 1, bookId: 'b2', createdAt: 1100, updatedAt: 5000, deletedAt: 5000 },
        { id: 'i3', order: 2, placeholderTitle: 'Added on Device A', createdAt: 4000, updatedAt: 4000 },
      ],
    };

    const deviceBShelf: Shelf = {
      id: 'shelf:shared',
      name: 'Weekend Reads Updated',
      updatedAt: '2026-05-01T12:00:00.000Z',
      items: [
        { id: 'i1', order: 0, bookId: 'b1', createdAt: 1000, updatedAt: 1000 },
        { id: 'i2', order: 1, bookId: 'b2', createdAt: 1100, updatedAt: 1100 },
        { id: 'i4', order: 2, placeholderTitle: 'Added on Device B', createdAt: 4500, updatedAt: 4500 },
      ],
    };

    const merged = mergeCuratedShelves([deviceAShelf], [deviceBShelf]);
    expect(merged).toHaveLength(1);
    const result = merged[0];
    expect(result.name).toBe('Weekend Reads Updated');

    const byId = new Map((result.items || []).map((it) => [it.id, it]));
    // Both Device A and Device B additions exist
    expect(byId.get('i3')?.placeholderTitle).toBe('Added on Device A');
    expect(byId.get('i4')?.placeholderTitle).toBe('Added on Device B');
    // Device A tombstone wins over older active state on Device B
    expect(byId.get('i2')?.deletedAt).toBe(5000);
  });

  it('preserves v2 list items, metadata, and unknown fields when merging with an older v1 payload', () => {
    const localV2Payload = {
      version: CURRENT_SYNC_PAYLOAD_VERSION,
      updatedAt: '2026-05-02T10:00:00.000Z',
      deviceId: 'device-a',
      books: [
        makeBook({ id: 'b1', title: 'Book One', shelves: ['shelf:list1'], updatedAt: 2000 }),
      ],
      shelves: [
        {
          id: 'shelf:list1',
          name: 'Curated V2',
          color: 'sage' as const,
          sourceNote: 'Podcast note',
          sourceUrl: 'https://example.com',
          order: 0,
          items: [
            {
              id: 'item-1',
              order: 0,
              bookId: 'b1',
              createdAt: 1000,
              updatedAt: 2000,
              customItemExt: 'keep-me',
            },
          ],
          updatedAt: '2026-05-01T10:00:00.000Z',
          customShelfExt: 42,
        } as unknown as Shelf,
      ],
      vocabWords: [],
      readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500 },
      theme: 'dark' as const,
      futureTopLevelFlag: 'preserve-me',
    } as unknown as PustakSyncPayload & Record<string, unknown>;

    const incomingV1Payload: PustakSyncPayload = {
      version: 1,
      updatedAt: '2026-05-02T11:00:00.000Z',
      deviceId: 'device-b',
      books: [
        makeBook({ id: 'b1', title: 'Book One', shelves: ['shelf:list1'], updatedAt: 2000 }),
      ],
      shelves: [
        {
          id: 'shelf:list1',
          name: 'Curated Renamed on v1 App',
          icon: '⭐',
          updatedAt: '2026-05-02T11:00:00.000Z',
          legacyExtraField: 'from-v1',
        } as unknown as Shelf,
      ],
      vocabWords: [],
      readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500 },
      theme: 'dark',
    };

    expect(isValidSyncPayload(incomingV1Payload)).toBe(true);
    expect(isValidSyncPayload(localV2Payload)).toBe(true);

    const merged = mergePustakData(localV2Payload, incomingV1Payload) as PustakSyncPayload &
      Record<string, unknown>;
    expect(merged.version).toBe(2);
    expect(merged.futureTopLevelFlag).toBe('preserve-me');

    const mergedShelf = merged.shelves.find((s) => s.id === 'shelf:list1') as Shelf &
      Record<string, unknown>;
    expect(mergedShelf.name).toBe('Curated Renamed on v1 App');
    expect(mergedShelf.color).toBe('sage');
    expect(mergedShelf.sourceNote).toBe('Podcast note');
    expect(mergedShelf.sourceUrl).toBe('https://example.com');
    expect(mergedShelf.customShelfExt).toBe(42);
    expect(mergedShelf.legacyExtraField).toBe('from-v1');
    expect(mergedShelf.items).toHaveLength(1);
    expect((mergedShelf.items?.[0] as unknown as Record<string, unknown>).customItemExt).toBe(
      'keep-me'
    );
  });

  it('deleting a list never deletes any books', () => {
    const local: PustakSyncPayload = {
      version: 2,
      updatedAt: '2026-05-01T10:00:00.000Z',
      deviceId: 'device-a',
      books: [
        makeBook({ id: 'b1', title: 'Keep Me Safe', shelves: ['shelf:del'], updatedAt: 1000 }),
      ],
      shelves: [
        { id: 'shelf:del', name: 'Temporary List', items: [{ id: 'x', order: 0, bookId: 'b1', createdAt: 1, updatedAt: 1 }], updatedAt: 1000 },
      ],
      vocabWords: [],
      readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500 },
      theme: 'dark',
    };

    const remoteDeletedShelf: PustakSyncPayload = {
      ...local,
      shelves: [
        {
          id: 'shelf:del',
          name: 'Temporary List',
          deletedAt: 5000,
          updatedAt: 5000,
        },
      ],
    };

    const merged = mergePustakData(local, remoteDeletedShelf);
    expect(merged.shelves[0].deletedAt).toBe(5000);
    expect(merged.books.find((b) => b.id === 'b1')?.deletedAt).toBeUndefined();
    expect(merged.books).toHaveLength(1);
  });

  it('mergeShelfListItems preserves local items if remote lacks items array', () => {
    const localItems = [
      { id: 'i1', order: 0, bookId: 'b1', createdAt: 100, updatedAt: 200 },
    ];
    const merged = mergeShelfListItems(localItems, undefined);
    expect(merged).toHaveLength(1);
    expect(merged?.[0].id).toBe('i1');
  });
});
