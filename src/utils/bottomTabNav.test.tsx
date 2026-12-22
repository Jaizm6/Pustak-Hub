import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BOTTOM_TAB_ORDER,
  BottomTabId,
  getActiveBottomTabIndex,
  migrateLegacyBottomTabId,
  migrateLegacyLibraryViewMode,
  resolveLibraryTapAction,
  resolvePageForBottomTab,
  shouldRenderHomeView,
  WorkspacePage,
  WorkspaceViewport,
} from './bottomTabNav';

describe('bottomTabNav: order, active state, Library tap reset, migrations, and zero Home flash', () => {
  const nonHomeTabs: Array<{ tab: BottomTabId | 'curated' | 'genres'; page: Exclude<WorkspacePage, 'library'> }> = [
    { tab: 'vocab', page: 'vocab' },
    { tab: 'curated', page: 'curated' },
    { tab: 'genres', page: 'genres' },
  ];

  it('uses the bottom bar order: Dashboard, Library, Shelves, Hubs, Cards (vocab)', () => {
    expect(BOTTOM_TAB_ORDER).toEqual(['dashboard', 'library', 'shelves', 'hubs', 'vocab']);
  });

  it('computes active pill slot (0..4) and returns -1 on Curated, Genre, Quotes, and Bin', () => {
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

  it('resolves Library tap to reset filters & scroll top unless already unfiltered on Library', () => {
    // Already on Library (List) with zero filters -> keep scroll & keep List mode
    expect(
      resolveLibraryTapAction({
        activePage: 'library',
        currentViewMode: 'list',
        lastLibraryDisplayMode: 'list',
        currentFilter: 'all',
        searchQuery: '',
        activeFilterCount: 0,
      })
    ).toEqual({
      targetViewMode: 'list',
      shouldResetFilters: false,
      shouldScrollToTop: false,
    });

    // Already on Library (Poster) with status filter -> reset & scroll to top, keep Poster
    expect(
      resolveLibraryTapAction({
        activePage: 'library',
        currentViewMode: 'grid',
        lastLibraryDisplayMode: 'grid',
        currentFilter: 'reading',
        searchQuery: '',
        activeFilterCount: 0,
      })
    ).toEqual({
      targetViewMode: 'grid',
      shouldResetFilters: true,
      shouldScrollToTop: true,
    });

    // On Library with search or panel filter -> reset & scroll to top
    expect(
      resolveLibraryTapAction({
        activePage: 'library',
        currentViewMode: 'list',
        lastLibraryDisplayMode: 'list',
        currentFilter: 'all',
        searchQuery: 'dune',
        activeFilterCount: 1,
      })
    ).toEqual({
      targetViewMode: 'list',
      shouldResetFilters: true,
      shouldScrollToTop: true,
    });

    // Coming from Shelves/Hubs/Dashboard/Curated -> opens last chosen Poster/List, resets & scrolls top
    expect(
      resolveLibraryTapAction({
        activePage: 'library',
        currentViewMode: 'shelves',
        lastLibraryDisplayMode: 'list',
        currentFilter: 'shelf:s1',
        searchQuery: '',
        activeFilterCount: 0,
      })
    ).toEqual({
      targetViewMode: 'list',
      shouldResetFilters: true,
      shouldScrollToTop: true,
    });

    expect(
      resolveLibraryTapAction({
        activePage: 'curated',
        currentViewMode: 'dashboard',
        lastLibraryDisplayMode: 'grid',
        currentFilter: 'all',
        searchQuery: '',
        activeFilterCount: 0,
      })
    ).toEqual({
      targetViewMode: 'grid',
      shouldResetFilters: true,
      shouldScrollToTop: true,
    });
  });

  it('migrates legacy bottom-tab IDs (curated, genre, all, reading) safely without resetting settings', () => {
    expect(migrateLegacyBottomTabId('all')).toEqual({ tab: 'library', page: 'library' });
    expect(migrateLegacyBottomTabId('reading')).toEqual({ tab: 'library', page: 'library', filter: 'reading' });
    expect(migrateLegacyBottomTabId('curated')).toEqual({ tab: 'curated', page: 'curated' });
    expect(migrateLegacyBottomTabId('genre')).toEqual({ tab: 'genres', page: 'genres' });
    expect(migrateLegacyBottomTabId('genres')).toEqual({ tab: 'genres', page: 'genres' });
    expect(migrateLegacyBottomTabId('dashboard')).toEqual({ tab: 'dashboard', page: 'library', viewMode: 'dashboard' });
    expect(migrateLegacyBottomTabId('shelves')).toEqual({ tab: 'shelves', page: 'library', viewMode: 'shelves' });
    expect(migrateLegacyBottomTabId('hubs')).toEqual({ tab: 'hubs', page: 'library', viewMode: 'hubs' });
    expect(migrateLegacyBottomTabId('vocab')).toEqual({ tab: 'vocab', page: 'vocab' });
    expect(migrateLegacyBottomTabId('unknown-legacy')).toEqual({ tab: 'library', page: 'library' });
  });

  it('migrates legacy Library viewMode values (shelves, hubs) and falls back Library display mode to Poster', () => {
    expect(migrateLegacyLibraryViewMode('shelves')).toEqual({
      page: 'library',
      viewMode: 'shelves',
      libraryDisplayMode: 'grid',
    });
    expect(migrateLegacyLibraryViewMode('hubs')).toEqual({
      page: 'library',
      viewMode: 'hubs',
      libraryDisplayMode: 'grid',
    });
    expect(migrateLegacyLibraryViewMode('dashboard')).toEqual({
      page: 'library',
      viewMode: 'dashboard',
      libraryDisplayMode: 'grid',
    });
    expect(migrateLegacyLibraryViewMode('list')).toEqual({
      page: 'library',
      viewMode: 'list',
      libraryDisplayMode: 'list',
    });
    expect(migrateLegacyLibraryViewMode('grid')).toEqual({
      page: 'library',
      viewMode: 'grid',
      libraryDisplayMode: 'grid',
    });
    expect(migrateLegacyLibraryViewMode('weird-old-value')).toEqual({
      page: 'library',
      viewMode: 'grid',
      libraryDisplayMode: 'grid',
    });
  });

  it('maps each bottom tab (current and legacy) to the expected workspace page', () => {
    expect(resolvePageForBottomTab('dashboard')).toBe('library');
    expect(resolvePageForBottomTab('library')).toBe('library');
    expect(resolvePageForBottomTab('shelves')).toBe('library');
    expect(resolvePageForBottomTab('hubs')).toBe('library');
    expect(resolvePageForBottomTab('all')).toBe('library');
    expect(resolvePageForBottomTab('reading')).toBe('library');
    expect(resolvePageForBottomTab('vocab')).toBe('vocab');
    expect(resolvePageForBottomTab('curated')).toBe('curated');
    expect(resolvePageForBottomTab('genre')).toBe('genres');
    expect(resolvePageForBottomTab('genres')).toBe('genres');
  });

  it('never renders Home view when selecting any non-Home tab', () => {
    for (const { tab, page } of nonHomeTabs) {
      const resolved = resolvePageForBottomTab(tab);
      expect(resolved).toBe(page);
      expect(shouldRenderHomeView(resolved)).toBe(false);

      const renderHome = vi.fn(() => <main data-home-view="true">Home Books</main>);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={resolved}
          renderHome={renderHome}
          renderWorkspace={(target) => <div data-workspace-page={target}>{target}</div>}
        />
      );

      expect(renderHome).not.toHaveBeenCalled();
      expect(html).not.toContain('data-home-view');
      expect(html).not.toContain('Home Books');
      expect(html).toContain(`data-workspace-page="${page}"`);
    }
  });

  it('shows the target tab skeleton instead of Home while switching across non-Home tabs', () => {
    const sequence: Array<BottomTabId | 'curated' | 'genres'> = ['vocab', 'curated', 'genres', 'curated', 'vocab'];
    const homeRenderEvents: string[] = [];

    for (const tab of sequence) {
      const page = resolvePageForBottomTab(tab);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={page}
          renderHome={() => {
            homeRenderEvents.push(tab);
            return <main data-home-view="true">Home Books</main>;
          }}
          renderWorkspace={(target) => <section data-page={target}>Loaded {target}</section>}
        />
      );

      expect(html).not.toContain('data-home-view');
      expect(html).toContain(`data-page="${page}"`);
    }

    expect(homeRenderEvents).toEqual([]);
  });

  it('renders Home only for library tabs (dashboard / library / shelves / hubs)', () => {
    for (const tab of ['dashboard', 'library', 'shelves', 'hubs'] as BottomTabId[]) {
      const page = resolvePageForBottomTab(tab);
      const html = renderToStaticMarkup(
        <WorkspaceViewport
          activePage={page}
          renderHome={() => <main data-home-view="true">Home Books</main>}
          renderWorkspace={(target) => <div data-workspace-page={target}>{target}</div>}
        />
      );
      expect(html).toContain('data-home-view="true"');
      expect(html).not.toContain('data-workspace-page');
    }
  });
});
