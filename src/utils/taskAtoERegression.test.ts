import { describe, expect, it, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Book } from '../types/book';
import {
  countTotalBookNotes,
  buildUnifiedVaultItems,
  filterUnifiedVaultItems,
} from './bookNotes';
import { STATUS_COLOR_MAP, buildQuickStatusChips } from './quickStatus';
import {
  getActiveBottomTabIndex,
  migrateLegacyBottomTabId,
} from './bottomTabNav';
import { normalizeDashboardSettings } from './dashboardSettings';
import {
  recordTouchPreventDefault,
  getTouchPreventDefaultCounts,
  resetTouchPreventDefaultCounts,
  formatScrollDebugReport,
  type ScrollDebugReport,
} from './scrollDebug';
import { shouldDrawerCaptureMove } from '../components/Drawer';
import { Sidebar } from '../components/Sidebar';

function makeBook(overrides: Partial<Book>): Book {
  return {
    id: overrides.id ?? 'b1',
    title: overrides.title ?? 'Test Book',
    author: overrides.author ?? 'Author',
    genre: overrides.genre ?? 'Fiction',
    totalPages: overrides.totalPages ?? 200,
    pagesRead: overrides.pagesRead ?? 0,
    status: overrides.status ?? 'planned',
    rating: overrides.rating ?? 0,
    notes: overrides.notes ?? '',
    addedAt: overrides.addedAt ?? 1000,
    ...overrides,
  };
}

