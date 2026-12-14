import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Image as ImageIcon,
  Trash2,
  Save,
  Star,
  Quote as QuoteIcon,
  ExternalLink,
  BookMarked,
  Download,
  Send,
  Heart,
  MoreVertical,
  ChevronDown,
  ChevronUp,
  Bookmark,
  CheckCircle2,
  PauseCircle,
  Plus,
  Minus,
  Edit3,
  FileUp,
  Sparkles,
  Check,
  Layers,
  User,
  Search,
  X,
  RefreshCw,
  FileText,
  Copy,
  Maximize2,
  Minimize2,
  MessageSquarePlus,
} from 'lucide-react';
import { Book, BookStatus, HighlightColor, Quote, Shelf } from '../types/book';
import { compressImage, compressCoverUrl, isHttpsCoverUrl, uid } from '../utils/storage';
import { AI_SERVER_REQUIRED_MESSAGE, apiUrl, isAiServerUnavailable } from '../utils/apiBase';
import { loadStrictOfflineMode } from '../utils/presetCollections';
import {
  BookCoverCandidate,
  fetchVerifiedBookMetadata,
  isGenericSynopsis,
  searchBookCoverCandidates,
} from '../utils/googleBooks';
import {
  saveBookFile,
  extractTextFromPdf,
  useBookCover,
  setBookCover,
  setBookText,
  isBookAssetsAvailable,
} from '../utils/fileStore';
import { GLOBAL_GENRES } from '../utils/genres';
import { BookCardGrid, coverGradientClasses } from './BookCardGrid';
import { M3ExpressiveLoader } from './M3Shapes';

interface BookDetailPageProps {
  book: Book;
  allBooks?: Book[];
  onBack: () => void;
  onUpdateBook: (updated: Book) => void;
  onDeleteBook: (id: string) => void;
  onOpenReader: () => void;
  onSelectRelatedBook?: (book: Book) => void;
  onFilterByAuthor?: (author: string) => void;
  onFilterBySeries?: (series: string) => void;
  showToast: (msg: string) => void;
  shelves?: Shelf[];
}

const HIGHLIGHT_DOTS: Record<HighlightColor, { label: string; dot: string }> = {
  yellow: { label: 'Key Idea', dot: 'bg-amber-400' },
  green: { label: 'Definition', dot: 'bg-emerald-400' },
  pink: { label: 'Favorite', dot: 'bg-rose-400' },
  blue: { label: 'Action', dot: 'bg-sky-400' },
  purple: { label: 'Reflection', dot: 'bg-purple-400' },
};

const STATUS_LABELS: Record<BookStatus, string> = {
  reading: 'Reading Now',
  planned: 'To Read',
  completed: 'Have Read',
  paused: 'On Hold',
  abandoned: 'Dropped',
};

const QUICK_PAGE_STEPS = [1, 5, 10, 25];

