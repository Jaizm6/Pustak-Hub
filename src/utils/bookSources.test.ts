import { describe, expect, it } from 'vitest';
import type { Book, BookSource } from '../types/book';
import {
  MAX_SOURCE_TITLE_LENGTH,
  MAX_SOURCE_URL_LENGTH,
  MAX_SOURCES_PER_BOOK,
  mergeBookSources,
  migrateBookLegacyLinks,
  migrateBooksSourcesOnce,
  normalizeAndValidateSourceUrl,
  sanitizeSourceTitle,
} from './bookSources';
import { getBookExternalLinks } from './externalOpener';
import { mergeBooksSilent } from './syncMerge';
import { mergeItems } from '../sync/merge';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 412,
    pagesRead: 100,
    status: 'reading',
    notes: '',
    rating: 4,
    addedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_010_000,
    deletedAt: null,
    ...overrides,
  };
}

describe('bookSources validation, migration, and merge', () => {
  it('validates http/https only, prepends https:// to bare domains, and enforces length & count limits', () => {
    expect(normalizeAndValidateSourceUrl('t.me/mybook')).toEqual({
      ok: true,
      url: 'https://t.me/mybook',
    });
    expect(normalizeAndValidateSourceUrl('https://drive.google.com/file/d/123')).toEqual({
      ok: true,
      url: 'https://drive.google.com/file/d/123',
    });
    expect(normalizeAndValidateSourceUrl('http://example.org/read')).toEqual({
      ok: true,
      url: 'http://example.org/read',
    });
    expect(normalizeAndValidateSourceUrl('javascript:alert(1)').ok).toBe(false);
    expect(normalizeAndValidateSourceUrl('data:text/html,hi').ok).toBe(false);
    expect(normalizeAndValidateSourceUrl('file:///etc/passwd').ok).toBe(false);

    const tooLong = `https://example.com/${'a'.repeat(MAX_SOURCE_URL_LENGTH)}`;
    expect(normalizeAndValidateSourceUrl(tooLong).ok).toBe(false);

    const longTitle = 'T'.repeat(90);
    expect(sanitizeSourceTitle(longTitle).length).toBe(MAX_SOURCE_TITLE_LENGTH);

    // Open menu lists live sources first, then unmigrated legacy fields, capped at 20
    const manySources: BookSource[] = Array.from({ length: 22 }, (_, i) => ({
      id: `s-${i}`,
      title: `Source ${i}`,
      url: `https://example.com/${i}`,
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    }));
    expect(getBookExternalLinks(makeBook({ sources: manySources })).length).toBe(MAX_SOURCES_PER_BOOK);

    const mixedBook = makeBook({
      sources: [
        {
          id: 'live-1',
          title: 'My Mirror',
          url: 'https://mirror.example.com/dune',
          createdAt: 1000,
          updatedAt: 1000,
          deletedAt: null,
        },
        {
          id: 'dead-tg',
          title: 'Telegram',
          url: 'https://t.me/deleted',
          createdAt: 1000,
          updatedAt: 2000,
          deletedAt: 2000,
        },
      ],
      tgLink: 'https://t.me/deleted',
      gdriveUrl: 'https://drive.google.com/file/d/unmigrated',
    });
    const links = getBookExternalLinks(mixedBook);
    expect(links).toEqual([
      { id: 'live-1', label: 'My Mirror', url: 'https://mirror.example.com/dune' },
      { id: 'gdriveUrl', label: 'Google Drive', url: 'https://drive.google.com/file/d/unmigrated' },
    ]);
  });

  it('migrates legacy links once idempotently and leaves old fields untouched', () => {
    const legacyBook = makeBook({
      tgLink: 't.me/channel/dune',
      gdriveUrl: 'https://drive.google.com/file/d/abc',
      pdfDriveUrl: 'https://pdfdrive.com/dune.pdf',
    });

    const first = migrateBookLegacyLinks(legacyBook, 50_000);
    expect(first.migrated).toBe(true);
    expect(first.book.sources?.map((s) => ({ title: s.title, url: s.url }))).toEqual([
      { title: 'Telegram', url: 'https://t.me/channel/dune' },
      { title: 'Google Drive', url: 'https://drive.google.com/file/d/abc' },
      { title: 'PDF Drive', url: 'https://pdfdrive.com/dune.pdf' },
    ]);
    // Old fields left untouched
    expect(first.book.tgLink).toBe('t.me/channel/dune');
    expect(first.book.gdriveUrl).toBe('https://drive.google.com/file/d/abc');
    expect(first.book.pdfDriveUrl).toBe('https://pdfdrive.com/dune.pdf');

    // Second run is a no-op (skips books that already have sources)
    const second = migrateBookLegacyLinks(first.book, 60_000);
    expect(second.migrated).toBe(false);
    expect(second.book).toBe(first.book);

    // Batch helper is also idempotent
    const batch1 = migrateBooksSourcesOnce([legacyBook], 50_000);
    expect(batch1.migratedCount).toBe(1);
    const batch2 = migrateBooksSourcesOnce(batch1.books, 70_000);
    expect(batch2.migratedCount).toBe(0);
    expect(batch2.books).toBe(batch1.books);
  });

  it('merges sources when two devices add different links and keeps both', () => {
    const sourceA: BookSource = {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Telegram',
      url: 'https://t.me/deviceA',
      createdAt: 10_000,
      updatedAt: 15_000,
      deletedAt: null,
    };
    const sourceB: BookSource = {
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Google Drive',
      url: 'https://drive.google.com/deviceB',
      createdAt: 11_000,
      updatedAt: 16_000,
      deletedAt: null,
    };

    const direct = mergeBookSources([sourceA], [sourceB]);
    expect(direct?.map((s) => s.id).sort()).toEqual([sourceA.id, sourceB.id]);

    const localBook = makeBook({ updatedAt: 20_000, sources: [sourceA] });
    const remoteBook = makeBook({ updatedAt: 25_000, sources: [sourceB] });

    const { merged } = mergeBooksSilent([localBook], [remoteBook]);
    expect(merged).toHaveLength(1);
    expect(merged[0].sources?.map((s) => s.id).sort()).toEqual([sourceA.id, sourceB.id]);

    const itemMerge = mergeItems([localBook as any], [remoteBook as any], 10_000);
    const mergedItem = (itemMerge.toSaveLocal[0] ?? itemMerge.toUploadRemote[0]) as unknown as Book;
    expect(mergedItem.sources?.map((s) => s.id).sort()).toEqual([sourceA.id, sourceB.id]);
  });

  it('lets a newer delete tombstone beat an older edit when merging sources', () => {
    const sourceId = '33333333-3333-4333-8333-333333333333';
    const olderEdit: BookSource = {
      id: sourceId,
      title: 'Renamed Drive',
      url: 'https://drive.google.com/v2',
      createdAt: 10_000,
      updatedAt: 20_000,
      deletedAt: null,
    };
    const newerDelete: BookSource = {
      id: sourceId,
      title: 'Drive',
      url: 'https://drive.google.com/v1',
      createdAt: 10_000,
      updatedAt: 30_000,
      deletedAt: 30_000,
    };

    const mergedDirect = mergeBookSources([olderEdit], [newerDelete]);
    expect(mergedDirect).toHaveLength(1);
    expect(mergedDirect![0].deletedAt).toBe(30_000);

    const localBook = makeBook({ updatedAt: 22_000, sources: [olderEdit] });
    const remoteBook = makeBook({ updatedAt: 35_000, sources: [newerDelete] });
    const { merged } = mergeBooksSilent([localBook], [remoteBook]);
    expect(merged[0].sources![0].deletedAt).toBe(30_000);

    // Reverse order (local deleted, remote has older edit) still lets delete win
    const reversed = mergeBookSources([newerDelete], [olderEdit]);
    expect(reversed![0].deletedAt).toBe(30_000);
  });
});
