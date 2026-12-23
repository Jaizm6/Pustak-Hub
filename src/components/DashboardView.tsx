import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Flame,
  Layers,
  Plus,
  Quote as QuoteIcon,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { Book, ReadingGoal } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import { applyProgressUndo, getBookProgressPercent, updateBookProgress } from '../utils/bookProgress';
import {
  buildDashboardSnapshot,
  estimateFinishDate,
  getBookDisplayFinishDate,
  getBookPrimaryLink,
} from '../utils/dashboardSelectors';
import type { DashboardCardId, DashboardSettings } from '../utils/dashboardSettings';
import { openExternalUrl } from '../utils/externalOpener';
import { useBookCover } from '../utils/fileStore';
import { openProgressSheet } from '../utils/progressSheetStore';
import type { ShowToastFn } from './UpdateProgressSheet';
import { toLocalDateKey, useReadingActivityState } from '../utils/readingActivity';
import { toProgressScale } from '../utils/uiAudit';
import { DashboardCustomizeSheet } from './DashboardCustomizeSheet';

export interface DashboardViewProps {
  books: Book[];
  readingGoal: ReadingGoal;
  settings: DashboardSettings;
  onSettingsChange: (next: DashboardSettings) => void;
  onSelectBook: (book: Book, options?: { initialTab?: BookDetailTab }) => void;
  onUpdateBook: (updated: Book) => void;
  onOpenGoalsModal: () => void;
  onOpenInsightsModal: () => void;
  onSeeAllCompleted: () => void;
  onOpenAddBook?: () => void;
  showToast: ShowToastFn;
}

const HEATMAP_LEVEL_CLASS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--surface2)]',
  1: 'bg-[var(--amber)]/25',
  2: 'bg-[var(--amber)]/45',
  3: 'bg-[var(--amber)]/70',
  4: 'bg-[var(--amber)]',
};

