import { describe, expect, it } from 'vitest';
import type { Book, Shelf } from '../types/book';
import {
  MAX_BULK_IMPORT_BOOKS,
  MAX_PASTE_RAW_BYTES,
  buildCuratedShelfFromImportedBooks,
  detectBatchDuplicates,
  normalizeIsbn,
  parseAndValidateAiPasteJson,
  suggestCategoryGenre,
  suggestShelfForBook,
} from './bookImportSchema';
import {
  COVER_RESIZE_SPEC,
  computeCoverResizeDimensions,
  isAllowlistedProxyCoverHost,
  sanitizeImportedBookForLibraryJson,
} from './coverImport';

const makeLibraryBook = (overrides: Partial<Book> = {}): Book => ({
  id: 'book-1',
  title: 'The Atomic Habits',
  author: 'James Clear',
  genre: 'Self-Improvement',
  totalPages: 320,
  pagesRead: 40,
  status: 'reading',
  notes: '',
  rating: 4,
  addedAt: 1_700_000_000_000,
  isbn: '9780735211292',
  ...overrides,
});

const makeCustomShelf = (overrides: Partial<Shelf> = {}): Shelf => ({
  id: 'shelf:custom_growth',
  name: 'Productivity & Habits',
  icon: '⚡',
  items: [],
  ...overrides,
});

