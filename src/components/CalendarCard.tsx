import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { Book } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import type { ActivityMap } from '../utils/dashboardSelectors';
import type { WeekStart } from '../utils/dashboardSettings';
import {
  buildDayDetail,
  buildMonthCalendar,
  buildWeekCalendar,
  formatShortMonthName,
  makeLocalDateKey,
} from '../utils/calendarSelectors';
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
  0: 'bg-[var(--cal-card-bg)]',
  1: 'bg-[var(--amber)]/20',
  2: 'bg-[var(--amber)]/38',
  3: 'bg-[var(--amber)]/62',
  4: 'bg-[var(--amber)]/88',
};

const DOT_LEGEND = [
  { key: 'pages', label: 'Pages read', colorVar: 'var(--cal-dot-pages)' },
  { key: 'finished', label: 'Finished a book', colorVar: 'var(--cal-dot-finished)' },
  { key: 'note', label: 'Quote or note added', colorVar: 'var(--cal-dot-note)' },
  { key: 'started', label: 'Started a book', colorVar: 'var(--cal-dot-started)' },
] as const;

interface FlowerNumberBadgeProps {
  dayNumber: number;
  variant: 'selected' | 'today' | 'finished' | 'default';
  active?: boolean;
  size?: 'week' | 'month';
}

