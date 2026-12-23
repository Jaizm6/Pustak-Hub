import React, { useState, useMemo } from 'react';
import { toProgressScale } from '../utils/uiAudit';
import { ArrowLeft, X, Flame, Clock, Layers, TrendingUp, ChevronRight, AlertCircle, CalendarDays } from 'lucide-react';
import { Book } from '../types/book';
import { toLocalDateKey, useReadingActivityState } from '../utils/readingActivity';
import {
  computeReadingPace,
  computeStreaks,
  selectLibraryBreakdown,
  selectSeriesNextUp,
  selectYourWeek,
} from '../utils/dashboardSelectors';

interface ReadingInsightsModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  onSelectBook: (book: Book) => void;
  onOpenYearInBooks?: (year?: number) => void;
}

export const ReadingInsightsModal: React.FC<ReadingInsightsModalProps> = ({
  isOpen,
  onClose,
  books,
  onSelectBook,
  onOpenYearInBooks,
}) => {
  const [activeTab, setActiveTab] = useState<'analytics' | 'series'>('analytics');
  const activityState = useReadingActivityState();
  const todayKey = toLocalDateKey(Date.now());

  const stats = useMemo(() => {
    const breakdown = selectLibraryBreakdown(books);
    const streak = computeStreaks(activityState.entries, todayKey);
    const pace = computeReadingPace(activityState.entries, todayKey);
    const week = selectYourWeek(books, activityState.entries, todayKey);
    const series = selectSeriesNextUp(books);
    return { breakdown, streak, pace, week, series };
  }, [books, activityState.entries, todayKey]);

  if (!isOpen) return null;

  const { breakdown, streak, pace, week, series } = stats;
  const maxDayPages = Math.max(...week.days.map((d) => d.pages), 1);
  const totalHours = Math.floor(breakdown.totalMinutesLogged / 60);
  const remainingMins = breakdown.totalMinutesLogged % 60;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 select-none">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go Back"
              title="Go Back"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <div className="min-w-0">
              <h3 className="font-serif-title font-bold text-[15px] text-[var(--text)] truncate">
                Reading Insights &amp; Series
              </h3>
              <p className="text-[11px] text-[var(--text3)] truncate">
                Calculated from your real library &amp; daily reading log
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close insights"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 -mr-2 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-4 sm:px-6 py-2 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            className={`m3-press min-h-[38px] px-3.5 py-1.5 rounded-xl text-[12px] font-semibold transition-[transform,opacity] cursor-pointer ${
              activeTab === 'analytics'
                ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            Analytics &amp; Streak
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('series')}
            className={`m3-press min-h-[38px] px-3.5 py-1.5 rounded-xl text-[12px] font-semibold transition-[transform,opacity] flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'series'
                ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Series ({series.length})
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-8 space-y-4">
          {activeTab === 'analytics' ? (
            <>
              {onOpenYearInBooks && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenYearInBooks();
                  }}
                  className="m3-press w-full p-3.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber)]/60 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
                      <CalendarDays className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold text-[var(--text)] truncate">
                        Year in Books
                      </div>
                      <div className="text-[11px] text-[var(--text3)] truncate">
                        12-month heatmap, monthly bars &amp; full reading log
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[var(--text3)] shrink-0" />
                </button>
              )}

              {/* Real Streak, Logged Time & Pace Banners */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-[var(--surface2)] border border-[var(--amber)]/35 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
                    <Flame className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase font-bold tracking-wider text-[var(--amber)]">
                      Reading Streak
                    </span>
                    <h4 className="text-[20px] font-black text-[var(--text)] font-mono leading-tight tabular-nums">
                      {streak.currentStreak} {streak.currentStreak === 1 ? 'Day' : 'Days'}
                    </h4>
                    <p className="text-[11px] text-[var(--text3)] tabular-nums">
                      Best: {streak.bestStreak}d · {streak.totalActiveDays} active
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--sage)]/15 text-[var(--sage)] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase font-bold tracking-wider text-[var(--text3)]">
                      Time Logged
                    </span>
                    <h4 className="text-[20px] font-black text-[var(--text)] font-mono leading-tight tabular-nums">
                      {breakdown.hasLoggedMinutes ? `${totalHours}h ${remainingMins}m` : '—'}
                    </h4>
                    <p className="text-[11px] text-[var(--text3)] tabular-nums">
                      {breakdown.hasLoggedMinutes
                        ? `${breakdown.totalPagesRead.toLocaleString()} pages read`
                        : 'Log reading time to see total'}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--blue)]/15 text-[var(--blue)] flex items-center justify-center shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] uppercase font-bold tracking-wider text-[var(--text3)]">
                      30-Day Pace
                    </span>
                    <h4 className="text-[20px] font-black text-[var(--text)] font-mono leading-tight tabular-nums">
                      {pace.hasEnoughData && pace.pagesPerActiveDay !== null
                        ? `${Math.round(pace.pagesPerActiveDay)} p/day`
                        : '—'}
                    </h4>
                    <p className="text-[11px] text-[var(--text3)]">
                      {pace.hasEnoughData
                        ? `Across ${pace.activeDays} active days`
                        : pace.emptyMessage}
                    </p>
                  </div>
                </div>
              </div>

              {/* Last 7 Days Real Reading Activity Bar Chart */}
              <div className="p-4 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-[14px] text-[var(--text)]">Last 7 Days</h4>
                    <p className="text-[11px] text-[var(--text3)]">Pages logged per local day</p>
                  </div>
                  <span className="text-[12px] font-mono font-bold text-[var(--amber)] tabular-nums">
                    {week.weekPagesTotal.toLocaleString()} pages
                  </span>
                </div>

                {week.activeDaysCount === 0 ? (
                  <div className="py-6 text-center text-[12px] text-[var(--text3)]">
                    No pages logged in the last 7 days yet. Update a book&apos;s progress to start tracking.
                  </div>
                ) : (
                  <div className="grid grid-cols-7 gap-2 pt-1 items-end h-28">
                    {week.days.map((item) => {
                      const heightPercent =
                        item.pages > 0 ? Math.max(12, Math.round((item.pages / maxDayPages) * 100)) : 4;
                      return (
                        <div key={item.date} className="flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                            {item.pages > 0 ? item.pages : ''}
                          </span>
                          <div className="w-full bg-[var(--surface3)] rounded-lg overflow-hidden flex items-end h-16">
                            <div
                              className={`w-full h-full origin-bottom rounded-lg transition-transform duration-300 ${
                                item.pages > 0 ? 'bg-[var(--amber)]' : 'bg-transparent'
                              }`}
                              style={{ transform: `scaleY(${toProgressScale(heightPercent)})` }}
                            />
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              item.isToday ? 'text-[var(--amber)] font-bold' : 'text-[var(--text2)]'
                            }`}
                          >
                            {item.dayLabel}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Status Breakdown */}
              <div className="p-3.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-around text-center text-[12px]">
                <div>
                  <div className="text-[16px] font-bold font-mono text-[var(--sage)] tabular-nums">
                    {breakdown.completedCount}
                  </div>
                  <div className="text-[11px] text-[var(--text3)] uppercase">Finished</div>
                </div>
                <div className="w-px h-8 bg-[var(--border)]" />
                <div>
                  <div className="text-[16px] font-bold font-mono text-[var(--amber)] tabular-nums">
                    {breakdown.readingCount}
                  </div>
                  <div className="text-[11px] text-[var(--text3)] uppercase">Reading</div>
                </div>
                <div className="w-px h-8 bg-[var(--border)]" />
                <div>
                  <div className="text-[16px] font-bold font-mono text-[var(--text)] tabular-nums">
                    {breakdown.totalBooks}
                  </div>
                  <div className="text-[11px] text-[var(--text3)] uppercase">In Library</div>
                </div>
              </div>

              {breakdown.topGenres.length > 0 && (
                <div className="p-4 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-2.5">
                  <h4 className="font-bold text-[13px] text-[var(--text)]">Top Genres</h4>
                  <div className="space-y-2">
                    {breakdown.topGenres.map((g) => {
                      const pct = Math.max(4, Math.round((g.count / Math.max(1, breakdown.totalBooks)) * 100));
                      return (
                        <div key={g.genre} className="space-y-1">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="text-[var(--text)] truncate pr-2">{g.genre}</span>
                            <span className="font-mono text-[var(--text3)] tabular-nums shrink-0">
                              {g.count}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[var(--surface3)] overflow-hidden">
                            <div
                              className="h-full w-full origin-left rounded-full bg-[var(--amber)]"
                              style={{ transform: `scaleX(${toProgressScale(pct)})` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Series View */
            <div className="space-y-3">
              {series.length === 0 ? (
                <div className="py-12 text-center text-[var(--text3)] space-y-2">
                  <Layers className="w-8 h-8 mx-auto opacity-40" />
                  <p className="text-[14px] font-medium">No book series tagged yet</p>
                  <p className="text-[12px]">Add a Series name in book edit mode to track reading order.</p>
                </div>
              ) : (
                series.map((group) => (
                  <div
                    key={group.seriesName}
                    className="p-3.5 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers className="w-4 h-4 text-[var(--amber)] shrink-0" />
                        <h4 className="font-serif-title font-bold text-[14px] text-[var(--text)] truncate">
                          {group.seriesName}
                        </h4>
                      </div>
                      <span className="text-[11px] text-[var(--text3)] font-mono shrink-0 tabular-nums">
                        {group.readCount} of {group.totalCount} read
                      </span>
                    </div>

                    {group.missingIndexes.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--amber)]">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Missing volume{group.missingIndexes.length > 1 ? 's' : ''}:{' '}
                          {group.missingIndexes.map((n) => `#${n}`).join(', ')}
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.books.map((b) => {
                        const isNext = b.id === group.nextUpBook.id && b.status !== 'completed';
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => {
                              onSelectBook(b);
                              onClose();
                            }}
                            className={`m3-press p-2.5 rounded-xl transition-colors flex items-center justify-between gap-2 cursor-pointer text-left border ${
                              isNext
                                ? 'bg-[var(--surface)] border-[var(--amber)]/50'
                                : 'bg-[var(--surface)] border-transparent hover:bg-[var(--surface3)]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-6 h-6 rounded-lg bg-[var(--surface2)] text-[var(--amber)] font-mono font-bold text-[11px] flex items-center justify-center shrink-0 tabular-nums">
                                #{b.seriesIndex || '?'}
                              </span>
                              <div className="min-w-0">
                                <h5 className="font-bold text-[12px] text-[var(--text)] truncate">
                                  {b.title}
                                </h5>
                                <p className="text-[11px] text-[var(--text3)] truncate tabular-nums">
                                  {b.pagesRead}/{b.totalPages || '?'} p
                                  {isNext ? ' · Next up' : b.status === 'completed' ? ' · Finished' : ''}
                                </p>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[var(--text3)] shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
