import React, { useState, useMemo, useEffect } from 'react';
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
} from 'lucide-react';
import { Book } from '../types/book';
import { GLOBAL_GENRES, normalizeGenre } from '../utils/genres';
import { M3ShapeBadge, M3ShapeKind } from './M3Shapes';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import { BookCardList } from './BookCardList';

interface GenresPageProps {
  onBack: () => void;
  books: Book[];
  genres: Record<string, number>;
  initialGenre?: string | null;
  onRenameGenre: (oldGenre: string, newGenre: string) => void;
  onDeleteGenre: (genreName: string) => void;
  onSelectBook: (book: Book) => void;
  onApplyFilterInLibrary?: (filterId: string) => void;
}

const GENRE_SHAPES: M3ShapeKind[] = ['gem', 'clover4', 'cookie6', 'sunny', 'puffy', 'cookie8', 'squircle', 'arch'];

export const GenresPage: React.FC<GenresPageProps> = ({
  onBack,
  books,
  genres,
  initialGenre = null,
  onRenameGenre,
  onDeleteGenre,
  onSelectBook,
  onApplyFilterInLibrary,
}) => {
  const [selectedGenre, setSelectedGenre] = useState<string | null>(initialGenre);
  const [catalogTab, setCatalogTab] = useState<'all' | 'library' | 'global'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Inline Rename & Delete confirmation state
  const [renamingGenre, setRenamingGenre] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteGenre, setConfirmDeleteGenre] = useState<string | null>(null);

  useEffect(() => {
    setSelectedGenre(initialGenre);
    setRenamingGenre(null);
    setConfirmDeleteGenre(null);
    setBookSearchQuery('');
  }, [initialGenre]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (renamingGenre) {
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
  }, [renamingGenre, selectedGenre, onBack]);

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

  const startRename = (genreName: string) => {
    setRenamingGenre(genreName);
    setRenameValue(genreName);
    setConfirmDeleteGenre(null);
  };

  const handleSaveRename = (e: React.FormEvent, oldName: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    onRenameGenre(oldName, trimmed);
    setRenamingGenre(null);
    if (selectedGenre === oldName) {
      setSelectedGenre(trimmed);
    }
  };

  const handleConfirmDelete = (genreName: string) => {
    onDeleteGenre(genreName);
    setConfirmDeleteGenre(null);
    if (selectedGenre === genreName) {
      setSelectedGenre(null);
    }
  };

  const libraryGenreCount = useMemo(
    () => allGenreEntries.filter((g) => g.count > 0).length,
    [allGenreEntries]
  );

  return (
    <div className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in">
      {/* Sticky M3 Top App Bar */}
      <header className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {selectedGenre ? (
            <button
              onClick={() => {
                setSelectedGenre(null);
                setRenamingGenre(null);
                setConfirmDeleteGenre(null);
              }}
              className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>All Genres</span>
            </button>
          ) : (
            <button
              onClick={onBack}
              className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span className="hidden sm:inline">Back to Library</span>
              <span className="sm:hidden">Back</span>
            </button>
          )}

          <div className="flex items-center gap-2 min-w-0">
            <M3ShapeBadge shape="gem" className="w-8 h-8 hidden sm:inline-flex">
              <Tag className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div className="min-w-0">
              <h1 className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
                {selectedGenre || 'Genres & Categories'}
              </h1>
              <p className="text-[10px] text-[var(--text3)] hidden sm:block">
                {selectedGenre
                  ? `${selectedGenreBooks.length} book${selectedGenreBooks.length !== 1 ? 's' : ''} in ${selectedGenre}`
                  : `${libraryGenreCount} active genres · ${books.length} books total`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {selectedGenre && (
            <>
              <button
                onClick={onBack}
                className="m3-press hidden sm:flex px-3 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Library</span>
              </button>
              {onApplyFilterInLibrary && (
                <button
                  onClick={() => {
                    onApplyFilterInLibrary(`genre:${selectedGenre}`);
                    onBack();
                  }}
                  className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold flex items-center gap-1 cursor-pointer shadow-sm"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Open in Library</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto p-3.5 sm:p-6 space-y-4 pb-28 md:pb-12">
        {!selectedGenre ? (
          /* ===================== ALL GENRES HUB ===================== */
          <>
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[24px] p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-1 bg-[var(--surface2)] p-1 rounded-full border border-[var(--border)] overflow-x-auto">
                <button
                  onClick={() => setCatalogTab('all')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap ${
                    catalogTab === 'all'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  All ({allGenreEntries.length})
                </button>
                <button
                  onClick={() => setCatalogTab('library')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap ${
                    catalogTab === 'library'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  In Library ({libraryGenreCount})
                </button>
                <button
                  onClick={() => setCatalogTab('global')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap ${
                    catalogTab === 'global'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  Global ({GLOBAL_GENRES.length})
                </button>
              </div>

              <div className="flex items-center gap-2 flex-1 min-w-[200px] sm:max-w-xs">
                <div className="relative w-full">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter genres..."
                    className="w-full pl-8 pr-8 py-1.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {filteredGenres.length === 0 ? (
              <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3">
                <M3ShapeBadge shape="gem" className="w-18 h-18">
                  <Tag className="w-7 h-7 text-[var(--amber)]" />
                </M3ShapeBadge>
                <h2 className="font-serif-title font-bold text-lg text-[var(--text)]">No matching genres</h2>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  Try clearing your search filter or adding books to populate more genres.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 m3-animate-in">
                {filteredGenres.map((genre, idx) => {
                  const genreBooks = booksByGenre.get(genre.name) || [];
                  const previewBooks = genreBooks.slice(0, 4);
                  const sharePercent = books.length > 0 ? Math.round((genre.count / books.length) * 100) : 0;
                  const shape = GENRE_SHAPES[idx % GENRE_SHAPES.length];
                  const isRenamingThis = renamingGenre === genre.name;
                  const isDeletingThis = confirmDeleteGenre === genre.name;

                  return (
                    <div
                      key={genre.name}
                      className="bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/50 rounded-[26px] p-4 flex flex-col justify-between gap-3.5 shadow-2xs hover:shadow-md transition-all"
                    >
                      {isRenamingThis ? (
                        <form onSubmit={(e) => handleSaveRename(e, genre.name)} className="space-y-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[var(--amber)]">Rename Genre</span>
                            <button
                              type="button"
                              onClick={() => setRenamingGenre(null)}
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
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="w-full px-3 py-2 rounded-[12px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setRenamingGenre(null)}
                              className="m3-press px-3 py-1 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="m3-press px-3.5 py-1 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div onClick={() => setSelectedGenre(genre.name)} className="cursor-pointer group space-y-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <M3ShapeBadge shape={shape} className="w-11 h-11">
                                  <Tag className="w-4.5 h-4.5 text-[var(--amber)]" />
                                </M3ShapeBadge>
                                <div className="min-w-0">
                                  <h3 className="font-serif-title font-bold text-base text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate">
                                    {genre.name}
                                  </h3>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className="text-[11px] font-mono font-bold text-[var(--amber)]">
                                      {genre.count} {genre.count === 1 ? 'book' : 'books'}
                                    </span>
                                    {genre.count > 0 && (
                                      <span className="text-[10px] text-[var(--text3)] font-mono">
                                        {sharePercent}% of library
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Cover Collage Strip */}
                            <div className="h-16 rounded-[16px] bg-[var(--surface2)]/70 border border-[var(--border)] p-1.5 flex items-center gap-1.5 overflow-hidden">
                              {previewBooks.length > 0 ? (
                                previewBooks.map((b, bIdx) => (
                                  <div
                                    key={b.id}
                                    className="h-full aspect-[2/3] rounded-[8px] overflow-hidden bg-[var(--surface3)] border border-[var(--border)] shrink-0 shadow-2xs"
                                    title={b.title}
                                  >
                                    {b.coverUrl ? (
                                      <img
                                        src={b.coverUrl}
                                        alt={b.title}
                                        loading="lazy"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div
                                        className={`w-full h-full ${
                                          coverGradientClasses[bIdx % coverGradientClasses.length]
                                        } flex items-center justify-center p-0.5 text-[7px] text-white font-bold text-center leading-tight`}
                                      >
                                        <span className="line-clamp-2">{b.title}</span>
                                      </div>
                                    )}
                                  </div>
                                ))
                              ) : (
                                <div className="flex items-center gap-2 px-2 text-[11px] text-[var(--text3)]">
                                  <BookOpen className="w-3.5 h-3.5 opacity-60" />
                                  <span>Global category · no books tagged yet</span>
                                </div>
                              )}
                              {genreBooks.length > 4 && (
                                <div className="h-full px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[10px] font-mono font-bold text-[var(--text2)] ml-auto">
                                  +{genreBooks.length - 4}
                                </div>
                              )}
                            </div>
                          </div>

                          {isDeletingThis ? (
                            <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2 text-xs m3-animate-in">
                              <span className="text-red-400 font-semibold text-[11px]">Move books to Others?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => setConfirmDeleteGenre(null)}
                                  className="m3-press px-2.5 py-1 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => handleConfirmDelete(genre.name)}
                                  className="m3-press px-3 py-1 rounded-full bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                              <button
                                onClick={() => setSelectedGenre(genre.name)}
                                className="m3-press px-3 py-1 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-[11px] font-bold cursor-pointer"
                              >
                                Explore Books →
                              </button>
                              {genre.count > 0 && (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={() => startRename(genre.name)}
                                    title="Rename genre across books"
                                    className="m3-press p-1.5 rounded-full text-[var(--text3)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] cursor-pointer"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  {genre.name !== 'Others' && (
                                    <button
                                      onClick={() => setConfirmDeleteGenre(genre.name)}
                                      title="Delete genre (reassigns books to Others)"
                                      className="m3-press p-1.5 rounded-full text-[var(--text3)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* ===================== SELECTED GENRE VIEW ===================== */
          <div className="space-y-4 m3-animate-in">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] p-4 sm:p-5 shadow-2xs space-y-4">
              {renamingGenre === selectedGenre ? (
                <form onSubmit={(e) => handleSaveRename(e, selectedGenre)} className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-serif-title font-bold text-sm text-[var(--amber)]">
                      Rename Genre Across Library
                    </span>
                    <button
                      type="button"
                      onClick={() => setRenamingGenre(null)}
                      className="m3-press p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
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
                    className="w-full px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setRenamingGenre(null)}
                      className="m3-press px-4 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="m3-press px-5 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer"
                    >
                      Save Genre Name
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <M3ShapeBadge shape="gem" className="w-13 h-13 sm:w-14 sm:h-14">
                      <Tag className="w-6 h-6 text-[var(--amber)]" />
                    </M3ShapeBadge>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] px-2.5 py-0.5 rounded-full bg-[var(--amber)]/12 border border-[var(--amber)]/25">
                          Genre
                        </span>
                        <span className="text-xs text-[var(--text3)] font-mono">
                          {selectedGenreBooks.length} {selectedGenreBooks.length === 1 ? 'book' : 'books'}
                        </span>
                      </div>
                      <h2 className="font-serif-title font-bold text-lg sm:text-2xl text-[var(--text)] mt-0.5 truncate">
                        {selectedGenre}
                      </h2>
                    </div>
                  </div>

                  {selectedGenreBooks.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => startRename(selectedGenre)}
                        className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                        <span>Rename Genre</span>
                      </button>

                      {selectedGenre !== 'Others' &&
                        (confirmDeleteGenre === selectedGenre ? (
                          <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1">
                            <span className="text-[11px] font-semibold text-red-400">Move books to Others?</span>
                            <button
                              onClick={() => setConfirmDeleteGenre(null)}
                              className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                            >
                              No
                            </button>
                            <button
                              onClick={() => handleConfirmDelete(selectedGenre)}
                              className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Yes
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteGenre(selectedGenre)}
                            className="m3-press px-3.5 py-1.5 rounded-full bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Genre</span>
                          </button>
                        ))}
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
                  className="w-full pl-8 pr-8 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
                />
                {bookSearchQuery && (
                  <button
                    onClick={() => setBookSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                title={viewMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}
                className="m3-press px-3.5 py-2 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--amber)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {viewMode === 'grid' ? <LayoutGrid className="w-3.5 h-3.5" /> : <List className="w-3.5 h-3.5" />}
                <span>{viewMode === 'grid' ? 'Grid' : 'List'}</span>
              </button>
            </div>

            {/* Books Grid / List */}
            {selectedGenreBooks.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3">
                <M3ShapeBadge shape="gem" className="w-16 h-16">
                  <BookOpen className="w-6 h-6 text-[var(--amber)]" />
                </M3ShapeBadge>
                <h3 className="font-serif-title font-bold text-base text-[var(--text)]">
                  {bookSearchQuery ? 'No books match your search' : `No books in ${selectedGenre} yet`}
                </h3>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  Books assigned to the "{selectedGenre}" genre will appear here.
                </p>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
                {selectedGenreBooks.map((book, idx) => (
                  <BookCardGrid key={book.id} book={book} index={idx} onSelect={onSelectBook} />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {selectedGenreBooks.map((book, idx) => (
                  <BookCardList key={book.id} book={book} index={idx} onSelect={onSelectBook} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