describe('Task A: Scroll Debug & Curated Lists Scroll Guarantees', () => {
  beforeEach(() => {
    resetTouchPreventDefaultCounts();
  });

  it('tracks touchstart/touchmove preventDefault counts and formats report cleanly', () => {
    expect(getTouchPreventDefaultCounts()).toEqual([]);
    recordTouchPreventDefault('Drawer.onTouchMove', 'touchmove');
    recordTouchPreventDefault('Drawer.onTouchMove', 'touchmove');
    recordTouchPreventDefault('StackedDeckCard.onTouchMove', 'touchstart');

    const counts = getTouchPreventDefaultCounts();
    expect(counts[0].handler).toBe('Drawer.onTouchMove');
    expect(counts[0].count).toBe(2);
    expect(counts[1].handler).toBe('StackedDeckCard.onTouchMove');
    expect(counts[1].count).toBe(1);

    const sampleReport: ScrollDebugReport = {
      capturedAtIso: '2026-12-21T00:00:00.000Z',
      viewport: { width: 390, height: 700 },
      bodyOverflow: 'hidden',
      sidePanelScrollFound: true,
      curatedCardFound: true,
      ancestors: [
        {
          tag: 'div',
          id: '',
          marker: 'data-curated-lists-card',
          className: 'pointer-events-auto',
          scrollHeight: 400,
          clientHeight: 400,
          canScrollY: false,
          overflowY: 'visible',
          touchAction: 'auto',
          position: 'static',
          transform: 'none',
          pointerEvents: 'auto',
        },
        {
          tag: 'div',
          id: '',
          marker: 'data-sidebar-scroll',
          className: 'flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y',
          scrollHeight: 1200,
          clientHeight: 540,
          canScrollY: true,
          overflowY: 'auto',
          touchAction: 'pan-y',
          position: 'static',
          transform: 'none',
          pointerEvents: 'auto',
        },
      ],
      preventDefaults: counts,
      totalTouchStartPrevented: 1,
      totalTouchMovePrevented: 2,
      warnings: ['touchmove preventDefault() fired 2 time(s).'],
    };

    const text = formatScrollDebugReport(sampleReport);
    expect(text).toContain('Viewport: 390x700');
    expect(text).toContain('touchstart=1, touchmove=2');
    expect(text).toContain('Drawer.onTouchMove (touchmove): 2');
    expect(text).toContain('data-curated-lists-card');
    expect(text).toContain('data-sidebar-scroll');
    expect(text).toContain('Warnings:');

    resetTouchPreventDefaultCounts();
    expect(getTouchPreventDefaultCounts()).toEqual([]);
  });

  it('ignores vertical and diagonal drifts inside an open drawer (0 preventDefault on vertical scroll)', () => {
    // Immediate vertical drift (>= 6px and |dy| > |dx|)
    expect(
      shouldDrawerCaptureMove({ dx: 0, dy: -6, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })
    ).toBe('ignore');
    expect(
      shouldDrawerCaptureMove({ dx: -5, dy: 8, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })
    ).toBe('ignore');
    expect(
      shouldDrawerCaptureMove({ dx: -12, dy: -16, startedFromEdge: false, startedFromClosed: false, onStackedDeck: true })
    ).toBe('ignore');
    // Slightly diagonal swipe exceeding 0.4 slope on panel body is ignored
    expect(
      shouldDrawerCaptureMove({ dx: -30, dy: 14, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })
    ).toBe('ignore');
    // Strictly horizontal left swipe still closes the drawer
    expect(
      shouldDrawerCaptureMove({ dx: -30, dy: 4, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })
    ).toBe('capture');
  });

  it('wires Scroll debug in DiagnosticsPanel and uses passive pointermove in Drawer', () => {
    const diagSrc = readFileSync(resolve('src/components/DiagnosticsPanel.tsx'), 'utf8');
    expect(diagSrc).toContain('Scroll debug');
    expect(diagSrc).toContain('collectScrollDebugReport');
    expect(diagSrc).toContain('formatScrollDebugReport');

    const drawerSrc = readFileSync(resolve('src/components/Drawer.tsx'), 'utf8');
    expect(drawerSrc).toContain("window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true })");
  });

  it('keeps Curated Lists free of nested scroll containers and touch handlers with 25 lists', () => {
    const shelves25 = Array.from({ length: 25 }, (_, i) => ({
      id: `shelf_${i + 1}`,
      name: `List ${i + 1}`,
      icon: '📚',
      createdAt: 1000,
    }));
    const html = renderToStaticMarkup(
      React.createElement(Sidebar, {
        currentFilter: 'all',
        onFilterChange: () => {},
        counts: { all: 834, reading: 12, planned: 300, completed: 500, paused: 22, favorites: 0 },
        genres: { Fiction: 10 },
        readingGoal: { year: 2026, targetBooks: 50, targetPages: 15000 },
        shelves: shelves25,
        readingBooks: [],
        favoriteBooks: [],
        onOpenAddModal: () => {},
        onOpenGoalModal: () => {},
        onOpenQuotesHub: () => {},
        onOpenNotesHub: () => {},
        notesCount: 7,
        onOpenVocab: () => {},
        quotesCount: 12,
        isOpen: true,
        onToggleSidebar: () => {},
        pinned: true,
      })
    );

    const curatedStart = html.indexOf('data-curated-lists-card="true"');
    expect(curatedStart).toBeGreaterThan(-1);
    const curatedEnd = html.indexOf('border-t border-[var(--border)]', curatedStart);
    const curatedSnippet = html.slice(curatedStart, curatedEnd > curatedStart ? curatedEnd : undefined);
    expect(curatedSnippet).not.toContain('overflow-y-auto');
    expect(curatedSnippet).not.toContain('overflow-y-scroll');
    expect(curatedSnippet).not.toContain('touch-pan-x');
    expect(curatedSnippet).not.toContain('touch-none');
    expect(curatedSnippet).toContain('pointer-events-auto');
    expect(curatedSnippet).toContain('See all 25');
  });
});

