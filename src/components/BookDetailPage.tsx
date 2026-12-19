import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  Edit3,
  Image as ImageIcon,
  Layers,
  MoreVertical,
  PauseCircle,
  Search,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Book, BookStatus, Shelf } from '../types/book';
import { compressCoverUrl, compressImage, isHttpsCoverUrl } from '../utils/storage';
import { AI_SERVER_REQUIRED_MESSAGE, apiHeaders, apiUrl, isAiServerUnavailable } from '../utils/apiBase';
import { loadStrictOfflineMode } from '../utils/presetCollections';
import {
  BookCoverCandidate,
  fetchVerifiedBookMetadata,
  isGenericSynopsis,
  searchBookCoverCandidates,
} from '../utils/googleBooks';
import { isBookAssetsAvailable, setBookCover, useBookCover } from '../utils/fileStore';
import {
  applyProgressUndo,
  getBookProgressPercent,
  updateBookProgress,
} from '../utils/bookProgress';
import { triggerCompletionCelebration } from '../utils/completionParticles';
import { openProgressSheet } from '../utils/progressSheetStore';
import { openAddLinkSheet, openEditLinkSheet } from '../utils/linkSheetStore';
import { restoreBookSource, tombstoneBookSource } from '../utils/bookSources';
import { preloadAddBookModal } from '../utils/preloadChunks';
import {
  BOOK_DETAIL_TABS,
  BookDetailTab,
  loadBookDetailSessionTab,
  saveBookDetailSessionTab,
} from '../utils/bookDetailTabSession';
import { coverGradientClasses } from './BookCardGrid';
import { M3ExpressiveLoader } from './M3Shapes';
import { OpenBookMenu } from './OpenBookMenu';
import type { ShowToastFn } from './UpdateProgressSheet';
import { getLiveBookNotes, migrateBookLegacyNotes } from '../utils/bookNotes';
import { TrackTabPanel } from './bookDetail/TrackTabPanel';
import { NotesTabPanel } from './bookDetail/NotesTabPanel';
import { QuotesTabPanel } from './bookDetail/QuotesTabPanel';
import { AboutTabPanel, InfoRowItem } from './bookDetail/AboutTabPanel';

const ExchangeModal = lazy(() =>
  import('./ExchangeModal').then((m) => ({ default: m.ExchangeModal }))
);

export function handleBookDetailPageProgressClick(book: Book): void {
  openProgressSheet(book);
}

export interface BookDetailPageProps {
  book: Book;
  allBooks?: Book[];
  onBack: () => void;
  onUpdateBook: (updated: Book) => void;
  onDeleteBook: (id: string) => void;
  onEditBook?: (book: Book, options?: { focusSection?: 'links' }) => void;
  onSelectRelatedBook?: (book: Book) => void;
  onSelectBook?: (book: Book, options?: { initialTab?: BookDetailTab; initialNoteId?: string }) => void;
  onFilterByAuthor?: (author: string) => void;
  onFilterBySeries?: (series: string) => void;
  onToggleBookInShelf?: (bookId: string, shelfId: string) => void;
  onOpenCuratedList?: (shelfId: string) => void;
  showToast: ShowToastFn;
  shelves?: Shelf[];
  initialTab?: BookDetailTab;
  initialNoteId?: string | null;
  /** When true, render inline as the right-hand pane on wide screens instead of a fullscreen overlay. */
  embedded?: boolean;
}

const STATUS_LABELS: Record<BookStatus, string> = {
  reading: 'Reading Now',
  planned: 'To Read',
  completed: 'Have Read',
  paused: 'On Hold',
  abandoned: 'Dropped',
};

