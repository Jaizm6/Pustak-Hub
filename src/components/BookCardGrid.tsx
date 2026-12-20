import React, { memo, useState, useEffect, useRef } from 'react';
import { Check, Heart } from 'lucide-react';
import { Book, BookStatus } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { createBookCardTapHandlers, BookCardTapState } from '../utils/bookCardTap';
import { preloadBookDetailPage } from '../utils/preloadChunks';
import { useFirstRenderStagger } from '../hooks/useFirstRenderStagger';

interface BookCardGridProps {
  book: Book;
  index: number;
  onSelect?: (book: Book) => void;
  onClick?: () => void;
}

export function statusBadge(status: BookStatus) {
  switch (status) {
    case 'reading':
      return (
        <span className="text-[11px] font-semibold text-[var(--sage)] whitespace-nowrap select-none">
          Reading
        </span>
      );
    case 'completed':
      return (
        <span className="text-[11px] font-semibold text-[var(--amber)] whitespace-nowrap select-none">
          Finished
        </span>
      );
    case 'planned':
      return (
        <span className="text-[11px] font-medium text-[var(--text3)] whitespace-nowrap select-none">
          To Read
        </span>
      );
    case 'paused':
      return (
        <span className="text-[11px] font-medium text-[var(--blue)] whitespace-nowrap select-none">
          On Hold
        </span>
      );
    case 'abandoned':
      return (
        <span className="text-[11px] font-medium text-[var(--red)] whitespace-nowrap select-none">
          Dropped
        </span>
      );
  }
}

export function formatBadge(format?: string) {
  if (!format || format === 'paperback' || format === 'epub') return null;
  const label = format === 'cbz' ? 'COMIC' : format.toUpperCase();
  return (
    <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md text-[8px] font-mono font-semibold tracking-wider bg-black/75 text-white/95 select-none">
      {label}
    </span>
  );
}

export const coverGradientClasses = [
  'cover-c0',
  'cover-c1',
  'cover-c2',
  'cover-c3',
  'cover-c4',
  'cover-c5',
];

/**
 * Minimal 5:7 Editorial Poster Card (EhsaanPlay & Material 3 inspired):
 * Zero-SVG typographic edition fallback for coverless books, single-layer
 * hover elevation, clean hairline spine, and crisp quiet typography below.
 */
