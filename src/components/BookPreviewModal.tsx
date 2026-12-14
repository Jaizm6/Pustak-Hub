import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  X,
  BookOpen,
  Star,
  CheckCircle2,
  Clock,
  Bookmark,
  PauseCircle,
  Plus,
  Minus,
  ArrowUpRight,
  Heart,
  BookMarked,
  Check,
} from 'lucide-react';
import { Book, BookStatus, Shelf } from '../types/book';
import { useBookCover, setBookCover, isBookAssetsAvailable } from '../utils/fileStore';
import { compressCoverUrl, isHttpsCoverUrl } from '../utils/storage';
import { fetchVerifiedBookMetadata } from '../utils/googleBooks';
import { coverGradientClasses } from './BookCardGrid';

interface BookPreviewModalProps {
  book: Book | null;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  onOpenFullDetail: (book: Book) => void;
  onOpenReader: (book: Book) => void;
  shelves: Shelf[];
  onToggleBookInShelf: (bookId: string, shelfId: string) => void;
  showToast: (msg: string) => void;
}

const STATUS_OPTIONS: Array<{
  id: BookStatus;
  label: string;
  icon: React.FC<any>;
}> = [
  { id: 'reading', label: 'Reading', icon: Clock },
  { id: 'planned', label: 'To Read', icon: Bookmark },
  { id: 'completed', label: 'Finished', icon: CheckCircle2 },
  { id: 'paused', label: 'On Hold', icon: PauseCircle },
];

/**
 * EhsaanPlay-inspired Sleek Quick Preview Sheet:
 * Atmospheric blurred cover backdrop, crisp 2:3 book poster, clean description excerpt,
 * 1-tap Status / Favorite / Half-Star Rating, quiet progress bar, Shelf placement,
 * and immediate jump to Read or the full ReadEra Pro "About Book" page.
 */
