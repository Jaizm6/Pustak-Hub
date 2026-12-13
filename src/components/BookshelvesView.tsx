import React, { useMemo, useState, useEffect, useRef, memo } from 'react';
import { ChevronRight, Heart, Plus, Check, X } from 'lucide-react';
import { Book, Shelf } from '../types/book';
import { coverGradientClasses } from './BookCardGrid';

interface BookshelvesViewProps {
  books: Book[];
  shelves: Shelf[];
  onSelectBook: (book: Book) => void;
  onOpenReader: (book: Book) => void;
  onFilterChange: (filter: string) => void;
  onAddShelf: (name: string, icon?: string, description?: string) => void;
  onToggleBookInShelf: (bookId: string, shelfId: string) => void;
  showToast: (msg: string) => void;
}

interface ShelfRowData {
  id: string;
  filterKey: string;
  title: string;
  subtitle?: string;
  books: Book[];
  isCustom?: boolean;
  shelfObj?: Shelf;
}

const INITIAL_SHELF_COUNT = 5;
const SHELF_BATCH_SIZE = 5;
const MAX_SHELF_PREVIEW = 12;

/**
 * Progressive, Ultra-Fast Tactile Bookshelves View:
 * Single-pass O(N) bucketing, progressive 5-shelf initial mount (auto-revealing
 * more shelves smoothly via IntersectionObserver as you scroll), and bespoke
 * zero-SVG typographic covers so switching to Shelves stays effortlessly 60fps.
 */
