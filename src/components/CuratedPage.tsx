import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  BookMarked,
  Plus,
  Search,
  Sparkles,
  Edit2,
  Trash2,
  X,
  LayoutGrid,
  List,
  BookOpen,
  Check,
  SlidersHorizontal,
  ArrowUpRight,
} from 'lucide-react';
import { Book, Shelf } from '../types/book';
import { M3ShapeBadge, M3ShapeKind } from './M3Shapes';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import { BookCardList } from './BookCardList';

interface CuratedPageProps {
  onBack: () => void;
  books: Book[];
  shelves: Shelf[];
  initialShelfId?: string | null;
  onAddShelf: (name: string, icon?: string, description?: string) => void;
  onUpdateShelf: (shelf: Shelf) => void;
  onDeleteShelf: (shelfId: string) => void;
  onToggleBookInShelf?: (bookId: string, shelfId: string) => void;
  onSelectBook: (book: Book) => void;
  onApplyFilterInLibrary?: (filterId: string) => void;
  showToast: (msg: string) => void;
}

const SHELF_EMOJIS = ['📚', '⭐', '💡', '🧘', '🌿', '🎯', '📖', '🏛️', '🔥', '👑', '🚀', '🧠', '💼', '🏆', '🌟'];
const SHELF_SHAPES: M3ShapeKind[] = ['clover4', 'sunny', 'cookie6', 'gem', 'puffy', 'cookie8'];

const RULE_LABELS: Record<NonNullable<Shelf['rule']>, string> = {
  quick: 'Smart · < 250 pages',
  top: 'Smart · 4.5★+ rated',
  tomes: 'Smart · 500+ pages',
  backlog: 'Smart · Unstarted',
};

export function getBooksForShelf(books: Book[], shelf: Shelf): Book[] {
  if (shelf.rule === 'quick') {
    return books.filter((b) => b.totalPages > 0 && b.totalPages < 250);
  }
  if (shelf.rule === 'top') {
    return books.filter((b) => b.rating === 5 || (b.globalRating && b.globalRating >= 4.5));
  }
  if (shelf.rule === 'tomes') {
    return books.filter((b) => b.totalPages >= 500);
  }
  if (shelf.rule === 'backlog') {
    return books.filter((b) => b.pagesRead === 0 && (b.status === 'planned' || b.status === 'paused'));
  }
  return books.filter((b) => b.shelves && b.shelves.includes(shelf.id));
}

