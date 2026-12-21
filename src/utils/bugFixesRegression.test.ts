import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { Sidebar } from '../components/Sidebar';
import { shouldDrawerCaptureMove } from '../components/Drawer';
import { StackedDeckCard } from '../components/StackedDeckCard';
import { TabPageSkeleton } from '../components/TabPageSkeleton';
import { resolveSynchronousLibraryNav } from './bottomTabNav';
import { MOTION_DURATION } from './motion';
import type { Book, Shelf } from '../types/book';

function makeBook(id: string, title: string, status: Book['status'] = 'reading'): Book {
  return {
    id,
    title,
    author: 'Author',
    genre: 'Fiction',
    totalPages: 300,
    pagesRead: status === 'completed' ? 300 : 120,
    status,
    rating: 4,
    notes: '',
    addedAt: 1000,
    isFavorite: status === 'completed',
  };
}

describe('BUG 1: Side panel single-scroll & strict swipe angle gates', () => {
  it('renders 25 curated lists plus Reading & Favorites cards inside one block-flow scroll container', () => {
    const shelves25: Shelf[] = Array.from({ length: 25 }, (_, i) => ({
      id: `s_${i + 1}`,
      name: `Curated List ${i + 1}`,
      icon: '📚',
      createdAt: 1000 + i,
    }));
    const readingBooks = [makeBook('r1', 'Reading One', 'reading')];
    const favoriteBooks = [makeBook('f1', 'Favorite One', 'completed')];

    const html = renderToStaticMarkup(
      React.createElement(Sidebar, {
        currentFilter: 'all',
        onFilterChange: () => {},
        counts: { all: 50, reading: 1, planned: 10, completed: 39, paused: 0, favorites: 1 },
        genres: { Fiction: 50 },
        readingGoal: { year: 2026, targetBooks: 20, targetPages: 5000 },
        shelves: shelves25,
        readingBooks,
        favoriteBooks,
        onOpenAddModal: () => {},
        onOpenGoalModal: () => {},
        onOpenQuotesHub: () => {},
        onOpenVocab: () => {},
        quotesCount: 3,
        isOpen: true,
        onToggleSidebar: () => {},
        pinned: false,
      })
    );

    expect(html).toContain('data-sidebar-scroll="true"');
    expect(html).toContain('overflow-y-auto overscroll-contain touch-pan-y');
    expect(html).toContain('See all 25');
    expect(html).toContain('min-h-full flex flex-col');
    expect(html).toContain('max-h-[100dvh]');
    expect(html).toContain('Reading One');
    expect(html).toContain('Favorite One');
  });

  it('ignores diagonal vertical scrolls inside an open drawer and on stacked decks', () => {
    // Diagonal scroll (~33 deg, previously captured by 0.65 slope!) must now be ignored
    expect(
      shouldDrawerCaptureMove({
        dx: -30,
        dy: 19,
        startedFromEdge: false,
        startedFromClosed: false,
        onStackedDeck: false,
      })
    ).toBe('ignore');

    // Diagonal scroll (~35 deg, previously captured by 0.99 slope on deck!) must now be ignored
    expect(
      shouldDrawerCaptureMove({
        dx: -28,
        dy: 20,
        startedFromEdge: false,
        startedFromClosed: false,
        onStackedDeck: true,
      })
    ).toBe('ignore');

    // Clearly horizontal left swipe (~11 deg) still closes the drawer
    expect(
      shouldDrawerCaptureMove({
        dx: -50,
        dy: 10,
        startedFromEdge: false,
        startedFromClosed: false,
        onStackedDeck: false,
      })
    ).toBe('capture');
  });

  it('uses touch-pan-y on single-card StackedDeckCard and touch-pan-x only when multiple cards exist', () => {
    const oneHtml = renderToStaticMarkup(
      React.createElement(StackedDeckCard, {
        variant: 'reading',
        title: 'Reading Now',
        fallbackIcon: React.createElement('span', null, '📖'),
        books: [makeBook('r1', 'Solo Book', 'reading')],
        onSelectBook: () => {},
        onEmptyClick: () => {},
      })
    );
    expect(oneHtml).toContain('touch-pan-y');
    expect(oneHtml).not.toContain('touch-pan-x');

    const twoHtml = renderToStaticMarkup(
      React.createElement(StackedDeckCard, {
        variant: 'reading',
        title: 'Reading Now',
        fallbackIcon: React.createElement('span', null, '📖'),
        books: [makeBook('r1', 'Book A', 'reading'), makeBook('r2', 'Book B', 'reading')],
        onSelectBook: () => {},
        onEmptyClick: () => {},
      })
    );
    expect(twoHtml).toContain('touch-pan-x');
  });
});

