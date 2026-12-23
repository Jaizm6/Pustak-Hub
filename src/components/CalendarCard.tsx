import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { BookOpen, Calendar as CalendarIcon, ChevronLeft, ChevronRight, TrendingDown, TrendingUp } from 'lucide-react';
import type { Book } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import type { ActivityMap } from '../utils/dashboardSelectors';
import type { WeekStart } from '../utils/dashboardSettings';
import {
  buildDayDetail,
  buildMonthCalendar,
  buildWeekCalendar,
} from '../utils/calendarSelectors';
import { useBookCover } from '../utils/fileStore';
import { addLocalDays, parseLocalDateKey } from '../utils/readingActivity';
import { DayDetailInline } from './DayDetailInline';

interface CalendarCardProps {
  books: Book[];
  activityMap: ActivityMap;
  todayKey: string;
  weekStart: WeekStart;
  onSelectBook: (book: Book, options?: { initialTab?: BookDetailTab }) => void;
}

const INTENSITY_BG: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--surface2)]/60',
  1: 'bg-[var(--amber)]/20',
  2: 'bg-[var(--amber)]/38',
  3: 'bg-[var(--amber)]/62',
  4: 'bg-[var(--amber)]/88',
};

const CalendarMiniCover: React.FC<{ book: Book; overlap?: boolean }> = ({ book, overlap }) => {
  const { src } = useBookCover(book);
  return (
    <div
      className={`w-[22px] h-[31px] rounded-[4px] overflow-hidden bg-[var(--surface3)] border border-[var(--surface)] shrink-0 flex items-center justify-center ${
        overlap ? '-ml-2.5' : ''
      }`}
    >
      {src ? (
        <img
          src={src}
          alt={book.title}
          width={22}
          height={31}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ) : (
        <BookOpen className="w-2.5 h-2.5 text-[var(--text3)]" />
      )}
    </div>
  );
};

