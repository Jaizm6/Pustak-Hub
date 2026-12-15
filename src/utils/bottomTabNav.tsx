import React, { Suspense } from 'react';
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
  renderWorkspace: (page: Exclude<WorkspacePage, 'library'>) => React.ReactNode;
}

/**
 * Guarantees that the Home library screen NEVER renders as a fallback while a
 * non-Home workspace tab is active or suspended.
 */
export const WorkspaceViewport: React.FC<WorkspaceViewportProps> = ({
  activePage,
  renderHome,
  renderWorkspace,
}) => {
  if (shouldRenderHomeView(activePage)) {
    return <>{renderHome()}</>;
  }

  const workspacePage = activePage as Exclude<WorkspacePage, 'library'>;
  return (
    <Suspense fallback={<TabPageSkeleton page={workspacePage} />}>
      {renderWorkspace(workspacePage)}
    </Suspense>
  );
};