const MiniCover: React.FC<{
  book: Book;
  className?: string;
}> = ({ book, className = 'w-12 h-[68px]' }) => {
  const { src: coverSrc } = useBookCover(book);
  return (
    <div
      className={`${className} aspect-[5/7] rounded-[8px] overflow-hidden bg-[var(--surface3)] border border-[var(--border)]/60 shrink-0 flex items-center justify-center`}
    >
      {coverSrc ? (
        <img
          src={coverSrc}
          alt={book.title}
          width={86}
          height={120}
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

const CardShell: React.FC<{
  title: string;
  icon: React.ReactNode;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
}> = ({ title, icon, rightSlot, children, testId }) => (
  <section
    data-dashboard-card={testId}
    className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 sm:p-3.5 space-y-2.5 min-w-0"
  >
    <div className="flex items-center justify-between gap-2 min-h-[28px]">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[var(--amber)] shrink-0">{icon}</span>
        <h3 className="font-serif-title font-bold text-[14px] text-[var(--text)] truncate">
          {title}
        </h3>
      </div>
      {rightSlot && <div className="flex items-center gap-1 shrink-0">{rightSlot}</div>}
    </div>
    {children}
  </section>
);

export const DashboardView: React.FC<DashboardViewProps> = memo(({
  books,
  readingGoal,
  settings,
  onSettingsChange,
  onSelectBook,
  onUpdateBook,
  onOpenGoalsModal,
  onOpenInsightsModal,
  onSeeAllCompleted,
  onOpenAddBook,
  showToast,
}) => {
  const activityState = useReadingActivityState();
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [highlightSalt, setHighlightSalt] = useState(0);
  const [pickSalt, setPickSalt] = useState(0);
  const [discoverSalt, setDiscoverSalt] = useState(0);
  const [activeReadingIdx, setActiveReadingIdx] = useState(0);
  const [activeSeriesIdx, setActiveSeriesIdx] = useState(0);

  const readingRailRef = useRef<HTMLDivElement>(null);
  const seriesRailRef = useRef<HTMLDivElement>(null);

  const todayKey = toLocalDateKey(Date.now());

  const snapshot = useMemo(
    () =>
      buildDashboardSnapshot({
        books,
        activityMap: activityState.entries,
        goal: readingGoal,
        todayKey,
        highlightSalt,
        pickSalt,
        discoverSalt,
      }),
    [books, activityState.entries, readingGoal, todayKey, highlightSalt, pickSalt, discoverSalt]
  );

  const clampedReadingIdx = Math.min(
    activeReadingIdx,
    Math.max(0, snapshot.currentlyReading.length - 1)
  );
  const clampedSeriesIdx = Math.min(
    activeSeriesIdx,
    Math.max(0, snapshot.seriesNextUp.length - 1)
  );

  const scrollRailTo = useCallback((el: HTMLDivElement | null, idx: number, total: number) => {
    if (!el || total <= 0) return;
    const clamped = Math.max(0, Math.min(total - 1, idx));
    const child = el.children[clamped] as HTMLElement | undefined;
    if (child && typeof el.scrollTo === 'function') {
      el.scrollTo({ left: child.offsetLeft, behavior: 'smooth' });
    }
  }, []);

  const handleRailScroll = useCallback(
    (el: HTMLDivElement | null, setter: (i: number) => void) => {
      if (!el || el.children.length === 0) return;
      const center = el.scrollLeft + el.clientWidth * 0.25;
      let bestIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < el.children.length; i += 1) {
        const child = el.children[i] as HTMLElement;
        const dist = Math.abs(child.offsetLeft - center);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      setter(bestIdx);
    },
    []
  );

  const handleStartPick = useCallback(
    (book: Book) => {
      const res = updateBookProgress(book, { status: 'reading' });
      if (!res.changed) {
        onSelectBook(book);
        return;
      }
      onUpdateBook(res.book);
      showToast(`Started "${book.title}"`, {
        actionLabel: 'Undo',
        onAction: () => {
          const reverted = applyProgressUndo(res.book, res.undoSnapshot);
          onUpdateBook(reverted);
          showToast('Start undone');
        },
      });
    },
    [onSelectBook, onUpdateBook, showToast]
  );

  const hiddenSet = useMemo(() => new Set<DashboardCardId>(settings.hiddenCards), [settings.hiddenCards]);
  const visibleOrder = useMemo(
    () => settings.cardOrder.filter((id) => !hiddenSet.has(id)),
    [settings.cardOrder, hiddenSet]
  );

  const renderCard = (cardId: DashboardCardId): React.ReactNode => {
    switch (cardId) {
      case 'currently_reading': {
        const list = snapshot.currentlyReading;
        const total = list.length;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Currently Reading"
            icon={<BookOpen className="w-4 h-4" />}
            rightSlot={
              total > 0 ? (
                <div className="flex items-center gap-0.5">
                  {total > 1 && (
                    <button
                      type="button"
                      aria-label="Previous book"
                      disabled={clampedReadingIdx <= 0}
                      onClick={() => {
                        const next = Math.max(0, clampedReadingIdx - 1);
                        setActiveReadingIdx(next);
                        scrollRailTo(readingRailRef.current, next, total);
                      }}
                      className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  )}
                  <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums px-1">
                    {clampedReadingIdx + 1} of {total}
                  </span>
                  {total > 1 && (
                    <button
                      type="button"
                      aria-label="Next book"
                      disabled={clampedReadingIdx >= total - 1}
                      onClick={() => {
                        const next = Math.min(total - 1, clampedReadingIdx + 1);
                        setActiveReadingIdx(next);
                        scrollRailTo(readingRailRef.current, next, total);
                      }}
                      className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : undefined
            }
          >
            {total === 0 ? (
              <div className="py-5 text-center space-y-1">
                <p className="text-[13px] font-semibold text-[var(--text)]">Nothing in progress yet</p>
                <p className="text-[12px] text-[var(--text3)]">
                  Start a book from Pick for Me or mark one as Reading.
                </p>
              </div>
            ) : (
              <div
                ref={readingRailRef}
                onScroll={() => handleRailScroll(readingRailRef.current, setActiveReadingIdx)}
                className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {list.map((book) => {
                  const pct = getBookProgressPercent(book);
                  const pagesLeft =
                    book.totalPages > 0 ? Math.max(0, book.totalPages - (book.pagesRead || 0)) : null;
                  const eta = estimateFinishDate(book, snapshot.pace, snapshot.todayKey);
                  const primaryLink = getBookPrimaryLink(book);

                  return (
                    <article
                      key={book.id}
                      className={`snap-start shrink-0 rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)] p-2.5 flex flex-col gap-2.5 ${
                        total > 1 ? 'w-[88%] sm:w-[78%]' : 'w-full'
                      }`}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectBook(book)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectBook(book);
                          }
                        }}
                        className="flex gap-3 min-w-0 cursor-pointer"
                      >
                        <MiniCover book={book} className="w-[54px] h-[78px]" />
                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div className="min-w-0">
                            <h4 className="text-[14px] font-bold text-[var(--text)] truncate leading-snug">
                              {book.title}
                            </h4>
                            <p className="text-[12px] text-[var(--text2)] truncate">
                              {book.author || 'Unknown author'}
                            </p>
                          </div>
                          <div className="space-y-1">
                            <div className="h-1.5 w-full rounded-full bg-[var(--surface3)] overflow-hidden">
                              <div
                                className="h-full w-full origin-left rounded-full bg-[var(--amber)]"
                                style={{ transform: `scaleX(${toProgressScale(pct)})` }}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[var(--text3)]">
                              <span>
                                {pct}%{pagesLeft !== null ? ` · ${pagesLeft}p left` : ''}
                              </span>
                              {eta ? (
                                <span className="text-[var(--amber)] font-semibold">{eta.label}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openProgressSheet(book)}
                          className="m3-press flex-1 min-h-[44px] px-3 rounded-[11px] bg-[var(--amber)] text-[var(--amber-contrast)] text-[12px] font-bold cursor-pointer"
                        >
                          Update progress
                        </button>
                        {primaryLink && (
                          <button
                            type="button"
                            onClick={() => {
                              void openExternalUrl(primaryLink);
                            }}
                            className="m3-press min-h-[44px] px-3 rounded-[11px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Open</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </CardShell>
        );
      }

      case 'highlight_of_day': {
        const hl = snapshot.highlightOfDay;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Highlight of the Day"
            icon={<QuoteIcon className="w-4 h-4" />}
            rightSlot={
              hl ? (
                <button
                  type="button"
                  onClick={() => setHighlightSalt((s) => s + 1)}
                  aria-label="Show another highlight"
                  title="Show another highlight"
                  className="m3-press min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              ) : undefined
            }
          >
            {!hl ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                Save a quote or highlight inside any book to feature one here each day.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => onSelectBook(hl.book, { initialTab: 'quotes' })}
                className="m3-press w-full text-left rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)]/80 p-3 space-y-2 cursor-pointer"
              >
                <p className="text-[13px] font-serif-title italic leading-relaxed text-[var(--text)] line-clamp-4">
                  “{hl.text}”
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text3)]">
                  <span className="truncate font-semibold text-[var(--text2)]">
                    {hl.book.title}
                    {hl.book.author ? ` · ${hl.book.author}` : ''}
                  </span>
                  {hl.page ? (
                    <span className="font-mono shrink-0 tabular-nums">p. {hl.page}</span>
                  ) : null}
                </div>
              </button>
            )}
          </CardShell>
        );
      }

      case 'pick_for_me': {
        const pick = snapshot.pickForMe;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Pick for Me"
            icon={<Sparkles className="w-4 h-4" />}
            rightSlot={
              pick ? (
                <button
                  type="button"
                  onClick={() => setPickSalt((s) => s + 1)}
                  aria-label="Reroll pick"
                  title="Pick another unread book"
                  className="m3-press min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              ) : undefined
            }
          >
            {!pick ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                No unread books on your shelf. Add one to get a suggestion.
              </p>
            ) : (
              <div className="flex items-center gap-3 rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)]/80 p-2.5">
                <button
                  type="button"
                  onClick={() => onSelectBook(pick.book)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <MiniCover book={pick.book} className="w-11 h-[64px]" />
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[13px] font-bold text-[var(--text)] truncate">
                      {pick.book.title}
                    </h4>
                    <p className="text-[11px] text-[var(--text2)] truncate">
                      {pick.book.author || 'Unknown author'}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--text3)] mt-0.5 tabular-nums">
                      {pick.daysOnShelf === 0
                        ? 'Added today'
                        : `${pick.daysOnShelf} day${pick.daysOnShelf === 1 ? '' : 's'} on your shelf`}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartPick(pick.book)}
                  className="m3-press min-h-[44px] px-3.5 rounded-[11px] bg-[var(--amber)] text-[var(--amber-contrast)] text-[12px] font-bold cursor-pointer shrink-0"
                >
                  Start
                </button>
              </div>
            )}
          </CardShell>
        );
      }

      case 'your_series': {
        const list = snapshot.seriesNextUp;
        const total = list.length;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Your Series"
            icon={<Layers className="w-4 h-4" />}
            rightSlot={
              total > 1 ? (
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label="Previous series"
                    disabled={clampedSeriesIdx <= 0}
                    onClick={() => {
                      const next = Math.max(0, clampedSeriesIdx - 1);
                      setActiveSeriesIdx(next);
                      scrollRailTo(seriesRailRef.current, next, total);
                    }}
                    className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next series"
                    disabled={clampedSeriesIdx >= total - 1}
                    onClick={() => {
                      const next = Math.min(total - 1, clampedSeriesIdx + 1);
                      setActiveSeriesIdx(next);
                      scrollRailTo(seriesRailRef.current, next, total);
                    }}
                    className="m3-press min-w-[36px] min-h-[36px] rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              ) : undefined
            }
          >
            {total === 0 ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                Tag books with a Series name to see your next-up volumes here.
              </p>
            ) : (
              <div
                ref={seriesRailRef}
                onScroll={() => handleRailScroll(seriesRailRef.current, setActiveSeriesIdx)}
                className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {list.map((series) => {
                  const pct = Math.round((series.readCount / Math.max(1, series.totalCount)) * 100);
                  return (
                    <button
                      key={series.seriesName}
                      type="button"
                      onClick={() => onSelectBook(series.nextUpBook)}
                      className={`m3-press snap-start shrink-0 text-left rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)] p-2.5 flex items-center gap-2.5 cursor-pointer ${
                        total > 1 ? 'w-[82%] sm:w-[62%]' : 'w-full'
                      }`}
                    >
                      <MiniCover book={series.nextUpBook} className="w-11 h-[64px]" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[var(--amber)] truncate">
                            {series.seriesName}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--text3)] shrink-0 tabular-nums">
                            {series.readCount} of {series.totalCount} read
                          </span>
                        </div>
                        <h4 className="text-[13px] font-bold text-[var(--text)] truncate">
                          {series.nextUpBook.title}
                        </h4>
                        <div className="h-1.5 w-full rounded-full bg-[var(--surface3)] overflow-hidden">
                          <div
                            className="h-full w-full origin-left rounded-full bg-[var(--sage)]"
                            style={{ transform: `scaleX(${toProgressScale(pct)})` }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardShell>
        );
      }

      case 'your_week': {
        const week = snapshot.yourWeek;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Your Week"
            icon={<TrendingUp className="w-4 h-4" />}
            rightSlot={
              <span className="text-[11px] font-mono font-bold text-[var(--amber)] tabular-nums">
                {week.weekPagesTotal.toLocaleString()} pages
              </span>
            }
          >
            <div className="grid grid-cols-7 gap-1.5">
              {week.days.map((day) => {
                const topBook = day.books[0];
                return (
                  <div
                    key={day.date}
                    className={`rounded-[12px] p-1.5 flex flex-col items-center gap-1 border min-w-0 ${
                      day.isToday
                        ? 'bg-[var(--surface2)] border-[var(--amber)]'
                        : 'bg-[var(--surface2)]/50 border-transparent'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-semibold leading-none ${
                        day.isToday ? 'text-[var(--amber)]' : 'text-[var(--text3)]'
                      }`}
                    >
                      {day.dayLabel.slice(0, 1)}
                    </span>
                    <div className="w-7 h-10 rounded-[5px] overflow-hidden bg-[var(--surface3)]/80 flex items-center justify-center">
                      {topBook ? (
                        <MiniCover book={topBook} className="w-7 h-10 border-0 rounded-[5px]" />
                      ) : (
                        <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                          {day.dayNumber}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-[var(--text2)] tabular-nums leading-none">
                      {day.pages > 0 ? day.pages : '·'}
                    </span>
                  </div>
                );
              })}
            </div>
            {week.activeDaysCount === 0 && (
              <p className="text-[11px] text-[var(--text3)] text-center pt-0.5">
                Update progress on any book to fill your weekly strip.
              </p>
            )}
          </CardShell>
        );
      }

      case 'yearly_goal': {
        const goal = snapshot.yearlyGoal;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title={`${goal.year} Reading Goal`}
            icon={<Target className="w-4 h-4" />}
            rightSlot={
              <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                {goal.booksPercent}%
              </span>
            }
          >
            <button
              type="button"
              onClick={onOpenGoalsModal}
              className="m3-press w-full text-left rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)]/80 p-3 space-y-2.5 cursor-pointer"
            >
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--text)] tabular-nums">
                    {goal.completedBooks} of {goal.targetBooks} books
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                    {Math.max(0, goal.targetBooks - goal.completedBooks)} to go
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--surface3)] overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full bg-[var(--amber)]"
                    style={{ transform: `scaleX(${toProgressScale(goal.booksPercent)})` }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text2)] tabular-nums">
                    {goal.completedPages.toLocaleString()} / {goal.targetPages.toLocaleString()} pages
                  </span>
                  <span className="font-mono text-[var(--text3)] tabular-nums">
                    {goal.pagesPercent}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--surface3)] overflow-hidden">
                  <div
                    className="h-full w-full origin-left rounded-full bg-[var(--sage)]"
                    style={{ transform: `scaleX(${toProgressScale(goal.pagesPercent)})` }}
                  />
                </div>
              </div>
            </button>
          </CardShell>
        );
      }

      case 'streak_heatmap': {
        const { streak, heatmap, pace } = snapshot;
        const totalCols = heatmap.weeks.length;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Streak & Activity"
            icon={<Flame className="w-4 h-4" />}
            rightSlot={
              <button
                type="button"
                onClick={onOpenInsightsModal}
                className="m3-press min-h-[36px] px-2 rounded-lg text-[11px] font-semibold text-[var(--amber)] hover:bg-[var(--surface2)] cursor-pointer"
              >
                Insights
              </button>
            }
          >
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex items-baseline gap-2">
                <span className="text-[20px] font-black font-mono text-[var(--text)] tabular-nums">
                  {streak.currentStreak}d
                </span>
                <span className="text-[11px] text-[var(--text3)]">
                  current · best {streak.bestStreak}d
                </span>
              </div>
              <span className="text-[11px] text-[var(--text3)] text-right truncate">
                {pace.hasEnoughData && pace.pagesPerActiveDay !== null
                  ? `~${Math.round(pace.pagesPerActiveDay)} p/day`
                  : pace.emptyMessage}
              </span>
            </div>

            <div className="overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="min-w-[300px] space-y-1">
                {/* Month labels */}
                <div
                  className="grid gap-[3px] text-[10px] text-[var(--text3)] font-mono"
                  style={{ gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))` }}
                >
                  {heatmap.weeks.map((_, wIdx) => {
                    const labelObj = heatmap.monthLabels.find((m) => m.weekIndex === wIdx);
                    return (
                      <div key={wIdx} className="truncate leading-none">
                        {labelObj ? labelObj.label : ''}
                      </div>
                    );
                  })}
                </div>

                {/* 26-week grid */}
                <div
                  className="grid gap-[3px]"
                  style={{ gridTemplateColumns: `repeat(${totalCols}, minmax(0, 1fr))` }}
                >
                  {heatmap.weeks.map((weekCol, wIdx) => (
                    <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                      {weekCol.map((cell) => (
                        <div
                          key={cell.date}
                          title={
                            cell.isFuture
                              ? cell.date
                              : `${cell.date}: ${cell.pages} pages${cell.estimated ? ' (est.)' : ''}`
                          }
                          className={`aspect-square rounded-[2px] ${
                            cell.isFuture ? 'bg-transparent' : HEATMAP_LEVEL_CLASS[cell.level]
                          } ${cell.isToday ? 'ring-1 ring-[var(--amber)] ring-offset-1 ring-offset-[var(--surface)]' : ''}`}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {heatmap.activeDaysInRange === 0 && (
              <p className="text-[11px] text-[var(--text3)] text-center">
                No reading activity logged in the last 26 weeks yet.
              </p>
            )}
          </CardShell>
        );
      }

      case 'recently_completed': {
        const list = snapshot.recentlyCompleted;
        const currentYear = Number(snapshot.todayKey.slice(0, 4));
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Recently Completed"
            icon={<CheckCircle2 className="w-4 h-4" />}
            rightSlot={
              list.length > 0 ? (
                <button
                  type="button"
                  onClick={onSeeAllCompleted}
                  className="m3-press min-h-[36px] px-2 rounded-lg text-[11px] font-semibold text-[var(--amber)] hover:bg-[var(--surface2)] cursor-pointer"
                >
                  See all
                </button>
              ) : undefined
            }
          >
            {list.length === 0 ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                No finished books yet
              </p>
            ) : (
              <div className="divide-y divide-[var(--border)]/60">
                {list.map((book) => {
                  const finishedLabel = getBookDisplayFinishDate(book, currentYear);
                  return (
                    <button
                      key={book.id}
                      type="button"
                      onClick={() => onSelectBook(book)}
                      className="m3-press w-full min-h-[54px] py-2 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <MiniCover book={book} className="w-9 h-[50px]" />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-bold text-[var(--text)] truncate">
                            {book.title}
                          </span>
                          {finishedLabel && (
                            <span className="text-[11px] font-mono text-[var(--text3)] shrink-0 tabular-nums">
                              {finishedLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text3)] truncate">
                          {book.author || 'Unknown author'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardShell>
        );
      }

      case 'recently_added': {
        const list = snapshot.recentlyAdded;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Recently Added"
            icon={<BookOpen className="w-4 h-4" />}
          >
            {list.length === 0 ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                Add books to your library to see the newest additions here.
              </p>
            ) : (
              <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {list.map((book) => (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() => onSelectBook(book)}
                    className="m3-press snap-start shrink-0 w-[86px] text-left space-y-1 cursor-pointer"
                  >
                    <MiniCover book={book} className="w-[86px] h-[122px]" />
                    <div className="text-[11px] font-bold text-[var(--text)] truncate leading-tight">
                      {book.title}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardShell>
        );
      }

      case 'discover_new': {
        const book = snapshot.discoverUnread;
        return (
          <CardShell
            key={cardId}
            testId={cardId}
            title="Discover Something New"
            icon={<Compass className="w-4 h-4" />}
            rightSlot={
              book ? (
                <button
                  type="button"
                  onClick={() => setDiscoverSalt((s) => s + 1)}
                  aria-label="Reroll discovery book"
                  title="Show another unread book"
                  className="m3-press min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              ) : undefined
            }
          >
            {!book ? (
              <p className="py-3 text-[12px] text-[var(--text3)]">
                Every book in your library has been started or finished!
              </p>
            ) : (
              <button
                type="button"
                onClick={() => onSelectBook(book)}
                className="m3-press w-full flex items-center gap-3 rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)]/80 p-2.5 text-left cursor-pointer"
              >
                <MiniCover book={book} className="w-11 h-[64px]" />
                <div className="min-w-0 flex-1">
                  <h4 className="text-[13px] font-bold text-[var(--text)] truncate">
                    {book.title}
                  </h4>
                  <p className="text-[11px] text-[var(--text2)] truncate">
                    {book.author || 'Unknown author'}
                  </p>
                  {book.genre && (
                    <p className="text-[11px] text-[var(--text3)] truncate mt-0.5">{book.genre}</p>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text3)] shrink-0" />
              </button>
            )}
          </CardShell>
        );
      }
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto space-y-3 pb-6" data-dashboard-view="true">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h2 className="font-serif-title font-bold text-[18px] text-[var(--text)] leading-tight">
            Dashboard
          </h2>
          <p className="text-[11px] text-[var(--text3)] truncate tabular-nums">
            {snapshot.breakdown.readingCount} reading · {snapshot.breakdown.completedCount} finished ·{' '}
            {snapshot.streak.currentStreak}d streak
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsCustomizeOpen(true)}
          aria-label="Customize dashboard"
          title="Customize cards"
          className="m3-press min-w-[44px] min-h-[44px] px-3 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--amber)] flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span className="text-[12px] font-semibold">Customize</span>
        </button>
      </div>

      {/* Empty Library Welcome CTA (real zero counts, clear Add book action) */}
      {books.length === 0 && (
        <div
          data-dashboard-empty-library="true"
          className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-5 text-center space-y-2.5"
        >
          <div className="w-10 h-10 mx-auto rounded-full bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-serif-title font-bold text-[15px] text-[var(--text)]">
              Your library is empty
            </h3>
            <p className="text-[12px] text-[var(--text3)] max-w-sm mx-auto">
              Add your first book to start tracking progress, goals, and reading streaks.
            </p>
          </div>
          {onOpenAddBook && (
            <button
              type="button"
              data-dashboard-add-book="true"
              onClick={onOpenAddBook}
              className="m3-press inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-[12px] bg-[var(--amber)] text-[var(--amber-contrast)] text-[12.5px] font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add book</span>
            </button>
          )}
        </div>
      )}

      {/* Cards Stack */}
      {visibleOrder.length === 0 ? (
        <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-6 text-center space-y-2">
          <p className="text-[14px] font-bold text-[var(--text)]">All dashboard cards are hidden</p>
          <p className="text-[12px] text-[var(--text3)]">
            Open Customize to choose which cards to show.
          </p>
          <button
            type="button"
            onClick={() => setIsCustomizeOpen(true)}
            className="m3-press mt-2 min-h-[44px] px-4 rounded-[12px] bg-[var(--amber)] text-[var(--amber-contrast)] text-[12px] font-bold cursor-pointer"
          >
            Customize Dashboard
          </button>
        </div>
      ) : (
        <div className="space-y-3">{visibleOrder.map((cardId) => renderCard(cardId))}</div>
      )}

      <DashboardCustomizeSheet
        isOpen={isCustomizeOpen}
        settings={settings}
        onChange={onSettingsChange}
        onClose={() => setIsCustomizeOpen(false)}
      />
    </div>
  );
});

DashboardView.displayName = 'DashboardView';