export const BookDetailPage: React.FC<BookDetailPageProps> = ({
  book,
  allBooks = [],
  onBack,
  onUpdateBook,
  onDeleteBook,
  onOpenReader,
  onSelectRelatedBook,
  onFilterByAuthor,
  onFilterBySeries,
  showToast,
  shelves = [],
}) => {
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);
  const [isEditingSynopsis, setIsEditingSynopsis] = useState(false);
  const [synopsisDraft, setSynopsisDraft] = useState(book.synopsis || '');
  const [isFetchingSynopsis, setIsFetchingSynopsis] = useState(false);

  // Precision progress controls
  const [pagesRead, setPagesRead] = useState(book.pagesRead || 0);
  const [totalPages, setTotalPages] = useState(book.totalPages || 0);
  const [progressMode, setProgressMode] = useState<'pages' | 'percent'>('pages');
  const [pageInputDraft, setPageInputDraft] = useState(String(book.pagesRead || 0));
  const [customDeltaDraft, setCustomDeltaDraft] = useState('');
  const [isEditingTotalPages, setIsEditingTotalPages] = useState(false);
  const [totalPagesDraft, setTotalPagesDraft] = useState(String(book.totalPages || 0));

  // Cover visual state & picker modal
  const { src: coverSrc, isMissingLocalCover } = useBookCover(book);
  const [coverBroken, setCoverBroken] = useState(false);
  const [isFetchingQuickCover, setIsFetchingQuickCover] = useState(false);
  const [isCoverPickerOpen, setIsCoverPickerOpen] = useState(false);
  const [coverSearchQuery, setCoverSearchQuery] = useState(book.title);
  const [coverCandidates, setCoverCandidates] = useState<BookCoverCandidate[]>([]);
  const [isSearchingCovers, setIsSearchingCovers] = useState(false);
  const [brokenCandidateIds, setBrokenCandidateIds] = useState<Set<string>>(new Set());

  const [notes, setNotes] = useState(book.notes || '');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [isNotesExpandedView, setIsNotesExpandedView] = useState(false);
  const [isNotesFocusSize, setIsNotesFocusSize] = useState(false);
  const [isDraftingNotesAi, setIsDraftingNotesAi] = useState(false);

  const [isShelvesOpen, setIsShelvesOpen] = useState(false);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [showStickyTitle, setShowStickyTitle] = useState(false);

  // Quote & reflection composer + inline quote note editor
  const [isAddingQuote, setIsAddingQuote] = useState(false);
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuoteNote, setNewQuoteNote] = useState('');
  const [newQuotePage, setNewQuotePage] = useState<string>(book.pagesRead ? String(book.pagesRead) : '');
  const [newQuoteColor, setNewQuoteColor] = useState<HighlightColor>('yellow');
  const [quoteFilterColor, setQuoteFilterColor] = useState<HighlightColor | 'all'>('all');
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [editingQuoteTextDraft, setEditingQuoteTextDraft] = useState('');
  const [editingQuoteNoteDraft, setEditingQuoteNoteDraft] = useState('');
  const [editingQuotePageDraft, setEditingQuotePageDraft] = useState('');
  const [expandedQuoteIds, setExpandedQuoteIds] = useState<Set<string>>(new Set());

  // Reading companion
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiHistory, setAiHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [isAiLoading, setIsAiLoading] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const notesSectionRef = useRef<HTMLElement>(null);
  const quotesSectionRef = useRef<HTMLElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const autoFetchedBookIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setPagesRead(book.pagesRead || 0);
    setTotalPages(book.totalPages || 0);
    setPageInputDraft(String(book.pagesRead || 0));
    setTotalPagesDraft(String(book.totalPages || 0));
    setNotes(book.notes || '');
    setSynopsisDraft(book.synopsis || '');
    setIsSynopsisExpanded(false);
    setIsEditingSynopsis(false);
    setIsShelvesOpen(false);
    setIsConfirmingDelete(false);
    setCoverBroken(false);
    setIsCoverPickerOpen(false);
    setCoverSearchQuery(book.title);
    setCoverCandidates([]);
    setBrokenCandidateIds(new Set());
    setIsEditingTotalPages(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [book.id]);

  useEffect(() => {
    setPagesRead(book.pagesRead || 0);
    setTotalPages(book.totalPages || 0);
    setNotes(book.notes || '');
    if (progressMode === 'pages') {
      setPageInputDraft(String(book.pagesRead || 0));
    } else {
      const pct =
        book.totalPages > 0
          ? Math.min(100, Math.round(((book.pagesRead || 0) / book.totalPages) * 100))
          : 0;
      setPageInputDraft(String(pct));
    }
  }, [book.pagesRead, book.totalPages, book.notes, progressMode]);

  useEffect(() => {
    setCoverBroken(false);
  }, [coverSrc]);

  // Quietly upgrade generic Notion boilerplate synopses when opening a book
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

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isCoverPickerOpen) {
          setIsCoverPickerOpen(false);
          return;
        }
        if (!isEditingSynopsis && !isAddingQuote) {
          onBack();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, isEditingSynopsis, isAddingQuote, isCoverPickerOpen]);

  const handleScroll = () => {
    if (!scrollRef.current) return;
    setShowStickyTitle(scrollRef.current.scrollTop > 180);
  };

  const percent =
    totalPages > 0 ? Math.min(100, Math.round((pagesRead / totalPages) * 100)) : 0;
  const pagesRemaining = totalPages > 0 ? Math.max(0, totalPages - pagesRead) : null;
  const isDone = book.status === 'completed';
  const assignedShelves = shelves.filter((s) => !s.deletedAt && !s.rule && (book.shelves || []).includes(s.id));
  const customShelves = shelves.filter((s) => !s.deletedAt && !s.rule && !s.isSmart);

  // Deduplicated quotes & highlights (including long per-quote notes/reflections)
  const combinedEntries = useMemo(() => {
    const seen = new Set<string>();
    const quoteNoteMap = new Map<string, string>();
    (book.quotes || []).forEach((q) => {
      if (!q.deletedAt && q.note) quoteNoteMap.set(q.id, q.note);
    });

    const list: Array<{
      id: string;
      text: string;
      note?: string;
      page?: number | string;
      color?: HighlightColor;
      createdAt: number;
    }> = [];
    (book.highlights || []).forEach((h) => {
      if (h.deletedAt) return;
      seen.add(h.id);
      list.push({
        id: h.id,
        text: h.text,
        note: h.note || quoteNoteMap.get(h.id),
        page: h.page,
        color: h.color,
        createdAt: h.createdAt,
      });
    });
    (book.quotes || []).forEach((q) => {
      if (q.deletedAt) return;
      if (!seen.has(q.id)) {
        list.push({
          id: q.id,
          text: q.text,
          note: q.note,
          page: q.page,
          color: 'yellow',
          createdAt: q.createdAt,
        });
      }
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [book.highlights, book.quotes]);

  const filteredQuoteEntries = useMemo(() => {
    if (quoteFilterColor === 'all') return combinedEntries;
    return combinedEntries.filter((e) => (e.color || 'yellow') === quoteFilterColor);
  }, [combinedEntries, quoteFilterColor]);

  // Related books by same series or author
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

  // Quiet unboxed subtitle meta — strictly omits empty/placeholder fields
  const primaryMetaParts = useMemo(() => {
    const parts: string[] = [];
    if (book.genre && book.genre !== 'General' && book.genre !== 'Others') {
      parts.push(book.genre);
    }
    if (book.publishedYear) {
      parts.push(String(book.publishedYear));
    }
    if (book.totalPages > 0) {
      parts.push(`${book.totalPages.toLocaleString()} pages`);
    }
    if (book.format && book.format !== 'paperback') {
      parts.push(book.format.toUpperCase());
    }
    return parts;
  }, [book.format, book.totalPages, book.publishedYear, book.genre]);

  // Clean "Edition & Details" rows — strictly populated values only
  const infoRows = useMemo(() => {
    const rows: Array<{ label: string; value: string; onClick?: () => void }> = [];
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
    if (book.fileName) {
      rows.push({ label: 'Attached File', value: book.fileName });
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
    book.fileName,
    book.isbn,
    book.finishDate,
    onFilterBySeries,
  ]);

  const handleFieldChange = (field: keyof Book, value: any) => {
    onUpdateBook({ ...book, [field]: value });
  };

  const commitPagesProgress = (nextPagesRaw: number, nextTotalRaw?: number) => {
    const resolvedTotal = nextTotalRaw !== undefined ? Math.max(0, nextTotalRaw) : totalPages;
    const clampedPages = Math.max(
      0,
      resolvedTotal > 0 ? Math.min(resolvedTotal, Math.round(nextPagesRaw)) : Math.round(nextPagesRaw)
    );
    setPagesRead(clampedPages);
    if (nextTotalRaw !== undefined) {
      setTotalPages(resolvedTotal);
    }

    let nextStatus = book.status;
    if (resolvedTotal > 0 && clampedPages >= resolvedTotal) {
      nextStatus = 'completed';
    } else if (clampedPages > 0 && (book.status === 'planned' || book.status === 'completed')) {
      nextStatus = 'reading';
    }

    onUpdateBook({
      ...book,
      pagesRead: clampedPages,
      totalPages: resolvedTotal,
      status: nextStatus,
      finishDate:
        nextStatus === 'completed' && !book.finishDate
          ? new Date().toISOString().split('T')[0]
          : book.finishDate,
    });
  };

  const handleQuickPagesDelta = (delta: number) => {
    if (delta === 0) return;
    commitPagesProgress(pagesRead + delta);
  };

  const handleCommitExactDraft = () => {
    const parsed = parseFloat(pageInputDraft);
    if (isNaN(parsed)) {
      setPageInputDraft(
        progressMode === 'pages' ? String(pagesRead) : String(percent)
      );
      return;
    }
    if (progressMode === 'pages') {
      commitPagesProgress(parsed);
    } else {
      const clampedPct = Math.max(0, Math.min(100, parsed));
      const baseTotal = totalPages > 0 ? totalPages : 100;
      const computedPages = Math.round((clampedPct / 100) * baseTotal);
      commitPagesProgress(computedPages, totalPages > 0 ? totalPages : baseTotal);
    }
  };

  const handleApplyCustomDelta = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseInt(customDeltaDraft.trim(), 10);
    if (isNaN(val) || val === 0) return;
    commitPagesProgress(pagesRead + val);
    setCustomDeltaDraft('');
    showToast(val > 0 ? `Added ${val} ${val === 1 ? 'page' : 'pages'}` : `Subtracted ${Math.abs(val)} pages`);
  };

  const handleSaveTotalPages = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(totalPagesDraft, 10);
    if (!isNaN(parsed) && parsed > 0) {
      commitPagesProgress(Math.min(pagesRead, parsed), parsed);
      showToast(`Total pages set to ${parsed}`);
    }
    setIsEditingTotalPages(false);
  };

  const handleStatusChange = (nextStatus: BookStatus) => {
    const resolvedStatus =
      book.status === nextStatus && (nextStatus === 'planned' || nextStatus === 'completed')
        ? 'reading'
        : nextStatus;

    const nextPages =
      resolvedStatus === 'completed' && book.totalPages > 0 ? book.totalPages : book.pagesRead;
    const finishDate =
      resolvedStatus === 'completed' && !book.finishDate
        ? new Date().toISOString().split('T')[0]
        : book.finishDate;

    onUpdateBook({
      ...book,
      status: resolvedStatus,
      pagesRead: nextPages,
      finishDate,
    });
    showToast(`Marked as ${STATUS_LABELS[resolvedStatus]}`);
  };

  const handleToggleFavorite = () => {
    const nextFav = !book.isFavorite;
    onUpdateBook({ ...book, isFavorite: nextFav });
    showToast(nextFav ? 'Added to Favorites' : 'Removed from Favorites');
  };

  const handleSetRating = (r: number) => {
    const clamped = Math.max(0, Math.min(5, Math.round(r * 2) / 2));
    onUpdateBook({ ...book, rating: clamped });
    showToast(clamped === 0 ? 'Rating cleared' : `Rated ${clamped.toFixed(1)} ★`);
  };

  const handleSaveSynopsis = () => {
    onUpdateBook({ ...book, synopsis: synopsisDraft.trim() || undefined });
    setIsEditingSynopsis(false);
    showToast('Description saved');
  };

  const handleFetchSynopsis = async () => {
    if (isFetchingSynopsis) return;
    setIsFetchingSynopsis(true);
    try {
      const meta = await fetchVerifiedBookMetadata(book.title, book.author || '', book.isbn);
      if (meta.synopsis && meta.synopsis.length > 30) {
        onUpdateBook({
          ...book,
          synopsis: meta.synopsis,
          publishedYear: book.publishedYear || meta.publishedYear || undefined,
          isbn: book.isbn || meta.isbn || undefined,
        });
        setSynopsisDraft(meta.synopsis);
        showToast(`Description updated from ${meta.source || 'online catalog'}`);
      } else {
        showToast('No verified description found online');
      }
    } catch {
      showToast('Could not fetch description right now');
    } finally {
      setIsFetchingSynopsis(false);
    }
  };

  const isBoilerplateNotes = (raw?: string | null) => {
    if (!raw || !raw.trim()) return true;
    const trimmed = raw.trim();
    if (trimmed === 'Imported from Notion Library' || trimmed === 'Imported from Notion') return true;
    if (trimmed.includes('Summary of Notion reading notes and highlights.')) return true;
    return false;
  };

  const hasCustomNotes = !isBoilerplateNotes(notes);
  const cleanNotesText = hasCustomNotes ? notes.trim() : '';
  const notesWordCount = useMemo(() => {
    if (!cleanNotesText) return 0;
    return cleanNotesText.split(/\s+/).filter(Boolean).length;
  }, [cleanNotesText]);

  const handleSaveNotes = () => {
    const trimmed = notes.trim();
    onUpdateBook({ ...book, notes: trimmed });
    setNotes(trimmed);
    setIsEditingNotes(false);
    showToast('Reading notes & summary saved');
  };

  const handleAppendNoteTemplate = (heading: string, starter: string) => {
    const base = isBoilerplateNotes(notes) ? '' : notes.trim();
    const block = `${heading}\n${starter}`;
    const next = base ? `${base}\n\n${block}` : block;
    setNotes(next);
    setIsEditingNotes(true);
  };

  const handleDraftNotesWithAi = async () => {
    if (isDraftingNotesAi) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsDraftingNotesAi(true);
    showToast('Drafting structured summary & takeaways into your notes...');
    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: 'Comprehensive Summary, Core Themes & Actionable Takeaways',
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: hasCustomNotes ? notes : '',
        }),
      });
      if (!res.ok) throw new Error('Draft failed');
      const data = await res.json();
      if (data.text) {
        const base = hasCustomNotes ? notes.trim() : '';
        const next = base ? `${base}\n\n## Book Summary & Takeaways\n${data.text.trim()}` : data.text.trim();
        setNotes(next);
        onUpdateBook({ ...book, notes: next });
        setIsEditingNotes(false);
        showToast('Summary added to Reading Notes');
      }
    } catch {
      // Fallback: open editor with structured template if offline or API unavailable
      handleAppendNoteTemplate(
        '## Book Summary & Key Takeaways',
        '• Core Thesis:\n• Key Mental Models:\n• Practical Takeaways:'
      );
      showToast('Opened structured summary template');
    } finally {
      setIsDraftingNotesAi(false);
    }
  };

  const handleCopyNotes = async () => {
    if (!cleanNotesText) return;
    try {
      await navigator.clipboard.writeText(`# ${book.title} — Reading Notes\n\n${cleanNotesText}`);
      showToast('Reading notes copied to clipboard');
    } catch {
      showToast('Could not copy notes');
    }
  };

  const handleToggleShelf = (shelfId: string) => {
    const current = book.shelves || [];
    const next = current.includes(shelfId)
      ? current.filter((s) => s !== shelfId)
      : [...current, shelfId];
    onUpdateBook({ ...book, shelves: next });
    const shelfObj = shelves.find((s) => s.id === shelfId);
    showToast(
      next.includes(shelfId)
        ? `Added to "${shelfObj?.name || 'Collection'}"`
        : `Removed from "${shelfObj?.name || 'Collection'}"`
    );
  };

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuoteText.trim()) return;
    const id = uid();
    const nowMs = Date.now();
    const trimmedPage = newQuotePage.trim() || undefined;
    const trimmedNote = newQuoteNote.trim() || undefined;
    const newHighlight = {
      id,
      text: newQuoteText.trim(),
      note: trimmedNote,
      color: newQuoteColor,
      page: trimmedPage,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    const newQuote: Quote = {
      id,
      text: newQuoteText.trim(),
      note: trimmedNote,
      page: trimmedPage ? parseInt(trimmedPage, 10) || trimmedPage : undefined,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    onUpdateBook({
      ...book,
      highlights: [newHighlight, ...(book.highlights || [])],
      quotes: [newQuote, ...(book.quotes || [])],
    });
    setNewQuoteText('');
    setNewQuoteNote('');
    setIsAddingQuote(false);
    showToast('Saved quote & reflection');
  };

  const handleStartEditQuote = (entry: {
    id: string;
    text: string;
    note?: string;
    page?: number | string;
  }) => {
    setEditingQuoteId(entry.id);
    setEditingQuoteTextDraft(entry.text);
    setEditingQuoteNoteDraft(entry.note || '');
    setEditingQuotePageDraft(entry.page !== undefined ? String(entry.page) : '');
  };

  const handleSaveEditedQuote = (entryId: string) => {
    if (!editingQuoteTextDraft.trim()) return;
    const nextText = editingQuoteTextDraft.trim();
    const nextNote = editingQuoteNoteDraft.trim() || undefined;
    const nextPage = editingQuotePageDraft.trim() || undefined;

    const nowMs = Date.now();
    const updatedHighlights = (book.highlights || []).map((h) =>
      h.id === entryId ? { ...h, text: nextText, note: nextNote, page: nextPage, updatedAt: nowMs } : h
    );
    const updatedQuotes = (book.quotes || []).map((q) =>
      q.id === entryId
        ? {
            ...q,
            text: nextText,
            note: nextNote,
            page: nextPage ? parseInt(nextPage, 10) || nextPage : undefined,
            updatedAt: nowMs,
          }
        : q
    );

    // If quote existed only in quotes[] and not highlights[], or vice versa, keep both updated
    onUpdateBook({
      ...book,
      highlights: updatedHighlights,
      quotes: updatedQuotes,
    });
    setEditingQuoteId(null);
    showToast('Updated quote & summary');
  };

  const handleDeleteQuote = (entryId: string) => {
    const nowMs = Date.now();
    onUpdateBook({
      ...book,
      highlights: (book.highlights || []).map((h) =>
        h.id === entryId ? { ...h, deletedAt: nowMs, updatedAt: nowMs } : h
      ),
      quotes: (book.quotes || []).map((q) =>
        q.id === entryId ? { ...q, deletedAt: nowMs, updatedAt: nowMs } : q
      ),
    });
    showToast('Removed quote');
  };

  const handleCopyQuote = async (entry: {
    text: string;
    note?: string;
    page?: number | string;
  }) => {
    const pagePart = entry.page ? ` (p. ${entry.page})` : '';
    const notePart = entry.note ? `\n\nNote & Summary:\n${entry.note}` : '';
    const formatted = `“${entry.text}” — ${book.author || 'Unknown Author'}, ${book.title}${pagePart}${notePart}`;
    try {
      await navigator.clipboard.writeText(formatted);
      showToast('Quote & note copied to clipboard');
    } catch {
      showToast('Could not copy quote');
    }
  };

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

  const handleBookFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsMoreMenuOpen(false);
    try {
      showToast(`Attaching ${file.name}...`);
      const url = await saveBookFile(book.id, file, file.name);
      let content = book.fileContent;
      let totalP = book.totalPages;

      if (file.name.toLowerCase().endsWith('.pdf') || file.type.includes('pdf')) {
        const res = await extractTextFromPdf(file, 30);
        if (res.text) content = res.text;
        if (res.totalPages > 0 && !totalP) totalP = res.totalPages;
      } else if (file.name.toLowerCase().endsWith('.txt')) {
        content = await file.text();
      }

      let storedFileContent = content;
      let hasLocalText = Boolean(book.hasLocalText);
      if (content && isBookAssetsAvailable()) {
        await setBookText(book.id, content);
        storedFileContent = undefined;
        hasLocalText = true;
      }

      onUpdateBook({
        ...book,
        fileName: file.name,
        fileUrl: url,
        fileContent: storedFileContent,
        hasLocalText: hasLocalText || undefined,
        totalPages: totalP || book.totalPages,
        format: file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : book.format,
        hasFile: true,
      });
      showToast(`Attached ${file.name}`);
    } catch {
      showToast('Failed to attach book file');
    }
  };

  const handleDownloadBookFile = () => {
    setIsMoreMenuOpen(false);
    if (book.fileUrl) {
      const a = document.createElement('a');
      a.href = book.fileUrl;
      a.download = book.fileName || `${book.title}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Downloaded book file');
    } else {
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
    }
  };

  const handleLookupRating = async () => {
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    showToast('Looking up community rating...');
    try {
      const res = await fetch(apiUrl('/api/gemini/lookup-rating'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: book.title, author: book.author }),
      });
      if (!res.ok) throw new Error('Rating lookup failed');
      const data = await res.json();
      if (data.rating) {
        onUpdateBook({
          ...book,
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
  };

  const handleAiAction = async (type: string) => {
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsAiLoading(true);
    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: type,
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: book.notes,
        }),
      });
      if (!res.ok) throw new Error('AI action failed');
      const data = await res.json();
      setAiHistory((prev) => [
        ...prev,
        { role: 'user', content: type },
        { role: 'assistant', content: data.text },
      ]);
    } catch {
      showToast('Request failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleAiChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim() || isAiLoading) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }

    const q = aiQuestion.trim();
    setAiQuestion('');
    const newHistory = [...aiHistory, { role: 'user' as const, content: q }];
    setAiHistory(newHistory);
    setIsAiLoading(true);

    try {
      const res = await fetch(apiUrl('/api/gemini/chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ book, messages: newHistory }),
      });
      if (!res.ok) throw new Error('Chat failed');
      const data = await res.json();
      setAiHistory([...newHistory, { role: 'assistant', content: data.text }]);
    } catch {
      showToast('Request failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  const rawSynopsis = (book.synopsis || '').trim();
  const hasRealSynopsis = rawSynopsis.length > 0 && !isGenericSynopsis(rawSynopsis);
  const displaySynopsis = hasRealSynopsis ? rawSynopsis : rawSynopsis;
  const isLongSynopsis = displaySynopsis.length > 520;
  const visibleSynopsis =
    isLongSynopsis && !isSynopsisExpanded
      ? `${displaySynopsis.slice(0, 520).trimEnd()}…`
      : displaySynopsis;

  const showCoverImage = Boolean(coverSrc && !coverBroken);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="fixed inset-0 z-50 bg-[var(--bg)] flex flex-col overflow-y-auto overscroll-contain m3-animate-in"
    >
      {/* Minimal Sticky App Bar */}
      <header className="sticky top-0 z-40 h-14 bg-[var(--bg)]/95 border-b border-[var(--border)]/50 px-3 sm:px-6 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go Back"
            title="Go Back"
            className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
          </button>

          <div
            className={`min-w-0 transition-all duration-200 ${
              showStickyTitle ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 pointer-events-none'
            }`}
          >
            <div className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
              {book.title}
            </div>
            {book.author && (
              <div className="text-[11px] text-[var(--text3)] truncate">{book.author}</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 relative shrink-0" ref={moreMenuRef}>
          {showStickyTitle && (
            <button
              type="button"
              onClick={onOpenReader}
              className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 mr-1 cursor-pointer whitespace-nowrap shadow-xs"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Read</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenCoverPicker}
            title="Choose book cover"
            className="m3-press h-9 px-3 rounded-full bg-[var(--surface)]/80 hover:bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] hidden sm:inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span>Cover</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDetailsExpanded((v) => !v)}
            aria-label="Edit Book Metadata"
            title="Edit book metadata"
            className={`m3-press w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isDetailsExpanded
                ? 'bg-[var(--amber)]/18 text-[var(--amber)]'
                : 'text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
            }`}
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
            className="m3-press w-9 h-9 rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
          >
            <MoreVertical className="w-[18px] h-[18px]" />
          </button>

          {/* Clean Overflow Menu */}
          {isMoreMenuOpen && (
            <div className="m3-animate-in absolute right-0 top-11 w-56 rounded-2xl ehsaan-glass border border-[var(--border2)] shadow-2xl p-1.5 z-50 text-xs">
              <button
                type="button"
                onClick={handleOpenCoverPicker}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <Sparkles className="w-4 h-4 text-[var(--amber)]" />
                <span>Choose Verified Cover</span>
              </button>

              <label className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer">
                <ImageIcon className="w-4 h-4 text-[var(--text3)]" />
                <span>Upload Custom Cover</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
              </label>

              <button
                type="button"
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  handleStatusChange('paused');
                }}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <PauseCircle className="w-4 h-4 text-[var(--text3)]" />
                <span>{book.status === 'paused' ? 'Resume Reading' : 'Put On Hold'}</span>
              </button>

              <label className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer">
                <FileUp className="w-4 h-4 text-[var(--text3)]" />
                <span>{book.hasFile ? 'Replace E-Book File' : 'Attach PDF / EPUB / TXT'}</span>
                <input
                  type="file"
                  accept=".pdf,.epub,.txt,.md,.cbz"
                  onChange={handleBookFileUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleDownloadBookFile}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2.5 cursor-pointer text-left"
              >
                <Download className="w-4 h-4 text-[var(--text3)]" />
                <span>{book.fileUrl ? 'Download Book File' : 'Export Metadata JSON'}</span>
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
                      className="px-3 py-1.5 rounded-lg bg-[var(--surface2)] text-[var(--text2)] font-semibold text-[11px] cursor-pointer"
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

      {/* Subtle Atmospheric Backdrop Wash */}
      <div className="relative flex-1">
        {showCoverImage && (
          <div className="absolute inset-x-0 top-0 h-[340px] overflow-hidden pointer-events-none">
            <div
              className="absolute inset-0 opacity-20 blur-3xl scale-125"
              style={{
                backgroundImage: `url(${coverSrc})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center top',
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-[var(--bg)]/25 via-[var(--bg)]/80 to-[var(--bg)]" />
          </div>
        )}

        {/* Editorial 2-Column Cinema Layout */}
        <div className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-8 pt-5 sm:pt-7 pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)] gap-6 lg:gap-9 items-start">
            {/* LEFT COLUMN: Sticky Cover, Primary Read Action, Quick Toggles, Rating & Edition Specs */}
            <aside className="lg:sticky lg:top-20 space-y-4">
              {/* Compact 5:7 Standing Book Cover */}
              <div className="flex flex-col items-center gap-4">
                <div className="ehsaan-poster group relative w-[132px] sm:w-[152px] lg:w-[172px] aspect-[5/7] rounded-[14px] overflow-hidden bg-[var(--surface2)] shadow-[0_18px_40px_rgba(0,0,0,0.52)]">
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
                      className={`w-full h-full ${coverGradientClasses[0]} p-5 flex flex-col justify-between text-left text-white`}
                    >
                      <div className="flex items-center justify-between opacity-70">
                        <BookOpen className="w-5 h-5" />
                        {book.publishedYear && (
                          <span className="font-mono text-xs tabular-nums">{book.publishedYear}</span>
                        )}
                      </div>
                      <div className="space-y-2 my-auto">
                        <div className="font-serif-title font-bold text-xl leading-snug line-clamp-4">
                          {book.title}
                        </div>
                        <div className="text-xs text-white/75 truncate">
                          {book.author || 'Unknown Author'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleQuickFetchCover}
                        disabled={isFetchingQuickCover}
                        className="py-1.5 px-2.5 rounded-lg bg-black/55 hover:bg-black/75 border border-white/20 text-white text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <Sparkles className="w-3 h-3 text-[var(--amber)]" />
                        <span>{isFetchingQuickCover ? 'Fetching...' : isMissingLocalCover ? 'Fetch cover' : 'Fetch cover'}</span>
                      </button>
                    </div>
                  )}

                  {/* Clean Hover Action to Pick or Upload Cover */}
                  {showCoverImage && (
                    <button
                      type="button"
                      onClick={handleOpenCoverPicker}
                      className="absolute inset-x-3 bottom-3 py-2 px-3 rounded-xl bg-black/72 hover:bg-black/88 backdrop-blur-md border border-white/15 text-white text-xs font-semibold flex items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Change Cover</span>
                    </button>
                  )}

                  {percent > 0 && (
                    <div className="absolute bottom-0 inset-x-0 h-[3.5px] bg-black/55">
                      <div
                        className={`h-full ${isDone ? 'bg-[var(--amber)]' : 'bg-emerald-400'}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Primary Focal CTA */}
                <button
                  type="button"
                  onClick={onOpenReader}
                  className="m3-press w-full max-w-[320px] lg:max-w-none px-6 py-3.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-[0_10px_28px_rgba(232,166,62,0.28)] cursor-pointer whitespace-nowrap"
                >
                  <BookOpen className="w-4 h-4 stroke-[2.5]" />
                  <span>
                    {book.status === 'reading' && percent > 0
                      ? `Continue Reading · ${percent}%`
                      : book.status === 'completed'
                        ? 'Read Again'
                        : 'Start Reading'}
                  </span>
                </button>
              </div>

              {/* Compact 4-Tile ReadEra Quick Toggles */}
              <div className="rounded-[20px] bg-[var(--surface)]/80 border border-[var(--border)] p-2">
                <div className="grid grid-cols-4 gap-1">
                  {[
                    {
                      id: 'planned',
                      label: 'To Read',
                      icon: Bookmark,
                      active: book.status === 'planned',
                      activeClass: 'bg-sky-500/18 text-sky-400',
                      onClick: () => handleStatusChange('planned'),
                    },
                    {
                      id: 'completed',
                      label: 'Finished',
                      icon: CheckCircle2,
                      active: book.status === 'completed',
                      activeClass: 'bg-emerald-500/18 text-emerald-400',
                      onClick: () => handleStatusChange('completed'),
                    },
                    {
                      id: 'favorite',
                      label: 'Favorite',
                      icon: Heart,
                      active: Boolean(book.isFavorite),
                      activeClass: 'bg-rose-500/18 text-rose-400',
                      fillIcon: Boolean(book.isFavorite),
                      onClick: handleToggleFavorite,
                    },
                    {
                      id: 'shelves',
                      label: assignedShelves.length > 0 ? `Lists (${assignedShelves.length})` : 'Lists',
                      icon: BookMarked,
                      active: isShelvesOpen || assignedShelves.length > 0,
                      activeClass: 'bg-[var(--amber)]/18 text-[var(--amber)]',
                      onClick: () => setIsShelvesOpen((v) => !v),
                    },
                  ].map((action) => {
                    const Icon = action.icon;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={action.onClick}
                        className="m3-press flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-2xl hover:bg-[var(--surface2)]/70 transition-colors cursor-pointer group"
                      >
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                            action.active
                              ? action.activeClass
                              : 'bg-[var(--surface2)]/70 text-[var(--text3)] group-hover:text-[var(--text)]'
                          }`}
                        >
                          <Icon
                            className={`w-[17px] h-[17px] ${action.fillIcon ? 'fill-current' : ''}`}
                          />
                        </div>
                        <span
                          className={`text-[11px] truncate max-w-full ${
                            action.active ? 'text-[var(--text)] font-semibold' : 'text-[var(--text3)] font-medium'
                          }`}
                        >
                          {action.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Inline Collapsible Collections Picker */}
                {isShelvesOpen && (
                  <div className="m3-animate-in mt-2 pt-3 px-2 pb-2 border-t border-[var(--border)]/60 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[var(--text2)]">Assign to Collections</span>
                      <button
                        type="button"
                        onClick={() => setIsShelvesOpen(false)}
                        className="text-[var(--amber)] font-semibold hover:underline cursor-pointer"
                      >
                        Done
                      </button>
                    </div>
                    {customShelves.length === 0 ? (
                      <p className="text-[11px] text-[var(--text3)]">
                        Create custom collections from the sidebar or Shelves view.
                      </p>
                    ) : (
                      <div className="flex items-center flex-wrap gap-1.5">
                        {customShelves.map((shelf) => {
                          const active = (book.shelves || []).includes(shelf.id);
                          return (
                            <button
                              key={shelf.id}
                              type="button"
                              onClick={() => handleToggleShelf(shelf.id)}
                              className={`m3-press px-2.5 py-1 rounded-full text-[11px] font-medium border flex items-center gap-1 cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[var(--amber)]/16 border-[var(--amber)]/45 text-[var(--amber)] font-semibold'
                                  : 'bg-[var(--surface2)]/60 border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                              }`}
                            >
                              {active && <Check className="w-3 h-3" />}
                              <span>{shelf.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Personal Half-Star Rating Card */}
              <div className="rounded-[20px] bg-[var(--surface)]/75 border border-[var(--border)] p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text2)]">Your Rating</span>
                  <span className="font-mono text-xs font-semibold text-[var(--amber)] tabular-nums">
                    {book.rating > 0 ? `${book.rating.toFixed(1)} / 5.0` : 'Unrated'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => handleSetRating(book.rating === star ? star - 0.5 : star)}
                        title={`Rate ${star}★ (click again for ${star - 0.5}★)`}
                        className="p-0.5 cursor-pointer transition-transform active:scale-90"
                      >
                        <Star
                          className={`w-[19px] h-[19px] ${
                            star <= Math.floor(book.rating || 0)
                              ? 'fill-[var(--amber)] text-[var(--amber)]'
                              : star - 0.5 <= (book.rating || 0)
                                ? 'fill-[var(--amber)]/50 text-[var(--amber)]'
                                : 'text-[var(--text3)] hover:text-[var(--amber)]'
                          }`}
                        />
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--text3)]">
                    <button
                      type="button"
                      onClick={() => handleSetRating((book.rating || 0) - 0.5)}
                      className="px-2 py-1 rounded-lg bg-[var(--surface2)]/80 hover:bg-[var(--surface2)] border border-[var(--border)] hover:text-[var(--text)] cursor-pointer"
                    >
                      -0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetRating((book.rating || 0) + 0.5)}
                      className="px-2 py-1 rounded-lg bg-[var(--surface2)]/80 hover:bg-[var(--surface2)] border border-[var(--border)] hover:text-[var(--text)] cursor-pointer"
                    >
                      +0.5
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border)]/50 flex items-center justify-between text-[11px] text-[var(--text3)]">
                  {book.globalRating ? (
                    <>
                      <span>{book.ratingSource || 'Community'}</span>
                      <span className="font-mono font-semibold text-[var(--text2)] tabular-nums">
                        ★ {book.globalRating.toFixed(2)}
                      </span>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLookupRating}
                      className="text-[11px] font-medium text-[var(--text3)] hover:text-[var(--amber)] transition-colors cursor-pointer"
                    >
                      Look up Goodreads rating →
                    </button>
                  )}
                </div>
              </div>

              {/* Clean Edition & File Specs Card (Strictly populated rows only) */}
              {infoRows.length > 0 && (
                <div className="rounded-[20px] bg-[var(--surface)]/65 border border-[var(--border)] p-4">
                  <dl className="divide-y divide-[var(--border)]/45">
                    {infoRows.map((row) => (
                      <div
                        key={row.label}
                        className="py-2 first:pt-0 last:pb-0 flex items-baseline justify-between gap-3 text-xs"
                      >
                        <dt className="text-[var(--text3)] shrink-0">{row.label}</dt>
                        <dd className="text-[var(--text)] font-medium text-right truncate">
                          {row.onClick ? (
                            <button
                              type="button"
                              onClick={row.onClick}
                              className="text-[var(--amber)] hover:underline cursor-pointer"
                            >
                              {row.value}
                            </button>
                          ) : (
                            row.value
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </aside>

            {/* RIGHT EDITORIAL COLUMN: Identity, Custom Reading Progress Studio, Rich Synopsis, Quotes/Notes & Related */}
            <main className="min-w-0 space-y-6">
              {/* 1. Book Identity Header */}
              <header className="space-y-2.5 text-center lg:text-left pt-1">
                {book.series && (
                  <button
                    type="button"
                    onClick={() => onFilterBySeries?.(book.series!)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--amber)] hover:underline cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 opacity-80" />
                    <span>
                      {book.series}
                      {book.seriesIndex !== undefined ? ` · Book ${book.seriesIndex}` : ''}
                    </span>
                  </button>
                )}

                <h1 className="font-serif-title text-3xl sm:text-[38px] lg:text-[42px] font-bold text-[var(--text)] leading-[1.12] tracking-tight text-balance">
                  {book.title}
                </h1>

                <div className="flex items-center justify-center lg:justify-start flex-wrap gap-x-2.5 gap-y-1">
                  {book.author && onFilterByAuthor ? (
                    <button
                      type="button"
                      onClick={() => onFilterByAuthor(book.author)}
                      className="text-base sm:text-lg font-medium text-[var(--text2)] hover:text-[var(--amber)] transition-colors cursor-pointer"
                    >
                      {book.author}
                    </button>
                  ) : (
                    <span className="text-base sm:text-lg font-medium text-[var(--text2)]">
                      {book.author || 'Unknown Author'}
                    </span>
                  )}
                </div>

                {primaryMetaParts.length > 0 && (
                  <div className="flex items-center justify-center lg:justify-start flex-wrap gap-x-2 gap-y-1 text-xs sm:text-[13px] text-[var(--text3)] pt-0.5">
                    {primaryMetaParts.map((part, i) => (
                      <React.Fragment key={`${part}-${i}`}>
                        <span>{part}</span>
                        {i < primaryMetaParts.length - 1 && (
                          <span aria-hidden="true" className="opacity-45">
                            ·
                          </span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </header>

              {/* 2. Customizable Reading Progress Studio */}
              <section className="rounded-[24px] bg-[var(--surface)]/80 border border-[var(--border)] p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-[var(--text)]">Reading Progress</h2>
                      <span className="text-xs text-[var(--text3)]">· {STATUS_LABELS[book.status]}</span>
                    </div>
                    <div className="text-xs text-[var(--text3)] font-mono tabular-nums flex items-center gap-2 flex-wrap">
                      <span>
                        Page <strong className="text-[var(--text)]">{pagesRead}</strong> of{' '}
                        {totalPages > 0 ? totalPages : '—'}
                      </span>
                      <span aria-hidden="true" className="opacity-45">·</span>
                      <span className="text-[var(--amber)] font-semibold">{percent}%</span>
                      {pagesRemaining !== null && pagesRemaining > 0 && (
                        <>
                          <span aria-hidden="true" className="opacity-45">·</span>
                          <span>{pagesRemaining} left</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Pages / % Entry Mode Switcher + Total Pages Editor Trigger */}
                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-full bg-[var(--surface2)]/90 border border-[var(--border)] p-0.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setProgressMode('pages')}
                        className={`px-3 py-1 rounded-full cursor-pointer transition-colors ${
                          progressMode === 'pages'
                            ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold'
                            : 'text-[var(--text3)] hover:text-[var(--text)]'
                        }`}
                      >
                        Pages
                      </button>
                      <button
                        type="button"
                        onClick={() => setProgressMode('percent')}
                        className={`px-3 py-1 rounded-full cursor-pointer transition-colors ${
                          progressMode === 'percent'
                            ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold'
                            : 'text-[var(--text3)] hover:text-[var(--text)]'
                        }`}
                      >
                        %
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setTotalPagesDraft(String(totalPages || ''));
                        setIsEditingTotalPages((v) => !v);
                      }}
                      className="text-[11px] font-medium text-[var(--text3)] hover:text-[var(--amber)] cursor-pointer transition-colors"
                    >
                      {isEditingTotalPages ? 'Close' : 'Total pages'}
                    </button>
                  </div>
                </div>

                {/* Interactive Smooth Scrubber */}
                <div className="space-y-1.5">
                  <div className="relative h-2.5 w-full rounded-full bg-[var(--surface2)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        isDone ? 'bg-[var(--amber)]' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                    <input
                      type="range"
                      aria-label="Reading progress scrubber"
                      min={0}
                      max={Math.max(1, totalPages || 100)}
                      value={pagesRead}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10) || 0;
                        setPagesRead(val);
                        setPageInputDraft(
                          progressMode === 'pages'
                            ? String(val)
                            : String(Math.round((val / Math.max(1, totalPages || 100)) * 100))
                        );
                      }}
                      onMouseUp={(e) =>
                        commitPagesProgress(parseInt((e.target as HTMLInputElement).value, 10) || 0)
                      }
                      onTouchEnd={(e) =>
                        commitPagesProgress(parseInt((e.target as HTMLInputElement).value, 10) || 0)
                      }
                      onKeyUp={(e) =>
                        commitPagesProgress(parseInt((e.target as HTMLInputElement).value, 10) || 0)
                      }
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Inline Total Pages Editor (Only when clicked) */}
                {isEditingTotalPages && (
                  <form
                    onSubmit={handleSaveTotalPages}
                    className="m3-animate-in flex items-center gap-2 p-3 rounded-2xl bg-[var(--surface2)]/70"
                  >
                    <span className="text-xs text-[var(--text2)] font-medium">Total book pages:</span>
                    <input
                      type="number"
                      min={1}
                      autoFocus
                      value={totalPagesDraft}
                      onChange={(e) => setTotalPagesDraft(e.target.value)}
                      className="w-24 bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3 py-1.5 text-xs font-mono text-[var(--text)] outline-none"
                    />
                    <button
                      type="submit"
                      className="m3-press px-3.5 py-1.5 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer ml-auto"
                    >
                      Save
                    </button>
                  </form>
                )}

                {/* Precision Control Row: Direct -1 / Editable Exact Page / +1 + Custom Session Log */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  {/* Direct Precision Stepper */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleQuickPagesDelta(-1)}
                      aria-label="Decrease by 1 page"
                      className="m3-press w-9 h-9 rounded-xl bg-[var(--surface2)]/85 hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center bg-[var(--bg)]/70 border border-[var(--border)] focus-within:border-[var(--amber)] rounded-xl px-2.5 h-9">
                      <span className="text-[11px] text-[var(--text3)] mr-1.5 select-none">
                        {progressMode === 'pages' ? 'Pg' : '%'}
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={progressMode === 'percent' ? 100 : undefined}
                        value={pageInputDraft}
                        onChange={(e) => setPageInputDraft(e.target.value)}
                        onBlur={handleCommitExactDraft}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCommitExactDraft();
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        aria-label={progressMode === 'pages' ? 'Current page' : 'Progress percentage'}
                        className="w-14 bg-transparent text-xs font-mono font-bold text-[var(--text)] text-center outline-none tabular-nums"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => handleQuickPagesDelta(1)}
                      aria-label="Increase by 1 page"
                      className="m3-press w-9 h-9 rounded-xl bg-[var(--surface2)]/85 hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--amber)] flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Quick Steps + Custom Delta Input */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {QUICK_PAGE_STEPS.map((step) => (
                      <button
                        key={step}
                        type="button"
                        onClick={() => handleQuickPagesDelta(step)}
                        className="m3-press px-2.5 h-9 rounded-xl bg-[var(--surface2)]/75 hover:bg-[var(--surface2)] border border-[var(--border)] text-xs font-mono font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer tabular-nums"
                      >
                        +{step}
                      </button>
                    ))}

                    <form onSubmit={handleApplyCustomDelta} className="flex items-center gap-1">
                      <input
                        type="number"
                        value={customDeltaDraft}
                        onChange={(e) => setCustomDeltaDraft(e.target.value)}
                        placeholder="+ custom"
                        aria-label="Add custom number of pages"
                        className="w-[82px] h-9 bg-[var(--bg)]/70 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-2.5 text-xs font-mono text-[var(--text)] placeholder:text-[var(--text3)] outline-none tabular-nums"
                      />
                      {customDeltaDraft.trim() !== '' && (
                        <button
                          type="submit"
                          className="m3-press h-9 px-3 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                        >
                          Add
                        </button>
                      )}
                    </form>
                  </div>
                </div>
              </section>

              {/* 3. Rich Editorial Book Description ("About this Book") */}
              <section className="rounded-[24px] bg-[var(--surface)]/75 border border-[var(--border)] p-6 sm:p-7 space-y-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h2 className="font-serif-title text-xl font-bold text-[var(--text)]">
                    About this Book
                  </h2>

                  {!isEditingSynopsis && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={handleFetchSynopsis}
                        disabled={isFetchingSynopsis}
                        className="text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${isFetchingSynopsis ? 'animate-spin text-[var(--amber)]' : ''}`}
                        />
                        <span>{isFetchingSynopsis ? 'Fetching…' : 'Fetch Synopsis'}</span>
                      </button>
                      <span aria-hidden="true" className="text-[var(--border2)]">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSynopsisDraft(hasRealSynopsis ? book.synopsis || '' : '');
                          setIsEditingSynopsis(true);
                        }}
                        className="text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] transition-colors cursor-pointer"
                      >
                        {displaySynopsis ? 'Edit' : '+ Write'}
                      </button>
                    </div>
                  )}
                </div>

                {isEditingSynopsis ? (
                  <div className="space-y-3">
                    <textarea
                      rows={6}
                      autoFocus
                      value={synopsisDraft}
                      onChange={(e) => setSynopsisDraft(e.target.value)}
                      placeholder="Write a summary, publisher blurb, or your overview of this book..."
                      className="w-full bg-[var(--bg)]/70 border border-[var(--border)] focus:border-[var(--amber)] rounded-2xl p-4 text-[15px] leading-relaxed text-[var(--text)] outline-none resize-y"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSaveSynopsis}
                        className="m3-press px-5 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                      >
                        Save Description
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingSynopsis(false)}
                        className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : displaySynopsis ? (
                  <div className="max-w-[66ch] space-y-3.5">
                    <div className="text-[15.5px] sm:text-[16px] leading-[1.85] text-[var(--text2)] whitespace-pre-line font-normal space-y-3">
                      {visibleSynopsis}
                    </div>
                    {isLongSynopsis && (
                      <button
                        type="button"
                        onClick={() => setIsSynopsisExpanded((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[var(--amber)] hover:underline cursor-pointer"
                      >
                        <span>{isSynopsisExpanded ? 'Show less' : 'Read full description'}</span>
                        {isSynopsisExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-4 flex-wrap py-2">
                    <p className="text-sm text-[var(--text3)] leading-relaxed">
                      No description saved yet. Pull the official synopsis automatically or add your own.
                    </p>
                    <button
                      type="button"
                      onClick={handleFetchSynopsis}
                      disabled={isFetchingSynopsis}
                      className="m3-press px-4 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Fetch Official Synopsis</span>
                    </button>
                  </div>
                )}
              </section>

              {/* 4. FIRST-CLASS READING NOTES & BOOK SUMMARY STUDIO (High Visual Weight) */}
              <section
                ref={notesSectionRef}
                className="rounded-[24px] bg-[var(--surface)]/85 border border-[var(--border)] p-6 sm:p-7 space-y-5 scroll-mt-20 shadow-[0_14px_34px_rgba(0,0,0,0.28)]"
              >
                <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-5 h-5 text-[var(--amber)] shrink-0" />
                      <h2 className="font-serif-title text-xl sm:text-[22px] font-bold text-[var(--text)]">
                        Reading Notes &amp; Book Summary
                      </h2>
                    </div>
                    <p className="text-xs text-[var(--text3)]">
                      {hasCustomNotes ? (
                        <span className="font-mono tabular-nums">
                          {notesWordCount.toLocaleString()} {notesWordCount === 1 ? 'word' : 'words'} · ~
                          {Math.max(1, Math.ceil(notesWordCount / 200))} min read
                        </span>
                      ) : (
                        'Long-form summaries, chapter reflections, key mental models & personal takeaways'
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleDraftNotesWithAi}
                      disabled={isDraftingNotesAi}
                      className="m3-press px-3.5 py-1.5 rounded-full bg-[var(--surface2)]/90 hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className={`w-3.5 h-3.5 ${isDraftingNotesAi ? 'animate-spin' : ''}`} />
                      <span>{isDraftingNotesAi ? 'Drafting…' : 'Draft Summary'}</span>
                    </button>

                    {hasCustomNotes && !isEditingNotes && (
                      <button
                        type="button"
                        onClick={handleCopyNotes}
                        title="Copy reading notes"
                        className="m3-press px-3 py-1.5 rounded-full bg-[var(--surface2)]/80 hover:bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditingNotes && isBoilerplateNotes(notes)) {
                          setNotes('');
                        }
                        setIsEditingNotes((v) => !v);
                      }}
                      className={`m3-press px-4 py-1.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isEditingNotes
                          ? 'bg-[var(--surface2)] text-[var(--text2)] border border-[var(--border)]'
                          : 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>
                        {isEditingNotes
                          ? 'Close Editor'
                          : hasCustomNotes
                            ? 'Edit Notes'
                            : '+ Write Notes & Summary'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Quick Structure Template Bar (Always accessible for building rich summaries) */}
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  <span className="text-[11px] font-medium text-[var(--text3)] mr-1">
                    Insert section:
                  </span>
                  {[
                    {
                      label: '+ Executive Summary',
                      heading: '## Executive Summary',
                      starter: 'Core thesis and overarching message of the book:\n• ',
                    },
                    {
                      label: '+ Chapter Breakdown',
                      heading: '## Chapter Summary & Notes',
                      starter: 'Key arguments, stories, and lessons from this section:\n• ',
                    },
                    {
                      label: '+ Mental Models',
                      heading: '## Key Mental Models & Frameworks',
                      starter: '1. \n2. ',
                    },
                    {
                      label: '+ Action Takeaways',
                      heading: '## Actionable Takeaways',
                      starter: '• Immediate habit or action to apply:\n• ',
                    },
                  ].map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => handleAppendNoteTemplate(tpl.heading, tpl.starter)}
                      className="m3-press px-2.5 py-1 rounded-full bg-[var(--bg)]/65 hover:bg-[var(--surface2)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer transition-colors"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                {isEditingNotes ? (
                  <div className="m3-animate-in space-y-3.5 pt-1">
                    <div className="flex items-center justify-between text-xs text-[var(--text3)]">
                      <span>
                        Use <code className="text-[var(--amber)]">## Heading</code> for sections,{' '}
                        <code className="text-[var(--amber)]">•</code> for bullets, or write long-form paragraphs
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsNotesFocusSize((v) => !v)}
                        className="inline-flex items-center gap-1 text-[var(--text2)] hover:text-[var(--amber)] font-semibold cursor-pointer"
                      >
                        {isNotesFocusSize ? (
                          <>
                            <Minimize2 className="w-3.5 h-3.5" />
                            <span>Standard height</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Expand canvas</span>
                          </>
                        )}
                      </button>
                    </div>

                    <textarea
                      rows={isNotesFocusSize ? 18 : 11}
                      autoFocus
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveNotes();
                        }
                      }}
                      placeholder="Write a comprehensive summary, chapter-by-chapter breakdown, deep reflections, or key takeaways from this book..."
                      className="w-full bg-[var(--bg)]/75 border border-[var(--border)] focus:border-[var(--amber)] rounded-2xl p-4 sm:p-5 text-[15px] sm:text-[15.5px] leading-[1.85] text-[var(--text)] outline-none resize-y font-normal"
                    />

                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-[11px] font-mono text-[var(--text3)] tabular-nums">
                        {notes.trim() ? notes.trim().split(/\s+/).filter(Boolean).length : 0} words · Press Ctrl+Enter to save
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNotes(book.notes || '');
                            setIsEditingNotes(false);
                          }}
                          className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveNotes}
                          className="m3-press px-6 py-2.5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save Notes &amp; Summary</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : hasCustomNotes ? (
                  <div className="space-y-4">
                    {/* Rich Editorial Note Reading Canvas */}
                    <div
                      onClick={() => setIsEditingNotes(true)}
                      title="Click anywhere to edit or expand your notes"
                      className="group relative rounded-2xl bg-[var(--surface2)]/55 hover:bg-[var(--surface2)]/75 p-5 sm:p-6 transition-colors cursor-text"
                    >
                      <div className="max-w-[68ch] space-y-2.5 text-[15.5px] sm:text-[16px] leading-[1.85] text-[var(--text2)]">
                        {(cleanNotesText.length > 1100 && !isNotesExpandedView
                          ? `${cleanNotesText.slice(0, 1100).trimEnd()}…`
                          : cleanNotesText
                        )
                          .split('\n')
                          .map((line, idx) => {
                            const trimmed = line.trim();
                            if (!trimmed) {
                              return <div key={idx} className="h-2" />;
                            }
                            if (trimmed.startsWith('# ') || trimmed.startsWith('## ') || trimmed.startsWith('### ')) {
                              const cleanHeading = trimmed.replace(/^#{1,3}\s+/, '');
                              return (
                                <h3
                                  key={idx}
                                  className="font-serif-title font-bold text-lg sm:text-[19px] text-[var(--text)] pt-3 first:pt-0"
                                >
                                  {cleanHeading}
                                </h3>
                              );
                            }
                            if (trimmed.startsWith('> ')) {
                              return (
                                <blockquote
                                  key={idx}
                                  className="pl-4 border-l-2 border-[var(--amber)]/60 italic text-[var(--text)] my-2"
                                >
                                  {trimmed.slice(2)}
                                </blockquote>
                              );
                            }
                            if (
                              trimmed.startsWith('• ') ||
                              trimmed.startsWith('- ') ||
                              trimmed.startsWith('* ')
                            ) {
                              return (
                                <div key={idx} className="flex items-start gap-2.5 pl-1">
                                  <span className="text-[var(--amber)] font-bold select-none mt-[1px]">
                                    •
                                  </span>
                                  <span className="flex-1 text-[var(--text)]/92">
                                    {trimmed.slice(2)}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <p key={idx} className="text-[var(--text2)] leading-[1.85]">
                                {line}
                              </p>
                            );
                          })}
                      </div>
                    </div>

                    {cleanNotesText.length > 1100 && (
                      <button
                        type="button"
                        onClick={() => setIsNotesExpandedView((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[var(--amber)] hover:underline cursor-pointer"
                      >
                        <span>
                          {isNotesExpandedView
                            ? 'Show compact preview'
                            : 'Read full notes & summary'}
                        </span>
                        {isNotesExpandedView ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[var(--surface2)]/50 p-6 sm:p-7 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="space-y-1 max-w-lg">
                      <h3 className="text-sm font-bold text-[var(--text)]">
                        Start your summary &amp; reading notes for “{book.title}”
                      </h3>
                      <p className="text-xs text-[var(--text3)] leading-relaxed">
                        Capture a detailed book summary, chapter-by-chapter takeaways, or personal reflections—or generate a structured draft summary to customize.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setNotes('');
                          setIsEditingNotes(true);
                        }}
                        className="m3-press px-4 py-2.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                      >
                        + Write Summary
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* 5. FIRST-CLASS QUOTES, PASSAGES & REFLECTIONS SECTION (With Long Per-Quote Summaries/Notes) */}
              <section
                ref={quotesSectionRef}
                className="rounded-[24px] bg-[var(--surface)]/85 border border-[var(--border)] p-6 sm:p-7 space-y-5 scroll-mt-20 shadow-[0_14px_34px_rgba(0,0,0,0.24)]"
              >
                <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <QuoteIcon className="w-5 h-5 text-[var(--amber)] shrink-0" />
                      <h2 className="font-serif-title text-xl sm:text-[22px] font-bold text-[var(--text)]">
                        Quotes, Passages &amp; Reflections
                      </h2>
                      {combinedEntries.length > 0 && (
                        <span className="font-mono text-xs font-semibold text-[var(--amber)] tabular-nums">
                          · {combinedEntries.length}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text3)]">
                      Save favorite passages and attach long-form summaries, interpretations, or personal reflections to any quote
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsAddingQuote((v) => !v)}
                    className={`m3-press px-4 py-2 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isAddingQuote
                        ? 'bg-[var(--surface2)] text-[var(--text2)] border border-[var(--border)]'
                        : 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAddingQuote ? 'Cancel' : 'Add Quote & Reflection'}</span>
                  </button>
                </div>

                {/* Highlight Category Filter Bar (Shown when quotes exist) */}
                {combinedEntries.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setQuoteFilterColor('all')}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                        quoteFilterColor === 'all'
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)] border-[var(--amber)]'
                          : 'bg-[var(--bg)]/50 border-[var(--border)] text-[var(--text3)] hover:text-[var(--text)]'
                      }`}
                    >
                      All ({combinedEntries.length})
                    </button>
                    {(Object.keys(HIGHLIGHT_DOTS) as HighlightColor[]).map((c) => {
                      const count = combinedEntries.filter((e) => (e.color || 'yellow') === c).length;
                      if (count === 0) return null;
                      const active = quoteFilterColor === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setQuoteFilterColor(c)}
                          className={`px-3 py-1 rounded-full text-[11px] font-medium flex items-center gap-1.5 border cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--surface3)] border-[var(--amber)] text-[var(--text)] font-semibold'
                              : 'bg-[var(--bg)]/50 border-[var(--border)] text-[var(--text3)] hover:text-[var(--text)]'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${HIGHLIGHT_DOTS[c].dot}`} />
                          <span>
                            {HIGHLIGHT_DOTS[c].label} ({count})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Rich Quote + Long Reflection/Summary Composer */}
                {isAddingQuote && (
                  <form
                    onSubmit={handleAddQuote}
                    className="m3-animate-in p-5 rounded-2xl bg-[var(--surface2)]/65 space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text2)]">
                        Quoted Passage or Excerpt
                      </label>
                      <textarea
                        required
                        rows={3}
                        autoFocus
                        value={newQuoteText}
                        onChange={(e) => setNewQuoteText(e.target.value)}
                        placeholder="Paste or type the exact quote, passage, or excerpt from the book..."
                        className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3.5 font-serif-title italic text-[15.5px] text-[var(--text)] outline-none resize-y leading-relaxed"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text2)]">
                        Your Summary, Interpretation or Reflection on this Quote{' '}
                        <span className="text-[var(--text3)] font-normal">(optional — supports long summaries)</span>
                      </label>
                      <textarea
                        rows={4}
                        value={newQuoteNote}
                        onChange={(e) => setNewQuoteNote(e.target.value)}
                        placeholder="Write a detailed summary of what this passage means, why it stands out, or how you want to apply it..."
                        className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3.5 text-sm text-[var(--text)] outline-none resize-y leading-relaxed"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {(Object.keys(HIGHLIGHT_DOTS) as HighlightColor[]).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setNewQuoteColor(c)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium flex items-center gap-1.5 border cursor-pointer ${
                              newQuoteColor === c
                                ? 'bg-[var(--surface3)] border-[var(--amber)]/60 text-[var(--text)] font-semibold'
                                : 'bg-transparent border-[var(--border)] text-[var(--text3)]'
                            }`}
                          >
                            <span className={`w-2 h-2 rounded-full ${HIGHLIGHT_DOTS[c].dot}`} />
                            <span>{HIGHLIGHT_DOTS[c].label}</span>
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={newQuotePage}
                          onChange={(e) => setNewQuotePage(e.target.value)}
                          placeholder="Page / Ch."
                          className="w-24 bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3 py-1.5 text-xs font-mono text-[var(--text)] outline-none"
                        />
                        <button
                          type="submit"
                          className="m3-press px-5 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                        >
                          Save Quote &amp; Note
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {/* Quote & Reflection Cards */}
                {filteredQuoteEntries.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--surface2)]/50 p-6 text-center space-y-2.5">
                    <QuoteIcon className="w-6 h-6 text-[var(--amber)] mx-auto opacity-75" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[var(--text)]">
                        No saved quotes or reflections yet
                      </p>
                      <p className="text-xs text-[var(--text3)] max-w-md mx-auto leading-relaxed">
                        Save memorable lines, passages, or ideas and write as much commentary or summary as each quote deserves.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {filteredQuoteEntries.map((entry) => {
                      const colorInfo = entry.color ? HIGHLIGHT_DOTS[entry.color] : HIGHLIGHT_DOTS.yellow;
                      const isEditingThis = editingQuoteId === entry.id;
                      const noteText = (entry.note || '').trim();
                      const isLongNote = noteText.length > 480;
                      const isExpanded = expandedQuoteIds.has(entry.id);

                      return (
                        <article
                          key={entry.id}
                          className="p-5 sm:p-6 rounded-2xl bg-[var(--surface2)]/55 space-y-4 transition-colors"
                        >
                          {isEditingThis ? (
                            <div className="m3-animate-in space-y-3.5">
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-[var(--text3)]">
                                  Quote / Passage
                                </label>
                                <textarea
                                  rows={3}
                                  value={editingQuoteTextDraft}
                                  onChange={(e) => setEditingQuoteTextDraft(e.target.value)}
                                  className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 font-serif-title italic text-[15.5px] text-[var(--text)] outline-none resize-y"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-[var(--text3)]">
                                  Summary &amp; Reflection on this Quote
                                </label>
                                <textarea
                                  rows={5}
                                  autoFocus
                                  value={editingQuoteNoteDraft}
                                  onChange={(e) => setEditingQuoteNoteDraft(e.target.value)}
                                  placeholder="Add a detailed summary, interpretation, or personal note for this passage..."
                                  className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3.5 text-sm leading-relaxed text-[var(--text)] outline-none resize-y"
                                />
                              </div>

                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <input
                                  type="text"
                                  value={editingQuotePageDraft}
                                  onChange={(e) => setEditingQuotePageDraft(e.target.value)}
                                  placeholder="Page / Chapter"
                                  className="w-28 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-1.5 text-xs font-mono text-[var(--text)] outline-none"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingQuoteId(null)}
                                    className="px-3.5 py-1.5 rounded-full text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveEditedQuote(entry.id)}
                                    className="m3-press px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                                  >
                                    Save Changes
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Quoted Literary Passage */}
                              <blockquote className="font-serif-title italic text-[16px] sm:text-[17.5px] leading-[1.78] text-[var(--text)] whitespace-pre-line">
                                “{entry.text}”
                              </blockquote>

                              {/* Attached Long Summary / Reflection Block */}
                              {noteText && (
                                <div className="rounded-xl bg-[var(--surface)]/85 p-4 space-y-2">
                                  <div className="text-[11px] font-bold text-[var(--amber)] tracking-wide">
                                    Summary &amp; Reflection
                                  </div>
                                  <p className="text-[14.5px] sm:text-[15px] leading-[1.82] text-[var(--text2)] whitespace-pre-line">
                                    {isLongNote && !isExpanded
                                      ? `${noteText.slice(0, 480).trimEnd()}…`
                                      : noteText}
                                  </p>
                                  {isLongNote && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedQuoteIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(entry.id)) next.delete(entry.id);
                                          else next.add(entry.id);
                                          return next;
                                        })
                                      }
                                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--amber)] hover:underline cursor-pointer"
                                    >
                                      <span>{isExpanded ? 'Show less' : 'Read full reflection'}</span>
                                      {isExpanded ? (
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              )}

                              {/* Quote Footer Metadata & Actions */}
                              <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-[var(--text3)]">
                                <div className="flex items-center gap-2.5">
                                  {colorInfo && (
                                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text2)]">
                                      <span className={`w-2 h-2 rounded-full ${colorInfo.dot}`} />
                                      <span>{colorInfo.label}</span>
                                    </span>
                                  )}
                                  {entry.page && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums">Page {entry.page}</span>
                                    </>
                                  )}
                                </div>

                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditQuote(entry)}
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] transition-colors cursor-pointer"
                                  >
                                    <MessageSquarePlus className="w-3.5 h-3.5" />
                                    <span>{noteText ? 'Edit Summary' : '+ Add Summary / Note'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleCopyQuote(entry)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text3)] hover:text-[var(--text)] transition-colors cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteQuote(entry.id)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text3)] hover:text-rose-400 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 6. Interactive Reading Companion & Deep Dive (With 1-Tap Save to Reading Notes) */}
              <section className="rounded-[24px] bg-[var(--surface)]/65 border border-[var(--border)] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--amber)]" />
                    <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
                      Reading Companion &amp; Deep Dive
                    </h2>
                  </div>
                  <span className="text-xs text-[var(--text3)]">
                    Ask about chapters, themes, or generate study notes
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[
                    'Summarize Key Takeaways',
                    'Explain Core Themes',
                    'Actionable Lessons',
                    'Quiz Me on This Book',
                  ].map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => handleAiAction(action)}
                      disabled={isAiLoading}
                      className="m3-press px-3.5 py-2 rounded-full bg-[var(--surface2)]/80 hover:bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>{action}</span>
                    </button>
                  ))}
                </div>

                {aiHistory.length > 0 && (
                  <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                    {aiHistory.map((msg, i) => (
                      <div
                        key={i}
                        className={`p-4 rounded-2xl text-xs sm:text-sm leading-relaxed space-y-2.5 ${
                          msg.role === 'user'
                            ? 'bg-[var(--surface2)] text-[var(--text)] ml-8'
                            : 'bg-[var(--bg)]/60 border border-[var(--border)] text-[var(--text2)] mr-4'
                        }`}
                      >
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                        {msg.role === 'assistant' && (
                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                const base = hasCustomNotes ? notes.trim() : '';
                                const next = base ? `${base}\n\n${msg.content.trim()}` : msg.content.trim();
                                setNotes(next);
                                onUpdateBook({ ...book, notes: next });
                                showToast('Saved response to Reading Notes');
                              }}
                              className="text-xs font-bold text-[var(--amber)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Append to Reading Notes</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {isAiLoading && (
                      <div className="flex items-center gap-2 text-xs text-[var(--text3)] py-2">
                        <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                        <span>Thinking...</span>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleAiChatSend} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={`Ask a question or request a chapter summary for ${book.title}...`}
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    className="flex-1 bg-[var(--bg)]/60 border border-[var(--border)] focus:border-[var(--amber)] rounded-full px-4 py-2.5 text-xs sm:text-sm text-[var(--text)] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isAiLoading}
                    className="m3-press px-5 py-2.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Ask</span>
                  </button>
                </form>
              </section>

              {/* 5. Related Books by Author / Series */}
              {relatedBooks.items.length > 0 && onSelectRelatedBook && (
                <section className="space-y-4 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {book.series ? (
                        <Layers className="w-4 h-4 text-[var(--amber)]" />
                      ) : (
                        <User className="w-4 h-4 text-[var(--amber)]" />
                      )}
                      <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
                        {relatedBooks.label}
                      </h2>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text3)]">
                      {relatedBooks.items.length}
                    </span>
                  </div>

                  <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 -mx-1 px-1">
                    {relatedBooks.items.map((rel, idx) => (
                      <div key={rel.id} className="w-[124px] sm:w-[138px] shrink-0">
                        <BookCardGrid book={rel} index={idx} onClick={() => onSelectRelatedBook(rel)} />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 6. Collapsible Metadata Editor & External Catalog Lookups */}
              <section className="rounded-[20px] bg-[var(--surface)]/55 border border-[var(--border)] px-5 py-4">
                <button
                  type="button"
                  onClick={() => setIsDetailsExpanded((v) => !v)}
                  className="w-full flex items-center justify-between text-left cursor-pointer group"
                >
                  <div>
                    <h2 className="text-xs font-semibold text-[var(--text2)] group-hover:text-[var(--text)] transition-colors">
                      Edit Metadata, Series &amp; Catalog Links
                    </h2>
                    <p className="text-[11px] text-[var(--text3)] mt-0.5">
                      Title, author, genre, series, ISBN &amp; external lookups
                    </p>
                  </div>
                  {isDetailsExpanded ? (
                    <ChevronUp className="w-4 h-4 text-[var(--text3)]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[var(--text3)]" />
                  )}
                </button>

                {isDetailsExpanded && (
                  <div className="m3-animate-in pt-5 space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text3)]">Title</label>
                        <input
                          type="text"
                          value={book.title}
                          onChange={(e) => handleFieldChange('title', e.target.value)}
                          className="w-full bg-[var(--bg)]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text3)]">Author</label>
                        <input
                          type="text"
                          value={book.author || ''}
                          onChange={(e) => handleFieldChange('author', e.target.value)}
                          className="w-full bg-[var(--bg)]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text3)]">Genre</label>
                        <select
                          value={book.genre || 'Others'}
                          onChange={(e) => handleFieldChange('genre', e.target.value)}
                          className="w-full bg-[var(--bg)]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)] cursor-pointer"
                        >
                          {GLOBAL_GENRES.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text3)]">Series Name</label>
                        <input
                          type="text"
                          value={book.series || ''}
                          onChange={(e) =>
                            handleFieldChange('series', e.target.value.trim() || undefined)
                          }
                          placeholder="Optional"
                          className="w-full bg-[var(--bg)]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[var(--text3)]">ISBN</label>
                        <input
                          type="text"
                          value={book.isbn || ''}
                          onChange={(e) => handleFieldChange('isbn', e.target.value.trim() || undefined)}
                          placeholder="Optional"
                          className="w-full bg-[var(--bg)]/60 border border-[var(--border)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text)] outline-none focus:border-[var(--amber)]"
                        />
                      </div>
                    </div>

                    {/* External Catalog Links */}
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-medium text-[var(--text3)]">
                        External Catalog Lookups
                      </div>
                      <div className="flex flex-wrap gap-4 text-xs">
                        {[
                          {
                            label: 'OpenLibrary',
                            url: `https://openlibrary.org/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                          },
                          {
                            label: 'Internet Archive',
                            url: `https://archive.org/search.php?query=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                          },
                          {
                            label: 'Goodreads',
                            url: `https://www.goodreads.com/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                          },
                        ].map((link) => (
                          <a
                            key={link.label}
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--text2)] hover:text-[var(--amber)] transition-colors"
                          >
                            <span>{link.label}</span>
                            <ExternalLink className="w-3 h-3 opacity-60" />
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </main>
          </div>
        </div>
      </div>

      {/* Visual Verified Book Cover Picker Modal */}
      {isCoverPickerOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setIsCoverPickerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="m3-animate-in w-full max-w-2xl max-h-[86vh] rounded-[28px] bg-[var(--surface)] border border-[var(--border2)] shadow-2xl flex flex-col overflow-hidden"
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

            {/* Custom Search + Upload Bar */}
            <div className="px-5 sm:px-6 py-3.5 border-b border-[var(--border)]/60 flex flex-col sm:flex-row gap-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCoverCandidateSearch(coverSearchQuery.trim() || book.title, book.author || '');
                }}
                className="flex-1 flex items-center gap-2"
              >
                <div className="flex-1 flex items-center gap-2 bg-[var(--bg)]/70 border border-[var(--border)] focus-within:border-[var(--amber)] rounded-full px-3.5 h-10">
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
                  className="m3-press h-10 px-4 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer shrink-0"
                >
                  Search
                </button>
              </form>

              <label className="m3-press h-10 px-4 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                <ImageIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>Upload Image</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
              </label>
            </div>

            {/* Candidate 2:3 Cover Grid */}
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
                          className={`group text-left flex flex-col rounded-2xl p-2 border transition-all cursor-pointer ${
                            isCurrent
                              ? 'border-[var(--amber)] bg-[var(--amber)]/10'
                              : 'border-[var(--border)] bg-[var(--bg)]/45 hover:border-[var(--amber)]/60 hover:bg-[var(--surface2)]/60'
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
                              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                            />
                            {isCurrent && (
                              <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] flex items-center justify-center shadow-md">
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
    </div>
  );
};