describe('Task B: Notes Count, Filtering & Side Panel Restructure', () => {
  it('countTotalBookNotes matches buildUnifiedVaultItems note count and skips deleted/purged books', () => {
    const books: Book[] = [
      makeBook({
        id: 'b1',
        noteItems: [
          { id: 'n1', title: 'Live note', text: 'Hello', createdAt: 100, updatedAt: 200 },
          { id: 'n2', title: 'Deleted note', text: 'Bye', createdAt: 100, updatedAt: 200, deletedAt: 300 },
        ],
        quotes: [{ id: 'q1', text: 'A quote', createdAt: 100, updatedAt: 100 }],
      }),
      makeBook({
        id: 'b2',
        notes: 'Legacy freeform note worth keeping',
      }),
      makeBook({
        id: 'b3',
        notes: '',
      }),
      makeBook({
        id: 'b4',
        deletedAt: 500,
        noteItems: [{ id: 'n3', title: 'In trash', text: 'Hidden', createdAt: 100, updatedAt: 100 }],
      }),
      makeBook({
        id: 'b5',
        purgedAt: 500,
        notes: 'Purged legacy note',
      }),
    ];

    expect(countTotalBookNotes(books)).toBe(2);
    const vaultItems = buildUnifiedVaultItems(books);
    const notesOnly = filterUnifiedVaultItems(vaultItems, { entryType: 'note' });
    const quotesOnly = filterUnifiedVaultItems(vaultItems, { entryType: 'quote' });

    expect(notesOnly).toHaveLength(2);
    expect(notesOnly.every((item) => item.entryType === 'note')).toBe(true);
    expect(quotesOnly).toHaveLength(1);
    expect(quotesOnly[0].entryType).toBe('quote');
  });

  it('orders Sidebar as 2x2 actions -> Reading -> Favorites -> Notes -> Curated with no Quick Status box', () => {
    const readingBook = makeBook({ id: 'r1', title: 'Reading One', status: 'reading', pagesRead: 50 });
    const favBook = makeBook({ id: 'f1', title: 'Fav One', status: 'completed', isFavorite: true });
    const html = renderToStaticMarkup(
      React.createElement(Sidebar, {
        currentFilter: 'all',
        onFilterChange: () => {},
        counts: { all: 2, reading: 1, planned: 0, completed: 1, paused: 0, favorites: 1 },
        genres: { Fiction: 2 },
        readingGoal: { year: 2026, targetBooks: 12, targetPages: 3000 },
        shelves: [{ id: 's1', name: 'Top Picks', icon: '📚', createdAt: 1 }],
        readingBooks: [readingBook],
        favoriteBooks: [favBook],
        onOpenAddModal: () => {},
        onOpenGoalModal: () => {},
        onOpenQuotesHub: () => {},
        onOpenNotesHub: () => {},
        notesCount: 42,
        onOpenVocab: () => {},
        quotesCount: 18,
        isOpen: true,
        onToggleSidebar: () => {},
        pinned: true,
      })
    );

    expect(html).not.toContain('Quick Status');
    expect(html).toContain('42');

    const idxClock = html.indexOf('data-clock-card="true"');
    const idxQuick = html.indexOf('data-sidebar-quick-actions="true"');
    const idxReading = html.indexOf('data-deck-variant="reading"');
    const idxFav = html.indexOf('data-deck-variant="favorites"');
    const idxNotes = html.indexOf('data-sidebar-notes-btn="true"');
    const idxCurated = html.indexOf('data-curated-lists-card="true"');

    expect(idxClock).toBeGreaterThan(-1);
    expect(idxQuick).toBeGreaterThan(idxClock);
    expect(idxReading).toBeGreaterThan(idxQuick);
    expect(idxFav).toBeGreaterThan(idxReading);
    expect(idxNotes).toBeGreaterThan(idxFav);
    expect(idxCurated).toBeGreaterThan(idxNotes);
  });

  it('syncs QuotesHubPage filter via initialEntryTypeFilter and filterRequestKey', () => {
    const src = readFileSync(resolve('src/components/QuotesHubPage.tsx'), 'utf8');
    expect(src).toContain('initialEntryTypeFilter');
    expect(src).toContain('filterRequestKey');
  });
});

describe('Task C: Shared Status-Color Token Map on Page Tabs', () => {
  it('defines one shared STATUS_COLOR_MAP reused by buildQuickStatusChips and App.tsx', () => {
    expect(STATUS_COLOR_MAP).toEqual({
      all: '#F43F5E',
      reading: '#F97316',
      planned: '#EAB308',
      completed: '#10B981',
      paused: '#0EA5E9',
      favorites: '#EC4899',
      quotes: '#8B5CF6',
      genres: '#64748B',
    });

    const chips = buildQuickStatusChips({
      counts: { all: 10, reading: 2, planned: 3, completed: 4, paused: 1 },
      quotesCount: 5,
      genreCount: 6,
      activePage: 'library',
      currentFilter: 'reading',
    });

    for (const chip of chips) {
      expect(chip.color).toBe(STATUS_COLOR_MAP[chip.id]);
    }

    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toContain("import { STATUS_COLOR_MAP } from './utils/quickStatus';");
    expect(appSrc).toContain('data-status-dot={tab.id}');
    expect(appSrc).toContain('STATUS_COLOR_MAP.favorites');
  });
});