export const BookCardGrid: React.FC<BookCardGridProps> = memo(
  ({ book, index, onSelect, onClick }) => {
    const { src: coverSrc, isMissingLocalCover } = useBookCover(book);
    const [imgFailed, setImgFailed] = useState(false);

    useEffect(() => {
      setImgFailed(false);
    }, [coverSrc]);

    const percent =
      book.totalPages > 0
        ? Math.min(100, Math.round(((book.pagesRead || 0) / book.totalPages) * 100))
        : 0;
    const isDone = book.status === 'completed';
    const isReading = book.status === 'reading';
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
      <article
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
        className={`m3-card-grid-perf touch-manipulation group cursor-pointer flex flex-col select-none outline-none focus-visible:ring-2 focus-visible:ring-[var(--amber)] rounded-[12px] ${stagger.className}`.trim()}
      >
        {/* Compact Full-Bleed 5:7 Poster Cover */}
        <div className="ehsaan-poster relative w-full aspect-[5/7] rounded-[10px] sm:rounded-[11px] overflow-hidden bg-[var(--surface2)]">
          {coverSrc && !imgFailed ? (
            <img
              src={coverSrc}
              alt={book.title}
              width={160}
              height={224}
              loading={index < 18 ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth < 40 || img.naturalHeight < 50) {
                  setImgFailed(true);
                }
              }}
              className="w-full h-full object-cover object-center"
            />
          ) : (
            <div
              className={`w-full h-full ${colorClass} p-2 flex flex-col justify-between text-left text-white/95 relative`}
            >
              <div className="absolute inset-1.5 rounded-[6px] border border-white/12 pointer-events-none" />
              <div className="flex items-center justify-between text-[7.5px] font-mono text-white/55 tracking-wider uppercase relative z-10 px-0.5 pt-0.5">
                <span className="truncate max-w-[62%]">{book.genre || 'Volume'}</span>
                {book.publishedYear && <span className="tabular-nums">{book.publishedYear}</span>}
              </div>
              <div className="space-y-1 my-auto px-0.5 relative z-10">
                <h3 className="font-serif-title font-bold text-[11px] sm:text-[11.5px] leading-[1.2] line-clamp-3 tracking-tight">
                  {book.title}
                </h3>
                <div className="h-px w-5 bg-white/35" />
              </div>
              {isMissingLocalCover ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    window.dispatchEvent(
                      new CustomEvent('pustak-fetch-book-cover', { detail: { bookId: book.id } })
                    );
                  }}
                  className="relative z-20 self-start px-1.5 py-0.5 rounded bg-black/55 hover:bg-black/75 border border-white/20 text-[8.5px] font-semibold text-[var(--amber)] cursor-pointer"
                >
                  Fetch cover
                </button>
              ) : (
                <p className="text-[8.5px] sm:text-[9px] text-white/75 truncate relative z-10 px-0.5 pb-0.5">
                  {book.author || 'Unknown Author'}
                </p>
              )}
            </div>
          )}

          {/* Subtle Bottom Scrim When Progress or Status Shows */}
          {(isReading || isDone || percent > 0) && (
            <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/72 via-black/20 to-transparent pointer-events-none" />
          )}

          {/* Top-Left: Favorite Heart or Non-EPUB Format */}
          {(book.isFavorite || (book.format && book.format !== 'paperback' && book.format !== 'epub')) && (
            <div className="absolute top-1 left-1 sm:top-1.5 sm:left-1.5 flex items-center gap-1 z-10">
              {book.isFavorite && (
                <span
                  className="w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full bg-black/70 flex items-center justify-center text-rose-400"
                  title="Favorite"
                >
                  <Heart className="w-2.5 h-2.5 fill-rose-400" />
                </span>
              )}
              {book.format && formatBadge(book.format)}
            </div>
          )}

          {/* Top-Right: Crisp Rating Micro-Chip */}
          {displayRating !== null && (
            <div className="absolute top-1 right-1 sm:top-1.5 sm:right-1.5 z-10 px-1.5 py-0.5 rounded-md bg-black/72 text-[9px] sm:text-[9.5px] font-mono font-semibold text-amber-300 tabular-nums leading-none">
              ★{displayRating.toFixed(1)}
            </div>
          )}

          {/* Bottom Overlay Meta: Clean Quiet Progress % or Completed Check */}
          {isDone ? (
            <div className="absolute bottom-1.5 right-1 sm:bottom-2 sm:right-1.5 z-10 w-4 h-4 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] flex items-center justify-center">
              <Check className="w-2.5 h-2.5 stroke-[3]" />
            </div>
          ) : percent > 0 ? (
            <div className="absolute bottom-1.5 right-1.5 z-10 text-[9px] font-mono font-semibold text-white/95 tabular-nums">
              {percent}%
            </div>
          ) : null}

          {/* Edge-to-Edge 2.5px Progress Strip (compositor scaleX) */}
          {percent > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-[2.5px] bg-black/45 z-10 overflow-hidden">
              <div
                className={`h-full w-full origin-left ${isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'}`}
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, percent / 100))})` }}
              />
            </div>
          )}
        </div>

        {/* Clean Compact Typography Below Poster */}
        <div className="pt-1 px-0.5 space-y-0 min-w-0">
          <h3
            className="font-semibold text-[11px] sm:text-[12px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors leading-tight line-clamp-1"
            title={book.title}
          >
            {book.title}
          </h3>
          <p className="text-[11px] text-[var(--text3)] truncate leading-tight">
            {book.author || 'Unknown Author'}
          </p>
        </div>
      </article>
    );
  }
);

BookCardGrid.displayName = 'BookCardGrid';