export const CuratedPage: React.FC<CuratedPageProps> = ({
  onBack,
  books,
  shelves,
  initialShelfId = null,
  onAddShelf,
  onUpdateShelf,
  onDeleteShelf,
  onToggleBookInShelf,
  onSelectBook,
  onApplyFilterInLibrary,
  showToast,
}) => {
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(initialShelfId);
  const [listFilterTab, setListFilterTab] = useState<'all' | 'smart' | 'custom'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Inline Create List state
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState('📚');
  const [newDesc, setNewDesc] = useState('');

  // Inline Edit List state
  const [editingShelfId, setEditingShelfId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('📚');
  const [editDesc, setEditDesc] = useState('');

  // Inline Delete Confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Inline Curate Books Picker (for custom shelves)
  const [isCuratingBooks, setIsCuratingBooks] = useState(false);
  const [curateBookQuery, setCurateBookQuery] = useState('');

  useEffect(() => {
    setSelectedShelfId(initialShelfId);
    setEditingShelfId(null);
    setConfirmDeleteId(null);
    setIsCuratingBooks(false);
    setBookSearchQuery('');
  }, [initialShelfId]);

  // Keyboard Escape handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (isCuratingBooks) {
          setIsCuratingBooks(false);
        } else if (editingShelfId) {
          setEditingShelfId(null);
        } else if (selectedShelfId) {
          setSelectedShelfId(null);
        } else {
          onBack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCuratingBooks, editingShelfId, selectedShelfId, onBack]);

  const shelfBooksMap = useMemo(() => {
    const map = new Map<string, Book[]>();
    shelves.forEach((s) => {
      map.set(s.id, getBooksForShelf(books, s));
    });
    return map;
  }, [books, shelves]);

  const filteredShelves = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return shelves.filter((s) => {
      if (listFilterTab === 'smart' && !s.isSmart && !s.rule) return false;
      if (listFilterTab === 'custom' && (s.isSmart || s.rule)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q))
      );
    });
  }, [shelves, listFilterTab, searchQuery]);

  const selectedShelf = useMemo(
    () => shelves.find((s) => s.id === selectedShelfId) || null,
    [shelves, selectedShelfId]
  );

  const selectedShelfBooks = useMemo(() => {
    if (!selectedShelf) return [];
    const list = shelfBooksMap.get(selectedShelf.id) || [];
    const q = bookSearchQuery.toLowerCase().trim();
    if (!q) return list;
    return list.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.genre || '').toLowerCase().includes(q)
    );
  }, [selectedShelf, shelfBooksMap, bookSearchQuery]);

  const pickerBooks = useMemo(() => {
    const q = curateBookQuery.toLowerCase().trim();
    return books
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          (b.author || '').toLowerCase().includes(q) ||
          (b.genre || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [books, curateBookQuery]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onAddShelf(newName.trim(), newIcon, newDesc.trim() || undefined);
    setNewName('');
    setNewIcon('📚');
    setNewDesc('');
    setIsCreating(false);
  };

  const startEditing = (shelf: Shelf) => {
    setEditingShelfId(shelf.id);
    setEditName(shelf.name);
    setEditIcon(shelf.icon || '📚');
    setEditDesc(shelf.description || '');
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = (e: React.FormEvent, shelf: Shelf) => {
    e.preventDefault();
    if (!editName.trim()) return;
    onUpdateShelf({
      ...shelf,
      name: editName.trim(),
      icon: editIcon,
      description: editDesc.trim() || undefined,
    });
    setEditingShelfId(null);
  };

  const handleConfirmDelete = (shelfId: string) => {
    onDeleteShelf(shelfId);
    setConfirmDeleteId(null);
    if (selectedShelfId === shelfId) {
      setSelectedShelfId(null);
    }
  };

  const smartCount = useMemo(() => shelves.filter((s) => s.isSmart || s.rule).length, [shelves]);
  const customCount = shelves.length - smartCount;

  return (
    <div className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in">
      {/* Sticky M3 Top App Bar */}
      <header className="sticky top-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 shadow-2xs shrink-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          {selectedShelf ? (
            <button
              onClick={() => {
                setSelectedShelfId(null);
                setEditingShelfId(null);
                setConfirmDeleteId(null);
                setIsCuratingBooks(false);
              }}
              className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>All Lists</span>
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
            <M3ShapeBadge shape="clover4" className="w-8 h-8 hidden sm:inline-flex">
              {selectedShelf ? (
                <span className="text-sm">{selectedShelf.icon || '📚'}</span>
              ) : (
                <BookMarked className="w-4 h-4 text-[var(--amber)]" />
              )}
            </M3ShapeBadge>
            <div className="min-w-0">
              <h1 className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
                {selectedShelf ? selectedShelf.name : 'Curated Lists'}
              </h1>
              <p className="text-[10px] text-[var(--text3)] hidden sm:block">
                {selectedShelf
                  ? `${selectedShelfBooks.length} book${selectedShelfBooks.length !== 1 ? 's' : ''} in this collection`
                  : `${shelves.length} curated shelves · ${smartCount} smart, ${customCount} custom`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {selectedShelf ? (
            <>
              <button
                onClick={onBack}
                className="m3-press hidden sm:flex px-3 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold items-center gap-1 cursor-pointer"
                title="Close and return to main library"
              >
                <X className="w-3.5 h-3.5" />
                <span>Library</span>
              </button>
              {onApplyFilterInLibrary && (
                <button
                  onClick={() => {
                    onApplyFilterInLibrary(selectedShelf.id);
                    onBack();
                  }}
                  className="m3-press px-3 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--amber)] text-xs font-bold flex items-center gap-1 cursor-pointer"
                  title="Open this collection in the main Library view"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Open in Library</span>
                </button>
              )}
              {!selectedShelf.rule && onToggleBookInShelf && (
                <button
                  onClick={() => setIsCuratingBooks((v) => !v)}
                  className="m3-morph-pill px-3.5 py-1.5 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  {isCuratingBooks ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
                  <span>{isCuratingBooks ? 'Done' : 'Curate Books'}</span>
                </button>
              )}
            </>
          ) : (
            <button
              onClick={() => setIsCreating((v) => !v)}
              className="m3-morph-pill px-3.5 py-1.5 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              {isCreating ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
              <span>{isCreating ? 'Close' : 'New List'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto p-3.5 sm:p-6 space-y-4 pb-28 md:pb-12">
        {!selectedShelf ? (
          /* ===================== ALL CURATED LISTS HUB ===================== */
          <>
            {/* Segmented Filter & Search Bar */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[24px] p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-1 bg-[var(--surface2)] p-1 rounded-full border border-[var(--border)] overflow-x-auto">
                <button
                  onClick={() => setListFilterTab('all')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap ${
                    listFilterTab === 'all'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  All Lists ({shelves.length})
                </button>
                <button
                  onClick={() => setListFilterTab('smart')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    listFilterTab === 'smart'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Smart ({smartCount})</span>
                </button>
                <button
                  onClick={() => setListFilterTab('custom')}
                  className={`m3-press px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer whitespace-nowrap ${
                    listFilterTab === 'custom'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  Custom ({customCount})
                </button>
              </div>

              <div className="flex items-center gap-2 flex-1 min-w-[200px] sm:max-w-xs">
                <div className="relative w-full">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search curated lists..."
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

            {/* Inline Create Curated List Form */}
            {isCreating && (
              <form
                onSubmit={handleCreateSubmit}
                className="m3-animate-in p-4 sm:p-5 bg-[var(--surface)] border border-[var(--amber)]/45 rounded-[26px] space-y-3.5 text-xs shadow-md"
              >
                <div className="flex items-center justify-between">
                  <span className="font-serif-title font-bold text-sm sm:text-base text-[var(--amber)] flex items-center gap-2">
                    <BookMarked className="w-4 h-4" />
                    <span>Create New Curated List</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="m3-press p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      List Name *
                    </label>
                    <input
                      type="text"
                      autoFocus
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Chanakya Neeti, Weekend Reads..."
                      className="w-full px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      Description (optional)
                    </label>
                    <input
                      type="text"
                      value={newDesc}
                      onChange={(e) => setNewDesc(e.target.value)}
                      placeholder="What connects the books on this shelf?"
                      className="w-full px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1.5">
                    Choose Expressive Icon
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {SHELF_EMOJIS.map((em) => (
                      <button
                        type="button"
                        key={em}
                        onClick={() => setNewIcon(em)}
                        className={`m3-press w-8 h-8 rounded-full flex items-center justify-center text-sm cursor-pointer ${
                          newIcon === em
                            ? 'bg-[var(--amber)]/30 ring-2 ring-[var(--amber)]'
                            : 'bg-[var(--surface2)] hover:bg-[var(--surface3)]'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="m3-press px-4 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="m3-press px-5 py-1.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold cursor-pointer shadow-xs"
                  >
                    Create List
                  </button>
                </div>
              </form>
            )}

            {/* Curated Lists Expressive Grid */}
            {filteredShelves.length === 0 ? (
              <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3">
                <M3ShapeBadge shape="sunny" className="w-18 h-18">
                  <BookMarked className="w-7 h-7 text-[var(--amber)]" />
                </M3ShapeBadge>
                <h2 className="font-serif-title font-bold text-lg text-[var(--text)]">
                  {searchQuery ? 'No curated lists found' : 'No Curated Lists yet'}
                </h2>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {searchQuery
                    ? `No curated lists match "${searchQuery}".`
                    : 'Organize your library into custom reading shelves and collections.'}
                </p>
                {!searchQuery && (
                  <button
                    onClick={() => setIsCreating(true)}
                    className="m3-morph-pill px-5 py-2.5 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Create Curated List</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 m3-animate-in">
                {filteredShelves.map((shelf, idx) => {
                  const shelfBooks = shelfBooksMap.get(shelf.id) || [];
                  const previewBooks = shelfBooks.slice(0, 4);
                  const isEditingThis = editingShelfId === shelf.id;
                  const isDeletingThis = confirmDeleteId === shelf.id;
                  const shape = SHELF_SHAPES[idx % SHELF_SHAPES.length];

                  return (
                    <div
                      key={shelf.id}
                      className="bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/50 rounded-[26px] p-4 flex flex-col justify-between gap-3.5 shadow-2xs hover:shadow-md transition-all"
                    >
                      {isEditingThis ? (
                        /* Inline Rename / Edit Form inside Card */
                        <form onSubmit={(e) => handleSaveEdit(e, shelf)} className="space-y-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[var(--amber)]">Edit Curated List</span>
                            <button
                              type="button"
                              onClick={() => setEditingShelfId(null)}
                              className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <input
                            type="text"
                            required
                            autoFocus
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-[12px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                          />
                          <input
                            type="text"
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                            placeholder="Description (optional)"
                            className="w-full px-3 py-1.5 rounded-[12px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                          />
                          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
                            {SHELF_EMOJIS.map((em) => (
                              <button
                                type="button"
                                key={em}
                                onClick={() => setEditIcon(em)}
                                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 cursor-pointer ${
                                  editIcon === em ? 'bg-[var(--amber)]/30 ring-1 ring-[var(--amber)]' : 'bg-[var(--surface2)]'
                                }`}
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingShelfId(null)}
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
                          {/* Card Top Section (Clickable to open Shelf Detail View) */}
                          <div
                            onClick={() => setSelectedShelfId(shelf.id)}
                            className="cursor-pointer group space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <M3ShapeBadge shape={shape} className="w-11 h-11 text-xl">
                                  <span>{shelf.icon || '📚'}</span>
                                </M3ShapeBadge>
                                <div className="min-w-0">
                                  <h3 className="font-serif-title font-bold text-base text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate">
                                    {shelf.name}
                                  </h3>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    <span className="text-[11px] font-mono font-bold text-[var(--amber)]">
                                      {shelfBooks.length} {shelfBooks.length === 1 ? 'book' : 'books'}
                                    </span>
                                    {shelf.rule && (
                                      <span className="text-[9px] px-2 py-0.5 rounded-full bg-[var(--amber)]/12 text-[var(--amber)] border border-[var(--amber)]/25 font-semibold">
                                        {RULE_LABELS[shelf.rule]}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {shelf.description && (
                              <p className="text-xs text-[var(--text3)] line-clamp-2 leading-relaxed">
                                {shelf.description}
                              </p>
                            )}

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
                                  <span>Empty list · click to curate books</span>
                                </div>
                              )}
                              {shelfBooks.length > 4 && (
                                <div className="h-full px-2.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center text-[10px] font-mono font-bold text-[var(--text2)] ml-auto">
                                  +{shelfBooks.length - 4}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Card Footer Actions (Zero Popups) */}
                          {isDeletingThis ? (
                            <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2 text-xs m3-animate-in">
                              <span className="text-red-400 font-semibold text-[11px]">Delete this list?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="m3-press px-2.5 py-1 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  onClick={() => handleConfirmDelete(shelf.id)}
                                  className="m3-press px-3 py-1 rounded-full bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                              <button
                                onClick={() => setSelectedShelfId(shelf.id)}
                                className="m3-press px-3 py-1 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-[11px] font-bold cursor-pointer"
                              >
                                View Books →
                              </button>
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => startEditing(shelf)}
                                  title="Rename or change icon"
                                  className="m3-press p-1.5 rounded-full text-[var(--text3)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                {!shelf.isSmart && (
                                  <button
                                    onClick={() => setConfirmDeleteId(shelf.id)}
                                    title="Delete curated list"
                                    className="m3-press p-1.5 rounded-full text-[var(--text3)] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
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
          /* ===================== SELECTED CURATED LIST VIEW ===================== */
          <div className="space-y-4 m3-animate-in">
            {/* Collection Hero Banner with Inline Edit & Delete */}
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] p-4 sm:p-5 shadow-2xs space-y-4">
              {editingShelfId === selectedShelf.id ? (
                <form onSubmit={(e) => handleSaveEdit(e, selectedShelf)} className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-serif-title font-bold text-sm text-[var(--amber)]">
                      Edit Curated List
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingShelfId(null)}
                      className="m3-press p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="List name"
                      className="px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Description (optional)"
                      className="px-3.5 py-2 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {SHELF_EMOJIS.map((em) => (
                      <button
                        type="button"
                        key={em}
                        onClick={() => setEditIcon(em)}
                        className={`m3-press w-7 h-7 rounded-full flex items-center justify-center text-sm cursor-pointer ${
                          editIcon === em
                            ? 'bg-[var(--amber)]/30 ring-2 ring-[var(--amber)]'
                            : 'bg-[var(--surface2)] hover:bg-[var(--surface3)]'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => setEditingShelfId(null)}
                      className="m3-press px-4 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="m3-press px-5 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <M3ShapeBadge shape="clover4" className="w-14 h-14 text-2xl sm:text-3xl">
                      <span>{selectedShelf.icon || '📚'}</span>
                    </M3ShapeBadge>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] px-2.5 py-0.5 rounded-full bg-[var(--amber)]/12 border border-[var(--amber)]/25">
                          Curated List
                        </span>
                        {selectedShelf.rule && (
                          <span className="text-[10px] font-semibold text-[var(--text2)] px-2 py-0.5 rounded-full bg-[var(--surface2)] border border-[var(--border)]">
                            {RULE_LABELS[selectedShelf.rule]}
                          </span>
                        )}
                        <span className="text-xs text-[var(--text3)] font-mono">
                          {selectedShelfBooks.length} {selectedShelfBooks.length === 1 ? 'book' : 'books'}
                        </span>
                      </div>
                      <h2 className="font-serif-title font-bold text-lg sm:text-2xl text-[var(--text)] mt-0.5 truncate">
                        {selectedShelf.name}
                      </h2>
                      {selectedShelf.description && (
                        <p className="text-xs text-[var(--text3)] mt-0.5">{selectedShelf.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={() => startEditing(selectedShelf)}
                      className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Rename / Icon</span>
                    </button>

                    {!selectedShelf.isSmart &&
                      (confirmDeleteId === selectedShelf.id ? (
                        <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1">
                          <span className="text-[11px] font-semibold text-red-400">Delete?</span>
                          <button
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                          >
                            No
                          </button>
                          <button
                            onClick={() => handleConfirmDelete(selectedShelf.id)}
                            className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Yes
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setConfirmDeleteId(selectedShelf.id)}
                          className="m3-press px-3.5 py-1.5 rounded-full bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete List</span>
                        </button>
                      ))}
                  </div>
                </div>
              )}

              {/* Inline Book Picker Drawer for Custom Curated Lists */}
              {isCuratingBooks && !selectedShelf.rule && onToggleBookInShelf && (
                <div className="pt-3 border-t border-[var(--border)] space-y-3 m3-animate-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--amber)] flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Tap books to add or remove from "{selectedShelf.name}"</span>
                    </span>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                      <input
                        type="text"
                        value={curateBookQuery}
                        onChange={(e) => setCurateBookQuery(e.target.value)}
                        placeholder="Find books in library..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] focus:border-[var(--amber)] outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pr-1">
                    {pickerBooks.map((b) => {
                      const inShelf = Boolean(b.shelves?.includes(selectedShelf.id));
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            onToggleBookInShelf(b.id, selectedShelf.id);
                            showToast(
                              inShelf
                                ? `Removed "${b.title}" from ${selectedShelf.name}`
                                : `Added "${b.title}" to ${selectedShelf.name}`
                            );
                          }}
                          className={`m3-press p-2 rounded-[16px] border text-left flex items-center justify-between gap-2 cursor-pointer text-xs ${
                            inShelf
                              ? 'bg-[var(--amber)]/15 border-[var(--amber)]/45 text-[var(--text)] font-semibold'
                              : 'bg-[var(--surface2)]/60 border-[var(--border)] text-[var(--text2)] hover:bg-[var(--surface2)]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">{b.title}</div>
                            <div className="text-[10px] text-[var(--text3)] truncate">{b.author || 'Unknown'}</div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                              inShelf
                                ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                                : 'bg-[var(--surface)] border border-[var(--border)] text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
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
                  placeholder={`Search in ${selectedShelf.name}...`}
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
            {selectedShelfBooks.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[28px] py-16 px-6 text-center flex flex-col items-center space-y-3">
                <M3ShapeBadge shape="sunny" className="w-16 h-16">
                  <BookOpen className="w-6 h-6 text-[var(--amber)]" />
                </M3ShapeBadge>
                <h3 className="font-serif-title font-bold text-base text-[var(--text)]">
                  {bookSearchQuery ? 'No books match your search' : 'No books in this curated list yet'}
                </h3>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {selectedShelf.rule
                    ? 'Books matching this smart shelf criteria appear here automatically.'
                    : 'Tap "Curate Books" above to assign books from your library to this collection.'}
                </p>
                {!selectedShelf.rule && onToggleBookInShelf && !isCuratingBooks && (
                  <button
                    onClick={() => setIsCuratingBooks(true)}
                    className="m3-morph-pill px-5 py-2 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Curate Books</span>
                  </button>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3.5">
                {selectedShelfBooks.map((book, idx) => (
                  <BookCardGrid key={book.id} book={book} index={idx} onSelect={onSelectBook} />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {selectedShelfBooks.map((book, idx) => (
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
