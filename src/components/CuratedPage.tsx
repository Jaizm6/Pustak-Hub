import React, {
  Suspense,
  lazy,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  FileText,
  GripVertical,
  LayoutGrid,
  List,
  MoreVertical,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Book, Shelf, ShelfColorToken, ShelfListItem } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { isAllowedExternalUrl, openExternalUrl } from '../utils/externalOpener';
import {
  ResolvedCuratedEntry,
  SHELF_COLOR_OPTIONS,
  ShelfReadingProgress,
  exportCuratedShelfToMarkdown,
  generateShelfUuid,
  getBooksBySmartRule,
  getShelfColorStyle,
  getShelfReadingProgress,
  materializeShelfItems,
  reorderShelfItemsList,
  resolveShelfEntries,
  sortCuratedShelves,
  validateOptionalSourceUrl,
} from '../utils/curatedLists';
import type { CuratedListFromTextSavePayload } from './CuratedListFromTextModal';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import {
  VirtualizedCollection,
  getBookGridLayout,
  getThreeColCardLayout,
} from './VirtualizedCollection';

const CuratedListFromTextModal = lazy(() => import('./CuratedListFromTextModal'));

export interface CuratedPageProps {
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
  onCreateCuratedShelf?: (shelf: Shelf, linkedBookIds: string[]) => void;
  onAppendItemsToShelf?: (
    shelfId: string,
    items: ShelfListItem[],
    linkedBookIds: string[]
  ) => void;
  onReorderShelves?: (fromShelfId: string, toShelfId: string) => void;
  onDuplicateShelf?: (shelf: Shelf) => void;
  onConvertPlaceholderToBook?: (shelf: Shelf, item: ShelfListItem) => void;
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
  return getBooksBySmartRule(books, shelf);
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

interface EditShelfFieldsState {
  name: string;
  desc: string;
  sourceNote: string;
  sourceUrl: string;
  icon: string;
  color: ShelfColorToken;
  error: string | null;
}

const CuratedShelfCard: React.FC<{
  shelf: Shelf;
  entries: ResolvedCuratedEntry[];
  progress: ShelfReadingProgress;
  canReorder: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  isEditing: boolean;
  isDeleting: boolean;
  isMenuOpen: boolean;
  editState: EditShelfFieldsState;
  onEditChange: (patch: Partial<EditShelfFieldsState>) => void;
  onCancelEdit: () => void;
  onSubmitEdit: (e: React.FormEvent, shelf: Shelf) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (shelfId: string) => void;
  onSelectShelf: (shelfId: string) => void;
  onStartCuratingShelf: (shelfId: string) => void;
  onToggleMenu: (shelfId: string) => void;
  onStartEdit: (shelf: Shelf) => void;
  onStartDelete: (shelfId: string) => void;
  onDuplicate: (shelf: Shelf) => void;
  onExportMarkdown: (shelf: Shelf) => void;
  onMoveShelf: (shelfId: string, direction: -1 | 1) => void;
  onGripPointerDown: (e: React.PointerEvent, shelfId: string) => void;
  onSelectBook: (book: Book) => void;
  canToggleBookInShelf: boolean;
}> = memo(({
  shelf,
  entries,
  progress,
  canReorder,
  canMoveUp,
  canMoveDown,
  isDragging,
  isDropTarget,
  isEditing,
  isDeleting,
  isMenuOpen,
  editState,
  onEditChange,
  onCancelEdit,
  onSubmitEdit,
  onCancelDelete,
  onConfirmDelete,
  onSelectShelf,
  onStartCuratingShelf,
  onToggleMenu,
  onStartEdit,
  onStartDelete,
  onDuplicate,
  onExportMarkdown,
  onMoveShelf,
  onGripPointerDown,
  onSelectBook,
  canToggleBookInShelf,
}) => {
  const colorStyle = getShelfColorStyle(shelf.color);
  const previewBooks = entries
    .filter((entry): entry is ResolvedCuratedEntry & { book: Book } => Boolean(entry.book))
    .slice(0, 4);
  const remainingCount = Math.max(0, entries.length - previewBooks.length);

  return (
    <div
      data-drag-shelf-id={!shelf.rule && !shelf.isSmart ? shelf.id : undefined}
      className={`m3-list-item-enter relative bg-[var(--surface)] border rounded-[20px] p-3.5 flex flex-col justify-between gap-2.5 transition-[transform,opacity,border-color] duration-200 h-full ${
        isDragging
          ? 'scale-[0.98] opacity-85 border-[var(--amber)] shadow-xl z-30'
          : isDropTarget
            ? 'border-[var(--amber)] ring-2 ring-[var(--amber)]/35'
            : 'border-[var(--border)] hover:border-[var(--amber)]/45'
      } ${isMenuOpen ? 'z-30' : ''}`}
    >
      {isEditing ? (
        <form onSubmit={(e) => onSubmitEdit(e, shelf)} className="space-y-2 text-xs">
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
          {editState.error && (
            <p className="text-[11px] text-rose-400 font-medium">{editState.error}</p>
          )}
          <input
            type="text"
            required
            autoFocus
            value={editState.name}
            onChange={(e) => onEditChange({ name: e.target.value, error: null })}
            placeholder="List title *"
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <input
            type="text"
            value={editState.desc}
            onChange={(e) => onEditChange({ desc: e.target.value })}
            placeholder="Description (optional)"
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <input
            type="text"
            value={editState.sourceNote}
            onChange={(e) => onEditChange({ sourceNote: e.target.value })}
            placeholder="Seen on Instagram/Pinterest, account/date..."
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <input
            type="url"
            inputMode="url"
            value={editState.sourceUrl}
            onChange={(e) => onEditChange({ sourceUrl: e.target.value, error: null })}
            placeholder="Optional source link (https://...)"
            className="w-full px-3 py-1.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
          />
          <div className="flex items-center gap-1 overflow-x-auto py-0.5">
            {SHELF_EMOJIS.map((em) => (
              <button
                type="button"
                key={em}
                onClick={() => onEditChange({ icon: em })}
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 cursor-pointer ${
                  editState.icon === em
                    ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                    : 'bg-[var(--surface2)]'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 py-0.5">
            {SHELF_COLOR_OPTIONS.map((opt) => (
              <button
                type="button"
                key={opt.id}
                aria-label={`Color ${opt.label}`}
                onClick={() => onEditChange({ color: opt.id })}
                className={`w-5 h-5 rounded-full flex items-center justify-center cursor-pointer ${
                  editState.color === opt.id ? 'ring-2 ring-white/80' : ''
                }`}
                style={{ backgroundColor: opt.swatchHex }}
              >
                {editState.color === opt.id && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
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
            Delete “{shelf.name}”?
          </p>
          <p className="text-[11px] text-[var(--text3)]">
            Books in your library are never deleted.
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
              <div
                className={`w-9 h-9 rounded-xl border ${colorStyle.badgeBgClass} ${colorStyle.badgeBorderClass} flex items-center justify-center text-lg shrink-0`}
              >
                {shelf.icon || '📚'}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-serif-title font-semibold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate leading-snug">
                  {shelf.name}
                </h3>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums truncate">
                  <span className={`font-semibold ${colorStyle.textClass}`}>
                    {progress.label}
                  </span>
                  {progress.placeholderCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{progress.placeholderCount} queued</span>
                    </>
                  )}
                  {shelf.rule && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{RULE_LABELS[shelf.rule]}</span>
                    </>
                  )}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              {canReorder && !shelf.rule && !shelf.isSmart && (
                <button
                  type="button"
                  aria-label={`Hold and drag to reorder ${shelf.name}`}
                  title="Hold to drag list"
                  onPointerDown={(e) => onGripPointerDown(e, shelf.id)}
                  style={{ touchAction: 'none' }}
                  className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="w-3.5 h-3.5" />
                </button>
              )}

              <div className="relative">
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
                    className="absolute right-0 top-9 z-30 min-w-[164px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                  >
                    <button
                      type="button"
                      onClick={() => onStartEdit(shelf)}
                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Edit list</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicate(shelf)}
                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Duplicate list</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportMarkdown(shelf)}
                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Export Markdown</span>
                    </button>
                    {canReorder && !shelf.isSmart && !shelf.rule && (
                      <>
                        {canMoveUp && (
                          <button
                            type="button"
                            onClick={() => onMoveShelf(shelf.id, -1)}
                            className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5 text-[var(--text3)]" />
                            <span>Move up</span>
                          </button>
                        )}
                        {canMoveDown && (
                          <button
                            type="button"
                            onClick={() => onMoveShelf(shelf.id, 1)}
                            className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5 text-[var(--text3)]" />
                            <span>Move down</span>
                          </button>
                        )}
                      </>
                    )}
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
          </div>

          {(shelf.description || shelf.sourceNote) && (
            <div
              onClick={() => onSelectShelf(shelf.id)}
              className="space-y-0.5 cursor-pointer"
            >
              {shelf.description && (
                <p className="text-[11px] text-[var(--text3)] line-clamp-1 leading-snug">
                  {shelf.description}
                </p>
              )}
              {shelf.sourceNote && (
                <p className="text-[10px] text-[var(--text3)]/85 line-clamp-1 leading-snug">
                  Source: {shelf.sourceNote}
                </p>
              )}
            </div>
          )}

          {/* Slim GPU scaleX Reading Progress Bar */}
          {progress.totalCount > 0 && (
            <div className="h-1 w-full rounded-full bg-[var(--surface2)] overflow-hidden">
              <div
                className={`stitch-progress-fill h-full w-full rounded-full ${colorStyle.barClass}`}
                style={{
                  transform: `scaleX(${Math.max(0, Math.min(1, progress.percent / 100))})`,
                }}
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {entries.length > 0 ? (
              <>
                <div className="flex items-center gap-1.5 overflow-hidden">
                  {previewBooks.map((entry, bIdx) => (
                    <MiniCoverThumb
                      key={entry.book.id}
                      book={entry.book}
                      index={bIdx}
                      onClick={() => onSelectBook(entry.book)}
                    />
                  ))}
                  {previewBooks.length === 0 && (
                    <span className="text-[11px] text-[var(--text3)] truncate">
                      {entries.length} {entries.length === 1 ? 'placeholder' : 'placeholders'} waiting
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onSelectShelf(shelf.id)}
                  title={`Open ${shelf.name}`}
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

const OrderedEntryRow: React.FC<{
  entry: ResolvedCuratedEntry;
  index: number;
  totalCount: number;
  canEditOrder: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onSelectBook: (book: Book) => void;
  onMoveItem: (index: number, direction: -1 | 1) => void;
  onGripPointerDown: (e: React.PointerEvent, itemId: string) => void;
  onConvertPlaceholder: (entry: ResolvedCuratedEntry) => void;
  onRemoveEntry: (entry: ResolvedCuratedEntry) => void;
}> = memo(({
  entry,
  index,
  totalCount,
  canEditOrder,
  isDragging,
  isDropTarget,
  onSelectBook,
  onMoveItem,
  onGripPointerDown,
  onConvertPlaceholder,
  onRemoveEntry,
}) => {
  const dummyBook: Book = entry.book || {
    id: entry.item.id,
    title: entry.title,
    author: entry.author,
    genre: 'Others',
    totalPages: 0,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    format: 'paperback',
    addedAt: 0,
  };
  const { src: coverSrc } = useBookCover(dummyBook);
  const [imgErr, setImgErr] = useState(false);

  const statusText = entry.book
    ? entry.book.status === 'completed'
      ? 'Finished'
      : entry.book.status === 'reading'
        ? entry.book.totalPages > 0
          ? `Reading · ${Math.min(100, Math.round(((entry.book.pagesRead || 0) / entry.book.totalPages) * 100))}%`
          : 'Reading Now'
        : entry.book.status === 'paused'
          ? 'On Hold'
          : entry.book.status === 'abandoned'
            ? 'Dropped'
            : 'To Read'
    : 'Placeholder · Not in library';

  return (
    <div
      data-drag-item-id={canEditOrder ? entry.item.id : undefined}
      className={`m3-list-item-enter bg-[var(--surface)] border rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5 transition-[transform,opacity,border-color] duration-200 ${
        isDragging
          ? 'scale-[0.985] opacity-85 border-[var(--amber)] shadow-xl z-20'
          : isDropTarget
            ? 'border-[var(--amber)] ring-2 ring-[var(--amber)]/35'
            : 'border-[var(--border)]'
      }`}
    >
      {canEditOrder && (
        <button
          type="button"
          aria-label={`Hold to drag ${entry.title}`}
          title="Hold to reorder"
          onPointerDown={(e) => onGripPointerDown(e, entry.item.id)}
          style={{ touchAction: 'none' }}
          className="w-8 h-10 rounded-xl hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="w-4 h-4" />
        </button>
      )}

      <span className="w-6 text-center text-[11px] font-mono tabular-nums text-[var(--text3)] shrink-0">
        {index + 1}
      </span>

      {/* Cover or Placeholder Tile */}
      <button
        type="button"
        disabled={!entry.book}
        onClick={() => {
          if (entry.book) onSelectBook(entry.book);
        }}
        className={`w-10 h-[58px] rounded-lg overflow-hidden shrink-0 ${
          entry.book
            ? 'bg-[var(--surface2)] border border-[var(--border)] cursor-pointer'
            : 'bg-[var(--surface2)]/60 border border-dashed border-[var(--border2)] cursor-default flex items-center justify-center'
        }`}
      >
        {entry.book ? (
          coverSrc && !imgErr ? (
            <img
              src={coverSrc}
              alt={entry.title}
              width={40}
              height={58}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImgErr(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className={`w-full h-full ${
                coverGradientClasses[index % coverGradientClasses.length]
              } flex items-center justify-center p-1 text-[8px] text-white font-semibold text-center leading-tight`}
            >
              <span className="line-clamp-3">{entry.title}</span>
            </div>
          )
        ) : (
          <BookOpen className="w-4 h-4 text-[var(--amber)] opacity-75" />
        )}
      </button>

      {/* Text Info */}
      <div className="flex-1 min-w-0">
        {entry.book ? (
          <button
            type="button"
            onClick={() => onSelectBook(entry.book!)}
            className="text-left block w-full cursor-pointer group"
          >
            <div className="font-serif-title font-semibold text-sm text-[var(--text)] group-hover:text-[var(--amber)] truncate transition-colors">
              {entry.title}
            </div>
            <div className="text-xs text-[var(--text2)] truncate">
              {entry.author || 'Unknown Author'}
            </div>
            <div className="text-[11px] text-[var(--text3)] truncate mt-0.5 tabular-nums">
              {statusText}
            </div>
          </button>
        ) : (
          <div>
            <div className="font-serif-title font-semibold text-sm text-[var(--text)] truncate">
              {entry.title}
            </div>
            <div className="text-xs text-[var(--text2)] truncate">
              {entry.author || 'Author unspecified'}
            </div>
            <div className="text-[11px] text-[var(--amber)] font-medium truncate mt-0.5">
              {statusText}
            </div>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 shrink-0">
        {entry.kind === 'placeholder' && (
          <button
            type="button"
            onClick={() => onConvertPlaceholder(entry)}
            className="h-9 px-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Add to Library</span>
          </button>
        )}

        {canEditOrder && (
          <>
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMoveItem(index, -1)}
              aria-label={`Move ${entry.title} up`}
              className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={index >= totalCount - 1}
              onClick={() => onMoveItem(index, 1)}
              aria-label={`Move ${entry.title} down`}
              className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onRemoveEntry(entry)}
              aria-label={`Remove ${entry.title} from list`}
              title="Remove from list"
              className="w-8 h-8 rounded-full hover:bg-rose-500/12 text-[var(--text3)] hover:text-rose-400 flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
});

OrderedEntryRow.displayName = 'OrderedEntryRow';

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
  onCreateCuratedShelf,
  onAppendItemsToShelf,
  onReorderShelves,
  onDuplicateShelf,
  onConvertPlaceholderToBook,
  showToast,
  isActive = true,
}) => {
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(initialShelfId);
  const [listFilterTab, setListFilterTab] = useState<'all' | 'smart' | 'custom'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookSearchQuery, setBookSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'ordered' | 'grid'>('ordered');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Create Form state
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSourceNote, setNewSourceNote] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newIcon, setNewIcon] = useState('📚');
  const [newColor, setNewColor] = useState<ShelfColorToken>('amber');
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit Form state
  const [editingShelfId, setEditingShelfId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditShelfFieldsState>({
    name: '',
    desc: '',
    sourceNote: '',
    sourceUrl: '',
    icon: '📚',
    color: 'amber',
    error: null,
  });

  // Delete confirmation & Inline curating / placeholder add
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isCuratingBooks, setIsCuratingBooks] = useState(false);
  const [curateBookQuery, setCurateBookQuery] = useState('');
  const [isAddingPlaceholder, setIsAddingPlaceholder] = useState(false);
  const [placeholderTitle, setPlaceholderTitle] = useState('');
  const [placeholderAuthor, setPlaceholderAuthor] = useState('');

  // Create / Append from Text Modal
  const [isFromTextOpen, setIsFromTextOpen] = useState(false);
  const [fromTextTargetShelfId, setFromTextTargetShelfId] = useState<string | null>(null);

  // Long-press pointer drag state (shelves & items)
  const [draggingShelfId, setDraggingShelfId] = useState<string | null>(null);
  const [dropTargetShelfId, setDropTargetShelfId] = useState<string | null>(null);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dropTargetItemId, setDropTargetItemId] = useState<string | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setSelectedShelfId(initialShelfId);
    setEditingShelfId(null);
    setConfirmDeleteId(null);
    setOpenMenuId(null);
    setIsCuratingBooks(false);
    setIsAddingPlaceholder(false);
    setBookSearchQuery('');
  }, [initialShelfId]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (isFromTextOpen) return;
        if (openMenuId) {
          setOpenMenuId(null);
        } else if (isAddingPlaceholder) {
          setIsAddingPlaceholder(false);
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
  }, [
    isActive,
    isFromTextOpen,
    openMenuId,
    isAddingPlaceholder,
    isCuratingBooks,
    editingShelfId,
    selectedShelfId,
    onBack,
  ]);

  const sortedShelves = useMemo(() => sortCuratedShelves(shelves), [shelves]);

  const shelfEntriesMap = useMemo(() => {
    const map = new Map<string, ResolvedCuratedEntry[]>();
    sortedShelves.forEach((s) => {
      map.set(s.id, resolveShelfEntries(books, s));
    });
    return map;
  }, [books, sortedShelves]);

  const shelfProgressMap = useMemo(() => {
    const map = new Map<string, ShelfReadingProgress>();
    sortedShelves.forEach((s) => {
      map.set(s.id, getShelfReadingProgress(books, s));
    });
    return map;
  }, [books, sortedShelves]);

  const filteredShelves = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return sortedShelves.filter((s) => {
      if (listFilterTab === 'smart' && !s.isSmart && !s.rule) return false;
      if (listFilterTab === 'custom' && (s.isSmart || s.rule)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.description && s.description.toLowerCase().includes(q)) ||
        (s.sourceNote && s.sourceNote.toLowerCase().includes(q))
      );
    });
  }, [sortedShelves, listFilterTab, searchQuery]);

  const customShelfIdsInOrder = useMemo(
    () =>
      filteredShelves
        .filter((s) => !s.isSmart && !s.rule)
        .map((s) => s.id),
    [filteredShelves]
  );

  const canReorderShelves = Boolean(
    onReorderShelves && listFilterTab !== 'smart' && !searchQuery.trim()
  );

  const selectedShelf = useMemo(
    () => sortedShelves.find((s) => s.id === selectedShelfId) || null,
    [sortedShelves, selectedShelfId]
  );

  const selectedShelfEntriesAll = useMemo(
    () => (selectedShelf ? shelfEntriesMap.get(selectedShelf.id) || [] : []),
    [selectedShelf, shelfEntriesMap]
  );

  const selectedShelfEntriesFiltered = useMemo(() => {
    const q = bookSearchQuery.toLowerCase().trim();
    if (!q) return selectedShelfEntriesAll;
    return selectedShelfEntriesAll.filter(
      (entry) =>
        entry.title.toLowerCase().includes(q) ||
        entry.author.toLowerCase().includes(q) ||
        (entry.book?.genre || '').toLowerCase().includes(q)
    );
  }, [selectedShelfEntriesAll, bookSearchQuery]);

  const selectedShelfProgress = useMemo(
    () =>
      selectedShelf
        ? shelfProgressMap.get(selectedShelf.id) || {
            readCount: 0,
            totalCount: 0,
            linkedCount: 0,
            placeholderCount: 0,
            percent: 0,
            label: '0 of 0 read',
          }
        : null,
    [selectedShelf, shelfProgressMap]
  );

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
    setCreateError(null);
    if (!newName.trim()) return;

    const urlCheck = validateOptionalSourceUrl(newSourceUrl);
    if (!urlCheck.ok) {
      setCreateError(urlCheck.error || 'Enter a valid http:// or https:// URL');
      return;
    }

    if (onCreateCuratedShelf) {
      const now = Date.now();
      const customShelf: Shelf = {
        id: `shelf:custom_${generateShelfUuid()}`,
        name: newName.trim(),
        icon: newIcon,
        color: newColor,
        description: newDesc.trim() || undefined,
        sourceNote: newSourceNote.trim() || undefined,
        sourceUrl: urlCheck.url,
        order: customShelfIdsInOrder.length,
        items: [],
        createdAt: now,
        updatedAt: new Date(now).toISOString(),
        deletedAt: null,
        purgedAt: null,
      };
      onCreateCuratedShelf(customShelf, []);
    } else {
      onAddShelf(newName.trim(), newIcon, newDesc.trim() || undefined);
    }

    setNewName('');
    setNewDesc('');
    setNewSourceNote('');
    setNewSourceUrl('');
    setNewIcon('📚');
    setNewColor('amber');
    setIsCreating(false);
  };

  const startEditing = useCallback((shelf: Shelf) => {
    setOpenMenuId(null);
    setEditingShelfId(shelf.id);
    setEditState({
      name: shelf.name,
      desc: shelf.description || '',
      sourceNote: shelf.sourceNote || '',
      sourceUrl: shelf.sourceUrl || '',
      icon: shelf.icon || '📚',
      color: getShelfColorStyle(shelf.color).id,
      error: null,
    });
    setConfirmDeleteId(null);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingShelfId(null);
  }, []);

  const handleEditChange = useCallback((patch: Partial<EditShelfFieldsState>) => {
    setEditState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleSaveEdit = useCallback(
    (e: React.FormEvent, shelf: Shelf) => {
      e.preventDefault();
      if (!editState.name.trim()) return;
      const urlCheck = validateOptionalSourceUrl(editState.sourceUrl);
      if (!urlCheck.ok) {
        setEditState((prev) => ({
          ...prev,
          error: urlCheck.error || 'Enter a valid http:// or https:// URL',
        }));
        return;
      }

      onUpdateShelf({
        ...shelf,
        name: editState.name.trim(),
        icon: editState.icon,
        color: editState.color,
        description: editState.desc.trim() || undefined,
        sourceNote: editState.sourceNote.trim() || undefined,
        sourceUrl: urlCheck.url,
      });
      setEditingShelfId(null);
    },
    [editState, onUpdateShelf]
  );

  const handleConfirmDelete = useCallback(
    (shelfId: string) => {
      onDeleteShelf(shelfId);
      setConfirmDeleteId(null);
      setOpenMenuId(null);
      if (selectedShelfId === shelfId) {
        setSelectedShelfId(null);
      }
    },
    [onDeleteShelf, selectedShelfId]
  );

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

  const handleDuplicate = useCallback(
    (shelf: Shelf) => {
      setOpenMenuId(null);
      if (onDuplicateShelf) {
        onDuplicateShelf(shelf);
        return;
      }
      onAddShelf(`${shelf.name} (Copy)`, shelf.icon, shelf.description);
    },
    [onDuplicateShelf, onAddShelf]
  );

  const handleExportMarkdown = useCallback(
    async (shelf: Shelf) => {
      setOpenMenuId(null);
      const md = exportCuratedShelfToMarkdown(shelf, books);
      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(md);
          copied = true;
        } catch {}
      }
      if (typeof document !== 'undefined') {
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const safeName =
          shelf.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/gi, '-')
            .replace(/^-|-$/g, '') || 'curated-list';
        a.href = url;
        a.download = `${safeName}.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
      showToast(copied ? 'Markdown copied & downloaded' : 'Exported list as Markdown');
    },
    [books, showToast]
  );

  const handleMoveShelfDirection = useCallback(
    (shelfId: string, direction: -1 | 1) => {
      setOpenMenuId(null);
      if (!onReorderShelves) return;
      const idx = customShelfIdsInOrder.indexOf(shelfId);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= customShelfIdsInOrder.length) return;
      onReorderShelves(shelfId, customShelfIdsInOrder[nextIdx]);
    },
    [onReorderShelves, customShelfIdsInOrder]
  );

  // Long-press pointer drag for custom shelves
  const handleShelfGripPointerDown = useCallback(
    (e: React.PointerEvent, shelfId: string) => {
      if (!canReorderShelves || !onReorderShelves) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      let dragActive = false;
      let currentTarget: string | null = null;

      const finish = () => {
        window.clearTimeout(timer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        dragCleanupRef.current = null;
        if (dragActive && currentTarget && currentTarget !== shelfId) {
          onReorderShelves(shelfId, currentTarget);
        }
        setDraggingShelfId(null);
        setDropTargetShelfId(null);
      };

      const onMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (!dragActive) {
          if (Math.hypot(dx, dy) > 8) {
            finish();
          }
          return;
        }
        const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) as HTMLElement | null;
        const card = el?.closest('[data-drag-shelf-id]') as HTMLElement | null;
        const hitId = card?.getAttribute('data-drag-shelf-id') || null;
        currentTarget = hitId && hitId !== shelfId ? hitId : null;
        setDropTargetShelfId(currentTarget);
      };

      const onUp = () => finish();
      const onCancel = () => {
        currentTarget = null;
        finish();
      };

      const timer = window.setTimeout(() => {
        dragActive = true;
        setDraggingShelfId(shelfId);
      }, 180);

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      dragCleanupRef.current = finish;
    },
    [canReorderShelves, onReorderShelves]
  );

  // Ordered items mutations inside Selected Custom Shelf
  const handleMoveItemDirection = useCallback(
    (fromIndex: number, direction: -1 | 1) => {
      if (!selectedShelf || selectedShelf.rule || selectedShelf.isSmart) return;
      const now = Date.now();
      const materialized = materializeShelfItems(books, selectedShelf, now);
      const reordered = reorderShelfItemsList(materialized, fromIndex, fromIndex + direction, now);
      onUpdateShelf({
        ...selectedShelf,
        items: reordered,
        updatedAt: new Date(now).toISOString(),
      });
    },
    [books, selectedShelf, onUpdateShelf]
  );

  const handleReorderItemsById = useCallback(
    (fromItemId: string, toItemId: string) => {
      if (!selectedShelf || selectedShelf.rule || selectedShelf.isSmart) return;
      const now = Date.now();
      const materialized = materializeShelfItems(books, selectedShelf, now);
      const active = materialized.filter((i) => !i.deletedAt && !i.purgedAt);
      const fromIdx = active.findIndex((i) => i.id === fromItemId);
      const toIdx = active.findIndex((i) => i.id === toItemId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
      const reordered = reorderShelfItemsList(materialized, fromIdx, toIdx, now);
      onUpdateShelf({
        ...selectedShelf,
        items: reordered,
        updatedAt: new Date(now).toISOString(),
      });
    },
    [books, selectedShelf, onUpdateShelf]
  );

  const handleItemGripPointerDown = useCallback(
    (e: React.PointerEvent, itemId: string) => {
      if (!selectedShelf || selectedShelf.rule || selectedShelf.isSmart || bookSearchQuery.trim()) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      let dragActive = false;
      let currentTarget: string | null = null;

      const finish = () => {
        window.clearTimeout(timer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        dragCleanupRef.current = null;
        if (dragActive && currentTarget && currentTarget !== itemId) {
          handleReorderItemsById(itemId, currentTarget);
        }
        setDraggingItemId(null);
        setDropTargetItemId(null);
      };

      const onMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        if (!dragActive) {
          if (Math.hypot(dx, dy) > 8) {
            finish();
          }
          return;
        }
        const el = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) as HTMLElement | null;
        const row = el?.closest('[data-drag-item-id]') as HTMLElement | null;
        const hitId = row?.getAttribute('data-drag-item-id') || null;
        currentTarget = hitId && hitId !== itemId ? hitId : null;
        setDropTargetItemId(currentTarget);
      };

      const onUp = () => finish();
      const onCancel = () => {
        currentTarget = null;
        finish();
      };

      const timer = window.setTimeout(() => {
        dragActive = true;
        setDraggingItemId(itemId);
      }, 180);

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      dragCleanupRef.current = finish;
    },
    [selectedShelf, bookSearchQuery, handleReorderItemsById]
  );

  const handleAddPlaceholderSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShelf || selectedShelf.rule || selectedShelf.isSmart) return;
    const cleanTitle = placeholderTitle.trim();
    if (!cleanTitle) return;

    const now = Date.now();
    const baseItems = materializeShelfItems(books, selectedShelf, now);
    const activeCount = baseItems.filter((i) => !i.deletedAt && !i.purgedAt).length;
    const nextItem: ShelfListItem = {
      id: generateShelfUuid(),
      order: activeCount,
      placeholderTitle: cleanTitle,
      placeholderAuthor: placeholderAuthor.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      purgedAt: null,
    };

    onUpdateShelf({
      ...selectedShelf,
      items: [...baseItems, nextItem],
      updatedAt: new Date(now).toISOString(),
    });
    setPlaceholderTitle('');
    setPlaceholderAuthor('');
    setIsAddingPlaceholder(false);
    showToast(`Added placeholder "${cleanTitle}"`);
  };

  const handleRemoveEntry = useCallback(
    (entry: ResolvedCuratedEntry) => {
      if (!selectedShelf || selectedShelf.rule || selectedShelf.isSmart) return;
      const now = Date.now();
      const baseItems = materializeShelfItems(books, selectedShelf, now);

      const nextItems = baseItems.map((it) => {
        if (it.id === entry.item.id || (entry.book && it.bookId === entry.book.id)) {
          return {
            ...it,
            deletedAt: now,
            updatedAt: now,
          };
        }
        return it;
      });

      onUpdateShelf({
        ...selectedShelf,
        items: nextItems,
        updatedAt: new Date(now).toISOString(),
      });

      if (entry.book && onToggleBookInShelf && entry.book.shelves?.includes(selectedShelf.id)) {
        onToggleBookInShelf(entry.book.id, selectedShelf.id);
      }
      showToast(`Removed "${entry.title}" from ${selectedShelf.name}`);
    },
    [books, selectedShelf, onUpdateShelf, onToggleBookInShelf, showToast]
  );

  const handleConvertPlaceholder = useCallback(
    (entry: ResolvedCuratedEntry) => {
      if (!selectedShelf || entry.kind !== 'placeholder') return;
      if (onConvertPlaceholderToBook) {
        onConvertPlaceholderToBook(selectedShelf, entry.item);
        return;
      }
      showToast('Book conversion handler unavailable');
    },
    [selectedShelf, onConvertPlaceholderToBook, showToast]
  );

  const handleFromTextSave = useCallback(
    (payload: CuratedListFromTextSavePayload) => {
      if (payload.mode === 'create' && payload.newShelf) {
        const shelfWithOrder: Shelf = {
          ...payload.newShelf,
          order: customShelfIdsInOrder.length,
        };
        if (onCreateCuratedShelf) {
          onCreateCuratedShelf(shelfWithOrder, payload.linkedBookIds);
        } else {
          onAddShelf(
            shelfWithOrder.name,
            shelfWithOrder.icon,
            shelfWithOrder.description
          );
        }
        setSelectedShelfId(shelfWithOrder.id);
        return;
      }

      if (
        payload.mode === 'append' &&
        payload.targetShelfId &&
        payload.itemsToAppend
      ) {
        if (onAppendItemsToShelf) {
          onAppendItemsToShelf(
            payload.targetShelfId,
            payload.itemsToAppend,
            payload.linkedBookIds
          );
        } else {
          const target = sortedShelves.find((s) => s.id === payload.targetShelfId);
          if (target) {
            const now = Date.now();
            const existing = materializeShelfItems(books, target, now);
            onUpdateShelf({
              ...target,
              items: [...existing, ...payload.itemsToAppend],
              updatedAt: new Date(now).toISOString(),
            });
          }
        }
      }
    },
    [
      customShelfIdsInOrder.length,
      onCreateCuratedShelf,
      onAddShelf,
      onAppendItemsToShelf,
      sortedShelves,
      books,
      onUpdateShelf,
    ]
  );

  const smartCount = useMemo(
    () => sortedShelves.filter((s) => s.isSmart || s.rule).length,
    [sortedShelves]
  );
  const customCount = sortedShelves.length - smartCount;

  const isCustomSelected = Boolean(
    selectedShelf && !selectedShelf.rule && !selectedShelf.isSmart
  );
  const effectiveViewMode: 'ordered' | 'grid' =
    isCustomSelected ? viewMode : 'grid';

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

      {/* Compact M3 Top App Bar (no backdrop-filter on scrollable views) */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--surface)] border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (selectedShelf) {
                setSelectedShelfId(null);
                setEditingShelfId(null);
                setConfirmDeleteId(null);
                setIsCuratingBooks(false);
                setIsAddingPlaceholder(false);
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
              {selectedShelf && selectedShelfProgress
                ? selectedShelfProgress.label
                : `${sortedShelves.length} lists · ${smartCount} smart, ${customCount} custom`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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
              {isCustomSelected && (
                <button
                  type="button"
                  onClick={() => {
                    setFromTextTargetShelfId(selectedShelf.id);
                    setIsFromTextOpen(true);
                  }}
                  className="px-3 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--amber)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  title="Paste books from text into this list"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">From Text</span>
                </button>
              )}
              {!selectedShelf.rule && onToggleBookInShelf && (
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingPlaceholder(false);
                    setIsCuratingBooks((v) => !v);
                  }}
                  className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
                >
                  {isCuratingBooks ? (
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>{isCuratingBooks ? 'Done' : 'Add Books'}</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="curated-from-text-btn"
                onClick={() => {
                  setFromTextTargetShelfId(null);
                  setIsFromTextOpen(true);
                }}
                className="px-3 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>From Text</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCreating((v) => !v)}
                className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-xs"
              >
                {isCreating ? (
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                ) : (
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                )}
                <span>{isCreating ? 'Close' : 'New List'}</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-3.5 sm:py-5 space-y-3.5 pb-28 md:pb-12">
        {!selectedShelf ? (
          /* ===================== ALL CURATED LISTS HUB ===================== */
          <>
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
                  All ({sortedShelves.length})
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

                {createError && (
                  <p className="text-[11px] text-rose-400 font-medium">{createError}</p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    autoFocus
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="List title (e.g. Weekend Reads) *"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newSourceNote}
                    onChange={(e) => setNewSourceNote(e.target.value)}
                    placeholder="Source note (e.g. Seen on Pinterest, @reads)"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                  <input
                    type="url"
                    inputMode="url"
                    value={newSourceUrl}
                    onChange={(e) => {
                      setNewSourceUrl(e.target.value);
                      setCreateError(null);
                    }}
                    placeholder="Optional source link (https://...)"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--amber)] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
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

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-[var(--text3)]">Color:</span>
                    {SHELF_COLOR_OPTIONS.map((opt) => (
                      <button
                        type="button"
                        key={opt.id}
                        aria-label={`Color ${opt.label}`}
                        onClick={() => setNewColor(opt.id)}
                        className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
                          newColor === opt.id ? 'ring-2 ring-white/80' : ''
                        }`}
                        style={{ backgroundColor: opt.swatchHex }}
                      >
                        {newColor === opt.id && (
                          <Check className="w-3 h-3 text-white stroke-[3]" />
                        )}
                      </button>
                    ))}
                  </div>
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

            {/* Curated Lists Grid */}
            {filteredShelves.length === 0 ? (
              <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <BookMarked className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h2 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  {searchQuery ? 'No curated lists found' : 'No curated lists yet'}
                </h2>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {searchQuery
                    ? `No curated lists match "${searchQuery}".`
                    : 'Organize books manually or paste a reading list from notes, Instagram, or Pinterest.'}
                </p>
                {!searchQuery && (
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    <button
                      type="button"
                      onClick={() => setIsCreating(true)}
                      className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Create Curated List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFromTextTargetShelfId(null);
                        setIsFromTextOpen(true);
                      }}
                      className="px-4 py-2 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Create from Text</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <VirtualizedCollection
                items={filteredShelves}
                scrollElementRef={scrollContainerRef}
                mode="grid"
                estimateRowHeight={176}
                getLayout={getThreeColCardLayout}
                unvirtualizedClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 m3-animate-in"
                getItemKey={(shelf) => shelf.id}
                isItemElevated={(shelf) =>
                  openMenuId === shelf.id || draggingShelfId === shelf.id
                }
                renderItem={(shelf) => {
                  const customIdx = customShelfIdsInOrder.indexOf(shelf.id);
                  return (
                    <CuratedShelfCard
                      shelf={shelf}
                      entries={shelfEntriesMap.get(shelf.id) || []}
                      progress={
                        shelfProgressMap.get(shelf.id) || {
                          readCount: 0,
                          totalCount: 0,
                          linkedCount: 0,
                          placeholderCount: 0,
                          percent: 0,
                          label: '0 of 0 read',
                        }
                      }
                      canReorder={canReorderShelves}
                      canMoveUp={customIdx > 0}
                      canMoveDown={
                        customIdx >= 0 && customIdx < customShelfIdsInOrder.length - 1
                      }
                      isDragging={draggingShelfId === shelf.id}
                      isDropTarget={dropTargetShelfId === shelf.id}
                      isEditing={editingShelfId === shelf.id}
                      isDeleting={confirmDeleteId === shelf.id}
                      isMenuOpen={openMenuId === shelf.id}
                      editState={editState}
                      onEditChange={handleEditChange}
                      onCancelEdit={handleCancelEdit}
                      onSubmitEdit={handleSaveEdit}
                      onCancelDelete={handleCancelDelete}
                      onConfirmDelete={handleConfirmDelete}
                      onSelectShelf={setSelectedShelfId}
                      onStartCuratingShelf={handleStartCuratingShelf}
                      onToggleMenu={handleToggleMenu}
                      onStartEdit={startEditing}
                      onStartDelete={handleStartDelete}
                      onDuplicate={handleDuplicate}
                      onExportMarkdown={handleExportMarkdown}
                      onMoveShelf={handleMoveShelfDirection}
                      onGripPointerDown={handleShelfGripPointerDown}
                      onSelectBook={onSelectBook}
                      canToggleBookInShelf={Boolean(onToggleBookInShelf)}
                    />
                  );
                }}
              />
            )}
          </>
        ) : (
          /* ===================== SELECTED CURATED LIST VIEW ===================== */
          <div className="space-y-3.5 m3-animate-in">
            {/* Hero Banner */}
            <div className="relative bg-[var(--surface)] border border-[var(--border)] rounded-[22px] p-4 space-y-3">
              {editingShelfId === selectedShelf.id ? (
                <form
                  onSubmit={(e) => handleSaveEdit(e, selectedShelf)}
                  className="space-y-3 text-xs"
                >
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
                  {editState.error && (
                    <p className="text-[11px] text-rose-400 font-medium">{editState.error}</p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      autoFocus
                      value={editState.name}
                      onChange={(e) => handleEditChange({ name: e.target.value })}
                      placeholder="List title *"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                    <input
                      type="text"
                      value={editState.desc}
                      onChange={(e) => handleEditChange({ desc: e.target.value })}
                      placeholder="Description (optional)"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                    <input
                      type="text"
                      value={editState.sourceNote}
                      onChange={(e) => handleEditChange({ sourceNote: e.target.value })}
                      placeholder="Source note (e.g. Seen on Instagram @reads)"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                    <input
                      type="url"
                      inputMode="url"
                      value={editState.sourceUrl}
                      onChange={(e) => handleEditChange({ sourceUrl: e.target.value, error: null })}
                      placeholder="Optional source link (https://...)"
                      className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1 flex-wrap">
                      {SHELF_EMOJIS.map((em) => (
                        <button
                          type="button"
                          key={em}
                          onClick={() => handleEditChange({ icon: em })}
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-sm cursor-pointer ${
                            editState.icon === em
                              ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                              : 'bg-[var(--surface2)] hover:bg-[var(--surface3)]'
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {SHELF_COLOR_OPTIONS.map((opt) => (
                        <button
                          type="button"
                          key={opt.id}
                          aria-label={`Color ${opt.label}`}
                          onClick={() => handleEditChange({ color: opt.id })}
                          className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
                            editState.color === opt.id ? 'ring-2 ring-white/80' : ''
                          }`}
                          style={{ backgroundColor: opt.swatchHex }}
                        >
                          {editState.color === opt.id && (
                            <Check className="w-3 h-3 text-white stroke-[3]" />
                          )}
                        </button>
                      ))}
                    </div>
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
                <>
                  {(() => {
                    const colorStyle = getShelfColorStyle(selectedShelf.color);
                    const progress = selectedShelfProgress!;
                    return (
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-12 h-12 rounded-2xl border ${colorStyle.badgeBgClass} ${colorStyle.badgeBorderClass} flex items-center justify-center text-2xl shrink-0`}
                            >
                              {selectedShelf.icon || '📚'}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums flex-wrap">
                                <span className={`font-semibold ${colorStyle.textClass}`}>
                                  {progress.label}
                                </span>
                                {progress.placeholderCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{progress.placeholderCount} placeholders</span>
                                  </>
                                )}
                                {selectedShelf.rule && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{RULE_LABELS[selectedShelf.rule]}</span>
                                  </>
                                )}
                              </div>
                              <h2 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text)] truncate">
                                {selectedShelf.name}
                              </h2>
                              {selectedShelf.description && (
                                <p className="text-xs text-[var(--text3)] line-clamp-2">
                                  {selectedShelf.description}
                                </p>
                              )}
                              {(selectedShelf.sourceNote || selectedShelf.sourceUrl) && (
                                <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[11px] text-[var(--text3)]">
                                  {selectedShelf.sourceNote && (
                                    <span>Source: {selectedShelf.sourceNote}</span>
                                  )}
                                  {selectedShelf.sourceUrl &&
                                    isAllowedExternalUrl(selectedShelf.sourceUrl) && (
                                      <button
                                        type="button"
                                        onClick={() => void openExternalUrl(selectedShelf.sourceUrl!)}
                                        className="inline-flex items-center gap-1 text-[var(--amber)] hover:underline cursor-pointer font-medium"
                                      >
                                        <span>Open source link</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </button>
                                    )}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Detail 3-Dot Menu (or Inline Confirm) */}
                          <div className="relative shrink-0">
                            {confirmDeleteId === selectedShelf.id ? (
                              <div className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/30 rounded-full px-2.5 py-1">
                                <span className="text-[11px] font-semibold text-red-500">
                                  Delete list? (keeps books)
                                </span>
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
                                    className="absolute right-0 top-9 z-30 min-w-[172px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => startEditing(selectedShelf)}
                                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                                    >
                                      <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                                      <span>Edit list</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDuplicate(selectedShelf)}
                                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                                    >
                                      <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                                      <span>Duplicate list</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleExportMarkdown(selectedShelf)}
                                      className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                                    >
                                      <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
                                      <span>Export Markdown</span>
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

                        {progress.totalCount > 0 && (
                          <div className="h-1.5 w-full rounded-full bg-[var(--surface2)] overflow-hidden">
                            <div
                              className={`stitch-progress-fill h-full w-full rounded-full ${colorStyle.barClass}`}
                              style={{
                                transform: `scaleX(${Math.max(0, Math.min(1, progress.percent / 100))})`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}

              {/* Quick Custom List Action Strip */}
              {isCustomSelected && !editingShelfId && (
                <div className="pt-2 border-t border-[var(--border)]/60 flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCuratingBooks(false);
                      setIsAddingPlaceholder((v) => !v);
                    }}
                    className="h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>Add Placeholder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(selectedShelf)}
                    className="h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportMarkdown(selectedShelf)}
                    className="h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>Export .md</span>
                  </button>
                </div>
              )}

              {/* Inline Add Placeholder Drawer */}
              {isAddingPlaceholder && isCustomSelected && (
                <form
                  onSubmit={handleAddPlaceholderSubmit}
                  className="pt-3 border-t border-[var(--border)] flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs m3-animate-in"
                >
                  <input
                    type="text"
                    required
                    autoFocus
                    value={placeholderTitle}
                    onChange={(e) => setPlaceholderTitle(e.target.value)}
                    placeholder="Placeholder book title *"
                    className="flex-1 h-9 px-3 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                  />
                  <input
                    type="text"
                    value={placeholderAuthor}
                    onChange={(e) => setPlaceholderAuthor(e.target.value)}
                    placeholder="Author (optional)"
                    className="sm:w-48 h-9 px-3 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsAddingPlaceholder(false)}
                      className="h-9 px-3 rounded-full bg-[var(--surface2)] text-[var(--text2)] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="h-9 px-4 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              {/* Inline Library Book Picker Drawer */}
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
                      const inShelf =
                        Boolean(b.shelves?.includes(selectedShelf.id)) ||
                        selectedShelfEntriesAll.some((e) => e.book?.id === b.id);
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
                            <div className="text-[10px] text-[var(--text3)] truncate">
                              {b.author || 'Unknown'}
                            </div>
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

            {/* Scoped Search + Ordered/Grid Switcher */}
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

              {isCustomSelected && (
                <button
                  type="button"
                  onClick={() =>
                    setViewMode((m) => (m === 'ordered' ? 'grid' : 'ordered'))
                  }
                  title={
                    viewMode === 'ordered'
                      ? 'Switch to Grid View'
                      : 'Switch to Ordered List'
                  }
                  className="h-9 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--amber)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {viewMode === 'ordered' ? (
                    <List className="w-3.5 h-3.5" />
                  ) : (
                    <LayoutGrid className="w-3.5 h-3.5" />
                  )}
                  <span>{viewMode === 'ordered' ? 'Ordered' : 'Grid'}</span>
                </button>
              )}
            </div>

            {/* Items List / Grid */}
            {selectedShelfEntriesFiltered.length === 0 ? (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                  <BookOpen className="w-5 h-5 text-[var(--amber)]" />
                </div>
                <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
                  {bookSearchQuery
                    ? 'No books match your search'
                    : 'No books in this curated list yet'}
                </h3>
                <p className="text-xs text-[var(--text3)] max-w-sm">
                  {selectedShelf.rule
                    ? 'Books matching this smart list rule appear automatically.'
                    : 'Add library books, add a placeholder, or paste books from text.'}
                </p>
                {isCustomSelected && !isCuratingBooks && (
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    {onToggleBookInShelf && (
                      <button
                        type="button"
                        onClick={() => setIsCuratingBooks(true)}
                        className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Add Books</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setFromTextTargetShelfId(selectedShelf.id);
                        setIsFromTextOpen(true);
                      }}
                      className="px-4 py-2 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Paste from Text</span>
                    </button>
                  </div>
                )}
              </div>
            ) : effectiveViewMode === 'ordered' ? (
              <div className="space-y-2">
                {selectedShelfEntriesFiltered.map((entry, idx) => (
                  <OrderedEntryRow
                    key={entry.item.id}
                    entry={entry}
                    index={idx}
                    totalCount={selectedShelfEntriesFiltered.length}
                    canEditOrder={isCustomSelected && !bookSearchQuery.trim()}
                    isDragging={draggingItemId === entry.item.id}
                    isDropTarget={dropTargetItemId === entry.item.id}
                    onSelectBook={onSelectBook}
                    onMoveItem={handleMoveItemDirection}
                    onGripPointerDown={handleItemGripPointerDown}
                    onConvertPlaceholder={handleConvertPlaceholder}
                    onRemoveEntry={handleRemoveEntry}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {selectedShelfEntriesFiltered.some((e) => e.book) && (
                  <VirtualizedCollection
                    items={selectedShelfEntriesFiltered
                      .filter((e): e is ResolvedCuratedEntry & { book: Book } => Boolean(e.book))
                      .map((e) => e.book)}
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
                )}

                {selectedShelfEntriesFiltered.some((e) => e.kind === 'placeholder') && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text3)] px-0.5">
                      Placeholders (Not in Library Yet)
                    </h3>
                    <div className="space-y-2">
                      {selectedShelfEntriesFiltered
                        .filter((e) => e.kind === 'placeholder')
                        .map((entry, idx) => (
                          <OrderedEntryRow
                            key={entry.item.id}
                            entry={entry}
                            index={idx}
                            totalCount={selectedShelfEntriesFiltered.length}
                            canEditOrder={false}
                            isDragging={false}
                            isDropTarget={false}
                            onSelectBook={onSelectBook}
                            onMoveItem={handleMoveItemDirection}
                            onGripPointerDown={handleItemGripPointerDown}
                            onConvertPlaceholder={handleConvertPlaceholder}
                            onRemoveEntry={handleRemoveEntry}
                          />
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {isFromTextOpen && (
        <Suspense fallback={null}>
          <CuratedListFromTextModal
            isOpen={isFromTextOpen}
            onClose={() => {
              setIsFromTextOpen(false);
              setFromTextTargetShelfId(null);
            }}
            books={books}
            targetShelf={
              fromTextTargetShelfId
                ? sortedShelves.find((s) => s.id === fromTextTargetShelfId) || null
                : null
            }
            existingEntries={
              fromTextTargetShelfId
                ? shelfEntriesMap.get(fromTextTargetShelfId) || []
                : []
            }
            onSave={handleFromTextSave}
          />
        </Suspense>
      )}
    </div>
  );
};