export const BookPreviewModal: React.FC<BookPreviewModalProps> = ({
  book,
  onClose,
  onUpdateBook,
  onOpenFullDetail,
  onOpenReader,
  shelves,
  onToggleBookInShelf,
  showToast,
}) => {
  const [showShelfPicker, setShowShelfPicker] = useState(false);
  const [isFetchingCover, setIsFetchingCover] = useState(false);
  const { src: coverSrc, isMissingLocalCover } = useBookCover(book);

  useEffect(() => {
    setShowShelfPicker(false);
  }, [book?.id]);

  if (!book) return null;

  const handleFetchCover = async () => {
    if (isFetchingCover) return;
    setIsFetchingCover(true);
    try {
      const meta = await fetchVerifiedBookMetadata(book.title, book.author || '', book.isbn);
      if (meta.coverUrl && isHttpsCoverUrl(meta.coverUrl)) {
        let hasLocalCover = Boolean(book.hasLocalCover);
        if (isBookAssetsAvailable()) {
          const compressed = await compressCoverUrl(meta.coverUrl);
          if (compressed) {
            await setBookCover(book.id, compressed);
            hasLocalCover = true;
          }
        }
        onUpdateBook({
          ...book,
          coverUrl: meta.coverUrl,
          hasLocalCover: hasLocalCover || undefined,
          coverSource: 'online',
        });
        showToast('Cover fetched');
      } else {
        showToast('No verified cover found online');
      }
    } catch {
      showToast('Failed to fetch cover');
    } finally {
      setIsFetchingCover(false);
    }
  };

  const percent =
    book.totalPages > 0
      ? Math.min(100, Math.round(((book.pagesRead || 0) / book.totalPages) * 100))
      : 0;
  const customShelves = shelves.filter((s) => !s.isSmart && !s.rule);

  const metaParts: string[] = [];
  if (book.genre && book.genre !== 'General' && book.genre !== 'Others') metaParts.push(book.genre);
  if (book.publishedYear) metaParts.push(String(book.publishedYear));
  if (book.totalPages > 0) metaParts.push(`${book.totalPages} pages`);
  if (book.series) {
    metaParts.push(`${book.series}${book.seriesIndex !== undefined ? ` #${book.seriesIndex}` : ''}`);
  }

  const handleStatusChange = (status: BookStatus) => {
    const pagesRead =
      status === 'completed' && book.totalPages > 0 ? book.totalPages : book.pagesRead;
    const finishDate =
      status === 'completed' && !book.finishDate
        ? new Date().toISOString().split('T')[0]
        : book.finishDate;
    onUpdateBook({
      ...book,
      status,
      pagesRead,
      finishDate,
    });
    const label = STATUS_OPTIONS.find((o) => o.id === status)?.label || status;
    showToast(`Moved to ${label}`);
  };

  const handleRatingChange = (rating: number) => {
    const nextRating = Math.max(0, Math.min(5, Math.round(rating * 2) / 2));
    onUpdateBook({ ...book, rating: nextRating });
    showToast(nextRating > 0 ? `Rated ${nextRating.toFixed(1)} ★` : 'Rating cleared');
  };

  const handleToggleFavorite = () => {
    const nextFav = !book.isFavorite;
    onUpdateBook({ ...book, isFavorite: nextFav });
    showToast(nextFav ? 'Added to Favorites' : 'Removed from Favorites');
  };

  const handleAdjustPages = (delta: number) => {
    const total = book.totalPages || 0;
    const nextPages = Math.max(
      0,
      total > 0 ? Math.min(total, (book.pagesRead || 0) + delta) : (book.pagesRead || 0) + delta
    );
    const nextStatus: BookStatus =
      total > 0 && nextPages >= total
        ? 'completed'
        : nextPages > 0 && book.status === 'planned'
          ? 'reading'
          : book.status;

    onUpdateBook({
      ...book,
      pagesRead: nextPages,
      status: nextStatus,
      finishDate:
        nextStatus === 'completed' && !book.finishDate
          ? new Date().toISOString().split('T')[0]
          : book.finishDate,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-md select-none"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="m3-animate-in relative bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-[30px] sm:rounded-[28px] w-full max-w-lg max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Mobile Sheet Grabber */}
        <div className="sm:hidden w-10 h-1 bg-[var(--border2)] rounded-full mx-auto mt-3 shrink-0" />

        {/* Atmospheric Blurred Cover Header */}
        <div className="relative overflow-hidden px-4 sm:px-6 pt-4 pb-4 shrink-0">
          {coverSrc && (
            <div
              className="absolute inset-0 opacity-24 blur-xl scale-115 pointer-events-none"
              style={{
                backgroundImage: `url(${coverSrc})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--surface)] via-[var(--surface)]/80 to-transparent pointer-events-none" />

          {/* Consistent Top-Left Back Action */}
          <div className="relative z-10 flex items-center justify-between mb-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go Back"
              title="Go Back"
              className="m3-press w-8 h-8 rounded-full bg-[var(--surface2)]/90 hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
          </div>

          <div className="relative z-10 flex items-start gap-3.5 sm:gap-4">
            {/* Compact 5:7 Poster */}
            <div className="ehsaan-poster w-[74px] sm:w-[86px] aspect-[5/7] rounded-[11px] overflow-hidden bg-[var(--surface2)] shrink-0 relative">
              {coverSrc ? (
                <img
                  src={coverSrc}
                  alt={book.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className={`w-full h-full ${coverGradientClasses[0]} p-2 flex flex-col items-center justify-center text-center text-white gap-1`}
                >
                  <BookOpen className="w-4 h-4 opacity-70" />
                  <span className="font-serif-title font-bold text-[10px] line-clamp-2">
                    {book.title}
                  </span>
                  {(isMissingLocalCover || !book.coverUrl) && (
                    <button
                      type="button"
                      onClick={handleFetchCover}
                      disabled={isFetchingCover}
                      className="px-1.5 py-0.5 rounded bg-black/55 hover:bg-black/75 border border-white/20 text-[8.5px] font-semibold text-[var(--amber)] cursor-pointer disabled:opacity-50"
                    >
                      {isFetchingCover ? '...' : 'Fetch cover'}
                    </button>
                  )}
                </div>
              )}
              {percent > 0 && (
                <div className="absolute bottom-0 inset-x-0 h-[3px] bg-black/50">
                  <div
                    className={`h-full ${
                      book.status === 'completed' ? 'bg-[var(--amber)]' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
              )}
            </div>

            {/* Clean Title, Author & Unboxed Meta */}
            <div className="flex-1 min-w-0 space-y-2 pt-0.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text)] leading-snug line-clamp-2">
                  {book.title}
                </h2>
                <div className="flex items-center gap-1 shrink-0 -mt-1 -mr-1">
                  <button
                    type="button"
                    onClick={handleToggleFavorite}
                    aria-label="Toggle Favorite"
                    className={`m3-press w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                      book.isFavorite
                        ? 'text-rose-400 bg-rose-500/15'
                        : 'text-[var(--text3)] hover:text-rose-400 hover:bg-[var(--surface2)]'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${book.isFavorite ? 'fill-rose-400' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close Preview"
                    className="m3-press w-8 h-8 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-xs sm:text-sm font-medium text-[var(--text2)] truncate">
                {book.author || 'Unknown Author'}
              </p>

              {metaParts.length > 0 && (
                <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--text3)]">
                  {metaParts.map((p, idx) => (
                    <React.Fragment key={`${p}-${idx}`}>
                      <span>{p}</span>
                      {idx < metaParts.length - 1 && <span aria-hidden="true">·</span>}
                    </React.Fragment>
                  ))}
                </div>
              )}

              {/* Half-Star Rating Row */}
              <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() =>
                        handleRatingChange(book.rating === star ? star - 0.5 : star)
                      }
                      title={`Rate ${star}★ (click again for ${star - 0.5}★)`}
                      className="p-0.5 cursor-pointer transition-transform active:scale-90"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          star <= Math.floor(book.rating || 0)
                            ? 'fill-[var(--amber)] text-[var(--amber)]'
                            : star - 0.5 <= (book.rating || 0)
                              ? 'fill-[var(--amber)]/50 text-[var(--amber)]'
                              : 'text-[var(--text3)] hover:text-[var(--amber)]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                {book.rating > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-[var(--amber)] tabular-nums">
                    {book.rating.toFixed(1)}
                  </span>
                )}
                {book.globalRating && (
                  <span className="text-[11px] text-[var(--text3)] font-mono tabular-nums">
                    · ★ {book.globalRating.toFixed(1)} avg
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Calm Content Body (Hairline-separated, Zero Nested Box Clutter) */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 pb-6 space-y-5 divide-y divide-[var(--border)]/60">
          {/* Primary Actions */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenReader(book);
              }}
              className="m3-press flex-1 py-2.5 px-4 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" />
              <span>
                {book.status === 'reading' && percent > 0 ? `Continue (${percent}%)` : 'Read Now'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullDetail(book);
              }}
              className="m3-press py-2.5 px-4 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <span>About Book</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--amber)]" />
            </button>
          </div>

          {/* Spacious Description Preview (ReadEra Pro Style) */}
          {book.synopsis && (
            <div className="pt-4 space-y-1.5">
              <p className="text-[13px] leading-[1.7] text-[var(--text2)] line-clamp-3">
                {book.synopsis}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullDetail(book);
                }}
                className="text-xs font-semibold text-[var(--amber)] hover:underline cursor-pointer"
              >
                Read full description &amp; notes →
              </button>
            </div>
          )}

          {/* 1-Tap Status Segmented Control */}
          <div className="pt-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--text3)]">Shelf Status</span>
              {customShelves.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowShelfPicker((v) => !v)}
                  className="text-[11px] font-semibold text-[var(--amber)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <BookMarked className="w-3 h-3" />
                  <span>
                    {(book.shelves?.length || 0) > 0
                      ? `Shelves (${book.shelves?.length})`
                      : 'Add to Shelf'}
                  </span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[var(--surface2)] border border-[var(--border)]">
              {STATUS_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const isActive = book.status === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleStatusChange(opt.id)}
                    className={`m3-press py-2 px-1.5 rounded-xl text-[11px] font-semibold flex flex-col sm:flex-row items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--surface)] text-[var(--amber)] shadow-2xs'
                        : 'text-[var(--text3)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {showShelfPicker && customShelves.length > 0 && (
              <div className="m3-animate-in pt-1.5 flex items-center flex-wrap gap-1.5">
                {customShelves.map((shelf) => {
                  const inShelf = Boolean(book.shelves?.includes(shelf.id));
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => onToggleBookInShelf(book.id, shelf.id)}
                      className={`m3-press px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1.5 cursor-pointer ${
                        inShelf
                          ? 'bg-[var(--amber)]/15 border-[var(--amber)]/45 text-[var(--amber)] font-semibold'
                          : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {inShelf && <Check className="w-3 h-3" />}
                      <span>{shelf.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quiet Reading Progress Adjuster */}
          <div className="pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text3)]">Progress</span>
              <span className="font-mono font-semibold text-[var(--text2)] tabular-nums">
                {book.pagesRead || 0} / {book.totalPages || '?'} pages ({percent}%)
              </span>
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(1, book.totalPages || 300)}
              value={book.pagesRead || 0}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10) || 0;
                handleAdjustPages(val - (book.pagesRead || 0));
              }}
              className="w-full accent-[var(--amber)] cursor-pointer h-1.5"
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAdjustPages(-10)}
                  className="m3-press px-2.5 py-1 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[11px] font-mono text-[var(--text2)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Minus className="w-3 h-3" /> 10p
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustPages(10)}
                  className="m3-press px-2.5 py-1 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[11px] font-mono text-[var(--amber)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> 10p
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustPages(25)}
                  className="m3-press px-2.5 py-1 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[11px] font-mono text-[var(--amber)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" /> 25p
                </button>
              </div>
              {book.status !== 'completed' && book.totalPages > 0 && (
                <button
                  type="button"
                  onClick={() => handleStatusChange('completed')}
                  className="text-xs font-semibold text-emerald-400 hover:underline cursor-pointer"
                >
                  Mark Finished
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