export const CalendarCard: React.FC<CalendarCardProps> = memo(({
  books,
  activityMap,
  todayKey,
  weekStart,
  onSelectBook,
}) => {
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchorDateKey, setAnchorDateKey] = useState<string>(todayKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState<number>(0);

  const swipeStartRef = useRef<{ x: number; y: number; lockedAxis: 'x' | 'y' | null } | null>(null);

  const anchorDt = useMemo(() => parseLocalDateKey(anchorDateKey), [anchorDateKey]);

  const weekData = useMemo(
    () =>
      buildWeekCalendar({
        books,
        activityMap,
        anchorDateKey,
        todayKey,
        weekStart,
      }),
    [books, activityMap, anchorDateKey, todayKey, weekStart]
  );

  const monthData = useMemo(
    () =>
      mode === 'month'
        ? buildMonthCalendar({
            books,
            activityMap,
            year: anchorDt.getFullYear(),
            monthIndex: anchorDt.getMonth(),
            todayKey,
            weekStart,
          })
        : null,
    [mode, books, activityMap, anchorDt, todayKey, weekStart]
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

  const stepPeriod = useCallback(
    (dir: -1 | 1) => {
      if (mode === 'week') {
        setAnchorDateKey((prev) => addLocalDays(prev, dir * 7));
      } else {
        setAnchorDateKey((prev) => {
          const dt = parseLocalDateKey(prev);
          const nextDt = new Date(dt.getFullYear(), dt.getMonth() + dir, 15, 12, 0, 0, 0);
          const y = nextDt.getFullYear();
          const m = nextDt.getMonth() + 1;
          return `${y}-${m < 10 ? `0${m}` : m}-15`;
        });
      }
    },
    [mode]
  );

  const goToToday = useCallback(() => {
    setAnchorDateKey(todayKey);
    setSelectedDateKey(todayKey);
  }, [todayKey]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, lockedAxis: null };
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const st = swipeStartRef.current;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;
    if (!st.lockedAxis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      st.lockedAxis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
    }
    if (st.lockedAxis === 'x') {
      const clamped = Math.max(-64, Math.min(64, dx * 0.65));
      setSwipeOffsetX(clamped);
    }
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const st = swipeStartRef.current;
      swipeStartRef.current = null;
      setSwipeOffsetX(0);
      if (!st || st.lockedAxis !== 'x') return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - st.x;
      if (dx <= -48) stepPeriod(1);
      else if (dx >= 48) stepPeriod(-1);
    },
    [stepPeriod]
  );

  const handleDayToggle = useCallback((dateKey: string) => {
    setSelectedDateKey((prev) => (prev === dateKey ? null : dateKey));
  }, []);

  const headerLabel = mode === 'week' ? weekData.monthYearLabel : (monthData?.monthYearLabel ?? weekData.monthYearLabel);
  const usingEstimated = mode === 'week' ? weekData.usingEstimatedFallback : Boolean(monthData?.usingEstimatedFallback);

  const isCurrentPeriod = useMemo(() => {
    if (mode === 'week') {
      return todayKey >= weekData.weekStartKey && todayKey <= weekData.weekEndKey;
    }
    const todayDt = parseLocalDateKey(todayKey);
    return (
      anchorDt.getFullYear() === todayDt.getFullYear() &&
      anchorDt.getMonth() === todayDt.getMonth()
    );
  }, [mode, todayKey, weekData.weekStartKey, weekData.weekEndKey, anchorDt]);

  const delta = weekData.pagesDeltaVsLastWeek;

  return (
    <section
      data-dashboard-card="your_week"
      data-calendar-card="true"
      className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 sm:p-3.5 space-y-2.5 min-w-0"
    >
      {/* Header: "Dec 2026", prev/next chevrons, Today, Week | Month */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 min-w-0">
          <span className="text-[var(--amber)] shrink-0 mr-0.5">
            <CalendarIcon className="w-4 h-4" />
          </span>
          <h3
            data-calendar-header-label="true"
            className="font-serif-title font-bold text-[14px] text-[var(--text)] truncate"
          >
            {headerLabel}
          </h3>
          <button
            type="button"
            onClick={() => stepPeriod(-1)}
            aria-label={mode === 'week' ? 'Previous week' : 'Previous month'}
            className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => stepPeriod(1)}
            aria-label={mode === 'week' ? 'Next week' : 'Next month'}
            className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isCurrentPeriod && (
            <button
              type="button"
              onClick={goToToday}
              className="m3-press min-h-[32px] px-2.5 rounded-lg bg-[var(--surface2)] border border-[var(--border)] text-[11px] font-semibold text-[var(--amber)] hover:bg-[var(--surface3)] cursor-pointer"
            >
              Today
            </button>
          )}
          <div
            role="tablist"
            aria-label="Calendar view mode"
            className="flex items-center p-0.5 rounded-[10px] bg-[var(--surface2)] border border-[var(--border)]"
          >
            {(['week', 'month'] as const).map((tab) => {
              const active = mode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(tab)}
                  className={`m3-press min-h-[28px] px-2.5 rounded-[7px] text-[11px] font-bold transition-[transform,opacity] cursor-pointer ${
                    active
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab === 'week' ? 'Week' : 'Month'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Swipeable Calendar Body (transform-only gesture feedback) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="overflow-hidden touch-pan-y"
      >
        <div
          className={swipeOffsetX === 0 ? 'transition-transform duration-150 ease-out' : ''}
          style={{ transform: `translate3d(${swipeOffsetX}px, 0, 0)` }}
        >
          {mode === 'week' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-7 gap-1">
                {weekData.days.map((day) => {
                  const isSelected = selectedDateKey === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      data-calendar-day={day.date}
                      aria-pressed={isSelected}
                      onClick={() => handleDayToggle(day.date)}
                      className={`m3-press rounded-[12px] py-1.5 px-0.5 flex flex-col items-center gap-1 min-w-0 cursor-pointer border ${
                        isSelected
                          ? 'bg-[var(--surface2)] border-[var(--amber)]'
                          : 'bg-[var(--surface2)]/45 border-transparent hover:bg-[var(--surface2)]/80'
                      } ${day.isFuture ? 'opacity-45' : ''}`}
                    >
                      <span
                        className={`text-[10.5px] font-semibold leading-none ${
                          day.isToday ? 'text-[var(--amber)]' : 'text-[var(--text3)]'
                        }`}
                      >
                        {day.weekdayLabel}
                      </span>

                      <span
                        className={`w-6 h-6 rounded-full text-[11.5px] font-mono font-bold tabular-nums flex items-center justify-center leading-none ${
                          day.isToday
                            ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                            : 'text-[var(--text)]'
                        }`}
                      >
                        {day.dayNumber}
                      </span>

                      <div className="h-[31px] flex items-center justify-center">
                        {day.coverBooks.length > 0 ? (
                          <div className="flex items-center justify-center">
                            {day.coverBooks.map((b, idx) => (
                              <CalendarMiniCover key={b.id} book={b} overlap={idx > 0} />
                            ))}
                          </div>
                        ) : !day.isFuture ? (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-[var(--text3)]/35"
                          />
                        ) : null}
                      </div>

                      <span className="text-[10.5px] font-mono text-[var(--text2)] tabular-nums leading-none min-h-[12px]">
                        {day.pages > 0 ? day.pages : day.finishedCount > 0 ? '✓' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Week Summary Line */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text3)] px-0.5 tabular-nums flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-[var(--text)]">
                    {weekData.totalPages.toLocaleString()}p
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{weekData.activeDays}/7 active</span>
                  {weekData.finishedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[var(--sage)] font-semibold">
                        {weekData.finishedCount} finished
                      </span>
                    </>
                  )}
                  {usingEstimated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>estimated</span>
                    </>
                  )}
                </div>

                {delta !== 0 && (
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono font-semibold ${
                      delta > 0 ? 'text-[var(--sage)]' : 'text-[var(--text3)]'
                    }`}
                  >
                    {delta > 0 ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : (
                      <TrendingDown className="w-3 h-3" />
                    )}
                    {delta > 0 ? `+${delta.toLocaleString()}p` : `${delta.toLocaleString()}p`} vs last wk
                  </span>
                )}
              </div>
            </div>
          ) : (
            monthData && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-7 gap-1 text-center">
                  {monthData.weekdays.map((wd) => (
                    <span
                      key={wd.dow}
                      className="text-[10.5px] font-semibold text-[var(--text3)] pb-0.5"
                    >
                      {wd.label}
                    </span>
                  ))}
                </div>

                <div className="space-y-1">
                  {monthData.rows.map((row, rIdx) => (
                    <div key={rIdx} className="grid grid-cols-7 gap-1">
                      {row.map((cell) => {
                        const isSelected = selectedDateKey === cell.date;
                        const textTone = !cell.inMonth
                          ? 'text-[var(--text3)]/40'
                          : cell.level >= 3
                            ? 'text-[var(--amber-contrast)] font-bold'
                            : 'text-[var(--text)]';
                        return (
                          <button
                            key={cell.date}
                            type="button"
                            data-calendar-day={cell.date}
                            aria-pressed={isSelected}
                            onClick={() => handleDayToggle(cell.date)}
                            className={`m3-press relative min-h-[38px] rounded-[9px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                              cell.inMonth ? INTENSITY_BG[cell.level] : 'bg-transparent'
                            } ${cell.isFuture ? 'opacity-45' : ''} ${
                              isSelected
                                ? 'ring-2 ring-[var(--text)]'
                                : cell.isToday
                                  ? 'ring-2 ring-[var(--amber)]'
                                  : ''
                            }`}
                          >
                            <span className={`text-[11.5px] font-mono tabular-nums leading-none ${textTone}`}>
                              {cell.dayNumber}
                            </span>
                            {cell.finishedCount > 0 && cell.inMonth && (
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full ${
                                  cell.level >= 3 ? 'bg-[var(--amber-contrast)]' : 'bg-[var(--sage)]'
                                }`}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text3)] px-0.5 pt-1 tabular-nums flex-wrap">
                  <span>
                    <strong className="font-mono text-[var(--text)]">
                      {monthData.totalPages.toLocaleString()}p
                    </strong>{' '}
                    · {monthData.activeDays} active days
                    {monthData.finishedCount > 0 ? ` · ${monthData.finishedCount} finished` : ''}
                  </span>
                  {usingEstimated && <span>estimated</span>}
                </div>
              </div>
            )
          )}
        </div>
      </div>

      {/* Inline Day Detail (NOT a bottom sheet) */}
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

CalendarCard.displayName = 'CalendarCard';
