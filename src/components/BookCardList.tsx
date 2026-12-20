import React, { memo, useRef } from 'react';
import { SlidersHorizontal, Star } from 'lucide-react';
import { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { getBookProgressPercent } from '../utils/bookProgress';
import { openProgressSheet } from '../utils/progressSheetStore';
import { createBookCardTapHandlers, BookCardTapState } from '../utils/bookCardTap';
import { preloadBookDetailPage } from '../utils/preloadChunks';
import { statusBadge, coverGradientClasses } from './BookCardGrid';
import { useFirstRenderStagger } from '../hooks/useFirstRenderStagger';

export function handleBookCardListProgressClick(book: Book): void {
  openProgressSheet(book);
}

interface BookCardListProps {
  book: Book;
  index: number;
  onSelect?: (book: Book) => void;
  onClick?: () => void;
}

/**
 * Minimal Unified List Card (Merges Brief & Full):
 * Compact shortened 5:7 cover, essential metadata, crisp progress strip,
 * and safe Update progress sheet trigger.
 */
export const BookCardList: React.FC<BookCardListProps> = memo(
  ({ book, index, onSelect, onClick }) => {
    const { src: coverSrc } = useBookCover(book);
    const percent = getBookProgressPercent(book);
    const isDone = book.status === 'completed';
    const colorClass = coverGradientClasses[index % coverGradientClasses.length];
    const displayRating =
      book.rating > 0 ? book.rating : book.globalRating ? book.globalRating : null;

    const tapStateRef = useRef<BookCardTapState>({
      pointerStart: null,
      suppressClickUntil: 0,
    });

    const handleActivate = () => {
      if (onSelect) onSelect(book);
      else if (onClick) onClick();
    };

    const tapHandlers = createBookCardTapHandlers({
      state: tapStateRef.current,
      onOpen: handleActivate,
      onPreload: () => {
        void preloadBookDetailPage();
      },
    });

    const stagger = useFirstRenderStagger(index);

    return (
      <div
        onPointerDown={tapHandlers.onPointerDown}
        onPointerUp={tapHandlers.onPointerUp}
        onPointerCancel={tapHandlers.onPointerCancel}
        onTouchStart={tapHandlers.onTouchStart}
        onClick={tapHandlers.onClick}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleActivate();
          }
        }}
        style={stagger.style as React.CSSProperties | undefined}
        className={`m3-card-list-perf touch-manipulation m3-press group bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/50 hover:bg-[var(--surface2)] rounded-[12px] min-h-[44px] px-[var(--row-px,8px)] py-[var(--row-py,6px)] flex items-center gap-2 cursor-pointer select-none transition-colors ${stagger.className}`.trim()}
      >
        {/* Compact 5:7 Cover Thumbnail */}
        <div className="w-8 sm:w-9 aspect-[5/7] rounded-[6px] overflow-hidden bg-[var(--surface2)] shrink-0 border border-[var(--border)] relative">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={book.title}
              width={72}
              height={100}
              loading={index < 18 ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className={`w-full h-full ${colorClass} p-0.5 flex flex-col items-center justify-center text-center text-white text-[7px] font-serif-title font-bold leading-tight`}
            >
              <span className="line-clamp-3">{book.title}</span>
            </div>
          )}
        </div>

        {/* Main Compact Content: Title + Author + Status Chip + Progress Bar */}
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1 flex items-baseline gap-1.5">
              <h3 className="font-serif-title font-bold text-[13px] text-[var(--text)] leading-tight truncate group-hover:text-[var(--amber)] transition-colors">
                {book.title}
              </h3>
              <span className="hidden sm:inline text-[11px] text-[var(--text3)] truncate shrink-0 max-w-[38%]">
                {book.author || 'Unknown Author'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {displayRating !== null && (
                <span className="hidden sm:inline-flex items-center gap-0.5 text-[11px] font-mono font-semibold text-[var(--amber)] tabular-nums">
                  <Star className="w-2.5 h-2.5 fill-[var(--amber)] text-[var(--amber)]" />
                  {displayRating.toFixed(1)}
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded-md bg-[var(--surface2)] border border-[var(--border)] leading-none">
                {statusBadge(book.status)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <span className="sm:hidden text-[11px] text-[var(--text3)] truncate max-w-[46%] leading-tight">
              {book.author || 'Unknown Author'}
            </span>
            <div className="relative flex-1 h-1.5 bg-[var(--surface3)] rounded-full overflow-hidden max-w-[180px]">
              <div
                className={`h-full w-full origin-left rounded-full ${
                  isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
                }`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, percent / 100))})` }}
              />
            </div>
            <span className="text-[11px] text-[var(--text3)] font-mono tabular-nums shrink-0 leading-none">
              {percent}%
            </span>
          </div>
        </div>

        {/* 44x44 Progress Sheet Trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleBookCardListProgressClick(book);
          }}
          aria-label="Update progress"
          title="Update progress"
          className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 -mr-1 rounded-full text-[var(--amber)] hover:bg-[var(--surface3)] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>
    );
  }
);

BookCardList.displayName = 'BookCardList';
