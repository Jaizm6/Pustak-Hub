import React, { memo, useRef } from 'react';
import { SlidersHorizontal, Star } from 'lucide-react';
import { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { getBookProgressPercent } from '../utils/bookProgress';
import { openProgressSheet } from '../utils/progressSheetStore';
import { createBookCardTapHandlers, BookCardTapState } from '../utils/bookCardTap';
import { preloadBookDetailPage } from '../utils/preloadChunks';
import { statusBadge, coverGradientClasses } from './BookCardGrid';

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
        className="m3-card-list-perf touch-manipulation m3-press group bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/50 hover:bg-[var(--surface2)] rounded-[16px] px-2.5 py-2 sm:px-3 sm:py-2.5 flex items-center gap-2.5 sm:gap-3 cursor-pointer select-none shadow-2xs transition-colors"
      >
        {/* Compact 5:7 Cover Thumbnail */}
        <div className="w-10 sm:w-11 aspect-[5/7] rounded-[8px] overflow-hidden bg-[var(--surface2)] shrink-0 border border-[var(--border)] relative">
          {coverSrc ? (
            <img
              src={coverSrc}
              alt={book.title}
              width={80}
              height={112}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className={`w-full h-full ${colorClass} p-1 flex flex-col items-center justify-center text-center text-white/95 text-[7px] font-serif-title font-bold leading-tight`}
            >
              <span className="line-clamp-3">{book.title}</span>
            </div>
          )}
        </div>

        {/* Main Content Column */}
        <div className="flex-1 min-w-0 space-y-1">
          {/* Row 1: Title + Rating + Status */}
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-serif-title font-bold text-xs sm:text-[13.5px] text-[var(--text)] leading-snug truncate group-hover:text-[var(--amber)] transition-colors">
              {book.title}
            </h3>
            <div className="flex items-center gap-1.5 shrink-0">
              {displayRating !== null && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-semibold text-[var(--amber)] tabular-nums">
                  <Star className="w-2.5 h-2.5 fill-[var(--amber)] text-[var(--amber)]" />
                  {displayRating.toFixed(1)}
                </span>
              )}
              {statusBadge(book.status)}
            </div>
          </div>

          {/* Row 2: Compact Author · Genre · Year */}
          <div className="flex items-center gap-1.5 text-[10.5px] sm:text-[11px] text-[var(--text3)] truncate min-w-0">
            <span className="font-medium text-[var(--text2)] truncate">
              {book.author || 'Unknown Author'}
            </span>
            {book.genre && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{book.genre}</span>
              </>
            )}
            {book.publishedYear && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline font-mono tabular-nums shrink-0">
                  {book.publishedYear}
                </span>
              </>
            )}
          </div>

          {/* Row 3: Slim Progress Strip + Update Progress Trigger */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 h-1.5 bg-[var(--surface3)] rounded-full overflow-hidden max-w-[180px]">
                <div
                  className={`h-full rounded-full ${
                    isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
                  }`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <span className="text-[9.5px] sm:text-[10px] text-[var(--text3)] font-mono tabular-nums shrink-0">
                {book.totalPages > 0 ? (
                  <>
                    {book.pagesRead || 0}/{book.totalPages}p
                    <span className="ml-1 font-semibold text-[var(--text2)]">{percent}%</span>
                  </>
                ) : (
                  <span className="font-semibold text-[var(--text2)]">{percent}%</span>
                )}
              </span>
            </div>

            <div
              className="flex items-center gap-1 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleBookCardListProgressClick(book);
                }}
                title="Update progress"
                className="m3-press px-2 py-0.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[10px] font-semibold text-[var(--amber)] flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal className="w-2.5 h-2.5" />
                <span>Update</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

BookCardList.displayName = 'BookCardList';
