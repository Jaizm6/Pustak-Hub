import React, { useState, useEffect, useMemo, memo } from 'react';
import {
  BookOpen,
  Info,
  ChevronLeft,
  ChevronRight,
  Heart,
  Star,
} from 'lucide-react';
import { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { coverGradientClasses } from './BookCardGrid';

interface ContinueReadingHeroProps {
  readingBooks: Book[];
  allBooks: Book[];
  onOpenReader: (book: Book) => void;
  onSelectBook: (book: Book) => void;
  onToggleFavorite?: (book: Book) => void;
}

/**
 * Compact, Fixed-Height Continue Reading Spotlight Card:
 * Strictly locked dimensions (h-[188px] sm:h-[206px]) so manual book switching
 * NEVER changes card height or shifts layout. Purely manual slide controls
 * (no unexpected auto-jumping) with blurred atmospheric artwork backdrop.
 */
export const ContinueReadingHero: React.FC<ContinueReadingHeroProps> = memo(({
  readingBooks,
  allBooks,
  onOpenReader,
  onSelectBook,
  onToggleFavorite,
}) => {
  const slides = useMemo(() => {
    const picked: Book[] = [];
    const seen = new Set<string>();
    const pushUnique = (list: Book[], limit: number) => {
      for (const b of list) {
        if (picked.length >= limit) break;
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        picked.push(b);
      }
    };

    const sortedReading = [...readingBooks].sort(
      (a, b) =>
        Number(Boolean(b.coverUrl || b.hasLocalCover)) -
        Number(Boolean(a.coverUrl || a.hasLocalCover))
    );
    pushUnique(sortedReading, 5);

    if (picked.length < 5) {
      pushUnique(allBooks.filter((b) => b.isFavorite), 5);
    }
    if (picked.length < 5) {
      const topRated = [...allBooks]
        .filter(
          (b) =>
            Boolean(b.coverUrl || b.hasLocalCover) ||
            (b.rating || 0) >= 4 ||
            (b.globalRating || 0) >= 4.2
        )
        .sort((a, b) => {
          const scoreA =
            (a.coverUrl || a.hasLocalCover ? 10 : 0) + (a.rating || 0) * 2 + (a.globalRating || 0);
          const scoreB =
            (b.coverUrl || b.hasLocalCover ? 10 : 0) + (b.rating || 0) * 2 + (b.globalRating || 0);
          return scoreB - scoreA;
        });
      pushUnique(topRated, 5);
    }
    if (picked.length === 0) {
      pushUnique(allBooks, 3);
    }
    return picked;
  }, [readingBooks, allBooks]);

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  const activeCandidate = slides[activeIndex] || slides[0] || null;
  const { src: activeCoverSrc } = useBookCover(activeCandidate);

  if (slides.length === 0 || !activeCandidate) return null;

  const active = activeCandidate;
  const percent =
    active.totalPages > 0
      ? Math.min(100, Math.round(((active.pagesRead || 0) / active.totalPages) * 100))
      : 0;
  const isReading = active.status === 'reading';
  const displayRating =
    active.rating > 0 ? active.rating : active.globalRating ? active.globalRating : null;

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };
  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % slides.length);
  };

  return (
    <section
      aria-label="Continue Reading Spotlight"
      className="relative overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface)] mb-4 sm:mb-5 shadow-md h-[168px] sm:h-[182px] flex flex-col justify-between"
    >
      {/* Lightweight Atmospheric Cover Backdrop (Zero live CSS blur GPU stall) */}
      {activeCoverSrc ? (
        <div
          key={`bg-${active.id}`}
          className="absolute inset-0 opacity-18 pointer-events-none"
          style={{
            backgroundImage: `url(${activeCoverSrc})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center 25%',
          }}
        />
      ) : (
        <div
          className={`absolute inset-0 opacity-24 ${coverGradientClasses[activeIndex % coverGradientClasses.length]} pointer-events-none`}
        />
      )}

      {/* Measured Contrast Scrims */}
      <div className="absolute inset-0 bg-gradient-to-r from-[var(--surface)] via-[var(--surface)]/84 to-[var(--surface)]/52 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-t from-[var(--surface)]/95 via-transparent to-[var(--surface)]/25 pointer-events-none" />

      {/* Locked-Geometry Content Row */}
      <div className="relative z-10 flex-1 min-h-0 overflow-hidden px-3 sm:px-5 py-2 flex items-center gap-3 sm:gap-4">
        {/* Compact 5:7 Standing Book Cover */}
        <button
          type="button"
          onClick={() => onSelectBook(active)}
          className="ehsaan-poster w-[62px] sm:w-[76px] h-[88px] sm:h-[108px] rounded-[10px] overflow-hidden bg-[var(--surface2)] shrink-0 cursor-pointer relative"
        >
          {activeCoverSrc ? (
            <img
              src={activeCoverSrc}
              alt={active.title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className={`w-full h-full ${coverGradientClasses[activeIndex % coverGradientClasses.length]} p-1.5 sm:p-2 flex flex-col justify-between text-left text-white`}
            >
              <BookOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5 opacity-70 shrink-0" />
              <span className="font-serif-title font-bold text-[9.5px] sm:text-[10.5px] leading-snug line-clamp-3">
                {active.title}
              </span>
              <span className="text-[8px] sm:text-[8.5px] text-white/75 truncate">{active.author}</span>
            </div>
          )}
          {percent > 0 && (
            <div className="absolute bottom-0 inset-x-0 h-[2.5px] bg-black/55">
              <div
                className={`h-full ${
                  active.status === 'completed' ? 'bg-[var(--amber)]' : 'bg-emerald-400'
                }`}
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </button>

        {/* Fixed-Slot Text & Actions Column (Guaranteed clearance on 360px+ screens) */}
        <div className="flex-1 min-w-0 h-[112px] sm:h-[124px] flex flex-col justify-between">
          {/* Top: Kicker + Title (max 2 lines) + Author */}
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] leading-none">
              <span className="font-semibold text-[var(--amber)] whitespace-nowrap">
                {isReading
                  ? 'Continue Reading'
                  : active.isFavorite
                    ? 'Featured Favorite'
                    : 'Featured Pick'}
              </span>
              {displayRating !== null && (
                <>
                  <span aria-hidden="true" className="text-[var(--text3)]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-500 tabular-nums shrink-0">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {displayRating.toFixed(1)}
                  </span>
                </>
              )}
              {active.genre && active.genre !== 'General' && active.genre !== 'Others' && (
                <>
                  <span aria-hidden="true" className="text-[var(--text3)] hidden sm:inline">
                    ·
                  </span>
                  <span className="text-[var(--text3)] truncate hidden sm:inline">
                    {active.genre}
                  </span>
                </>
              )}
            </div>

            <h2
              title={active.title}
              className="font-serif-title text-[15px] sm:text-[20px] font-bold text-[var(--text)] leading-[1.2] tracking-tight line-clamp-2"
            >
              {active.title}
            </h2>

            <p className="text-[11px] sm:text-xs text-[var(--text2)] truncate">
              {active.author || 'Unknown Author'}
              {active.totalPages > 0 ? ` · ${active.totalPages} pages` : ''}
            </p>
          </div>

          {/* Middle: Fixed-Height Progress Strip */}
          <div className="shrink-0 flex flex-col justify-center max-w-md">
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums mb-1 leading-none">
              <span className="text-[var(--amber)] font-semibold truncate">
                {percent > 0 ? `${percent}% read` : 'Ready to start'}
              </span>
              <span className="text-[var(--text3)] shrink-0">
                {active.pagesRead || 0} / {active.totalPages || '?'} p
              </span>
            </div>
            <div className="h-1 w-full rounded-full bg-[var(--text)]/12 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  active.status === 'completed' ? 'bg-[var(--amber)]' : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.max(percent, 2)}%` }}
              />
            </div>
          </div>

          {/* Bottom: Compact Action Buttons (Never overflows or clips on 360px mobile) */}
          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2 min-w-0 pt-0.5">
            <button
              type="button"
              onClick={() => onOpenReader(active)}
              className="m3-press h-8 px-3 sm:px-5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 stroke-[2.4] shrink-0" />
              <span>{isReading && percent > 0 ? 'Resume' : 'Read'}</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectBook(active)}
              className="m3-press h-8 px-2.5 sm:px-3.5 rounded-full bg-[var(--surface2)]/90 hover:bg-[var(--surface3)] border border-[var(--border2)] text-[var(--text)] text-[11.5px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap min-w-0 shrink"
            >
              <Info className="w-3.5 h-3.5 opacity-85 shrink-0" />
              <span className="truncate">Details</span>
            </button>

            {onToggleFavorite && (
              <button
                type="button"
                onClick={() => onToggleFavorite(active)}
                aria-label={active.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                title={active.isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                className={`m3-press w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
                  active.isFavorite
                    ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                    : 'bg-[var(--surface2)]/80 hover:bg-[var(--surface3)] border-[var(--border2)] text-[var(--text2)] hover:text-rose-400'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${active.isFavorite ? 'fill-rose-400' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact Fixed Footer Row for Manual Slide Switching */}
      <div className="relative z-10 h-9 px-3.5 sm:px-6 flex items-center justify-between gap-3 border-t border-[var(--border)]/75 bg-[var(--surface2)]/45 shrink-0">
        {slides.length > 1 ? (
          <>
            <div className="flex items-center gap-1.5">
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Show ${s.title}`}
                  className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                    idx === activeIndex
                      ? 'w-6 bg-[var(--amber)]'
                      : 'w-1.5 bg-[var(--text)]/20 hover:bg-[var(--text)]/40'
                  }`}
                />
              ))}
              <span className="text-[10px] font-mono tabular-nums text-[var(--text3)] ml-1.5">
                {activeIndex + 1} / {slides.length}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous book"
                className="m3-press w-6 h-6 rounded-full bg-[var(--surface)]/90 hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next book"
                className="m3-press w-6 h-6 rounded-full bg-[var(--surface)]/90 hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <span className="text-[10px] text-[var(--text3)]">Currently reading spotlight</span>
        )}
      </div>
    </section>
  );
});

ContinueReadingHero.displayName = 'ContinueReadingHero';
