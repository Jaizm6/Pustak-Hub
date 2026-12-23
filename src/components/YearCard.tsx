import React, { memo, useCallback, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-react';
import type { Book } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import type { ActivityMap } from '../utils/dashboardSelectors';
import type { WeekStart } from '../utils/dashboardSettings';
import {
  buildDayDetail,
  buildYearAnalytics,
  getAvailableYears,
} from '../utils/calendarSelectors';
import { parseLocalDateKey } from '../utils/readingActivity';
import { DayDetailInline } from './DayDetailInline';
import { YearHeatmapGrid } from './YearHeatmapGrid';

interface YearCardProps {
  books: Book[];
  activityMap: ActivityMap;
  todayKey: string;
  weekStart: WeekStart;
  onOpenYearInBooks: (year: number) => void;
  onSelectBook: (book: Book, options?: { initialTab?: BookDetailTab }) => void;
}

export const YearCard: React.FC<YearCardProps> = memo(({
  books,
  activityMap,
  todayKey,
  weekStart,
  onOpenYearInBooks,
  onSelectBook,
}) => {
  const currentYear = parseLocalDateKey(todayKey).getFullYear();
  const availableYears = useMemo(
    () => getAvailableYears(books, activityMap, currentYear),
    [books, activityMap, currentYear]
  );

  const [selectedYear, setSelectedYear] = useState<number>(availableYears[0] ?? currentYear);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  // Clamp to an available year with data
  const effectiveYear = availableYears.includes(selectedYear)
    ? selectedYear
    : (availableYears[0] ?? currentYear);
  const yearIdx = availableYears.indexOf(effectiveYear);
  const canGoNewer = yearIdx > 0;
  const canGoOlder = yearIdx !== -1 && yearIdx < availableYears.length - 1;

  const analytics = useMemo(
    () =>
      buildYearAnalytics({
        books,
        activityMap,
        year: effectiveYear,
        todayKey,
        weekStart,
      }),
    [books, activityMap, effectiveYear, todayKey, weekStart]
  );

  const dayDetail = useMemo(
    () =>
      selectedDateKey
        ? buildDayDetail({
            books,
            activityMap,
            dateKey: selectedDateKey,
          })
        : null,
    [selectedDateKey, books, activityMap]
  );

  const handleDaySelect = useCallback((dateKey: string) => {
    setSelectedDateKey((prev) => (prev === dateKey ? null : dateKey));
  }, []);

  return (
    <section
      data-dashboard-card="year_analytics"
      data-year-card="true"
      className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 sm:p-3.5 space-y-2.5 min-w-0"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <span className="text-[var(--amber)] shrink-0 mr-0.5">
            <CalendarDays className="w-4 h-4" />
          </span>
          <h3 className="font-serif-title font-bold text-[14px] text-[var(--text)] truncate">
            {effectiveYear}
          </h3>
          {availableYears.length > 1 && (
            <>
              <button
                type="button"
                disabled={!canGoOlder}
                onClick={() => {
                  if (canGoOlder) {
                    setSelectedYear(availableYears[yearIdx + 1]);
                    setSelectedDateKey(null);
                  }
                }}
                aria-label="Previous year"
                className="m3-press min-w-[34px] min-h-[34px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!canGoNewer}
                onClick={() => {
                  if (canGoNewer) {
                    setSelectedYear(availableYears[yearIdx - 1]);
                    setSelectedDateKey(null);
                  }
                }}
                aria-label="Next year"
                className="m3-press min-w-[34px] min-h-[34px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenYearInBooks(effectiveYear)}
          className="m3-press min-h-[36px] px-2.5 rounded-lg text-[11.5px] font-semibold text-[var(--amber)] hover:bg-[var(--surface2)] inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <span>Year in Books</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Summary Numbers */}
      <div className="flex items-center gap-3 text-[12px] text-[var(--text3)] tabular-nums flex-wrap px-0.5">
        <span>
          <strong className="font-mono text-[var(--text)]">{analytics.booksFinished}</strong>{' '}
          {analytics.booksFinished === 1 ? 'book' : 'books'}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <strong className="font-mono text-[var(--text)]">
            {analytics.pagesRead.toLocaleString()}
          </strong>{' '}
          pages{analytics.pagesEstimated ? ' (est.)' : ''}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          <strong className="font-mono text-[var(--text)]">{analytics.activeDays}</strong> active days
        </span>
      </div>

      {/* 12-Month Mini Calendar Heatmap */}
      <YearHeatmapGrid
        blocks={analytics.heatmapBlocks}
        metric="books"
        selectedDateKey={selectedDateKey}
        onSelectDay={handleDaySelect}
        compact
      />

      {dayDetail && (
        <DayDetailInline
          detail={dayDetail}
          onSelectBook={onSelectBook}
          onClose={() => setSelectedDateKey(null)}
        />
      )}
    </section>
  );
});

YearCard.displayName = 'YearCard';
