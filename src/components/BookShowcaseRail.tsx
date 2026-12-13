import React, { useRef, useState, useEffect, useCallback, memo } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { Book } from '../types/book';
import { BookCardGrid } from './BookCardGrid';

interface BookShowcaseRailProps {
  title: string;
  subtitle?: string;
  books: Book[];
  onSelectBook: (book: Book) => void;
  onSeeAll?: () => void;
  seeAllLabel?: string;
}

export const BookShowcaseRail: React.FC<BookShowcaseRailProps> = memo(({
  title,
  subtitle,
  books,
  onSelectBook,
  onSeeAll,
  seeAllLabel = 'See all',
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 12);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    return () => ro.disconnect();
  }, [books.length, updateScrollState]);

  const scrollByAmount = (direction: 'left' | 'right') => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'left' ? -delta : delta,
      behavior: 'smooth',
    });
  };

  if (books.length === 0) return null;

  return (
    <section className="mb-5 group/rail">
      {/* Editorial Section Header */}
      <div className="flex items-end justify-between gap-3 mb-2.5 px-0.5">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5">
            <h2
              className="font-serif-title text-[17px] sm:text-[19px] font-bold tracking-tight text-[var(--text)] truncate"
            >
              {title}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-[var(--text3)] shrink-0">
              {books.length}
            </span>
          </div>
          {subtitle && (
            <p className="text-[11.5px] text-[var(--text3)] mt-0.5 truncate">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Desktop scroll arrows */}
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollByAmount('left')}
              disabled={!canScrollLeft}
              aria-label={`Scroll ${title} left`}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text2)] bg-[var(--surface2)]/70 hover:bg-[var(--surface3)] hover:text-[var(--text)] disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount('right')}
              disabled={!canScrollRight}
              aria-label={`Scroll ${title} right`}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text2)] bg-[var(--surface2)]/70 hover:bg-[var(--surface3)] hover:text-[var(--text)] disabled:opacity-25 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text2)] hover:text-[var(--amber)] px-2.5 py-1 rounded-full hover:bg-[var(--surface2)]/70 transition-colors cursor-pointer"
            >
              <span>{seeAllLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Poster Strip */}
      <div className="relative">
        <div
          ref={scrollerRef}
          onScroll={updateScrollState}
          className="flex gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1.5 pt-0.5 -mx-1 px-1 snap-x snap-mandatory scroll-pl-1"
        >
          {books.map((book, idx) => (
            <div
              key={book.id}
              className="w-[84px] sm:w-[98px] md:w-[106px] shrink-0 snap-start"
            >
              <BookCardGrid book={book} index={idx} onSelect={onSelectBook} />
            </div>
          ))}
        </div>

        {/* Subtle Edge Fade Masks on Desktop when scrollable */}
        {canScrollLeft && (
          <div className="hidden sm:block pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[var(--bg)] to-transparent" />
        )}
        {canScrollRight && (
          <div className="hidden sm:block pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[var(--bg)] to-transparent" />
        )}
      </div>
    </section>
  );
});

BookShowcaseRail.displayName = 'BookShowcaseRail';