describe('AI Paste JSON validation & sanitization', () => {
  it('parses a valid single book JSON including minimal title-only fields', () => {
    const res = parseAndValidateAiPasteJson(
      JSON.stringify({
        title: 'Meditation Notes',
      })
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.kind).toBe('single');
    expect(res.items).toHaveLength(1);
    expect(res.items[0].title).toBe('Meditation Notes');
    expect(res.items[0].author).toBe('');
  });

  it('parses a valid book array wrapped in markdown code fences', () => {
    const raw = [
      '```json',
      JSON.stringify([
        {
          title: 'Deep Work',
          author: 'Cal Newport',
          isbn: '978-1455586691',
          year: 2016,
          pages: 296,
          genre: 'Self Improvement',
          series: 'Focus',
          description: 'Rules for focused success.',
          cover_url: 'https://covers.openlibrary.org/b/isbn/9781455586691-L.jpg',
          rating: 4.5,
          suggested_shelf: 'Productivity & Habits',
        },
      ]),
      '```',
    ].join('\n');

    const res = parseAndValidateAiPasteJson(raw, {
      activeShelves: [makeCustomShelf()],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.kind).toBe('array');
    expect(res.items[0].isbn).toBe('9781455586691');
    expect(res.items[0].genre).toBe('Self-Improvement');
    expect(res.items[0].suggestedShelfId).toBe('shelf:custom_growth');
  });

  it('parses a curated list payload { list_title, source, books[] }', () => {
    const res = parseAndValidateAiPasteJson(
      JSON.stringify({
        list_title: 'Stoic Starter Pack',
        source: 'Seen on @stoicreads',
        books: [
          { title: 'Meditations', author: 'Marcus Aurelius', pages: 254, year: 180 },
          { title: 'Letters from a Stoic', author: 'Seneca', pages: 256, year: 1969 },
        ],
      })
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.kind).toBe('curated_list');
    expect(res.curatedList?.title).toBe('Stoic Starter Pack');
    expect(res.curatedList?.sourceNote).toBe('Seen on @stoicreads');
    expect(res.items).toHaveLength(2);
  });

  it('rejects malformed JSON and unknown schema keys', () => {
    const badJson = parseAndValidateAiPasteJson('{ title: "Unquoted"');
    expect(badJson.ok).toBe(false);

    const unknownKey = parseAndValidateAiPasteJson(
      JSON.stringify({ title: 'Dune', unexpected_hack_field: true })
    );
    expect(unknownKey.ok).toBe(false);
    if (!unknownKey.ok) {
      expect(unknownKey.error.toLowerCase()).toContain('unknown');
    }
  });

  it('rejects >200 books, oversized text payloads, and descriptions >600 chars', () => {
    const tooMany = Array.from({ length: MAX_BULK_IMPORT_BOOKS + 1 }, (_, idx) => ({
      title: `Book ${idx + 1}`,
    }));
    const resCount = parseAndValidateAiPasteJson(JSON.stringify(tooMany));
    expect(resCount.ok).toBe(false);

    const hugeRaw = 'a'.repeat(MAX_PASTE_RAW_BYTES + 10);
    const resBytes = parseAndValidateAiPasteJson(hugeRaw);
    expect(resBytes.ok).toBe(false);

    const longDesc = parseAndValidateAiPasteJson(
      JSON.stringify({
        title: 'Long Desc',
        description: 'x'.repeat(601),
      })
    );
    expect(longDesc.ok).toBe(false);
  });

  it('strips HTML tags and rejects javascript:, data:, and http: cover URLs', () => {
    const htmlRes = parseAndValidateAiPasteJson(
      JSON.stringify({
        title: '<b>Dune</b><script>evil()</script>',
        description: '<p>Desert <i>planet</i><img src=x onerror=alert(1)> story.</p>',
      })
    );
    expect(htmlRes.ok).toBe(true);
    if (htmlRes.ok) {
      expect(htmlRes.items[0].title).not.toContain('<b>');
      expect(htmlRes.items[0].title).not.toContain('<script>');
      expect(htmlRes.items[0].synopsis).toContain('Desert planet story.');
      expect(htmlRes.items[0].synopsis).not.toContain('<img');
    }

    for (const badCover of [
      'javascript:alert(1)',
      'data:image/png;base64,iVBORw0KGgo=',
      'http://covers.openlibrary.org/b/id/1-L.jpg',
    ]) {
      const badUrlRes = parseAndValidateAiPasteJson(
        JSON.stringify({
          title: 'Unsafe Cover',
          cover_url: badCover,
        })
      );
      expect(badUrlRes.ok).toBe(false);
    }
  });
});

describe('Deduplication, Genre & Shelf matching, and Curated List building', () => {
  it('deduplicates against library by ISBN-10/ISBN-13 and normalized title+author', () => {
    const library = [
      makeLibraryBook({ id: 'b1', title: 'Atomic Habits', author: 'James Clear', isbn: '9780735211292' }),
      makeLibraryBook({ id: 'b2', title: 'The Psychology of Money', author: 'Morgan Housel', isbn: '' }),
    ];

    const rows = detectBatchDuplicates(
      [
        {
          title: 'Atomic Habits (Slightly different subtitle)',
          author: 'J. Clear',
          isbn: '0735211299', // matching ISBN-10 core for 9780735211292
          totalPages: 320,
          genre: 'Self-Improvement',
          rating: 0,
        },
        {
          title: 'Psychology of Money',
          author: 'morgan housel',
          isbn: '',
          totalPages: 256,
          genre: 'Finance Brain',
          rating: 0,
        },
        {
          title: 'Brand New Book',
          author: 'New Author',
          isbn: '9780143127741',
          totalPages: 200,
          genre: 'Others',
          rating: 0,
        },
        {
          title: 'Brand New Book Copy',
          author: 'Someone',
          isbn: '9780143127741', // duplicate ISBN within the batch
          totalPages: 200,
          genre: 'Others',
          rating: 0,
        },
      ],
      library
    );

    expect(rows[0].duplicateKind).toBe('library_isbn');
    expect(rows[0].include).toBe(false);
    expect(rows[1].duplicateKind).toBe('library_title_author');
    expect(rows[1].include).toBe(false);
    expect(rows[2].duplicateKind).toBe('none');
    expect(rows[2].include).toBe(true);
    expect(rows[3].duplicateKind).toBe('batch_isbn');
    expect(rows[3].include).toBe(false);
  });

  it('normalizes ISBN-10 and ISBN-13 cleanly', () => {
    expect(normalizeIsbn('978-0-7352-1129-2')).toBe('9780735211292');
    expect(normalizeIsbn('0-306-40615-x')).toBe('030640615X');
    expect(normalizeIsbn('invalid')).toBe('');
  });

  it('suggests matching categories and active shelves', () => {
    const genre = suggestCategoryGenre('', ['Philosophy'], 'Stoic Mindset and Philosophy');
    expect(genre).toBe('Philosophy');

    const shelf = suggestShelfForBook('Habits list', 'Self-Improvement', [makeCustomShelf()]);
    expect(shelf?.id).toBe('shelf:custom_growth');
  });

  it('creates a curated Shelf linking imported books and existing duplicate books', () => {
    const imported = [makeLibraryBook({ id: 'new-1', title: 'New Book' })];
    const { shelf, linkedBookIds } = buildCuratedShelfFromImportedBooks({
      shelfId: 'shelf:custom_ai_1',
      listTitle: 'AI Gems',
      sourceNote: 'From Gemini',
      importedBooks: imported,
      duplicateBookIds: ['existing-1'],
      now: 123456,
    });

    expect(shelf.id).toBe('shelf:custom_ai_1');
    expect(shelf.name).toBe('AI Gems');
    expect(shelf.sourceNote).toBe('From Gemini');
    expect(linkedBookIds).toEqual(['new-1', 'existing-1']);
    expect(shelf.items?.map((i) => i.bookId)).toEqual(['new-1', 'existing-1']);
  });
});

describe('Cover resize spec, proxy allowlist, and JSON safety guards', () => {
  it('enforces 200x300 max dimensions, 0.7 quality, and <=20KB byte target', () => {
    expect(COVER_RESIZE_SPEC.maxWidth).toBe(200);
    expect(COVER_RESIZE_SPEC.maxHeight).toBe(300);
    expect(COVER_RESIZE_SPEC.quality).toBe(0.7);
    expect(COVER_RESIZE_SPEC.maxBytes).toBe(20 * 1024);

    const landscape = computeCoverResizeDimensions(800, 400);
    expect(landscape.width).toBeLessThanOrEqual(200);
    expect(landscape.height).toBeLessThanOrEqual(300);
    expect(landscape).toEqual({ width: 200, height: 100 });

    const tallPortrait = computeCoverResizeDimensions(600, 1200);
    expect(tallPortrait.width).toBeLessThanOrEqual(200);
    expect(tallPortrait.height).toBeLessThanOrEqual(300);
    expect(tallPortrait).toEqual({ width: 150, height: 300 });

    const small = computeCoverResizeDimensions(120, 180);
    expect(small).toEqual({ width: 120, height: 180 });
  });

  it('strictly allowlists only Open Library & Google Books HTTPS cover URLs', () => {
    expect(isAllowlistedProxyCoverHost('https://covers.openlibrary.org/b/id/123-L.jpg')).toBe(true);
    expect(isAllowlistedProxyCoverHost('https://books.google.com/books/content?id=abc&img=1')).toBe(true);
    expect(isAllowlistedProxyCoverHost('http://books.google.com/books/content?id=abc')).toBe(false);
    expect(isAllowlistedProxyCoverHost('https://evil.example.com/cover.jpg')).toBe(false);
    expect(isAllowlistedProxyCoverHost('https://127.0.0.1/cover.jpg')).toBe(false);
  });

  it('never leaves data: URLs inside library JSON book objects', () => {
    const dirty = makeLibraryBook({
      coverUrl: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
      hasLocalCover: true,
    });
    const clean = sanitizeImportedBookForLibraryJson(dirty);
    expect(clean.coverUrl).toBeNull();
    expect(clean.hasLocalCover).toBe(true);
  });
});
