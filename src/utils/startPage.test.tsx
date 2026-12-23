import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  getDefaultDashboardSettings,
  normalizeDashboardSettings,
  resolveStartPage,
  resolveStartupTarget,
} from './dashboardSettings';
import { resolveBackNavigationAction, resolveRootViewMode } from './bottomTabNav';
import { TabPageSkeleton } from '../components/TabPageSkeleton';
import { DashboardView } from '../components/DashboardView';

describe('Start page resolution & legacy migration', () => {
  it('defaults to Dashboard when unset, null, array, or invalid', () => {
    expect(getDefaultDashboardSettings().startPage).toBe('dashboard');
    expect(getDefaultDashboardSettings().openOnDashboard).toBe(true);
    expect(resolveStartPage(undefined)).toBe('dashboard');
    expect(resolveStartPage(null)).toBe('dashboard');
    expect(resolveStartPage({})).toBe('dashboard');
    expect(resolveStartPage([])).toBe('dashboard');
    expect(resolveStartPage({ startPage: 'invalid' })).toBe('dashboard');
    expect(resolveStartPage({ startPage: 123 })).toBe('dashboard');
  });

  it('migrates legacy openOnDashboard explicitly: true -> dashboard, false -> library', () => {
    const legacyOn = normalizeDashboardSettings({
      openOnDashboard: true,
      cardOrder: ['yearly_goal', 'currently_reading'],
      hiddenCards: ['pick_for_me'],
    });
    expect(legacyOn.startPage).toBe('dashboard');
    expect(legacyOn.openOnDashboard).toBe(true);
    expect(legacyOn.cardOrder[0]).toBe('yearly_goal');
    expect(legacyOn.hiddenCards).toContain('pick_for_me');

    const legacyOff = normalizeDashboardSettings({
      openOnDashboard: false,
      cardOrder: ['recently_completed', 'currently_reading'],
      hiddenCards: ['discover_new'],
    });
    expect(legacyOff.startPage).toBe('library');
    expect(legacyOff.openOnDashboard).toBe(false);
    expect(legacyOff.cardOrder[0]).toBe('recently_completed');
    expect(legacyOff.hiddenCards).toContain('discover_new');
  });

  it('prefers explicit valid startPage and falls back cleanly on invalid value', () => {
    expect(normalizeDashboardSettings({ startPage: 'library', openOnDashboard: true }).startPage).toBe(
      'library'
    );
    expect(normalizeDashboardSettings({ startPage: 'dashboard', openOnDashboard: false }).startPage).toBe(
      'dashboard'
    );
    expect(
      normalizeDashboardSettings({ startPage: 'unknown-page', openOnDashboard: false }).startPage
    ).toBe('library');
    expect(
      normalizeDashboardSettings({ startPage: 'unknown-page', openOnDashboard: undefined }).startPage
    ).toBe('dashboard');
  });
});

describe('Deep link, share intent & opened file overrides', () => {
  it('ignores Start page when a share intent, deep link, or opened file is present', () => {
    const settings = getDefaultDashboardSettings();

    expect(
      resolveStartupTarget({ settings, search: '', hash: '' })
    ).toEqual({
      startPage: 'dashboard',
      initialViewMode: 'dashboard',
      overrideApplied: false,
    });

    const deepLink = resolveStartupTarget({ settings, search: '?book=b-42' });
    expect(deepLink.overrideApplied).toBe(true);
    expect(deepLink.overrideReason).toBe('deep-link');

    const share = resolveStartupTarget({ settings, search: '?share=1&text=Hello' });
    expect(share.overrideApplied).toBe(true);
    expect(share.overrideReason).toBe('share');

    const file = resolveStartupTarget({ settings, search: '?openFile=backup.json' });
    expect(file.overrideApplied).toBe(true);
    expect(file.overrideReason).toBe('file');

    const hashDeepLink = resolveStartupTarget({ settings, hash: '#/book/b-99' });
    expect(hashDeepLink.overrideApplied).toBe(true);
    expect(hashDeepLink.overrideReason).toBe('deep-link');

    expect(resolveStartupTarget({ settings, hasShareIntent: true }).overrideReason).toBe('share');
    expect(resolveStartupTarget({ settings, hasDeepLink: true }).overrideReason).toBe('deep-link');
    expect(resolveStartupTarget({ settings, hasOpenedFile: true }).overrideReason).toBe('file');
  });
});

