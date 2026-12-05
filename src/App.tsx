import React, { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import {
  loadBooks,
  saveBooks,
  loadTheme,
  saveTheme,
  loadReadingGoal,
  saveReadingGoal,
  hasSavedBooks,
  getSampleBooksAsync,
  loadShelves,
  saveShelves,
  uid,
} from './utils/storage';
import { deleteBookFile } from './utils/fileStore';
import { Book, ReadingGoal, ThemeMode, VocabWord, Shelf } from './types/book';
import { normalizeGenre } from './utils/genres';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { FilterPanel } from './components/FilterPanel';
import { StatsBar } from './components/StatsBar';
import { BookCardGrid } from './components/BookCardGrid';
import { BookCardList } from './components/BookCardList';
import { M3ShapeBadge } from './components/M3Shapes';
import type { ScreenView } from './components/SettingsModal';
import { AuthProvider } from './context/AuthContext';
import { Toast } from './components/Toast';
import { BookOpen, Edit2, Tag } from 'lucide-react';
import { PustakSyncPayload, SyncStatusBannerState } from './types/sync';
import { purgeExpiredTrash, ensureBookTimestamp, ensureShelfTimestamp, ensureVocabTimestamp } from './utils/syncMerge';
import { UnifiedSyncBackupCoordinator } from './components/UnifiedSyncBackupCoordinator';
import { useDrawerSwipe } from './hooks/useDrawerSwipe';
import {
  AppLogoId,
  applyAppLogoFavicon,
  getAppLogoOption,
  loadAppLogoId,
  saveAppLogoId,
} from './lib/appLogos';
import { AppLogoProvider } from './components/PushtakLogo';

// Lazy-loaded heavy modals & dedicated pages (excluded from initial JS bundle)
const AddBookModal = lazy(() => import('./components/AddBookModal').then((m) => ({ default: m.AddBookModal })));
const BookDetailPage = lazy(() => import('./components/BookDetailPage').then((m) => ({ default: m.BookDetailPage })));
const ReaderModal = lazy(() => import('./components/ReaderModal').then((m) => ({ default: m.ReaderModal })));
const ReadingGoalsModal = lazy(() => import('./components/ReadingGoalsModal').then((m) => ({ default: m.ReadingGoalsModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const ReadingInsightsModal = lazy(() => import('./components/ReadingInsightsModal').then((m) => ({ default: m.ReadingInsightsModal })));
const VocabPage = lazy(() => import('./components/VocabPage').then((m) => ({ default: m.VocabPage })));
const CuratedPage = lazy(() => import('./components/CuratedPage').then((m) => ({ default: m.CuratedPage })));
const GenresPage = lazy(() => import('./components/GenresPage').then((m) => ({ default: m.GenresPage })));
const BinPage = lazy(() => import('./components/BinPage').then((m) => ({ default: m.BinPage })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const IsbnScannerModal = lazy(() => import('./components/IsbnScannerModal').then((m) => ({ default: m.IsbnScannerModal })));

function PustakHubAppContent() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks());
  const [isSeedingLibrary, setIsSeedingLibrary] = useState<boolean>(() => !hasSavedBooks());
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [appLogoId, setAppLogoId] = useState<AppLogoId>(() => loadAppLogoId());
  const [readingGoal, setReadingGoal] = useState<ReadingGoal>(() => loadReadingGoal());
  const [shelves, setShelves] = useState<Shelf[]>(() => loadShelves());

  const [currentFilter, setCurrentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<string>('added');

  const [isCuratedPageOpen, setIsCuratedPageOpen] = useState(false);
  const [curatedInitialShelfId, setCuratedInitialShelfId] = useState<string | null>(null);
  const [isGenresPageOpen, setIsGenresPageOpen] = useState(false);
  const [genresInitialGenre, setGenresInitialGenre] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [swipeDrawerEnabled, setSwipeDrawerEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pustak_swipe_drawer_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('pustak_swipe_drawer_v1', String(swipeDrawerEnabled));
    } catch {}
  }, [swipeDrawerEnabled]);

  // Multi-dimensional filters
  const [personalRatingFilter, setPersonalRatingFilter] = useState<string>('all');
  const [goodreadsRatingFilter, setGoodreadsRatingFilter] = useState<string>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [genreFilter, setGenreFilter] = useState<string>('all');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState<boolean>(false);

  // Pagination Batching
  const [visibleCount, setVisibleCount] = useState<number>(30);

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalInitialTab, setAddModalInitialTab] = useState<'manual' | 'ingest'>('manual');
  const [addModalInitialFiles, setAddModalInitialFiles] = useState<File[]>([]);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [readingBook, setReadingBook] = useState<Book | null>(null);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialScreen, setSettingsInitialScreen] = useState<ScreenView>('main');
  const [isInsightsOpen, setIsInsightsOpen] = useState(false);
  const [isVocabOpen, setIsVocabOpen] = useState(false);
  const [isBinOpen, setIsBinOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isIsbnScannerOpen, setIsIsbnScannerOpen] = useState(false);
  const [syncBanner, setSyncBanner] = useState<SyncStatusBannerState>({
    status: 'idle',
    lastMessage: 'Ready',
  });

  const [customVocabWords, setCustomVocabWords] = useState<VocabWord[]>(() => {
    try {
      const raw = localStorage.getItem('folio_vocab_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('folio_vocab_v1', JSON.stringify(customVocabWords));
    } catch {}
  }, [customVocabWords]);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const isFirstBooksRender = useRef(true);

  useEffect(() => {
    if (isFirstBooksRender.current) {
      isFirstBooksRender.current = false;
      return;
    }
    saveBooks(books);
  }, [books]);

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveAppLogoId(appLogoId);
    applyAppLogoFavicon(appLogoId);
  }, [appLogoId]);

  useEffect(() => {
    saveShelves(shelves);
  }, [shelves]);

  // Live Cross-Window / Multi-Tab Synchronization
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('pustak_books')) {
        setBooks(loadBooks());
      } else if (e.key.startsWith('pustak_shelves')) {
        setShelves(loadShelves());
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  // Load curated starter library asynchronously only when localStorage is empty
  useEffect(() => {
    if (hasSavedBooks()) {
      setIsSeedingLibrary(false);
      return;
    }
    let isMounted = true;
    getSampleBooksAsync()
      .then((defaults) => {
        if (isMounted && defaults.length > 0) {
          setBooks((prev) => (prev.length > 0 ? prev : defaults));
        }
      })
      .finally(() => {
        if (isMounted) setIsSeedingLibrary(false);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Auto-purge items older than 30 days from Bin on startup
  useEffect(() => {
    const purged = purgeExpiredTrash(books, shelves, customVocabWords, 30);
    if (purged.purgedCount > 0) {
      setBooks(purged.books);
      setShelves(purged.shelves);
      setCustomVocabWords(purged.vocabWords);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 2800);
  }, []);

  const activeBooks = useMemo(() => books.filter((b) => !b.deletedAt), [books]);
  const trashedBooks = useMemo(() => books.filter((b) => Boolean(b.deletedAt)), [books]);
  const activeShelves = useMemo(() => shelves.filter((s) => !s.deletedAt), [shelves]);
  const trashedShelves = useMemo(() => shelves.filter((s) => Boolean(s.deletedAt)), [shelves]);

  const handleApplyMergedPayload = useCallback((merged: PustakSyncPayload) => {
    if (Array.isArray(merged.books)) {
      setBooks(merged.books);
      saveBooks(merged.books);
    }
    if (Array.isArray(merged.shelves) && merged.shelves.length > 0) {
      setShelves(merged.shelves);
      saveShelves(merged.shelves);
    }
    if (Array.isArray(merged.vocabWords)) {
      setCustomVocabWords(merged.vocabWords);
    }
    if (merged.readingGoal) {
      setReadingGoal(merged.readingGoal);
      saveReadingGoal(merged.readingGoal);
    }
    if (merged.appLogoId) {
      const opt = getAppLogoOption(merged.appLogoId);
      setAppLogoId(opt.id);
    }
  }, []);

  const handleAddShelf = (name: string, icon: string = '📚', description?: string) => {
    if (!name.trim()) return;
    const nowIso = new Date().toISOString();
    const newShelf: Shelf = {
      id: `shelf:custom_${uid()}`,
      name: name.trim(),
      icon,
      description,
      createdAt: Date.now(),
      updatedAt: nowIso,
      deletedAt: null,
    };
    setShelves((prev) => [...prev, newShelf]);
    showToast(`Created Curated List "${newShelf.name}" ${icon}`);
  };

  const handleToggleBookInShelf = (bookId: string, shelfId: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b;
        const current = b.shelves || [];
        const next = current.includes(shelfId)
          ? current.filter((s) => s !== shelfId)
          : [...current, shelfId];
        return { ...b, shelves: next, updatedAt: nowIso };
      })
    );
  };

  const handleSelectFilter = (filter: string) => {
    setIsVocabOpen(false);
    setIsCuratedPageOpen(false);
    setIsGenresPageOpen(false);
    setIsBinOpen(false);
    setCurrentFilter(filter);
  };

  const handleOpenVocab = () => {
    setIsCuratedPageOpen(false);
    setIsGenresPageOpen(false);
    setIsBinOpen(false);
    setIsVocabOpen(true);
  };

  const handleOpenCurated = (shelfId?: string) => {
    setIsVocabOpen(false);
    setIsGenresPageOpen(false);
    setIsBinOpen(false);
    setCuratedInitialShelfId(shelfId ?? null);
    setIsCuratedPageOpen(true);
  };

  const handleOpenGenres = (genre?: string) => {
    setIsVocabOpen(false);
    setIsCuratedPageOpen(false);
    setIsBinOpen(false);
    setGenresInitialGenre(genre ?? null);
    setIsGenresPageOpen(true);
  };

  const handleOpenBin = () => {
    setIsVocabOpen(false);
    setIsCuratedPageOpen(false);
    setIsGenresPageOpen(false);
    setIsBinOpen(true);
  };

  const handleUpdateShelf = (updated: Shelf) => {
    const stamped: Shelf = { ...updated, updatedAt: new Date().toISOString() };
    setShelves((prev) => {
      const next = prev.map((s) => (s.id === stamped.id ? stamped : s));
      saveShelves(next);
      return next;
    });
    showToast(`Updated Curated List "${updated.name}"`);
  };

  // Soft-delete shelf with deletedAt tombstone for 30-day Bin & LWW sync
  const handleDeleteShelf = (shelfId: string) => {
    const nowIso = new Date().toISOString();
    setShelves((prev) => {
      const next = prev.map((s) =>
        s.id === shelfId ? { ...s, deletedAt: nowIso, updatedAt: nowIso } : s
      );
      saveShelves(next);
      return next;
    });
    if (currentFilter === shelfId) {
      setCurrentFilter('all');
    }
    showToast('Moved Curated List to 30-day Bin');
  };

  const handleRestoreShelf = (shelfId: string) => {
    const nowIso = new Date().toISOString();
    setShelves((prev) => {
      const next = prev.map((s) =>
        s.id === shelfId ? { ...s, deletedAt: null, updatedAt: nowIso } : s
      );
      saveShelves(next);
      return next;
    });
    showToast('Curated List restored from Bin');
  };

  const handleDeleteShelfForever = (shelfId: string) => {
    setShelves((prev) => {
      const next = prev.filter((s) => s.id !== shelfId);
      saveShelves(next);
      return next;
    });
    setBooks((prev) =>
      prev.map((b) => ({
        ...b,
        shelves: b.shelves ? b.shelves.filter((s) => s !== shelfId) : [],
      }))
    );
    showToast('Curated List permanently deleted');
  };

  const handleRenameGenre = (oldGenre: string, newGenre: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) => {
      const updated = prev.map((b) =>
        normalizeGenre(b.genre) === normalizeGenre(oldGenre) || b.genre === oldGenre
          ? { ...b, genre: newGenre, updatedAt: nowIso }
          : b
      );
      saveBooks(updated);
      return updated;
    });
    setCurrentFilter(`genre:${newGenre}`);
    showToast(`Renamed genre "${oldGenre}" to "${newGenre}"`);
  };

  const handleDeleteGenre = (genreName: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) => {
      const updated = prev.map((b) =>
        normalizeGenre(b.genre) === normalizeGenre(genreName) || b.genre === genreName
          ? { ...b, genre: 'Others', updatedAt: nowIso }
          : b
      );
      saveBooks(updated);
      return updated;
    });
    setCurrentFilter('all');
    showToast(`Deleted genre "${genreName}"`);
  };

  const handleOpenSettings = (screen: ScreenView = 'main') => {
    setSettingsInitialScreen(screen);
    setIsSettingsOpen(true);
  };

  const handleOpenAddModal = (tab: 'manual' | 'ingest' = 'manual', files: File[] = []) => {
    setEditingBook(null);
    setAddModalInitialTab(tab);
    setAddModalInitialFiles(files);
    setIsAddModalOpen(true);
  };

  // Window drag-and-drop listener (opens unified AddBookModal in ingest tab)
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => {
      e.preventDefault();
    };
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        handleOpenAddModal('ingest', Array.from(e.dataTransfer.files));
      }
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, []);

  // Counts & Genres computation with Curated Lists (active non-deleted items only)
  const counts = useMemo(() => {
    const map: Record<string, number> = {
      all: activeBooks.length,
      reading: 0,
      planned: 0,
      completed: 0,
      paused: 0,
    };
    activeShelves.forEach((s) => {
      map[s.id] = 0;
    });

    activeBooks.forEach((b) => {
      if (map[b.status] !== undefined) map[b.status]++;

      if (b.shelves && Array.isArray(b.shelves)) {
        b.shelves.forEach((sId) => {
          map[sId] = (map[sId] || 0) + 1;
        });
      }
    });
    return map;
  }, [activeBooks, activeShelves]);

  const completedPagesCount = useMemo(() => {
    return activeBooks.reduce((sum, b) => {
      if (b.status === 'completed') {
        return sum + (b.totalPages || b.pagesRead || 0);
      }
      return sum + (b.pagesRead || 0);
    }, 0);
  }, [activeBooks]);

  const genres = useMemo(() => {
    const map: Record<string, number> = {};
    activeBooks.forEach((b) => {
      if (b.genre) {
        const norm = normalizeGenre(b.genre);
        map[norm] = (map[norm] || 0) + 1;
      }
    });
    return map;
  }, [activeBooks]);

  // Calibre-Web Series List
  const seriesList = useMemo(() => {
    const map: Record<string, number> = {};
    activeBooks.forEach((b) => {
      if (b.series) {
        map[b.series] = (map[b.series] || 0) + 1;
      }
    });
    return Object.entries(map)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [activeBooks]);

  // BookWise Vocabulary Words combined
  const combinedVocabWords = useMemo(() => {
    const map = new Map<string, VocabWord>();
    activeBooks.forEach((b) => {
      b.vocabWords?.forEach((v) => {
        if (!v.deletedAt) map.set(v.id, v);
      });
    });
    customVocabWords.forEach((v) => {
      if (!v.deletedAt) map.set(v.id, v);
    });
    return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [activeBooks, customVocabWords]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>();
    activeBooks.forEach((b) => {
      if (b.genre) set.add(normalizeGenre(b.genre));
    });
    return Array.from(set).sort();
  }, [activeBooks]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    activeBooks.forEach((b) => {
      if (b.startDate) set.add(b.startDate.substring(0, 4));
      if (b.publishedYear) set.add(String(b.publishedYear));
    });
    return Array.from(set).sort().reverse();
  }, [activeBooks]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (personalRatingFilter !== 'all') count++;
    if (goodreadsRatingFilter !== 'all') count++;
    if (yearFilter !== 'all') count++;
    if (genreFilter !== 'all') count++;
    return count;
  }, [personalRatingFilter, goodreadsRatingFilter, yearFilter, genreFilter]);

  const handleClearAllFilters = () => {
    setPersonalRatingFilter('all');
    setGoodreadsRatingFilter('all');
    setYearFilter('all');
    setGenreFilter('all');
    showToast('Reset all filters');
  };

  // Filtered & Sorted Books
  const filteredBooks = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    let result = activeBooks.filter((b) => {
      // Search
      if (
        q &&
        !b.title.toLowerCase().includes(q) &&
        !(b.author || '').toLowerCase().includes(q) &&
        !(b.genre || '').toLowerCase().includes(q) &&
        !(b.series || '').toLowerCase().includes(q)
      ) {
        return false;
      }

      // Sidebar Filter (including Curated Lists & Calibre-Web Series)
      if (currentFilter !== 'all') {
        if (currentFilter.startsWith('genre:')) {
          const target = normalizeGenre(currentFilter.slice(6));
          if (normalizeGenre(b.genre) !== target) return false;
        } else if (currentFilter.startsWith('series:')) {
          const target = currentFilter.slice(7);
          if (b.series !== target) return false;
        } else if (currentFilter.startsWith('shelf:')) {
          const targetShelf = shelves.find((s) => s.id === currentFilter);
          if (targetShelf) {
            if (targetShelf.rule === 'quick') {
              if (!(b.totalPages > 0 && b.totalPages < 250)) return false;
            } else if (targetShelf.rule === 'top') {
              if (!(b.rating === 5 || (b.globalRating && b.globalRating >= 4.5))) return false;
            } else if (targetShelf.rule === 'tomes') {
              if (!(b.totalPages >= 500)) return false;
            } else if (targetShelf.rule === 'backlog') {
              if (!(b.pagesRead === 0 && (b.status === 'planned' || b.status === 'paused'))) return false;
            } else {
              if (!b.shelves || !b.shelves.includes(targetShelf.id)) return false;
            }
          }
        } else {
          if (b.status !== currentFilter) return false;
        }
      }

      // Personal Rating Filter
      if (personalRatingFilter === '5' && b.rating !== 5) return false;
      if (personalRatingFilter === '4+' && b.rating < 4) return false;
      if (personalRatingFilter === '3+' && b.rating < 3) return false;
      if (personalRatingFilter === '0' && b.rating > 0) return false;

      // Goodreads Rating Filter
      if (goodreadsRatingFilter === '4.5+' && (!b.globalRating || b.globalRating < 4.5)) return false;
      if (goodreadsRatingFilter === '4.0+' && (!b.globalRating || b.globalRating < 4.0)) return false;
      if (goodreadsRatingFilter === '3.5+' && (!b.globalRating || b.globalRating < 3.5)) return false;

      // Year Filter
      if (yearFilter !== 'all') {
        const bookYear = b.startDate ? b.startDate.substring(0, 4) : (b.publishedYear ? String(b.publishedYear) : '');
        if (yearFilter === 'older') {
          if (bookYear && parseInt(bookYear) >= 2024) return false;
        } else if (bookYear !== yearFilter) {
          return false;
        }
      }

      // Specific Genre Filter
      if (genreFilter !== 'all' && normalizeGenre(b.genre) !== normalizeGenre(genreFilter)) return false;

      return true;
    });

    result.sort((a, b) => {
      if (sortBy === 'title' || sortBy === 'a_to_z' || sortBy === 'atoz') return a.title.localeCompare(b.title);
      if (sortBy === 'title_desc' || sortBy === 'z_to_a') return b.title.localeCompare(a.title);
      if (sortBy === 'author') return (a.author || '').localeCompare(b.author || '');
      if (sortBy === 'author_desc') return (b.author || '').localeCompare(a.author || '');
      if (sortBy === 'progress') {
        const pctA = a.totalPages > 0 ? a.pagesRead / a.totalPages : 0;
        const pctB = b.totalPages > 0 ? b.pagesRead / b.totalPages : 0;
        return pctB - pctA;
      }
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (sortBy === 'start') return (b.startDate || '').localeCompare(a.startDate || '');
      return (b.addedAt || 0) - (a.addedAt || 0);
    });

    return result;
  }, [
    activeBooks,
    searchQuery,
    currentFilter,
    sortBy,
    personalRatingFilter,
    goodreadsRatingFilter,
    yearFilter,
    genreFilter,
    activeShelves,
  ]);

  const displayedBooks = useMemo(() => {
    return filteredBooks.slice(0, visibleCount);
  }, [filteredBooks, visibleCount]);

  // Active Curated List
  const activeShelf = useMemo(() => {
    if (currentFilter.startsWith('shelf:')) {
      return activeShelves.find((s) => s.id === currentFilter) || null;
    }
    return null;
  }, [currentFilter, activeShelves]);

  // Active Genre
  const activeGenreName = useMemo(() => {
    if (currentFilter.startsWith('genre:')) {
      return currentFilter.slice(6);
    }
    return null;
  }, [currentFilter]);

  // Title translation
  const pageTitle = useMemo(() => {
    if (currentFilter === 'all') return 'Pushtak-Hub';
    if (currentFilter === 'reading') return 'Reading Currently';
    if (currentFilter === 'planned') return 'Want to Read';
    if (currentFilter === 'completed') return 'Finished Books';
    if (currentFilter === 'paused') return 'On Hold';
    if (activeShelf) return `Curated List: ${activeShelf.name}`;
    if (currentFilter.startsWith('genre:')) return `Genre: ${currentFilter.slice(6)}`;
    return currentFilter;
  }, [currentFilter, activeShelf]);

  // Handlers (All stamp updatedAt ISO timestamps for silent LWW sync)
  const handleSaveBook = (rawBook: Book) => {
    const book: Book = {
      ...rawBook,
      updatedAt: new Date().toISOString(),
      deletedAt: rawBook.deletedAt ?? null,
    };
    setBooks((prev) => {
      const idx = prev.findIndex((b) => b.id === book.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = book;
        return next;
      }
      return [book, ...prev];
    });

    if (selectedBook && selectedBook.id === book.id) {
      setSelectedBook(book);
    }
  };

  const handleImportBooks = (newBooks: Book[]) => {
    const nowIso = new Date().toISOString();
    const stamped = newBooks.map((b) => ensureBookTimestamp(b, nowIso));
    setBooks((prev) => [...stamped, ...prev]);
  };

  const handleUpdateBookProgress = (bookId: string, pagesRead: number) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b;
        const total = b.totalPages || 0;
        const newStatus = pagesRead >= total && total > 0 ? 'completed' : b.status === 'planned' ? 'reading' : b.status;
        return {
          ...b,
          pagesRead,
          status: newStatus,
          finishDate: newStatus === 'completed' && !b.finishDate ? new Date().toISOString().split('T')[0] : b.finishDate,
          updatedAt: nowIso,
        };
      })
    );
  };

  const handleSelectBook = useCallback((book: Book) => {
    setSelectedBook(book);
  }, []);

  // Soft-delete book (moves to 30-day Bin and propagates deletedAt tombstone)
  const handleDeleteBook = (id: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, deletedAt: nowIso, updatedAt: nowIso } : b
      )
    );
    if (selectedBook?.id === id) setSelectedBook(null);
    if (readingBook?.id === id) setReadingBook(null);
    showToast('Moved book to 30-day Bin');
  };

  const handleRestoreBook = (id: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, deletedAt: null, updatedAt: nowIso } : b
      )
    );
    showToast('Book restored to library');
  };

  const handleDeleteBookForever = (id: string) => {
    deleteBookFile(id);
    setBooks((prev) => prev.filter((b) => b.id !== id));
    showToast('Book permanently deleted');
  };

  const handleEmptyBin = () => {
    trashedBooks.forEach((b) => deleteBookFile(b.id));
    setBooks((prev) => prev.filter((b) => !b.deletedAt));
    setShelves((prev) => prev.filter((s) => !s.deletedAt));
    showToast('Bin emptied');
  };

  const anyModalOpen = Boolean(
    selectedBook ||
      readingBook ||
      isAddModalOpen ||
      isSettingsOpen ||
      isGoalModalOpen ||
      isInsightsOpen ||
      isAuthModalOpen ||
      isIsbnScannerOpen
  );

  useDrawerSwipe({
    isOpen: isSidebarOpen,
    setIsOpen: setIsSidebarOpen,
    disabled: !swipeDrawerEnabled || anyModalOpen,
  });

  return (
    <AppLogoProvider logoId={appLogoId}>
      <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg)] text-[var(--text)] select-none">
        {/* Background Sync & Backup Coordinator */}
        <UnifiedSyncBackupCoordinator
          books={books.map((b) => ensureBookTimestamp(b))}
          shelves={shelves.map((s) => ensureShelfTimestamp(s))}
          vocabWords={customVocabWords.map((v) => ensureVocabTimestamp(v))}
          readingGoal={readingGoal}
          theme={theme}
          appLogoId={appLogoId}
          onApplyMergedPayload={handleApplyMergedPayload}
          onStatusChange={setSyncBanner}
          showToast={showToast}
        />

      {/* Sidebar */}
      <Sidebar
        currentFilter={currentFilter}
        onFilterChange={handleSelectFilter}
        counts={counts}
        genres={genres}
        seriesList={seriesList}
        shelves={activeShelves}
        onAddShelf={handleAddShelf}
        onDeleteShelf={handleDeleteShelf}
        readingGoal={readingGoal}
        onOpenAddModal={() => handleOpenAddModal('manual')}
        onOpenGoalModal={() => setIsGoalModalOpen(true)}
        onOpenBookDrop={() => handleOpenAddModal('ingest')}
        onOpenInsights={() => handleOpenSettings('report')}
        onOpenVocab={handleOpenVocab}
        onOpenCurated={handleOpenCurated}
        onOpenGenres={handleOpenGenres}
        onOpenBin={handleOpenBin}
        binCount={trashedBooks.length + trashedShelves.length}
        activePage={
          isVocabOpen
            ? 'vocab'
            : isCuratedPageOpen
              ? 'curated'
              : isGenresPageOpen
                ? 'genres'
                : isBinOpen
                  ? 'bin'
                  : 'library'
        }
        isOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        onSetOpen={setIsSidebarOpen}
        swipeEnabled={swipeDrawerEnabled}
        canSwipe={
          !selectedBook &&
          !readingBook &&
          !isAddModalOpen &&
          !isSettingsOpen &&
          !isGoalModalOpen &&
          !isInsightsOpen &&
          !isAuthModalOpen &&
          !isIsbnScannerOpen
        }
      />

      {/* Main Area */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        {/* Topbar */}
        <Topbar
          title={pageTitle}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          onOpenSettings={handleOpenSettings}
          onOpenVocab={handleOpenVocab}
          onOpenIsbnScanner={() => setIsIsbnScannerOpen(true)}
          onOpenAuthModal={() => handleOpenSettings('sync')}
          isFilterPanelOpen={isFilterPanelOpen}
          onToggleFilterPanel={() => setIsFilterPanelOpen(!isFilterPanelOpen)}
          activeFilterCount={activeFilterCount}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        />

        {/* Collapsible Filter Panel */}
        {(isFilterPanelOpen || activeFilterCount > 0) && (
          <FilterPanel
            sortBy={sortBy}
            onSortByChange={setSortBy}
            personalRatingFilter={personalRatingFilter}
            onPersonalRatingChange={setPersonalRatingFilter}
            goodreadsRatingFilter={goodreadsRatingFilter}
            onGoodreadsRatingChange={setGoodreadsRatingFilter}
            yearFilter={yearFilter}
            onYearChange={setYearFilter}
            genreFilter={genreFilter}
            onGenreChange={setGenreFilter}
            availableGenres={availableGenres}
            availableYears={availableYears}
            onClearAll={handleClearAllFilters}
            activeFilterCount={activeFilterCount}
          />
        )}

        {/* Scrollable Main Content (with bottom clearance for Petal Browser floating dock) */}
        <main className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-28 md:pb-8">
          {/* Dedicated Curated List Banner */}
          {activeShelf && (
            <div className="m3-animate-in mb-4 p-3.5 sm:p-4 rounded-[24px] bg-[var(--surface2)] border border-[var(--border)] shadow-xs flex items-center justify-between gap-2.5 sm:gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <M3ShapeBadge shape="clover4" className="w-11 h-11 sm:w-12 sm:h-12 text-xl sm:text-2xl">
                  <span>{activeShelf.icon || '📚'}</span>
                </M3ShapeBadge>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] px-2.5 py-0.5 rounded-full bg-[var(--amber)]/12 border border-[var(--amber)]/25">
                      Curated List
                    </span>
                    <span className="text-xs text-[var(--text3)] font-mono">
                      {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>
                  <h1 className="font-serif-title font-bold text-base sm:text-xl text-[var(--text)] mt-0.5 truncate">
                    {activeShelf.name}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleOpenCurated(activeShelf.id)}
                  className="m3-press px-3.5 py-2 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                  title="Manage this list on the Curated Lists page"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Manage List</span>
                </button>
              </div>
            </div>
          )}

          {/* Dedicated Genre Banner */}
          {activeGenreName && (
            <div className="m3-animate-in mb-4 p-3.5 sm:p-4 rounded-[24px] bg-[var(--surface2)] border border-[var(--border)] shadow-xs flex items-center justify-between gap-2.5 sm:gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <M3ShapeBadge shape="gem" className="w-11 h-11 sm:w-12 sm:h-12">
                  <Tag className="w-5 h-5 text-[var(--amber)]" />
                </M3ShapeBadge>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] px-2.5 py-0.5 rounded-full bg-[var(--amber)]/12 border border-[var(--amber)]/25">
                      Genre
                    </span>
                    <span className="text-xs text-[var(--text3)] font-mono">
                      {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>
                  <h1 className="font-serif-title font-bold text-base sm:text-xl text-[var(--text)] mt-0.5 truncate">
                    {activeGenreName}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleOpenGenres(activeGenreName)}
                  className="m3-press px-3.5 py-2 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-[11px] sm:text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                  title="Manage this genre on the Genres page"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Manage Genre</span>
                </button>
              </div>
            </div>
          )}

          {/* Stats Bar - Only shown on All Books view */}
          {currentFilter === 'all' && (
            <StatsBar
              books={activeBooks}
              onFilterChange={setCurrentFilter}
              onSortChange={setSortBy}
              showToast={showToast}
            />
          )}

          {/* Books List / Grid */}
          {isSeedingLibrary && filteredBooks.length === 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2.5 sm:gap-3.5">
              {Array.from({ length: 14 }).map((_, i) => (
                <div
                  key={i}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-[20px] h-[208px] sm:h-[224px] animate-pulse"
                />
              ))}
            </div>
          ) : filteredBooks.length === 0 ? (
            <div className="m3-animate-in flex flex-col items-center justify-center py-20 text-center px-4">
              <M3ShapeBadge shape="sunny" className="w-20 h-20 mb-4">
                <BookOpen className="w-8 h-8 text-[var(--amber)]" />
              </M3ShapeBadge>
              <h3 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text2)] mb-1">
                No books match your view
              </h3>
              <p className="text-xs text-[var(--text3)] max-w-sm mb-5">
                {searchQuery
                  ? `No results for "${searchQuery}". Try a different keyword.`
                  : 'Add your first book using the sidebar button.'}
              </p>
              <button
                onClick={() => {
                  setEditingBook(null);
                  setIsAddModalOpen(true);
                }}
                className="m3-morph-pill px-5 py-2.5 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-xs hover:bg-[var(--amber-light)] cursor-pointer shadow-sm"
              >
                Add a Book
              </button>
            </div>
          ) : (
            <>
              {viewMode === 'grid' ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2.5 sm:gap-3.5">
                  {displayedBooks.map((book, idx) => (
                    <BookCardGrid
                      key={book.id}
                      book={book}
                      index={idx}
                      onSelect={handleSelectBook}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {displayedBooks.map((book, idx) => (
                    <BookCardList
                      key={book.id}
                      book={book}
                      index={idx}
                      onSelect={handleSelectBook}
                    />
                  ))}
                </div>
              )}

              {/* M3 Capsule Load More Pagination Button */}
              {visibleCount < filteredBooks.length && (
                <div className="flex flex-col items-center justify-center pt-8 pb-4">
                  <button
                    onClick={() => setVisibleCount((prev) => prev + 30)}
                    className="m3-press px-7 py-2.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--amber-dim)] text-[var(--amber)] text-xs font-bold shadow-xs cursor-pointer"
                  >
                    Load More Books ({filteredBooks.length - visibleCount} remaining)
                  </button>
                  <span className="text-[10px] text-[var(--text3)] mt-2 font-mono">
                    Showing {displayedBooks.length} of {filteredBooks.length} books
                  </span>
                </div>
              )}
            </>
          )}
        </main>

        {/* Dedicated Workspace Pages (Keep bottom menu bar & left sidebar accessible) */}
        <Suspense fallback={null}>
          {isCuratedPageOpen && (
            <CuratedPage
              onBack={() => setIsCuratedPageOpen(false)}
              books={activeBooks}
              shelves={activeShelves}
              initialShelfId={curatedInitialShelfId}
              onAddShelf={handleAddShelf}
              onUpdateShelf={handleUpdateShelf}
              onDeleteShelf={handleDeleteShelf}
              onToggleBookInShelf={handleToggleBookInShelf}
              onSelectBook={handleSelectBook}
              onApplyFilterInLibrary={handleSelectFilter}
              showToast={showToast}
            />
          )}

          {isGenresPageOpen && (
            <GenresPage
              onBack={() => setIsGenresPageOpen(false)}
              books={activeBooks}
              genres={genres}
              initialGenre={genresInitialGenre}
              onRenameGenre={handleRenameGenre}
              onDeleteGenre={handleDeleteGenre}
              onSelectBook={handleSelectBook}
              onApplyFilterInLibrary={handleSelectFilter}
            />
          )}

          {isVocabOpen && (
            <VocabPage
              onBack={() => setIsVocabOpen(false)}
              vocabWords={combinedVocabWords}
              onUpdateVocab={(words) => {
                const nowIso = new Date().toISOString();
                setCustomVocabWords(words.map((w) => ensureVocabTimestamp(w, nowIso)));
              }}
              showToast={showToast}
            />
          )}

          {isBinOpen && (
            <BinPage
              onBack={() => setIsBinOpen(false)}
              trashedBooks={trashedBooks}
              trashedShelves={trashedShelves}
              onRestoreBook={handleRestoreBook}
              onDeleteBookForever={handleDeleteBookForever}
              onRestoreShelf={handleRestoreShelf}
              onDeleteShelfForever={handleDeleteShelfForever}
              onEmptyBin={handleEmptyBin}
            />
          )}
        </Suspense>
      </div>

      <Suspense fallback={null}>
        {/* Unified Add / Ingest Book Modal (Merged with BookDrop) */}
        {isAddModalOpen && (
          <AddBookModal
            isOpen={isAddModalOpen}
            onClose={() => {
              setIsAddModalOpen(false);
              setEditingBook(null);
              setAddModalInitialFiles([]);
            }}
            onSaveBook={handleSaveBook}
            onImportBooks={handleImportBooks}
            editingBook={editingBook}
            initialTab={addModalInitialTab}
            initialFiles={addModalInitialFiles}
            shelves={activeShelves}
            showToast={showToast}
          />
        )}

        {/* Book Detail Dedicated Page */}
        {selectedBook && (
          <BookDetailPage
            book={selectedBook}
            onBack={() => setSelectedBook(null)}
            onUpdateBook={handleSaveBook}
            onDeleteBook={handleDeleteBook}
            shelves={activeShelves}
            onOpenReader={() => {
              setReadingBook(selectedBook);
              setSelectedBook(null);
            }}
            showToast={showToast}
          />
        )}

        {/* E-Reader Modal (Koodo Reader + Storyteller + rreading-glasses) */}
        {readingBook && (
          <ReaderModal
            book={readingBook}
            isOpen={!!readingBook}
            onClose={() => setReadingBook(null)}
            onAddQuote={(q) => {
              const updatedQuotes = [q, ...(readingBook.quotes || [])];
              handleSaveBook({ ...readingBook, quotes: updatedQuotes });
            }}
            onUpdateBook={(updated) => {
              handleSaveBook(updated);
              setReadingBook(updated);
            }}
            onUpdateProgress={handleUpdateBookProgress}
            showToast={showToast}
          />
        )}

        {/* Reading Insights & Series Modal (BookFusion & Calibre-Web) */}
        {isInsightsOpen && (
          <ReadingInsightsModal
            isOpen={isInsightsOpen}
            onClose={() => setIsInsightsOpen(false)}
            books={activeBooks}
            onSelectBook={(b) => setSelectedBook(b)}
          />
        )}

        {/* Reading Goal Modal */}
        {isGoalModalOpen && (
          <ReadingGoalsModal
            isOpen={isGoalModalOpen}
            onClose={() => setIsGoalModalOpen(false)}
            goal={readingGoal}
            completedCount={counts['completed'] || 0}
            completedPagesCount={completedPagesCount}
            onSaveGoal={(g) => {
              const stamped = { ...g, updatedAt: new Date().toISOString() };
              setReadingGoal(stamped);
              saveReadingGoal(stamped);
            }}
            showToast={showToast}
          />
        )}

        {/* Settings Modal (Includes Sync & Backup, Theme & Reading Report) */}
        {isSettingsOpen && (
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            books={activeBooks}
            onImportBooks={(imported) => {
              const nowIso = new Date().toISOString();
              const mergedImport = imported.map((b) => ensureBookTimestamp(b, nowIso));
              setBooks(mergedImport);
              saveBooks(mergedImport);
            }}
            theme={theme}
            onThemeChange={setTheme}
            appLogoId={appLogoId}
            onAppLogoChange={setAppLogoId}
            showToast={showToast}
            initialScreen={settingsInitialScreen}
            onOpenInsightsModal={() => setIsInsightsOpen(true)}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            swipeDrawerEnabled={swipeDrawerEnabled}
            onToggleSwipeDrawer={setSwipeDrawerEnabled}
            syncBanner={syncBanner}
            onApplyMergedPayload={handleApplyMergedPayload}
          />
        )}

        {/* User Auth Modal (Direct Google OAuth profile card) */}
        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            showToast={showToast}
          />
        )}

        {/* ISBN Barcode Scanner Modal */}
        {isIsbnScannerOpen && (
          <IsbnScannerModal
            isOpen={isIsbnScannerOpen}
            onClose={() => setIsIsbnScannerOpen(false)}
            onAddBook={(newBook) => {
              handleSaveBook(newBook);
            }}
            showToast={showToast}
          />
        )}
      </Suspense>

      {/* Toast */}
      <Toast message={toastMessage} />
    </div>
    </AppLogoProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <PustakHubAppContent />
    </AuthProvider>
  );
}
