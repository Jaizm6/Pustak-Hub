import React, { memo } from 'react';
import { BookOpen } from 'lucide-react';
import { Book, BookStatus } from '../types/book';

interface BookCardGridProps {
  book: Book;
  index: number;
  onSelect?: (book: Book) => void;
  onClick?: () => void;
}

export function statusBadge(status: BookStatus) {
  const common =
    'inline-flex items-center justify-center px-2 py-0.5 h-4 rounded-full text-[7px] sm:text-[8px] font-black uppercase tracking-wider text-center shadow-2xs border select-none transition-all leading-none';

  switch (status) {
    case 'reading':
      return <span className={`${common} bg-emerald-600 text-white border-emerald-400/50`}>READ</span>;
    case 'completed':
      return <span className={`${common} bg-amber-500 text-slate-950 border-amber-300/60 font-black`}>DONE</span>;
    case 'planned':
      return <span className={`${common} bg-sky-600 text-white border-sky-400/50`}>PLAN</span>;
    case 'paused':
      return <span className={`${common} bg-indigo-600 text-white border-indigo-400/50`}>HOLD</span>;
    case 'abandoned':
      return <span className={`${common} bg-rose-600 text-white border-rose-400/50`}>DROP</span>;
  }
}

export function formatBadge(format?: string) {
  if (!format || format === 'paperback' || format === 'epub') return null;
  const label = format === 'cbz' ? 'COMIC' : format.toUpperCase();
  return (
    <span className="inline-flex items-center justify-center px-1.5 py-0.5 h-3.5 rounded-full text-[7px] font-mono font-bold tracking-wider bg-black/75 text-white/95 backdrop-blur-xs border border-white/20 select-none shadow-2xs">
      {label}
    </span>
  );
}

export const coverGradientClasses = ['cover-c0', 'cover-c1', 'cover-c2', 'cover-c3', 'cover-c4', 'cover-c5'];

export const BookCardGrid: React.FC<BookCardGridProps> = memo(({ book, index, onSelect, onClick }) => {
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
      className="m3-card-grid-perf m3-press group bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber)]/55 rounded-[20px] hover:rounded-[24px] overflow-hidden cursor-pointer flex flex-col h-[208px] sm:h-[224px] select-none shadow-xs hover:shadow-lg"
    >
      {/* M3 Tonal Cover Container */}
      <div className="relative h-26 sm:h-28 w-full overflow-hidden flex items-center justify-center bg-[var(--surface2)] flex-shrink-0 rounded-b-[14px]">
        {book.coverUrl ? (
          <img
            src={book.coverUrl}
            alt={book.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.38,1.21,0.22,1)] group-hover:scale-[1.04]"
          />
        ) : (
          <div className={`w-full h-full ${colorClass} p-2 flex flex-col items-center justify-center text-center text-white/90`}>
            <BookOpen className="w-4 h-4 mb-0.5 opacity-60" />
            <h3 className="font-serif-title font-bold text-[11px] leading-tight line-clamp-2 px-1">
              {book.title}
            </h3>
            <p className="text-[9px] font-normal opacity-75 mt-0.5 truncate max-w-full">
              {book.author || 'Unknown Author'}
            </p>
          </div>
        )}

        {/* Format Badge (EPUB & Paperback hidden) */}
        {book.format && (
          <div className="absolute top-1.5 left-1.5">
            {formatBadge(book.format)}
          </div>
        )}

        {/* Status Pill Badge */}
        <div className="absolute top-1.5 right-1.5">
          {statusBadge(book.status)}
        </div>

        {/* Curated Lists Pill Badge */}
        {book.shelves && book.shelves.length > 0 && (
          <div
            className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/80 backdrop-blur-xs text-[7px] font-mono font-bold text-[var(--amber)] border border-[var(--amber)]/35 flex items-center gap-0.5 select-none shadow-2xs"
            title={`${book.shelves.length} Curated Lists`}
          >
            <span>✨</span>
            <span>{book.shelves.length}</span>
          </div>
        )}
      </div>

      {/* Info Container */}
      <div className="p-2.5 flex-1 flex flex-col justify-between space-y-1 min-w-0">
        <div className="min-w-0">
          <h3
            className="font-serif-title font-bold text-[11px] sm:text-xs text-[var(--text)] line-clamp-1 group-hover:text-[var(--amber)] transition-colors leading-tight"
            title={book.title}
          >
            {book.title}
          </h3>
          <p className="text-[10px] text-[var(--text3)] font-normal truncate mt-0.5">
            {book.author || 'Unknown Author'}
          </p>

          {/* Calibre-Web Series Tag or Rating */}
          {book.series ? (
            <div className="flex items-center gap-1 text-[8px] font-mono font-normal text-[var(--amber)] truncate mt-0.5">
              <span className="truncate">📚 {book.series}</span>
              {book.seriesIndex !== undefined && <span className="flex-shrink-0">#{book.seriesIndex}</span>}
            </div>
          ) : (
            <div className="flex items-center gap-1 mt-0.5 text-[9px] text-[var(--text3)] font-normal">
              {book.globalRating ? (
                <div className="flex items-center gap-1 truncate">
                  <span
                    className="stars-bar text-[10px] font-bold leading-none"
                    style={{ '--p': `${(book.globalRating / 5) * 100}%` } as any}
                  >
                    ★★★★★
                  </span>
                  <span className="font-normal text-[var(--text2)] text-[9px]">{book.globalRating.toFixed(1)}</span>
                </div>
              ) : book.rating > 0 ? (
                <div className="flex items-center gap-0.5 text-[var(--amber)] font-normal text-[9px]">
                  <span>{'★'.repeat(book.rating)}</span>
                </div>
              ) : (
                <span className="text-[8px] text-[var(--text3)] font-normal italic">Not rated</span>
              )}
            </div>
          )}
        </div>

        {/* M3 Expressive Thick Linear Progress Indicator with End Stop-Dot */}
        <div className="space-y-1 pt-0.5">
          <div className="relative w-full h-1.5 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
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
          <div className="flex items-center justify-between text-[8px] sm:text-[9px] text-[var(--text3)] font-normal">
            <span>
              {book.pagesRead}/{book.totalPages || '?'} p
            </span>
            <span className="font-mono font-medium text-[var(--text2)]">{percent}%</span>
          </div>
        </div>
      </div>
    </div>
  );
});

BookCardGrid.displayName = 'BookCardGrid';
