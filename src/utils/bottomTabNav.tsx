import React, { Suspense, useEffect, useRef, useState } from 'react';
import { TabPageSkeleton } from '../components/TabPageSkeleton';
import { MOTION_DURATION, resolveMotionConfig } from './motion';
import { markTabSwitchStart, recordTabSwitchEnd } from './diagnosticsCapture';

export type WorkspacePage = 'library' | 'vocab' | 'quotes' | 'curated' | 'genres' | 'bin';
export type BottomTabId = 'dashboard' | 'library' | 'shelves' | 'hubs' | 'vocab';
export type LegacyBottomTabId = 'all' | 'reading' | 'curated' | 'genre' | 'genres';

export interface MigratedBottomTab {
  tab: BottomTabId | 'curated' | 'genres';
  page: WorkspacePage;
  viewMode?: 'dashboard' | 'shelves' | 'hubs' | 'grid' | 'list';
  filter?: string;
}

export interface MigratedLibraryViewMode {
  page: 'library';
  viewMode: 'dashboard' | 'shelves' | 'hubs' | 'grid' | 'list';
  libraryDisplayMode: 'grid' | 'list';
}

export interface LibraryNavFlags {
  isVocabOpen: boolean;
  isQuotesHubOpen: boolean;
  isCuratedPageOpen: boolean;
  isGenresPageOpen: boolean;
  isBinOpen: boolean;
  viewMode: string;
}

/**
 * Pure single-commit navigation state resolver.
 * Closing overlay workspace pages and selecting the target viewMode (e.g. 'dashboard')
 * happen in ONE synchronous object update so Library never renders in between.
 */
export function resolveSynchronousLibraryNav<TViewMode extends string>(
  targetViewMode: TViewMode
): {
  isVocabOpen: false;
  isQuotesHubOpen: false;
  isCuratedPageOpen: false;
  isGenresPageOpen: false;
  isBinOpen: false;
  viewMode: TViewMode;
  activePage: 'library';
} {
  return {
    isVocabOpen: false,
    isQuotesHubOpen: false,
    isCuratedPageOpen: false,
    isGenresPageOpen: false,
    isBinOpen: false,
    viewMode: targetViewMode,
    activePage: 'library',
  };
}

export const BOTTOM_TAB_ORDER: readonly BottomTabId[] = [
  'dashboard',
  'library',
  'shelves',
  'hubs',
  'vocab',
] as const;

/**
 * Computes the active slot index (0..4) for the icon-only bottom bar sliding pill:
 * 0 = Dashboard, 1 = Library, 2 = Shelves, 3 = Hubs, 4 = Cards/Vocab, -1 = none.
 * Curated, Genre, Quotes, and Bin intentionally return -1 (no bottom bar highlight).
 */
export function getActiveBottomTabIndex(params: {
  activePage: WorkspacePage;
  currentViewMode: string;
  currentFilter?: string;
  hasVocabAction?: boolean;
}): number {
  const { activePage, currentViewMode } = params;
  if (activePage === 'vocab') return 4;
  if (activePage !== 'library') return -1;
  if (currentViewMode === 'dashboard') return 0;
  if (currentViewMode === 'shelves') return 2;
  if (currentViewMode === 'hubs') return 3;
  if (currentViewMode === 'grid' || currentViewMode === 'list') return 1;
  return -1;
}

/**
 * Pure decision helper for tapping the Library bottom-bar button:
 * - Always opens Library with status = 'all' and clears genre/shelf/list/search/panel filters.
 * - Keeps sortBy and the chosen Library display mode ('grid' Poster or 'list' List).
 * - If ALREADY on Library ('grid'/'list') with NO filters active, preserves scroll position.
 * - Otherwise resets filters and scrolls to top.
 */
export function resolveLibraryTapAction(params: {
  activePage: WorkspacePage;
  currentViewMode: string;
  lastLibraryDisplayMode: 'grid' | 'list';
  currentFilter: string;
  searchQuery: string;
  activeFilterCount: number;
}): {
  targetViewMode: 'grid' | 'list';
  shouldResetFilters: boolean;
  shouldScrollToTop: boolean;
} {
  const isOnLibraryList =
    params.activePage === 'library' &&
    (params.currentViewMode === 'grid' || params.currentViewMode === 'list');
  const hasFilters =
    params.currentFilter !== 'all' ||
    params.searchQuery.trim().length > 0 ||
    params.activeFilterCount > 0;
  const targetViewMode: 'grid' | 'list' = isOnLibraryList
    ? (params.currentViewMode as 'grid' | 'list')
    : params.lastLibraryDisplayMode === 'list'
      ? 'list'
      : 'grid';

  if (isOnLibraryList && !hasFilters) {
    return {
      targetViewMode,
      shouldResetFilters: false,
      shouldScrollToTop: false,
    };
  }
  return {
    targetViewMode,
    shouldResetFilters: true,
    shouldScrollToTop: true,
  };
}

