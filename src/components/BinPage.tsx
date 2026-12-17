import React, { useState, useEffect, useRef, memo } from 'react';
import {
  ArrowLeft,
  Trash2,
  RotateCcw,
  BookOpen,
  BookMarked,
} from 'lucide-react';
import { Book, Shelf } from '../types/book';
import { getDaysRemainingInBin } from '../utils/syncMerge';
import { useBookCover } from '../utils/fileStore';
import { VirtualizedCollection, getSingleColListLayout } from './VirtualizedCollection';

const BinBookThumb: React.FC<{ book: Book }> = ({ book }) => {
  const { src: coverSrc } = useBookCover(book);
  return (
    <div className="w-8 h-12 rounded-md bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center shrink-0 overflow-hidden">
      {coverSrc ? (
        <img
          src={coverSrc}
          alt={book.title}
          width={32}
          height={48}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover opacity-80"
        />
      ) : (
        <BookOpen className="w-3.5 h-3.5 text-[var(--text3)]" />
      )}
    </div>
  );
};

const TrashedBookRow: React.FC<{
  book: Book;
  onRestoreBook: (bookId: string) => void;
  onDeleteBookForever: (bookId: string) => void;
  isVirtual?: boolean;
}> = memo(({ book, onRestoreBook, onDeleteBookForever, isVirtual = false }) => {
  const daysLeft = getDaysRemainingInBin(book.deletedAt);
  return (
    <div
      className={`p-3 flex items-center justify-between gap-3 hover:bg-[var(--surface2)]/40 transition-colors ${
        isVirtual ? 'bg-[var(--surface)] border border-[var(--border)] rounded-[16px]' : ''
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <BinBookThumb book={book} />
        <div className="min-w-0">
          <div className="font-semibold text-xs text-[var(--text)] truncate">{book.title}</div>
          <div className="text-[11px] text-[var(--text3)] truncate tabular-nums">
            {book.author || 'Unknown'} ·{' '}
            <span className="text-[var(--amber)] font-medium">
              {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onRestoreBook(book.id)}
          className="m3-press h-8 px-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Restore</span>
        </button>
        <button
          type="button"
          onClick={() => onDeleteBookForever(book.id)}
          title="Delete permanently"
          className="m3-press w-8 h-8 rounded-full bg-[var(--surface2)] hover:bg-red-500/15 text-[var(--text3)] hover:text-red-500 flex items-center justify-center cursor-pointer transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

TrashedBookRow.displayName = 'TrashedBookRow';

interface BinPageProps {
  onBack: () => void;
  trashedBooks: Book[];
  trashedShelves: Shelf[];
  onRestoreBook: (bookId: string) => void;
  onDeleteBookForever: (bookId: string) => void;
  onRestoreShelf: (shelfId: string) => void;
  onDeleteShelfForever: (shelfId: string) => void;
  onEmptyBin: () => void;
  isActive?: boolean;
}

export const BinPage: React.FC<BinPageProps> = ({
  onBack,
  trashedBooks,
  trashedShelves,
  onRestoreBook,
  onDeleteBookForever,
  onRestoreShelf,
  onDeleteShelfForever,
  onEmptyBin,
  isActive = true,
}) => {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const totalTrashed = trashedBooks.length + trashedShelves.length;

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, onBack]);

  return (
    <div
      ref={scrollContainerRef}
      className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in"
    >
      {/* Compact M3 Top App Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Library"
            className="w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--amber)]" />
          </button>

          <div className="min-w-0">
            <h1 className="font-serif-title font-semibold text-base sm:text-lg text-[var(--text)] truncate leading-tight">
              30-Day Bin
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {totalTrashed} {totalTrashed === 1 ? 'item' : 'items'} · Auto-purges after 30 days
            </p>
          </div>
        </div>

        {totalTrashed > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {confirmEmpty ? (
              <div className="flex items-center gap-1.5 bg-red-500/12 border border-red-500/30 rounded-full px-2.5 py-1">
                <span className="text-[11px] font-semibold text-red-500">Empty all?</span>
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(false)}
                  className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onEmptyBin();
                    setConfirmEmpty(false);
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                >
                  Delete Forever
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmpty(true)}
                className="px-3.5 h-8 rounded-full bg-red-500/12 hover:bg-red-500/20 border border-red-500/25 text-red-500 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty Bin</span>
              </button>
            )}
          </div>
        )}
      </header>

      <div className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 pb-28 md:pb-12">
        {totalTrashed === 0 ? (
          <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
              <Trash2 className="w-5 h-5 text-[var(--amber)]" />
            </div>
            <h2 className="font-serif-title font-semibold text-base text-[var(--text)]">Bin is empty</h2>
            <p className="text-xs text-[var(--text3)] max-w-sm">
              Deleted books and curated lists stay recoverable here for 30 days.
            </p>
          </div>
        ) : (
          <>
            {trashedBooks.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-xs font-semibold text-[var(--text2)]">
                  Deleted Books ({trashedBooks.length})
                </div>
                {trashedBooks.length > 60 ? (
                  <VirtualizedCollection
                    items={trashedBooks}
                    scrollElementRef={scrollContainerRef}
                    mode="list"
                    estimateRowHeight={72}
                    getLayout={getSingleColListLayout(8)}
                    getItemKey={(book) => book.id}
                    renderItem={(book) => (
                      <TrashedBookRow
                        book={book}
                        onRestoreBook={onRestoreBook}
                        onDeleteBookForever={onDeleteBookForever}
                        isVirtual
                      />
                    )}
                  />
                ) : (
                  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[20px] divide-y divide-[var(--border)] overflow-hidden">
                    {trashedBooks.map((book) => (
                      <TrashedBookRow
                        key={book.id}
                        book={book}
                        onRestoreBook={onRestoreBook}
                        onDeleteBookForever={onDeleteBookForever}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}

            {trashedShelves.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-xs font-semibold text-[var(--text2)]">
                  Deleted Curated Lists ({trashedShelves.length})
                </div>
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[20px] divide-y divide-[var(--border)] overflow-hidden">
                  {trashedShelves.map((shelf) => {
                    const daysLeft = getDaysRemainingInBin(shelf.deletedAt);
                    return (
                      <div
                        key={shelf.id}
                        className="p-3 flex items-center justify-between gap-3 hover:bg-[var(--surface2)]/40 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[var(--surface2)] flex items-center justify-center text-base shrink-0">
                            {shelf.icon || <BookMarked className="w-4 h-4 text-[var(--amber)]" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-[var(--text)] truncate">
                              {shelf.name}
                            </div>
                            <div className="text-[11px] text-[var(--amber)] font-medium tabular-nums">
                              {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onRestoreShelf(shelf.id)}
                            className="h-8 px-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteShelfForever(shelf.id)}
                            title="Delete permanently"
                            className="w-8 h-8 rounded-full bg-[var(--surface2)] hover:bg-red-500/15 text-[var(--text3)] hover:text-red-500 flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
