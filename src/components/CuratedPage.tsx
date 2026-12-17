import React, { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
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
  MoreVertical,
  ChevronRight,
} from 'lucide-react';
import { Book, Shelf } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import { BookCardList } from './BookCardList';
import {
  VirtualizedCollection,
  getBookGridLayout,
  getThreeColCardLayout,
  getSingleColListLayout,
} from './VirtualizedCollection';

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
  isActive?: boolean;
}

const SHELF_EMOJIS = ['📚', '⭐', '💡', '🧘', '🌿', '🎯', '📖', '🏛️', '🔥', '👑', '🚀', '🧠', '💼', '🏆', '🌟'];

const RULE_LABELS: Record<NonNullable<Shelf['rule']>, string> = {
  quick: 'Smart · <250p',
  top: 'Smart · 4.5★+',
  tomes: 'Smart · 500p+',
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

const CuratedShelfCard: React.FC<{
  shelf: Shelf;
  shelfBooks: Book[];
  isEditing: boolean;
  isDeleting: boolean;
  isMenuOpen: boolean;
  editName: string;
  editDesc: string;
  editIcon: string;
  onEditNameChange: (val: string) => void;
  onEditDescChange: (val: string) => void;
  onEditIconChange: (val: string) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (e: React.FormEvent, shelf: Shelf) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (shelfId: string) => void;
  onSelectShelf: (shelfId: string) => void;
  onStartCuratingShelf: (shelfId: string) => void;
  onToggleMenu: (shelfId: string) => void;
  onStartEdit: (shelf: Shelf) => void;
  onStartDelete: (shelfId: string) => void;
  onSelectBook: (book: Book) => void;
  canToggleBookInShelf: boolean;
}> = memo(({
  shelf,
  shelfBooks,
  isEditing,
  isDeleting,
  isMenuOpen,
  editName,
  editDesc,
  editIcon,
  onEditNameChange,
  onEditDescChange,
  onEditIconChange,
  onCancelEdit,
  onSubmitEdit,
  onCancelDelete,
  onConfirmDelete,
  onSelectShelf,
  onStartCuratingShelf,
  onToggleMenu,
  onStartEdit,
  onStartDelete,
  onSelectBook,
  canToggleBookInShelf,
}) => {
  const previewBooks = shelfBooks.slice(0, 4);
  const remainingCount = Math.max(0, shelfBooks.length - previewBooks.length);

  return (
    <div
      className={`m3-list-item-enter relative bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 rounded-[20px] p-3.5 flex flex-col justify-between gap-2.5 transition-colors h-full ${
        isMenuOpen ? 'z-30' : ''
      }`}
    >
      {isEditing ? (
        <form onSubmit={(e) => onSubmitEdit(e, shelf)} className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--amber)]">Edit List</span>
            <button
              type="button"
              onClick={onCancelEdit}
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
            onChange={(e) => onEditNameChange(e.target.value)}
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <input
            type="text"
            value={editDesc}
            onChange={(e) => onEditDescChange(e.target.value)}
            placeholder="Description (optional)"
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
            {SHELF_EMOJIS.map((em) => (
              <button
                type="button"
                key={em}
                onClick={() => onEditIconChange(em)}
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 cursor-pointer ${
                  editIcon === em
                    ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                    : 'bg-[var(--surface2)]'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={onCancelEdit}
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
            Move “{shelf.name}” to Bin?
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
              onClick={() => onConfirmDelete(shelf.id)}
              className="px-3.5 py-1.5 rounded-full bg-red-500 hover:bg-red-600 text-white text-xs font-bold cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelectShelf(shelf.id)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left group cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-[var(--surface2)] flex items-center justify-center text-lg shrink-0">
                {shelf.icon || '📚'}
              </div>
              <div className="min-w-0">
                <h3 className="font-serif-title font-semibold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate leading-snug">
                  {shelf.name}
                </h3>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums truncate">
                  <span className="font-medium text-[var(--amber)]">
                    {shelfBooks.length} {shelfBooks.length === 1 ? 'book' : 'books'}
                  </span>
                  {shelf.rule && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{RULE_LABELS[shelf.rule]}</span>
                    </>
                  )}
                </div>
              </div>
            </button>

            <div className="relative shrink-0">
              <button
                type="button"
                aria-label={`Options for ${shelf.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMenu(shelf.id);
                }}
                className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {isMenuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-0 top-9 z-30 min-w-[144px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                >
                  <button
                    type="button"
                    onClick={() => onStartEdit(shelf)}
                    className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>Edit list</span>
                  </button>
                  {!shelf.isSmart && (
                    <button
                      type="button"
                      onClick={() => onStartDelete(shelf.id)}
                      className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete list</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {shelf.description && (
            <p
              onClick={() => onSelectShelf(shelf.id)}
              className="text-[11px] text-[var(--text3)] line-clamp-1 leading-snug cursor-pointer"
            >
              {shelf.description}
            </p>
          )}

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
                  onClick={() => onSelectShelf(shelf.id)}
                  title={`Show all ${shelfBooks.length} books in ${shelf.name}`}
                  className="h-[46px] min-w-[42px] px-2 rounded-[10px] bg-[var(--surface2)] hover:bg-[var(--amber)]/15 border border-[var(--border)] hover:border-[var(--amber)]/50 text-[var(--amber)] font-mono font-bold text-[11px] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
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
                onClick={() => {
                  if (!shelf.rule && canToggleBookInShelf) {
                    onStartCuratingShelf(shelf.id);
                  } else {
                    onSelectShelf(shelf.id);
                  }
                }}
                className="w-full h-11 rounded-xl bg-[var(--surface2)]/70 hover:bg-[var(--surface2)] border border-dashed border-[var(--border)] px-3 flex items-center justify-between text-[11px] text-[var(--text3)] hover:text-[var(--text)] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <BookOpen className="w-3.5 h-3.5 opacity-70" />
                  <span>Empty list · Tap to add books</span>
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

CuratedShelfCard.displayName = 'CuratedShelfCard';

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
  isActive = true,
}) => {
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(initialShelfId);
  const [listFilterTab, setListFilterTab] = useState<'all' | 'smart' | 'custom'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Active 3-dot menu id (card id or 'detail')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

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
    setOpenMenuId(null);
    setIsCuratingBooks(false);
    setBookSearchQuery('');
  }, [initialShelfId]);

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (openMenuId) {
          setOpenMenuId(null);
        } else if (isCuratingBooks) {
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
  }, [isActive, openMenuId, isCuratingBooks, editingShelfId, selectedShelfId, onBack]);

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

  const startEditing = useCallback((shelf: Shelf) => {
    setOpenMenuId(null);
    setEditingShelfId(shelf.id);
    setEditName(shelf.name);
    setEditIcon(shelf.icon || '📚');
    setEditDesc(shelf.description || '');
    setConfirmDeleteId(null);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingShelfId(null);
  }, []);

  const handleSaveEdit = useCallback((e: React.FormEvent, shelf: Shelf) => {
    e.preventDefault();
    if (!editName.trim()) return;
    onUpdateShelf({
      ...shelf,
      name: editName.trim(),
      icon: editIcon,
      description: editDesc.trim() || undefined,
    });
    setEditingShelfId(null);
  }, [editName, editIcon, editDesc, onUpdateShelf]);

  const handleConfirmDelete = useCallback((shelfId: string) => {
    onDeleteShelf(shelfId);
    setConfirmDeleteId(null);
    setOpenMenuId(null);
    if (selectedShelfId === shelfId) {
      setSelectedShelfId(null);
    }
  }, [onDeleteShelf, selectedShelfId]);

  const handleToggleMenu = useCallback((shelfId: string) => {
    setOpenMenuId((prev) => (prev === shelfId ? null : shelfId));
  }, []);

  const handleStartDelete = useCallback((shelfId: string) => {
    setOpenMenuId(null);
    setConfirmDeleteId(shelfId);
  }, []);

  const handleCancelDelete = useCallback(() => {
    setConfirmDeleteId(null);
  }, []);

  const handleStartCuratingShelf = useCallback((shelfId: string) => {
    setSelectedShelfId(shelfId);
    setIsCuratingBooks(true);
  }, []);

  const smartCount = useMemo(() => shelves.filter((s) => s.isSmart || s.rule).length, [shelves]);
  const customCount = shelves.length - smartCount;

  return (
    <div
      ref={scrollContainerRef}
      className="absolute inset-0 z-[25] bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain select-none m3-animate-in"
    >
      {/* Click-away overlay for open 3-dot menus */}
      {openMenuId && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setOpenMenuId(null)}
          aria-hidden="true"
        />
      )}

      {/* Minimal Compact M3 Top App Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (selectedShelf) {
                setSelectedShelfId(null);
                setEditingShelfId(null);
                setConfirmDeleteId(null);
                setIsCuratingBooks(false);
                setOpenMenuId(null);
              } else {
                onBack();
              }
            }}
            aria-label={selectedShelf ? 'All Curated Lists' : 'Back to Library'}
            className="w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--amber)]" />
          </button>

          <div className="min-w-0">
            <h1 className="font-serif-title font-semibold text-base sm:text-lg text-[var(--text)] truncate leading-tight">
              {selectedShelf ? selectedShelf.name : 'Curated Lists'}
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {selectedShelf
                ? `${selectedShelfBooks.length} ${selectedShelfBooks.length === 1 ? 'book' : 'books'}`
                : `${shelves.length} lists · ${smartCount} smart, ${customCount} custom`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {selectedShelf ? (
            <>
              {onApplyFilterInLibrary && (
                <button
                  type="button"
                  onClick={() => {
                    onApplyFilterInLibrary(selectedShelf.id);
                    onBack();
                  }}
                  className="px-3 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--amber)] text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Open this collection in Library"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Library</span>
                </button>
              )}
              {!selectedShelf.rule && onToggleBookInShelf && (
                <button
                  type="button"
                  onClick={() => setIsCuratingBooks((v) => !v)}
                  className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
                >
                  {isCuratingBooks ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
                  <span>{isCuratingBooks ? 'Done' : 'Add Books'}</span>
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setIsCreating((v) => !v)}
              className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
            >
              {isCreating ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
              <span>{isCreating ? 'Close' : 'New List'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 pb-28 md:pb-12">
        {!selectedShelf ? (
          /* ===================== ALL CURATED LISTS HUB ===================== */
          <>
            {/* Sleek Single-Row M3 Segmented Filter + Search */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full self-start overflow-x-auto max-w-full">
                <button
                  type="button"
                  onClick={() => setListFilterTab('all')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    listFilterTab === 'all'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  All ({shelves.length})
                </button>
                <button
                  type="button"
                  onClick={() => setListFilterTab('smart')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    listFilterTab === 'smart'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Smart ({smartCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setListFilterTab('custom')}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                    listFilterTab === 'custom'
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  Custom ({customCount})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search lists..."
                  className="w-full h-9 pl-8 pr-8 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text3)] focus:outline-none focus:border-[var(--amber)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Inline Create Curated List Form */}
            {isCreating && (
              <form
                onSubmit={handleCreateSubmit}
                className="m3-animate-in p-4 bg-[var(--surface)] border border-[var(--amber)]/40 rounded-[20px] space-y-3 text-xs shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-serif-title font-semibold text-sm text-[var(--amber)] flex items-center gap-1.5">
                    <BookMarked className="w-4 h-4" />
                    <span>New Curated List</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    autoFocus
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="List name (e.g. Weekend Reads) *"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  {SHELF_EMOJIS.map((em) => (
                    <button
                      type="button"
                      key={em}
                      onClick={() => setNewIcon(em)}
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-sm shrink-0 cursor-pointer ${
                        newIcon === em
                          ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                          : 'bg-[var(--surface2)] hover:bg-[var(--surface3)]'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="px-3.5 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold cursor-pointer"
                  >
                    Create
                  </button>
                </div>
              </form>
            )}

            {/* Compact Material 3 Curated Lists Grid */}
            {filteredShelves.length === 0 ? (
              <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <BookMarked className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h2 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  {searchQuery ? 'No curated lists found' : 'No curated lists yet'}
                </h2>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {searchQuery
                    ? `No curated lists match "${searchQuery}".`
                    : 'Organize your library into custom reading lists and collections.'}
                </p>
                {!searchQuery && (
                  <button
                    type="button"
                    onClick={() => setIsCreating(true)}
                    className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Create Curated List</span>
                  </button>
                )}
              </div>
            ) : (
              <VirtualizedCollection
                items={filteredShelves}
                scrollElementRef={scrollContainerRef}
                mode="grid"
                estimateRowHeight={156}
                getLayout={getThreeColCardLayout}
                unvirtualizedClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 m3-animate-in"
                getItemKey={(shelf) => shelf.id}
                isItemElevated={(shelf) => openMenuId === shelf.id}
                renderItem={(shelf) => (
                  <CuratedShelfCard
                    shelf={shelf}
                    shelfBooks={shelfBooksMap.get(shelf.id) || []}
                    isEditing={editingShelfId === shelf.id}
                    isDeleting={confirmDeleteId === shelf.id}
                    isMenuOpen={openMenuId === shelf.id}
                    editName={editName}
                    editDesc={editDesc}
                    editIcon={editIcon}
                    onEditNameChange={setEditName}
                    onEditDescChange={setEditDesc}
                    onEditIconChange={setEditIcon}
                    onCancelEdit={handleCancelEdit}
                    onSubmitEdit={handleSaveEdit}
                    onCancelDelete={handleCancelDelete}
                    onConfirmDelete={handleConfirmDelete}
                    onSelectShelf={setSelectedShelfId}
                    onStartCuratingShelf={handleStartCuratingShelf}
                    onToggleMenu={handleToggleMenu}
                    onStartEdit={startEditing}
                    onStartDelete={handleStartDelete}
                    onSelectBook={onSelectBook}
                    canToggleBookInShelf={Boolean(onToggleBookInShelf)}
                  />
                )}
              />
            )}
          </>
        ) : (
          /* ===================== SELECTED CURATED LIST VIEW ===================== */
          <div className="space-y-3.5 m3-animate-in">
            {/* Compact Collection Hero Banner */}
            <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-[22px] p-4 space-y-3">
              {editingShelfId === selectedShelf.id ? (
                <form onSubmit={(e) => handleSaveEdit(e, selectedShelf)} className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-serif-title font-semibold text-sm text-[var(--amber)]">
                      Edit Curated List
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingShelfId(null)}
                      className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="List name"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                    <input
                      type="text"
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Description (optional)"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {SHELF_EMOJIS.map((em) => (
                      <button
                        type="button"
                        key={em}
                        onClick={() => setEditIcon(em)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-sm cursor-pointer ${
                          editIcon === em
                            ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                            : 'bg-[var(--surface2)] hover:bg-[var(--surface3)]'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingShelfId(null)}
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
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center text-2xl shrink-0">
                      {selectedShelf.icon || '📚'}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums flex-wrap">
                        <span className="font-semibold text-[var(--amber)]">Curated List</span>
                        {selectedShelf.rule && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{RULE_LABELS[selectedShelf.rule]}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {selectedShelfBooks.length} {selectedShelfBooks.length === 1 ? 'book' : 'books'}
                        </span>
                      </div>
                      <h2 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text)] truncate">
                        {selectedShelf.name}
                      </h2>
                      {selectedShelf.description && (
                        <p className="text-xs text-[var(--text3)] mt-0.5 line-clamp-2">
                          {selectedShelf.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Detail 3-Dot Menu (or Inline Confirm) */}
                  <div className="relative shrink-0">
                    {confirmDeleteId === selectedShelf.id ? (
                      <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1">
                        <span className="text-[11px] font-semibold text-red-500">Delete?</span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-[10px] font-semibold cursor-pointer"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmDelete(selectedShelf.id)}
                          className="px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Yes
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          aria-label="List actions"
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
                              onClick={() => startEditing(selectedShelf)}
                              className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                              <span>Edit list</span>
                            </button>
                            {!selectedShelf.isSmart && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setConfirmDeleteId(selectedShelf.id);
                                }}
                                className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete list</span>
                              </button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Inline Book Picker Drawer for Custom Curated Lists */}
              {isCuratingBooks && !selectedShelf.rule && onToggleBookInShelf && (
                <div className="pt-3 border-t border-[var(--border)] space-y-2.5 m3-animate-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--amber)] flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Tap books to add or remove</span>
                    </span>
                    <div className="relative w-full sm:w-60">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                      <input
                        type="text"
                        value={curateBookQuery}
                        onChange={(e) => setCurateBookQuery(e.target.value)}
                        placeholder="Find books in library..."
                        className="w-full h-8 pl-8 pr-3 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] focus:border-[var(--amber)] outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-1">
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
                          className={`p-2 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer text-xs ${
                            inShelf
                              ? 'bg-[var(--amber)]/14 border-[var(--amber)]/45 text-[var(--text)] font-semibold'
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

            {/* Books Grid / List */}
            {selectedShelfBooks.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  {bookSearchQuery ? 'No books match your search' : 'No books in this curated list yet'}
                </h3>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {selectedShelf.rule
                    ? 'Books matching this smart list rule appear automatically.'
                    : 'Tap "Add Books" above to assign books from your library.'}
                </p>
                {!selectedShelf.rule && onToggleBookInShelf && !isCuratingBooks && (
                  <button
                    type="button"
                    onClick={() => setIsCuratingBooks(true)}
                    className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Add Books</span>
                  </button>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <VirtualizedCollection
                items={selectedShelfBooks}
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
                items={selectedShelfBooks}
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
