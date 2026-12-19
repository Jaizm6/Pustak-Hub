import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookMarked,
  Check,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FolderOpen,
  Heart,
  Link2,
  MoreVertical,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import type { Book, BookStatus, Shelf } from '../../types/book';
import { getBookProgressPercent } from '../../utils/bookProgress';
import { getShelfColorStyle } from '../../utils/curatedLists';
import {
  getBookExternalLinks,
  isAllowedExternalUrl,
  openExternalUrl,
  openPickedFileInExternalReader,
} from '../../utils/externalOpener';
import type { ShowToastFn } from '../UpdateProgressSheet';

const STATUS_LABELS: Record<BookStatus, string> = {
  reading: 'Reading Now',
  planned: 'To Read',
  completed: 'Finished',
  paused: 'On Hold',
  abandoned: 'Dropped',
};

function formatDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export interface TrackTabPanelProps {
  book: Book;
  shelves: Shelf[];
  onStatusChange: (status: BookStatus) => void;
  onToggleFavorite: () => void;
  onToggleShelf: (shelfId: string) => void;
  onOpenCuratedList?: (shelfId: string) => void;
  onOpenProgress: (book: Book) => void;
  onAddLink: () => void;
  onEditLink?: (source: { id: string; title: string; url: string }) => void;
  onDeleteLink?: (sourceId: string, sourceUrl: string) => void;
  onSetRating: (rating: number) => void;
  onLookupRating: () => void;
  showToast: ShowToastFn;
}

