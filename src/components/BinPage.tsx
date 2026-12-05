import React, { useState } from 'react';
import {
  ArrowLeft,
  Trash2,
  RotateCcw,
  BookOpen,
  BookMarked,
  AlertTriangle,
} from 'lucide-react';
import { Book, Shelf } from '../types/book';
import { getDaysRemainingInBin } from '../utils/syncMerge';
import { M3ShapeBadge } from './M3Shapes';

interface BinPageProps {
  onBack: () => void;
  trashedBooks: Book[];
  trashedShelves: Shelf[];
  onRestoreBook: (bookId: string) => void;
  onDeleteBookForever: (bookId: string) => void;
  onRestoreShelf: (shelfId: string) => void;
  onDeleteShelfForever: (shelfId: string) => void;
  onEmptyBin: () => void;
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
}) => {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const totalTrashed = trashedBooks.length + trashedShelves.length;

  return (
    <div className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in">
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={onBack}
            className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span className="hidden sm:inline">Back to Library</span>
            <span className="sm:hidden">Back</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <M3ShapeBadge shape="cookie6" className="w-8 h-8 hidden sm:inline-flex">
              <Trash2 className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div className="min-w-0">
              <h1 className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
                30-Day Bin
              </h1>
              <p className="text-[10px] text-[var(--text3)] hidden sm:block">
                Deleted items auto-purge after 30 days & sync tombstones across devices
              </p>
            </div>
          </div>
        </div>

        {totalTrashed > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            {confirmEmpty ? (
              <div className="flex items-center gap-1.5 bg-red-500/12 border border-red-500/30 rounded-full px-2.5 py-1">
                <span className="text-[11px] font-semibold text-red-400">Empty all?</span>
                <button
                  onClick={() => setConfirmEmpty(false)}
                  className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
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
                onClick={() => setConfirmEmpty(true)}
                className="m3-press px-3.5 py-1.5 rounded-full bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty Bin</span>
              </button>
            )}
          </div>
        )}
      </header>

      <div className="flex-1 max-w-4xl w-full mx-auto p-3.5 sm:p-6 space-y-5 pb-28 md:pb-12">
        {totalTrashed === 0 ? (
          <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3">
            <M3ShapeBadge shape="cookie6" className="w-18 h-18">
              <Trash2 className="w-7 h-7 text-[var(--amber)]" />
            </M3ShapeBadge>
            <h2 className="font-serif-title font-bold text-lg text-[var(--text)]">Bin is empty</h2>
            <p className="text-xs text-[var(--text3)] max-w-sm">
              Books and curated lists you delete stay recoverable here for 30 days before permanent removal.
            </p>
          </div>
        ) : (
          <>
            <div className="p-3 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] flex items-center gap-2.5 text-xs text-[var(--text2)]">
              <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0" />
              <span>
                Items in Bin remain synced as tombstones so deletions propagate cleanly across PC & Mobile, then auto-purge after 30 days.
              </span>
            </div>

            {trashedBooks.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
                  Deleted Books ({trashedBooks.length})
                </div>
                <div className="space-y-2">
                  {trashedBooks.map((book) => {
                    const daysLeft = getDaysRemainingInBin(book.deletedAt);
                    return (
                      <div
                        key={book.id}
                        className="p-3 bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-12 rounded-lg bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center shrink-0 overflow-hidden">
                            {book.coverUrl ? (
                              <img src={book.coverUrl} alt={book.title} className="w-full h-full object-cover opacity-80" />
                            ) : (
                              <BookOpen className="w-4 h-4 text-[var(--text3)]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-[var(--text)] truncate">
                              {book.title}
                            </div>
                            <div className="text-[10px] text-[var(--text3)] truncate">
                              {book.author || 'Unknown'} ·{' '}
                              <span className="text-[var(--amber)] font-semibold">
                                {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => onRestoreBook(book.id)}
                            className="m3-press h-7.5 px-3 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            onClick={() => onDeleteBookForever(book.id)}
                            title="Delete permanently"
                            className="m3-press h-7.5 px-2.5 rounded-lg bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold cursor-pointer"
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

            {trashedShelves.length > 0 && (
              <section className="space-y-2">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
                  Deleted Curated Lists ({trashedShelves.length})
                </div>
                <div className="space-y-2">
                  {trashedShelves.map((shelf) => {
                    const daysLeft = getDaysRemainingInBin(shelf.deletedAt);
                    return (
                      <div
                        key={shelf.id}
                        className="p-3 bg-[var(--surface)] border border-[var(--border)] rounded-2xl flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-center text-base shrink-0">
                            {shelf.icon || <BookMarked className="w-4 h-4 text-[var(--amber)]" />}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-[var(--text)] truncate">
                              {shelf.name}
                            </div>
                            <div className="text-[10px] text-[var(--amber)] font-semibold">
                              {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => onRestoreShelf(shelf.id)}
                            className="m3-press h-7.5 px-3 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Restore</span>
                          </button>
                          <button
                            onClick={() => onDeleteShelfForever(shelf.id)}
                            title="Delete permanently"
                            className="m3-press h-7.5 px-2.5 rounded-lg bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold cursor-pointer"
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
