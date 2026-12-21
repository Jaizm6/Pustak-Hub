/**
 * Pure builder for the compact Quick Status chips inside the side panel.
 * Uses the exact same statuses, colours, counts, and filter targets as the library status tabs.
 */

/**
 * Single shared status-color token map used by the library status tab row
 * and any status indicator across the app (exact colours from the former Quick Status chips).
 */
export const STATUS_COLOR_MAP = {
  all: '#F43F5E',
  reading: '#F97316',
  planned: '#EAB308',
  completed: '#10B981',
  paused: '#0EA5E9',
  favorites: '#EC4899',
  quotes: '#8B5CF6',
  genres: '#64748B',
} as const;

export type StatusColorKey = keyof typeof STATUS_COLOR_MAP;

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
      color: STATUS_COLOR_MAP.all,
      isActive: activePage === 'library' && currentFilter === 'all',
    },
    {
      id: 'reading',
      shortLabel: 'Reading',
      fullLabel: 'Reading',
      count: counts['reading'] || 0,
      color: STATUS_COLOR_MAP.reading,
      isActive: activePage === 'library' && currentFilter === 'reading',
    },
    {
      id: 'planned',
      shortLabel: 'To Read',
      fullLabel: 'To Read',
      count: counts['planned'] || 0,
      color: STATUS_COLOR_MAP.planned,
      isActive: activePage === 'library' && currentFilter === 'planned',
    },
    {
      id: 'completed',
      shortLabel: 'Done',
      fullLabel: 'Finished',
      count: counts['completed'] || 0,
      color: STATUS_COLOR_MAP.completed,
      isActive: activePage === 'library' && currentFilter === 'completed',
    },
    {
      id: 'paused',
      shortLabel: 'Hold',
      fullLabel: 'On Hold',
      count: counts['paused'] || 0,
      color: STATUS_COLOR_MAP.paused,
      isActive: activePage === 'library' && currentFilter === 'paused',
    },
    {
      id: 'quotes',
      shortLabel: 'Quotes',
      fullLabel: 'Quotes',
      count: quotesCount,
      color: STATUS_COLOR_MAP.quotes,
      isActive: activePage === 'quotes',
    },
    {
      id: 'genres',
      shortLabel: 'Genres',
      fullLabel: 'Genres',
      count: genreCount,
      color: STATUS_COLOR_MAP.genres,
      isActive: activePage === 'genres',
    },
  ];
}
