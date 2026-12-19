import React, { Suspense, useEffect, useRef, useState } from 'react';
import { TabPageSkeleton } from '../components/TabPageSkeleton';
import { MOTION_DURATION } from './motion';

export type WorkspacePage = 'library' | 'vocab' | 'quotes' | 'curated' | 'genres' | 'bin';
export type BottomTabId = 'all' | 'reading' | 'vocab' | 'curated' | 'genres';

export function resolvePageForBottomTab(tab: BottomTabId): WorkspacePage {
  switch (tab) {
    case 'vocab':
      return 'vocab';
    case 'curated':
      return 'curated';
    case 'genres':
      return 'genres';
    case 'all':
    case 'reading':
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
 * Uses a 160 ms cross-fade with 6 px vertical translate via `.workspace-tab-active`
 * (and keeps the outgoing screen visible briefly during transition so there is never a blank frame).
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
      setOutgoingPage(prev);
      const timer = window.setTimeout(() => {
        setOutgoingPage((curr) => (curr === prev ? null : curr));
      }, MOTION_DURATION.tabFade);
      return () => window.clearTimeout(timer);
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
            ? 'absolute inset-0 z-0 flex flex-col min-h-0 h-full w-full overflow-hidden opacity-0 pointer-events-none transition-opacity duration-[160ms] ease-out'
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
