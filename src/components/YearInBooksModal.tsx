import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowLeft, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Star, X } from 'lucide-react';
import type { Book } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import {
  buildDayDetail,
  buildYearAnalytics,
  getAvailableYears,
  getValidFinishDateKey,
} from '../utils/calendarSelectors';
import type { WeekStart } from '../utils/dashboardSettings';
import { useBookCover } from '../utils/fileStore';
import { parseLocalDateKey, toLocalDateKey, useReadingActivityState } from '../utils/readingActivity';
import { toProgressScale } from '../utils/uiAudit';
import { DayDetailInline } from './DayDetailInline';
import { YearHeatmapGrid } from './YearHeatmapGrid';

export interface YearInBooksModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  initialYear?: number;
  weekStart?: WeekStart;
  onSelectBook: (book: Book, options?: { initialTab?: BookDetailTab }) => void;
}

type FlatYearLogRow =
  | { kind: 'month_header'; key: string; monthIndex: number; label: string; count: number; pages: number; expanded: boolean }
  | { kind: 'undated_header'; key: string; count: number; expanded: boolean }
  | { kind: 'book'; key: string; book: Book; dated: boolean };

const LogCover: React.FC<{ book: Book }> = ({ book }) => {
  const { src } = useBookCover(book);
  return (
    <div className="w-9 h-[52px] rounded-[6px] overflow-hidden bg-[var(--surface3)] border border-[var(--border)]/60 shrink-0 flex items-center justify-center">
      {src ? (
        <img
          src={src}
          alt={book.title}
          width={36}
          height={52}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ) : (
        <BookOpen className="w-4 h-4 text-[var(--text3)]" />
      )}
    </div>
  );
};

