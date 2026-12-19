import React from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import { GLOBAL_GENRES } from '../utils/genres';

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
}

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
}) => {
  const allGenreOptions = Array.from(new Set([...availableGenres, ...GLOBAL_GENRES])).sort();
  return (
    <div className="m3-animate-in bg-[var(--surface2)] border-b border-[var(--border)] px-[max(var(--page-px,12px),env(safe-area-inset-left,0px))] py-[var(--row-py,6px)] text-[12px] select-none">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {/* Filters Controls Grid */}
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[var(--amber)] font-semibold text-[11px] mr-0.5">
            <Filter className="w-3.5 h-3.5" />
            <span>Filter & Sort:</span>
          </div>

          {/* Sort By Dropdown */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => onSortByChange(e.target.value)}
              className="m3-press appearance-none bg-[var(--surface)] border border-[var(--amber-dim)] rounded-full px-3 py-1.5 text-[11px] font-semibold text-[var(--amber)] focus:border-[var(--amber)] outline-none cursor-pointer"
            >
              <option value="added">Sort: Recently Added</option>
              <option value="title">Sort: Title A to Z (A–Z)</option>
              <option value="title_desc">Sort: Title Z to A (Z–A)</option>
              <option value="author">Sort: Author A to Z</option>
              <option value="author_desc">Sort: Author Z to A</option>
              <option value="progress">Sort: Reading Progress</option>
              <option value="rating">Sort: Personal Rating</option>
              <option value="start">Sort: Start Date</option>
            </select>
          </div>

          {/* Personal Stars Filter */}
          <div className="relative">
            <select
              value={personalRatingFilter}
              onChange={(e) => onPersonalRatingChange(e.target.value)}
              className="m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 py-1.5 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)]"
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
              className="m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 py-1.5 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)]"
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
              className="m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 py-1.5 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)]"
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
              className="m3-press appearance-none bg-[var(--surface)] border border-[var(--border)] rounded-full px-3 py-1.5 text-[11px] text-[var(--text2)] focus:border-[var(--amber)] outline-none cursor-pointer hover:border-[var(--border2)]"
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

        {/* Clear All Filters Button */}
        {activeFilterCount > 0 && (
          <button
            onClick={onClearAll}
            className="m3-press flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--amber)]/15 border border-[var(--amber)]/30 text-[11px] text-[var(--amber)] hover:text-[var(--amber-light)] font-bold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset ({activeFilterCount})</span>
          </button>
        )}
      </div>
    </div>
  );
};
