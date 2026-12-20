import type { LibraryViewMode } from '../components/Topbar';

export interface SearchViewTransition {
  viewMode: LibraryViewMode;
  preSearchViewMode: LibraryViewMode | null;
}

/**
 * Keeps library search & FilterPanel results immediately visible even when the
 * user starts in Shelf or Author/Series Hub mode, and cleanly restores their
 * previous layout once search & filters are cleared.
 */
export function resolveSearchViewTransition(params: {
  currentViewMode: LibraryViewMode;
  preSearchViewMode: LibraryViewMode | null;
  hasActiveSearchOrFilter: boolean;
  currentFilter: string;
}): SearchViewTransition {
  const { currentViewMode, preSearchViewMode, hasActiveSearchOrFilter, currentFilter } = params;

  if (hasActiveSearchOrFilter) {
    if (currentViewMode === 'shelves' || currentViewMode === 'hubs' || currentViewMode === 'dashboard') {
      return {
        viewMode: 'grid',
        preSearchViewMode: preSearchViewMode ?? currentViewMode,
      };
    }
    return {
      viewMode: currentViewMode,
      preSearchViewMode,
    };
  }

  if (preSearchViewMode && currentFilter === 'all') {
    return {
      viewMode: preSearchViewMode,
      preSearchViewMode: null,
    };
  }

  return {
    viewMode: currentViewMode,
    preSearchViewMode: null,
  };
}