export const YearInBooksModal: React.FC<YearInBooksModalProps> = ({
  isOpen,
  onClose,
  books,
  initialYear,
  weekStart = 1,
  onSelectBook,
}) => {
  const activityState = useReadingActivityState();
  const todayKey = toLocalDateKey(Date.now());
  const todayDt = parseLocalDateKey(todayKey);
  const currentYear = todayDt.getFullYear();
  const currentMonth = todayDt.getMonth();

  const availableYears = useMemo(
    () => getAvailableYears(books, activityState.entries, currentYear),
    [books, activityState.entries, currentYear]
  );

  const [selectedYear, setSelectedYear] = useState<number>(
    initialYear && availableYears.includes(initialYear)
      ? initialYear
      : (availableYears[0] ?? currentYear)
  );
  const [barMetric, setBarMetric] = useState<'books' | 'pages'>('books');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>(() => ({
    [`${initialYear ?? currentYear}-${currentMonth}`]: true,
  }));
  const [undatedExpanded, setUndatedExpanded] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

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
        activityMap: activityState.entries,
        year: effectiveYear,
        todayKey,
        weekStart,
      }),
    [books, activityState.entries, effectiveYear, todayKey, weekStart]
  );

  const dayDetail = useMemo(
    () =>
      selectedDateKey
        ? buildDayDetail({
            books,
            activityMap: activityState.entries,
            dateKey: selectedDateKey,
          })
        : null,
    [selectedDateKey, books, activityState.entries]
  );

  const toggleMonth = useCallback((monthIndex: number) => {
    const key = `${effectiveYear}-${monthIndex}`;
    setExpandedMonths((prev) => {
      const defaultOpen = effectiveYear === currentYear && monthIndex === currentMonth;
      const cur = prev[key] !== undefined ? prev[key] : defaultOpen;
      return { ...prev, [key]: !cur };
    });
  }, [effectiveYear, currentYear, currentMonth]);

  const flatRows = useMemo<FlatYearLogRow[]>(() => {
    const rows: FlatYearLogRow[] = [];
    for (const grp of analytics.monthGroups) {
      const key = `${effectiveYear}-${grp.monthIndex}`;
      const defaultOpen = effectiveYear === currentYear && grp.monthIndex === currentMonth;
      const expanded = expandedMonths[key] !== undefined ? expandedMonths[key] : defaultOpen;
      rows.push({
        kind: 'month_header',
        key: `mh:${key}`,
        monthIndex: grp.monthIndex,
        label: grp.label,
        count: grp.count,
        pages: grp.pages,
        expanded,
      });
      if (expanded) {
        for (const b of grp.books) {
          rows.push({ kind: 'book', key: `b:${grp.monthIndex}:${b.id}`, book: b, dated: true });
        }
      }
    }

    if (analytics.undatedFinishedCount > 0) {
      rows.push({
        kind: 'undated_header',
        key: 'undated_header',
        count: analytics.undatedFinishedCount,
        expanded: undatedExpanded,
      });
      if (undatedExpanded) {
        for (const b of analytics.undatedFinishedBooks) {
          rows.push({ kind: 'book', key: `ub:${b.id}`, book: b, dated: false });
        }
      }
    }
    return rows;
  }, [analytics.monthGroups, analytics.undatedFinishedBooks, analytics.undatedFinishedCount, effectiveYear, currentYear, currentMonth, expandedMonths, undatedExpanded]);

  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: (idx) => {
      const row = flatRows[idx];
      return row && row.kind === 'book' ? 68 : 48;
    },
    overscan: 8,
    useFlushSync: false,
  });

  if (!isOpen) return null;

  const maxBarValue = Math.max(
    1,
    ...analytics.monthlyBars.map((m) => (barMetric === 'books' ? m.books : m.pages))
  );

  return (
    <div
      data-year-in-books="true"
      className="fixed inset-0 z-50 bg-[var(--bg)] flex flex-col select-none"
    >
      {/* Top Header */}
      <header className="px-3 sm:px-6 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Go Back"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
          </button>
          <div className="min-w-0">
            <h2 className="font-serif-title font-bold text-[16px] text-[var(--text)] truncate">
              Year in Books
            </h2>
            <p className="text-[11px] text-[var(--text3)] truncate tabular-nums">
              {analytics.booksFinished} finished · {analytics.pagesRead.toLocaleString()} pages
              {analytics.pagesEstimated ? ' (est.)' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {availableYears.length > 1 && (
            <div className="flex items-center bg-[var(--surface2)] border border-[var(--border)] rounded-xl">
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
                className="m3-press min-w-[36px] min-h-[36px] rounded-l-xl text-[var(--text2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-[12.5px] font-mono font-bold text-[var(--text)] tabular-nums">
                {effectiveYear}
              </span>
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
                className="m3-press min-w-[36px] min-h-[36px] rounded-r-xl text-[var(--text2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          {availableYears.length <= 1 && (
            <span className="px-2.5 text-[13px] font-mono font-bold text-[var(--amber)] tabular-nums">
              {effectiveYear}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Year in Books"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Scrollable Body (drives virtualized Year Log below) */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain touch-pan-y"
      >
        <div className="w-full max-w-3xl mx-auto p-3.5 sm:p-5 space-y-5 pb-12">
          {/* Totals Grid */}
          <section className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--text3)]">Books finished</div>
                <div className="text-[20px] font-black font-mono text-[var(--text)]">
                  {analytics.booksFinished}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">
                  Pages{analytics.pagesEstimated ? ' (est.)' : ''}
                </div>
                <div className="text-[20px] font-black font-mono text-[var(--text)]">
                  {analytics.pagesRead.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Active days</div>
                <div className="text-[20px] font-black font-mono text-[var(--amber)]">
                  {analytics.activeDays}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Best streak</div>
                <div className="text-[20px] font-black font-mono text-[var(--sage)]">
                  {analytics.bestStreak}d
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Best month</div>
                <div className="text-[15px] font-bold text-[var(--text)] truncate">
                  {analytics.bestMonth
                    ? `${analytics.bestMonth.label} (${analytics.bestMonth.books})`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Monthly avg</div>
                <div className="text-[15px] font-bold font-mono text-[var(--text)]">
                  {analytics.monthlyAverageBooks.toFixed(1)} /mo
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Avg rating</div>
                <div className="text-[15px] font-bold font-mono text-[var(--text)]">
                  {analytics.averageRating !== null
                    ? `${analytics.averageRating.toFixed(2)} (${analytics.ratedCount})`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text3)]">Undated</div>
                <div className="text-[15px] font-bold font-mono text-[var(--text2)]">
                  {analytics.undatedFinishedCount}
                </div>
              </div>
            </div>

            {analytics.topGenres.length > 0 && (
              <div className="pt-2 border-t border-[var(--border)]/60 flex items-center gap-x-3 gap-y-1 flex-wrap text-[12px] text-[var(--text2)]">
                <span className="text-[11px] font-semibold text-[var(--text3)]">Top genres:</span>
                {analytics.topGenres.map((g, idx) => (
                  <React.Fragment key={g.genre}>
                    {idx > 0 && <span aria-hidden="true" className="text-[var(--text3)]">·</span>}
                    <span className="tabular-nums">
                      {g.genre} <span className="font-mono text-[var(--text3)]">({g.count})</span>
                    </span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </section>

          {/* 12-Month Heatmap */}
          <section className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif-title font-bold text-[14px] text-[var(--text)]">
                {effectiveYear} Activity
              </h3>
              <span className="text-[11px] text-[var(--text3)]">Tap any day for details</span>
            </div>
            <YearHeatmapGrid
              blocks={analytics.heatmapBlocks}
              metric={barMetric}
              selectedDateKey={selectedDateKey}
              onSelectDay={(d) => setSelectedDateKey((prev) => (prev === d ? null : d))}
            />
            {dayDetail && (
              <DayDetailInline
                detail={dayDetail}
                onSelectBook={(b, opts) => {
                  onSelectBook(b, opts);
                  onClose();
                }}
                onClose={() => setSelectedDateKey(null)}
              />
            )}
          </section>

          {/* Monthly Bars Chart (Jan..Dec) */}
          <section className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3.5 sm:p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif-title font-bold text-[14px] text-[var(--text)]">
                By Month
              </h3>
              <div
                role="tablist"
                aria-label="Chart metric"
                className="flex items-center p-0.5 rounded-[10px] bg-[var(--surface2)] border border-[var(--border)]"
              >
                {(['books', 'pages'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={barMetric === m}
                    onClick={() => setBarMetric(m)}
                    className={`m3-press min-h-[28px] px-2.5 rounded-[7px] text-[11px] font-bold transition-[transform,opacity] cursor-pointer ${
                      barMetric === m
                        ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                        : 'text-[var(--text2)] hover:text-[var(--text)]'
                    }`}
                  >
                    {m === 'books' ? 'Books' : 'Pages'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-12 gap-1 items-end h-32 pt-2">
              {analytics.monthlyBars.map((bar) => {
                const value = barMetric === 'books' ? bar.books : bar.pages;
                const pct = value > 0 ? Math.max(8, Math.round((value / maxBarValue) * 100)) : 0;
                return (
                  <div key={bar.monthIndex} className="flex flex-col items-center gap-1 h-full justify-end min-w-0">
                    <span className="text-[9.5px] font-mono text-[var(--text3)] tabular-nums truncate w-full text-center">
                      {value > 0 ? value : ''}
                    </span>
                    <div className="w-full flex-1 bg-[var(--surface2)] rounded-[5px] overflow-hidden flex items-end">
                      <div
                        className="w-full h-full origin-bottom bg-[var(--amber)] rounded-[5px] transition-transform duration-200"
                        style={{ transform: `scaleY(${toProgressScale(pct)})` }}
                      />
                    </div>
                    <span className="text-[10px] text-[var(--text3)] truncate w-full text-center">
                      {bar.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Virtualized Year Log */}
          <section className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif-title font-bold text-[14px] text-[var(--text)]">
                Year Log
              </h3>
              <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                {analytics.booksFinished} dated
              </span>
            </div>

            {analytics.undatedFinishedCount > 0 && (
              <p className="text-[11.5px] text-[var(--text3)]">
                {analytics.undatedFinishedCount} finished{' '}
                {analytics.undatedFinishedCount === 1 ? 'book has' : 'books have'} no date
                (not counted in monthly numbers).
              </p>
            )}

            {flatRows.length === 0 ? (
              <p className="py-6 text-center text-[12.5px] text-[var(--text3)]">
                No finished books recorded in {effectiveYear}.
              </p>
            ) : (
              <div
                style={{
                  height: `${virtualizer.getTotalSize()}px`,
                  position: 'relative',
                  width: '100%',
                }}
              >
                {virtualizer.getVirtualItems().map((vItem) => {
                  const row = flatRows[vItem.index];
                  if (!row) return null;

                  return (
                    <div
                      key={row.key}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translate3d(0, ${vItem.start}px, 0)`,
                      }}
                    >
                      {row.kind === 'month_header' ? (
                        <button
                          type="button"
                          onClick={() => toggleMonth(row.monthIndex)}
                          className="m3-press w-full h-[44px] px-2 rounded-[10px] hover:bg-[var(--surface2)] flex items-center justify-between gap-2 text-left cursor-pointer border-b border-[var(--border)]/50"
                        >
                          <span className="text-[13px] font-bold text-[var(--text)] tabular-nums">
                            {row.label} — {row.count} {row.count === 1 ? 'book' : 'books'}
                          </span>
                          <span className="flex items-center gap-1.5 text-[11px] font-mono text-[var(--text3)] tabular-nums">
                            {row.pages > 0 && <span>{row.pages.toLocaleString()}p</span>}
                            <ChevronDown
                              className={`w-4 h-4 transition-transform duration-150 ${
                                row.expanded ? 'rotate-180' : ''
                              }`}
                            />
                          </span>
                        </button>
                      ) : row.kind === 'undated_header' ? (
                        <button
                          type="button"
                          onClick={() => setUndatedExpanded((v) => !v)}
                          className="m3-press w-full h-[44px] px-2 mt-1 rounded-[10px] hover:bg-[var(--surface2)] flex items-center justify-between gap-2 text-left cursor-pointer border-b border-[var(--border)]/50"
                        >
                          <span className="text-[13px] font-bold text-[var(--text2)] tabular-nums">
                            Undated — {row.count} {row.count === 1 ? 'book' : 'books'}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-[var(--text3)] transition-transform duration-150 ${
                              row.expanded ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSelectBook(row.book);
                            onClose();
                          }}
                          className="m3-press w-full h-[64px] px-2 rounded-[10px] hover:bg-[var(--surface2)]/70 flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <LogCover book={row.book} />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-[13px] font-bold text-[var(--text)] truncate">
                              {row.book.title}
                            </div>
                            <div className="text-[11.5px] text-[var(--text3)] truncate">
                              {row.book.author || 'Unknown author'}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text3)] tabular-nums flex items-center gap-1.5">
                              <span>
                                {row.dated ? getValidFinishDateKey(row.book) : 'No date'}
                              </span>
                              {(row.book.totalPages || row.book.pagesRead) > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{row.book.totalPages || row.book.pagesRead}p</span>
                                </>
                              )}
                              {row.book.rating > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-0.5 text-[var(--amber)]">
                                    <Star className="w-3 h-3 fill-current" />
                                    {row.book.rating}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
