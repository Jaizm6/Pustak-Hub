import React, { Suspense, useEffect, useState } from 'react';
import { TabPageSkeleton } from '../components/TabPageSkeleton';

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
 */
export const WorkspaceViewport: React.FC<WorkspaceViewportProps> = ({
  activePage,
  renderHome,
  renderWorkspace,
}) => {
  const [visitedPages, setVisitedPages] = useState<WorkspacePage[]>(() => [activePage]);

  useEffect(() => {
    setVisitedPages((prev) => (prev.includes(activePage) ? prev : [...prev, activePage]));
  }, [activePage]);

  const effectiveVisited = visitedPages.includes(activePage)
    ? visitedPages
    : [...visitedPages, activePage];

  return (
    <>
      {effectiveVisited.map((page) => {
        const isActive = page === activePage;
        const slotClass = isActive ? 'contents' : 'workspace-tab-hidden';

        if (shouldRenderHomeView(page)) {
          return (
            <div
              key="library"
              data-workspace-slot="library"
              hidden={!isActive}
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
            hidden={!isActive}
            aria-hidden={!isActive || undefined}
            className={slotClass}
          >
            <Suspense fallback={<TabPageSkeleton page={workspacePage} />}>
              {renderWorkspace(workspacePage, isActive)}
            </Suspense>
          </div>
        );
      })}
    </>
  );
};
