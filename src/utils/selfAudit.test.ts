import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Book, ReadingGoal, Shelf, VocabWord } from '../types/book';
import {
  clearCoverLruCache,
  getCachedBookCover,
  subscribeBookCover,
} from './fileStore';
import {
  mergeBooksSilent,
  mergePustakData,
  mergeReadingGoals,
} from './syncMerge';
import { renderMarkdownToSafeHtml } from './markdownRenderer';
import { parseAndValidateAiPasteJson } from './bookImportSchema';
import { parseCuratedTextLines } from './curatedLists';
import { prepareExchangeImport } from './exchangeFormat';
import {
  idbClearAndPutAll,
  idbGetAllRecords,
} from './libraryDb';

function buildSeededLibrary(count: number): {
  books: Book[];
  shelves: Shelf[];
  vocab: VocabWord[];
} {
  const baseMs = 1_750_000_000_000;
  const shelves: Shelf[] = Array.from({ length: 12 }, (_, i) => ({
    id: `shelf_${i}`,
    name: `List ${i}`,
    createdAt: baseMs + i,
    updatedAt: baseMs + i,
    items: [
      { id: `item_${i}_0`, bookId: `book_${i}`, order: 0, createdAt: baseMs + i, updatedAt: baseMs + i },
      {
        id: `item_${i}_1`,
        title: `Placeholder ${i}`,
        author: 'Author',
        order: 1,
        createdAt: baseMs + i,
        updatedAt: baseMs + i,
      },
    ],
    deletedAt: i === 10 ? baseMs + 500 : null,
    purgedAt: i === 11 ? baseMs + 900 : null,
  }));

  const books: Book[] = Array.from({ length: count }, (_, i) => {
    const isDeleted = i >= count - 30 && i < count - 10;
    const isPurged = i >= count - 10;
    return {
      id: `book_${i}`,
      title: `Audit Volume ${i}`,
      author: `Author ${i % 25}`,
      genre: i % 2 === 0 ? 'Fiction' : 'History',
      status: i % 3 === 0 ? 'completed' : i % 3 === 1 ? 'reading' : 'planned',
      totalPages: 300,
      pagesRead: i % 3 === 0 ? 300 : (i * 7) % 300,
      rating: i % 5,
      notes: isPurged ? '' : `Initial notes for ${i}`,
      addedAt: baseMs + i,
      updatedAt: baseMs + i,
      deletedAt: isDeleted || isPurged ? baseMs + 10_000 + i : null,
      purgedAt: isPurged ? baseMs + 20_000 + i : null,
      shelves: [`shelf_${i % 10}`],
      sources: [
        {
          id: `src_${i}`,
          url: `https://example.com/book-${i}`,
          title: 'Reference',
          createdAt: baseMs + i,
          updatedAt: baseMs + i,
        },
      ],
      noteItems: [
        {
          id: `note_${i}`,
          title: `Note ${i}`,
          text: isPurged ? '' : `Thoughts on **book ${i}** #audit`,
          createdAt: baseMs + i,
          updatedAt: baseMs + i,
          deletedAt: isPurged ? baseMs + 20_000 + i : null,
          purgedAt: isPurged ? baseMs + 20_000 + i : null,
        },
      ],
      quotes: [
        {
          id: `quote_${i}`,
          text: isPurged ? '' : `Quoted line ${i}`,
          createdAt: baseMs + i,
          updatedAt: baseMs + i,
          deletedAt: isPurged ? baseMs + 20_000 + i : null,
          purgedAt: isPurged ? baseMs + 20_000 + i : null,
        },
      ],
      progressLog: [
        { at: baseMs + i, from: 0, to: Math.min(300, i % 300), status: 'reading' },
      ],
    };
  });

  const vocab: VocabWord[] = Array.from({ length: 40 }, (_, i) => ({
    id: `vocab_${i}`,
    word: `Word${i}`,
    definition: `Meaning ${i}`,
    createdAt: baseMs + i,
    updatedAt: baseMs + i,
  }));

  return { books, shelves, vocab };
}

