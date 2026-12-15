import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../types/book';
import { AddLinkSheetContent, submitLinkSheet } from '../components/AddLinkSheet';
import {
  MAX_SOURCES_PER_BOOK,
  mergeBookSources,
  restoreBookSource,
  tombstoneBookSource,
  upsertBookSource,
} from './bookSources';
import {
  closeLinkSheet,
  getLinkSheetState,
  openAddLinkSheet,
  openEditLinkSheet,
} from './linkSheetStore';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-link-sheet-1',
    title: 'Design Patterns',
    author: 'Gamma et al.',
    genre: 'Tech',
    totalPages: 395,
    pagesRead: 40,
    status: 'reading',
    notes: '',
    rating: 0,
    addedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    sources: [],
    ...overrides,
  };
}

describe('AddLinkSheet store, validation, save, edit, delete & undo', () => {
  beforeEach(() => {
    closeLinkSheet();
  });

  it('saves a valid link (auto-prepending https:// to bare domains), writes UUID + timestamps, and closes the sheet', () => {
    const book = makeBook();
    openAddLinkSheet(book);
    expect(getLinkSheetState().isOpen).toBe(true);
    expect(getLinkSheetState().editingSource).toBeNull();

    let savedBook: Book | null = null;
    const onUpdateBook = vi.fn((updated: Book) => {
      savedBook = updated;
    });
    const showToast = vi.fn();
    const onClose = vi.fn(() => closeLinkSheet());

    const res = submitLinkSheet(
      book,
      { title: 'Gutenberg Mirror', url: 'gutenberg.org/ebooks/11' },
      onUpdateBook,
      showToast,
      onClose,
      1_700_000_123_456
    );

    expect(res).toEqual({ ok: true });
    expect(onUpdateBook).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getLinkSheetState().isOpen).toBe(false);

    expect(savedBook).not.toBeNull();
    const sources = savedBook!.sources!;
    expect(sources).toHaveLength(1);
    expect(sources[0].id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(sources[0].title).toBe('Gutenberg Mirror');
    expect(sources[0].url).toBe('https://gutenberg.org/ebooks/11');
    expect(sources[0].createdAt).toBe(1_700_000_123_456);
    expect(sources[0].updatedAt).toBe(1_700_000_123_456);
    expect(sources[0].deletedAt).toBeNull();
  });

  it('rejects javascript: URLs and renders inline error alert in AddLinkSheetContent', () => {
    const book = makeBook();
    const onUpdateBook = vi.fn();
    const showToast = vi.fn();
    const onClose = vi.fn();

    const res = submitLinkSheet(
      book,
      { title: 'Bad Link', url: 'javascript:alert(1)' },
      onUpdateBook,
      showToast,
      onClose
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toMatch(/http:\/\/ and https:\/\//i);
      const html = renderToStaticMarkup(
        <AddLinkSheetContent
          book={book}
          editingSource={null}
          onClose={onClose}
          onUpdateBook={onUpdateBook}
          showToast={showToast}
          initialTitle="Bad Link"
          initialUrl="javascript:alert(1)"
          initialError={res.error}
        />
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain('data-testid="add-link-error"');
      expect(html).toContain(res.error);
      expect(html).toContain('type="url"');
      expect(html).toContain('inputMode="url"');
    }

    expect(onUpdateBook).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('enforces MAX_SOURCES_PER_BOOK limit and supports editing an existing link in place', () => {
    const existing = Array.from({ length: MAX_SOURCES_PER_BOOK }, (_, idx) => ({
      id: `src-${idx}`,
      title: `Link ${idx}`,
      url: `https://example.com/${idx}`,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      deletedAt: null,
    }));
    const fullBook = makeBook({ sources: existing });

    const rejected = upsertBookSource(fullBook, {
      title: 'Overflow',
      url: 'https://example.com/overflow',
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error).toContain(String(MAX_SOURCES_PER_BOOK));
    }

    // Editing an existing source succeeds even at the limit and preserves id + createdAt
    openEditLinkSheet(fullBook, {
      id: 'src-0',
      title: 'Link 0',
      url: 'https://example.com/0',
    });
    expect(getLinkSheetState().editingSource?.id).toBe('src-0');

    const edited = upsertBookSource(
      fullBook,
      { id: 'src-0', title: 'Updated Link 0', url: 'https://example.com/updated-0' },
      1_700_000_050_000
    );
    expect(edited.ok).toBe(true);
    if (edited.ok) {
      expect(edited.isEdit).toBe(true);
      expect(edited.source.id).toBe('src-0');
      expect(edited.source.createdAt).toBe(1_700_000_000_000);
      expect(edited.source.updatedAt).toBe(1_700_000_050_000);
      expect(edited.source.url).toBe('https://example.com/updated-0');
    }
  });

  it('deletes (tombstones) a link and Undo restores it with a fresh updatedAt that wins sync merge', () => {
    const book = makeBook({
      sources: [
        {
          id: 'src-del-1',
          title: 'Archive',
          url: 'https://archive.org/details/book',
          createdAt: 1_700_000_000_000,
          updatedAt: 1_700_000_000_000,
          deletedAt: null,
        },
      ],
    });

    const deleteTs = 1_700_000_100_000;
    const deletedRes = tombstoneBookSource(book, 'src-del-1', undefined, deleteTs);
    expect(deletedRes).not.toBeNull();
    expect(deletedRes!.deletedSource.deletedAt).toBe(deleteTs);
    expect(deletedRes!.deletedSource.updatedAt).toBe(deleteTs);

    const undoTs = 1_700_000_102_000;
    const restoredBook = restoreBookSource(deletedRes!.book, 'src-del-1', undoTs);
    const restoredSource = restoredBook.sources!.find((s) => s.id === 'src-del-1')!;

    expect(restoredSource.deletedAt).toBeNull();
    expect(restoredSource.updatedAt).toBe(undoTs);
    expect(restoredSource.updatedAt).toBeGreaterThan(deleteTs);
    expect(restoredBook.updatedAt).toBe(undoTs);

    // Sync merge against a remote holding the tombstoned delete must keep the undone live link
    const merged = mergeBookSources(restoredBook.sources, deletedRes!.book.sources);
    expect(merged).toHaveLength(1);
    expect(merged![0].deletedAt).toBeNull();
    expect(merged![0].updatedAt).toBe(undoTs);
  });
});
