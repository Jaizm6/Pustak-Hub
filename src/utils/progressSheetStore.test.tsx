import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../types/book';
import { handleBookCardListProgressClick } from '../components/BookCardList';
import { handleBookPreviewProgressClick } from '../components/BookPreviewModal';
import { handleBookDetailPageProgressClick } from '../components/BookDetailPage';
import { handleBookDetailModalProgressClick } from '../components/BookDetailModal';
import {
  ProgressSheetErrorBoundary,
  UpdateProgressSheetContent,
} from '../components/UpdateProgressSheet';
import {
  closeProgressSheet,
  getProgressSheetState,
} from './progressSheetStore';

function makeBookWithTotal(): Book {
  return {
    id: 'book-with-total',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 412,
    pagesRead: 120,
    status: 'reading',
    startDate: '2026-01-05',
    notes: '',
    rating: 4,
    addedAt: 1_700_000_000_000,
    progressLog: [{ at: 1_700_000_100_000, from: 0, to: 120, status: 'reading' }],
  };
}

function makeBookMissingTotal(): Book {
  return {
    id: 'book-missing-total',
    title: 'Untitled Draft',
    author: 'Unknown',
    genre: 'General',
    totalPages: undefined as unknown as number,
    pagesRead: undefined as unknown as number,
    status: 'planned',
    notes: '',
    rating: 0,
    addedAt: 1_700_000_000_000,
  };
}

function makeBookNoProgressLog(): Book {
  return {
    id: 'book-no-log',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    genre: 'Philosophy',
    totalPages: 256,
    pagesRead: 40,
    status: 'reading',
    notes: '',
    rating: 0,
    addedAt: 1_700_000_000_000,
    progressLog: undefined,
  };
}

describe('UpdateProgressSheet shared store, entry points, and safety', () => {
  beforeEach(() => {
    closeProgressSheet();
  });

  const entryPoints = [
    { name: 'BookCardList', trigger: handleBookCardListProgressClick },
    { name: 'BookPreviewModal', trigger: handleBookPreviewProgressClick },
    { name: 'BookDetailPage', trigger: handleBookDetailPageProgressClick },
    { name: 'BookDetailModal', trigger: handleBookDetailModalProgressClick },
  ] as const;

  const bookCases = [
    { label: 'totalPages set', factory: makeBookWithTotal },
    { label: 'totalPages missing', factory: makeBookMissingTotal },
    { label: 'no progressLog', factory: makeBookNoProgressLog },
  ] as const;

  for (const entry of entryPoints) {
    it(`opens shared progress sheet state from ${entry.name} for all book shapes`, () => {
      for (const testCase of bookCases) {
        closeProgressSheet();
        const book = testCase.factory();
        entry.trigger(book);
        const next = getProgressSheetState();
        expect(next.isOpen, `${entry.name} (${testCase.label})`).toBe(true);
        expect(next.bookId).toBe(book.id);
        expect(next.book).toBe(book);
      }
    });
  }

  it('renders UpdateProgressSheetContent safely for totalPages set, missing, and no/malformed progressLog', () => {
    const malformed = {
      ...makeBookMissingTotal(),
      id: 'book-malformed-log',
      progressLog: 'corrupted' as unknown as Book['progressLog'],
    };

    for (const book of [
      makeBookWithTotal(),
      makeBookMissingTotal(),
      makeBookNoProgressLog(),
      malformed,
    ]) {
      const html = renderToStaticMarkup(
        <UpdateProgressSheetContent
          book={book}
          onClose={vi.fn()}
          onUpdateBook={vi.fn()}
          showToast={vi.fn()}
        />
      );
      expect(html).toContain('Update progress');
      expect(html).toContain('Save progress');
    }
  });

  it('shows visible error boundary fallback with Close button on render crash', () => {
    const boundary = new ProgressSheetErrorBoundary({
      onClose: vi.fn(),
      resetKey: 'book-1',
      children: null,
    });
    boundary.state = ProgressSheetErrorBoundary.getDerivedStateFromError();
    const html = renderToStaticMarkup(boundary.render() as React.ReactElement);
    expect(html).toContain("Couldn&#x27;t open progress sheet");
    expect(html).toContain('Close');
  });
});
