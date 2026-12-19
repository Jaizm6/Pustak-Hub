import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  X,
  Sparkles,
  Image,
  UploadCloud,
  CheckCircle2,
  Trash2,
  BookOpen,
  Plus,
  PenTool,
  Globe,
  AlertTriangle,
  Search,
  Copy,
  Check,
  ClipboardPaste,
  Wand2,
  ListFilter,
} from 'lucide-react';
import { Book, BookStatus, Shelf } from '../types/book';
import {
  compressImage,
  compressCoverUrl,
  isDataCoverUrl,
  isHttpsCoverUrl,
  uid,
} from '../utils/storage';
import { AI_SERVER_REQUIRED_MESSAGE, apiHeaders, apiUrl, isAiServerUnavailable } from '../utils/apiBase';
import { getBookCover, setBookCover, isBookAssetsAvailable } from '../utils/fileStore';
import { GLOBAL_GENRES } from '../utils/genres';
import { searchGoogleBooks, GoogleBookResult } from '../utils/googleBooks';
import {
  applyProgressUndo,
  BookProgressChange,
  updateBookProgress,
  UpdateBookProgressResult,
} from '../utils/bookProgress';
import {
  findExistingDuplicateMatch,
  type DuplicateMatchResult,
} from '../utils/duplicateBooks';
import {
  MAX_SOURCES_PER_BOOK,
  migrateBookLegacyLinks,
  normalizeAndValidateSourceUrl,
  sanitizeSourceTitle,
} from '../utils/bookSources';
import {
  BookSourcesEditor,
  buildEditableSourceRows,
  createEmptySourceRow,
  EditableBookSourceRow,
} from './BookSourcesEditor';
import { M3ShapeBadge, M3ExpressiveLoader } from './M3Shapes';
import { ShowToastFn } from './UpdateProgressSheet';
import { BookLookupCandidate, searchPublicBookCatalogs } from '../utils/bookLookup';
import {
  NormalizedImportBookDraft,
  PreviewImportRow,
  buildAiBookPromptTemplate,
  buildCuratedShelfFromImportedBooks,
  detectBatchDuplicates,
  parseAndValidateAiPasteJson,
  suggestCategoryGenre,
  suggestShelfForBook,
} from '../utils/bookImportSchema';
import { applyCoverForImportedBook, sanitizeImportedBookForLibraryJson } from '../utils/coverImport';
import { CuratedListPreviewDraft, ImportPreviewPanel } from './ImportPreviewPanel';

export interface QuickImportCommitPayload {
  addedBooks: Book[];
  skippedDuplicates: number;
  errorsCount: number;
  coversLocalCount: number;
  durationMs: number;
  curatedShelf?: Shelf;
  linkedExistingBookIds?: string[];
}

interface DroppedItem {
  id: string;
  file?: File;
  rawName: string;
  title: string;
  author: string;
  format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback';
  pageCount: number;
  coverUrl?: string | null;
  sourceCoverUrl?: string | null;
  genre: string;
  status: 'pending' | 'searching' | 'ready';
  synopsis?: string;
  publisher?: string;
}

type AddModalTab = 'lookup' | 'ai' | 'manual' | 'preview' | 'ingest';

interface AddBookModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveBook: (book: Book) => void;
  onImportBooks?: (books: Book[]) => void;
  onCommitQuickImport?: (payload: QuickImportCommitPayload) => Promise<void> | void;
  showToast: ShowToastFn;
  editingBook?: Book | null;
  initialTab?: 'manual' | 'ingest' | 'lookup' | 'ai';
  initialFiles?: File[];
  initialFocusSection?: 'links' | null;
  shelves?: Shelf[];
  libraryBooks?: Book[];
  onOpenExistingBook?: (bookId: string) => void;
  onMergeCandidateIntoExisting?: (existingBookId: string, candidate: Book) => Promise<void> | void;
}