/**
 * Safely migrates legacy bottom-tab IDs without resetting user settings:
 * - 'all' -> 'library'
 * - 'reading' -> 'library' with status filter 'reading'
 * - 'curated' -> opens Curated page
 * - 'genre' / 'genres' -> opens Genre page
 */
export function migrateLegacyBottomTabId(rawId: unknown): MigratedBottomTab {
  if (rawId === 'all') return { tab: 'library', page: 'library' };
  if (rawId === 'reading') return { tab: 'library', page: 'library', filter: 'reading' };
  if (rawId === 'curated') return { tab: 'curated', page: 'curated' };
  if (rawId === 'genre' || rawId === 'genres') return { tab: 'genres', page: 'genres' };
  if (rawId === 'dashboard') return { tab: 'dashboard', page: 'library', viewMode: 'dashboard' };
  if (rawId === 'shelves') return { tab: 'shelves', page: 'library', viewMode: 'shelves' };
  if (rawId === 'hubs') return { tab: 'hubs', page: 'library', viewMode: 'hubs' };
  if (rawId === 'vocab') return { tab: 'vocab', page: 'vocab' };
  return { tab: 'library', page: 'library' };
}

/**
 * Migrates old saved Library viewMode values without losing user intent:
 * - 'shelves' -> opens Shelves page; Library's own display mode falls back to Poster ('grid')
 * - 'hubs' -> opens Hubs page; Library's own display mode falls back to Poster ('grid')
 * - 'dashboard' -> opens Dashboard page; Library's own display mode falls back to Poster ('grid')
 * - 'list' -> opens Library in List mode
 * - 'grid' / unknown -> opens Library in Poster ('grid') mode
 */
export function migrateLegacyLibraryViewMode(rawMode: unknown): MigratedLibraryViewMode {
  if (rawMode === 'shelves') {
    return { page: 'library', viewMode: 'shelves', libraryDisplayMode: 'grid' };
  }
  if (rawMode === 'hubs') {
    return { page: 'library', viewMode: 'hubs', libraryDisplayMode: 'grid' };
  }
  if (rawMode === 'dashboard') {
    return { page: 'library', viewMode: 'dashboard', libraryDisplayMode: 'grid' };
  }
  if (rawMode === 'list') {
    return { page: 'library', viewMode: 'list', libraryDisplayMode: 'list' };
  }
  return { page: 'library', viewMode: 'grid', libraryDisplayMode: 'grid' };
}

export function resolvePageForBottomTab(tab: BottomTabId | LegacyBottomTabId): WorkspacePage {
  return migrateLegacyBottomTabId(tab).page;
}

export function shouldRenderHomeView(activePage: WorkspacePage): boolean {
  return activePage === 'library';
}

export function resolveRootViewMode(startPage: 'dashboard' | 'library'): 'dashboard' | 'shelves' {
  return startPage === 'dashboard' ? 'dashboard' : 'shelves';
}

/**
 * Formats an accurate diagnostics activeScreen label:
 * - On library pages: `library:<viewMode>` (e.g. `library:dashboard`, `library:hubs`)
 * - On overlay pages: `<activePage>` (e.g. `vocab`, `quotes`, `curated`, `genres`, `bin`)
 * Never appends stale `viewMode` to overlay pages (fixes `"vocab:hubs"`).
 */
export function formatActiveScreenName(activePage: WorkspacePage, viewMode: string): string {
  return activePage === 'library' ? `library:${viewMode}` : activePage;
}

export type BackNavigationAction =
  | { type: 'pop_history' }
  | { type: 'close_overlay'; targetViewMode: 'dashboard' | 'shelves' }
  | { type: 'go_start'; targetViewMode: 'dashboard' | 'shelves' }
  | { type: 'exit' };

/**
 * Pure Android back-button / root back-arrow resolver:
 * - On the configured Start page root (Dashboard or Library/Shelves) with no history/filters/overlays: exit.
 * - On any overlay page (Vocab, Quotes, Curated, Genres, Bin): close overlay back to Start page.
 * - With navigation history: pop the top snapshot.
 * - On any other bottom-bar page or filtered view: return to Start page first, then next back exits.
 */
