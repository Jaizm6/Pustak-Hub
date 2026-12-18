import { describe, expect, it } from 'vitest';
import type { Book, Shelf } from '../types/book';
import {
  EXCHANGE_SCHEMA_VERSION,
  applyExchangeImportToLibrary,
  buildExchangeArchiveFileMap,
  buildExchangeJsonBundle,
  parseYamlFrontMatterBlock,
  prepareExchangeImport,
  serializeNoteToMarkdown,
  serializeQuoteToMarkdown,
  serializeScopeToMarkdownDocument,
  splitMarkdownExchangeDocuments,
} from './exchangeFormat';
import {
  createZipBytesFromTextMap,
  extractExchangeFilesFromZip,
} from './exchangeZipAndShare';

function makeSampleBook(overrides: Partial<Book> & Record<string, unknown> = {}): Book {
  return {
    id: 'book-1',
    title: 'Atomic Habits: Proven Way to Build Good Habits',
    author: 'James Clear',
    genre: 'Productivity',
    totalPages: 320,
    pagesRead: 140,
    status: 'reading',
    notes: '',
    rating: 4.5,
    addedAt: Date.parse('2026-10-01T10:00:00.000Z'),
    updatedAt: '2026-12-01T12:00:00.000Z',
    coverUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD',
    hasLocalCover: true,
    fileContent: 'FULL SECRET EBOOK TEXT THAT MUST NOT BE EXPORTED',
    hasLocalText: true,
    fileUrl: 'file:///local/atomic.epub',
    fileName: 'atomic.epub',
    noteItems: [
      {
        id: 'note-1',
        title: 'Chapter 2: "Identity" & Habits: Part 1',
        text: '## Core Insight\n\nTrue behavior change is identity change.\n\n---\n\n- Keep score #habits #identity',
        tags: ['habits', 'identity'],
        page: 34,
        chapter: 'Chapter 2',
        pinned: true,
        createdAt: Date.parse('2026-12-02T08:15:30.000Z'),
        updatedAt: Date.parse('2026-12-05T09:20:00.000Z'),
        deletedAt: null,
        purgedAt: null,
      },
    ],
    quotes: [
      {
        id: 'quote-1',
        text: 'You do not rise to the level of your goals.\nYou fall to the level of your systems.',
        note: 'Focus on daily execution rather than yearly outcomes.',
        page: 27,
        createdAt: Date.parse('2026-12-03T11:00:00.000Z'),
        updatedAt: Date.parse('2026-12-03T11:05:00.000Z'),
      },
    ],
    highlights: [
      {
        id: 'quote-1',
        text: 'You do not rise to the level of your goals.\nYou fall to the level of your systems.',
        note: 'Focus on daily execution rather than yearly outcomes.',
        color: 'blue',
        page: 27,
        chapterTitle: 'Systems Quote',
        createdAt: Date.parse('2026-12-03T11:00:00.000Z'),
        updatedAt: Date.parse('2026-12-03T11:05:00.000Z'),
      },
    ],
    ...overrides,
  } as Book;
}

