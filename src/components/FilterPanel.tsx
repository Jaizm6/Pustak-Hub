import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Filter, RotateCcw, X } from 'lucide-react';
import { GLOBAL_GENRES } from '../utils/genres';
import { BottomSheet } from './BottomSheet';

interface FilterPanelProps {
  sortBy: string;
  onSortByChange: (val: string) => void;
  personalRatingFilter: string;
  onPersonalRatingChange: (val: string) => void;
  goodreadsRatingFilter: string;
  onGoodreadsRatingChange: (val: string) => void;
  yearFilter: string;
  onYearChange: (val: string) => void;
  genreFilter: string;
  onGenreChange: (val: string) => void;
  availableGenres: string[];
  availableYears: string[];
  onClearAll: () => void;
  activeFilterCount: number;
  isOpen?: boolean;
  onClose?: () => void;
}

const useIsCompactViewport = (): boolean => {
  const [isCompact, setIsCompact] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsCompact(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return isCompact;
};

export const FilterPanel: React.FC<FilterPanelProps> = ({
  sortBy,
  onSortByChange,
  personalRatingFilter,
  onPersonalRatingChange,
  goodreadsRatingFilter,
  onGoodreadsRatingChange,
  yearFilter,
  onYearChange,
  genreFilter,
  onGenreChange,
  availableGenres,
  availableYears,
  onClearAll,
  activeFilterCount,
  isOpen = true,
  onClose,
}) => {
  const isCompact = useIsCompactViewport();
  const allGenreOptions = Array.from(new Set([...availableGenres, ...GLOBAL_GENRES])).sort();

  const controls = (isSheet: boolean) => (
    <div
      className={
        isSheet
          ? 'space-y-3 p-4 text-[12px] select-none'
          : 'flex flex-wrap items-center justify-between gap-1.5'
      }
    >
      <div
        className={
          isSheet
            ? 'grid grid-cols-1 gap-2.5'
            : 'flex flex-wrap items-center gap-1.5 flex-1 min-w-0'
        }
      >
        {!isSheet && (
          <div className="flex items-center gap-1.5 text-[var(--amber)] font-semibold text-[11px] mr-0.5">
            <Filter className="w-3.5 h-3.5" />
            <span>Filter & Sort:</span>
          </div>
        )}

        {/* Sort By Dropdown */}
        <div className="relative">
          <select
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value)}
            aria-label="Sort books"
            className={`m3-press appearance-none bg-[var(--surface)] border border-[var(--amber-dim)] rounded-full px-3 text-[11px] font-semibold text-[var(--amber)] focus:border-[var(--amber)] outline-none cursor-pointer ${
              isSheet ? 'w-full min-h-[44px]' : 'py-1.5'
            }`}
          >
            <option value="added">Sort: Recently Added</option>
            <option value="title">Sort: Title A to Z (A–Z)</option>
            <option value="title_desc">Sort: Title Z to A (Z–A)</option>
            <option value="author">Sort: Author A to Z</option>
            <option value="author_desc">Sort: Author Z to A</option>
            <option value="progress">Sort: Reading Progress</option>
            <option value="rating">Sort: Personal Rating</option>
            <option value="start">Sort: Start Date</option>
            <option value="finish">Sort: Finish Date</option>
          </select>
        </div>

        {/* Personal Stars Filter */}
        <div className="relative">
          <select
            value={personalRatingFilter}
            onChange={(e) => onPersonalRatingChange(e.target.value)}
            aria-label="Filter by personal rating"
            className={`m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)] ${
              isSheet ? 'w-full min-h-[44px]' : 'py-1.5'
            }`}
          >
            <option value="all">Personal Rating: All</option>
            <option value="5">Personal: ★★★★★ (5 Stars)</option>
            <option value="4+">Personal: ★★★★☆+ (4+ Stars)</option>
            <option value="3+">Personal: ★★★☆☆+ (3+ Stars)</option>
            <option value="0">Personal: Unrated</option>
          </select>
        </div>

        {/* Goodreads Rating Filter */}
        <div className="relative">
          <select
            value={goodreadsRatingFilter}
            onChange={(e) => onGoodreadsRatingChange(e.target.value)}
            aria-label="Filter by Goodreads rating"
            className={`m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)] ${
              isSheet ? 'w-full min-h-[44px]' : 'py-1.5'
            }`}
          >
            <option value="all">Goodreads: All</option>
            <option value="4.5+">Goodreads: 4.5+ ★</option>
            <option value="4.0+">Goodreads: 4.0+ ★</option>
            <option value="3.5+">Goodreads: 3.5+ ★</option>
          </select>
        </div>

        {/* Year Filter */}
        <div className="relative">
          <select
            value={yearFilter}
            onChange={(e) => onYearChange(e.target.value)}
            aria-label="Filter by year"
            className={`m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)] ${
              isSheet ? 'w-full min-h-[44px]' : 'py-1.5'
            }`}
          >
            <option value="all">Year: All Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Year: {yr}
              </option>
            ))}
            <option value="older">Year: Older / Classics</option>
          </select>
        </div>

        {/* Genre / Category Filter */}
        <div className="relative">
          <select
            value={genreFilter}
            onChange={(e) => onGenreChange(e.target.value)}
            aria-label="Filter by genre"
            className={`m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)] ${
              isSheet ? 'w-full min-h-[44px]' : 'py-1.5'
            }`}
          >
            <option value="all">Genre: All Genres</option>
            {allGenreOptions.map((g) => (
              <option key={g} value={g}>
                Genre: {g}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Actions */}
      {isSheet ? (
        <div className="flex items-center gap-2 pt-1">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="m3-press min-h-[44px] flex-1 flex items-center justify-center gap-1.5 px-3 rounded-full bg-[var(--amber)]/15 border border-[var(--amber)]/30 text-[12px] text-[var(--amber)] font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ({activeFilterCount})</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="m3-press min-h-[44px] flex-1 px-4 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-[12px] font-bold cursor-pointer"
            >
              Done
            </button>
          )}
        </div>
      ) : (
        activeFilterCount > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="m3-press flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--amber)]/15 border border-[var(--amber)]/30 text-[11px] text-[var(--amber)] hover:text-[var(--amber-light)] font-bold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset ({activeFilterCount})</span>
          </button>
        )
      )}
    </div>
  );

  // Mobile (< 640px): spring slide-up BottomSheet with drag-to-dismiss
  if (isCompact && onClose) {
    if (!isOpen || typeof document === 'undefined') return null;
    return createPortal(
      <BottomSheet
        onClose={onClose}
        ariaLabel="Filter and sort books"
        zIndexClassName="z-[140]"
        maxWidthClassName="max-w-lg"
        dataAttr={{ 'data-filter-sheet': 'true' }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Filter and sort"
          className="bg-[var(--surface2)] border-t border-[var(--border)] rounded-t-[24px] shadow-2xl overflow-hidden"
        >
          <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[var(--amber)]">
              <Filter className="w-4 h-4" />
              <h2 className="font-serif-title font-bold text-[15px] text-[var(--text)]">
                Filter & Sort
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close filters"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 -mr-2 rounded-full text-[var(--text2)] hover:bg-[var(--surface)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {controls(true)}
        </div>
      </BottomSheet>,
      document.body
    );
  }

  // Tablet / Desktop (sm+): smooth grid-template-rows expand/collapse
  const inlineOpen = isOpen || activeFilterCount > 0;
  return (
    <div
      className="motion-collapse"
      data-open={inlineOpen ? 'true' : 'false'}
      aria-hidden={!inlineOpen}
    >
      <div className="motion-collapse-inner">
        <div className="bg-[var(--surface2)] border-b border-[var(--border)] px-[max(var(--page-px,12px),env(safe-area-inset-left,0px))] py-[var(--row-py,6px)] text-[12px] select-none">
          {controls(false)}
        </div>
      </div>
    </div>
  );
};
