import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Book } from '../../types/book';
import * as apiBase from '../../utils/apiBase';
import {
  loadBookDetailSessionTab,
  resetBookDetailSessionTabForTests,
  saveBookDetailSessionTab,
} from '../../utils/bookDetailTabSession';
import {
  closeProgressSheet,
  getProgressSheetState,
} from '../../utils/progressSheetStore';
import { BookDetailPage, handleBookDetailPageProgressClick } from '../BookDetailPage';
import { AboutTabPanel } from './AboutTabPanel';
import { NotesTabPanel } from './NotesTabPanel';
import { QuotesTabPanel } from './QuotesTabPanel';
import { TrackTabPanel } from './TrackTabPanel';

function makeTestBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-detail-test-1',
    title: 'The Art of Craft',
    author: 'Ada Reader',
    genre: 'Design',
    publishedYear: 2024,
    format: 'epub',
    totalPages: 320,
    pagesRead: 96,
    status: 'reading',
    rating: 4,
    globalRating: 4.35,
    ratingSource: 'Goodreads',
    notes: '## Executive Summary\nThoughtful notes here.',
    synopsis: 'Line one of a detailed synopsis.\nLine two of the synopsis.\nLine three of the synopsis.\nLine four extends past three lines.',
    addedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    sources: [
      {
        id: 'src-live-1',
        title: 'Project Gutenberg',
        url: 'https://www.gutenberg.org/ebooks/1234',
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        deletedAt: null,
      },
      {
        id: 'src-deleted-2',
        title: 'Removed Mirror',
        url: 'https://deleted.example.com/book',
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        deletedAt: 1_700_000_050_000,
      },
    ],
    quotes: [
      {
        id: 'q-1',
        text: 'Simplicity is clarity made tactile.',
        createdAt: 1_700_000_000_000,
      },
    ],
    ...overrides,
  };
}

describe('BookDetailPage redesign', () => {
  beforeEach(() => {
    closeProgressSheet();
    resetBookDetailSessionTabForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps all four tab panels mounted with hidden toggled and remembers last tab per session', () => {
    const book = makeTestBook();
    const noop = () => {};

    // Remembered session tab defaults to track and persists changes
    expect(loadBookDetailSessionTab()).toBe('track');
    saveBookDetailSessionTab('notes');
    expect(loadBookDetailSessionTab()).toBe('notes');

    // Render with each tab active and confirm all 4 panels remain mounted in the DOM
    for (const active of ['track', 'notes', 'quotes', 'about'] as const) {
      const html = renderToStaticMarkup(
        <BookDetailPage
          book={book}
          onBack={noop}
          onUpdateBook={noop}
          onDeleteBook={noop}
          showToast={noop}
          initialTab={active}
        />
      );

      for (const panelId of ['track', 'notes', 'quotes', 'about'] as const) {
        expect(html).toContain(`data-tab-panel="${panelId}"`);
        const panelMatch = html.match(
          new RegExp(`<section[^>]*data-tab-panel="${panelId}"[^>]*>`)
        );
        expect(panelMatch).toBeTruthy();
        if (panelId === active) {
          expect(panelMatch![0]).not.toContain('hidden=""');
        } else {
          expect(panelMatch![0]).toContain('hidden=""');
        }
      }
    }

    // All four panels are memoized so tab switches do not re-render sibling panels
    expect((TrackTabPanel as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect((NotesTabPanel as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect((QuotesTabPanel as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
    expect((AboutTabPanel as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.memo'));
  });

  it('Track tab renders live book.sources and Update progress opens the global sheet store', () => {
    const book = makeTestBook();
    const noop = () => {};

    const html = renderToStaticMarkup(
      <TrackTabPanel
        book={book}
        shelves={[]}
        onStatusChange={noop}
        onToggleFavorite={noop}
        onToggleShelf={noop}
        onOpenProgress={handleBookDetailPageProgressClick}
        onAddLink={noop}
        onSetRating={noop}
        onLookupRating={noop}
        showToast={noop}
      />
    );

    // Renders live source title + domain, excludes deleted tombstone source
    expect(html).toContain('Project Gutenberg');
    expect(html).toContain('gutenberg.org');
    expect(html).not.toContain('Removed Mirror');
    expect(html).toContain('Add link');
    expect(html).toContain('Open file in reader app');
    expect(html).toContain('Update progress');
    expect(html).toContain('Page <strong class="text-[var(--text)]">96</strong> of 320');
    expect(html).toContain('30%');

    // Triggering Update progress opens the shared global progress sheet store
    expect(getProgressSheetState().isOpen).toBe(false);
    handleBookDetailPageProgressClick(book);
    expect(getProgressSheetState().isOpen).toBe(true);
    expect(getProgressSheetState().book?.id).toBe(book.id);
  });

  it('AI card shows "AI features need a server URL" with no action buttons when isAiServerUnavailable() is true', () => {
    vi.spyOn(apiBase, 'isAiServerUnavailable').mockReturnValue(true);

    const book = makeTestBook();
    const html = renderToStaticMarkup(
      <AboutTabPanel
        book={book}
        infoRows={[{ label: 'Genre', value: 'Design' }]}
        relatedBooks={{ label: '', items: [] }}
        isDetailsExpanded={false}
        onToggleDetailsExpanded={() => {}}
        onUpdateBook={() => {}}
        showToast={() => {}}
      />
    );

    const aiCardMatch = html.match(
      /<section[^>]*data-testid="book-ai-companion-card"[^>]*>([\s\S]*?)<\/section>/
    );
    expect(aiCardMatch).toBeTruthy();
    const aiCardHtml = aiCardMatch![1];

    expect(aiCardHtml).toContain('AI features need a server URL');
    expect(aiCardHtml).not.toContain('<button');
    expect(aiCardHtml).not.toContain('Summarize Key Takeaways');
  });

  it('AI companion is collapsed by default when server is available', () => {
    vi.spyOn(apiBase, 'isAiServerUnavailable').mockReturnValue(false);

    const book = makeTestBook();
    const html = renderToStaticMarkup(
      <AboutTabPanel
        book={book}
        infoRows={[]}
        relatedBooks={{ label: '', items: [] }}
        isDetailsExpanded={false}
        onToggleDetailsExpanded={() => {}}
        onUpdateBook={() => {}}
        showToast={() => {}}
      />
    );

    const aiCardMatch = html.match(
      /<section[^>]*data-testid="book-ai-companion-card"[^>]*>([\s\S]*?)<\/section>/
    );
    expect(aiCardMatch).toBeTruthy();
    const aiCardHtml = aiCardMatch![1];

    expect(aiCardHtml).toContain('aria-expanded="false"');
    expect(aiCardHtml).not.toContain('Summarize Key Takeaways');
    expect(aiCardHtml).not.toContain('AI features need a server URL');
  });
});