describe('exchangeFormat', () => {
  it('round-trips a note through Markdown YAML front matter identically', () => {
    const book = makeSampleBook();
    const note = book.noteItems![0];

    const md = serializeNoteToMarkdown(note, book);
    expect(md).toContain('type: pustak-note');
    expect(md).toContain('source: "pustak-hub"');
    expect(md).toContain('book_id: "book-1"');

    // Re-import into an empty library containing just the target book shell (with no notes/quotes)
    const cleanTargetBook = makeSampleBook({ noteItems: [], quotes: [], highlights: [] });
    const preview = prepareExchangeImport({
      markdownFiles: [{ name: 'note-1.md', content: md }],
      existingBooks: [cleanTargetBook],
    });

    expect(preview.errors).toEqual([]);
    expect(preview.counts.newNotes).toBe(1);
    expect(preview.items[0].status).toBe('new');

    const applied = applyExchangeImportToLibrary({
      existingBooks: [cleanTargetBook],
      existingShelves: [],
      preview,
    });

    const importedNote = applied.nextBooks[0].noteItems!.find((n) => n.id === note.id)!;
    expect(importedNote.id).toBe(note.id);
    expect(importedNote.title).toBe(note.title);
    expect(importedNote.text).toBe(note.text);
    expect(importedNote.page).toBe(note.page);
    expect(importedNote.chapter).toBe(note.chapter);
    expect(importedNote.pinned).toBe(true);
    expect(importedNote.tags).toEqual(['habits', 'identity']);
    expect(importedNote.createdAt).toBe(note.createdAt);
    expect(importedNote.updatedAt).toBe(note.updatedAt);
  });

  it('round-trips a multi-line quote with reflection identically', () => {
    const book = makeSampleBook();
    const h = book.highlights![0];

    const md = serializeQuoteToMarkdown(
      {
        id: h.id,
        text: h.text,
        note: h.note,
        page: h.page,
        chapterTitle: h.chapterTitle,
        color: h.color,
        createdAt: h.createdAt,
        updatedAt: h.updatedAt,
      },
      book
    );
    expect(md).toContain('type: pustak-quote');
    expect(md).toContain('> You do not rise to the level of your goals.');
    expect(md).toContain('## Reflection');

    const cleanTargetBook = makeSampleBook({ noteItems: [], quotes: [], highlights: [] });
    const preview = prepareExchangeImport({
      markdownFiles: [{ name: 'quote-1.md', content: md }],
      existingBooks: [cleanTargetBook],
    });

    expect(preview.counts.newQuotes).toBe(1);
    const applied = applyExchangeImportToLibrary({
      existingBooks: [cleanTargetBook],
      existingShelves: [],
      preview,
    });

    const importedQuote = applied.nextBooks[0].quotes![0];
    const importedHighlight = applied.nextBooks[0].highlights![0];
    expect(importedQuote.id).toBe('quote-1');
    expect(importedQuote.text).toBe(h.text);
    expect(importedQuote.note).toBe(h.note);
    expect(importedQuote.page).toBe(27);
    expect(importedQuote.createdAt).toBe(h.createdAt);
    expect(importedHighlight.color).toBe('blue');
    expect(importedHighlight.chapterTitle).toBe('Systems Quote');
  });

  it('properly escapes and unescapes YAML front matter strings containing quotes, colons, hashes, backslashes, and newlines', () => {
    const trickyTitle = `Book: "Part 1" & 'O\\'Reilly' #tag - check\\path\nSecond Line`;
    const book = makeSampleBook({
      title: `My: "Special" Book\nSubtitle`,
      author: `Author: 'Jane' "Doe"`,
      noteItems: [
        {
          id: 'note-tricky',
          title: trickyTitle,
          text: 'Body stays intact.',
          createdAt: 1700000000000,
          updatedAt: 1700000005000,
        },
      ],
    });

    const md = serializeNoteToMarkdown(book.noteItems![0], book);
    const docs = splitMarkdownExchangeDocuments(md);
    expect(docs).toHaveLength(1);
    expect(docs[0].frontMatter?.title).toBe(trickyTitle);
    expect(docs[0].frontMatter?.book_title).toBe(`My: "Special" Book\nSubtitle`);
    expect(docs[0].frontMatter?.author).toBe(`Author: 'Jane' "Doe"`);
    expect(docs[0].body).toBe('Body stays intact.');
  });

  it('parses combined multi-document Markdown exports without splitting on internal --- horizontal rules', () => {
    const book = makeSampleBook();
    const combined = serializeScopeToMarkdownDocument({
      books: [book],
      scope: { kind: 'book', bookId: book.id },
    });

    const docs = splitMarkdownExchangeDocuments(combined.content);
    expect(docs).toHaveLength(2);
    expect(docs[0].frontMatter?.type).toBe('pustak-note');
    expect(docs[0].body).toContain('---');
    expect(docs[1].frontMatter?.type).toBe('pustak-quote');
  });

  it('exports metadata-only JSON bundle (no covers, no full text) and ignores unknown fields cleanly on import', () => {
    const book = makeSampleBook({ customLocalField: 'keep-me-intact' });
    const shelf: Shelf = {
      id: 'shelf-1',
      name: 'Top Picks',
      items: [{ id: 'it-1', order: 0, bookId: 'book-1', createdAt: 1000, updatedAt: 1000 }],
    };

    const bundle = buildExchangeJsonBundle({ books: [book], shelves: [shelf] });
    expect(bundle.schemaVersion).toBe(EXCHANGE_SCHEMA_VERSION);
    expect(bundle.books).toHaveLength(1);

    const serializedBook = bundle.books[0] as unknown as Record<string, unknown>;
    expect(serializedBook.coverUrl).toBeUndefined();
    expect(serializedBook.hasLocalCover).toBeUndefined();
    expect(serializedBook.fileContent).toBeUndefined();
    expect(serializedBook.hasLocalText).toBeUndefined();
    expect(serializedBook.fileUrl).toBeUndefined();

    // Inject unknown fields + prototype pollution key into incoming bundle + YAML
    const dirtyJson = JSON.stringify({
      ...bundle,
      unknownTopLevelField: 'ignored-cleanly',
      notes: [
        {
          ...bundle.notes[0],
          id: 'note-unknown-test',
          title: 'Note With Unknown Fields',
          jivanlekhInternalScore: 99,
          __proto__: { polluted: true },
        },
      ],
      quotes: [],
      lists: [],
    });

    const mdWithUnknownFrontMatter = `---
type: pustak-note
id: "note-yaml-unknown"
title: "YAML Extra Field Test"
book_id: "book-1"
book_title: "Atomic Habits: Proven Way to Build Good Habits"
author: "James Clear"
tags:
  - focus
  - deep-work
page: 45
created: "2026-12-10T10:00:00.000Z"
updated: "2026-12-10T10:05:00.000Z"
source: "jivanlekh"
jivanlekh_mood: "energized"
unknown_object: "safe"
---

Imported from JivanLekh cleanly.`;

    const preview = prepareExchangeImport({
      jsonText: dirtyJson,
      markdownFiles: [{ name: 'from-jl.md', content: mdWithUnknownFrontMatter }],
      existingBooks: [book],
      existingShelves: [shelf],
    });

    expect(preview.errors).toEqual([]);
    expect(preview.counts.newNotes).toBe(2);

    const result = applyExchangeImportToLibrary({
      existingBooks: [book],
      existingShelves: [shelf],
      preview,
    });

    // Existing unknown local book field preserved while new notes merged cleanly
    const updatedBook = result.nextBooks[0] as Book & { customLocalField?: string };
    expect(updatedBook.customLocalField).toBe('keep-me-intact');
    expect(updatedBook.noteItems!.some((n) => n.id === 'note-unknown-test')).toBe(true);
    expect(updatedBook.noteItems!.some((n) => n.id === 'note-yaml-unknown' && n.tags?.includes('deep-work'))).toBe(true);
  });

  it('deduplicates by id first, then by normalized (book, title, created)', () => {
    const book = makeSampleBook();
    const existingNote = book.noteItems![0];
    const sameCreatedIso = new Date(existingNote.createdAt).toISOString();

    const byIdMd = serializeNoteToMarkdown(existingNote, book);
    // Different id, but same book + normalized title + created timestamp
    const bySignatureMd = serializeNoteToMarkdown(
      {
        ...existingNote,
        id: 'brand-new-id-from-jivanlekh',
      },
      book
    );
    // Distinct note at a different created timestamp
    const freshMd = serializeNoteToMarkdown(
      {
        ...existingNote,
        id: 'truly-new-id',
        title: 'Chapter 5 Reflection',
        createdAt: Date.parse('2026-12-12T10:00:00.000Z'),
        updatedAt: Date.parse('2026-12-12T10:05:00.000Z'),
      },
      book
    );

    const preview = prepareExchangeImport({
      markdownFiles: [
        { name: 'dup-id.md', content: byIdMd },
        { name: 'dup-sig.md', content: bySignatureMd },
        { name: 'fresh.md', content: freshMd },
      ],
      existingBooks: [book],
    });

    expect(preview.items[0].status).toBe('duplicate_id');
    expect(preview.items[1].status).toBe('duplicate_match');
    expect(preview.items[2].status).toBe('new');
    expect(preview.counts.duplicates).toBe(2);
    expect(preview.counts.newNotes).toBe(1);
    expect(sameCreatedIso).toBeTruthy();
  });

  it('creates and extracts ZIP bundles losslessly via fflate', async () => {
    const book = makeSampleBook();
    const shelf: Shelf = {
      id: 'shelf-1',
      name: 'Systems & Craft',
      items: [{ id: 'it-1', order: 0, bookId: book.id, createdAt: 1000, updatedAt: 1000 }],
    };

    const fileMap = buildExchangeArchiveFileMap({ books: [book], shelves: [shelf] });
    const zipBytes = await createZipBytesFromTextMap(fileMap);
    expect(zipBytes.byteLength).toBeGreaterThan(100);

    const extracted = await extractExchangeFilesFromZip(zipBytes);
    expect(extracted.jsonText).toBeTruthy();
    expect(extracted.markdownFiles.length).toBe(2);

    const parsedYaml = parseYamlFrontMatterBlock(
      extracted.markdownFiles[0].content.split('\n').slice(1, 12)
    );
    expect(parsedYaml.source).toBe('pustak-hub');
  });

  it('sanitizes script tags and handles missing-book note imports by creating a To Read book', () => {
    const md = `---
type: pustak-note
id: "external-note-1"
title: "<script>alert(1)</script>Morning Notes"
book_id: "unseen-book-99"
book_title: "Deep Work"
author: "Cal Newport"
tags: ["focus"]
page: null
created: "2026-12-11T07:00:00.000Z"
updated: "2026-12-11T07:10:00.000Z"
source: "jivanlekh"
---

Time-block every morning.<script>evil()</script>`;

    const preview = prepareExchangeImport({
      markdownFiles: [{ name: 'deep-work.md', content: md }],
      existingBooks: [],
    });

    expect(preview.counts.newNotes).toBe(1);
    expect(preview.items[0].willCreateBook).toBe(true);
    expect(preview.items[0].record.title).toBe('Morning Notes');
    expect(preview.items[0].record.text).not.toContain('<script>');

    const applied = applyExchangeImportToLibrary({
      existingBooks: [],
      existingShelves: [],
      preview,
    });

    expect(applied.createdBooks).toBe(1);
    expect(applied.nextBooks[0].title).toBe('Deep Work');
    expect(applied.nextBooks[0].status).toBe('planned');
    expect(applied.nextBooks[0].noteItems![0].text).toContain('Time-block every morning.');
  });
});