export const BookDetailPage: React.FC<BookDetailPageProps> = ({
  book,
  allBooks = [],
  onBack,
  onUpdateBook,
  onDeleteBook,
  onEditBook,
  onSelectRelatedBook,
  onSelectBook,
  onFilterByAuthor,
  onFilterBySeries,
  onToggleBookInShelf,
  embedded = false,
  onOpenCuratedList,
  showToast,
  shelves = [],
  initialTab,
  initialNoteId = null,
}) => {
  const [activeTab, setActiveTab] = useState<BookDetailTab>(
    () => initialTab ?? loadBookDetailSessionTab()
  );
  const [visitedTabs, setVisitedTabs] = useState<Set<BookDetailTab>>(
    () => new Set<BookDetailTab>(['track', initialTab ?? loadBookDetailSessionTab()])
  );

  // Cover visual state & picker modal
  const { src: coverSrc } = useBookCover(book);
  const [coverBroken, setCoverBroken] = useState(false);
  const [isFetchingQuickCover, setIsFetchingQuickCover] = useState(false);
  const [isCoverPickerOpen, setIsCoverPickerOpen] = useState(false);
  const [coverSearchQuery, setCoverSearchQuery] = useState(book.title);
  const [coverCandidates, setCoverCandidates] = useState<BookCoverCandidate[]>([]);
  const [isSearchingCovers, setIsSearchingCovers] = useState(false);
  const [brokenCandidateIds, setBrokenCandidateIds] = useState<Set<string>>(new Set());

  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [showStickyTitle, setShowStickyTitle] = useState(false);
  const [isBookExportOpen, setIsBookExportOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const autoFetchedBookIdsRef = useRef<Set<string>>(new Set());
  const bookRef = useRef(book);
  bookRef.current = book;

  const handleSelectTab = useCallback((nextTab: BookDetailTab) => {
    setActiveTab(nextTab);
    saveBookDetailSessionTab(nextTab);
    setVisitedTabs((prev) => {
      if (prev.has(nextTab)) return prev;
      const next = new Set(prev);
      next.add(nextTab);
      return next;
    });
  }, []);

  useEffect(() => {
    if (initialTab) {
      handleSelectTab(initialTab);
    } else if (initialNoteId) {
      handleSelectTab('notes');
    }
  }, [initialTab, initialNoteId, handleSelectTab]);

  useEffect(() => {
    setIsConfirmingDelete(false);
    setCoverBroken(false);
    setIsCoverPickerOpen(false);
    setCoverSearchQuery(book.title);
    setCoverCandidates([]);
    setBrokenCandidateIds(new Set());
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [book.id]);

  useEffect(() => {
    setCoverBroken(false);
  }, [coverSrc]);

  // Quietly upgrade generic boilerplate synopses when opening a book
  useEffect(() => {
    if (loadStrictOfflineMode()) return;
    if (!isGenericSynopsis(book.synopsis)) return;
    if (autoFetchedBookIdsRef.current.has(book.id)) return;
    autoFetchedBookIdsRef.current.add(book.id);

    let cancelled = false;
    (async () => {
      try {
        const meta = await fetchVerifiedBookMetadata(book.title, book.author || '', book.isbn);
        if (cancelled) return;
        const updates: Partial<Book> = {};
        if (meta.synopsis && meta.synopsis.length > 40) {
          updates.synopsis = meta.synopsis;
        }
        if (!book.publishedYear && meta.publishedYear) {
          updates.publishedYear = meta.publishedYear;
        }
        if (!book.isbn && meta.isbn) {
          updates.isbn = meta.isbn;
        }
        if (Object.keys(updates).length > 0) {
          onUpdateBook({ ...book, ...updates });
        }
      } catch {
        // Silent fallback
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [book.id]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    if (isMoreMenuOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isMoreMenuOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCoverPickerOpen) {
          setIsCoverPickerOpen(false);
          return;
        }
        if (isMoreMenuOpen) {
          setIsMoreMenuOpen(false);
          return;
        }
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, isCoverPickerOpen, isMoreMenuOpen]);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    setShowStickyTitle(scrollRef.current.scrollTop > 110);
  }, []);

  const percent = getBookProgressPercent(book);
  const isDone = book.status === 'completed';

  const assignedShelves = useMemo(
    () =>
      shelves.filter(
        (s) =>
          !s.deletedAt &&
          !s.purgedAt &&
          !s.rule &&
          !s.isSmart &&
          ((book.shelves || []).includes(s.id) ||
            (Array.isArray(s.items) &&
              s.items.some((it) => !it.deletedAt && !it.purgedAt && it.bookId === book.id)))
      ),
    [shelves, book.shelves, book.id]
  );

  // Single-line header metadata: genre · year · pages · format
  const headerMetaLine = useMemo(() => {
    const parts: string[] = [];
    if (book.genre && book.genre !== 'General' && book.genre !== 'Others') {
      parts.push(book.genre);
    }
    if (book.publishedYear) {
      parts.push(String(book.publishedYear));
    }
    if (book.totalPages > 0) {
      parts.push(`${book.totalPages.toLocaleString()}p`);
    }
    if (book.format) {
      parts.push(book.format.toUpperCase());
    }
    return parts.join(' · ');
  }, [book.genre, book.publishedYear, book.totalPages, book.format]);

  const relatedBooks = useMemo(() => {
    if (!allBooks.length) return { label: '', items: [] as Book[] };
    if (book.series) {
      const sameSeries = allBooks
        .filter((b) => b.id !== book.id && b.series && b.series.toLowerCase() === book.series!.toLowerCase())
        .sort((a, b) => (a.seriesIndex ?? 999) - (b.seriesIndex ?? 999));
      if (sameSeries.length > 0) {
        return { label: `More in ${book.series}`, items: sameSeries.slice(0, 10) };
      }
    }
    if (book.author && book.author.trim().toLowerCase() !== 'unknown author') {
      const sameAuthor = allBooks.filter(
        (b) => b.id !== book.id && b.author && b.author.trim().toLowerCase() === book.author.trim().toLowerCase()
      );
      if (sameAuthor.length > 0) {
        return { label: `More by ${book.author}`, items: sameAuthor.slice(0, 10) };
      }
    }
    return { label: '', items: [] as Book[] };
  }, [allBooks, book.id, book.series, book.author]);

  const infoRows = useMemo<InfoRowItem[]>(() => {
    const rows: InfoRowItem[] = [];
    if (book.series) {
      rows.push({
        label: 'Series',
        value: `${book.series}${book.seriesIndex !== undefined ? ` · #${book.seriesIndex}` : ''}`,
        onClick: onFilterBySeries ? () => onFilterBySeries(book.series!) : undefined,
      });
    }
    if (book.genre && book.genre !== 'General' && book.genre !== 'Others') {
      rows.push({ label: 'Genre', value: book.genre });
    }
    if (book.publishedYear) {
      rows.push({ label: 'Published', value: String(book.publishedYear) });
    }
    if (book.totalPages > 0) {
      rows.push({ label: 'Length', value: `${book.totalPages.toLocaleString()} pages` });
    }
    if (book.format) {
      rows.push({ label: 'Format', value: book.format.toUpperCase() });
    }
    if (assignedShelves.length > 0) {
      rows.push({
        label: 'Collections',
        value: assignedShelves.map((s) => s.name).join(', '),
      });
    }
    if (book.isbn) {
      rows.push({ label: 'ISBN', value: book.isbn });
    }
    if (book.finishDate) {
      rows.push({ label: 'Finished', value: book.finishDate });
    }
    return rows;
  }, [
    book.series,
    book.seriesIndex,
    book.genre,
    book.publishedYear,
    book.totalPages,
    book.format,
    assignedShelves,
    book.isbn,
    book.finishDate,
    onFilterBySeries,
  ]);

  const quotesCount = useMemo(() => {
    const ids = new Set<string>();
    (book.highlights || []).forEach((h) => {
      if (!h.deletedAt) ids.add(h.id);
    });
    (book.quotes || []).forEach((q) => {
      if (!q.deletedAt) ids.add(q.id);
    });
    return ids.size;
  }, [book.highlights, book.quotes]);

  const notesCount = useMemo(
    () => getLiveBookNotes(migrateBookLegacyNotes(book).book.noteItems).length,
    [book]
  );

  const handleNavigateBook = useCallback(
    (targetBook: Book, opts?: { initialTab?: BookDetailTab; initialNoteId?: string }) => {
      if (onSelectBook) {
        onSelectBook(targetBook, opts);
      } else {
        onSelectRelatedBook?.(targetBook);
      }
    },
    [onSelectBook, onSelectRelatedBook]
  );

  // Memoized handlers so React.memo tab panels never re-render when switching tabs
  const handleStatusChange = useCallback(
    (nextStatus: BookStatus) => {
      const current = bookRef.current;
      const resolvedStatus: BookStatus =
        current.status === nextStatus && (nextStatus === 'planned' || nextStatus === 'completed')
          ? 'reading'
          : nextStatus;

      const res = updateBookProgress(current, { status: resolvedStatus });
      if (!res.changed) return;
      onUpdateBook(res.book);
      if (current.status !== 'completed' && res.book.status === 'completed') {
        triggerCompletionCelebration();
      }
      showToast(`Marked as ${STATUS_LABELS[res.book.status]}`, {
        durationMs: 8000,
        actionLabel: 'Undo',
        onAction: () => {
          onUpdateBook(applyProgressUndo(res.book, res.undoSnapshot));
          showToast('Status change undone');
        },
      });
    },
    [onUpdateBook, showToast]
  );

  const handleToggleFavorite = useCallback(() => {
    const current = bookRef.current;
    const nextFav = !current.isFavorite;
    onUpdateBook({ ...current, isFavorite: nextFav });
    showToast(nextFav ? 'Added to Favorites' : 'Removed from Favorites');
  }, [onUpdateBook, showToast]);

  const handleToggleShelf = useCallback(
    (shelfId: string) => {
      const current = bookRef.current;
      const shelfObj = shelves.find((s) => s.id === shelfId);
      const isInShelf =
        (current.shelves || []).includes(shelfId) ||
        Boolean(
          shelfObj &&
            Array.isArray(shelfObj.items) &&
            shelfObj.items.some((it) => !it.deletedAt && !it.purgedAt && it.bookId === current.id)
        );
      if (onToggleBookInShelf) {
        onToggleBookInShelf(current.id, shelfId);
      } else {
        const list = current.shelves || [];
        const next = list.includes(shelfId)
          ? list.filter((s) => s !== shelfId)
          : [...list, shelfId];
        onUpdateBook({ ...current, shelves: next });
      }
      showToast(
        !isInShelf
          ? `Added to "${shelfObj?.name || 'List'}"`
          : `Removed from "${shelfObj?.name || 'List'}"`
      );
    },
    [onToggleBookInShelf, onUpdateBook, shelves, showToast]
  );

  const handleSetRating = useCallback(
    (r: number) => {
      const current = bookRef.current;
      const res = updateBookProgress(current, { rating: r });
      if (!res.changed) return;
      onUpdateBook(res.book);
      showToast(res.book.rating === 0 ? 'Rating cleared' : `Rated ${res.book.rating.toFixed(1)} ★`, {
        durationMs: 8000,
        actionLabel: 'Undo',
        onAction: () => {
          onUpdateBook(applyProgressUndo(res.book, res.undoSnapshot));
          showToast('Rating change undone');
        },
      });
    },
    [onUpdateBook, showToast]
  );

  const handleLookupRating = useCallback(async () => {
    const current = bookRef.current;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    showToast('Looking up community rating...');
    try {
      const res = await fetch(apiUrl('/api/gemini/lookup-rating'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title: current.title, author: current.author }),
      });
      if (!res.ok) throw new Error('Rating lookup failed');
      const data = await res.json();
      if (data.rating) {
        onUpdateBook({
          ...current,
          globalRating: data.rating,
          ratingsCount: data.count,
          ratingSource: data.source || 'Goodreads',
        });
        showToast(`Found rating: ${data.rating} ★`);
      } else {
        showToast('Rating not found');
      }
    } catch {
      showToast('Lookup unavailable');
    }
  }, [onUpdateBook, showToast]);

  const handleAddLinkAction = useCallback(() => {
    openAddLinkSheet(bookRef.current);
  }, []);

  const handleEditLinkAction = useCallback((source: { id: string; title: string; url: string }) => {
    openEditLinkSheet(bookRef.current, source);
  }, []);

  const handleDeleteLinkAction = useCallback(
    (sourceId: string, sourceUrl: string) => {
      const res = tombstoneBookSource(bookRef.current, sourceId, sourceUrl);
      if (!res) return;
      const deletedId = res.deletedSource.id;
      onUpdateBook(res.book);
      showToast('Link removed', {
        durationMs: 6000,
        actionLabel: 'Undo',
        onAction: () => {
          const restored = restoreBookSource(bookRef.current, deletedId);
          onUpdateBook(restored);
          showToast('Link restored');
        },
      });
    },
    [onUpdateBook, showToast]
  );

  const handleToggleDetailsExpanded = useCallback(() => {
    setIsDetailsExpanded((v) => !v);
  }, []);

  const handleEditPencilClick = useCallback(() => {
    if (onEditBook) {
      void preloadAddBookModal();
      onEditBook(bookRef.current);
      return;
    }
    handleSelectTab('about');
    setIsDetailsExpanded((v) => !v);
  }, [onEditBook, handleSelectTab]);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsMoreMenuOpen(false);
    setIsCoverPickerOpen(false);
    try {
      showToast('Compressing cover...');
      const dataUrl = await compressImage(file);
      if (isBookAssetsAvailable()) {
        await setBookCover(book.id, dataUrl);
        onUpdateBook({ ...book, coverUrl: null, hasLocalCover: true, coverSource: 'manual' });
      } else {
        onUpdateBook({ ...book, coverUrl: dataUrl, coverSource: 'manual' });
      }
      setCoverBroken(false);
      showToast('Custom cover saved');
    } catch {
      showToast('Failed to process image');
    }
  };

  const runCoverCandidateSearch = async (queryTitle: string, queryAuthor: string) => {
    setIsSearchingCovers(true);
    setBrokenCandidateIds(new Set());
    try {
      const results = await searchBookCoverCandidates(queryTitle, queryAuthor, book.isbn, 9);
      setCoverCandidates(results);
    } catch {
      setCoverCandidates([]);
    } finally {
      setIsSearchingCovers(false);
    }
  };

  const handleOpenCoverPicker = () => {
    setIsMoreMenuOpen(false);
    setCoverSearchQuery(book.title);
    setIsCoverPickerOpen(true);
    void runCoverCandidateSearch(book.title, book.author || '');
  };

  const handleQuickFetchCover = async () => {
    if (isFetchingQuickCover) return;
    setIsFetchingQuickCover(true);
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
        setCoverBroken(false);
        showToast('Cover fetched');
      } else {
        handleOpenCoverPicker();
      }
    } catch {
      showToast('Could not fetch cover');
    } finally {
      setIsFetchingQuickCover(false);
    }
  };

  const handleSelectCandidateCover = (candidate: BookCoverCandidate) => {
    const updates: Partial<Book> = {
      coverUrl: candidate.url,
      coverSource: 'online',
    };
    if (isGenericSynopsis(book.synopsis) && candidate.description && candidate.description.length > 50) {
      updates.synopsis = candidate.description;
    }
    if (!book.publishedYear && candidate.publishedYear) {
      updates.publishedYear = candidate.publishedYear;
    }
    onUpdateBook({ ...book, ...updates });
    setCoverBroken(false);
    setIsCoverPickerOpen(false);
    showToast(`Applied ${candidate.source} cover`);
  };

  const handleDownloadBookFile = () => {
    setIsMoreMenuOpen(false);
    const meta = JSON.stringify(book, null, 2);
    const blob = new Blob([meta], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${book.title}_metadata.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Exported book metadata');
  };

  const showCoverImage = Boolean(coverSrc && !coverBroken);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      data-book-detail-embedded={embedded ? 'true' : 'false'}
      className={
        embedded
          ? 'relative h-full w-full min-w-0 bg-[var(--bg)] border-l border-[var(--border)] flex flex-col overflow-y-auto overscroll-contain'
          : 'fixed inset-0 z-50 bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain m3-animate-in'
      }
    >
      {/* Top Action Bar */}
      <header className="sticky top-0 z-40 min-h-[var(--header-h,48px)] pt-[env(safe-area-inset-top,0px)] pl-[max(0.5rem,env(safe-area-inset-left,0px))] pr-[max(0.5rem,env(safe-area-inset-right,0px))] bg-[var(--bg)] border-b border-[var(--border)]/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={embedded ? 'Close detail pane' : 'Go Back'}
            title={embedded ? 'Close detail pane' : 'Go Back'}
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0"
          >
            {embedded ? (
              <X className="w-4 h-4 stroke-[2.25]" />
            ) : (
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            )}
          </button>

          <div
            className={`min-w-0 transition-[opacity,transform] duration-200 ${
              showStickyTitle ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 pointer-events-none'
            }`}
          >
            <div className="font-serif-title font-bold text-sm text-[var(--text)] truncate">
              {book.title}
            </div>
            {book.author && (
              <div className="text-[11px] text-[var(--text3)] truncate">{book.author}</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 relative shrink-0" ref={moreMenuRef}>
          <OpenBookMenu
            book={book}
            onAddLink={handleAddLinkAction}
            showToast={showToast}
            variant="compact"
          />

          <button
            type="button"
            onClick={handleEditPencilClick}
            aria-label="Edit Book"
            title="Edit book"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <Edit3 className="w-[17px] h-[17px]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setIsMoreMenuOpen((v) => !v);
              setIsConfirmingDelete(false);
            }}
            aria-label="More Book Actions"
            title="More options"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>

          {isMoreMenuOpen && (
            <div className="m3-animate-in absolute right-0 top-11 w-56 rounded-2xl bg-[var(--surface2)] border border-[var(--border2)] shadow-2xl p-1.5 z-50 text-xs">
              <button
                type="button"
                onClick={handleOpenCoverPicker}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <Sparkles className="w-4 h-4 text-[var(--amber)]" />
                <span>Choose Verified Cover</span>
              </button>

              <label className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer">
                <ImageIcon className="w-4 h-4 text-[var(--text3)]" />
                <span>Upload Custom Cover</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
              </label>

              <button
                type="button"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  handleStatusChange(book.status === 'paused' ? 'reading' : 'paused');
                }}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <PauseCircle className="w-4 h-4 text-[var(--text3)]" />
                <span>{book.status === 'paused' ? 'Resume Reading' : 'Put On Hold'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  setIsBookExportOpen(true);
                }}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <Share2 className="w-4 h-4 text-[var(--amber)]" />
                <span>Export &amp; Share Notes</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadBookFile}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface3)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <Download className="w-4 h-4 text-[var(--text3)]" />
                <span>Export Metadata JSON</span>
              </button>

              <div className="my-1 border-t border-[var(--border)]" />

              {isConfirmingDelete ? (
                <div className="px-3 py-2 space-y-2">
                  <p className="text-[11px] text-rose-400 font-semibold">Move book to 30-day Bin?</p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDeleteBook(book.id)}
                      className="flex-1 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      Move to Bin
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsConfirmingDelete(false)}
                      className="px-3 py-1.5 rounded-lg bg-[var(--surface)] text-[var(--text2)] font-semibold text-[11px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(true)}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-rose-500/10 text-rose-400 flex items-center gap-2.5 cursor-pointer text-left"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Move to Bin</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content Container */}
      <div className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pb-20">
        {/* B1. Compact Header: small cover left; title, author, one metadata line right */}
        <section
          aria-label="Book overview"
          className="pt-4 pb-4 flex items-start gap-4"
        >
          <button
            type="button"
            onClick={showCoverImage ? handleOpenCoverPicker : handleQuickFetchCover}
            disabled={isFetchingQuickCover}
            title={showCoverImage ? 'Change cover' : 'Fetch cover'}
            className="ehsaan-poster relative w-[74px] sm:w-[88px] aspect-[5/7] rounded-xl overflow-hidden bg-[var(--surface2)] shrink-0 cursor-pointer text-left"
          >
            {showCoverImage ? (
              <img
                src={coverSrc!}
                alt={book.title}
                referrerPolicy="no-referrer"
                onError={() => setCoverBroken(true)}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth < 40 || img.naturalHeight < 50) {
                    setCoverBroken(true);
                  }
                }}
                className="w-full h-full object-cover object-center"
              />
            ) : (
              <div
                className={`w-full h-full ${coverGradientClasses[0]} p-2 flex flex-col justify-between text-white`}
              >
                <BookOpen className="w-3.5 h-3.5 opacity-75" />
                <span className="font-serif-title font-bold text-[10px] leading-tight line-clamp-3">
                  {book.title}
                </span>
              </div>
            )}

            {percent > 0 && (
              <div className="absolute bottom-0 inset-x-0 h-[3px] bg-black/50">
                <div
                  className={`stitch-progress-fill h-full w-full ${
                    isDone ? 'bg-[var(--amber)]' : 'bg-[var(--sage)]'
                  }`}
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, percent / 100))})` }}
                />
              </div>
            )}
          </button>

          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
            {book.series && (
              <button
                type="button"
                onClick={() => onFilterBySeries?.(book.series!)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--amber)] hover:underline cursor-pointer max-w-full truncate"
              >
                <Layers className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {book.series}
                  {book.seriesIndex !== undefined ? ` · #${book.seriesIndex}` : ''}
                </span>
              </button>
            )}

            <h1 className="font-serif-title text-xl sm:text-2xl font-bold text-[var(--text)] leading-snug line-clamp-2">
              {book.title}
            </h1>

            <div>
              {book.author && onFilterByAuthor ? (
                <button
                  type="button"
                  onClick={() => onFilterByAuthor(book.author)}
                  className="text-sm font-medium text-[var(--text2)] hover:text-[var(--amber)] truncate max-w-full cursor-pointer text-left"
                >
                  {book.author}
                </button>
              ) : (
                <span className="text-sm font-medium text-[var(--text2)] truncate block">
                  {book.author || 'Unknown Author'}
                </span>
              )}
            </div>

            {headerMetaLine && (
              <p className="text-xs text-[var(--text3)] truncate pt-0.5">{headerMetaLine}</p>
            )}
          </div>
        </section>

        {/* B2. Sticky Segmented Tabs: Track | Notes | Quotes | About */}
        <div className="sticky top-14 z-30 bg-[var(--bg)] py-2">
          <div
            role="tablist"
            aria-label="Book detail sections"
            className="stitch-tabs p-1 grid grid-cols-4 gap-1"
          >
            {BOOK_DETAIL_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`book-tab-${tab.id}`}
                  aria-selected={isSelected}
                  aria-controls={`book-panel-${tab.id}`}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`stitch-tab py-2 px-2 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                    isSelected
                      ? 'stitch-tab-active'
                      : 'text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'notes' && notesCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums opacity-75">
                      {notesCount}
                    </span>
                  )}
                  {tab.id === 'quotes' && quotesCount > 0 && (
                    <span className="text-[10px] font-mono tabular-nums opacity-75">
                      {quotesCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* All 4 tab panels remain mounted (hidden via `hidden` + content-visibility) */}
        <div className="pt-4">
          <section
            id="book-panel-track"
            role="tabpanel"
            aria-labelledby="book-tab-track"
            data-tab-panel="track"
            hidden={activeTab !== 'track'}
            className="book-tab-panel"
          >
            {visitedTabs.has('track') && (
              <TrackTabPanel
                book={book}
                shelves={shelves}
                onStatusChange={handleStatusChange}
                onToggleFavorite={handleToggleFavorite}
                onToggleShelf={handleToggleShelf}
                onOpenCuratedList={onOpenCuratedList}
                onOpenProgress={handleBookDetailPageProgressClick}
                onAddLink={handleAddLinkAction}
                onEditLink={handleEditLinkAction}
                onDeleteLink={handleDeleteLinkAction}
                onSetRating={handleSetRating}
                onLookupRating={handleLookupRating}
                showToast={showToast}
              />
            )}
          </section>

          <section
            id="book-panel-notes"
            role="tabpanel"
            aria-labelledby="book-tab-notes"
            data-tab-panel="notes"
            hidden={activeTab !== 'notes'}
            className="book-tab-panel"
          >
            {visitedTabs.has('notes') && (
              <NotesTabPanel
                book={book}
                allBooks={allBooks}
                initialNoteId={initialNoteId}
                onUpdateBook={onUpdateBook}
                onSelectBook={handleNavigateBook}
                showToast={showToast}
              />
            )}
          </section>

          <section
            id="book-panel-quotes"
            role="tabpanel"
            aria-labelledby="book-tab-quotes"
            data-tab-panel="quotes"
            hidden={activeTab !== 'quotes'}
            className="book-tab-panel"
          >
            {visitedTabs.has('quotes') && (
              <QuotesTabPanel
                book={book}
                onUpdateBook={onUpdateBook}
                showToast={showToast}
              />
            )}
          </section>

          <section
            id="book-panel-about"
            role="tabpanel"
            aria-labelledby="book-tab-about"
            data-tab-panel="about"
            hidden={activeTab !== 'about'}
            className="book-tab-panel"
          >
            {visitedTabs.has('about') && (
              <AboutTabPanel
                book={book}
                infoRows={infoRows}
                relatedBooks={relatedBooks}
                isDetailsExpanded={isDetailsExpanded}
                onToggleDetailsExpanded={handleToggleDetailsExpanded}
                onUpdateBook={onUpdateBook}
                onSelectRelatedBook={onSelectRelatedBook}
                showToast={showToast}
              />
            )}
          </section>
        </div>
      </div>

      {/* Visual Verified Book Cover Picker Modal (no backdrop-filter) */}
      {isCoverPickerOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setIsCoverPickerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="m3-animate-in w-full max-w-2xl max-h-[86vh] rounded-[24px] bg-[var(--surface)] border border-[var(--border2)] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 sm:px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <div>
                <h3 className="font-serif-title text-lg font-bold text-[var(--text)]">
                  Choose Book Cover
                </h3>
                <p className="text-xs text-[var(--text3)]">
                  Title-verified editions from Apple Books, Google Books &amp; OpenLibrary
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCoverPickerOpen(false)}
                aria-label="Close cover picker"
                className="w-9 h-9 rounded-full hover:bg-[var(--surface2)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 sm:px-6 py-3.5 border-b border-[var(--border)]/60 flex flex-col sm:flex-row gap-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCoverCandidateSearch(coverSearchQuery.trim() || book.title, book.author || '');
                }}
                className="flex-1 flex items-center gap-2"
              >
                <div className="flex-1 flex items-center gap-2 bg-[var(--bg)]/70 border border-[var(--border)] focus-within:border-[var(--amber)] rounded-xl px-3.5 h-10">
                  <Search className="w-4 h-4 text-[var(--text3)] shrink-0" />
                  <input
                    type="text"
                    value={coverSearchQuery}
                    onChange={(e) => setCoverSearchQuery(e.target.value)}
                    placeholder="Search title for exact cover..."
                    className="flex-1 bg-transparent text-xs sm:text-sm text-[var(--text)] outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSearchingCovers}
                  className="stitch-btn-primary h-10 px-4 text-xs font-extrabold cursor-pointer shrink-0"
                >
                  Search
                </button>
              </form>

              <label className="stitch-chip h-10 px-4 text-xs font-semibold text-[var(--text)] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                <ImageIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>Upload Image</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
              </label>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {isSearchingCovers ? (
                <div className="py-14 flex flex-col items-center justify-center gap-3 text-xs text-[var(--text3)]">
                  <M3ExpressiveLoader size="md" className="text-[var(--amber)]" />
                  <span>Finding verified high-resolution covers…</span>
                </div>
              ) : coverCandidates.filter((c) => !brokenCandidateIds.has(c.id)).length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-medium text-[var(--text2)]">
                    No matching editions found for “{coverSearchQuery}”
                  </p>
                  <p className="text-xs text-[var(--text3)]">
                    Try shortening the title in the search box above or upload your own cover image.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {coverCandidates
                    .filter((c) => !brokenCandidateIds.has(c.id))
                    .map((candidate) => {
                      const isCurrent = book.coverUrl === candidate.url;
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() => handleSelectCandidateCover(candidate)}
                          className={`group text-left flex flex-col rounded-2xl p-2 border cursor-pointer ${
                            isCurrent
                              ? 'border-[var(--amber)] bg-[var(--amber)]/10'
                              : 'border-[var(--border)] bg-[var(--bg)]/45 hover:border-[var(--amber)]/60'
                          }`}
                        >
                          <div className="relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-[var(--surface2)]">
                            <img
                              src={candidate.url}
                              alt={candidate.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenCandidateIds((prev) => new Set(prev).add(candidate.id))
                              }
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                if (img.naturalWidth < 40 || img.naturalHeight < 50) {
                                  setBrokenCandidateIds((prev) => new Set(prev).add(candidate.id));
                                }
                              }}
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                            />
                            {isCurrent && (
                              <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] flex items-center justify-center">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </span>
                            )}
                          </div>
                          <div className="pt-2 px-0.5 space-y-0.5">
                            <div className="text-xs font-semibold text-[var(--text)] line-clamp-1">
                              {candidate.title}
                            </div>
                            <div className="text-[10px] text-[var(--text3)] truncate">
                              {candidate.source}
                              {candidate.publishedYear ? ` · ${candidate.publishedYear}` : ''}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {isBookExportOpen && (
        <Suspense fallback={null}>
          <ExchangeModal
            isOpen={isBookExportOpen}
            onClose={() => setIsBookExportOpen(false)}
            title={`Export & Share · ${book.title}`}
            books={allBooks.length > 0 ? allBooks : [book]}
            shelves={shelves}
            scope={{ kind: 'book', bookId: book.id }}
            allowImport={false}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
};