export const BookshelvesView: React.FC<BookshelvesViewProps> = memo(({
  books,
  shelves,
  onSelectBook,
  onOpenReader,
  onFilterChange,
  onAddShelf,
  onToggleBookInShelf,
  showToast,
}) => {
  const [isAddingShelf, setIsAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfDesc, setNewShelfDesc] = useState('');
  const [curatingShelfId, setCuratingShelfId] = useState<string | null>(null);
  const [visibleShelfCount, setVisibleShelfCount] = useState(INITIAL_SHELF_COUNT);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const shelfRows = useMemo<ShelfRowData[]>(() => {
    const reading: Book[] = [];
    const favorites: Book[] = [];
    const planned: Book[] = [];
    const completed: Book[] = [];
    const quick: Book[] = [];
    const top: Book[] = [];
    const tomes: Book[] = [];
    const backlog: Book[] = [];
    const customBuckets = new Map<string, Book[]>();

    for (let i = 0; i < shelves.length; i++) {
      const sh = shelves[i];
      if (!sh.rule) customBuckets.set(sh.id, []);
    }

    for (let i = 0; i < books.length; i++) {
      const b = books[i];
      if (b.status === 'reading') reading.push(b);
      else if (b.status === 'planned') planned.push(b);
      else if (b.status === 'completed') completed.push(b);

      if (b.isFavorite) favorites.push(b);
      if (b.totalPages > 0 && b.totalPages < 250) quick.push(b);
      if (b.rating === 5 || (b.globalRating && b.globalRating >= 4.5)) top.push(b);
      if (b.totalPages >= 500) tomes.push(b);
      if (b.pagesRead === 0 && (b.status === 'planned' || b.status === 'paused')) backlog.push(b);

      if (b.shelves && b.shelves.length > 0) {
        for (let j = 0; j < b.shelves.length; j++) {
          const bucket = customBuckets.get(b.shelves[j]);
          if (bucket) bucket.push(b);
        }
      }
    }

    const rows: ShelfRowData[] = [];

    if (reading.length > 0) {
      rows.push({
        id: 'status:reading',
        filterKey: 'reading',
        title: 'Currently Reading',
        subtitle: 'Open books on your desk right now',
        books: reading,
      });
    }

    if (favorites.length > 0) {
      rows.push({
        id: 'status:favorites',
        filterKey: 'favorites',
        title: 'Favorites',
        subtitle: 'Books you marked with a heart',
        books: favorites,
      });
    }

    if (planned.length > 0) {
      rows.push({
        id: 'status:planned',
        filterKey: 'planned',
        title: 'Want to Read',
        subtitle: 'Queued up next',
        books: planned,
      });
    }

    if (completed.length > 0) {
      rows.push({
        id: 'status:completed',
        filterKey: 'completed',
        title: 'Finished',
        subtitle: 'Completed reads in your archive',
        books: completed,
      });
    }

    for (let i = 0; i < shelves.length; i++) {
      const shelf = shelves[i];
      const shelfBooks =
        shelf.rule === 'quick'
          ? quick
          : shelf.rule === 'top'
            ? top
            : shelf.rule === 'tomes'
              ? tomes
              : shelf.rule === 'backlog'
                ? backlog
                : customBuckets.get(shelf.id) || [];
      rows.push({
        id: shelf.id,
        filterKey: shelf.id,
        title: shelf.name,
        subtitle: shelf.description,
        books: shelfBooks,
        isCustom: !shelf.rule && !shelf.isSmart,
        shelfObj: shelf,
      });
    }

    return rows;
  }, [books, shelves]);

  // Smoothly auto-reveal next shelf batch as the user scrolls near the bottom
  useEffect(() => {
    if (visibleShelfCount >= shelfRows.length) return;
    const el = loadMoreSentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleShelfCount((prev) => Math.min(shelfRows.length, prev + SHELF_BATCH_SIZE));
        }
      },
      { rootMargin: '320px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleShelfCount, shelfRows.length]);

  const displayedRows = useMemo(
    () => shelfRows.slice(0, visibleShelfCount),
    [shelfRows, visibleShelfCount]
  );

  const handleCreateShelf = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShelfName.trim()) return;
    onAddShelf(newShelfName.trim(), '📚', newShelfDesc.trim() || undefined);
    setNewShelfName('');
    setNewShelfDesc('');
    setIsAddingShelf(false);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Clean Header Bar with + New Shelf */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-serif-title text-base sm:text-lg font-semibold text-[var(--text)]">
            Bookshelves
          </h2>
          <p className="text-[11px] text-[var(--text3)] tabular-nums mt-0.5">
            {shelfRows.length} shelves · {books.length} books
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsAddingShelf((v) => !v)}
          className="m3-press px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
        >
          {isAddingShelf ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
          <span>{isAddingShelf ? 'Cancel' : 'New Shelf'}</span>
        </button>
      </div>

      {/* Inline New Shelf Composer */}
      {isAddingShelf && (
        <form
          onSubmit={handleCreateShelf}
          className="m3-animate-in p-3.5 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
        >
          <input
            type="text"
            autoFocus
            required
            value={newShelfName}
            onChange={(e) => setNewShelfName(e.target.value)}
            placeholder="Shelf name (e.g. Indian Philosophy, Nightstand)..."
            className="flex-1 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
          />
          <input
            type="text"
            value={newShelfDesc}
            onChange={(e) => setNewShelfDesc(e.target.value)}
            placeholder="Short note (optional)"
            className="sm:w-52 bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            Create
          </button>
        </form>
      )}

      {/* Horizontal Tactile Bookshelf Rows */}
      <div className="space-y-6">
        {displayedRows.map((row) => {
          const isCurating = curatingShelfId === row.id;
          const visibleShelfBooks = row.books.slice(0, MAX_SHELF_PREVIEW);
          const hiddenShelfCount = Math.max(0, row.books.length - visibleShelfBooks.length);

          return (
            <section key={row.id} className="m3-shelf-row-perf space-y-2">
              {/* Row Header */}
              <div className="flex items-end justify-between gap-3 px-0.5">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5">
                    <h3 className="font-serif-title text-[15px] sm:text-base font-bold text-[var(--text)] truncate">
                      {row.title}
                    </h3>
                    <span className="font-mono text-[11px] text-[var(--text3)] tabular-nums shrink-0">
                      {row.books.length} {row.books.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>
                  {row.subtitle && (
                    <p className="text-[11px] text-[var(--text3)] truncate mt-0.5">
                      {row.subtitle}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {row.isCustom && (
                    <button
                      type="button"
                      onClick={() => setCuratingShelfId(isCurating ? null : row.id)}
                      className="text-xs font-semibold text-[var(--text2)] hover:text-[var(--amber)] transition-colors cursor-pointer px-2 py-1"
                    >
                      {isCurating ? 'Done' : '+ Add Books'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onFilterChange(row.filterKey)}
                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-[var(--amber)] hover:underline cursor-pointer"
                  >
                    <span>See all</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Inline Book Picker for Custom Shelf */}
              {isCurating && row.shelfObj && (
                <div className="m3-animate-in p-3.5 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--text2)]">
                    Tap books to place on or remove from “{row.title}”
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
                    {books.slice(0, 48).map((b) => {
                      const inShelf = Boolean(b.shelves?.includes(row.id));
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            onToggleBookInShelf(b.id, row.id);
                            showToast(
                              inShelf
                                ? `Removed "${b.title}" from ${row.title}`
                                : `Placed "${b.title}" on ${row.title}`
                            );
                          }}
                          className={`px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                            inShelf
                              ? 'bg-[var(--amber)]/15 border-[var(--amber)]/40 text-[var(--text)] font-semibold'
                              : 'bg-[var(--surface2)]/60 border-[var(--border)] text-[var(--text2)] hover:bg-[var(--surface2)]'
                          }`}
                        >
                          <span className="truncate">{b.title}</span>
                          {inShelf && <Check className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Books Standing Directly on the Shelf Ledge */}
              <div>
                <div className="flex items-end gap-2.5 sm:gap-3.5 overflow-x-auto no-scrollbar px-2 sm:px-3.5 pt-1.5 pb-0">
                  {row.books.length === 0 ? (
                    <div className="h-24 flex items-center gap-2 text-xs text-[var(--text3)] pb-2">
                      <span>This shelf is empty — tap “+ Add Books” to place titles here.</span>
                    </div>
                  ) : (
                    <>
                      {visibleShelfBooks.map((book, idx) => {
                        const percent =
                          book.totalPages > 0
                            ? Math.min(100, Math.round(((book.pagesRead || 0) / book.totalPages) * 100))
                            : 0;
                        const colorClass = coverGradientClasses[idx % coverGradientClasses.length];
                        return (
                          <div
                            key={book.id}
                            onClick={() => onSelectBook(book)}
                            onDoubleClick={() => onOpenReader(book)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onSelectBook(book);
                              }
                            }}
                            title={`${book.title} — ${book.author || 'Unknown Author'}`}
                            className="group relative w-[76px] sm:w-[90px] shrink-0 cursor-pointer select-none"
                          >
                            <div className="ehsaan-poster relative w-full aspect-[5/7] rounded-t-[9px] rounded-b-[3px] overflow-hidden bg-[var(--surface2)]">
                              {book.coverUrl ? (
                                <img
                                  src={book.coverUrl}
                                  alt={book.title}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <div
                                  className={`w-full h-full ${colorClass} p-2 flex flex-col justify-between text-white relative`}
                                >
                                  <div className="absolute inset-1 rounded-[5px] border border-white/12 pointer-events-none" />
                                  <span className="text-[7px] font-mono uppercase tracking-wider text-white/55 truncate relative z-10">
                                    {book.genre || 'Book'}
                                  </span>
                                  <div className="space-y-1 my-auto relative z-10">
                                    <div className="font-serif-title font-bold text-[10px] sm:text-[10.5px] leading-[1.18] line-clamp-3">
                                      {book.title}
                                    </div>
                                    <div className="h-px w-4 bg-white/30" />
                                  </div>
                                  <div className="text-[8px] text-white/75 truncate relative z-10">
                                    {book.author || 'Unknown'}
                                  </div>
                                </div>
                              )}

                              {/* Favorite Heart Indicator */}
                              {book.isFavorite && (
                                <span className="absolute top-1 left-1 w-4.5 h-4.5 rounded-full bg-black/72 flex items-center justify-center text-rose-400">
                                  <Heart className="w-2.5 h-2.5 fill-rose-400" />
                                </span>
                              )}

                              {/* Rating Chip */}
                              {(book.rating > 0 || book.globalRating) && (
                                <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[8.5px] font-mono font-semibold text-amber-300 tabular-nums leading-none">
                                  ★{(book.rating > 0 ? book.rating : book.globalRating!).toFixed(1)}
                                </span>
                              )}

                              {/* Edge Progress Bar */}
                              {percent > 0 && (
                                <div className="absolute bottom-0 inset-x-0 h-[2.5px] bg-black/45">
                                  <div
                                    className={`h-full ${
                                      book.status === 'completed'
                                        ? 'bg-[var(--amber)]'
                                        : 'bg-emerald-400'
                                    }`}
                                    style={{ width: `${percent}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}

                      {hiddenShelfCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onFilterChange(row.filterKey)}
                          title={`View all ${row.books.length} books on "${row.title}"`}
                          className="w-[74px] sm:w-[86px] aspect-[5/7] shrink-0 rounded-t-[9px] rounded-b-[3px] bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)]/50 flex flex-col items-center justify-center gap-1 text-[var(--amber)] cursor-pointer transition-colors"
                        >
                          <span className="font-mono font-bold text-sm">+{hiddenShelfCount}</span>
                          <span className="text-[10px] font-semibold text-[var(--text2)]">View all</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Tactile Bookshelf Plank Ledge */}
                <div className="shelf-ledge w-full" aria-hidden="true" />
              </div>
            </section>
          );
        })}
      </div>

      {/* Progressive Scroll Reveal Sentinel + Explicit Fallback Trigger */}
      {visibleShelfCount < shelfRows.length && (
        <div ref={loadMoreSentinelRef} className="flex flex-col items-center pt-2">
          <button
            type="button"
            onClick={() =>
              setVisibleShelfCount((prev) => Math.min(shelfRows.length, prev + SHELF_BATCH_SIZE))
            }
            className="m3-press px-5 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--amber)] cursor-pointer"
          >
            Show More Shelves ({shelfRows.length - visibleShelfCount} more)
          </button>
        </div>
      )}
    </div>
  );
});

BookshelvesView.displayName = 'BookshelvesView';
