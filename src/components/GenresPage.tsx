import React, { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
import {
  ArrowLeft,
  Tag,
  Search,
  Edit2,
  Trash2,
  X,
  LayoutGrid,
  List,
  BookOpen,
  ArrowUpRight,
  MoreVertical,
  ChevronRight,
} from 'lucide-react';
import { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { GLOBAL_GENRES, normalizeGenre } from '../utils/genres';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import { BookCardList } from './BookCardList';
import {
  VirtualizedCollection,
  getBookGridLayout,
  getThreeColCardLayout,
  getSingleColListLayout,
} from './VirtualizedCollection';

interface GenresPageProps {
  onBack: () => void;
  books: Book[];
  genres: Record<string, number>;
  initialGenre?: string | null;
  onRenameGenre: (oldGenre: string, newGenre: string) => void;
  onDeleteGenre: (genreName: string) => void;
  onSelectBook: (book: Book) => void;
  onApplyFilterInLibrary?: (filterId: string) => void;
  isActive?: boolean;
}

const MiniCoverThumb: React.FC<{
  book: Book;
  index: number;
  onClick?: (e: React.MouseEvent) => void;
}> = ({ book, index, onClick }) => {
  const { src: coverSrc } = useBookCover(book);
  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      title={book.title}
      className="w-8 h-[46px] rounded-[6px] overflow-hidden bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber)] shrink-0 shadow-2xs transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
    >
      {coverSrc && !imgError ? (
        <img
          src={coverSrc}
          alt={book.title}
          width={32}
          height={46}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div
          className={`w-full h-full ${
            coverGradientClasses[index % coverGradientClasses.length]
          } flex items-center justify-center p-1 text-[7px] text-white font-semibold text-center leading-tight`}
        >
          <span className="line-clamp-3">{book.title}</span>
        </div>
      )}
    </button>
  );
};

interface GenreEntry {
  name: string;
  count: number;
  isGlobal: boolean;
}

const GenreCatalogCard: React.FC<{
  genre: GenreEntry;
  genreBooks: Book[];
  totalBooks: number;
  isRenaming: boolean;
  isDeleting: boolean;
  isMenuOpen: boolean;
  renameValue: string;
  onRenameValueChange: (val: string) => void;
  onCancelRename: () => void;
  onSubmitRename: (e: React.FormEvent, oldName: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (genreName: string) => void;
  onSelectGenre: (genreName: string) => void;
  onToggleMenu: (genreName: string) => void;
  onStartRename: (genreName: string) => void;
  onStartDelete: (genreName: string) => void;
  onSelectBook: (book: Book) => void;
}> = memo(({
  genre,
  genreBooks,
  totalBooks,
  isRenaming,
  isDeleting,
  isMenuOpen,
  renameValue,
  onRenameValueChange,
  onCancelRename,
  onSubmitRename,
  onCancelDelete,
  onConfirmDelete,
  onSelectGenre,
  onToggleMenu,
  onStartRename,
  onStartDelete,
  onSelectBook,
}) => {
  const previewBooks = genreBooks.slice(0, 4);
  const remainingCount = Math.max(0, genreBooks.length - previewBooks.length);
  const sharePercent = totalBooks > 0 ? Math.round((genre.count / totalBooks) * 100) : 0;

  return (
    <div
      className={`m3-list-item-enter relative bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 rounded-[20px] p-3.5 flex flex-col justify-between gap-2.5 transition-colors h-full ${
        isMenuOpen ? 'z-30' : ''
      }`}
    >
      {isRenaming ? (
        <form onSubmit={(e) => onSubmitRename(e, genre.name)} className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--amber)]">Rename Genre</span>
            <button
              type="button"
              onClick={onCancelRename}
              className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <input
            type="text"
            required
            autoFocus
            value={renameValue}
            onChange={(e) => onRenameValueChange(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={onCancelRename}
              className="px-3 py-1 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      ) : isDeleting ? (
        <div className="py-4 px-2 flex flex-col items-center justify-center text-center gap-2.5 m3-animate-in">
          <p className="text-xs font-semibold text-[var(--text)]">
            Move “{genre.name}” books to Others?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancelDelete}
              className="px-3.5 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirmDelete(genre.name)}
              className="px-3.5 py-1.5 rounded-full bg-red-500 hover:bg-red-600 text-white text-xs font-bold cursor-pointer"
            >
              Confirm
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectGenre(genre.name)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-[var(--surface2)] flex items-center justify-center shrink-0">
                <Tag className="w-4 h-4 text-[var(--amber)]" />
              </div>
              <div className="min-w-0">
                <h3 className="font-serif-title font-semibold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate leading-snug">
                  {genre.name}
                </h3>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums truncate">
                  <span className="font-medium text-[var(--amber)]">
                    {genre.count} {genre.count === 1 ? 'book' : 'books'}
                  </span>
                  {genre.count > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{sharePercent}%</span>
                    </>
                  )}
                </div>
              </div>
            </button>

            {genre.count > 0 && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  aria-label={`Options for ${genre.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleMenu(genre.name);
                  }}
                  className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {isMenuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-9 z-30 min-w-[148px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                  >
                    <button
                      type="button"
                      onClick={() => onStartRename(genre.name)}
                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Rename genre</span>
                    </button>
                    {genre.name !== 'Others' && (
                      <button
                        type="button"
                        onClick={() => onStartDelete(genre.name)}
                        className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete genre</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {previewBooks.length > 0 ? (
              <>
                <div className="flex items-center gap-1.5 overflow-hidden">
                  {previewBooks.map((b, bIdx) => (
                    <MiniCoverThumb
                      key={b.id}
                      book={b}
                      index={bIdx}
                      onClick={() => onSelectBook(b)}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectGenre(genre.name)}
                  title={`Show all ${genreBooks.length} books in ${genre.name}`}
                  className="h-[46px] min-w-[42px] px-2.5 rounded-[9px] bg-[var(--surface2)] hover:bg-[var(--amber)]/15 border border-[var(--border)] hover:border-[var(--amber)]/50 text-[var(--amber)] font-mono font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  {remainingCount > 0 ? (
                    <span>+{remainingCount}</span>
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onSelectGenre(genre.name)}
                className="w-full h-11 rounded-xl bg-[var(--surface2)]/70 hover:bg-[var(--surface2)] border border-dashed border-[var(--border)] px-3 flex items-center justify-between text-[11px] text-[var(--text3)] hover:text-[var(--text)] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="w-3.5 h-3.5 opacity-70" />
                  <span>No books tagged yet</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--amber)]" />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
});

GenreCatalogCard.displayName = 'GenreCatalogCard';

export const GenresPage: React.FC<GenresPageProps> = ({
  onBack,
  books,
  genres,
  initialGenre = null,
  onRenameGenre,
  onDeleteGenre,
  onSelectBook,
  onApplyFilterInLibrary,
  isActive = true,
}) => {
  const [selectedGenre, setSelectedGenre] = useState<string | null>(initialGenre);
  const [catalogTab, setCatalogTab] = useState<'all' | 'library' | 'global'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingGenre, setRenamingGenre] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteGenre, setConfirmDeleteGenre] = useState<string | null>(null);

  useEffect(() => {
    setSelectedGenre(initialGenre);
    setRenamingGenre(null);
    setConfirmDeleteGenre(null);
    setOpenMenuId(null);
    setBookSearchQuery('');
  }, [initialGenre]);

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (openMenuId) {
          setOpenMenuId(null);
        } else if (renamingGenre) {
          setRenamingGenre(null);
        } else if (selectedGenre) {
          setSelectedGenre(null);
        } else {
          onBack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, openMenuId, renamingGenre, selectedGenre, onBack]);

  const allGenreEntries = useMemo(() => {
    const keys = Array.from(
      new Set([...Object.keys(genres).map((g) => normalizeGenre(g)), ...GLOBAL_GENRES])
    );
    return keys
      .map((name) => ({
        name,
        count: genres[name] || 0,
        isGlobal: (GLOBAL_GENRES as readonly string[]).includes(name),
      }))
      .sort((a, b) => {
        if (a.count !== b.count) return b.count - a.count;
        return a.name.localeCompare(b.name);
      });
  }, [genres]);

  const filteredGenres = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allGenreEntries.filter((g) => {
      if (catalogTab === 'library' && g.count === 0) return false;
      if (catalogTab === 'global' && !g.isGlobal) return false;
      if (q && !g.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allGenreEntries, catalogTab, searchQuery]);

  const booksByGenre = useMemo(() => {
    const map = new Map<string, Book[]>();
    books.forEach((b) => {
      const norm = normalizeGenre(b.genre);
      const list = map.get(norm) || [];
      list.push(b);
      map.set(norm, list);
    });
    return map;
  }, [books]);

  const selectedGenreBooks = useMemo(() => {
    if (!selectedGenre) return [];
    const norm = normalizeGenre(selectedGenre);
    const list = booksByGenre.get(norm) || [];
    const q = bookSearchQuery.toLowerCase().trim();
    if (!q) return list;
    return list.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.series || '').toLowerCase().includes(q)
    );
  }, [selectedGenre, booksByGenre, bookSearchQuery]);

  const startRename = useCallback((genreName: string) => {
    setOpenMenuId(null);
    setRenamingGenre(genreName);
    setRenameValue(genreName);
    setConfirmDeleteGenre(null);
  }, []);

  const handleCancelRename = useCallback(() => {
    setRenamingGenre(null);
  }, []);

  const handleSaveRename = useCallback((e: React.FormEvent, oldName: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    onRenameGenre(oldName, trimmed);
    setRenamingGenre(null);
    if (selectedGenre === oldName) {
      setSelectedGenre(trimmed);
    }
  }, [renameValue, onRenameGenre, selectedGenre]);

  const handleConfirmDelete = useCallback((genreName: string) => {
    onDeleteGenre(genreName);
    setConfirmDeleteGenre(null);
    setOpenMenuId(null);
    if (selectedGenre === genreName) {
      setSelectedGenre(null);
    }
  }, [onDeleteGenre, selectedGenre]);

  const handleToggleMenu = useCallback((genreName: string) => {
    setOpenMenuId((prev) => (prev === genreName ? null : genreName));
  }, []);

  const handleStartDelete = useCallback((genreName: string) => {
    setOpenMenuId(null);
    setConfirmDeleteGenre(genreName);
  }, []);

  const handleCancelDelete = useCallback(() => {
    setConfirmDeleteGenre(null);
  }, []);

  const libraryGenreCount = useMemo(
    () => allGenreEntries.filter((g) => g.count > 0).length,
    [allGenreEntries]
  );

  return (
    <div
      ref={scrollContainerRef}
      className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in"
    >
      {openMenuId && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setOpenMenuId(null)}
          aria-hidden="true"
        />
      )}

      {/* Compact M3 Sticky Top App Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (selectedGenre) {
                setSelectedGenre(null);
                setRenamingGenre(null);
                setConfirmDeleteGenre(null);
                setOpenMenuId(null);
              } else {
                onBack();
              }
            }}
            aria-label={selectedGenre ? 'All Genres' : 'Back to Library'}
            className="w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--amber)]" />
          </button>

          <div className="min-w-0">
            <h1 className="font-serif-title font-semibold text-base sm:text-lg text-[var(--text)] truncate leading-tight">
              {selectedGenre || 'Genres'}
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {selectedGenre
                ? `${selectedGenreBooks.length} ${selectedGenreBooks.length === 1 ? 'book' : 'books'}`
                : `${libraryGenreCount} active genres · ${books.length} books`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {selectedGenre && onApplyFilterInLibrary && (
            <button
              type="button"
              onClick={() => {
                onApplyFilterInLibrary(`genre:${selectedGenre}`);
                onBack();
              }}
              className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1 cursor-pointer shadow-xs whitespace-nowrap"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Open in Library</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 pb-28 md:pb-12">
        {!selectedGenre ? (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full self-start overflow-x-auto max-w-full">
                <button
                  type="button"
                  onClick={() => setCatalogTab('all')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    catalogTab === 'all'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  All ({allGenreEntries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogTab('library')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    catalogTab === 'library'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  In Library ({libraryGenreCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCatalogTab('global')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    catalogTab === 'global'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  Global ({GLOBAL_GENRES.length})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter genres..."
                  className="w-full h-9 pl-8 pr-8 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredGenres.length === 0 ? (
              <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <Tag className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h2 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  No matching genres
                </h2>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  Try clearing your search filter or adding books to populate more genres.
                </p>
              </div>
            ) : (
              <VirtualizedCollection
                items={filteredGenres}
                scrollElementRef={scrollContainerRef}
                mode="grid"
                estimateRowHeight={148}
                getLayout={getThreeColCardLayout}
                unvirtualizedClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 m3-animate-in"
                getItemKey={(genre) => genre.name}
                isItemElevated={(genre) => openMenuId === genre.name}
                renderItem={(genre) => (
                  <GenreCatalogCard
                    genre={genre}
                    genreBooks={booksByGenre.get(genre.name) || []}
                    totalBooks={books.length}
                    isRenaming={renamingGenre === genre.name}
                    isDeleting={confirmDeleteGenre === genre.name}
                    isMenuOpen={openMenuId === genre.name}
                    renameValue={renameValue}
                    onRenameValueChange={setRenameValue}
                    onCancelRename={handleCancelRename}
                    onSubmitRename={handleSaveRename}
                    onCancelDelete={handleCancelDelete}
                    onConfirmDelete={handleConfirmDelete}
                    onSelectGenre={setSelectedGenre}
                    onToggleMenu={handleToggleMenu}
                    onStartRename={startRename}
                    onStartDelete={handleStartDelete}
                    onSelectBook={onSelectBook}
                  />
                )}
              />
            )}
          </>
        ) : (
          /* ===================== SELECTED GENRE VIEW ===================== */
          <div className="space-y-3.5 m3-animate-in">
            <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-[22px] p-4 space-y-3">
              {renamingGenre === selectedGenre ? (
                <form onSubmit={(e) => handleSaveRename(e, selectedGenre)} className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-serif-title font-semibold text-sm text-[var(--amber)]">
                      Rename Genre Across Library
                    </span>
                    <button
                      type="button"
                      onClick={() => setRenamingGenre(null)}
                      className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRenamingGenre(null)}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-[var(--surface2)] flex items-center justify-center shrink-0">
                      <Tag className="w-5 h-5 text-[var(--amber)]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums">
                        <span className="font-semibold text-[var(--amber)]">Genre</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {selectedGenreBooks.length} {selectedGenreBooks.length === 1 ? 'book' : 'books'}
                        </span>
                      </div>
                      <h2 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text)] truncate">
                        {selectedGenre}
                      </h2>
                    </div>
                  </div>

                  {selectedGenreBooks.length > 0 && (
                    <div className="relative shrink-0">
                      {confirmDeleteGenre === selectedGenre ? (
                        <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1">
                          <span className="text-[11px] font-semibold text-red-500">Move to Others?</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteGenre(null)}
                            className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(selectedGenre)}
                            className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Yes
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label="Genre actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(openMenuId === 'detail' ? null : 'detail');
                            }}
                            className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {openMenuId === 'detail' && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-9 z-30 min-w-[148px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                            >
                              <button
                                type="button"
                                onClick={() => startRename(selectedGenre)}
                                className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                                <span>Rename genre</span>
                              </button>
                              {selectedGenre !== 'Others' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setConfirmDeleteGenre(selectedGenre);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete genre</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Scoped Search + Grid/List Controls */}
            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                <input
                  type="text"
                  value={bookSearchQuery}
                  onChange={(e) => setBookSearchQuery(e.target.value)}
                  placeholder={`Search in ${selectedGenre}...`}
                  className="w-full h-9 pl-8 pr-8 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
                />
                {bookSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setBookSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                title={viewMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}
                className="h-9 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--amber)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {viewMode === 'grid' ? <LayoutGrid className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
                <span>{viewMode === 'grid' ? 'Grid' : 'List'}</span>
              </button>
            </div>

            {selectedGenreBooks.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  {bookSearchQuery ? 'No books match your search' : `No books in ${selectedGenre} yet`}
                </h3>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  Books assigned to "{selectedGenre}" will appear here.
                </p>
              </div>
            ) : viewMode === 'grid' ? (
              <VirtualizedCollection
                items={selectedGenreBooks}
                scrollElementRef={scrollContainerRef}
                mode="grid"
                estimateRowHeight={210}
                getLayout={getBookGridLayout}
                unvirtualizedClassName="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(98px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(106px,1fr))] gap-x-2.5 gap-y-3.5 sm:gap-x-3 sm:gap-y-4"
                getItemKey={(book) => book.id}
                renderItem={(book, idx) => (
                  <BookCardGrid book={book} index={idx} onSelect={onSelectBook} />
                )}
              />
            ) : (
              <VirtualizedCollection
                items={selectedGenreBooks}
                scrollElementRef={scrollContainerRef}
                mode="list"
                estimateRowHeight={96}
                getLayout={getSingleColListLayout(8)}
                unvirtualizedClassName="space-y-2"
                getItemKey={(book) => book.id}
                renderItem={(book, idx) => (
                  <BookCardList book={book} index={idx} onSelect={onSelectBook} />
                )}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