export const AddBookModal: React.FC<AddBookModalProps> = ({
  isOpen,
  onClose,
  onSaveBook,
  onImportBooks,
  onCommitQuickImport,
  showToast,
  editingBook,
  initialTab = 'lookup',
  initialFiles = [],
  initialFocusSection = null,
  shelves = [],
  libraryBooks = [],
  onOpenExistingBook,
  onMergeCandidateIntoExisting,
}) => {
  const [activeTab, setActiveTab] = useState<AddModalTab>(editingBook ? 'manual' : initialTab);

  // Manual Form State
  const [title, setTitle] = useState(editingBook?.title || '');
  const [author, setAuthor] = useState(editingBook?.author || '');
  const [selectedShelves, setSelectedShelves] = useState<string[]>(editingBook?.shelves || []);
  const [genre, setGenre] = useState(editingBook?.genre || '');
  const [format, setFormat] = useState<'epub' | 'pdf' | 'cbz' | 'txt' | 'audio' | 'paperback'>(
    editingBook?.format || 'paperback'
  );
  const [series, setSeries] = useState(editingBook?.series || '');
  const [seriesIndex, setSeriesIndex] = useState<number | ''>(editingBook?.seriesIndex ?? '');
  const [publisher, setPublisher] = useState(editingBook?.publisher || '');
  const [publishedYear, setPublishedYear] = useState<number | ''>(editingBook?.publishedYear || '');
  const [isbn, setIsbn] = useState(editingBook?.isbn || '');
  const [totalPages, setTotalPages] = useState<number | ''>(editingBook?.totalPages || '');
  const [pagesRead, setPagesRead] = useState<number | ''>(editingBook?.pagesRead || 0);
  const [status, setStatus] = useState<BookStatus>(editingBook?.status || 'planned');
  const [startDate, setStartDate] = useState(editingBook?.startDate || '');
  const [finishDate, setFinishDate] = useState(editingBook?.finishDate || '');
  const [notes, setNotes] = useState(editingBook?.notes || '');
  const [synopsis, setSynopsis] = useState(editingBook?.synopsis || '');
  const [coverUrl, setCoverUrl] = useState<string | null>(editingBook?.coverUrl || null);
  const [onlineCoverUrl, setOnlineCoverUrl] = useState<string | null>(
    isHttpsCoverUrl(editingBook?.coverUrl) ? editingBook?.coverUrl || null : null
  );
  const [sourceRows, setSourceRows] = useState<EditableBookSourceRow[]>(() => {
    const initial = editingBook
      ? buildEditableSourceRows(migrateBookLegacyLinks(editingBook).book.sources)
      : [];
    if (
      initialFocusSection === 'links' &&
      !initial.some((r) => !r.deletedAt && !r.url.trim()) &&
      initial.filter((r) => !r.deletedAt).length < MAX_SOURCES_PER_BOOK
    ) {
      return [...initial, createEmptySourceRow()];
    }
    return initial;
  });

  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isOnlineSearching, setIsOnlineSearching] = useState(false);
  const [onlineResults, setOnlineResults] = useState<GoogleBookResult[]>([]);
  const [isCompressingCover, setIsCompressingCover] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<UpdateBookProgressResult | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    match: DuplicateMatchResult;
    candidate: Book;
  } | null>(null);

  // Unified Public Catalog Search State
  const [catalogQuery, setCatalogQuery] = useState('');
  const [isCatalogSearching, setIsCatalogSearching] = useState(false);
  const [catalogResults, setCatalogResults] = useState<BookLookupCandidate[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // AI Prompt & Paste JSON State
  const [aiPasteInput, setAiPasteInput] = useState('');
  const [aiPasteError, setAiPasteError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Shared Preview & Edit State
  const [previewRows, setPreviewRows] = useState<PreviewImportRow[]>([]);
  const [curatedListDraft, setCuratedListDraft] = useState<CuratedListPreviewDraft | null>(null);
  const [isCommittingImport, setIsCommittingImport] = useState(false);
  const [commitProgress, setCommitProgress] = useState<{
    done: number;
    total: number;
    stage: string;
  } | null>(null);

  // BookDrop Batch State
  const [dragActive, setDragActive] = useState(false);
  const [ingestItems, setIngestItems] = useState<DroppedItem[]>([]);
  const [isIngesting, setIsIngesting] = useState(false);
  const dropFileInputRef = useRef<HTMLInputElement>(null);

  const existingGenres = useMemo(
    () =>
      Array.from(
        new Set(
          libraryBooks
            .filter((b) => !b.deletedAt && b.genre?.trim())
            .map((b) => b.genre.trim())
        )
      ),
    [libraryBooks]
  );

  const customShelves = useMemo(
    () => shelves.filter((s) => !s.isSmart && !s.rule && !s.deletedAt && !s.purgedAt),
    [shelves]
  );

  useEffect(() => {
    setPendingConfirm(null);
    setPendingDuplicate(null);
    setCatalogError(null);
    setAiPasteError(null);
    if (editingBook) {
      setActiveTab('manual');
      setTitle(editingBook.title || '');
      setAuthor(editingBook.author || '');
      setGenre(editingBook.genre || '');
      setFormat(editingBook.format || 'epub');
      setSeries(editingBook.series || '');
      setSeriesIndex(editingBook.seriesIndex ?? '');
      setPublisher(editingBook.publisher || '');
      setPublishedYear(editingBook.publishedYear || '');
      setIsbn(editingBook.isbn || '');
      setTotalPages(editingBook.totalPages || '');
      setPagesRead(editingBook.pagesRead || 0);
      setStatus(editingBook.status || 'planned');
      setStartDate(editingBook.startDate || '');
      setFinishDate(editingBook.finishDate || '');
      setNotes(editingBook.notes || '');
      setSynopsis(editingBook.synopsis || '');
      setCoverUrl(editingBook.coverUrl || null);
      setOnlineCoverUrl(
        isHttpsCoverUrl(editingBook.coverUrl) ? editingBook.coverUrl || null : null
      );
      const migrated = migrateBookLegacyLinks(editingBook).book;
      const nextRows = buildEditableSourceRows(migrated.sources);
      if (
        initialFocusSection === 'links' &&
        !nextRows.some((r) => !r.deletedAt && !r.url.trim()) &&
        nextRows.filter((r) => !r.deletedAt).length < MAX_SOURCES_PER_BOOK
      ) {
        nextRows.push(createEmptySourceRow());
      }
      setSourceRows(nextRows);
      setSelectedShelves(editingBook.shelves || []);
      if (editingBook.hasLocalCover && !editingBook.coverUrl) {
        let cancelled = false;
        void getBookCover(editingBook.id).then((local) => {
          if (!cancelled && local) setCoverUrl(local);
        });
        return () => {
          cancelled = true;
        };
      }
    } else {
      setTitle('');
      setAuthor('');
      setGenre('');
      setFormat('paperback');
      setSeries('');
      setSeriesIndex('');
      setPublisher('');
      setPublishedYear('');
      setIsbn('');
      setTotalPages('');
      setPagesRead(0);
      setStatus('planned');
      setStartDate('');
      setFinishDate('');
      setNotes('');
      setSynopsis('');
      setCoverUrl(null);
      setSelectedShelves([]);
      setOnlineCoverUrl(null);
      setSourceRows(initialFocusSection === 'links' ? [createEmptySourceRow()] : []);
      setPreviewRows([]);
      setCuratedListDraft(null);
      setCatalogResults([]);
      setCatalogQuery('');
      setAiPasteInput('');
      setActiveTab(initialTab);
    }
  }, [editingBook, initialTab, initialFocusSection, isOpen]);

  // Handle pre-passed files from drag-and-drop
  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      setActiveTab('ingest');
      handleFiles(initialFiles);
    }
  }, [initialFiles]);

  if (!isOpen) return null;

  // --- Way 1: Unified Public Catalog Search (Open Library & Google Books) ---
  const handleCatalogSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setCatalogError(null);
    setIsCatalogSearching(true);
    try {
      const res = await searchPublicBookCatalogs(catalogQuery, 8);
      setCatalogResults(res.results);
      if (res.error) {
        setCatalogError(res.error);
      } else if (res.results.length === 0) {
        setCatalogError('No matches found on Open Library or Google Books.');
      }
    } catch {
      setCatalogError('Catalog search failed. Check your connection.');
    } finally {
      setIsCatalogSearching(false);
    }
  };

  const stageDraftsIntoPreview = (
    drafts: NormalizedImportBookDraft[],
    options?: {
      replace?: boolean;
      openPreview?: boolean;
      curated?: { title: string; sourceNote?: string } | null;
    }
  ) => {
    const existingPreviewDrafts: NormalizedImportBookDraft[] = options?.replace
      ? []
      : previewRows.map((r) => ({
          title: r.title,
          author: r.author,
          isbn: r.isbn,
          publishedYear: r.publishedYear,
          totalPages: r.totalPages,
          genre: r.genre,
          series: r.series,
          synopsis: r.synopsis,
          coverUrl: r.coverUrl,
          rating: r.rating,
          suggestedShelfName: r.suggestedShelfName,
          suggestedShelfId: r.selectedShelfId || undefined,
          sourceLabel: r.sourceLabel,
        }));

    const combinedDrafts = [...existingPreviewDrafts, ...drafts];
    const nextRows = detectBatchDuplicates(combinedDrafts, libraryBooks);
    setPreviewRows(nextRows);

    if (options?.curated) {
      setCuratedListDraft({
        enabled: true,
        title: options.curated.title,
        sourceNote: options.curated.sourceNote || '',
      });
    } else if (options?.replace) {
      setCuratedListDraft(null);
    }

    if (options?.openPreview !== false) {
      setActiveTab('preview');
    }
  };

  const handleStageCatalogCandidate = (cand: BookLookupCandidate, openPreview: boolean) => {
    const genreMatch = suggestCategoryGenre(
      cand.genre,
      existingGenres,
      `${cand.title} ${cand.description || ''}`
    );
    const shelfMatch = suggestShelfForBook(undefined, genreMatch, shelves);

    const draft: NormalizedImportBookDraft = {
      title: cand.title,
      author: cand.author,
      isbn: cand.isbn,
      publishedYear: cand.year,
      totalPages: cand.pages,
      genre: genreMatch,
      series: cand.series,
      synopsis: cand.description,
      coverUrl: cand.coverUrl,
      rating: cand.rating ?? 0,
      suggestedShelfId: shelfMatch?.id,
      sourceLabel: cand.source,
    };

    stageDraftsIntoPreview([draft], { openPreview });
    if (!openPreview) {
      showToast(`Added "${cand.title}" to Preview queue`);
    }
  };

  // --- Way 2: AI Prompt Template & Paste Result ---
  const handleCopyAiPrompt = async () => {
    const promptText = buildAiBookPromptTemplate(existingGenres, customShelves);
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedPrompt(true);
      showToast('AI prompt template copied to clipboard');
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } catch {
      showToast('Could not access clipboard. Copy manually or paste JSON below.');
    }
  };

  const handleClipboardPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setAiPasteInput(text);
        setAiPasteError(null);
      }
    } catch {
      showToast('Paste JSON directly into the text box below.');
    }
  };

  const handleParseAiPaste = () => {
    setAiPasteError(null);
    const result = parseAndValidateAiPasteJson(aiPasteInput, {
      existingGenres,
      activeShelves: customShelves,
    });
    if (!result.ok) {
      setAiPasteError(result.error);
      return;
    }

    stageDraftsIntoPreview(result.items, {
      replace: false,
      openPreview: true,
      curated: result.curatedList
        ? {
            title: result.curatedList.title,
            sourceNote: result.curatedList.sourceNote,
          }
        : undefined,
    });
  };

  // --- Manual Cover & Legacy Inline Search Helpers (for Edit Book & Manual tab) ---
  const handleCoverFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsCompressingCover(true);
      const dataUrl = await compressImage(file);
      setCoverUrl(dataUrl);
      setOnlineCoverUrl(null);
      showToast('Cover compressed and attached');
    } catch {
      showToast('Failed to process cover image');
    } finally {
      setIsCompressingCover(false);
    }
  };

  const handleAiAutofill = async () => {
    if (!title.trim()) {
      showToast('Please type a book title first');
      return;
    }
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsAiLoading(true);
    showToast('Fetching book metadata...');

    try {
      const res = await fetch(apiUrl('/api/gemini/autofill'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ title, author }),
      });

      if (!res.ok) throw new Error('AI Autofill server error');
      const data = await res.json();

      if (data.title) setTitle(data.title);
      if (data.author) setAuthor(data.author);
      if (data.genre) setGenre(data.genre);
      if (data.totalPages) setTotalPages(data.totalPages);
      if (data.synopsis) setSynopsis(data.synopsis);

      showToast(`Auto-filled details for "${data.title || title}"`);
    } catch {
      showToast('Could not auto-fill metadata. Try manual or online search.');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleOnlineSearch = async () => {
    if (!title.trim() && !author.trim()) {
      showToast('Please enter a title or author first');
      return;
    }
    setIsOnlineSearching(true);
    setOnlineResults([]);

    try {
      const query = `${title} ${author}`.trim();
      const results = await searchGoogleBooks(query, 5);
      setOnlineResults(results);
      if (results.length === 0) {
        showToast('No online book matches found.');
      }
    } catch {
      showToast('Online search failed. Check network connection.');
    } finally {
      setIsOnlineSearching(false);
    }
  };

  const handleApplySearchResult = async (res: GoogleBookResult) => {
    if (res.title) setTitle(res.title);
    if (res.authors) setAuthor(res.authors);
    if (res.genre) setGenre(res.genre);
    if (res.pageCount) setTotalPages(res.pageCount);
    if (res.description) setSynopsis(res.description);
    if (res.publishedYear) setPublishedYear(res.publishedYear);
    if (res.isbn) setIsbn(res.isbn);

    if (res.coverUrl) {
      setOnlineCoverUrl(isHttpsCoverUrl(res.coverUrl) ? res.coverUrl : null);
      setIsCompressingCover(true);
      try {
        const compressed = await compressCoverUrl(res.coverUrl);
        setCoverUrl(compressed || res.coverUrl);
      } catch {
        setCoverUrl(res.coverUrl);
      } finally {
        setIsCompressingCover(false);
      }
    }

    setOnlineResults([]);
    showToast(`Applied metadata for "${res.title}"`);
  };

  const buildManualCandidateBook = async (): Promise<Book | null> => {
    if (!title.trim()) {
      showToast('Book title is required');
      return null;
    }

    const bookId = editingBook ? editingBook.id : uid();
    let storedCoverUrl: string | undefined = coverUrl || undefined;
    let hasLocalCover = Boolean(editingBook?.hasLocalCover);
    const idbOk = isBookAssetsAvailable();

    if (isDataCoverUrl(coverUrl) && idbOk) {
      try {
        await setBookCover(bookId, coverUrl);
        hasLocalCover = true;
        storedCoverUrl = isHttpsCoverUrl(onlineCoverUrl) ? onlineCoverUrl || undefined : undefined;
      } catch (err) {
        console.warn('Failed to store cover in book_assets', err);
      }
    } else if (!coverUrl) {
      hasLocalCover = false;
      storedCoverUrl = undefined;
    } else if (isDataCoverUrl(storedCoverUrl)) {
      storedCoverUrl = undefined;
    }

    const now = Date.now();
    const liveDraftRows = sourceRows.filter((r) => !r.deletedAt && (r.url.trim() || r.title.trim()));
    if (liveDraftRows.length > MAX_SOURCES_PER_BOOK) {
      showToast(`Maximum ${MAX_SOURCES_PER_BOOK} links per book allowed`);
      return null;
    }

    const validatedSources = [];
    for (const row of sourceRows) {
      if (row.deletedAt) {
        if (!row.isNew) {
          validatedSources.push({
            id: row.id,
            title: sanitizeSourceTitle(row.title, row.url),
            url: row.url.trim(),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt || now,
            deletedAt: row.deletedAt,
          });
        }
        continue;
      }
      const trimmedUrl = row.url.trim();
      const trimmedTitle = row.title.trim();
      if (!trimmedUrl && !trimmedTitle) continue;
      const checked = normalizeAndValidateSourceUrl(trimmedUrl);
      if (!checked.ok) {
        showToast(checked.error || 'Please enter a valid http:// or https:// link');
        return null;
      }
      validatedSources.push({
        id: row.id,
        title: sanitizeSourceTitle(trimmedTitle, checked.url),
        url: checked.url,
        createdAt: row.createdAt || now,
        updatedAt: row.updatedAt || now,
        deletedAt: null,
      });
    }

    return sanitizeImportedBookForLibraryJson({
      ...(editingBook || {}),
      id: bookId,
      title: title.trim(),
      author: author.trim(),
      genre: genre.trim() || 'Others',
      format,
      series: series.trim() || undefined,
      seriesIndex: seriesIndex !== '' ? Number(seriesIndex) : undefined,
      publisher: publisher.trim() || undefined,
      publishedYear: publishedYear !== '' ? Number(publishedYear) : undefined,
      isbn: isbn.trim() || undefined,
      totalPages: editingBook ? editingBook.totalPages : 0,
      pagesRead: editingBook ? editingBook.pagesRead : 0,
      status: editingBook ? editingBook.status : 'planned',
      startDate: editingBook ? editingBook.startDate : undefined,
      finishDate: editingBook ? editingBook.finishDate : undefined,
      rating: editingBook?.rating || 0,
      notes: notes.trim(),
      synopsis: synopsis.trim() || undefined,
      coverUrl: storedCoverUrl,
      hasLocalCover: hasLocalCover || undefined,
      coverSource:
        hasLocalCover && !storedCoverUrl
          ? 'manual'
          : isHttpsCoverUrl(storedCoverUrl)
            ? 'online'
            : editingBook?.coverSource,
      sources:
        validatedSources.length > 0 || Array.isArray(editingBook?.sources)
          ? validatedSources
          : undefined,
      shelves: selectedShelves,
      quotes: editingBook?.quotes || [],
      addedAt: editingBook ? editingBook.addedAt : now,
    });
  };

  // Manual Submit (routes all progress/status/date changes through updateBookProgress)
  const submitManualBook = async (confirmed: boolean = false, bypassDuplicateCheck: boolean = false) => {
    const baseBook = await buildManualCandidateBook();
    if (!baseBook) return;

    const parsedTotalPages = totalPages !== '' ? Math.max(0, Number(totalPages) || 0) : 0;
    const parsedPagesRead = pagesRead !== '' ? Math.max(0, Number(pagesRead) || 0) : 0;

    const progressChange: BookProgressChange = editingBook
      ? {
          ...(parsedTotalPages !== (editingBook.totalPages || 0)
            ? { totalPages: parsedTotalPages }
            : {}),
          ...(status !== editingBook.status ? { status } : {}),
          ...((startDate || undefined) !== editingBook.startDate ? { startDate } : {}),
          ...((finishDate || undefined) !== editingBook.finishDate ? { finishDate } : {}),
          confirmed,
        }
      : {
          totalPages: parsedTotalPages,
          pagesRead: parsedPagesRead,
          status,
          ...(startDate ? { startDate } : {}),
          ...(finishDate ? { finishDate } : {}),
          confirmed: true,
        };

    const res = updateBookProgress(baseBook, progressChange);
    if (res.needsConfirm) {
      setPendingConfirm(res);
      return;
    }

    if (!editingBook && !bypassDuplicateCheck && libraryBooks.length > 0) {
      const dupMatch = findExistingDuplicateMatch(res.book, libraryBooks);
      if (dupMatch) {
        setPendingDuplicate({ match: dupMatch, candidate: res.book });
        return;
      }
    }

    setPendingConfirm(null);
    setPendingDuplicate(null);
    if (!editingBook && onCommitQuickImport) {
      await onCommitQuickImport({
        addedBooks: [res.book],
        skippedDuplicates: 0,
        errorsCount: 0,
        coversLocalCount: res.book.hasLocalCover ? 1 : 0,
        durationMs: 0,
      });
      onClose();
      return;
    }

    onSaveBook(res.book);
    if (editingBook && res.changed) {
      showToast('Book updated successfully!', {
        durationMs: 8000,
        actionLabel: 'Undo',
        onAction: () => {
          onSaveBook(applyProgressUndo(res.book, res.undoSnapshot));
          showToast('Progress/status change undone');
        },
      });
    } else {
      showToast(editingBook ? 'Book updated successfully!' : 'Book added to library!');
    }
    onClose();
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitManualBook(false);
  };

  const handleStageManualToPreview = () => {
    if (!title.trim()) {
      showToast('Book title is required');
      return;
    }
    const parsedPages = totalPages !== '' ? Math.max(0, Number(totalPages) || 0) : 0;
    const parsedYear = publishedYear !== '' ? Number(publishedYear) : undefined;
    const genreMatch = suggestCategoryGenre(genre, existingGenres, `${title} ${synopsis}`);
    const shelfMatch =
      selectedShelves[0] || suggestShelfForBook(undefined, genreMatch, customShelves)?.id;

    const draft: NormalizedImportBookDraft = {
      title: title.trim(),
      author: author.trim(),
      isbn: isbn.trim(),
      publishedYear: parsedYear,
      totalPages: parsedPages,
      genre: genreMatch,
      series: series.trim() || undefined,
      synopsis: synopsis.trim().slice(0, 600) || undefined,
      coverUrl: isHttpsCoverUrl(coverUrl) ? coverUrl || undefined : undefined,
      rating: 0,
      suggestedShelfId: shelfMatch,
      sourceLabel: 'Manual',
    };

    stageDraftsIntoPreview([draft], { openPreview: true });
    setTitle('');
    setAuthor('');
    setIsbn('');
    setPublishedYear('');
    setTotalPages('');
    setSeries('');
    setSynopsis('');
    setCoverUrl(null);
  };

  // --- Shared Preview & Edit Final Commit ---
  const handleCommitPreviewImport = async () => {
    if (previewRows.length === 0 || isCommittingImport) return;
    const startMs = Date.now();
    setIsCommittingImport(true);

    const selectedRows = previewRows.filter((r) => r.include && r.title.trim() && !r.error);
    const skippedDuplicates = previewRows.filter(
      (r) => !r.include && r.duplicateKind !== 'none'
    ).length;
    const rowErrors = previewRows.filter((r) => r.include && (!r.title.trim() || r.error)).length;

    const targetShelfId =
      curatedListDraft?.enabled && curatedListDraft.title.trim()
        ? `shelf:custom_${uid()}`
        : undefined;

    const totalWork = selectedRows.length;
    setCommitProgress({
      done: 0,
      total: totalWork,
      stage: totalWork > 0 ? 'Downloading & compressing covers...' : 'Preparing library...',
    });

    const addedBooks: Book[] = [];
    let coversLocalCount = 0;
    let coverErrors = 0;

    try {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const BATCH_SIZE = 3;

      for (let i = 0; i < selectedRows.length; i += BATCH_SIZE) {
        const chunk = selectedRows.slice(i, i + BATCH_SIZE);
        const processed = await Promise.all(
          chunk.map(async (row): Promise<Book> => {
            const bookId = uid();
            const shelvesForBook = new Set<string>();
            if (row.selectedShelfId) shelvesForBook.add(row.selectedShelfId);
            if (targetShelfId) shelvesForBook.add(targetShelfId);

            const baseBook: Book = {
              id: bookId,
              title: row.title.trim(),
              author: row.author.trim(),
              genre: row.genre.trim() || 'Others',
              totalPages: Math.max(0, row.totalPages || 0),
              pagesRead: row.status === 'completed' ? Math.max(0, row.totalPages || 0) : 0,
              status: row.status,
              notes: '',
              rating: row.rating || 0,
              format: row.format,
              series: row.series?.trim() || undefined,
              publishedYear: row.publishedYear,
              isbn: row.isbn.trim() || undefined,
              synopsis: row.synopsis?.trim().slice(0, 600) || undefined,
              shelves: Array.from(shelvesForBook),
              addedAt: now,
              updatedAt: nowIso,
              deletedAt: null,
              purgedAt: null,
              quotes: [],
            };

            try {
              const withCover = await applyCoverForImportedBook(baseBook, row.coverUrl);
              if (withCover.coverStoredLocally) coversLocalCount += 1;
              return sanitizeImportedBookForLibraryJson(withCover.book);
            } catch {
              coverErrors += 1;
              return sanitizeImportedBookForLibraryJson({
                ...baseBook,
                coverUrl: isHttpsCoverUrl(row.coverUrl) ? row.coverUrl || null : null,
              });
            }
          })
        );

        addedBooks.push(...processed);
        setCommitProgress({
          done: Math.min(i + chunk.length, totalWork),
          total: totalWork,
          stage: 'Downloading & compressing covers...',
        });
      }

      let curatedShelf: Shelf | undefined;
      let linkedExistingBookIds: string[] = [];

      if (targetShelfId && curatedListDraft?.enabled && curatedListDraft.title.trim()) {
        const duplicateExistingIds = previewRows
          .filter((r) => !r.include && r.duplicateBookId)
          .map((r) => r.duplicateBookId!)
          .filter(Boolean);

        const built = buildCuratedShelfFromImportedBooks({
          shelfId: targetShelfId,
          listTitle: curatedListDraft.title,
          sourceNote: curatedListDraft.sourceNote,
          importedBooks: addedBooks,
          duplicateBookIds: duplicateExistingIds,
          now,
        });
        curatedShelf = built.shelf;
        linkedExistingBookIds = duplicateExistingIds;
      }

      const payload: QuickImportCommitPayload = {
        addedBooks,
        skippedDuplicates,
        errorsCount: rowErrors + coverErrors,
        coversLocalCount,
        durationMs: Math.max(0, Date.now() - startMs),
        curatedShelf,
        linkedExistingBookIds,
      };

      if (onCommitQuickImport) {
        await onCommitQuickImport(payload);
      } else if (onImportBooks) {
        onImportBooks(addedBooks);
        showToast(
          `Added ${addedBooks.length}, skipped ${skippedDuplicates} duplicates, ${rowErrors} errors`
        );
      } else {
        addedBooks.forEach((b) => onSaveBook(b));
        showToast(
          `Added ${addedBooks.length}, skipped ${skippedDuplicates} duplicates, ${rowErrors} errors`
        );
      }

      onClose();
    } catch {
      showToast('Import failed. No changes were saved.');
    } finally {
      setIsCommittingImport(false);
      setCommitProgress(null);
    }
  };

  // --- BookDrop Batch File Parsing & Ingestion ---
  const parseFileName = (
    name: string
  ): { title: string; author: string; format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback' } => {
    const ext = name.split('.').pop()?.toLowerCase() || '';
    let fmt: 'epub' | 'pdf' | 'cbz' | 'txt' | 'paperback' = 'epub';
    if (ext === 'pdf') fmt = 'pdf';
    else if (ext === 'cbz' || ext === 'cbr') fmt = 'cbz';
    else if (ext === 'txt') fmt = 'txt';

    const base = name.replace(/\.[^/.]+$/, '').replace(/[_\-\.]+/g, ' ').trim();
    let authorName = '';
    let bookTitle = base;

    if (base.includes(' by ')) {
      const parts = base.split(' by ');
      bookTitle = parts[0].trim();
      authorName = parts[1].trim();
    } else if (base.includes(' - ')) {
      const parts = base.split(' - ');
      if (parts.length >= 2) {
        authorName = parts[0].trim();
        bookTitle = parts[1].trim();
      }
    }

    return { title: bookTitle, author: authorName, format: fmt };
  };

  const handleFiles = async (files: FileList | File[]) => {
    const newItems: DroppedItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const parsed = parseFileName(file.name);
      const item: DroppedItem = {
        id: uid(),
        file,
        rawName: file.name,
        title: parsed.title,
        author: parsed.author,
        format: parsed.format,
        pageCount: parsed.format === 'cbz' ? 180 : 320,
        genre: 'Classics',
        status: 'pending',
      };
      newItems.push(item);
    }

    setIngestItems((prev) => [...prev, ...newItems]);

    for (const item of newItems) {
      enrichItemMetadata(item.id, item.title, item.author);
    }
  };

  const enrichItemMetadata = async (id: string, itemTitle: string, itemAuthor: string) => {
    setIngestItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, status: 'searching' } : it))
    );

    const query = `${itemTitle} ${itemAuthor}`.trim();
    const results = await searchGoogleBooks(query, 1);

    if (results.length > 0) {
      const best = results[0];
      let compressedCover = best.coverUrl;
      if (best.coverUrl) {
        try {
          const comp = await compressCoverUrl(best.coverUrl);
          if (comp) compressedCover = comp;
        } catch {}
      }

      setIngestItems((prev) =>
        prev.map((it) => {
          if (it.id !== id) return it;
          return {
            ...it,
            title: best.title || it.title,
            author: best.authors || it.author,
            coverUrl: compressedCover || it.coverUrl,
            sourceCoverUrl: isHttpsCoverUrl(best.coverUrl) ? best.coverUrl : it.sourceCoverUrl,
            pageCount: best.pageCount || it.pageCount,
            genre: best.genre || it.genre,
            synopsis: best.description || it.synopsis,
            publisher: best.publisher || it.publisher,
            status: 'ready',
          };
        })
      );
    } else {
      setIngestItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, status: 'ready' } : it))
      );
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveIngestItem = (id: string) => {
    setIngestItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleImportAllIngested = async () => {
    if (ingestItems.length === 0) return;
    setIsIngesting(true);
    showToast(`Importing ${ingestItems.length} book${ingestItems.length > 1 ? 's' : ''}...`);

    try {
      const readyBooks: Book[] = [];
      let coversLocal = 0;
      for (const item of ingestItems) {
        const bookId = uid();
        const finalPages = item.pageCount || 280;

        const idbOk = isBookAssetsAvailable();
        let storedCoverUrl: string | undefined = item.coverUrl || undefined;
        let hasLocalCover = false;

        if (isDataCoverUrl(item.coverUrl) && idbOk) {
          try {
            await setBookCover(bookId, item.coverUrl!);
            hasLocalCover = true;
            coversLocal += 1;
            storedCoverUrl = isHttpsCoverUrl(item.sourceCoverUrl)
              ? item.sourceCoverUrl || undefined
              : undefined;
          } catch {}
        }

        readyBooks.push(
          sanitizeImportedBookForLibraryJson({
            id: bookId,
            title: item.title || item.rawName,
            author: item.author || '',
            genre: item.genre || 'Others',
            format: item.format,
            status: 'planned' as BookStatus,
            totalPages: finalPages,
            pagesRead: 0,
            notes: '',
            rating: 0,
            coverUrl: storedCoverUrl,
            hasLocalCover: hasLocalCover || undefined,
            coverSource: isHttpsCoverUrl(storedCoverUrl)
              ? 'online'
              : hasLocalCover
                ? 'manual'
                : undefined,
            synopsis: item.synopsis || undefined,
            publisher: item.publisher || undefined,
            addedAt: Date.now(),
            quotes: [],
          })
        );
      }

      if (onCommitQuickImport) {
        await onCommitQuickImport({
          addedBooks: readyBooks,
          skippedDuplicates: 0,
          errorsCount: 0,
          coversLocalCount: coversLocal,
          durationMs: 0,
        });
      } else if (onImportBooks) {
        onImportBooks(readyBooks);
        showToast(
          `Successfully added ${readyBooks.length} book${readyBooks.length > 1 ? 's' : ''} to library!`
        );
      } else {
        readyBooks.forEach((b) => onSaveBook(b));
        showToast(
          `Successfully added ${readyBooks.length} book${readyBooks.length > 1 ? 's' : ''} to library!`
        );
      }
      onClose();
    } catch {
      showToast('Error importing books.');
    } finally {
      setIsIngesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-xs select-none">
      <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] sm:rounded-[32px] w-full max-w-3xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--surface2)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              title="Back"
              className="m3-press min-h-[44px] min-w-[44px] rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <M3ShapeBadge shape="clover4" className="w-9 h-9 shrink-0">
              {editingBook ? (
                <PenTool className="w-4 h-4 text-[var(--amber)]" />
              ) : (
                <BookOpen className="w-4 h-4 text-[var(--amber)]" />
              )}
            </M3ShapeBadge>
            <div className="min-w-0">
              <h2 className="font-serif-title font-bold text-sm sm:text-base text-[var(--text)] truncate">
                {editingBook ? 'Edit Book Details' : 'Add Books Fast'}
              </h2>
              <p className="text-[11px] text-[var(--text3)] truncate">
                {editingBook
                  ? 'Update book metadata, links, and cover'
                  : 'Search catalogs, paste AI JSON, or add manually with one preview before saving'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!editingBook && previewRows.length > 0 && activeTab !== 'preview' && (
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className="m3-press min-h-[38px] px-3 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0"
              >
                Preview ({previewRows.length})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="m3-press min-h-[44px] min-w-[44px] rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface3)] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Selector Tabs (when adding new books and not on preview screen) */}
        {!editingBook && activeTab !== 'preview' && (
          <div className="flex items-center overflow-x-auto border-b border-[var(--border)] bg-[var(--surface)] px-3 sm:px-4 py-2 gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('lookup')}
              className={`m3-press min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'lookup'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search Online</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`m3-press min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'ai'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>AI Prompt & Paste</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('manual')}
              className={`m3-press min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'manual'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Manual</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ingest')}
              className={`m3-press min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'ingest'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                  : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Files</span>
              {ingestItems.length > 0 && (
                <span className="text-[10px] bg-[var(--surface)] text-[var(--amber)] px-1.5 rounded-full font-bold tabular-nums">
                  {ingestItems.length}
                </span>
              )}
            </button>
          </div>
        )}

        {/* WAY 1: Search Open Library & Google Books */}
        {!editingBook && activeTab === 'lookup' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <form onSubmit={handleCatalogSearch} className="space-y-2">
                <label className="block font-semibold text-[var(--text2)]">
                  Title, Author, or ISBN (Open Library + Google Books)
                </label>
                <div className="flex gap-2">
                  <div className="flex-1 flex items-center gap-2 bg-[var(--surface2)] border border-[var(--border)] focus-within:border-[var(--amber)] rounded-xl px-3">
                    <Search className="w-4 h-4 text-[var(--text3)] shrink-0" />
                    <input
                      type="search"
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder="e.g. Dune Frank Herbert or 9780143127741"
                      className="w-full py-2.5 bg-transparent text-xs text-[var(--text)] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isCatalogSearching || catalogQuery.trim().length < 2}
                    className="m3-press min-h-[44px] px-4 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {isCatalogSearching ? (
                      <M3ExpressiveLoader size="sm" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    <span>Search</span>
                  </button>
                </div>
              </form>

              {catalogError && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{catalogError}</span>
                </div>
              )}

              {isCatalogSearching && (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-[var(--text3)]">
                  <M3ExpressiveLoader size="md" className="text-[var(--amber)]" />
                  <span>Searching Open Library & Google Books...</span>
                </div>
              )}

              {!isCatalogSearching && catalogResults.length > 0 && (
                <div className="space-y-2">
                  {catalogResults.map((cand) => {
                    const dupCheck = detectBatchDuplicates(
                      [
                        {
                          title: cand.title,
                          author: cand.author,
                          isbn: cand.isbn,
                          totalPages: cand.pages,
                          genre: cand.genre,
                          rating: cand.rating ?? 0,
                        },
                      ],
                      libraryBooks
                    )[0];
                    const inLib = dupCheck?.duplicateKind !== 'none';

                    return (
                      <div
                        key={cand.id}
                        className="p-3 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] flex items-start gap-3"
                      >
                        <div className="w-11 h-16 rounded-lg overflow-hidden bg-[var(--surface3)] border border-[var(--border)] shrink-0 flex items-center justify-center">
                          {cand.coverUrl ? (
                            <img
                              src={cand.coverUrl}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <BookOpen className="w-4 h-4 text-[var(--text3)]" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-xs text-[var(--text)] leading-snug">
                              {cand.title}
                            </span>
                            {inLib && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300">
                                In Library
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text2)] truncate">
                            {cand.author || 'Unknown Author'}
                          </div>
                          <div className="text-[10px] text-[var(--text3)] tabular-nums">
                            {cand.source}
                            {cand.year ? ` · ${cand.year}` : ''}
                            {cand.pages > 0 ? ` · ${cand.pages}p` : ''}
                            {cand.isbn ? ` · ISBN ${cand.isbn}` : ''}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStageCatalogCandidate(cand, false)}
                            className="m3-press min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-semibold cursor-pointer whitespace-nowrap"
                          >
                            + Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStageCatalogCandidate(cand, true)}
                            className="m3-press min-h-[38px] px-3 py-1.5 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold cursor-pointer whitespace-nowrap"
                          >
                            Select & Edit
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {!isCatalogSearching && catalogResults.length === 0 && !catalogError && (
                <div className="py-10 text-center space-y-2 text-[var(--text3)]">
                  <Globe className="w-8 h-8 mx-auto opacity-50" />
                  <p className="font-semibold text-[var(--text2)]">
                    Search Open Library & Google Books
                  </p>
                  <p className="text-[11px] max-w-md mx-auto">
                    Look up any book by title, author, or ISBN, then edit category, shelf, and details in the unified preview screen before saving.
                  </p>
                </div>
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-[var(--border)] bg-[var(--surface2)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="m3-press min-h-[44px] px-4 py-2 rounded-full bg-[var(--surface)] text-[var(--text2)] font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              {previewRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className="m3-press min-h-[44px] px-5 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer whitespace-nowrap"
                >
                  Open Preview ({previewRows.length})
                </button>
              )}
            </div>
          </div>
        )}

        {/* WAY 2: AI Prompt Template + Paste JSON Result */}
        {!editingBook && activeTab === 'ai' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="p-3.5 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-[var(--text)] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[var(--amber)]" />
                    <span>1. Copy AI Prompt Template</span>
                  </div>
                  <p className="text-[11px] text-[var(--text3)]">
                    Paste this prompt into any AI assistant with your book title, photo notes, or reading list. It forces strict JSON output ready for import (up to 200 books).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAiPrompt}
                  className="m3-press min-h-[44px] px-4 py-2 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPrompt ? 'Copied!' : 'Copy AI Prompt'}</span>
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-bold text-[var(--text)]">
                    2. Paste JSON Result (1 book, array, or curated list)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClipboardPaste}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      <span>Paste</span>
                    </button>
                    {aiPasteInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setAiPasteInput('');
                          setAiPasteError(null);
                        }}
                        className="text-[11px] text-[var(--text3)] hover:text-red-400 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  rows={9}
                  value={aiPasteInput}
                  onChange={(e) => {
                    setAiPasteInput(e.target.value);
                    if (aiPasteError) setAiPasteError(null);
                  }}
                  placeholder={`{\n  "list_title": "Must-Read Thinking Books",\n  "source": "Recommended by AI",\n  "books": [\n    { "title": "Thinking, Fast and Slow", "author": "Daniel Kahneman", "pages": 499, "year": 2011 }\n  ]\n}`}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-2xl p-3 font-mono text-[11px] text-[var(--text)] outline-none resize-y"
                />

                {aiPasteError && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-red-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{aiPasteError}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-[var(--border)] bg-[var(--surface2)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="m3-press min-h-[44px] px-4 py-2 rounded-full bg-[var(--surface)] text-[var(--text2)] font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleParseAiPaste}
                disabled={!aiPasteInput.trim()}
                className="m3-press min-h-[44px] px-5 py-2 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <ListFilter className="w-4 h-4" />
                <span>Validate & Preview</span>
              </button>
            </div>
          </div>
        )}

        {/* WAY 3 & EDIT BOOK: Manual Form (all fields optional except Title) */}
        {activeTab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
            {/* Quick Online & AI Search Action Bar (helpful in Edit mode too) */}
            <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--amber)] flex items-center gap-1.5 text-xs">
                  <Sparkles className="w-3.5 h-3.5" /> Auto-Fill Metadata
                </span>
                <span className="text-[10px] text-[var(--text3)]">Google Books & Gemini AI</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOnlineSearch}
                  disabled={isOnlineSearching}
                  className="m3-press min-h-[38px] px-3.5 py-1.5 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)] text-[var(--text)] rounded-full font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isOnlineSearching ? (
                    <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                  ) : (
                    <Globe className="w-3 h-3 text-[var(--amber)]" />
                  )}
                  <span>Search Google Books</span>
                </button>
                <button
                  type="button"
                  onClick={handleAiAutofill}
                  disabled={isAiLoading}
                  className="m3-press min-h-[38px] px-3.5 py-1.5 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)] text-[var(--text)] rounded-full font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {isAiLoading ? (
                    <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                  ) : (
                    <Sparkles className="w-3 h-3 text-[var(--amber)]" />
                  )}
                  <span>Gemini AI Auto-Complete</span>
                </button>
              </div>

              {onlineResults.length > 0 && (
                <div className="mt-2 border-t border-[var(--border)] pt-2 space-y-1.5 max-h-48 overflow-y-auto">
                  <div className="text-[10px] text-[var(--text3)] font-bold uppercase tracking-wider">
                    Select a match to auto-fill:
                  </div>
                  {onlineResults.map((res, idx) => (
                    <div
                      key={idx}
                      onClick={() => handleApplySearchResult(res)}
                      className="p-2 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)] flex items-center gap-2.5 cursor-pointer transition-colors"
                    >
                      {res.coverUrl ? (
                        <img
                          src={res.coverUrl}
                          alt=""
                          className="w-7 h-10 object-cover rounded flex-shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-10 bg-[var(--surface2)] rounded flex items-center justify-center text-[10px] text-[var(--text3)]">
                          📖
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-[var(--text)] truncate">{res.title}</div>
                        <div className="text-[10px] text-[var(--text2)] truncate">
                          {res.authors || 'Unknown'}
                          {res.publishedYear ? ` · ${res.publishedYear}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="px-2 py-1 text-[10px] bg-[var(--amber)] text-[var(--amber-contrast)] font-bold rounded-md"
                      >
                        Apply
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Core Fields: Title required, Author optional */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">
                  Book Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dune"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">
                  Author <span className="text-[10px] text-[var(--text3)]">(optional)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. Frank Herbert"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>
            </div>

            {/* Series & ISBN */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="font-semibold text-[var(--text2)] block mb-1">Series</label>
                <input
                  type="text"
                  placeholder="e.g. The Dune Chronicles"
                  value={series}
                  onChange={(e) => setSeries(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Book #</label>
                <input
                  type="number"
                  placeholder="1"
                  min="0"
                  step="0.5"
                  value={seriesIndex}
                  onChange={(e) => setSeriesIndex(e.target.value ? Number(e.target.value) : '')}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">ISBN</label>
                <input
                  type="text"
                  placeholder="Optional ISBN"
                  value={isbn}
                  onChange={(e) => setIsbn(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none font-mono"
                />
              </div>
            </div>

            {/* Genre & Format & Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Genre</label>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none cursor-pointer"
                >
                  <option value="">Auto / Others</option>
                  {GLOBAL_GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                  {genre && !GLOBAL_GENRES.includes(genre as any) && (
                    <option value={genre}>{genre}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Format</label>
                <select
                  value={format}
                  onChange={(e: any) => setFormat(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                >
                  <option value="paperback">Paperback / Physical</option>
                  <option value="epub">EPUB E-Book</option>
                  <option value="pdf">PDF Document</option>
                  <option value="cbz">CBZ / Comic</option>
                  <option value="txt">Plain Text / TXT</option>
                  <option value="audio">Audiobook</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Reading Status</label>
                <select
                  value={status}
                  onChange={(e: any) => setStatus(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none font-semibold text-[var(--amber)]"
                >
                  <option value="planned">Want to Read</option>
                  <option value="reading">Reading Now</option>
                  <option value="completed">Completed</option>
                  <option value="paused">On Hold</option>
                </select>
              </div>
            </div>

            {/* Pages & Progress */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Total Pages</label>
                <input
                  type="number"
                  min="0"
                  placeholder="Optional"
                  value={totalPages}
                  onChange={(e) => setTotalPages(e.target.value ? Number(e.target.value) : '')}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">
                  Pages Read{' '}
                  {editingBook && (
                    <span className="text-[9px] text-[var(--text3)]">(via Update progress)</span>
                  )}
                </label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={pagesRead}
                  disabled={Boolean(editingBook)}
                  onChange={(e) => setPagesRead(e.target.value ? Number(e.target.value) : '')}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Published Year</label>
                <input
                  type="number"
                  placeholder="Optional"
                  value={publishedYear}
                  onChange={(e) => setPublishedYear(e.target.value ? Number(e.target.value) : '')}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-[var(--text2)] block mb-1">Publisher</label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={publisher}
                  onChange={(e) => setPublisher(e.target.value)}
                  className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none"
                />
              </div>
            </div>

            {/* Cover Image Upload */}
            <div className="pt-1">
              <label className="font-semibold text-[var(--text2)] block mb-1">Book Cover Image</label>
              <label className="flex items-center gap-2 p-3 bg-[var(--surface2)] border border-dashed border-[var(--border)] hover:border-[var(--amber)] rounded-lg cursor-pointer transition-colors">
                {coverUrl ? (
                  <div className="w-8 h-11 rounded overflow-hidden flex-shrink-0 bg-black">
                    <img
                      src={coverUrl}
                      alt="Cover preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <Image className="w-5 h-5 text-[var(--amber)] flex-shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[var(--text)] truncate">
                    {isCompressingCover
                      ? 'Compressing cover...'
                      : coverUrl
                        ? 'Change Cover'
                        : 'Choose Cover Image'}
                  </div>
                  <div className="text-[9px] text-[var(--text3)]">
                    Auto-resized 200x300 WebP (max 20 KB)
                  </div>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverFileSelect}
                  className="hidden"
                />
              </label>
            </div>

            {/* Links (book.sources) */}
            <BookSourcesEditor
              rows={sourceRows}
              onChange={setSourceRows}
              autoFocusEmpty={initialFocusSection === 'links'}
            />

            {/* Synopsis */}
            <div>
              <label className="font-semibold text-[var(--text2)] block mb-1">
                Synopsis / Premise
              </label>
              <textarea
                rows={2}
                placeholder="Optional brief overview..."
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2.5 text-xs text-[var(--text)] outline-none resize-y"
              />
            </div>

            {/* Curated Lists Picker */}
            {shelves && shelves.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-[var(--text2)] flex items-center gap-1.5 text-xs">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>Curated Lists</span>
                  </label>
                  <span className="text-[10px] text-[var(--text3)] font-normal">
                    {selectedShelves.length} selected
                  </span>
                </div>

                {selectedShelves.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2 bg-[var(--surface2)] rounded-lg border border-[var(--border)] max-h-[90px] overflow-y-auto">
                    {selectedShelves.map((shelfId) => {
                      const shelf = shelves.find((s) => s.id === shelfId);
                      if (!shelf) return null;
                      return (
                        <span
                          key={shelf.id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[var(--amber)] text-black shadow-xs max-w-full"
                        >
                          <span className="shrink-0">{shelf.icon || '📚'}</span>
                          <span className="truncate max-w-[180px]">{shelf.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedShelves((prev) => prev.filter((id) => id !== shelf.id))
                            }
                            className="ml-0.5 hover:bg-black/20 p-0.5 rounded cursor-pointer"
                            title="Remove book from this curated list"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val && !selectedShelves.includes(val)) {
                      setSelectedShelves((prev) => [...prev, val]);
                    }
                  }}
                  className="w-full bg-[var(--surface2)] text-[var(--text)] text-xs border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-2 outline-none cursor-pointer"
                >
                  <option value="" disabled>
                    + Add to Curated List...
                  </option>
                  {shelves.map((shelf) => {
                    const isSelected = selectedShelves.includes(shelf.id);
                    return (
                      <option key={shelf.id} value={shelf.id} disabled={isSelected}>
                        {isSelected ? '✓ ' : ''}
                        {shelf.icon || '📚'} {shelf.name}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            {/* Duplicate Match Prompt */}
            {pendingDuplicate && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-xs text-[var(--text)] leading-relaxed min-w-0">
                    <div className="font-bold">Already in your library</div>
                    <div className="text-[var(--text2)] mt-0.5 truncate">
                      {pendingDuplicate.match.book.title}
                      {pendingDuplicate.match.book.author
                        ? ` — ${pendingDuplicate.match.book.author}`
                        : ''}
                    </div>
                    <div className="text-[11px] text-[var(--text3)] mt-0.5">
                      {pendingDuplicate.match.confidenceLabel} · {pendingDuplicate.match.book.status}
                      {pendingDuplicate.match.book.totalPages > 0
                        ? ` · ${pendingDuplicate.match.book.pagesRead || 0}/${pendingDuplicate.match.book.totalPages} pp`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {onOpenExistingBook && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = pendingDuplicate.match.book.id;
                        setPendingDuplicate(null);
                        onClose();
                        onOpenExistingBook(targetId);
                      }}
                      className="m3-press px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold cursor-pointer"
                    >
                      Open
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void submitManualBook(true, true)}
                    className="m3-press px-3 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
                  >
                    Add anyway
                  </button>
                  {onMergeCandidateIntoExisting && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = pendingDuplicate.match.book.id;
                        const candidate = pendingDuplicate.candidate;
                        setPendingDuplicate(null);
                        void Promise.resolve(onMergeCandidateIntoExisting(targetId, candidate)).then(() => {
                          onClose();
                        });
                      }}
                      className="m3-press px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                    >
                      Merge
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Drop Confirmation Dialog */}
            {pendingConfirm && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-[var(--text)] leading-relaxed">
                    Confirm progress drop from{' '}
                    <strong className="font-mono">
                      {pendingConfirm.oldPages} pages ({pendingConfirm.oldPercent}%)
                    </strong>{' '}
                    to{' '}
                    <strong className="font-mono text-amber-300">
                      {pendingConfirm.newPages} pages ({pendingConfirm.newPercent}%)
                    </strong>
                    ?
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingConfirm(null)}
                    className="m3-press px-3 py-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitManualBook(true)}
                    className="m3-press px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
                  >
                    Confirm Save
                  </button>
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                className="m3-press min-h-[44px] px-4 py-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] rounded-full font-semibold cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
              <div className="flex items-center gap-2">
                {!editingBook && (
                  <button
                    type="button"
                    onClick={handleStageManualToPreview}
                    className="m3-press min-h-[44px] px-4 py-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-bold rounded-full cursor-pointer whitespace-nowrap"
                  >
                    Stage to Preview
                  </button>
                )}
                <button
                  type="submit"
                  className="m3-press min-h-[44px] px-5 py-2 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold rounded-full shadow-sm cursor-pointer whitespace-nowrap"
                >
                  {editingBook ? 'Save Changes' : 'Add Book'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* SHARED PREVIEW & EDIT SCREEN */}
        {!editingBook && activeTab === 'preview' && (
          <ImportPreviewPanel
            rows={previewRows}
            onChangeRows={setPreviewRows}
            curatedListDraft={curatedListDraft}
            onChangeCuratedListDraft={setCuratedListDraft}
            availableGenres={existingGenres}
            customShelves={customShelves}
            libraryBooks={libraryBooks}
            onOpenExistingBook={
              onOpenExistingBook
                ? (bookId) => {
                    onClose();
                    onOpenExistingBook(bookId);
                  }
                : undefined
            }
            onMergeRowIntoExisting={
              onMergeCandidateIntoExisting
                ? async (existingBookId, row) => {
                    const now = Date.now();
                    const candidate: Book = {
                      id: `cand_${uid()}`,
                      title: row.title.trim(),
                      author: row.author.trim(),
                      genre: row.genre.trim() || 'Others',
                      totalPages: Math.max(0, row.totalPages || 0),
                      pagesRead: row.status === 'completed' ? Math.max(0, row.totalPages || 0) : 0,
                      status: row.status,
                      notes: '',
                      rating: row.rating || 0,
                      format: row.format,
                      series: row.series?.trim() || undefined,
                      publishedYear: row.publishedYear,
                      isbn: row.isbn.trim() || undefined,
                      synopsis: row.synopsis?.trim().slice(0, 600) || undefined,
                      coverUrl: row.coverUrl || undefined,
                      shelves: row.selectedShelfId ? [row.selectedShelfId] : [],
                      addedAt: now,
                      updatedAt: now,
                      deletedAt: null,
                      purgedAt: null,
                      quotes: [],
                    };
                    await onMergeCandidateIntoExisting(existingBookId, candidate);
                  }
                : undefined
            }
            isCommitting={isCommittingImport}
            commitProgress={commitProgress}
            onBack={() => setActiveTab('lookup')}
            onCancel={onClose}
            onConfirmImport={() => void handleCommitPreviewImport()}
          />
        )}

        {/* BOOKDROP BATCH FILE INGEST */}
        {!editingBook && activeTab === 'ingest' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs flex flex-col">
            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              onClick={() => dropFileInputRef.current?.click()}
              className={`p-6 sm:p-8 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center text-center transition-transform cursor-pointer ${
                dragActive
                  ? 'border-[var(--amber)] bg-[var(--amber)]/10 scale-[1.01]'
                  : 'border-[var(--border)] hover:border-[var(--amber)] bg-[var(--surface2)] hover:bg-[var(--surface3)]'
              }`}
            >
              <input
                ref={dropFileInputRef}
                type="file"
                multiple
                accept=".epub,.pdf,.cbz,.cbr,.txt"
                onChange={(e) => e.target.files && handleFiles(e.target.files)}
                className="hidden"
              />
              <div className="w-12 h-12 rounded-2xl bg-[var(--amber)]/15 border border-[var(--amber)]/30 flex items-center justify-center text-[var(--amber)] mb-3">
                <UploadCloud className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-sm text-[var(--text)] mb-1">
                Drop your E-Book files here, or{' '}
                <span className="text-[var(--amber)] underline">browse</span>
              </h3>
              <p className="text-[11px] text-[var(--text3)] max-w-sm">
                Supports <strong>EPUB, PDF, CBZ, and TXT</strong>. Filenames are parsed and enriched automatically.
              </p>
            </div>

            {ingestItems.length > 0 && (
              <div className="space-y-2 flex-1">
                <div className="flex items-center justify-between px-1">
                  <span className="font-bold text-[var(--text2)] text-xs">
                    Staged Books ({ingestItems.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setIngestItems([])}
                    className="text-[11px] text-red-400 hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {ingestItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-2.5 bg-[var(--surface2)] border border-[var(--border)] rounded-xl flex items-center gap-3"
                    >
                      {item.coverUrl ? (
                        <img
                          src={item.coverUrl}
                          alt=""
                          className="w-9 h-12 object-cover rounded-md flex-shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-12 rounded-md bg-[var(--surface3)] border border-[var(--border)] flex items-center justify-center text-xs text-[var(--amber)] flex-shrink-0">
                          {item.format.toUpperCase()}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          value={item.title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setIngestItems((prev) =>
                              prev.map((it) => (it.id === item.id ? { ...it, title: val } : it))
                            );
                          }}
                          placeholder="Title"
                          className="font-bold text-xs text-[var(--text)] bg-transparent outline-none w-full border-b border-transparent focus:border-[var(--amber)]"
                        />
                        <div className="flex items-center gap-2 mt-0.5">
                          <input
                            type="text"
                            value={item.author}
                            onChange={(e) => {
                              const val = e.target.value;
                              setIngestItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, author: val } : it))
                              );
                            }}
                            placeholder="Author"
                            className="text-[11px] text-[var(--text2)] bg-transparent outline-none w-36 border-b border-transparent focus:border-[var(--amber)]"
                          />
                          <span className="text-[10px] text-[var(--text3)] uppercase font-mono px-1.5 rounded bg-[var(--surface3)]">
                            {item.format}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        {item.status === 'searching' && (
                          <span className="flex items-center gap-1 text-[10px] text-[var(--amber)]">
                            <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />{' '}
                            Fetching...
                          </span>
                        )}
                        {item.status === 'ready' && (
                          <span className="flex items-center gap-1 text-[10px] text-emerald-500 font-semibold">
                            <CheckCircle2 className="w-3 h-3" /> Ready
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveIngestItem(item.id)}
                          className="m3-press p-1.5 text-[var(--text3)] hover:text-red-400 rounded-full hover:bg-[var(--surface3)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between mt-auto">
              <span className="text-[11px] text-[var(--text3)]">
                {ingestItems.length} book{ingestItems.length !== 1 ? 's' : ''} ready to ingest
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="m3-press min-h-[44px] px-4 py-2 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] rounded-full font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleImportAllIngested}
                  disabled={ingestItems.length === 0 || isIngesting}
                  className="m3-press min-h-[44px] px-5 py-2 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold rounded-full shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isIngesting ? (
                    <M3ExpressiveLoader size="sm" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  )}
                  <span>
                    Import {ingestItems.length > 0 ? `(${ingestItems.length}) Books` : 'to Library'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
