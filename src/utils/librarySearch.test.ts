import { describe, it, expect } from 'vitest';
import { resolveSearchViewTransition } from './librarySearch';
import { bookMatchesQuery } from './presetCollections';
import type { Book } from '../types/book';

const sampleBook = (overrides: Partial<Book> = {}): Book => ({
  id: 'b1',
  title: 'Atomic Habits',
  author: 'James Clear',
  genre: 'Self-Help',
  series: 'Habit Mastery',
  totalPages: 320,
  pagesRead: 120,
  status: 'reading',
  notes: '',
  rating: 5,
  addedAt: 1000,
  publisher: 'Avery Publishing',
  publishedYear: 2018,
  isbn: '9780735211292',
  tags: ['productivity', 'psychology'],
  ...overrides,
});

describe('resolveSearchViewTransition', () => {
  it('switches from default shelves view to grid on search and restores shelves on clear', () => {
    const onSearch = resolveSearchViewTransition({
      currentViewMode: 'shelves',
      preSearchViewMode: null,
      hasActiveSearchOrFilter: true,
      currentFilter: 'all',
    });
    expect(onSearch).toEqual({ viewMode: 'grid', preSearchViewMode: 'shelves' });

    const onClear = resolveSearchViewTransition({
      currentViewMode: onSearch.viewMode,
      preSearchViewMode: onSearch.preSearchViewMode,
      hasActiveSearchOrFilter: false,
      currentFilter: 'all',
    });
    expect(onClear).toEqual({ viewMode: 'shelves', preSearchViewMode: null });
  });

  it('switches from hubs view to grid on search/filter and restores hubs on clear', () => {
    const onFilter = resolveSearchViewTransition({
      currentViewMode: 'hubs',
      preSearchViewMode: null,
      hasActiveSearchOrFilter: true,
      currentFilter: 'all',
    });
    expect(onFilter).toEqual({ viewMode: 'grid', preSearchViewMode: 'hubs' });

    const onClear = resolveSearchViewTransition({
      currentViewMode: onFilter.viewMode,
      preSearchViewMode: onFilter.preSearchViewMode,
      hasActiveSearchOrFilter: false,
      currentFilter: 'all',
    });
    expect(onClear).toEqual({ viewMode: 'hubs', preSearchViewMode: null });
  });

  it('preserves list mode while searching', () => {
    const duringSearch = resolveSearchViewTransition({
      currentViewMode: 'list',
      preSearchViewMode: 'shelves',
      hasActiveSearchOrFilter: true,
      currentFilter: 'all',
    });
    expect(duringSearch).toEqual({ viewMode: 'list', preSearchViewMode: 'shelves' });
  });
});

describe('bookMatchesQuery', () => {
  it('matches title, author, genre, series, isbn, publisher, year, and tags (case-insensitive)', () => {
    const book = sampleBook();
    expect(bookMatchesQuery(book, 'Atomic')).toBe(true);
    expect(bookMatchesQuery(book, 'james clear')).toBe(true);
    expect(bookMatchesQuery(book, 'self-help')).toBe(true);
    expect(bookMatchesQuery(book, 'habit mastery')).toBe(true);
    expect(bookMatchesQuery(book, '9780735211292')).toBe(true);
    expect(bookMatchesQuery(book, 'avery')).toBe(true);
    expect(bookMatchesQuery(book, '2018')).toBe(true);
    expect(bookMatchesQuery(book, 'productivity')).toBe(true);
  });

  it('supports multi-token and typo-tolerant matching and rejects non-matches', () => {
    const book = sampleBook();
    expect(bookMatchesQuery(book, 'clear atomic')).toBe(true);
    expect(bookMatchesQuery(book, 'atmoic')).toBe(true);
    expect(bookMatchesQuery(book, 'nonexistentxyz')).toBe(false);
  });
});