describe('BUG 2: Synchronous single-commit Dashboard navigation', () => {
  it('closes all overlay pages and sets Dashboard viewMode in one state object with no intermediate Library state', () => {
    const next = resolveSynchronousLibraryNav('dashboard');
    expect(next).toEqual({
      isVocabOpen: false,
      isQuotesHubOpen: false,
      isCuratedPageOpen: false,
      isGenresPageOpen: false,
      isBinOpen: false,
      viewMode: 'dashboard',
      activePage: 'library',
    });
  });

  it('wires App.tsx bottom-bar Dashboard/Library handlers synchronously and prevents filter-effect hijacks', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('navigateToLibraryViewSync(\'dashboard\')');
    expect(appSrc).toContain('if (viewMode === \'dashboard\') return;');
    expect(appSrc).toContain('data-library-panel="dashboard"');
    expect(appSrc).toContain('data-library-panel="library"');
  });
});

describe('BUG 3: Preloaded chunks, stable fallbacks, reserved covers & <= 150ms motion rules', () => {
  it('keeps tab transition duration <= 150ms and disables tab animation under reduced-motion and Performance Lite', () => {
    expect(MOTION_DURATION.tabFade).toBeLessThanOrEqual(150);

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('--motion-duration-tab: 140ms;');
    expect(css).toMatch(/\.workspace-tab-active,\s*\.workspace-tab-outgoing\s*\{\s*animation:\s*none\s*!important;\s*transition:\s*none\s*!important;/);
  });

  it('renders stable non-bouncing TabPageSkeleton for dashboard and hubs', () => {
    const dashHtml = renderToStaticMarkup(
      React.createElement(TabPageSkeleton, { page: 'dashboard', inline: true })
    );
    expect(dashHtml).toContain('data-tab-skeleton="dashboard"');
    expect(dashHtml).not.toContain('m3-animate-in');

    const hubsHtml = renderToStaticMarkup(
      React.createElement(TabPageSkeleton, { page: 'hubs', inline: true })
    );
    expect(hubsHtml).toContain('data-tab-skeleton="hubs"');
    expect(hubsHtml).not.toContain('m3-animate-in');
  });

  it('preloads DashboardView, AuthorSeriesHubsView, and all bottom-tab chunks on idle and press', () => {
    const preloadSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/preloadChunks.ts'), 'utf8');
    expect(preloadSrc).toContain('void preloadDashboardView();');
    expect(preloadSrc).toContain('void preloadAuthorSeriesHubsView();');
    expect(preloadSrc).toContain('void preloadVocabPage();');
    expect(preloadSrc).toContain('void preloadCuratedPage();');
    expect(preloadSrc).toContain('void preloadGenresPage();');
    expect(preloadSrc).toContain('void preloadQuotesHubPage();');
    expect(preloadSrc).toContain('void preloadBinPage();');

    const sidebarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Sidebar.tsx'), 'utf8');
    expect(sidebarSrc).toContain('preloadDashboardView()');

    const dashSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/DashboardView.tsx'), 'utf8');
    expect(dashSrc).toContain('aspect-[5/7]');
    expect(dashSrc).toContain('width={86}');
    expect(dashSrc).toContain('height={120}');
  });
});
