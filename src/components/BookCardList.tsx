import React, { memo } from 'react';
import { Book } from '../types/book';
import { statusBadge, coverGradientClasses } from './BookCardGrid';

interface BookCardListProps {
  book: Book;
  index: number;
  onSelect?: (book: Book) => void;
  onClick?: () => void;
}

export const BookCardList: React.FC<BookCardListProps> = memo(({ book, index, onSelect, onClick }) => {
  const percent = book.totalPages > 0 ? Math.min(100, Math.round((book.pagesRead / book.totalPages) * 100)) : 0;
  const isDone = book.status === 'completed';
  const colorClass = coverGradientClasses[index % coverGradientClasses.length];

  const handleActivate = () => {
    if (onSelect) onSelect(book);
    else if (onClick) onClick();
  };

  return (
    <div
      onClick={handleActivate}
      className="m3-card-list-perf m3-press group bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/55 hover:bg-[var(--surface2)] rounded-[18px] hover:rounded-[22px] px-2 py-1.5 sm:px-3 sm:py-2 flex items-center gap-2.5 sm:gap-3 cursor-pointer select-none shadow-2xs hover:shadow-md"
    >
      {/* Cover Thumbnail */}
      <div className="w-10 h-14 sm:w-12 sm:h-16 rounded-[12px] overflow-hidden bg-[var(--surface2)] flex-shrink-0 flex items-center justify-center border border-[var(--border)] shadow-2xs relative">
        {book.coverUrl ? (
          <img
            src={book.coverUrl}
            alt={book.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.38,1.21,0.22,1)] group-hover:scale-105"
          />
        ) : (
          <div className={`w-full h-full ${colorClass} p-0.5 flex flex-col items-center justify-center text-center text-white/90 text-[7px] font-serif-title font-bold leading-tight`}>
            <span className="line-clamp-2">{book.title}</span>
          </div>
        )}
      </div>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 space-y-1">
        {/* Title */}
        <h3 className="font-serif-title font-bold text-xs sm:text-sm text-[var(--text)] leading-snug line-clamp-1 group-hover:text-[var(--amber)] transition-colors">
          {book.title}
        </h3>

        {/* Author, Rating & Status Badge */}
        <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] text-[var(--text3)] font-normal">
          <div className="flex items-center gap-2 truncate min-w-0">
            <span className="font-medium text-[var(--text2)] truncate">{book.author || 'Unknown Author'}</span>
            {book.globalRating ? (
              <span className="flex items-center gap-1 shrink-0">
                <span
                  className="stars-bar text-[9px] font-bold leading-none"
                  style={{ '--p': `${(book.globalRating / 5) * 100}%` } as any}
                >
                  ★★★★★
                </span>
                <span className="font-normal text-[var(--text2)] text-[9px]">{book.globalRating.toFixed(1)}</span>
              </span>
            ) : book.rating > 0 ? (
              <span className="text-[var(--amber)] font-normal text-[9px] shrink-0">
                {'★'.repeat(book.rating)}
              </span>
            ) : null}
          </div>

          <div className="flex-shrink-0">
            {statusBadge(book.status)}
          </div>
        </div>

        {/* M3 Expressive Thick Inline Progress Bar with End Stop-Dot */}
        <div className="flex items-center gap-2 pt-0.5">
          <div className="relative flex-1 h-1.5 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
            <div
              className={`h-full rounded-full transition-all duration-300 ease-[cubic-bezier(0.2,0,0,1)] ${
                isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
              }`}
              style={{ width: `${percent}%` }}
            />
            {percent < 98 && (
              <span
                className={`absolute right-0.5 w-1 h-1 rounded-full ${
                  isDone ? 'bg-[var(--amber)]/60' : 'bg-[var(--sage)]/60'
                }`}
              />
            )}
          </div>
          <div className="flex items-center gap-1 text-[8px] text-[var(--text3)] font-mono flex-shrink-0">
            <span>{book.pagesRead}/{book.totalPages || '?'} p</span>
            <span className="font-semibold text-[var(--text2)]">{percent}%</span>
          </div>
        </div>
      </div>
    </div>
  );
});

BookCardList.displayName = 'BookCardList';
