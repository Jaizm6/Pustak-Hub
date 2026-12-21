import React, { Suspense, useEffect, useRef, useState } from 'react';
import { TabPageSkeleton } from '../components/TabPageSkeleton';
import { MOTION_DURATION, resolveMotionConfig } from './motion';
import { markTabSwitchStart, recordTabSwitchEnd } from './diagnosticsCapture';

export type WorkspacePage = 'library' | 'vocab' | 'quotes' | 'curated' | 'genres' | 'bin';
export type BottomTabId = 'dashboard' | 'library' | 'vocab' | 'curated' | 'genres';
export type LegacyBottomTabId = 'all' | 'reading';

export interface MigratedBottomTab {
  tab: BottomTabId;
  filter?: string;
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
  'vocab',
  'curated',
  'genres',
] as const;

/**
 * Computes the active slot index (0..4) for the icon-only bottom bar sliding pill:
 * 0 = Dashboard, 1 = Library, 2 = Cards/Vocab, 3 = Curated, 4 = Genre, -1 = none.
 */
export function getActiveBottomTabIndex(params: {
  activePage: WorkspacePage;
  currentViewMode: string;
  currentFilter: string;
  hasVocabAction?: boolean;
}): number {
  const { activePage, currentViewMode, currentFilter, hasVocabAction = true } = params;
  if (activePage === 'library' && currentViewMode === 'dashboard') return 0;
  if (activePage === 'vocab' || (!hasVocabAction && activePage === 'library' && currentFilter === 'planned')) return 2;
  if (activePage === 'curated' || (activePage === 'library' && currentFilter.startsWith('shelf:'))) return 3;
  if (activePage === 'genres' || (activePage === 'library' && currentFilter.startsWith('genre:'))) return 4;
  if (
    activePage === 'library' &&
    currentViewMode !== 'dashboard' &&
    !currentFilter.startsWith('shelf:') &&
    !currentFilter.startsWith('genre:')
  ) {
    return 1;
  }
  return -1;
}

/**
 * Safely migrates legacy bottom-tab IDs without resetting user settings:
 * - 'all' -> 'library' (keeps last used status tab)
 * - 'reading' -> 'library' with status filter 'reading'
 */
export function migrateLegacyBottomTabId(rawId: unknown): MigratedBottomTab {
  if (rawId === 'all') return { tab: 'library' };
  if (rawId === 'reading') return { tab: 'library', filter: 'reading' };
  if (
    rawId === 'dashboard' ||
    rawId === 'library' ||
    rawId === 'vocab' ||
    rawId === 'curated' ||
    rawId === 'genres'
  ) {
    return { tab: rawId };
  }
  return { tab: 'library' };
}

export function resolvePageForBottomTab(tab: BottomTabId | LegacyBottomTabId): WorkspacePage {
  const migrated = migrateLegacyBottomTabId(tab).tab;
  switch (migrated) {
    case 'vocab':
      return 'vocab';
    case 'curated':
      return 'curated';
    case 'genres':
      return 'genres';
    case 'dashboard':
    case 'library':
    default:
      return 'library';
  }
}

export function shouldRenderHomeView(activePage: WorkspacePage): boolean {
  return activePage === 'library';
}

interface WorkspaceViewportProps {
  activePage: WorkspacePage;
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
      markTabSwitchStart(prev, activePage);
      const motionCfg = resolveMotionConfig();
      const rafId =
        typeof window.requestAnimationFrame === 'function'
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
  }, [activePage]);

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