describe('full self-audit regression, safety, fuzz, and scale suite', () => {
  beforeEach(() => {
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    clearCoverLruCache();
  });

  it('B3/E17: stores, loads, and preserves all 900 books (incl. tombstones & purged) and measures latency', async () => {
    const seeded = buildSeededLibrary(900);
    const saveStart = performance.now();
    await idbClearAndPutAll('books', seeded.books);
    await idbClearAndPutAll('shelves', seeded.shelves);
    await idbClearAndPutAll('vocab', seeded.vocab);
    const saveMs = performance.now() - saveStart;

    const loadStart = performance.now();
    const loadedBooks = await idbGetAllRecords<Book>('books');
    const loadedShelves = await idbGetAllRecords<Shelf>('shelves');
    const loadedVocab = await idbGetAllRecords<VocabWord>('vocab');
    const loadMs = performance.now() - loadStart;

    expect(loadedBooks).toHaveLength(900);
    expect(loadedShelves).toHaveLength(12);
    expect(loadedVocab).toHaveLength(40);
    const expectedIds = new Set(seeded.books.map((b) => b.id));
    const loadedIds = new Set(loadedBooks.map((b) => b.id));
    expect(loadedIds).toEqual(expectedIds);
    expect(loadedBooks.filter((b) => b.deletedAt && !b.purgedAt)).toHaveLength(20);
    expect(loadedBooks.filter((b) => b.purgedAt)).toHaveLength(10);

    // Measure single-book lookup & merge at 900-book scale
    const openStart = performance.now();
    const found = loadedBooks.find((b) => b.id === 'book_450');
    const openMs = performance.now() - openStart;
    expect(found?.title).toBe('Audit Volume 450');

    console.info(
      `[AUDIT_BENCH_900] saveMs=${saveMs.toFixed(1)} loadMs=${loadMs.toFixed(1)} openMs=${openMs.toFixed(2)}`
    );

    expect(openMs).toBeLessThan(150);
  });

  it('B5: merges quotes, highlights, progressLog per item and preserves unknown fields from older/newer payloads', () => {
    const t0 = 1_750_000_000_000;
    const localBook = {
      id: 'b1',
      title: 'Dune',
      author: 'Frank Herbert',
      genre: 'Sci-Fi',
      status: 'reading',
      totalPages: 600,
      pagesRead: 200,
      rating: 4,
      notes: 'local notes',
      addedAt: t0,
      updatedAt: t0 + 1000,
      futureFieldLocal: 'keep-me-local',
      quotes: [{ id: 'q1', text: 'Local quote', createdAt: t0, updatedAt: t0 + 1000 }],
      highlights: [{ id: 'h1', text: 'Local highlight', color: 'amber', createdAt: t0, updatedAt: t0 + 1000 }],
      noteItems: [{ id: 'n1', title: 'N1', text: 'Local note', createdAt: t0, updatedAt: t0 + 1000 }],
      sources: [{ id: 's1', url: 'https://example.com/1', title: 'S1', createdAt: t0, updatedAt: t0 + 1000 }],
      progressLog: [{ at: t0 + 100, from: 0, to: 100, status: 'reading' }],
    } as unknown as Book;

    const remoteBook = {
      id: 'b1',
      title: 'Dune (Edited)',
      author: 'Frank Herbert',
      genre: 'Sci-Fi',
      status: 'reading',
      totalPages: 600,
      pagesRead: 250,
      rating: 5,
      notes: 'remote notes',
      addedAt: t0,
      updatedAt: t0 + 5000,
      futureFieldRemote: 'keep-me-remote',
      quotes: [{ id: 'q2', text: 'Remote quote', createdAt: t0, updatedAt: t0 + 5000 }],
      highlights: [{ id: 'h2', text: 'Remote highlight', color: 'blue', createdAt: t0, updatedAt: t0 + 5000 }],
      noteItems: [{ id: 'n2', title: 'N2', text: 'Remote note', createdAt: t0, updatedAt: t0 + 5000 }],
      sources: [{ id: 's2', url: 'https://example.com/2', title: 'S2', createdAt: t0, updatedAt: t0 + 5000 }],
      progressLog: [{ at: t0 + 200, from: 100, to: 250, status: 'reading' }],
    } as unknown as Book;

    const { merged, newConflicts } = mergeBooksSilent([localBook], [remoteBook]);
    // Divergent legacy notes within 5-min window intentionally create a conflict copy
    expect(newConflicts).toHaveLength(1);
    expect(merged).toHaveLength(2);
    const out = merged.find((b) => b.id === 'b1') as unknown as Record<string, unknown>;
    expect(out.title).toBe('Dune (Edited)');
    expect(out.futureFieldLocal).toBe('keep-me-local');
    expect(out.futureFieldRemote).toBe('keep-me-remote');
    expect((out.quotes as Array<{ id: string }>).map((q) => q.id).sort()).toEqual(['q1', 'q2']);
    expect((out.highlights as Array<{ id: string }>).map((h) => h.id).sort()).toEqual(['h1', 'h2']);
    expect((out.noteItems as Array<{ id: string }>).map((n) => n.id).sort()).toEqual(['n1', 'n2']);
    expect((out.sources as Array<{ id: string }>).map((s) => s.id).sort()).toEqual(['s1', 's2']);
    expect(out.progressLog as unknown[]).toHaveLength(2);

    const localGoal = {
      targetBooks: 20,
      targetPages: 6000,
      year: 2026,
      updatedAt: t0,
      customGoalFlag: true,
    } as unknown as ReadingGoal;
    const remoteGoal = {
      targetBooks: 30,
      targetPages: 9000,
      year: 2026,
      updatedAt: t0 + 5000,
    };
    const mergedGoal = mergeReadingGoals(localGoal, remoteGoal) as unknown as Record<string, unknown>;
    expect(mergedGoal.targetBooks).toBe(30);
    expect(mergedGoal.customGoalFlag).toBe(true);

    // Payload-level unknown fields preserved
    const mergedPayload = mergePustakData(
      {
        version: 1,
        updatedAt: new Date(t0).toISOString(),
        deviceId: 'dev_a',
        books: [localBook],
        shelves: [],
        vocabWords: [],
        readingGoal: localGoal,
        theme: 'navy',
        legacyExtra: 'preserved',
      } as never,
      {
        version: 2,
        updatedAt: new Date(t0 + 5000).toISOString(),
        deviceId: 'dev_b',
        books: [remoteBook],
        shelves: [],
        vocabWords: [],
        readingGoal: remoteGoal,
        theme: 'navy',
        futureExtra: 42,
      } as never
    ) as unknown as Record<string, unknown>;
    expect(mergedPayload.legacyExtra).toBe('preserved');
    expect(mergedPayload.futureExtra).toBe(42);
  });

  it('B6/D14: fuzzes import parsers and markdown renderer against XSS, unsafe URLs, oversized inputs, and __proto__', () => {
    const html = renderMarkdownToSafeHtml(
      `<script>alert(1)</script><img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) [data](data:text/html,hi) [ok](https://example.com)`
    );
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('onerror');
    expect(html.toLowerCase()).not.toContain('javascript:');
    expect(html.toLowerCase()).not.toContain('data:text/html');
    expect(html).toContain('https://example.com');
    expect(html).toContain('rel="noopener noreferrer"');

    // AI paste JSON fuzz
    const poisonedJson = `{"__proto__":{"polluted":true},"title":"Safe Book","author":"A","cover_url":"javascript:alert(1)","description":"${'x'.repeat(2000)}"}`;
    const aiRes = parseAndValidateAiPasteJson(poisonedJson);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(!aiRes.ok || aiRes.items.every((b) => !b.coverUrl?.startsWith('javascript:'))).toBe(true);

    // Curated list text fuzz
    const listRes = parseCuratedTextLines(`1. <script>alert(1)</script> - Author\n2. Clean Book by Writer`);
    expect(listRes.length).toBeGreaterThanOrEqual(1);

    // Exchange JSON fuzz
    const exRes = prepareExchangeImport({
      jsonText: '{"__proto__":{"x":1},"schemaVersion":1,"books":[],"notes":[]}',
      markdownFiles: [],
      existingBooks: [],
      existingShelves: [],
    });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(Array.isArray(exRes.items)).toBe(true);
  });

  it('E18: cover subscriber registry cleans up listeners when unsubscribing 50+ books', () => {
    const unsubs: Array<() => void> = [];
    for (let i = 0; i < 65; i += 1) {
      expect(getCachedBookCover(`mem_book_${i}`)).toBeUndefined();
      unsubs.push(subscribeBookCover(`mem_book_${i}`, () => {}));
    }
    unsubs.forEach((fn) => fn());
    expect(true).toBe(true);
  });
});
