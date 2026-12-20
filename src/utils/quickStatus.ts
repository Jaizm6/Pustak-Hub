/**
 * Pure builder for the compact Quick Status chips inside the side panel.
 * Uses the exact same statuses, colours, counts, and filter targets as the library status tabs.
 */

export interface QuickStatusChip {
  id: 'all' | 'reading' | 'planned' | 'completed' | 'paused' | 'quotes' | 'genres';
  shortLabel: string;
  fullLabel: string;
  count: number;
  color: string;
  isActive: boolean;
}

export function buildQuickStatusChips(params: {
  counts: Record<string, number>;
  quotesCount: number;
  genreCount: number;
  activePage: string;
  currentFilter: string;
}): QuickStatusChip[] {
  const { counts, quotesCount, genreCount, activePage, currentFilter } = params;
  return [
    {
      id: 'all',
      shortLabel: 'All',
      fullLabel: 'All Books',
      count: counts['all'] || 0,
      color: '#F43F5E',
      isActive: activePage === 'library' && currentFilter === 'all',
    },
    {
      id: 'reading',
      shortLabel: 'Reading',
      fullLabel: 'Reading',
      count: counts['reading'] || 0,
      color: '#F97316',
      isActive: activePage === 'library' && currentFilter === 'reading',
    },
    {
      id: 'planned',
      shortLabel: 'To Read',
      fullLabel: 'To Read',
      count: counts['planned'] || 0,
      color: '#EAB308',
      isActive: activePage === 'library' && currentFilter === 'planned',
    },
    {
      id: 'completed',
      shortLabel: 'Done',
      fullLabel: 'Finished',
      count: counts['completed'] || 0,
      color: '#10B981',
      isActive: activePage === 'library' && currentFilter === 'completed',
    },
    {
      id: 'paused',
      shortLabel: 'Hold',
      fullLabel: 'On Hold',
      count: counts['paused'] || 0,
      color: '#0EA5E9',
      isActive: activePage === 'library' && currentFilter === 'paused',
    },
    {
      id: 'quotes',
      shortLabel: 'Quotes',
      fullLabel: 'Quotes',
      count: quotesCount,
      color: '#8B5CF6',
      isActive: activePage === 'quotes',
    },
    {
      id: 'genres',
      shortLabel: 'Genres',
      fullLabel: 'Genres',
      count: genreCount,
      color: '#64748B',
      isActive: activePage === 'genres',
    },
  ];
}