export const TrackTabPanel: React.FC<TrackTabPanelProps> = memo(({
  book,
  shelves,
  onStatusChange,
  onToggleFavorite,
  onToggleShelf,
  onOpenCuratedList,
  onOpenProgress,
  onAddLink,
  onEditLink,
  onDeleteLink,
  onSetRating,
  onLookupRating,
  showToast,
}) => {
  const [isShelvesOpen, setIsShelvesOpen] = useState(false);
  const [isOpeningFile, setIsOpeningFile] = useState(false);
  const [openMenuLinkId, setOpenMenuLinkId] = useState<string | null>(null);
  const [poppingStar, setPoppingStar] = useState<{ star: number; seq: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    if (!openMenuLinkId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-link-row-menu="true"]')) {
        setOpenMenuLinkId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuLinkId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuLinkId]);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const percent = getBookProgressPercent(book);
  const pagesRemaining =
    book.totalPages > 0 ? Math.max(0, book.totalPages - (book.pagesRead || 0)) : null;
  const isDone = book.status === 'completed';

  const customShelves = useMemo(
    () => shelves.filter((s) => !s.deletedAt && !s.purgedAt && !s.rule && !s.isSmart),
    [shelves]
  );

  const isBookInCustomShelf = (shelf: Shelf) =>
    (book.shelves || []).includes(shelf.id) ||
    (Array.isArray(shelf.items) &&
      shelf.items.some((it) => !it.deletedAt && !it.purgedAt && it.bookId === book.id));

  const assignedShelves = useMemo(
    () => customShelves.filter((s) => isBookInCustomShelf(s)),
    [customShelves, book.shelves, book.id]
  );

  const externalLinks = useMemo(
    () => getBookExternalLinks(book).filter((link) => isAllowedExternalUrl(link.url)),
    [book]
  );

  const handleOpenSourceLink = async (url: string) => {
    if (!isAllowedExternalUrl(url)) {
      showToast('Only http:// and https:// links can be opened');
      return;
    }
    await openExternalUrl(url);
  };

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsOpeningFile(true);
    try {
      const res = await openPickedFileInExternalReader(file);
      if (res.message) {
        showToast(res.message);
      }
    } catch {
      showToast('Could not open file in reader app');
    } finally {
      setIsOpeningFile(false);
    }
  };

  const statusChips = [
    {
      id: 'planned',
      label: 'To Read',
      icon: Bookmark,
      active: book.status === 'planned',
      fillIcon: false,
      onClick: () => onStatusChange('planned'),
    },
    {
      id: 'completed',
      label: 'Finished',
      icon: CheckCircle2,
      active: book.status === 'completed',
      fillIcon: false,
      onClick: () => onStatusChange('completed'),
    },
    {
      id: 'favorite',
      label: 'Favorite',
      icon: Heart,
      active: Boolean(book.isFavorite),
      fillIcon: Boolean(book.isFavorite),
      onClick: onToggleFavorite,
    },
    {
      id: 'lists',
      label: assignedShelves.length > 0 ? `Lists (${assignedShelves.length})` : 'Lists',
      icon: BookMarked,
      active: isShelvesOpen || assignedShelves.length > 0,
      fillIcon: false,
      onClick: () => setIsShelvesOpen((v) => !v),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Stitched Status Chips */}
      <section aria-label="Reading status and lists" className="space-y-2.5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {statusChips.map((chip) => {
            const Icon = chip.icon;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={chip.active}
                onClick={chip.onClick}
                className={`stitch-chip px-3 py-2.5 flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer ${
                  chip.active
                    ? 'stitch-chip-active'
                    : 'text-[var(--text2)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${chip.fillIcon ? 'fill-current' : ''}`} />
                <span className="truncate">{chip.label}</span>
              </button>
            );
          })}
        </div>

        {/* Curated Lists Chips (always visible when book belongs to lists) */}
        {(assignedShelves.length > 0 || customShelves.length > 0) && (
          <div
            data-testid="book-curated-list-chips"
            className="flex items-center flex-wrap gap-1.5 pt-0.5"
          >
            {assignedShelves.map((shelf) => {
              const colorStyle = getShelfColorStyle(shelf.color);
              return (
                <button
                  key={shelf.id}
                  type="button"
                  onClick={() => {
                    if (onOpenCuratedList) {
                      onOpenCuratedList(shelf.id);
                    } else {
                      setIsShelvesOpen(true);
                    }
                  }}
                  title={`Open "${shelf.name}" list`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-opacity hover:opacity-90 ${colorStyle.chipClass}`}
                >
                  <span>{shelf.icon || '📚'}</span>
                  <span className="truncate max-w-[180px]">{shelf.name}</span>
                </button>
              );
            })}
            {customShelves.length > 0 && !isShelvesOpen && (
              <button
                type="button"
                onClick={() => setIsShelvesOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-[var(--border2)] text-xs font-medium text-[var(--text3)] hover:text-[var(--amber)] hover:border-[var(--amber)]/50 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>{assignedShelves.length > 0 ? 'Lists' : 'Add to list'}</span>
              </button>
            )}
          </div>
        )}

        {/* Collapsible Collections Picker */}
        {isShelvesOpen && (
          <div className="stitch-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--text2)]">Assign to Curated Lists</span>
              <button
                type="button"
                onClick={() => setIsShelvesOpen(false)}
                className="text-[var(--amber)] font-semibold hover:underline cursor-pointer"
              >
                Done
              </button>
            </div>
            {customShelves.length === 0 ? (
              <p className="text-xs text-[var(--text3)]">
                Create custom curated lists from the Curated page.
              </p>
            ) : (
              <div className="flex items-center flex-wrap gap-1.5">
                {customShelves.map((shelf) => {
                  const active = isBookInCustomShelf(shelf);
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => onToggleShelf(shelf.id)}
                      className={`stitch-chip px-3 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                        active ? 'stitch-chip-active font-semibold' : 'text-[var(--text2)]'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      <span>{shelf.icon || '📚'}</span>
                      <span>{shelf.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Stitched Progress Card */}
      <section aria-label="Reading progress" className="stitch-card p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-[var(--text)]">Reading Progress</h2>
              <span className="text-xs text-[var(--text3)]">· {STATUS_LABELS[book.status]}</span>
            </div>
            <p className="text-xs text-[var(--text3)] font-mono tabular-nums">
              {book.totalPages > 0 ? (
                <>
                  Page <strong className="text-[var(--text)]">{book.pagesRead || 0}</strong> of{' '}
                  {book.totalPages} · <span className="text-[var(--amber)] font-semibold">{percent}%</span>
                  {pagesRemaining !== null && pagesRemaining > 0 ? ` · ${pagesRemaining} left` : ''}
                </>
              ) : (
                <>
                  Total pages unknown · <span className="text-[var(--amber)] font-semibold">{percent}%</span>
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            data-testid="book-detail-update-progress-btn"
            onClick={() => onOpenProgress(book)}
            className="stitch-btn-primary px-4 h-9 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Update progress</span>
          </button>
        </div>

        {/* GPU scaleX progress bar (no width/layout animation) */}
        <div className="relative h-2.5 w-full rounded-full bg-[var(--surface2)] overflow-hidden">
          <div
            className={`stitch-progress-fill h-full w-full rounded-full ${
              isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
            }`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, percent / 100))})` }}
          />
        </div>
      </section>

      {/* 3. Stitched Links List (book.sources + legacy) & External Reader File Opener */}
      <section aria-label="Book links and files" className="space-y-2.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text3)]">
            Links &amp; Files
          </h2>
          {externalLinks.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-[var(--text3)]">
              {externalLinks.length}
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.epub,.txt,.cbz,.cbr,.mobi,.azw3,.fb2,.djvu"
          onChange={handlePickFile}
          className="hidden"
        />

        <div className="space-y-2">
          {externalLinks.map((link) => {
            const domain = formatDomain(link.url);
            const isMenuOpen = openMenuLinkId === link.id;
            return (
              <div
                key={link.id}
                data-testid="book-source-row"
                data-link-row-menu="true"
                className="stitch-row relative flex items-center gap-1 pr-1.5"
              >
                <button
                  type="button"
                  onPointerDown={() => {
                    longPressTriggeredRef.current = false;
                    clearLongPress();
                    if (onEditLink || onDeleteLink) {
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressTriggeredRef.current = true;
                        setOpenMenuLinkId(link.id);
                      }, 500);
                    }
                  }}
                  onPointerUp={clearLongPress}
                  onPointerCancel={clearLongPress}
                  onPointerLeave={clearLongPress}
                  onClick={() => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    void handleOpenSourceLink(link.url);
                  }}
                  className="flex-1 min-w-0 px-3.5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Link2 className="w-4 h-4 text-[var(--amber)] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text)] truncate">
                        {link.label}
                      </div>
                      {domain && (
                        <div className="text-[11px] text-[var(--text3)] truncate">{domain}</div>
                      )}
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 text-[var(--text3)] shrink-0" />
                </button>

                {(onEditLink || onDeleteLink) && (
                  <button
                    type="button"
                    aria-label={`Link actions for ${link.label}`}
                    aria-haspopup="menu"
                    aria-expanded={isMenuOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuLinkId((curr) => (curr === link.id ? null : link.id));
                    }}
                    className="w-8 h-8 rounded-xl hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                )}

                {isMenuOpen && (
                  <div
                    role="menu"
                    className="m3-animate-in absolute right-1.5 top-full mt-1 w-36 rounded-2xl bg-[var(--surface2)] border border-[var(--border2)] shadow-2xl p-1 z-40 text-xs"
                  >
                    {onEditLink && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuLinkId(null);
                          onEditLink({ id: link.id, title: link.label, url: link.url });
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2 cursor-pointer text-left"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[var(--amber)]" />
                        <span>Edit</span>
                      </button>
                    )}
                    {onDeleteLink && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuLinkId(null);
                          onDeleteLink(link.id, link.url);
                        }}
                        className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/10 text-rose-400 flex items-center gap-2 cursor-pointer text-left"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            data-testid="book-add-link-row"
            onClick={onAddLink}
            className="stitch-row w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-xs font-bold text-[var(--amber)] cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add link</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isOpeningFile}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface2)]/70 hover:bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-[transform,opacity] duration-200 active:scale-[0.985] disabled:opacity-50"
          >
            <FolderOpen className="w-4 h-4 text-[var(--amber)] shrink-0" />
            <span>{isOpeningFile ? 'Opening file…' : 'Open file in reader app'}</span>
          </button>
        </div>
      </section>

      {/* 4. Rating Card (-0.5 / +0.5 + Goodreads/community) */}
      <section aria-label="Book rating" className="stitch-card p-4 sm:p-5 space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-bold text-[var(--text2)]">Your Rating</span>
          <span className="font-mono text-xs font-semibold text-[var(--amber)] tabular-nums">
            {book.rating > 0 ? `${book.rating.toFixed(1)} / 5.0` : 'Unrated'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((star) => {
              const isPopping = poppingStar?.star === star;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => {
                    setPoppingStar((prev) => ({ star, seq: (prev?.seq ?? 0) + 1 }));
                    onSetRating(book.rating === star ? star - 0.5 : star);
                  }}
                  title={`Rate ${star}★ (click again for ${star - 0.5}★)`}
                  aria-label={`Rate ${star} stars`}
                  className="m3-press min-w-[36px] min-h-[36px] p-1 flex items-center justify-center cursor-pointer"
                >
                  <Star
                    key={isPopping ? `${star}-${poppingStar.seq}` : String(star)}
                    className={`w-5 h-5 ${isPopping ? 'm3-star-pop' : ''} ${
                      star <= Math.floor(book.rating || 0)
                        ? 'fill-[var(--amber)] text-[var(--amber)]'
                        : star - 0.5 <= (book.rating || 0)
                          ? 'fill-[var(--amber)]/50 text-[var(--amber)]'
                          : 'text-[var(--text3)] hover:text-[var(--amber)]'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[var(--text2)]">
            <button
              type="button"
              onClick={() => onSetRating((book.rating || 0) - 0.5)}
              className="stitch-chip px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
            >
              -0.5
            </button>
            <button
              type="button"
              onClick={() => onSetRating((book.rating || 0) + 0.5)}
              className="stitch-chip px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
            >
              +0.5
            </button>
          </div>
        </div>

        <div className="pt-2.5 border-t border-[var(--border)] flex items-center justify-between text-xs text-[var(--text3)]">
          {book.globalRating ? (
            <>
              <span>{book.ratingSource || 'Goodreads'}</span>
              <span className="font-mono font-semibold text-[var(--text2)] tabular-nums">
                ★ {book.globalRating.toFixed(2)}
              </span>
            </>
          ) : (
            <button
              type="button"
              onClick={onLookupRating}
              className="text-xs font-medium text-[var(--text3)] hover:text-[var(--amber)] cursor-pointer"
            >
              Look up Goodreads rating →
            </button>
          )}
        </div>
      </section>
    </div>
  );
});

TrackTabPanel.displayName = 'TrackTabPanel';