describe('Task D: Bottom Bar Cleanup, Library-Only View Dropdown, Genre 2x2 & Migrations', () => {
  it('computes active bottom bar index accurately (no highlight on Curated, Genre, Quotes, Bin)', () => {
    expect(getActiveBottomTabIndex({ activePage: 'library', currentViewMode: 'dashboard' })).toBe(0);
    expect(getActiveBottomTabIndex({ activePage: 'library', currentViewMode: 'grid' })).toBe(1);
    expect(getActiveBottomTabIndex({ activePage: 'library', currentViewMode: 'list' })).toBe(1);
    expect(getActiveBottomTabIndex({ activePage: 'library', currentViewMode: 'shelves' })).toBe(2);
    expect(getActiveBottomTabIndex({ activePage: 'library', currentViewMode: 'hubs' })).toBe(3);
    expect(getActiveBottomTabIndex({ activePage: 'vocab', currentViewMode: 'grid' })).toBe(4);
    expect(getActiveBottomTabIndex({ activePage: 'curated', currentViewMode: 'grid' })).toBe(-1);
    expect(getActiveBottomTabIndex({ activePage: 'genres', currentViewMode: 'grid' })).toBe(-1);
    expect(getActiveBottomTabIndex({ activePage: 'quotes', currentViewMode: 'grid' })).toBe(-1);
    expect(getActiveBottomTabIndex({ activePage: 'bin', currentViewMode: 'grid' })).toBe(-1);
  });

  it('uses an anchored portal dropdown with strictly 2 options (Poster, List) and shows it only on Library', async () => {
    const { LIBRARY_VIEW_OPTIONS } = await import('../components/ViewMenuSheet');
    expect(LIBRARY_VIEW_OPTIONS.map((o) => o.id)).toEqual(['grid', 'list']);
    expect(LIBRARY_VIEW_OPTIONS.map((o) => o.label)).toEqual(['Poster', 'List']);

    const viewMenuSrc = readFileSync(resolve('src/components/ViewMenuSheet.tsx'), 'utf8');
    expect(viewMenuSrc).toContain('createPortal');
    expect(viewMenuSrc).toContain('data-view-menu-dropdown="true"');
    expect(viewMenuSrc).toContain('bg-transparent');
    expect(viewMenuSrc).toContain("e.key === 'Escape'");
    expect(viewMenuSrc).toContain("'popstate'");
    expect(viewMenuSrc).toContain("'bottom right'");
    expect(viewMenuSrc).toContain("'top right'");
    expect(viewMenuSrc).not.toContain('BottomSheet');
    expect(viewMenuSrc).not.toContain("id: 'dashboard'");
    expect(viewMenuSrc).not.toContain("id: 'shelves'");
    expect(viewMenuSrc).not.toContain("id: 'hubs'");

    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toContain("{(viewMode === 'grid' || viewMode === 'list') && (");
    expect(appSrc).toContain('data-view-menu-trigger="true"');
    expect(appSrc).toContain('handleOpenLibrary');
    expect(appSrc).not.toContain('4-Mode Layout Switcher');
    expect(appSrc).toContain("activePage === 'library' && (viewMode === 'grid' || viewMode === 'list')");

    const css = readFileSync(resolve('src/index.css'), 'utf8');
    expect(css).toContain('viewDropdownIn 120ms ease-out');
    expect(css).toContain('.view-dropdown-panel');
  });

  it('renders icon-only bottom bar (Dashboard, Library, Shelves, Hubs, Cards) with distinct icons, Add FAB, and Genre in 2x2', () => {
    const htmlCurated = renderToStaticMarkup(
      React.createElement(Sidebar, {
        currentFilter: 'all',
        onFilterChange: () => {},
        counts: { all: 5, reading: 1, planned: 2, completed: 2, paused: 0, favorites: 0 },
        genres: { Fiction: 5 },
        readingGoal: { year: 2026, targetBooks: 12, targetPages: 3000 },
        shelves: [{ id: 's1', name: 'Top', icon: '📚', createdAt: 1 }],
        readingBooks: [],
        favoriteBooks: [],
        onOpenAddModal: () => {},
        onOpenGoalModal: () => {},
        onOpenCurated: () => {},
        onOpenGenres: () => {},
        onOpenVocab: () => {},
        onOpenShelvesView: () => {},
        onOpenHubsView: () => {},
        onOpenDashboard: () => {},
        onOpenLibrary: () => {},
        activePage: 'curated',
        currentViewMode: 'shelves',
        isOpen: true,
        onToggleSidebar: () => {},
        pinned: true,
      })
    );

    // No bottom bar item highlighted when on Curated (pill opacity: 0)
    expect(htmlCurated).toContain('data-bottom-nav-pill="true"');
    expect(htmlCurated).toContain('opacity:0');
    expect(htmlCurated).toContain('min-h-[48px] min-w-[48px]');

    // Exact 5-item order inside bottom bar
    const navStart = htmlCurated.indexOf('data-bottom-nav-pill="true"');
    const navSnippet = htmlCurated.slice(navStart);
    const i0 = navSnippet.indexOf('aria-label="Dashboard"');
    const i1 = navSnippet.indexOf('aria-label="Library"');
    const i2 = navSnippet.indexOf('aria-label="Shelves"');
    const i3 = navSnippet.indexOf('aria-label="Hubs"');
    const i4 = navSnippet.indexOf('aria-label="Cards"');
    expect(i0).toBeGreaterThan(-1);
    expect(i1).toBeGreaterThan(i0);
    expect(i2).toBeGreaterThan(i1);
    expect(i3).toBeGreaterThan(i2);
    expect(i4).toBeGreaterThan(i3);
    expect(navSnippet).not.toContain('aria-label="Curated"');
    expect(navSnippet).not.toContain('aria-label="Genre"');
    // Add Book FAB remains reachable on the floating bottom dock across all pages
    expect(navSnippet).toContain('aria-label="Add Book"');

    // Curated stays reachable from the side panel
    expect(htmlCurated).toContain('Curated Lists');
    // 2x2 quick actions has Genre (replacing + Add Book)
    const qStart = htmlCurated.indexOf('data-sidebar-quick-actions="true"');
    const qEnd = htmlCurated.indexOf('Reading Now', qStart);
    expect(qEnd).toBeGreaterThan(qStart);
    const qSnippet = htmlCurated.slice(qStart, qEnd);
    expect(qSnippet).toContain('data-sidebar-genre-btn="true"');
    expect(qSnippet).toContain('lucide-shapes');
    expect(qSnippet).toContain('Genre');
    expect(qSnippet).not.toContain('Add Book');

    // Distinct icon imports check in Sidebar source
    const sidebarSrc = readFileSync(resolve('src/components/Sidebar.tsx'), 'utf8');
    expect(sidebarSrc).toContain('LayoutDashboard');
    expect(sidebarSrc).toContain('Library');
    expect(sidebarSrc).toContain('Rows3');
    expect(sidebarSrc).toContain('Users');
    expect(sidebarSrc).toContain('GraduationCap');
    expect(sidebarSrc).toContain('Shapes');

    const css = readFileSync(resolve('src/index.css'), 'utf8');
    expect(css).toContain('.bottom-nav-pill');
    expect(css).toContain('.bottom-nav-icon');
    expect(css).toContain('data-perf="lite"');
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it('preserves legacy saved settings across dashboard and bottom tab migrations', () => {
    const migratedDash = normalizeDashboardSettings({
      openOnDashboard: true,
      cardOrder: ['currently_reading', 'continue_reading', 'yearly_goal'],
      hiddenCards: ['continue_reading'],
    });
    expect(migratedDash.openOnDashboard).toBe(true);
    expect(migratedDash.cardOrder).toContain('recently_completed');
    expect(migratedDash.cardOrder).not.toContain('continue_reading' as never);
    expect(migratedDash.hiddenCards).toContain('recently_completed');

    expect(migrateLegacyBottomTabId('all')).toEqual({ tab: 'library', page: 'library' });
    expect(migrateLegacyBottomTabId('reading')).toEqual({ tab: 'library', page: 'library', filter: 'reading' });
    expect(migrateLegacyBottomTabId('curated')).toEqual({ tab: 'curated', page: 'curated' });
    expect(migrateLegacyBottomTabId('genre')).toEqual({ tab: 'genres', page: 'genres' });
    expect(migrateLegacyBottomTabId('dashboard')).toEqual({ tab: 'dashboard', page: 'library', viewMode: 'dashboard' });
  });
});