export function resolveBackNavigationAction(params: {
  startPage: 'dashboard' | 'library';
  activePage: WorkspacePage;
  viewMode: string;
  navHistoryLength: number;
  currentFilter: string;
  searchQuery: string;
  activeFilterCount: number;
  isFilterPanelOpen: boolean;
}): BackNavigationAction {
  const rootViewMode = resolveRootViewMode(params.startPage);
  if (params.activePage !== 'library') {
    return { type: 'close_overlay', targetViewMode: rootViewMode };
  }
  if (params.navHistoryLength > 0) {
    return { type: 'pop_history' };
  }
  const hasTransientState =
    params.viewMode !== rootViewMode ||
    params.currentFilter !== 'all' ||
    params.searchQuery.trim().length > 0 ||
    params.activeFilterCount > 0 ||
    params.isFilterPanelOpen;
  if (hasTransientState) {
    return { type: 'go_start', targetViewMode: rootViewMode };
  }
  return { type: 'exit' };
}

interface WorkspaceViewportProps {
  activePage: WorkspacePage;
  /** When true, caller (App.tsx) owns TAB_SWITCH logging so one tap emits exactly one event. */
  suppressSwitchLog?: boolean;
  renderHome: () => React.ReactNode;
  renderWorkspace: (page: Exclude<WorkspacePage, 'library'>, isActive: boolean) => React.ReactNode;
}

/**
 * Keeps visited bottom-tab pages mounted (hidden with `hidden` + `content-visibility`)
 * while guaranteeing Home NEVER renders before it has been visited or as a fallback
 * for another workspace tab.
 *
 * Uses a 140 ms cross-fade with 6 px vertical translate via `.workspace-tab-active`
 * (disabled completely under prefers-reduced-motion or data-perf="lite").
 */
export const WorkspaceViewport: React.FC<WorkspaceViewportProps> = ({
  activePage,
  suppressSwitchLog = false,
  renderHome,
  renderWorkspace,
}) => {
  const [visitedPages, setVisitedPages] = useState<WorkspacePage[]>(() => [activePage]);
  const [outgoingPage, setOutgoingPage] = useState<WorkspacePage | null>(null);
  const prevPageRef = useRef<WorkspacePage>(activePage);

  useEffect(() => {
    setVisitedPages((prev) => (prev.includes(activePage) ? prev : [...prev, activePage]));
  }, [activePage]);

  useEffect(() => {
    const prev = prevPageRef.current;
    if (prev !== activePage) {
      prevPageRef.current = activePage;
      if (!suppressSwitchLog) {
        markTabSwitchStart(prev, activePage);
      }
      const motionCfg = resolveMotionConfig();
      const rafId =
        !suppressSwitchLog && typeof window.requestAnimationFrame === 'function'
          ? window.requestAnimationFrame(() => recordTabSwitchEnd(prev, activePage))
          : 0;
      if (motionCfg.profile !== 'full') {
        setOutgoingPage(null);
        return () => {
          if (rafId && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(rafId);
          }
        };
      }
      setOutgoingPage(prev);
      const timer = window.setTimeout(() => {
        setOutgoingPage((curr) => (curr === prev ? null : curr));
      }, MOTION_DURATION.tabFade);
      return () => {
        if (rafId && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        }
        window.clearTimeout(timer);
      };
    }
    return undefined;
  }, [activePage, suppressSwitchLog]);

  const effectiveVisited = visitedPages.includes(activePage)
    ? visitedPages
    : [...visitedPages, activePage];

  return (
    <div className="relative flex-1 flex flex-col min-h-0 h-full w-full overflow-hidden">
      {effectiveVisited.map((page) => {
        const isActive = page === activePage;
        const isOutgoing = !isActive && page === outgoingPage;
        const slotClass = isActive
          ? 'workspace-tab-active relative z-10 flex-1 flex flex-col min-h-0 h-full w-full overflow-hidden'
          : isOutgoing
            ? 'workspace-tab-outgoing absolute inset-0 z-0 flex flex-col min-h-0 h-full w-full overflow-hidden'
            : 'workspace-tab-hidden';

        if (shouldRenderHomeView(page)) {
          return (
            <div
              key="library"
              data-workspace-slot="library"
              hidden={!isActive && !isOutgoing}
              aria-hidden={!isActive || undefined}
              className={slotClass}
            >
              {renderHome()}
            </div>
          );
        }

        const workspacePage = page as Exclude<WorkspacePage, 'library'>;
        return (
          <div
            key={workspacePage}
            data-workspace-slot={workspacePage}
            hidden={!isActive && !isOutgoing}
            aria-hidden={!isActive || undefined}
            className={slotClass}
          >
            <Suspense fallback={<TabPageSkeleton page={workspacePage} />}>
              {renderWorkspace(workspacePage, isActive)}
            </Suspense>
          </div>
        );
      })}
    </div>
  );
};