describe('Android back-button & root back-arrow stack behavior', () => {
  it('exits on root Start page and returns to Start page first from other pages', () => {
    expect(resolveRootViewMode('dashboard')).toBe('dashboard');
    expect(resolveRootViewMode('library')).toBe('shelves');

    // Root Dashboard exits immediately (no back arrow on root)
    expect(
      resolveBackNavigationAction({
        startPage: 'dashboard',
        activePage: 'library',
        viewMode: 'dashboard',
        navHistoryLength: 0,
        currentFilter: 'all',
        searchQuery: '',
        activeFilterCount: 0,
        isFilterPanelOpen: false,
      })
    ).toEqual({ type: 'exit' });

    // Other bottom-bar pages (Library, Shelves, Hubs) go back to Dashboard first
    for (const mode of ['grid', 'list', 'shelves', 'hubs']) {
      expect(
        resolveBackNavigationAction({
          startPage: 'dashboard',
          activePage: 'library',
          viewMode: mode,
          navHistoryLength: 0,
          currentFilter: 'all',
          searchQuery: '',
          activeFilterCount: 0,
          isFilterPanelOpen: false,
        })
      ).toEqual({ type: 'go_start', targetViewMode: 'dashboard' });
    }

    // Overlay pages (Cards/Vocab, Curated, Genre, Quotes, Bin) close back to Start page
    for (const page of ['vocab', 'curated', 'genres', 'quotes', 'bin'] as const) {
      expect(
        resolveBackNavigationAction({
          startPage: 'dashboard',
          activePage: page,
          viewMode: 'dashboard',
          navHistoryLength: 0,
          currentFilter: 'all',
          searchQuery: '',
          activeFilterCount: 0,
          isFilterPanelOpen: false,
        })
      ).toEqual({ type: 'close_overlay', targetViewMode: 'dashboard' });
    }

    // If Start page is Library, Dashboard goes back to Library (shelves) first, then root exits
    expect(
      resolveBackNavigationAction({
        startPage: 'library',
        activePage: 'library',
        viewMode: 'dashboard',
        navHistoryLength: 0,
        currentFilter: 'all',
        searchQuery: '',
        activeFilterCount: 0,
        isFilterPanelOpen: false,
      })
    ).toEqual({ type: 'go_start', targetViewMode: 'shelves' });

    expect(
      resolveBackNavigationAction({
        startPage: 'library',
        activePage: 'library',
        viewMode: 'shelves',
        navHistoryLength: 0,
        currentFilter: 'all',
        searchQuery: '',
        activeFilterCount: 0,
        isFilterPanelOpen: false,
      })
    ).toEqual({ type: 'exit' });

    // Non-empty history pops before going to Start page / exiting
    expect(
      resolveBackNavigationAction({
        startPage: 'dashboard',
        activePage: 'library',
        viewMode: 'grid',
        navHistoryLength: 2,
        currentFilter: 'reading',
        searchQuery: '',
        activeFilterCount: 0,
        isFilterPanelOpen: false,
      })
    ).toEqual({ type: 'pop_history' });
  });
});

describe('First commit, Dashboard skeleton, early preload & empty library CTA', () => {
  it('preloads Dashboard chunk in main.tsx before StorageBootGate and resolves start route once in App.tsx', () => {
    const mainSrc = readFileSync(resolve('src/main.tsx'), 'utf8');
    expect(mainSrc).toContain('preloadDashboardView()');
    expect(mainSrc.indexOf('preloadDashboardView()')).toBeLessThan(
      mainSrc.indexOf('createRoot(')
    );

    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toContain('resolveStartupTarget(');
    expect(appSrc).toContain('resolveRootViewMode(dashboardSettings.startPage)');
    expect(appSrc).toContain('viewMode !== rootViewMode');
    expect(appSrc).toContain('resolveBackNavigationAction(');
    expect(appSrc).toContain('exitApp()');

    const settingsSrc = readFileSync(resolve('src/components/SettingsModal.tsx'), 'utf8');
    expect(settingsSrc).toContain('Start page');
    expect(settingsSrc).toContain('data-start-page-control="true"');
    expect(settingsSrc).not.toContain('Open on Dashboard');
  });

  it('renders a same-size Dashboard skeleton matching DashboardView width and header', () => {
    const skeletonHtml = renderToStaticMarkup(<TabPageSkeleton page="dashboard" inline />);
    expect(skeletonHtml).toContain('data-tab-skeleton="dashboard"');
    expect(skeletonHtml).toContain('max-w-3xl mx-auto space-y-3 pb-6');
    expect(skeletonHtml).toContain('Dashboard');
  });

  it('shows empty states with real zero counts and an Add book button when library is empty', () => {
    const html = renderToStaticMarkup(
      <DashboardView
        books={[]}
        readingGoal={{ year: 2026, targetBooks: 12, targetPages: 3000 }}
        settings={getDefaultDashboardSettings()}
        onSettingsChange={vi.fn()}
        onSelectBook={vi.fn()}
        onUpdateBook={vi.fn()}
        onOpenGoalsModal={vi.fn()}
        onOpenInsightsModal={vi.fn()}
        onSeeAllCompleted={vi.fn()}
        onOpenAddBook={vi.fn()}
        showToast={vi.fn()}
      />
    );
    expect(html).toContain('data-dashboard-empty-library="true"');
    expect(html).toContain('data-dashboard-add-book="true"');
    expect(html).toContain('Add book');
    expect(html).toContain('0 reading · 0 finished · 0d streak');
  });
});