const FlowerNumberBadge: React.FC<FlowerNumberBadgeProps> = ({
  dayNumber,
  variant,
  active,
  size = 'week',
}) => {
  const dimClass = size === 'week' ? 'w-8 h-8' : 'w-7 h-7';
  const textSize = size === 'week' ? 'text-[12px]' : 'text-[11px]';

  if (variant === 'selected') {
    return (
      <span
        data-cal-flower="selected"
        className={`relative ${dimClass} flex items-center justify-center shrink-0 cal-flower-selected cal-flower-pop`}
      >
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-0 bg-[var(--cal-selected-fg)]/85"
        />
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-[2px] bg-[var(--cal-selected-bg)]"
        />
        <span
          className={`relative z-10 ${textSize} font-mono font-extrabold tabular-nums leading-none text-[var(--cal-selected-fg)]`}
        >
          {dayNumber}
        </span>
      </span>
    );
  }

  if (variant === 'today') {
    return (
      <span
        data-cal-flower="today"
        className={`relative ${dimClass} flex items-center justify-center shrink-0`}
      >
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-0 bg-[var(--cal-today-ring)]"
        />
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-[2px] bg-[var(--cal-card-bg)]"
        />
        <span
          className={`relative z-10 ${textSize} font-mono font-extrabold tabular-nums leading-none text-[var(--text)]`}
        >
          {dayNumber}
        </span>
      </span>
    );
  }

  if (variant === 'finished') {
    return (
      <span
        data-cal-flower="finished"
        className={`relative ${dimClass} flex items-center justify-center shrink-0`}
      >
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-0 bg-[var(--cal-dot-finished)]"
        />
        <span
          aria-hidden="true"
          className="cal-flower-badge absolute inset-[2px] bg-[var(--cal-card-bg)]"
        />
        <span
          className={`relative z-10 ${textSize} font-mono font-bold tabular-nums leading-none text-[var(--text)]`}
        >
          {dayNumber}
        </span>
      </span>
    );
  }

  return (
    <span
      data-cal-flower="default"
      className={`relative ${dimClass} flex items-center justify-center shrink-0`}
    >
      <span
        aria-hidden="true"
        className={`cal-flower-badge absolute inset-0 ${
          active ? 'bg-[var(--cal-selected-bg)]/22' : 'bg-[var(--surface3)]'
        }`}
      />
      <span
        className={`relative z-10 ${textSize} font-mono font-bold tabular-nums leading-none text-[var(--text)]`}
      >
        {dayNumber}
      </span>
    </span>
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
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(todayKey);
  const [swipeOffsetX, setSwipeOffsetX] = useState<number>(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  const anchorDt = useMemo(() => parseLocalDateKey(anchorDateKey), [anchorDateKey]);
  const [pickerYear, setPickerYear] = useState<number>(() => anchorDt.getFullYear());

  const pickerRef = useRef<HTMLDivElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; lockedAxis: 'x' | 'y' | null } | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    setPickerYear(anchorDt.getFullYear());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [pickerOpen, anchorDt]);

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
          return makeLocalDateKey(nextDt.getFullYear(), nextDt.getMonth(), 15);
        });
      }
    },
    [mode]
  );

  const selectMonthYear = useCallback((year: number, monthIndex: number) => {
    setAnchorDateKey(makeLocalDateKey(year, monthIndex, 15));
    setPickerOpen(false);
  }, []);

  const goToToday = useCallback(() => {
    setAnchorDateKey(todayKey);
    setSelectedDateKey(todayKey);
    setPickerOpen(false);
  }, [todayKey]);

  // Isolated swipe handlers: strictly scoped to the calendar strip so touches never
  // open the side drawer or drag/scroll the surrounding Dashboard card row.
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    e.stopPropagation();
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY, lockedAxis: null };
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    e.stopPropagation();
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
      if (e.cancelable) e.preventDefault();
      const clamped = Math.max(-64, Math.min(64, dx * 0.65));
      setSwipeOffsetX(clamped);
    }
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      e.stopPropagation();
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

  const handleTouchCancel = useCallback((e: React.TouchEvent) => {
    e.stopPropagation();
    swipeStartRef.current = null;
    setSwipeOffsetX(0);
  }, []);

  const handleStripPointerDown = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
  }, []);

  const handleDayToggle = useCallback((dateKey: string) => {
    setSelectedDateKey((prev) => (prev === dateKey ? null : dateKey));
  }, []);

  const headerLabel =
    mode === 'week'
      ? weekData.monthYearLabel
      : (monthData?.monthYearLabel ?? weekData.monthYearLabel);
  const usingEstimated =
    mode === 'week' ? weekData.usingEstimatedFallback : Boolean(monthData?.usingEstimatedFallback);

  const activeHeaderYear = mode === 'week' ? weekData.headerYear : (monthData?.year ?? anchorDt.getFullYear());
  const activeHeaderMonth =
    mode === 'week' ? weekData.headerMonthIndex : (monthData?.monthIndex ?? anchorDt.getMonth());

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
      {/* Header row: date dropdown (month/year picker), prev/next, Today, compact Week | Month */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1 min-w-0 relative" ref={pickerRef}>
          <span className="text-[var(--amber)] shrink-0 mr-0.5">
            <CalendarIcon className="w-4 h-4" />
          </span>

          <button
            type="button"
            data-calendar-month-picker="true"
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((o) => !o)}
            className="m3-press min-h-[36px] px-2 rounded-lg hover:bg-[var(--surface2)] flex items-center gap-1 cursor-pointer min-w-0"
          >
            <h3
              data-calendar-header-label="true"
              className="font-serif-title font-bold text-[14px] text-[var(--text)] truncate"
            >
              {headerLabel}
            </h3>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--cal-muted-fg)] shrink-0 transition-transform duration-150 ${
                pickerOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {pickerOpen && (
            <div
              role="dialog"
              aria-label="Choose month and year"
              data-calendar-picker-dialog="true"
              className="absolute left-0 top-full mt-1.5 z-40 w-[232px] rounded-[16px] bg-[var(--surface)] border border-[var(--cal-card-border)] p-2.5 shadow-xl space-y-2"
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  aria-label="Previous year"
                  onClick={() => setPickerYear((y) => y - 1)}
                  className="m3-press w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-mono font-bold text-[13px] text-[var(--text)] tabular-nums">
                  {pickerYear}
                </span>
                <button
                  type="button"
                  aria-label="Next year"
                  onClick={() => setPickerYear((y) => y + 1)}
                  className="m3-press w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {Array.from({ length: 12 }, (_, mIdx) => {
                  const isCurrentSelection =
                    pickerYear === activeHeaderYear && mIdx === activeHeaderMonth;
                  return (
                    <button
                      key={mIdx}
                      type="button"
                      onClick={() => selectMonthYear(pickerYear, mIdx)}
                      className={`m3-press min-h-[32px] rounded-[9px] text-[11.5px] font-semibold cursor-pointer ${
                        isCurrentSelection
                          ? 'bg-[var(--cal-selected-bg)] text-[var(--cal-selected-fg)]'
                          : 'bg-[var(--cal-card-bg)] text-[var(--text)] hover:bg-[var(--surface3)]'
                      }`}
                    >
                      {formatShortMonthName(mIdx)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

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
              className="m3-press min-h-[32px] px-2.5 rounded-lg bg-[var(--cal-card-bg)] border border-[var(--cal-card-border)] text-[11px] font-semibold text-[var(--amber)] hover:bg-[var(--surface3)] cursor-pointer"
            >
              Today
            </button>
          )}
          <div
            role="tablist"
            aria-label="Calendar view mode"
            className="flex items-center p-0.5 rounded-[10px] bg-[var(--cal-card-bg)] border border-[var(--cal-card-border)]"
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
                      ? 'bg-[var(--cal-selected-bg)] text-[var(--cal-selected-fg)]'
                      : 'text-[var(--cal-muted-fg)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab === 'week' ? 'Week' : 'Month'}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Isolated Swipeable Calendar Body (transform-only gesture feedback, touch-action: pan-y) */}
      <div
        data-calendar-swipe-strip="true"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onPointerDown={handleStripPointerDown}
        className="overflow-hidden touch-pan-y"
        style={{ touchAction: 'pan-y' }}
      >
        <div
          className={swipeOffsetX === 0 ? 'transition-transform duration-150 ease-out' : ''}
          style={{ transform: `translate3d(${swipeOffsetX}px, 0, 0)` }}
        >
          {mode === 'week' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-7 gap-1.5">
                {weekData.days.map((day) => {
                  const isSelected = selectedDateKey === day.date;
                  const dots: Array<{ key: string; label: string; colorVar: string }> = [];
                  if (day.hasPagesRead) {
                    dots.push({ key: 'pages', label: 'Pages read', colorVar: 'var(--cal-dot-pages)' });
                  }
                  if (day.hasFinished) {
                    dots.push({ key: 'finished', label: 'Finished a book', colorVar: 'var(--cal-dot-finished)' });
                  }
                  if (day.hasQuoteOrNote) {
                    dots.push({ key: 'note', label: 'Quote or note added', colorVar: 'var(--cal-dot-note)' });
                  }
                  if (day.hasStarted) {
                    dots.push({ key: 'started', label: 'Started a book', colorVar: 'var(--cal-dot-started)' });
                  }

                  const badgeVariant: FlowerNumberBadgeProps['variant'] = isSelected
                    ? 'selected'
                    : day.isToday
                      ? 'today'
                      : 'default';

                  return (
                    <button
                      key={day.date}
                      type="button"
                      data-calendar-day={day.date}
                      aria-pressed={isSelected}
                      aria-label={`${day.weekdayLabel} ${day.dayNumber}${day.pages > 0 ? `, ${day.pages} pages` : ''}${day.hasFinished ? ', finished a book' : ''}`}
                      onClick={() => handleDayToggle(day.date)}
                      className={`m3-press rounded-[14px] py-2 px-0.5 flex flex-col items-center gap-1.5 min-w-0 cursor-pointer border transition-transform duration-150 ${
                        isSelected
                          ? 'bg-[var(--cal-selected-bg)] border-[var(--cal-selected-bg)]'
                          : day.isToday
                            ? 'bg-[var(--cal-card-bg)] border-[var(--cal-today-ring)]/75 hover:bg-[var(--surface3)]'
                            : 'bg-[var(--cal-card-bg)] border-[var(--cal-card-border)] hover:bg-[var(--surface3)]'
                      } ${day.isFuture && !isSelected ? 'opacity-45' : ''}`}
                    >
                      <span
                        className={`text-[10.5px] font-semibold leading-none ${
                          isSelected
                            ? 'text-[var(--cal-selected-fg)]/90'
                            : day.isToday
                              ? 'text-[var(--cal-today-ring)]'
                              : 'text-[var(--cal-muted-fg)]'
                        }`}
                      >
                        {day.weekdayLabel}
                      </span>

                      <FlowerNumberBadge
                        dayNumber={day.dayNumber}
                        variant={badgeVariant}
                        active={day.pages > 0 || day.hasFinished || day.hasQuoteOrNote || day.hasStarted}
                        size="week"
                      />

                      <div className="h-[14px] flex items-center justify-center">
                        {dots.length > 0 ? (
                          <div
                            className={`flex items-center justify-center gap-[3px] ${
                              isSelected ? 'bg-[var(--cal-card-bg)] rounded-full px-1.5 py-[2px]' : ''
                            }`}
                          >
                            {dots.map((d) => (
                              <span
                                key={d.key}
                                data-cal-dot={d.key}
                                title={d.label}
                                aria-label={d.label}
                                className="w-[5.5px] h-[5.5px] rounded-full shrink-0"
                                style={{ backgroundColor: d.colorVar }}
                              />
                            ))}
                          </div>
                        ) : !day.isFuture ? (
                          <span
                            aria-hidden="true"
                            className={`w-1 h-1 rounded-full ${
                              isSelected
                                ? 'bg-[var(--cal-selected-fg)]/45'
                                : 'bg-[var(--cal-muted-fg)]/35'
                            }`}
                          />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Compact dot legend & week summary */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cal-muted-fg)] px-0.5 tabular-nums flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-bold text-[var(--text)]">
                    {weekData.totalPages.toLocaleString()}p
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{weekData.activeDays}/7 active</span>
                  {weekData.finishedCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold" style={{ color: 'var(--cal-dot-finished)' }}>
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
                      delta > 0 ? 'text-[var(--sage)]' : 'text-[var(--cal-muted-fg)]'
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

              <div className="flex items-center gap-3 flex-wrap px-0.5 text-[10px] text-[var(--cal-muted-fg)]">
                {DOT_LEGEND.map((item) => (
                  <span key={item.key} className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className="w-[5.5px] h-[5.5px] rounded-full shrink-0"
                      style={{ backgroundColor: item.colorVar }}
                    />
                    <span>{item.label}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            monthData && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-7 gap-1 text-center">
                  {monthData.weekdays.map((wd) => (
                    <span
                      key={wd.dow}
                      className="text-[10.5px] font-semibold text-[var(--cal-muted-fg)] pb-0.5"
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
                        const hasFinished = cell.inMonth && cell.finishedCount > 0;
                        // Month grid rule: flower badge ONLY for today, selected day, and finished book days
                        const useFlower = isSelected || cell.isToday || hasFinished;
                        const flowerVariant: FlowerNumberBadgeProps['variant'] = isSelected
                          ? 'selected'
                          : cell.isToday
                            ? 'today'
                            : 'finished';

                        const textTone = !cell.inMonth
                          ? 'text-[var(--cal-muted-fg)]/40'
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
                            className={`m3-press relative min-h-[38px] rounded-[9px] flex flex-col items-center justify-center cursor-pointer ${
                              useFlower
                                ? 'bg-transparent'
                                : cell.inMonth
                                  ? INTENSITY_BG[cell.level]
                                  : 'bg-transparent'
                            } ${cell.isFuture && !isSelected ? 'opacity-45' : ''}`}
                          >
                            {useFlower ? (
                              <FlowerNumberBadge
                                dayNumber={cell.dayNumber}
                                variant={flowerVariant}
                                size="month"
                              />
                            ) : (
                              <span
                                className={`text-[11.5px] font-mono tabular-nums leading-none ${textTone}`}
                              >
                                {cell.dayNumber}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--cal-muted-fg)] px-0.5 pt-1 tabular-nums flex-wrap">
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
