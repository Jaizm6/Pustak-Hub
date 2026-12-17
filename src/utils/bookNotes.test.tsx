import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Book, BookNote, Shelf } from '../types/book';
import {
  NOTE_TEMPLATES,
  buildUnifiedVaultItems,
  computeBookBacklinks,
  countMarkdownWords,
  extractNoteTags,
  extractWikiLinks,
  filterUnifiedVaultItems,
  getLegacyNoteIdForBook,
  getNoteTemplate,
  mergeBookNoteItems,
  migrateBookLegacyNotes,
  migrateBooksNotesOnce,
  resolveWikiLinkBook,
} from './bookNotes';
import { renderMarkdownToSafeHtml } from './markdownRenderer';
import { mergeBooksSilent } from './syncMerge';
import {
  getLatestSafetySnapshot,
  loadBooks,
  migrateBookNotesStorageOnce,
  resetLibraryStorageForTests,
} from './storage';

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

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    author: 'Author Name',
    genre: 'Non-Fiction',
    totalPages: 300,
    pagesRead: 60,
    status: 'reading',
    notes: '',
    rating: 4,
    format: 'epub',
    addedAt: 1700000000000,
    updatedAt: 1700000000000,
    deletedAt: null,
    ...overrides,
  };
}

describe('Part 3: Markdown Notes, Migration, Wikilinks, Sanitization, Sync & Unified Filters', () => {
  beforeEach(() => {
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    (globalThis as unknown as { localStorage: Storage }).localStorage = createMemoryStorage();
    resetLibraryStorageForTests();
  });

  afterEach(() => {
    resetLibraryStorageForTests();
  });

  it('migrates non-empty legacy Book.notes into "Imported notes" once without touching Book.notes', async () => {
    const legacyBook = makeBook({
      id: 'b-legacy',
      title: 'Deep Work',
      notes: 'Focus blocks matter. #productivity [[Atomic Habits]]',
    });
    const boilerplateBook = makeBook({
      id: 'b-seed',
      title: 'Seeded Book',
      notes: 'Imported from Notion Library',
    });

    const first = migrateBooksNotesOnce([legacyBook, boilerplateBook], 1700001000000);
    expect(first.migratedCount).toBe(1);

    const migratedLegacy = first.books[0];
    // Original Book.notes must stay completely untouched
    expect(migratedLegacy.notes).toBe('Focus blocks matter. #productivity [[Atomic Habits]]');
    expect(migratedLegacy.noteItems).toHaveLength(1);
    expect(migratedLegacy.noteItems![0].id).toBe(getLegacyNoteIdForBook('b-legacy'));
    expect(migratedLegacy.noteItems![0].title).toBe('Imported notes');
    expect(migratedLegacy.noteItems![0].tags).toContain('productivity');

    // Boilerplate seed notes must not clutter noteItems
    expect(first.books[1].noteItems).toBeUndefined();

    // Idempotent second run
    const second = migrateBooksNotesOnce(first.books, 1700002000000);
    expect(second.migratedCount).toBe(0);

    // Tombstoned imported note must never be re-created
    const tombstoned: Book = {
      ...migratedLegacy,
      noteItems: [
        {
          ...migratedLegacy.noteItems![0],
          deletedAt: 1700003000000,
          updatedAt: 1700003000000,
        },
      ],
    };
    const third = migrateBookLegacyNotes(tombstoned, 1700004000000);
    expect(third.migrated).toBe(false);
    expect(third.book.noteItems).toHaveLength(1);
    expect(third.book.noteItems![0].deletedAt).toBe(1700003000000);

    // Full storage migration: safety snapshot + copy + read-back + one-time flag
    localStorage.setItem('pustak_books_v7', JSON.stringify([legacyBook, boilerplateBook]));
    const storageResult = await migrateBookNotesStorageOnce();
    expect(storageResult.status).toBe('migrated');
    expect(storageResult.migratedBooks).toBe(1);

    const snap = await getLatestSafetySnapshot();
    expect(snap).not.toBeNull();
    expect(snap?.reason).toBe('book_notes_migration');

    const persisted = loadBooks();
    expect(persisted.find((b) => b.id === 'b-legacy')?.notes).toBe(legacyBook.notes);
    expect(persisted.find((b) => b.id === 'b-legacy')?.noteItems?.[0].title).toBe('Imported notes');

    const repeat = await migrateBookNotesStorageOnce();
    expect(repeat.status).toBe('already_migrated');
  });

  it('provides all 7 reading note templates', () => {
    expect(NOTE_TEMPLATES).toHaveLength(7);
    const ids = NOTE_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual([
      'chapter-notes',
      'key-ideas',
      'action-items',
      'review',
      'quote-reflection',
      'one-page-summary',
      'questions',
    ]);
    expect(getNoteTemplate('blank')).toBeNull();
    expect(getNoteTemplate('review')?.body).toContain('Pros');
    expect(countMarkdownWords('## Title\nHello **world** from [[Deep Work]]')).toBe(6);
  });

  it('extracts #tags and [[Book title]] wikilinks cleanly and computes backlinks', () => {
    const md = [
      '# Chapter 1 Heading',
      'Building better systems #habits #systems-thinking',
      'Compare with [[Atomic Habits]] and [[Deep Work: Rules for Focused Success|Deep Work]].',
      'Mention [[Unpublished Future Book]] too.',
      '```ts',
      'const ignored = "#not-a-tag [[Ignored Book]]";',
      '```',
    ].join('\n');

    expect(extractNoteTags(md)).toEqual(['habits', 'systems-thinking']);
    const links = extractWikiLinks(md);
    expect(links.map((l) => l.target)).toEqual([
      'Atomic Habits',
      'Deep Work: Rules for Focused Success',
      'Unpublished Future Book',
    ]);

    const atomic = makeBook({ id: 'atomic', title: 'Atomic Habits', author: 'James Clear' });
    const deepWork = makeBook({
      id: 'deep',
      title: 'Deep Work: Rules for Focused Success',
      author: 'Cal Newport',
    });
    const mindset = makeBook({
      id: 'mindset',
      title: 'Mindset',
      noteItems: [
        {
          id: 'n1',
          title: 'Connections',
          text: md,
          createdAt: 1700001000000,
          updatedAt: 1700002000000,
        },
      ],
    });

    const allBooks = [atomic, deepWork, mindset];
    expect(resolveWikiLinkBook('Atomic Habits', allBooks)?.id).toBe('atomic');
    expect(resolveWikiLinkBook('Deep Work', allBooks)?.id).toBe('deep');
    expect(resolveWikiLinkBook('Unpublished Future Book', allBooks)).toBeNull();

    const backlinks = computeBookBacklinks(atomic, allBooks);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].sourceBookId).toBe('mindset');
    expect(backlinks[0].noteId).toBe('n1');
  });

  it('sanitizes dangerous HTML and scripts while rendering markdown features and wikilinks safely', () => {
    const atomic = makeBook({ id: 'atomic', title: 'Atomic Habits' });
    const dirtyMd = [
      '## Key Idea',
      '- [x] Done item',
      '- Regular bullet with **bold** and *italic*',
      '',
      '| Col A | Col B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      'Links: [Safe](https://example.com/notes?a=1) and [Evil](javascript:alert(1)) and [Data](data:text/html,xss)',
      'Cross-ref: [[Atomic Habits]] and [[Missing Book]] #strategy',
      '<script>window.__pwned = true;</script>',
      '<img src="x" onerror="alert(2)" />',
      '<iframe src="https://evil.example"></iframe>',
      '<a href="https://example.org" onclick="alert(3)">Clickable</a>',
    ].join('\n');

    const html = renderMarkdownToSafeHtml(dirtyMd, {
      resolveBook: (target) => resolveWikiLinkBook(target, [atomic]),
    });

    expect(html).toContain('<h2>Key Idea</h2>');
    expect(html).toContain('<table');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('disabled');
    expect(html).toContain('href="https://example.com/notes?a=1"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('data-wikilink="Atomic Habits"');
    expect(html).toContain('data-wikilink-resolved="true"');
    expect(html).toContain('data-wikilink="Missing Book"');
    expect(html).toContain('data-wikilink-resolved="false"');
    expect(html).toContain('data-note-tag="strategy"');

    // Security assertions: no scripts, iframes, images, event handlers, or javascript:/data: hrefs
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('<iframe');
    expect(html.toLowerCase()).not.toContain('<img');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('onclick');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('data:text/html');
  });

  it('merges noteItems per id with tombstones, conflict copies, and unknown field preservation', () => {
    const syncTime = 1700001000000;

    type CustomNote = BookNote & { customMeta?: { device: string } };
    const localNotes: CustomNote[] = [
      {
        id: 'n-shared',
        title: 'Chapter 2',
        text: 'Local edited earlier after sync',
        createdAt: 1700000000000,
        updatedAt: syncTime + 5000,
        customMeta: { device: 'phone' },
      },
      {
        id: 'n-deleted',
        title: 'Old note',
        text: 'Removed locally',
        createdAt: 1700000000000,
        updatedAt: syncTime + 9000,
        deletedAt: syncTime + 9000,
      },
      {
        id: 'n-local-only',
        title: 'Phone draft',
        text: 'Only on local',
        createdAt: syncTime + 2000,
        updatedAt: syncTime + 2000,
      },
    ];

    const remoteNotes: CustomNote[] = [
      {
        id: 'n-shared',
        title: 'Chapter 2',
        text: 'Remote edited later after sync',
        createdAt: 1700000000000,
        updatedAt: syncTime + 15000,
        customMeta: { device: 'desktop' },
      },
      {
        id: 'n-deleted',
        title: 'Old note',
        text: 'Still active remotely before delete',
        createdAt: 1700000000000,
        updatedAt: syncTime + 1000,
      },
      {
        id: 'n-remote-only',
        title: 'Desktop idea',
        text: 'Only on remote',
        createdAt: syncTime + 3000,
        updatedAt: syncTime + 3000,
      },
    ];

    const merged = mergeBookNoteItems(localNotes, remoteNotes, syncTime)!;
    const byId = new Map(merged.map((n) => [n.id, n as CustomNote]));

    // Separate notes preserved
    expect(byId.get('n-local-only')?.text).toBe('Only on local');
    expect(byId.get('n-remote-only')?.text).toBe('Only on remote');

    // Tombstone wins over older edit
    expect(byId.get('n-deleted')?.deletedAt).toBe(syncTime + 9000);

    // Newer remote edit stays main note, loser saved as (conflict) preserving unknown fields
    const main = byId.get('n-shared')!;
    expect(main.text).toBe('Remote edited later after sync');
    expect(main.customMeta?.device).toBe('desktop');

    const conflictCopy = merged.find((n) => n.conflictOf === 'n-shared') as CustomNote | undefined;
    expect(conflictCopy).toBeDefined();
    expect(conflictCopy?.title).toBe('Chapter 2 (conflict)');
    expect(conflictCopy?.text).toBe('Local edited earlier after sync');
    expect(conflictCopy?.customMeta?.device).toBe('phone');

    // Also verify mergeBooksSilent preserves unknown book & note fields from sync payloads
    const localBook = makeBook({
      id: 'b1',
      title: 'Book One',
      noteItems: localNotes,
      updatedAt: syncTime + 5000,
    });
    const remoteBook = {
      ...makeBook({
        id: 'b1',
        title: 'Book One',
        noteItems: remoteNotes,
        updatedAt: syncTime + 15000,
      }),
      legacyExtraField: 'keep-me',
    } as Book & { legacyExtraField?: string };

    const { merged: mergedBooks } = mergeBooksSilent([localBook], [remoteBook]);
    expect(mergedBooks).toHaveLength(1);
    expect((mergedBooks[0] as Book & { legacyExtraField?: string }).legacyExtraField).toBe('keep-me');
    expect(mergedBooks[0].noteItems?.some((n) => n.conflictOf === 'n-shared')).toBe(true);
  });

  it('filters All Notes & Quotes across all 7 dimensions: book, author, shelf, list, tag, date, search', () => {
    const now = 1700000000000;
    const dayMs = 24 * 60 * 60 * 1000;

    const shelves: Shelf[] = [
      { id: 'shelf-focus', name: 'Focus Shelf', createdAt: now },
      { id: 'smart-quick', name: 'Quick Reads', isSmart: true, rule: 'quick', createdAt: now },
    ];

    const b1 = makeBook({
      id: 'b1',
      title: 'Deep Work',
      author: 'Cal Newport',
      status: 'reading',
      isFavorite: true,
      totalPages: 210,
      shelves: ['shelf-focus'],
      noteItems: [
        {
          id: 'n1',
          title: 'Time Blocking',
          text: 'Schedule every minute intentionally. #focus #productivity',
          createdAt: now - 2 * dayMs,
          updatedAt: now - 2 * dayMs,
          pinned: true,
        },
      ],
      highlights: [
        {
          id: 'h1',
          text: 'Clarity about what matters provides clarity about what does not.',
          color: 'yellow',
          createdAt: now - 10 * dayMs,
          updatedAt: now - 10 * dayMs,
        },
      ],
    });

    const b2 = makeBook({
      id: 'b2',
      title: 'Meditations',
      author: 'Marcus Aurelius',
      status: 'completed',
      totalPages: 420,
      shelves: ['shelf-philosophy'],
      noteItems: [
        {
          id: 'n2',
          title: 'Morning Reflection',
          text: 'Obstacle becomes the way. #stoicism',
          createdAt: now - 45 * dayMs,
          updatedAt: now - 45 * dayMs,
        },
      ],
    });

    const allItems = buildUnifiedVaultItems([b1, b2]);
    expect(allItems).toHaveLength(3);

    // 1. EntryType + Search
    expect(
      filterUnifiedVaultItems(allItems, { entryType: 'note', searchQuery: 'intentionally' }, shelves).map(
        (i) => i.id
      )
    ).toEqual(['n1']);

    // 2. Book filter
    expect(filterUnifiedVaultItems(allItems, { bookId: 'b2' }, shelves).map((i) => i.id)).toEqual(['n2']);

    // 3. Author filter
    expect(
      filterUnifiedVaultItems(allItems, { author: 'Cal Newport' }, shelves).map((i) => i.id)
    ).toEqual(['n1', 'h1']);

    // 4. Shelf filter
    expect(
      filterUnifiedVaultItems(allItems, { shelfId: 'shelf-focus' }, shelves).map((i) => i.id)
    ).toEqual(['n1', 'h1']);

    // 5. List filter (favorites & smart list)
    expect(
      filterUnifiedVaultItems(allItems, { listId: 'smart:smart-quick' }, shelves).map((i) => i.id)
    ).toEqual(['n1', 'h1']);
    expect(
      filterUnifiedVaultItems(allItems, { listId: 'status:completed' }, shelves).map((i) => i.id)
    ).toEqual(['n2']);

    // 6. Tag filter
    expect(
      filterUnifiedVaultItems(allItems, { tag: 'stoicism' }, shelves).map((i) => i.id)
    ).toEqual(['n2']);

    // 7. Date range filter
    expect(
      filterUnifiedVaultItems(allItems, { dateRange: '7d', nowMs: now }, shelves).map((i) => i.id)
    ).toEqual(['n1']);
  });
});
