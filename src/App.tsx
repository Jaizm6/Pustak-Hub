import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue, startTransition, lazy, Suspense } from 'react';
import {
  loadBooks,
  saveBooks,
  loadTheme,
  saveTheme,
  loadReadingGoal,
  saveReadingGoal,
  loadVocabWords,
  saveVocabWords,
  onStorageError,
  hasSavedBooks,
  getSampleBooksAsync,
  loadShelves,
  saveShelves,
  uid,
  dedupeBooksById,
  ingestBookAssets,
  migrateBookAssetsOnce,
  migrateBookNotesStorageOnce,
  flushPendingLibraryWrites,
  getLibraryBackend,
  onLibraryExternalUpdate,
  getIdbLibraryLoadFailure,
  getLatestSafetySnapshot,
  restoreFromLatestSafetySnapshot,
  createPreChangeSafetySnapshot,
  runLockedLibraryReplace,
  type SafetySnapshotSummary,
} from './utils/storage';
import { Capacitor } from '@capacitor/core';
import { deleteBookAssets, deleteBookFile } from './utils/fileStore';
import { isManualCover } from './utils/coverFlags';
import { cleanupCachedReaderFiles, openExternalUrl } from './utils/externalOpener';
import {
  dismissUpdateBuild,
  getSelfUpdateEntry,
  loadDismissedUpdateBuild,
  loadUpdateCache,
  type UpdateCheckSnapshot,
} from './utils/updateCache';
import { Book, ReadingGoal, ThemeMode, VocabWord, Shelf, ShelfListItem } from './types/book';
import { normalizeGenre } from './utils/genres';
import {
  createBookFromPlaceholderItem,
  duplicateCuratedShelf,
  reorderCustomShelvesOrder,
  sortCuratedShelves,
} from './utils/curatedLists';
import { Sidebar } from './components/Sidebar';
import { Topbar, LibraryViewMode } from './components/Topbar';
import { FilterPanel } from './components/FilterPanel';
import { BookCardGrid } from './components/BookCardGrid';
import { BookCardList } from './components/BookCardList';
import { BookshelvesView } from './components/BookshelvesView';
import {
  VirtualizedCollection,
  getDensityBookGridLayout,
  type VirtualGridLayout,
  type VirtualizedCollectionHandle,
} from './components/VirtualizedCollection';
const AlphaIndexScroller = lazy(() =>
  import('./components/AlphaIndexScroller').then((m) => ({ default: m.AlphaIndexScroller }))
);
import {
  buildAlphaIndex,
  getAlphaSortField,
  isAlphaSortDescending,
  sortByAlphaField,
} from './utils/alphaIndex';
import {
  DENSITY_TOKENS,
  TWO_PANE_BREAKPOINT_PX,
  WIDE_RAIL_BREAKPOINT_PX,
  applyDensityAttribute,
  loadDensityMode,
  saveDensityMode,
  type DensityMode,
} from './design/tokens';
import type { ShowToastFn } from './components/UpdateProgressSheet';
import { getBookFinishTimestamp, getBookProgressPercent } from './utils/bookProgress';
import { computeLibraryCounts } from './utils/libraryCounts';
import { countTotalBookNotes } from './utils/bookNotes';
import { STATUS_COLOR_MAP } from './utils/quickStatus';
import { mergeDuplicateBooks } from './utils/duplicateBooks';
import {
  closeProgressSheet,
  syncProgressSheetBook,
  useProgressSheetState,
} from './utils/progressSheetStore';
import {
  closeLinkSheet,
  syncLinkSheetBook,
  useLinkSheetState,
} from './utils/linkSheetStore';
import { M3ShapeBadge, M3ExpressiveLoader } from './components/M3Shapes';
import type { ScreenView } from './components/SettingsModal';
import type { ExchangeImportCommitResult } from './utils/exchangeFormat';
import type { ExchangeCommitMeta } from './components/ExchangeModal';
import type { QuickImportCommitPayload } from './components/AddBookModal';
import { AuthProvider } from './context/AuthContext';
import { Toast } from './components/Toast';
import {
  BookOpen,
  Edit2,
  Tag,
  LayoutGrid,
  LayoutDashboard,
  Library,
  List,
  Users,
  Heart,
  Globe,
  Plus,
  Search,
  X,
  AlertTriangle,
  ChevronDown,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  markBookOpenStart,
  markTabSwitchStart,
  recordFirstBookOpenIfPending,
  recordTabSwitchEnd,
  setActiveScreenName,
} from './utils/diagnosticsCapture';
import { logger, registerSensitiveDiagnosticTerms } from './utils/logger';
import { runLightStartupHealthCheck } from './utils/diagnosticsHealth';
import { applyPerformanceModeToDom, loadPerformanceMode } from './utils/performanceMode';
import type { HealthReportLine } from './utils/libraryHealthCheck';
import { PustakSyncPayload, SyncStatusBannerState } from './types/sync';
import { formatSyncStatusSummary } from './utils/backgroundSyncThrottle';
import { triggerUnifiedSyncNow } from './utils/syncEvents';
import { loadProviderStatuses, loadSyncRules } from './utils/syncStorage';
import { bookMatchesQuery, loadStrictOfflineMode } from './utils/librarySearchUtils';
import {
  purgeExpiredTrash,
  ensureBookTimestamp,
  ensureVocabTimestamp,
  mergeEntityList,
  applyMergedPayloadSafely,
} from './utils/syncMerge';
import {
  AppLogoId,
  applyAppLogoFavicon,
  getAppLogoOption,
  loadAppLogoId,
  saveAppLogoId,
} from './lib/appLogos';
import { AppLogoProvider } from './components/PushtakLogo';

import { migrateBooksSourcesOnce } from './utils/bookSources';
import type { BookDetailTab } from './utils/bookDetailTabSession';
import {
  preloadAddBookModal,
  preloadAllBottomTabChunks,
  preloadAuthorSeriesHubsView,
  preloadBinPage,
  preloadBookDetailPage,
  preloadCuratedPage,
  preloadDashboardView,
  preloadGenresPage,
  preloadQuotesHubPage,
  preloadVocabPage,
  preloadYearInBooksModal,
} from './utils/preloadChunks';
import {
  WorkspacePage,
  WorkspaceViewport,
  formatActiveScreenName,
  resolveBackNavigationAction,
  resolveLibraryTapAction,
  resolveRootViewMode,
} from './utils/bottomTabNav';
import { TabPageSkeleton } from './components/TabPageSkeleton';
import { resolveSearchViewTransition } from './utils/librarySearch';
import {
  loadDashboardSettings,
  resolveStartupTarget,
  saveDashboardSettings,
  type DashboardSettings,
} from './utils/dashboardSettings';
import { backfillReadingActivityOnce, loadReadingActivity } from './utils/readingActivity';

// Lazy-loaded heavy modals, sheets & dedicated pages (excluded from initial JS bundle)
const AddBookModal = lazy(() => preloadAddBookModal().then((m) => ({ default: m.AddBookModal })));
const BookDetailPage = lazy(() => preloadBookDetailPage().then((m) => ({ default: m.BookDetailPage })));
const BookPreviewModal = lazy(() => import('./components/BookPreviewModal').then((m) => ({ default: m.BookPreviewModal })));
const UpdateProgressSheet = lazy(() => import('./components/UpdateProgressSheet').then((m) => ({ default: m.UpdateProgressSheet })));
const AddLinkSheet = lazy(() => import('./components/AddLinkSheet').then((m) => ({ default: m.AddLinkSheet })));
const ViewMenuSheet = lazy(() => import('./components/ViewMenuSheet').then((m) => ({ default: m.ViewMenuSheet })));
const AuthorSeriesHubsView = lazy(() => preloadAuthorSeriesHubsView().then((m) => ({ default: m.AuthorSeriesHubsView })));
const DashboardView = lazy(() => preloadDashboardView().then((m) => ({ default: m.DashboardView })));
const UnifiedSyncBackupCoordinator = lazy(() => import('./components/UnifiedSyncBackupCoordinator').then((m) => ({ default: m.UnifiedSyncBackupCoordinator })));
const ReadingGoalsModal = lazy(() => import('./components/ReadingGoalsModal').then((m) => ({ default: m.ReadingGoalsModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));
const ReadingInsightsModal = lazy(() => import('./components/ReadingInsightsModal').then((m) => ({ default: m.ReadingInsightsModal })));
const VocabPage = lazy(() => preloadVocabPage().then((m) => ({ default: m.VocabPage })));
const QuotesHubPage = lazy(() => preloadQuotesHubPage().then((m) => ({ default: m.QuotesHubPage })));
const CuratedPage = lazy(() => preloadCuratedPage().then((m) => ({ default: m.CuratedPage })));
const GenresPage = lazy(() => preloadGenresPage().then((m) => ({ default: m.GenresPage })));
const BinPage = lazy(() => preloadBinPage().then((m) => ({ default: m.BinPage })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const IsbnScannerModal = lazy(() => import('./components/IsbnScannerModal').then((m) => ({ default: m.IsbnScannerModal })));
const YearInBooksModal = lazy(() => preloadYearInBooksModal().then((m) => ({ default: m.YearInBooksModal })));

function PustakHubAppContent() {
  const [books, setBooks] = useState<Book[]>(() => loadBooks());
  const [isSeedingLibrary, setIsSeedingLibrary] = useState<boolean>(() => !hasSavedBooks());
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [densityMode, setDensityMode] = useState<DensityMode>(() => loadDensityMode());
  const [appLogoId, setAppLogoId] = useState<AppLogoId>(() => loadAppLogoId());
  const [readingGoal, setReadingGoal] = useState<ReadingGoal>(() => loadReadingGoal());
  const [shelves, setShelves] = useState<Shelf[]>(() => loadShelves());

  const [isWideRail, setIsWideRail] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(`(min-width: ${WIDE_RAIL_BREAKPOINT_PX}px)`).matches
      : false
  );
  const [isTwoPane, setIsTwoPane] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(`(min-width: ${TWO_PANE_BREAKPOINT_PX}px)`).matches
      : false
  );

  useEffect(() => {
    applyDensityAttribute(densityMode);
    saveDensityMode(densityMode);
  }, [densityMode]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const railMq = window.matchMedia(`(min-width: ${WIDE_RAIL_BREAKPOINT_PX}px)`);
    const paneMq = window.matchMedia(`(min-width: ${TWO_PANE_BREAKPOINT_PX}px)`);
    const sync = () => {
      setIsWideRail(railMq.matches);
      setIsTwoPane(paneMq.matches);
    };
    sync();
    railMq.addEventListener('change', sync);
    paneMq.addEventListener('change', sync);
    return () => {
      railMq.removeEventListener('change', sync);
      paneMq.removeEventListener('change', sync);
    };
  }, []);

  const densityTokens = DENSITY_TOKENS[densityMode];
  const densityGridLayout = useCallback(
    (width: number): VirtualGridLayout => getDensityBookGridLayout(width, densityMode),
    [densityMode]
  );

  const [currentFilter, setCurrentFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  // Resolve saved Start page and initial startup target ONCE before the first render (no flash, no effect redirect)
  const [initialStartup] = useState(() => {
    const settings = loadDashboardSettings();
    const target = resolveStartupTarget({
      settings,
      search: typeof window !== 'undefined' ? window.location.search : '',
      hash: typeof window !== 'undefined' ? window.location.hash : '',
    });
    return { settings, target };
  });
  const [dashboardSettings, setDashboardSettings] = useState<DashboardSettings>(
    () => initialStartup.settings
  );
  const handleDashboardSettingsChange = useCallback((next: DashboardSettings) => {
    setDashboardSettings(next);
    saveDashboardSettings(next);
  }, []);
  const rootViewMode = resolveRootViewMode(dashboardSettings.startPage);
  const [viewMode, setViewMode] = useState<LibraryViewMode>(
    () => initialStartup.target.initialViewMode
  );
  const [sortBy, setSortBy] = useState<string>('added');
  const [navHistory, setNavHistory] = useState<
    Array<{
      filter: string;
      search: string;
      viewMode: LibraryViewMode;
      filterPanelOpen: boolean;
    }>
  >([]);

  const mainScrollRef = useRef<HTMLElement>(null);
  const dashboardScrollTopRef = useRef<number>(0);
  const libraryScrollTopRef = useRef<number>(0);
  const hasVisitedDashboardRef = useRef<boolean>(viewMode === 'dashboard');
  const hasVisitedLibraryRef = useRef<boolean>(viewMode !== 'dashboard');
  if (viewMode === 'dashboard') {
    hasVisitedDashboardRef.current = true;
  } else {
    hasVisitedLibraryRef.current = true;
  }
  const listControllerRef = useRef<VirtualizedCollectionHandle | null>(null);
  const pendingAlphaJumpRef = useRef<number | null>(null);

  const [isCuratedPageOpen, setIsCuratedPageOpen] = useState(false);
  const [curatedInitialShelfId, setCuratedInitialShelfId] = useState<string | null>(null);
  const [isGenresPageOpen, setIsGenresPageOpen] = useState(false);
  const [genresInitialGenre, setGenresInitialGenre] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const mainWorkspaceRef = useRef<HTMLDivElement>(null);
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
  const [isViewMenuOpen, setIsViewMenuOpen] = useState<boolean>(false);
  const viewButtonRef = useRef<HTMLButtonElement>(null);

  // Pagination Batching
  const [visibleCount, setVisibleCount] = useState<number>(24);
  const visibleCountByTabRef = useRef<Record<string, number>>({});
  const scrollTopByTabRef = useRef<Record<string, number>>({});
  const prevTabKeyRef = useRef<string>('all');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalInitialTab, setAddModalInitialTab] = useState<'manual' | 'ingest' | 'lookup' | 'ai'>('lookup');
  const [addModalInitialFiles, setAddModalInitialFiles] = useState<File[]>([]);
  const [addModalFocusSection, setAddModalFocusSection] = useState<'links' | null>(null);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [previewBook, setPreviewBook] = useState<Book | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const hasTwoPaneDetail = isTwoPane && Boolean(selectedBook);
  const densityListLayout = useCallback(
    (width: number): VirtualGridLayout => {
      const gap = DENSITY_TOKENS[densityMode].rowGap;
      return width >= 1024 && !hasTwoPaneDetail
        ? { columns: 2, gapX: DENSITY_TOKENS[densityMode].gridGapX, gapY: gap }
        : { columns: 1, gapX: 0, gapY: gap };
    },
    [densityMode, hasTwoPaneDetail]
  );
  const [bookDetailTarget, setBookDetailTarget] = useState<{
    tab?: BookDetailTab;
    noteId?: string | null;
  } | null>(null);
  const progressSheet = useProgressSheetState();
  const linkSheet = useLinkSheetState();
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialScreen, setSettingsInitialScreen] = useState<ScreenView>('main');
  const [isInsightsOpen, setIsInsightsOpen] = useState(false);
  const [yearInBooksState, setYearInBooksState] = useState<{ isOpen: boolean; year?: number }>({ isOpen: false });
  const [isVocabOpen, setIsVocabOpen] = useState(false);
  const [isQuotesHubOpen, setIsQuotesHubOpen] = useState(false);
  const [quotesHubTarget, setQuotesHubTarget] = useState<{
    view: 'all_notes' | 'quotes';
    entryType: 'all' | 'note' | 'quote';
    key: number;
  }>({ view: 'quotes', entryType: 'all', key: 0 });
  const [isBinOpen, setIsBinOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isIsbnScannerOpen, setIsIsbnScannerOpen] = useState(false);
  const [syncBanner, setSyncBanner] = useState<SyncStatusBannerState>({
    status: 'idle',
    lastMessage: 'Ready',
  });
  const [openLibResults, setOpenLibResults] = useState<
    Array<{
      key: string;
      title: string;
      author: string;
      year?: number;
      pages?: number;
      isbn?: string;
      coverUrl?: string;
    }>
  >([]);
  const [isSearchingOpenLib, setIsSearchingOpenLib] = useState(false);

  const [customVocabWords, setCustomVocabWords] = useState<VocabWord[]>(() => loadVocabWords());
  const isFirstVocabRender = useRef(true);

  useEffect(() => {
    if (isFirstVocabRender.current) {
      isFirstVocabRender.current = false;
      return;
    }
    void saveVocabWords(customVocabWords).catch(() => {});
  }, [customVocabWords]);

  // Toast
  const [toastState, setToastState] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const isFirstBooksRender = useRef(true);
  const isFirstShelvesRender = useRef(true);
  const latestBooksRef = useRef(books);
  latestBooksRef.current = books;
  const selectedBookRef = useRef(selectedBook);
  selectedBookRef.current = selectedBook;
  const previewBookRef = useRef(previewBook);
  previewBookRef.current = previewBook;
  const latestLibraryStateRef = useRef({
    books,
    shelves,
    customVocabWords,
    readingGoal,
    theme,
    appLogoId,
  });
  latestLibraryStateRef.current = {
    books,
    shelves,
    customVocabWords,
    readingGoal,
    theme,
    appLogoId,
  };

  useEffect(() => {
    applyPerformanceModeToDom(loadPerformanceMode());
    const syncVisibility = () => {
      document.documentElement.dataset.tabHidden =
        document.visibilityState === 'hidden' ? 'true' : 'false';
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, []);

  useEffect(() => {
    if (!selectedBook) return;
    const raf = window.requestAnimationFrame(() => {
      recordFirstBookOpenIfPending(selectedBook.id);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedBook]);

  useEffect(() => {
    if (isFirstBooksRender.current) {
      isFirstBooksRender.current = false;
      return;
    }
    void saveBooks(books).catch(() => {});
  }, [books]);

  useEffect(() => {
    const flushBooks = () => {
      if (!isFirstBooksRender.current) {
        void saveBooks(latestBooksRef.current).catch(() => {});
        void flushPendingLibraryWrites().catch(() => {});
      }
    };
    window.addEventListener('pagehide', flushBooks);
    return () => window.removeEventListener('pagehide', flushBooks);
  }, []);

  useEffect(() => {
    void saveTheme(theme).catch(() => {});
  }, [theme]);

  useEffect(() => {
    saveAppLogoId(appLogoId);
    applyAppLogoFavicon(appLogoId);
  }, [appLogoId]);

  useEffect(() => {
    if (isFirstShelvesRender.current) {
      isFirstShelvesRender.current = false;
      return;
    }
    void saveShelves(shelves).catch(() => {});
  }, [shelves]);

  // Live Cross-Window / Multi-Tab Synchronization
  useEffect(() => {
    const unsubscribeBroadcast = onLibraryExternalUpdate((store) => {
      if (store === 'books') {
        setBooks(loadBooks());
      } else if (store === 'shelves') {
        setShelves(loadShelves());
      } else if (store === 'vocab') {
        setCustomVocabWords(loadVocabWords());
      }
    });
    const handleStorageChange = () => {
      if (getLibraryBackend() !== 'localStorage') return;
      setBooks(loadBooks());
      setShelves(loadShelves());
      setCustomVocabWords(loadVocabWords());
    };
    window.addEventListener('storage', handleStorageChange);
    return () => {
      unsubscribeBroadcast();
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const [isPreparingStorage, setIsPreparingStorage] = useState(false);
  const [startupFailLines, setStartupFailLines] = useState<HealthReportLine[]>([]);
  const [isStartupBannerDismissed, setIsStartupBannerDismissed] = useState(false);
  const [showIdbRecoveryPrompt, setShowIdbRecoveryPrompt] = useState<boolean>(
    () => getIdbLibraryLoadFailure().failed
  );
  const [recoverySnapshot, setRecoverySnapshot] = useState<SafetySnapshotSummary | null>(null);
  const [isConfirmingSnapshotRestore, setIsConfirmingSnapshotRestore] = useState(false);
  const [isRestoringSnapshot, setIsRestoringSnapshot] = useState(false);
  const [updateSnapshot, setUpdateSnapshot] = useState<UpdateCheckSnapshot | null>(() =>
    loadUpdateCache()
  );
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [dismissedUpdateBuild, setDismissedUpdateBuild] = useState<number | null>(() =>
    loadDismissedUpdateBuild()
  );

  const handleCheckUpdatesNow = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    setIsCheckingUpdates(true);
    setUpdateStatusMessage(null);
    try {
      const { runUpdateCheck } = await import('./utils/updateChecker');
      const res = await runUpdateCheck({ force: true });
      if (res.snapshot) {
        setUpdateSnapshot(res.snapshot);
      }
      if (res.skippedReason === 'manual_throttle') {
        setUpdateStatusMessage('Please wait a minute before checking again.');
      } else if (res.skippedReason === 'offline') {
        setUpdateStatusMessage('Offline — connect to the internet to check for updates.');
      }
    } finally {
      setIsCheckingUpdates(false);
    }
  }, []);

  // Silent idle-deferred light startup health check + safety snapshot lookup if IDB failed to load
  useEffect(() => {
    let active = true;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    if (getIdbLibraryLoadFailure().failed) {
      void getLatestSafetySnapshot()
        .then((snap) => {
          if (active) setRecoverySnapshot(snap);
        })
        .catch(() => {});
    }

    const runCheck = () => {
      if (!active) return;
      void runLightStartupHealthCheck()
        .then((res) => {
          if (active && res.failLines.length > 0) {
            setStartupFailLines(res.failLines);
          }
        })
        .catch(() => {});
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(runCheck, { timeout: 2500 });
    } else {
      timerId = setTimeout(runCheck, 800);
    }

    return () => {
      active = false;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, []);

  // Silent idle-deferred Android update check (zero network calls on web / AI Studio)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let idleId: number | null = null;

    const triggerSilentCheck = () => {
      if (cancelled) return;
      void import('./utils/updateChecker')
        .then(({ runUpdateCheck }) => runUpdateCheck({ force: false }))
        .then((res) => {
          if (!cancelled && res.snapshot) {
            setUpdateSnapshot(res.snapshot);
          }
        })
        .catch(() => {});
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(triggerSilentCheck, { timeout: 5000 });
    } else {
      timeoutId = setTimeout(triggerSilentCheck, 3500);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };
  }, []);

  const selfUpdateEntry = useMemo(
    () => getSelfUpdateEntry(updateSnapshot),
    [updateSnapshot]
  );
  const hasAppUpdate = Boolean(
    Capacitor.isNativePlatform() && selfUpdateEntry?.updateAvailable
  );
  const showHomeUpdateBanner = Boolean(
    hasAppUpdate &&
      selfUpdateEntry?.latestVersionCode &&
      selfUpdateEntry.latestVersionCode !== dismissedUpdateBuild
  );

  // Register book titles & authors on idle (re-run only when library size changes, not every page edit)
  useEffect(() => {
    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      const list = latestBooksRef.current;
      const terms: Array<string | undefined> = [];
      for (let i = 0; i < list.length; i += 1) {
        const b = list[i];
        if (b.title) terms.push(b.title);
        if (b.author) terms.push(b.author);
      }
      registerSensitiveDiagnosticTerms(terms);
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(register, { timeout: 2000 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(register, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [books.length]);

  // One-time startup migration of inline data: covers and fileContent into IndexedDB book_assets
  useEffect(() => {
    let active = true;
    void migrateBookAssetsOnce(() => {
      if (active) setIsPreparingStorage(true);
    })
      .then((res) => {
        if (active && res.status === 'migrated' && res.migratedBooks > 0 && res.books) {
          setBooks(dedupeBooksById(res.books));
        }
      })
      .finally(() => {
        if (active) setIsPreparingStorage(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Clean up any leftover temporary external-reader cache copies on startup
  useEffect(() => {
    void cleanupCachedReaderFiles();
  }, []);

  // One-time idempotent migration of legacy tgLink / gdriveUrl / pdfDriveUrl into book.sources
  useEffect(() => {
    setBooks((prev) => {
      const { books: migrated, migratedCount } = migrateBooksSourcesOnce(prev);
      return migratedCount > 0 ? migrated : prev;
    });
  }, []);

  // One-time safe migration of non-empty legacy Book.notes into BookNote ("Imported notes")
  useEffect(() => {
    let active = true;
    void migrateBookNotesStorageOnce()
      .then((res) => {
        if (active && res.status === 'migrated' && res.migratedBooks > 0 && res.books) {
          setBooks(dedupeBooksById(res.books));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Load reading_activity store & run one-time non-destructive backfill on idle
  useEffect(() => {
    let active = true;
    let timerId: number | null = null;
    void loadReadingActivity()
      .then(() => {
        if (!active) return;
        const runBackfill = () => {
          if (!active) return;
          void backfillReadingActivityOnce(latestLibraryStateRef.current.books).catch(() => {});
        };
        const w = window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        };
        if (typeof w.requestIdleCallback === 'function') {
          w.requestIdleCallback(runBackfill, { timeout: 2500 });
        } else {
          timerId = window.setTimeout(runBackfill, 1200);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  // Preload BookDetailPage (and AddBookModal) chunks on browser idle for instant first-tap open
  useEffect(() => {
    const triggerPreload = () => {
      void preloadBookDetailPage();
      void preloadAddBookModal();
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(triggerPreload, { timeout: 1500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(triggerPreload, 400);
    return () => window.clearTimeout(timer);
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

  // Clear OpenLibrary discovery results when search query is cleared
  useEffect(() => {
    if (!searchQuery.trim()) {
      setOpenLibResults([]);
    }
  }, [searchQuery]);

  const handleSearchOpenLibrary = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    if (loadStrictOfflineMode()) {
      showToast('Strict Offline Privacy Mode is active — disable it in Settings for online search 🛡️');
      return;
    }
    setIsSearchingOpenLib(true);
    try {
      const res = await fetch(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=4`
      );
      if (!res.ok) throw new Error('OpenLibrary search failed');
      const data = await res.json();
      const docs = Array.isArray(data?.docs) ? data.docs.slice(0, 4) : [];
      const mapped = docs.map((d: any) => ({
        key: String(d.key || uid()),
        title: String(d.title || 'Untitled'),
        author: Array.isArray(d.author_name) ? d.author_name[0] : 'Unknown Author',
        year: typeof d.first_publish_year === 'number' ? d.first_publish_year : undefined,
        pages: typeof d.number_of_pages_median === 'number' ? d.number_of_pages_median : 280,
        isbn: Array.isArray(d.isbn) ? d.isbn[0] : undefined,
        coverUrl: d.cover_i
          ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`
          : undefined,
      }));
      setOpenLibResults(mapped);
      if (mapped.length === 0) {
        showToast(`No OpenLibrary matches found for "${q}"`);
      }
    } catch {
      showToast('Could not reach OpenLibrary catalog right now');
    } finally {
      setIsSearchingOpenLib(false);
    }
  };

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

  const showToast: ShowToastFn = useCallback((msg, options) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    const duration = options?.durationMs ?? 2800;
    const wrappedAction = options?.onAction
      ? () => {
          if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
          setToastState(null);
          options.onAction?.();
        }
      : undefined;
    setToastState({
      message: msg,
      actionLabel: options?.actionLabel,
      onAction: wrappedAction,
    });
    toastTimerRef.current = window.setTimeout(() => {
      setToastState((current) => (current?.message === msg ? null : current));
      toastTimerRef.current = null;
    }, duration);
  }, []);

  useEffect(() => {
    return onStorageError((message) => {
      showToast(message);
    });
  }, [showToast]);

  const activeBooks = useMemo(
    () => dedupeBooksById(books.filter((b) => !b.deletedAt)),
    [books]
  );

  // Quiet, one-shot spotlight cover check (max 3 reading books missing covers, delayed until idle, 1 batched state update)
  const spotlightHydratedRef = useRef(false);
  useEffect(() => {
    if (isSeedingLibrary || spotlightHydratedRef.current || loadStrictOfflineMode()) return;
    if (activeBooks.length === 0) return;

    const missingSpotlight = activeBooks
      .filter(
        (b) =>
          b.status === 'reading' &&
          !isManualCover(b) &&
          !b.hasLocalCover &&
          (!b.coverUrl || !b.coverUrl.trim())
      )
      .slice(0, 3);

    spotlightHydratedRef.current = true;
    if (missingSpotlight.length === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { fetchVerifiedBookMetadata } = await import('./utils/googleBooks');
        const resolved = await Promise.all(
          missingSpotlight.map(async (b) => ({
            id: b.id,
            meta: await fetchVerifiedBookMetadata(b.title, b.author || '', b.isbn),
          }))
        );
        if (cancelled) return;
        const metaMap = new Map(resolved.map((r) => [r.id, r.meta]));
        setBooks((prev) => {
          let changed = false;
          const nowIso = new Date().toISOString();
          const next = prev.map((book) => {
            const meta = metaMap.get(book.id);
            if (!meta?.coverUrl || isManualCover(book) || book.coverUrl || book.hasLocalCover) return book;
            changed = true;
            return { ...book, coverUrl: meta.coverUrl, coverSource: 'online' as const, updatedAt: nowIso };
          });
          return changed ? next : prev;
        });
      } catch {
        // Ignore transient offline errors silently
      }
    }, 2500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeBooks, isSeedingLibrary]);

  const trashedBooks = useMemo(
    () => dedupeBooksById(books.filter((b) => Boolean(b.deletedAt) && !b.purgedAt)),
    [books]
  );
  const activeShelves = useMemo(
    () => sortCuratedShelves(shelves.filter((s) => !s.deletedAt && !s.purgedAt)),
    [shelves]
  );
  const trashedShelves = useMemo(() => shelves.filter((s) => Boolean(s.deletedAt) && !s.purgedAt), [shelves]);

  // Handle on-demand "Fetch cover" action for covers missing locally (e.g. synced from another device)
  useEffect(() => {
    const onFetchCover = async (e: Event) => {
      const bookId = (e as CustomEvent<{ bookId?: string }>).detail?.bookId;
      if (!bookId) return;
      if (loadStrictOfflineMode()) {
        showToast('Strict Offline Mode is active — disable it in Settings to fetch covers.');
        return;
      }
      const target = latestBooksRef.current.find((b) => b.id === bookId);
      if (!target) return;
      showToast(`Fetching cover for "${target.title}"...`);
      try {
        const { fetchVerifiedBookMetadata } = await import('./utils/googleBooks');
        const meta = await fetchVerifiedBookMetadata(target.title, target.author || '', target.isbn);
        if (meta?.coverUrl) {
          const nowIso = new Date().toISOString();
          setBooks((prev) =>
            prev.map((b) =>
              b.id === bookId
                ? { ...b, coverUrl: meta.coverUrl, coverSource: 'online' as const, updatedAt: nowIso }
                : b
            )
          );
          showToast(`Cover updated for "${target.title}"`);
        } else {
          showToast(`No online cover found for "${target.title}"`);
        }
      } catch {
        showToast('Could not fetch cover right now');
      }
    };
    window.addEventListener('pustak-fetch-book-cover', onFetchCover);
    return () => window.removeEventListener('pustak-fetch-book-cover', onFetchCover);
  }, [showToast]);

  const handleApplyMergedPayload = useCallback(async (merged: PustakSyncPayload) => {
    const current = latestLibraryStateRef.current;
    const cleanedIncomingBooks = Array.isArray(merged.books)
      ? await ingestBookAssets(merged.books)
      : merged.books;
    const applied = await applyMergedPayloadSafely(
      { ...merged, books: cleanedIncomingBooks },
      {
        books: current.books,
        shelves: current.shelves,
        vocabWords: current.customVocabWords,
        readingGoal: current.readingGoal,
        theme: current.theme,
        appLogoId: current.appLogoId,
      }
    );
    if (Array.isArray(applied.books)) {
      setBooks(dedupeBooksById(applied.books));
    }
    if (Array.isArray(applied.shelves) && applied.shelves.length > 0) {
      setShelves(applied.shelves);
    }
    if (Array.isArray(applied.vocabWords)) {
      setCustomVocabWords(applied.vocabWords);
    }
    if (applied.readingGoal) {
      setReadingGoal(applied.readingGoal);
    }
    if (applied.appLogoId) {
      const opt = getAppLogoOption(applied.appLogoId);
      setAppLogoId(opt.id);
    }
  }, []);

  const handleAddShelf = useCallback((name: string, icon: string = '📚', description?: string) => {
    if (!name.trim()) return;
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const newShelf: Shelf = {
      id: `shelf:custom_${uid()}`,
      name: name.trim(),
      icon,
      description,
      items: [],
      createdAt: now,
      updatedAt: nowIso,
      deletedAt: null,
      purgedAt: null,
    };
    setShelves((prev) => [...prev, newShelf]);
    showToast(`Created Curated List "${newShelf.name}" ${icon}`);
  }, [showToast]);

  const handleCreateCuratedShelf = useCallback((newShelf: Shelf, linkedBookIds: string[]) => {
    const nowIso = new Date().toISOString();
    setShelves((prev) => [...prev, newShelf]);
    if (linkedBookIds.length > 0) {
      const idSet = new Set(linkedBookIds);
      setBooks((prev) =>
        prev.map((b) => {
          if (!idSet.has(b.id)) return b;
          const existing = b.shelves || [];
          if (existing.includes(newShelf.id)) return b;
          return { ...b, shelves: [...existing, newShelf.id], updatedAt: nowIso };
        })
      );
    }
    showToast(`Created Curated List "${newShelf.name}" ${newShelf.icon || '📚'}`);
  }, [showToast]);

  const handleAppendItemsToShelf = useCallback((shelfId: string, itemsToAppend: ShelfListItem[], linkedBookIds: string[]) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    setShelves((prev) =>
      prev.map((s) => {
        if (s.id !== shelfId) return s;
        const currentItems = Array.isArray(s.items) ? s.items : [];
        return {
          ...s,
          items: [...currentItems, ...itemsToAppend],
          updatedAt: nowIso,
        };
      })
    );
    if (linkedBookIds.length > 0) {
      const idSet = new Set(linkedBookIds);
      setBooks((prev) =>
        prev.map((b) => {
          if (!idSet.has(b.id)) return b;
          const existing = b.shelves || [];
          if (existing.includes(shelfId)) return b;
          return { ...b, shelves: [...existing, shelfId], updatedAt: nowIso };
        })
      );
    }
    showToast(`Added ${itemsToAppend.length} ${itemsToAppend.length === 1 ? 'item' : 'items'} to list`);
  }, [showToast]);

  const handleReorderShelves = useCallback((fromShelfId: string, toShelfId: string) => {
    setShelves((prev) => reorderCustomShelvesOrder(prev, fromShelfId, toShelfId));
  }, []);

  const handleDuplicateShelf = useCallback((sourceShelf: Shelf) => {
    const currentBooks = latestBooksRef.current;
    const { duplicatedShelf, linkedBookIds } = duplicateCuratedShelf(
      sourceShelf,
      currentBooks,
      `shelf:custom_${uid()}`
    );
    const nowIso = new Date().toISOString();
    setShelves((prev) => [...prev, duplicatedShelf]);
    if (linkedBookIds.length > 0) {
      const idSet = new Set(linkedBookIds);
      setBooks((prev) =>
        prev.map((b) => {
          if (!idSet.has(b.id)) return b;
          const existing = b.shelves || [];
          if (existing.includes(duplicatedShelf.id)) return b;
          return { ...b, shelves: [...existing, duplicatedShelf.id], updatedAt: nowIso };
        })
      );
    }
    showToast(`Duplicated "${sourceShelf.name}"`);
  }, [showToast]);

  const handleConvertPlaceholderToBook = useCallback((shelf: Shelf, item: ShelfListItem) => {
    const newBookId = uid();
    const { newBook, updatedShelf } = createBookFromPlaceholderItem(shelf, item, newBookId);
    setBooks((prev) => [newBook, ...prev]);
    setShelves((prev) => prev.map((s) => (s.id === updatedShelf.id ? updatedShelf : s)));
    showToast(`Added "${newBook.title}" to Library (To Read)`);

    if (!loadStrictOfflineMode() && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      void (async () => {
        try {
          const { fetchVerifiedBookMetadata } = await import('./utils/googleBooks');
          const meta = await fetchVerifiedBookMetadata(newBook.title, newBook.author || '');
          if (!meta) return;
          const nowIso = new Date().toISOString();
          setBooks((prev) =>
            prev.map((b) => {
              if (b.id !== newBookId) return b;
              const updates: Partial<Book> = {};
              if (meta.coverUrl && !b.coverUrl) {
                updates.coverUrl = meta.coverUrl;
                updates.coverSource = 'online';
              }
              if (meta.totalPages && (!b.totalPages || b.totalPages <= 0)) {
                updates.totalPages = meta.totalPages;
              }
              if (meta.publishedYear && !b.publishedYear) {
                updates.publishedYear = meta.publishedYear;
              }
              if (meta.synopsis && !b.synopsis) {
                updates.synopsis = meta.synopsis;
              }
              if (meta.isbn && !b.isbn) {
                updates.isbn = meta.isbn;
              }
              return Object.keys(updates).length > 0 ? { ...b, ...updates, updatedAt: nowIso } : b;
            })
          );
        } catch {
          // Non-blocking background enrichment
        }
      })();
    }
  }, [showToast]);

  const handleToggleBookInShelf = useCallback((bookId: string, shelfId: string) => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const targetBook = latestBooksRef.current.find((b) => b.id === bookId);
    const targetShelf = latestLibraryStateRef.current.shelves.find((s) => s.id === shelfId);
    const currentlyInBookShelves = Boolean(targetBook?.shelves?.includes(shelfId));
    const currentlyInShelfItems = Boolean(
      targetShelf?.items?.some((it) => it.bookId === bookId && !it.deletedAt && !it.purgedAt)
    );
    const willBeAdded = !(currentlyInBookShelves || currentlyInShelfItems);

    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b;
        const current = b.shelves || [];
        const next = willBeAdded
          ? current.includes(shelfId)
            ? current
            : [...current, shelfId]
          : current.filter((s) => s !== shelfId);
        return { ...b, shelves: next, updatedAt: nowIso };
      })
    );

    setShelves((prev) =>
      prev.map((s) => {
        if (s.id !== shelfId || s.rule || s.isSmart) return s;
        const items = Array.isArray(s.items) ? s.items : [];
        if (willBeAdded) {
          const existingIdx = items.findIndex((it) => it.bookId === bookId);
          if (existingIdx >= 0) {
            const existing = items[existingIdx];
            if (!existing.deletedAt && !existing.purgedAt) return s;
            const restored = items.map((it, i) =>
              i === existingIdx ? { ...it, deletedAt: null, purgedAt: null, updatedAt: now } : it
            );
            return { ...s, items: restored, updatedAt: nowIso };
          }
          const activeCount = items.filter((it) => !it.deletedAt && !it.purgedAt).length;
          return {
            ...s,
            items: [
              ...items,
              {
                id: uid(),
                order: activeCount,
                bookId,
                createdAt: now,
                updatedAt: now,
                deletedAt: null,
                purgedAt: null,
              },
            ],
            updatedAt: nowIso,
          };
        }
        const hasLiveEntry = items.some((it) => it.bookId === bookId && !it.deletedAt && !it.purgedAt);
        if (!hasLiveEntry) return s;
        return {
          ...s,
          items: items.map((it) =>
            it.bookId === bookId && !it.deletedAt && !it.purgedAt
              ? { ...it, deletedAt: now, updatedAt: now }
              : it
          ),
          updatedAt: nowIso,
        };
      })
    );
  }, []);

  const preSearchViewModeRef = useRef<LibraryViewMode | null>(null);
  const lastLibraryDisplayModeRef = useRef<'grid' | 'list'>(
    viewMode === 'list' ? 'list' : 'grid'
  );
  if (viewMode === 'grid' || viewMode === 'list') {
    lastLibraryDisplayModeRef.current = viewMode;
  }
  const navStateRef = useRef({
    currentFilter,
    searchQuery,
    viewMode,
    isFilterPanelOpen,
  });
  navStateRef.current = { currentFilter, searchQuery, viewMode, isFilterPanelOpen };

  const navHistoryRef = useRef(navHistory);
  navHistoryRef.current = navHistory;

  const pushNavSnapshot = useCallback(
    (override?: Partial<{ filter: string; search: string; viewMode: LibraryViewMode; filterPanelOpen: boolean }>) => {
      const snap = navStateRef.current;
      setNavHistory((prev) => [
        ...prev.slice(-19),
        {
          filter: override?.filter ?? snap.currentFilter,
          search: override?.search ?? snap.searchQuery,
          viewMode: override?.viewMode ?? snap.viewMode,
          filterPanelOpen: override?.filterPanelOpen ?? snap.isFilterPanelOpen,
        },
      ]);
    },
    []
  );

  const handleViewModeChange = useCallback((nextMode: LibraryViewMode) => {
    const prevMode = navStateRef.current.viewMode;
    if (nextMode === 'shelves' || nextMode === 'hubs' || nextMode === 'dashboard') {
      preSearchViewModeRef.current = null;
    }
    if (nextMode === prevMode) return;
    if (mainScrollRef.current) {
      if (prevMode === 'dashboard') {
        dashboardScrollTopRef.current = mainScrollRef.current.scrollTop;
      } else {
        libraryScrollTopRef.current = mainScrollRef.current.scrollTop;
      }
    }
    markTabSwitchStart(prevMode, nextMode);
    if (nextMode === 'dashboard') {
      void preloadDashboardView();
      hasVisitedDashboardRef.current = true;
    } else {
      if (nextMode === 'hubs') void preloadAuthorSeriesHubsView();
      hasVisitedLibraryRef.current = true;
    }
    pushNavSnapshot();
    setViewMode(nextMode);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        if (mainScrollRef.current) {
          mainScrollRef.current.scrollTop =
            nextMode === 'dashboard' ? dashboardScrollTopRef.current : libraryScrollTopRef.current;
        }
        recordTabSwitchEnd(prevMode, nextMode);
      });
    }
  }, [pushNavSnapshot]);

  const navigateToLibraryViewSync = useCallback(
    (nextMode: LibraryViewMode, filterOverride?: string) => {
      const prevMode = navStateRef.current.viewMode;
      const prevPage =
        isVocabOpen ? 'vocab'
        : isQuotesHubOpen ? 'quotes'
        : isCuratedPageOpen ? 'curated'
        : isGenresPageOpen ? 'genres'
        : isBinOpen ? 'bin'
        : prevMode;
      if (nextMode === 'shelves' || nextMode === 'hubs' || nextMode === 'dashboard') {
        preSearchViewModeRef.current = null;
      }
      if (mainScrollRef.current && prevPage === prevMode) {
        if (prevMode === 'dashboard') {
          dashboardScrollTopRef.current = mainScrollRef.current.scrollTop;
        } else {
          libraryScrollTopRef.current = mainScrollRef.current.scrollTop;
        }
      }
      if (nextMode === 'dashboard') {
        void preloadDashboardView();
        hasVisitedDashboardRef.current = true;
      } else {
        if (nextMode === 'hubs') void preloadAuthorSeriesHubsView();
        hasVisitedLibraryRef.current = true;
      }
      markTabSwitchStart(prevPage, nextMode);
      // Update overlay flags and target viewMode in ONE synchronous commit so Library never flashes first
      setIsVocabOpen(false);
      setIsQuotesHubOpen(false);
      setIsCuratedPageOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(false);
      if (filterOverride !== undefined) {
        setCurrentFilter(filterOverride);
      }
      setViewMode(nextMode);
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          if (mainScrollRef.current) {
            mainScrollRef.current.scrollTop =
              nextMode === 'dashboard' ? dashboardScrollTopRef.current : libraryScrollTopRef.current;
          }
          recordTabSwitchEnd(prevPage, nextMode);
        });
      }
    },
    [isBinOpen, isCuratedPageOpen, isGenresPageOpen, isQuotesHubOpen, isVocabOpen]
  );

  const handleSelectFilter = useCallback((filter: string, nextViewMode?: LibraryViewMode) => {
    const snap = navStateRef.current;
    if (filter !== snap.currentFilter || (nextViewMode && nextViewMode !== snap.viewMode)) {
      pushNavSnapshot();
    }
    const resolvedMode =
      nextViewMode ??
      (snap.viewMode === 'shelves' || snap.viewMode === 'hubs' || snap.viewMode === 'dashboard'
        ? 'grid'
        : snap.viewMode);
    navigateToLibraryViewSync(resolvedMode, filter);
  }, [navigateToLibraryViewSync, pushNavSnapshot]);

  // Remember & restore per-tab pagination count and scroll position instead of resetting every switch
  useEffect(() => {
    const prevKey = prevTabKeyRef.current;
    if (prevKey !== currentFilter) {
      prevTabKeyRef.current = currentFilter;
      setVisibleCount(visibleCountByTabRef.current[currentFilter] ?? 24);
      const savedScroll = scrollTopByTabRef.current[currentFilter] ?? 0;
      window.requestAnimationFrame(() => {
        if (mainScrollRef.current) {
          mainScrollRef.current.scrollTop = savedScroll;
        }
      });
    } else {
      visibleCountByTabRef.current[currentFilter] = visibleCount;
    }
  }, [currentFilter, visibleCount]);

  useEffect(() => {
    visibleCountByTabRef.current = {};
    scrollTopByTabRef.current = {};
    setVisibleCount(24);
  }, [deferredSearchQuery, sortBy, personalRatingFilter, goodreadsRatingFilter, yearFilter, genreFilter]);

  // Preload all bottom-tab chunks on browser idle so tab switches are instant
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => preloadAllBottomTabChunks(), { timeout: 1500 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(() => preloadAllBottomTabChunks(), 600);
    return () => window.clearTimeout(timer);
  }, []);

  const logOverlaySwitch = useCallback((target: Exclude<WorkspacePage, 'library'>) => {
    const snap = backStateRef.current;
    const fromLabel = snap ? formatActiveScreenName(snap.activePage, snap.viewMode) : 'library:dashboard';
    markTabSwitchStart(fromLabel, target);
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => recordTabSwitchEnd(fromLabel, target));
    }
  }, []);

  const handleOpenVocab = useCallback(() => {
    void preloadVocabPage();
    logOverlaySwitch('vocab');
    startTransition(() => {
      setIsQuotesHubOpen(false);
      setIsCuratedPageOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(false);
      setIsVocabOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleOpenQuotesHub = useCallback(() => {
    void preloadQuotesHubPage();
    logOverlaySwitch('quotes');
    startTransition(() => {
      setQuotesHubTarget((prev) => ({ view: 'quotes', entryType: 'all', key: prev.key + 1 }));
      setIsVocabOpen(false);
      setIsCuratedPageOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(false);
      setIsQuotesHubOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleOpenNotesHub = useCallback(() => {
    void preloadQuotesHubPage();
    logOverlaySwitch('quotes');
    startTransition(() => {
      setQuotesHubTarget((prev) => ({ view: 'all_notes', entryType: 'note', key: prev.key + 1 }));
      setIsVocabOpen(false);
      setIsCuratedPageOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(false);
      setIsQuotesHubOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleOpenCurated = useCallback((shelfId?: string) => {
    void preloadCuratedPage();
    logOverlaySwitch('curated');
    startTransition(() => {
      setIsVocabOpen(false);
      setIsQuotesHubOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(false);
      setCuratedInitialShelfId(shelfId ?? null);
      setIsCuratedPageOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleOpenGenres = useCallback((genre?: string) => {
    void preloadGenresPage();
    logOverlaySwitch('genres');
    startTransition(() => {
      setIsVocabOpen(false);
      setIsQuotesHubOpen(false);
      setIsCuratedPageOpen(false);
      setIsBinOpen(false);
      setGenresInitialGenre(genre ?? null);
      setIsGenresPageOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleOpenBin = useCallback(() => {
    void preloadBinPage();
    logOverlaySwitch('bin');
    startTransition(() => {
      setIsVocabOpen(false);
      setIsQuotesHubOpen(false);
      setIsCuratedPageOpen(false);
      setIsGenresPageOpen(false);
      setIsBinOpen(true);
    });
  }, [logOverlaySwitch]);

  const handleUpdateShelf = (updated: Shelf) => {
    const stamped: Shelf = { ...updated, updatedAt: new Date().toISOString() };
    setShelves((prev) => {
      const next = prev.map((s) => (s.id === stamped.id ? stamped : s));
      void saveShelves(next).catch(() => {});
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
      void saveShelves(next).catch(() => {});
      return next;
    });
    if (currentFilter === shelfId) {
      setCurrentFilter('all');
    }
    showToast('Moved Curated List to 30-day Bin', {
      durationMs: 7000,
      actionLabel: 'Undo',
      onAction: () => handleRestoreShelf(shelfId),
    });
  };

  const handleRestoreShelf = (shelfId: string) => {
    const nowIso = new Date().toISOString();
    setShelves((prev) => {
      const next = prev.map((s) =>
        s.id === shelfId ? { ...s, deletedAt: null, updatedAt: nowIso } : s
      );
      void saveShelves(next).catch(() => {});
      return next;
    });
    showToast('Curated List restored from Bin');
  };

  const purgeShelfRecord = (s: Shelf, nowMs: number): Shelf => ({
    ...s,
    description: undefined,
    deletedAt: s.deletedAt ?? nowMs,
    purgedAt: nowMs,
    updatedAt: nowMs,
  });

  const handleDeleteShelfForever = (shelfId: string) => {
    void createPreChangeSafetySnapshot('delete_shelf_forever').catch(() => {});
    const nowMs = Date.now();
    setShelves((prev) => {
      const next = prev.map((s) => (s.id === shelfId ? purgeShelfRecord(s, nowMs) : s));
      void saveShelves(next).catch(() => {});
      return next;
    });
    setBooks((prev) =>
      prev.map((b) =>
        b.shelves?.includes(shelfId)
          ? { ...b, shelves: b.shelves.filter((s) => s !== shelfId), updatedAt: nowMs }
          : b
      )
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
      void saveBooks(updated).catch(() => {});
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
      void saveBooks(updated).catch(() => {});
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
    setAddModalFocusSection(null);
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

  // Single shared memoized selector for counts & total pages read (tabs, chips, header, goals)
  const { counts, totalPagesRead: completedPagesCount } = useMemo(
    () => computeLibraryCounts(activeBooks, activeShelves),
    [activeBooks, activeShelves]
  );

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

  // BookWise Vocabulary Words combined (merge tombstones across both stores before filtering deleted)
  const combinedVocabWords = useMemo(() => {
    const bookVocab: VocabWord[] = [];
    activeBooks.forEach((b) => {
      b.vocabWords?.forEach((v) => bookVocab.push(v));
    });
    return mergeEntityList(bookVocab, customVocabWords)
      .filter((v) => !v.deletedAt)
      .sort((a, b) => b.createdAt - a.createdAt);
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

  const activeFilterCountRef = useRef(activeFilterCount);
  activeFilterCountRef.current = activeFilterCount;

  const handleSearchChange = useCallback((nextQuery: string) => {
    setSearchQuery(nextQuery);
    const snap = navStateRef.current;
    const hasActive = nextQuery.trim().length > 0 || activeFilterCountRef.current > 0;
    const transition = resolveSearchViewTransition({
      currentViewMode: snap.viewMode,
      preSearchViewMode: preSearchViewModeRef.current,
      hasActiveSearchOrFilter: hasActive,
      currentFilter: snap.currentFilter,
    });
    preSearchViewModeRef.current = transition.preSearchViewMode;
    if (transition.viewMode !== snap.viewMode) {
      startTransition(() => {
        setViewMode(transition.viewMode);
      });
    }
  }, []);

  useEffect(() => {
    // Never hijack an explicit Dashboard view back to grid when old filters are still set
    if (viewMode === 'dashboard') return;
    const hasActive = searchQuery.trim().length > 0 || activeFilterCount > 0;
    const transition = resolveSearchViewTransition({
      currentViewMode: viewMode,
      preSearchViewMode: preSearchViewModeRef.current,
      hasActiveSearchOrFilter: hasActive,
      currentFilter,
    });
    if (transition.preSearchViewMode !== preSearchViewModeRef.current) {
      preSearchViewModeRef.current = transition.preSearchViewMode;
    }
    if (activeFilterCount > 0 && transition.viewMode !== viewMode) {
      startTransition(() => {
        setViewMode(transition.viewMode);
      });
    }
  }, [activeFilterCount, currentFilter, searchQuery, viewMode]);

  const handleClearAllFilters = () => {
    setPersonalRatingFilter('all');
    setGoodreadsRatingFilter('all');
    setYearFilter('all');
    setGenreFilter('all');
    const transition = resolveSearchViewTransition({
      currentViewMode: viewMode,
      preSearchViewMode: preSearchViewModeRef.current,
      hasActiveSearchOrFilter: searchQuery.trim().length > 0,
      currentFilter,
    });
    preSearchViewModeRef.current = transition.preSearchViewMode;
    if (transition.viewMode !== viewMode) {
      startTransition(() => setViewMode(transition.viewMode));
    }
    showToast('Reset all filters');
  };

  // Sort once per [activeBooks, sortBy] and bucket by status/favorites for O(1) instant tab switches
  const baseTabBuckets = useMemo(() => {
    let sorted: Book[];
    if (sortBy === 'title' || sortBy === 'a_to_z' || sortBy === 'atoz') {
      sorted = sortByAlphaField(activeBooks, (b) => b.title, 'title', false);
    } else if (sortBy === 'title_desc' || sortBy === 'z_to_a') {
      sorted = sortByAlphaField(activeBooks, (b) => b.title, 'title', true);
    } else if (sortBy === 'author') {
      sorted = sortByAlphaField(activeBooks, (b) => b.author, 'author', false);
    } else if (sortBy === 'author_desc') {
      sorted = sortByAlphaField(activeBooks, (b) => b.author, 'author', true);
    } else {
      sorted = activeBooks.slice().sort((a, b) => {
        if (sortBy === 'progress') {
          return getBookProgressPercent(b) - getBookProgressPercent(a);
        }
        if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
        if (sortBy === 'start') {
          const sa = b.startDate || '';
          const sb = a.startDate || '';
          return sa < sb ? -1 : sa > sb ? 1 : 0;
        }
        if (sortBy === 'finish') return getBookFinishTimestamp(b) - getBookFinishTimestamp(a);
        return (b.addedAt || 0) - (a.addedAt || 0);
      });
    }
    const buckets: Record<string, Book[]> = {
      all: sorted,
      reading: [],
      planned: [],
      completed: [],
      paused: [],
      abandoned: [],
      favorites: [],
    };
    for (let i = 0; i < sorted.length; i += 1) {
      const b = sorted[i];
      if (b.isFavorite) buckets.favorites.push(b);
      if (b.status && buckets[b.status]) buckets[b.status].push(b);
    }
    return buckets;
  }, [activeBooks, sortBy]);

  // Filtered & Sorted Books (O(1) bucket hit when switching status tabs without search/advanced filters)
  const filteredBooks = useMemo(() => {
    const q = deferredSearchQuery.toLowerCase().trim();
    const hasExtraFilters =
      Boolean(q) ||
      personalRatingFilter !== 'all' ||
      goodreadsRatingFilter !== 'all' ||
      yearFilter !== 'all' ||
      genreFilter !== 'all';

    if (!hasExtraFilters && baseTabBuckets[currentFilter]) {
      return baseTabBuckets[currentFilter];
    }

    return baseTabBuckets.all.filter((b) => {
      if (q && !bookMatchesQuery(b, q)) return false;

      if (currentFilter !== 'all') {
        if (currentFilter === 'favorites') {
          if (!b.isFavorite) return false;
        } else if (currentFilter.startsWith('genre:')) {
          const target = normalizeGenre(currentFilter.slice(6));
          if (normalizeGenre(b.genre) !== target) return false;
        } else if (currentFilter.startsWith('series:')) {
          if (b.series !== currentFilter.slice(7)) return false;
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
            } else if (!b.shelves || !b.shelves.includes(targetShelf.id)) {
              return false;
            }
          }
        } else if (b.status !== currentFilter) {
          return false;
        }
      }

      if (personalRatingFilter === '5' && b.rating !== 5) return false;
      if (personalRatingFilter === '4+' && b.rating < 4) return false;
      if (personalRatingFilter === '3+' && b.rating < 3) return false;
      if (personalRatingFilter === '0' && b.rating > 0) return false;
      if (goodreadsRatingFilter === '4.5+' && (!b.globalRating || b.globalRating < 4.5)) return false;
      if (goodreadsRatingFilter === '4.0+' && (!b.globalRating || b.globalRating < 4.0)) return false;
      if (goodreadsRatingFilter === '3.5+' && (!b.globalRating || b.globalRating < 3.5)) return false;

      if (yearFilter !== 'all') {
        const bookYear = b.startDate ? b.startDate.substring(0, 4) : (b.publishedYear ? String(b.publishedYear) : '');
        if (yearFilter === 'older') {
          if (bookYear && parseInt(bookYear) >= 2024) return false;
        } else if (bookYear !== yearFilter) {
          return false;
        }
      }

      if (genreFilter !== 'all' && normalizeGenre(b.genre) !== normalizeGenre(genreFilter)) return false;
      return true;
    });
  }, [
    baseTabBuckets,
    deferredSearchQuery,
    currentFilter,
    personalRatingFilter,
    goodreadsRatingFilter,
    yearFilter,
    genreFilter,
    activeShelves,
  ]);

  const displayedBooks = useMemo(() => {
    return filteredBooks.slice(0, visibleCount);
  }, [filteredBooks, visibleCount]);

  // Memoized A-Z (#) index scroller data (only computed for Title/Author sorts)
  const alphaSortField = useMemo(() => getAlphaSortField(sortBy), [sortBy]);
  const isAlphaDescending = useMemo(() => isAlphaSortDescending(sortBy), [sortBy]);
  const alphaIndex = useMemo(() => {
    if (!alphaSortField) return null;
    return buildAlphaIndex(
      filteredBooks,
      (b) => (alphaSortField === 'author' ? b.author : b.title),
      alphaSortField,
      isAlphaDescending
    );
  }, [filteredBooks, alphaSortField, isAlphaDescending]);

  const handleAlphaJump = useCallback(
    (itemIndex: number) => {
      if (activeBooks.length <= 60 && itemIndex >= visibleCount) {
        pendingAlphaJumpRef.current = itemIndex;
        setVisibleCount(filteredBooks.length);
        return;
      }
      listControllerRef.current?.scrollToIndex(itemIndex);
    },
    [activeBooks.length, filteredBooks.length, visibleCount]
  );

  useEffect(() => {
    if (pendingAlphaJumpRef.current === null) return;
    const target = pendingAlphaJumpRef.current;
    if (target < visibleCount || filteredBooks.length <= visibleCount) {
      pendingAlphaJumpRef.current = null;
      const frameId = window.requestAnimationFrame(() => {
        listControllerRef.current?.scrollToIndex(target);
      });
      return () => window.cancelAnimationFrame(frameId);
    }
  }, [visibleCount, filteredBooks.length]);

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
    if (currentFilter === 'all') return 'Pustak Hub';
    if (currentFilter === 'reading') return 'Reading Currently';
    if (currentFilter === 'planned') return 'Want to Read';
    if (currentFilter === 'completed') return 'Finished Books';
    if (currentFilter === 'paused') return 'On Hold';
    if (currentFilter === 'favorites') return 'Favorite Books';
    if (activeShelf) return `Curated List: ${activeShelf.name}`;
    if (currentFilter.startsWith('genre:')) return `Genre: ${currentFilter.slice(6)}`;
    return currentFilter;
  }, [currentFilter, activeShelf]);

  // Handlers (All stamp updatedAt timestamps for silent LWW sync)
  const handleSaveBook = useCallback((rawBook: Book) => {
    const book: Book = {
      ...rawBook,
      updatedAt: typeof rawBook.updatedAt === 'number' ? rawBook.updatedAt : Date.now(),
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

    if (selectedBookRef.current && selectedBookRef.current.id === book.id) {
      setSelectedBook(book);
    }
    if (previewBookRef.current && previewBookRef.current.id === book.id) {
      setPreviewBook(book);
    }
    syncProgressSheetBook(book);
    syncLinkSheetBook(book);
  }, []);

  const handleImportBooks = (newBooks: Book[]) => {
    const nowIso = new Date().toISOString();
    const stamped = newBooks.map((b) => ensureBookTimestamp(b, nowIso));
    setBooks((prev) => dedupeBooksById([...stamped, ...prev]));
  };

  const handleCommitQuickImport = useCallback(
    async (payload: QuickImportCommitPayload) => {
      const prevState = latestLibraryStateRef.current;
      const prevBooks = prevState.books.slice();
      const prevShelves = prevState.shelves.slice();

      try {
        await createPreChangeSafetySnapshot('quick_book_import');
      } catch {
        // Best effort snapshot; do not block import if quota tight
      }

      const nowIso = new Date().toISOString();
      const stamped = payload.addedBooks.map((b) => ensureBookTimestamp(b, nowIso));
      const curatedShelfId = payload.curatedShelf?.id;
      const linkedExistingSet = new Set(payload.linkedExistingBookIds || []);

      const updatedExistingBooks =
        curatedShelfId && linkedExistingSet.size > 0
          ? prevBooks.map((b) => {
              if (!linkedExistingSet.has(b.id)) return b;
              const existingShelves = b.shelves || [];
              if (existingShelves.includes(curatedShelfId)) return b;
              return { ...b, shelves: [...existingShelves, curatedShelfId], updatedAt: nowIso };
            })
          : prevBooks;

      const nextBooks = dedupeBooksById([...stamped, ...updatedExistingBooks]);
      const nextShelves = payload.curatedShelf ? [...prevShelves, payload.curatedShelf] : prevShelves;

      setBooks(nextBooks);
      if (payload.curatedShelf) {
        setShelves(nextShelves);
      }

      logger.info(
        'ui',
        'BOOK_IMPORT_OK',
        `Imported ${stamped.length} book(s), skipped ${payload.skippedDuplicates} duplicate(s), ${payload.errorsCount} error(s)`,
        {
          addedCount: stamped.length,
          skippedDuplicates: payload.skippedDuplicates,
          errorsCount: payload.errorsCount,
          coversLocalCount: payload.coversLocalCount,
          hasCuratedList: Boolean(payload.curatedShelf),
          durationMs: payload.durationMs,
        }
      );

      const summary = `Added ${stamped.length}, skipped ${payload.skippedDuplicates} duplicates, ${payload.errorsCount} errors`;
      showToast(summary, {
        durationMs: 9000,
        actionLabel: 'Undo',
        onAction: () => {
          const addedIds = stamped.map((b) => b.id);
          void runLockedLibraryReplace('undo_quick_book_import', () => ({
            books: prevBooks,
            shelves: prevShelves,
            vocabWords: prevState.customVocabWords,
            readingGoal: prevState.readingGoal,
            theme: prevState.theme,
          }))
            .then(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              void Promise.all(addedIds.map((id) => deleteBookAssets(id)));
              logger.info('ui', 'BOOK_IMPORT_UNDO', 'Undid quick book import batch', {
                revertedCount: addedIds.length,
              });
              showToast(`Undid import of ${addedIds.length} book${addedIds.length === 1 ? '' : 's'}`);
            })
            .catch(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              showToast('Import undone');
            });
        },
      });
    },
    [showToast]
  );

  const handleOpenBookById = useCallback((bookId: string) => {
    const found = latestLibraryStateRef.current.books.find(
      (b) => b.id === bookId && !b.deletedAt && !b.purgedAt
    );
    if (found) {
      markBookOpenStart();
      void preloadBookDetailPage();
      setBookDetailTarget(null);
      setSelectedBook(found);
    }
  }, []);

  const handleMergeDuplicates = useCallback(
    async (keepId: string, mergeIds: string[]) => {
      const prevState = latestLibraryStateRef.current;
      const prevBooks = prevState.books.slice();
      const prevShelves = prevState.shelves.slice();
      if (mergeIds.length === 0) return;

      try {
        await createPreChangeSafetySnapshot('merge_duplicates');
      } catch {
        // Best-effort snapshot
      }

      const result = mergeDuplicateBooks({
        books: prevBooks,
        shelves: prevShelves,
        keepId,
        mergeIds,
      });

      setBooks(result.nextBooks);
      setShelves(result.nextShelves);
      logger.info('storage', 'DUPLICATE_MERGE_DONE', 'Merged duplicate books', {
        mergedBooksCount: result.stats.mergedBooksCount,
        keptQuotesCount: result.stats.keptQuotesCount,
        duplicateQuotesMarked: result.stats.duplicateQuotesMarked,
        keptNotesCount: result.stats.keptNotesCount,
        duplicateNotesMarked: result.stats.duplicateNotesMarked,
        mergedLinksCount: result.stats.mergedLinksCount,
        repointedListItems: result.stats.repointedListItems,
      });

      const mergedCount = result.stats.mergedBooksCount;
      showToast(`Merged ${mergedCount} duplicate ${mergedCount === 1 ? 'copy' : 'copies'}`, {
        durationMs: 9000,
        actionLabel: 'Undo',
        onAction: () => {
          void runLockedLibraryReplace('undo_merge_duplicates', () => ({
            books: prevBooks,
            shelves: prevShelves,
            vocabWords: prevState.customVocabWords,
            readingGoal: prevState.readingGoal,
            theme: prevState.theme,
          }))
            .then(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              logger.info('storage', 'DUPLICATE_MERGE_UNDO', 'Undid duplicate book merge', {
                revertedBooksCount: mergedCount,
              });
              showToast('Duplicate merge undone');
            })
            .catch(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              showToast('Duplicate merge undone');
            });
        },
      });
    },
    [showToast]
  );

  const handleMergeCandidateIntoExisting = useCallback(
    async (existingBookId: string, candidate: Book) => {
      const prevState = latestLibraryStateRef.current;
      const prevBooks = prevState.books.slice();
      const prevShelves = prevState.shelves.slice();
      if (!prevBooks.some((b) => b.id === existingBookId && !b.deletedAt && !b.purgedAt)) {
        return;
      }

      try {
        await createPreChangeSafetySnapshot('merge_duplicate_candidate');
      } catch {
        // Best-effort snapshot
      }

      const candidateId = candidate.id && candidate.id !== existingBookId
        ? candidate.id
        : `cand_${uid()}`;
      const stampedCandidate: Book = { ...candidate, id: candidateId };
      const result = mergeDuplicateBooks({
        books: [...prevBooks, stampedCandidate],
        shelves: prevShelves,
        keepId: existingBookId,
        mergeIds: [candidateId],
      });
      // Do not persist a synthetic tombstone for a candidate that was never in the library.
      const nextBooks = result.nextBooks.filter((b) => b.id !== candidateId);

      setBooks(nextBooks);
      setShelves(result.nextShelves);
      logger.info('storage', 'DUPLICATE_MERGE_DONE', 'Merged incoming duplicate into existing book', {
        mergedBooksCount: 1,
        keptQuotesCount: result.stats.keptQuotesCount,
        duplicateQuotesMarked: result.stats.duplicateQuotesMarked,
        keptNotesCount: result.stats.keptNotesCount,
        duplicateNotesMarked: result.stats.duplicateNotesMarked,
        mergedLinksCount: result.stats.mergedLinksCount,
        repointedListItems: result.stats.repointedListItems,
      });

      showToast('Merged into existing book', {
        durationMs: 9000,
        actionLabel: 'Undo',
        onAction: () => {
          void runLockedLibraryReplace('undo_merge_duplicate_candidate', () => ({
            books: prevBooks,
            shelves: prevShelves,
            vocabWords: prevState.customVocabWords,
            readingGoal: prevState.readingGoal,
            theme: prevState.theme,
          }))
            .then(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              showToast('Merge undone');
            })
            .catch(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              showToast('Merge undone');
            });
        },
      });
    },
    [showToast]
  );

  const handleCommitExchangeImport = useCallback(
    async (committed: ExchangeImportCommitResult, meta: ExchangeCommitMeta) => {
      const prevState = latestLibraryStateRef.current;
      const prevBooks = prevState.books.slice();
      const prevShelves = prevState.shelves.slice();

      try {
        await createPreChangeSafetySnapshot('exchange_import');
      } catch {
        // Best-effort snapshot
      }

      const nowIso = new Date().toISOString();
      const nextBooks = dedupeBooksById(
        committed.nextBooks.map((b) => ensureBookTimestamp(b, nowIso))
      );
      setBooks(nextBooks);
      if (committed.addedLists > 0) {
        setShelves(committed.nextShelves);
      }

      logger.info(
        'ui',
        'EXCHANGE_IMPORT_OK',
        `Imported ${meta.addedNotes} note(s) and ${meta.addedQuotes} quote(s)`,
        {
          addedNotes: meta.addedNotes,
          addedQuotes: meta.addedQuotes,
          createdBooks: meta.createdBooks,
          addedLists: meta.addedLists,
          skippedCount: meta.skippedCount,
          durationMs: meta.durationMs,
        }
      );

      const parts: string[] = [];
      if (meta.addedNotes > 0) parts.push(`${meta.addedNotes} note${meta.addedNotes === 1 ? '' : 's'}`);
      if (meta.addedQuotes > 0) parts.push(`${meta.addedQuotes} quote${meta.addedQuotes === 1 ? '' : 's'}`);
      if (meta.addedLists > 0) parts.push(`${meta.addedLists} list${meta.addedLists === 1 ? '' : 's'}`);
      const summary = parts.length > 0
        ? `Imported ${parts.join(', ')}`
        : 'No new items imported';

      showToast(summary, {
        durationMs: 9000,
        actionLabel: 'Undo',
        onAction: () => {
          void runLockedLibraryReplace('undo_exchange_import', () => ({
            books: prevBooks,
            shelves: prevShelves,
            vocabWords: prevState.customVocabWords,
            readingGoal: prevState.readingGoal,
            theme: prevState.theme,
          }))
            .then(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              logger.info('ui', 'EXCHANGE_IMPORT_UNDO', 'Undid exchange import batch', {
                revertedNotes: meta.addedNotes,
                revertedQuotes: meta.addedQuotes,
              });
              showToast('Notes & quotes import undone');
            })
            .catch(() => {
              setBooks(prevBooks);
              setShelves(prevShelves);
              showToast('Import undone');
            });
        },
      });
    },
    [showToast]
  );

  const handleSelectBook = useCallback(
    (book: Book, options?: { initialTab?: BookDetailTab; initialNoteId?: string | null }) => {
      markBookOpenStart();
      void preloadBookDetailPage();
      setBookDetailTarget(
        options?.initialTab || options?.initialNoteId
          ? { tab: options.initialTab, noteId: options.initialNoteId ?? null }
          : null
      );
      setSelectedBook(book);
    },
    []
  );

  const handleCloseBookDetail = useCallback(() => {
    setSelectedBook(null);
    setBookDetailTarget(null);
  }, []);

  const handleEditBook = useCallback((book: Book, options?: { focusSection?: 'links' }) => {
    void preloadAddBookModal();
    setEditingBook(book);
    setAddModalInitialTab('manual');
    setAddModalInitialFiles([]);
    setAddModalFocusSection(options?.focusSection ?? null);
    setIsAddModalOpen(true);
  }, []);

  const totalQuotesCount = useMemo(() => {
    return activeBooks.reduce((sum, b) => {
      const seen = new Set<string>();
      (b.highlights || []).forEach((h) => {
        if (!h.deletedAt) seen.add(h.id);
      });
      (b.quotes || []).forEach((q) => {
        if (!q.deletedAt) seen.add(q.id);
      });
      return sum + seen.size;
    }, 0);
  }, [activeBooks]);

  const totalNotesCount = useMemo(() => countTotalBookNotes(activeBooks), [activeBooks]);

  const handleToggleFavorite = useCallback((book: Book) => {
    const nextFav = !book.isFavorite;
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) => (b.id === book.id ? { ...b, isFavorite: nextFav, updatedAt: nowIso } : b))
    );
    showToast(nextFav ? `Added "${book.title}" to Favorites` : `Removed "${book.title}" from Favorites`);
  }, [showToast]);

  const canGoBackTopbar =
    navHistory.length > 0 ||
    currentFilter !== 'all' ||
    searchQuery.trim().length > 0 ||
    viewMode !== rootViewMode ||
    isFilterPanelOpen ||
    activeFilterCount > 0;

  const handleGoBackTopbar = useCallback(() => {
    preSearchViewModeRef.current = null;
    const history = navHistoryRef.current;
    if (history.length > 0) {
      const prev = history[history.length - 1];
      setNavHistory((h) => h.slice(0, -1));
      startTransition(() => {
        setCurrentFilter(prev.filter);
        setSearchQuery(prev.search);
        setViewMode(prev.viewMode);
        setIsFilterPanelOpen(prev.filterPanelOpen);
      });
      return;
    }
    startTransition(() => {
      setCurrentFilter('all');
      setSearchQuery('');
      setIsFilterPanelOpen(false);
      setPersonalRatingFilter('all');
      setGoodreadsRatingFilter('all');
      setYearFilter('all');
      setGenreFilter('all');
      setViewMode(rootViewMode);
    });
  }, [rootViewMode]);

  const handleOpenAddManual = useCallback(() => {
    setEditingBook(null);
    setAddModalFocusSection(null);
    setAddModalInitialTab('lookup');
    setAddModalInitialFiles([]);
    setIsAddModalOpen(true);
  }, []);

  const handleOpenAddIngest = useCallback(() => {
    setEditingBook(null);
    setAddModalFocusSection(null);
    setAddModalInitialTab('ingest');
    setAddModalInitialFiles([]);
    setIsAddModalOpen(true);
  }, []);

  const handleOpenGoalModal = useCallback(() => setIsGoalModalOpen(true), []);
  const handleOpenInsightsModal = useCallback(() => setIsInsightsOpen(true), []);
  const handleOpenYearInBooks = useCallback((year?: number) => {
    void preloadYearInBooksModal();
    setYearInBooksState({ isOpen: true, year });
  }, []);
  const handleCloseYearInBooks = useCallback(() => {
    setYearInBooksState((prev) => ({ ...prev, isOpen: false }));
  }, []);
  const handleSeeAllCompleted = useCallback(() => {
    setSortBy('finish');
    handleSelectFilter('completed', 'grid');
  }, [handleSelectFilter]);
  const handleOpenInsights = useCallback(() => {
    setSettingsInitialScreen('report');
    setIsSettingsOpen(true);
  }, []);
  const handleOpenAuthSync = useCallback(() => {
    setSettingsInitialScreen('sync');
    setIsSettingsOpen(true);
  }, []);
  const handleOpenSettingsTopbar = useCallback((screen: ScreenView = 'main') => {
    setSettingsInitialScreen(screen);
    setIsSettingsOpen(true);
  }, []);
  const handleOpenIsbnScanner = useCallback(() => setIsIsbnScannerOpen(true), []);
  const handleToggleFilterPanel = useCallback(() => setIsFilterPanelOpen((o) => !o), []);
  const handleToggleSidebar = useCallback(() => setIsSidebarOpen((o) => !o), []);

  const handleOpenShelvesView = useCallback(() => {
    setIsViewMenuOpen(false);
    navigateToLibraryViewSync('shelves');
  }, [navigateToLibraryViewSync]);

  const handleOpenHubsView = useCallback(() => {
    setIsViewMenuOpen(false);
    navigateToLibraryViewSync('hubs');
  }, [navigateToLibraryViewSync]);

  const handleOpenLibrary = useCallback(() => {
    const snap = navStateRef.current;
    const currentActivePage: WorkspacePage = isBinOpen
      ? 'bin'
      : isCuratedPageOpen
        ? 'curated'
        : isGenresPageOpen
          ? 'genres'
          : isQuotesHubOpen
            ? 'quotes'
            : isVocabOpen
              ? 'vocab'
              : 'library';
    const action = resolveLibraryTapAction({
      activePage: currentActivePage,
      currentViewMode: snap.viewMode,
      lastLibraryDisplayMode: lastLibraryDisplayModeRef.current,
      currentFilter: snap.currentFilter,
      searchQuery: snap.searchQuery,
      activeFilterCount: activeFilterCountRef.current,
    });
    setIsViewMenuOpen(false);
    if (action.shouldResetFilters) {
      preSearchViewModeRef.current = null;
      setSearchQuery('');
      setPersonalRatingFilter('all');
      setGoodreadsRatingFilter('all');
      setYearFilter('all');
      setGenreFilter('all');
      libraryScrollTopRef.current = 0;
      navigateToLibraryViewSync(action.targetViewMode, 'all');
      if (action.shouldScrollToTop && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => {
          if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
        });
      }
      return;
    }
    navigateToLibraryViewSync(action.targetViewMode);
  }, [
    isBinOpen,
    isCuratedPageOpen,
    isGenresPageOpen,
    isQuotesHubOpen,
    isVocabOpen,
    navigateToLibraryViewSync,
  ]);

  const handleSelectViewModeFromSidebar = useCallback((mode: LibraryViewMode) => {
    const snap = navStateRef.current;
    if (mode !== snap.viewMode || snap.currentFilter !== 'all') {
      pushNavSnapshot();
    }
    navigateToLibraryViewSync(mode, 'all');
  }, [navigateToLibraryViewSync, pushNavSnapshot]);

  const handleShelfFilterChange = useCallback((filter: string) => {
    pushNavSnapshot();
    startTransition(() => {
      setCurrentFilter(filter);
      setViewMode('grid');
    });
  }, [pushNavSnapshot]);

  const handleSelectAuthorHub = useCallback((authorName: string) => {
    pushNavSnapshot();
    startTransition(() => {
      setSearchQuery(authorName);
      setViewMode('grid');
    });
    showToast(`Filtered by author: ${authorName}`);
  }, [pushNavSnapshot, showToast]);

  const handleSelectSeriesHub = useCallback((seriesFilter: string) => {
    pushNavSnapshot();
    startTransition(() => {
      setCurrentFilter(seriesFilter);
      setViewMode('grid');
    });
  }, [pushNavSnapshot]);

  const activeReadingBooks = useMemo(
    () => activeBooks.filter((b) => b.status === 'reading'),
    [activeBooks]
  );

  const favoriteBooks = useMemo(
    () => activeBooks.filter((b) => b.isFavorite),
    [activeBooks]
  );

  const handleToggleQuickTheme = useCallback(() => {
    setTheme((prev) =>
      prev === 'light' || prev === 'white' || prev === 'parchment' ? 'dark' : 'light'
    );
  }, []);

  const sidebarSyncLabel =
    syncBanner.status === 'syncing'
      ? 'Syncing...'
      : syncBanner.lastMessage && syncBanner.lastMessage !== 'Ready'
        ? syncBanner.lastMessage
        : 'Sync · Google Drive';

  // Soft-delete book (moves to 30-day Bin and propagates deletedAt tombstone)
  const handleDeleteBook = (id: string) => {
    const nowIso = new Date().toISOString();
    setBooks((prev) =>
      prev.map((b) =>
        b.id === id ? { ...b, deletedAt: nowIso, updatedAt: nowIso } : b
      )
    );
    if (selectedBook?.id === id) setSelectedBook(null);
    showToast('Moved book to 30-day Bin', {
      durationMs: 7000,
      actionLabel: 'Undo',
      onAction: () => handleRestoreBook(id),
    });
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

  const purgeBookRecord = (b: Book, nowMs: number): Book => ({
    ...b,
    notes: '',
    synopsis: undefined,
    coverUrl: null,
    hasLocalCover: false,
    fileContent: null,
    hasLocalText: false,
    fileUrl: null,
    hasFile: false,
    fileName: null,
    fileId: null,
    highlights: (b.highlights || []).map((h) => ({
      ...h,
      text: '',
      note: undefined,
      deletedAt: h.deletedAt ?? nowMs,
      purgedAt: nowMs,
      updatedAt: nowMs,
    })),
    quotes: (b.quotes || []).map((q) => ({
      ...q,
      text: '',
      note: undefined,
      deletedAt: q.deletedAt ?? nowMs,
      purgedAt: nowMs,
      updatedAt: nowMs,
    })),
    noteItems: (b.noteItems || []).map((n) => ({
      ...n,
      text: '',
      deletedAt: n.deletedAt ?? nowMs,
      purgedAt: nowMs,
      updatedAt: nowMs,
    })),
    deletedAt: b.deletedAt ?? nowMs,
    purgedAt: nowMs,
    updatedAt: nowMs,
  });

  const handleDeleteBookForever = (id: string) => {
    void createPreChangeSafetySnapshot('delete_book_forever').catch(() => {});
    const nowMs = Date.now();
    deleteBookFile(id);
    setBooks((prev) => prev.map((b) => (b.id === id ? purgeBookRecord(b, nowMs) : b)));
    showToast('Book permanently deleted');
  };

  const handleEmptyBin = () => {
    void createPreChangeSafetySnapshot('empty_bin').catch(() => {});
    const nowMs = Date.now();
    trashedBooks.forEach((b) => deleteBookFile(b.id));
    setBooks((prev) =>
      prev.map((b) => (b.deletedAt && !b.purgedAt ? purgeBookRecord(b, nowMs) : b))
    );
    setShelves((prev) => {
      const next = prev.map((s) => (s.deletedAt && !s.purgedAt ? purgeShelfRecord(s, nowMs) : s));
      void saveShelves(next).catch(() => {});
      return next;
    });
    showToast('Bin emptied');
  };

  const progressSheetBook = useMemo(() => {
    if (!progressSheet.isOpen || !progressSheet.bookId) return null;
    return books.find((b) => b.id === progressSheet.bookId) ?? progressSheet.book;
  }, [progressSheet, books]);

  const linkSheetBook = useMemo(() => {
    if (!linkSheet.isOpen || !linkSheet.bookId) return null;
    return books.find((b) => b.id === linkSheet.bookId) ?? linkSheet.book;
  }, [linkSheet, books]);

  const anyModalOpen = Boolean(
    previewBook ||
      selectedBook ||
      progressSheet.isOpen ||
      linkSheet.isOpen ||
      isAddModalOpen ||
      isSettingsOpen ||
      isGoalModalOpen ||
      isInsightsOpen ||
      yearInBooksState.isOpen ||
      isAuthModalOpen ||
      isIsbnScannerOpen
  );

  // Drawer swipe, keyboard toggle, Escape, and Android back button are unified inside <Drawer />.

  const activePage: WorkspacePage = isVocabOpen
    ? 'vocab'
    : isQuotesHubOpen
      ? 'quotes'
      : isCuratedPageOpen
        ? 'curated'
        : isGenresPageOpen
          ? 'genres'
          : isBinOpen
            ? 'bin'
            : 'library';

  // Keep latest navigation state in refs for the native Android hardware back button handler
  const backStateRef = useRef({
    startPage: dashboardSettings.startPage,
    activePage,
    viewMode,
    navHistoryLength: navHistory.length,
    currentFilter,
    searchQuery,
    activeFilterCount,
    isFilterPanelOpen,
    isSidebarOpen,
    anyModalOpen,
  });
  backStateRef.current = {
    startPage: dashboardSettings.startPage,
    activePage,
    viewMode,
    navHistoryLength: navHistory.length,
    currentFilter,
    searchQuery,
    activeFilterCount,
    isFilterPanelOpen,
    isSidebarOpen,
    anyModalOpen,
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let removeHandle: (() => void) | null = null;
    let appMod: typeof import('@capacitor/app')['App'] | null = null;

    void import('@capacitor/app')
      .then(({ App }) => {
        appMod = App;
        return App.addListener('backButton', () => {
          if (disposed) return;
          const s = backStateRef.current;
          // Let open drawer or modals/sheets handle their own back press
          if (s.isSidebarOpen || s.anyModalOpen) return;

          const decision = resolveBackNavigationAction({
            startPage: s.startPage,
            activePage: s.activePage,
            viewMode: s.viewMode,
            navHistoryLength: s.navHistoryLength,
            currentFilter: s.currentFilter,
            searchQuery: s.searchQuery,
            activeFilterCount: s.activeFilterCount,
            isFilterPanelOpen: s.isFilterPanelOpen,
          });

          if (decision.type === 'exit') {
            void appMod?.exitApp();
            return;
          }
          if (decision.type === 'pop_history') {
            handleGoBackTopbar();
            return;
          }
          if (decision.type === 'close_overlay' || decision.type === 'go_start') {
            preSearchViewModeRef.current = null;
            setSearchQuery('');
            setIsFilterPanelOpen(false);
            setPersonalRatingFilter('all');
            setGoodreadsRatingFilter('all');
            setYearFilter('all');
            setGenreFilter('all');
            navigateToLibraryViewSync(decision.targetViewMode, 'all');
          }
        });
      })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeHandle = () => {
            void handle.remove();
          };
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      removeHandle?.();
    };
  }, [handleGoBackTopbar, navigateToLibraryViewSync]);

  useEffect(() => {
    let screen = formatActiveScreenName(activePage, viewMode);
    if (isSettingsOpen) screen = 'modal:settings';
    else if (isAddModalOpen) screen = 'modal:add-book';
    else if (selectedBook) screen = 'modal:book-detail';
    else if (previewBook) screen = 'modal:book-preview';
    else if (progressSheet.isOpen) screen = 'modal:update-progress';
    else if (linkSheet.isOpen) screen = 'modal:add-link';
    else if (isGoalModalOpen) screen = 'modal:reading-goals';
    else if (isInsightsOpen) screen = 'modal:reading-insights';
    else if (yearInBooksState.isOpen) screen = 'modal:year-in-books';
    else if (isAuthModalOpen) screen = 'modal:auth';
    else if (isIsbnScannerOpen) screen = 'modal:isbn-scanner';
    setActiveScreenName(screen);
  }, [
    activePage,
    viewMode,
    isSettingsOpen,
    isAddModalOpen,
    selectedBook,
    previewBook,
    progressSheet.isOpen,
    linkSheet.isOpen,
    isGoalModalOpen,
    isInsightsOpen,
    yearInBooksState.isOpen,
    isAuthModalOpen,
    isIsbnScannerOpen,
  ]);

  const handleConfirmIdbSnapshotRestore = async () => {
    setIsRestoringSnapshot(true);
    try {
      const restored = await restoreFromLatestSafetySnapshot();
      setBooks(restored.books);
      setShelves(restored.shelves);
      setCustomVocabWords(restored.vocabWords);
      setReadingGoal(restored.readingGoal);
      setTheme(restored.theme);
      setShowIdbRecoveryPrompt(false);
      setIsConfirmingSnapshotRestore(false);
      setStartupFailLines([]);
      showToast(`Restored ${restored.books.length} books from latest safety snapshot ✓`);
    } catch {
      showToast('Could not restore safety snapshot. Open Settings → Diagnostics for details.');
    } finally {
      setIsRestoringSnapshot(false);
    }
  };

  return (
    <AppLogoProvider logoId={appLogoId}>
      <div className="flex h-screen supports-[height:100dvh]:h-dvh w-screen overflow-hidden bg-[var(--bg)] text-[var(--text)] select-none">
        {/* Background Sync & Backup Coordinator (lazy-loaded) */}
        <Suspense fallback={null}>
          <UnifiedSyncBackupCoordinator
            books={books}
            shelves={shelves}
            vocabWords={customVocabWords}
            readingGoal={readingGoal}
            theme={theme}
            appLogoId={appLogoId}
            onApplyMergedPayload={handleApplyMergedPayload}
            onStatusChange={setSyncBanner}
            showToast={showToast}
          />
        </Suspense>

        {isPreparingStorage && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 right-4 z-[70] px-3.5 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] shadow-lg text-xs font-medium text-[var(--text)]"
          >
            Preparing storage…
          </div>
        )}

      {/* Sidebar */}
      <Sidebar
        currentFilter={currentFilter}
        onFilterChange={handleSelectFilter}
        counts={counts}
        genres={genres}
        seriesList={seriesList}
        shelves={activeShelves}
        readingBooks={activeReadingBooks}
        favoriteBooks={favoriteBooks}
        onSelectBook={handleSelectBook}
        onAddShelf={handleAddShelf}
        onDeleteShelf={handleDeleteShelf}
        readingGoal={readingGoal}
        onOpenAddModal={handleOpenAddManual}
        onOpenGoalModal={handleOpenGoalModal}
        onOpenBookDrop={handleOpenAddIngest}
        onOpenInsights={handleOpenInsights}
        onOpenSettings={handleOpenSettingsTopbar}
        onOpenVocab={handleOpenVocab}
        onOpenQuotesHub={handleOpenQuotesHub}
        quotesCount={totalQuotesCount}
        onOpenNotesHub={handleOpenNotesHub}
        notesCount={totalNotesCount}
        onOpenCurated={handleOpenCurated}
        onOpenGenres={handleOpenGenres}
        onOpenBin={handleOpenBin}
        onOpenShelvesView={handleOpenShelvesView}
        onOpenHubsView={handleOpenHubsView}
        onOpenDashboard={() => {
          setIsViewMenuOpen(false);
          navigateToLibraryViewSync('dashboard');
        }}
        onOpenLibrary={handleOpenLibrary}
        onSelectViewMode={handleSelectViewModeFromSidebar}
        currentViewMode={viewMode}
        binCount={trashedBooks.length + trashedShelves.length}
        theme={theme}
        onToggleTheme={handleToggleQuickTheme}
        syncStatusLabel={sidebarSyncLabel}
        isSyncing={syncBanner.status === 'syncing'}
        activePage={activePage}
        isOpen={isSidebarOpen}
        onToggleSidebar={handleToggleSidebar}
        onSetOpen={setIsSidebarOpen}
        swipeEnabled={swipeDrawerEnabled}
        canSwipe={!anyModalOpen && !isWideRail}
        pinned={isWideRail}
        backgroundRef={mainWorkspaceRef}
      />

        {/* Startup Light Health Check FAIL Banner (dismissible, shown ONLY on FAIL) */}
        {startupFailLines.length > 0 && !isStartupBannerDismissed && (
          <div
            role="status"
            className="fixed top-3 left-1/2 -translate-x-1/2 z-[75] max-w-md w-[calc(100%-1.5rem)] px-3.5 py-2.5 rounded-2xl bg-[var(--surface)] border border-rose-500/40 shadow-lg flex items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <div className="min-w-0 text-xs">
                <span className="font-bold text-[var(--text)]">
                  Startup check found {startupFailLines.length}{' '}
                  {startupFailLines.length === 1 ? 'issue' : 'issues'}
                </span>
                <p className="text-[11px] text-[var(--text3)] truncate">
                  {startupFailLines[0].message}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setIsStartupBannerDismissed(true);
                  handleOpenSettings('diagnostics');
                }}
                className="px-2.5 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-[11px] font-bold cursor-pointer"
              >
                Diagnostics
              </button>
              <button
                type="button"
                onClick={() => setIsStartupBannerDismissed(true)}
                aria-label="Dismiss health notice"
                className="w-6 h-6 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* IndexedDB Load Failure Recovery Screen (Confirm-gated, never automatic) */}
        {showIdbRecoveryPrompt && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="IndexedDB recovery"
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4"
          >
            <div className="max-w-md w-full rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-5 space-y-4 shadow-2xl">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="font-serif-title font-bold text-base text-[var(--text)]">
                    IndexedDB library failed to load
                  </h2>
                  <p className="text-xs text-[var(--text3)] leading-relaxed">
                    Your fallback storage is active so nothing was overwritten.{' '}
                    {recoverySnapshot
                      ? `Latest safety snapshot from ${new Date(recoverySnapshot.savedAt).toLocaleString()} (${recoverySnapshot.booksCount} books) is available.`
                      : 'You can inspect diagnostics or reload.'}
                  </p>
                </div>
              </div>

              {isConfirmingSnapshotRestore && recoverySnapshot ? (
                <div className="p-3 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-2.5">
                  <p className="text-xs text-[var(--text)] leading-relaxed">
                    Confirm restore from safety snapshot ({recoverySnapshot.booksCount} books)? Current fallback state will be snapshotted first.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isRestoringSnapshot}
                      onClick={handleConfirmIdbSnapshotRestore}
                      className="flex-1 h-9 px-3 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isRestoringSnapshot ? 'Restoring…' : 'Confirm Restore'}
                    </button>
                    <button
                      type="button"
                      disabled={isRestoringSnapshot}
                      onClick={() => setIsConfirmingSnapshotRestore(false)}
                      className="h-9 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowIdbRecoveryPrompt(false)}
                    className="h-9 px-3.5 rounded-full bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] cursor-pointer"
                  >
                    Continue without restoring
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowIdbRecoveryPrompt(false);
                      handleOpenSettings('diagnostics');
                    }}
                    className="h-9 px-3.5 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] cursor-pointer"
                  >
                    Open Diagnostics
                  </button>
                  {recoverySnapshot && (
                    <button
                      type="button"
                      onClick={() => setIsConfirmingSnapshotRestore(true)}
                      className="h-9 px-4 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer"
                    >
                      Restore from latest safety snapshot
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

      {/* Main Area */}
      <div ref={mainWorkspaceRef} className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative">
        <WorkspaceViewport
          activePage={activePage}
          suppressSwitchLog
          renderHome={() => (
            <ErrorBoundary screenName={`tab:library:${viewMode}`} variant="panel">
            <>
        {/* Topbar */}
        <Topbar
          title={pageTitle}
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          onOpenSettings={handleOpenSettingsTopbar}
          onOpenVocab={handleOpenVocab}
          onOpenQuotesHub={handleOpenQuotesHub}
          onOpenIsbnScanner={handleOpenIsbnScanner}
          onOpenAuthModal={handleOpenAuthSync}
          isFilterPanelOpen={isFilterPanelOpen}
          onToggleFilterPanel={handleToggleFilterPanel}
          activeFilterCount={activeFilterCount}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={handleToggleSidebar}
          canGoBack={canGoBackTopbar}
          onBack={handleGoBackTopbar}
          hasAppUpdate={hasAppUpdate}
        />

        {/* Collapsible Filter Panel (inline grid-rows collapse on sm+, BottomSheet on mobile) */}
        <FilterPanel
          isOpen={isFilterPanelOpen}
          onClose={() => setIsFilterPanelOpen(false)}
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

        {/* Scrollable Main Content (density padding, safe areas, max content width) */}
        <div className="relative flex-1 min-h-0 flex flex-col">
        <main
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto overscroll-contain pt-[var(--page-py,8px)] pl-[max(var(--page-px,12px),env(safe-area-inset-left,0px))] pr-[max(var(--page-px,12px),env(safe-area-inset-right,0px))] pb-[max(6.25rem,calc(env(safe-area-inset-bottom,0px)+5.25rem))]"
        >
          <div className="w-full max-w-[var(--content-max-w,1280px)] mx-auto min-w-0">
          {/* Dedicated Curated List Banner */}
          {activeShelf && (
            <div className="m3-animate-in mb-[var(--section-gap,8px)] p-3 rounded-[var(--rad-lg,16px)] bg-[var(--surface2)] border border-[var(--border)] shadow-xs flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <M3ShapeBadge shape="clover4" className="w-10 h-10 text-lg shrink-0">
                  <span>{activeShelf.icon || '📚'}</span>
                </M3ShapeBadge>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
                      Curated List
                    </span>
                    <span className="text-[var(--text3)]" aria-hidden="true">·</span>
                    <span className="text-[11px] text-[var(--text3)] font-mono tabular-nums">
                      {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'}
                    </span>
                  </div>
                  <h1 className="font-serif-title font-bold text-base text-[var(--text)] leading-tight truncate">
                    {activeShelf.name}
                  </h1>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => handleOpenCurated(activeShelf.id)}
                  className="m3-press min-h-[44px] px-3 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                  title="Manage this list on the Curated Lists page"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Manage</span>
                </button>
              </div>
            </div>
          )}

          {/* Dedicated Genre Banner */}
          {activeGenreName && (
            <div className="m3-animate-in mb-[var(--section-gap,8px)] p-3 rounded-[var(--rad-lg,16px)] bg-[var(--surface2)] border border-[var(--border)] shadow-xs flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <M3ShapeBadge shape="gem" className="w-10 h-10 shrink-0">
                  <Tag className="w-4 h-4 text-[var(--amber)]" />
                </M3ShapeBadge>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
                      Genre
                    </span>
                    <span className="text-[var(--text3)]" aria-hidden="true">·</span>
                    <span className="text-xs text-[var(--text3)] font-mono tabular-nums">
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

          {/* Stats line merged into status tab row & Bookshelves header subtitle */}

          {/* Compact Last Sync Status & Manual Sync Strip (shown only when connected or on error) */}
          {(() => {
            const rules = loadSyncRules();
            const statuses = loadProviderStatuses();
            const active =
              rules.activeProvider !== 'none'
                ? rules.activeProvider
                : statuses.gdrive?.connected
                  ? 'gdrive'
                  : null;
            if (!active && syncBanner.status !== 'error') return null;
            const lastAt = active ? statuses[active]?.lastSyncedAt : undefined;
            const isReconnect = syncBanner.lastMessage === 'Reconnect Google';
            const summary = formatSyncStatusSummary(syncBanner, lastAt, isReconnect);
            return (
              <div className="mb-[var(--section-gap,8px)] px-3 py-1.5 rounded-[var(--rad-md,12px)] bg-[var(--surface)] border border-[var(--border)]/70 flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={`truncate font-medium ${
                    summary.tone === 'error'
                      ? 'text-[var(--red)]'
                      : summary.tone === 'syncing'
                        ? 'text-[var(--amber)]'
                        : 'text-[var(--text3)]'
                  }`}
                >
                  {summary.label}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    isReconnect
                      ? handleOpenSettings('sync')
                      : triggerUnifiedSyncNow(active || undefined, true)
                  }
                  disabled={syncBanner.status === 'syncing'}
                  className="m3-press min-h-[32px] px-2.5 py-1 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isReconnect ? 'Reconnect' : syncBanner.status === 'syncing' ? 'Syncing…' : 'Sync'}
                </button>
              </div>
            );
          })()}

          {/* Optional Dismissible Android App Update Banner */}
          {showHomeUpdateBanner && selfUpdateEntry && (
            <div className="mb-[var(--section-gap,8px)] px-3 py-2 rounded-[var(--rad-lg,16px)] bg-[var(--surface2)] border border-[var(--amber)]/35 flex items-center justify-between gap-2 text-[12px]">
              <div className="min-w-0">
                <p className="font-semibold text-[var(--text)] truncate">
                  Update available: v{selfUpdateEntry.latestVersionName}
                  {selfUpdateEntry.latestVersionCode ? ` (build ${selfUpdateEntry.latestVersionCode})` : ''}
                </p>
                <p className="text-[11px] text-[var(--text3)] truncate">
                  Open Updates to review notes and SHA-256 checksum.
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {selfUpdateEntry.downloadUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      void openExternalUrl(selfUpdateEntry.downloadUrl!).then((ok) => {
                        if (!ok) showToast('Could not open download link');
                      });
                    }}
                    className="m3-press min-h-[36px] px-2.5 py-1 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-semibold cursor-pointer"
                  >
                    Update
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenSettings('updates')}
                  className="m3-press px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-medium cursor-pointer"
                >
                  Details
                </button>
                <button
                  type="button"
                  aria-label="Dismiss update banner"
                  onClick={() => {
                    if (selfUpdateEntry.latestVersionCode) {
                      dismissUpdateBuild(selfUpdateEntry.latestVersionCode);
                      setDismissedUpdateBuild(selfUpdateEntry.latestVersionCode);
                    }
                  }}
                  className="m3-press p-1 rounded-lg text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Single-Row Status Filter Tabs & View Switcher (keeps 44px hit areas across densities) */}
          <div
            data-status-view-row="true"
            className="mb-[var(--section-gap,8px)] flex items-center justify-between gap-1.5 min-w-0"
          >
            {/* Horizontally Scrollable Segmented Status Filter Tabs */}
            <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar min-w-0 flex-1">
              {[
                { id: 'all', label: 'All', count: counts['all'] || 0, color: STATUS_COLOR_MAP.all },
                { id: 'reading', label: 'Reading', count: counts['reading'] || 0, color: STATUS_COLOR_MAP.reading },
                { id: 'planned', label: 'To Read', count: counts['planned'] || 0, color: STATUS_COLOR_MAP.planned },
                { id: 'completed', label: 'Finished', count: counts['completed'] || 0, color: STATUS_COLOR_MAP.completed },
                { id: 'paused', label: 'On Hold', count: counts['paused'] || 0, color: STATUS_COLOR_MAP.paused },
                { id: 'favorites', label: 'Favorites', count: counts['favorites'] || 0, color: STATUS_COLOR_MAP.favorites },
              ].map((tab) => {
                const isActive = currentFilter === tab.id && viewMode !== 'shelves' && viewMode !== 'dashboard';
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      if (mainScrollRef.current) {
                        scrollTopByTabRef.current[currentFilter] = mainScrollRef.current.scrollTop;
                      }
                      if (currentFilter !== tab.id || viewMode === 'shelves' || viewMode === 'hubs' || viewMode === 'dashboard') {
                        pushNavSnapshot();
                      }
                      startTransition(() => {
                        setCurrentFilter(tab.id);
                        if (viewMode === 'shelves' || viewMode === 'hubs' || viewMode === 'dashboard') {
                          setViewMode('grid');
                        }
                      });
                    }}
                    className="m3-press min-h-[44px] px-0.5 flex items-center shrink-0 cursor-pointer"
                  >
                    <span
                      className={`px-2.5 py-1.5 rounded-[var(--rad-sm,10px)] text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors border ${
                        isActive
                          ? 'bg-[var(--surface2)] text-[var(--text)] border-[var(--amber)]/60 shadow-2xs'
                          : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface)] border-transparent'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        data-status-dot={tab.id}
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: tab.color }}
                      />
                      <span>{tab.label}</span>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text3)]">
                        {tab.count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Library-only compact View Dropdown trigger (icon + chevron, no text label) */}
            {(viewMode === 'grid' || viewMode === 'list') && (
              <button
                ref={viewButtonRef}
                type="button"
                data-view-menu-trigger="true"
                onClick={() => setIsViewMenuOpen((open) => !open)}
                aria-label={`Choose view (current: ${viewMode === 'list' ? 'List' : 'Poster'})`}
                aria-haspopup="menu"
                aria-expanded={isViewMenuOpen}
                title={`View: ${viewMode === 'list' ? 'List' : 'Poster'}`}
                className="m3-press min-w-[44px] min-h-[44px] px-2 rounded-[var(--rad-md,12px)] bg-[var(--surface)] border border-[var(--border)] text-[var(--amber)] flex items-center justify-center gap-0.5 shrink-0 cursor-pointer"
              >
                {viewMode === 'list' ? (
                  <List className="w-4 h-4" />
                ) : (
                  <LayoutGrid className="w-4 h-4" />
                )}
                <ChevronDown className="w-3.5 h-3.5 opacity-80" />
              </button>
            )}
          </div>

          {/* Active Search Results Summary Bar */}
          {searchQuery.trim().length > 0 && (
            <div className="mb-4 px-3.5 py-2.5 rounded-2xl bg-[var(--surface2)]/90 border border-[var(--amber)]/35 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <Search className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                <span className="text-xs text-[var(--text2)] truncate">
                  Results for{' '}
                  <span className="font-semibold text-[var(--text)]">
                    &ldquo;{searchQuery.trim()}&rdquo;
                  </span>
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[var(--amber)] font-semibold shrink-0">
                  · {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="m3-press px-2.5 py-1 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text2)] hover:text-[var(--text)] flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </div>
          )}

          {/* Books List / Poster Grid / Tactile Shelves / Author-Series Hubs */}
          {isSeedingLibrary && filteredBooks.length === 0 && viewMode !== 'shelves' && viewMode !== 'hubs' && viewMode !== 'dashboard' ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(98px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(106px,1fr))] gap-x-2.5 gap-y-3.5 sm:gap-x-3 sm:gap-y-4">
              {Array.from({ length: 16 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <div className="aspect-[5/7] w-full bg-[var(--surface)] border border-[var(--border)] rounded-[12px] animate-pulse" />
                  <div className="h-2.5 w-3/4 bg-[var(--surface2)] rounded animate-pulse" />
                  <div className="h-2 w-1/2 bg-[var(--surface)] rounded animate-pulse" />
                </div>
              ))}
            </div>
          ) : filteredBooks.length === 0 &&
            viewMode !== 'dashboard' &&
            (searchQuery.trim().length > 0 ||
              activeFilterCount > 0 ||
              currentFilter !== 'all' ||
              (viewMode !== 'shelves' && viewMode !== 'hubs')) ? (
            <div className="m3-animate-in flex flex-col items-center justify-center py-16 text-center px-4">
              <M3ShapeBadge shape="sunny" className="w-20 h-20 mb-4">
                {currentFilter === 'favorites' ? (
                  <Heart className="w-8 h-8 text-rose-400" />
                ) : (
                  <BookOpen className="w-8 h-8 text-[var(--amber)]" />
                )}
              </M3ShapeBadge>
              <h3 className="font-serif-title font-bold text-lg sm:text-xl text-[var(--text2)] mb-1">
                {currentFilter === 'favorites'
                  ? 'No favorite books yet'
                  : 'No books match your view'}
              </h3>
              <p className="text-xs text-[var(--text3)] max-w-sm mb-5">
                {currentFilter === 'favorites'
                  ? 'Tap any book cover and press the heart icon in the preview sheet to mark it as a favorite.'
                  : searchQuery
                    ? `No local results for "${searchQuery}". Try typo-tolerant keywords or search OpenLibrary below.`
                    : 'Add your first book using the sidebar button.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={() => {
                    setEditingBook(null);
                    setIsAddModalOpen(true);
                  }}
                  className="m3-morph-pill px-5 py-2.5 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold text-xs hover:bg-[var(--amber-light)] cursor-pointer shadow-sm"
                >
                  Add a Book
                </button>
                {searchQuery.trim().length >= 2 && !loadStrictOfflineMode() && (
                  <button
                    type="button"
                    onClick={handleSearchOpenLibrary}
                    disabled={isSearchingOpenLib}
                    className="m3-press px-4 py-2.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-bold text-sky-400 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>
                      {isSearchingOpenLib
                        ? 'Searching OpenLibrary...'
                        : `Discover "${searchQuery.trim()}" on OpenLibrary`}
                    </span>
                  </button>
                )}
              </div>

              {/* Shelf OpenLibrary Live Discovery Results */}
              {openLibResults.length > 0 && (
                <div className="mt-6 w-full max-w-2xl text-left bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-bold text-sky-400 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5" />
                      OpenLibrary Global Catalog Matches
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenLibResults([])}
                      className="text-[10px] text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {openLibResults.map((item) => (
                      <div
                        key={item.key}
                        className="p-2.5 rounded-xl bg-[var(--surface2)] flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-[var(--text)] truncate">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-[var(--text2)] truncate">
                            {item.author} {item.year ? `• ${item.year}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nowIso = new Date().toISOString();
                            const newBook: Book = {
                              id: uid(),
                              title: item.title,
                              author: item.author,
                              genre: 'General',
                              totalPages: item.pages || 280,
                              pagesRead: 0,
                              status: 'planned',
                              notes: '',
                              rating: 0,
                              publishedYear: item.year,
                              isbn: item.isbn,
                              coverUrl: item.coverUrl,
                              format: 'epub',
                              addedAt: Date.now(),
                              updatedAt: nowIso,
                              deletedAt: null,
                            };
                            handleSaveBook(newBook);
                            showToast(`Added "${item.title}" from OpenLibrary! 📚`);
                          }}
                          className="m3-press px-2.5 py-1.5 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-[10px] font-extrabold flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          {/* Persistent Dashboard panel (mounted once visited, hidden when inactive to preserve scroll & prevent jitter) */}
          {hasVisitedDashboardRef.current && (
            <div
              data-library-panel="dashboard"
              hidden={viewMode !== 'dashboard'}
              aria-hidden={viewMode !== 'dashboard' || undefined}
              className={viewMode === 'dashboard' ? 'workspace-tab-active' : 'workspace-tab-hidden'}
            >
              <Suspense fallback={<TabPageSkeleton page="dashboard" inline />}>
                <DashboardView
                  books={activeBooks}
                  readingGoal={readingGoal}
                  settings={dashboardSettings}
                  onSettingsChange={handleDashboardSettingsChange}
                  onSelectBook={handleSelectBook}
                  onUpdateBook={handleSaveBook}
                  onOpenGoalsModal={handleOpenGoalModal}
                  onOpenInsightsModal={handleOpenInsightsModal}
                  onOpenYearInBooks={handleOpenYearInBooks}
                  onSeeAllCompleted={handleSeeAllCompleted}
                  onOpenAddBook={handleOpenAddManual}
                  showToast={showToast}
                />
              </Suspense>
            </div>
          )}

          {/* Persistent Library panel (mounted once visited, hidden while on Dashboard or empty/seeding state) */}
          {hasVisitedLibraryRef.current && (() => {
            const showEmptyOrSeeding =
              (isSeedingLibrary && filteredBooks.length === 0 && viewMode !== 'shelves' && viewMode !== 'hubs' && viewMode !== 'dashboard') ||
              (filteredBooks.length === 0 &&
                viewMode !== 'dashboard' &&
                (searchQuery.trim().length > 0 ||
                  activeFilterCount > 0 ||
                  currentFilter !== 'all' ||
                  (viewMode !== 'shelves' && viewMode !== 'hubs')));
            const hideLibraryPanel = viewMode === 'dashboard' || showEmptyOrSeeding;
            return (
            <div
              data-library-panel="library"
              hidden={hideLibraryPanel}
              aria-hidden={hideLibraryPanel || undefined}
              className={!hideLibraryPanel ? 'workspace-tab-active' : 'workspace-tab-hidden'}
            >
              {viewMode === 'shelves' ? (
                <BookshelvesView
                  books={filteredBooks}
                  shelves={activeShelves}
                  totalPagesRead={completedPagesCount}
                  isFiltered={
                    searchQuery.trim().length > 0 || activeFilterCount > 0 || currentFilter !== 'all'
                  }
                  onSelectBook={handleSelectBook}
                  onFilterChange={handleShelfFilterChange}
                  onAddShelf={handleAddShelf}
                  onToggleBookInShelf={handleToggleBookInShelf}
                  showToast={showToast}
                />
              ) : viewMode === 'hubs' ? (
                <Suspense fallback={<TabPageSkeleton page="hubs" inline />}>
                  <AuthorSeriesHubsView
                    books={filteredBooks}
                    scrollElementRef={mainScrollRef}
                    onSelectAuthor={handleSelectAuthorHub}
                    onSelectSeries={handleSelectSeriesHub}
                    onSelectBook={handleSelectBook}
                  />
                </Suspense>
              ) : viewMode !== 'dashboard' ? (
                <>
              {viewMode === 'grid' ? (
                <VirtualizedCollection
                  items={activeBooks.length > 60 ? filteredBooks : displayedBooks}
                  virtualizeThreshold={activeBooks.length > 60 ? 0 : 60}
                  scrollElementRef={mainScrollRef}
                  controllerRef={listControllerRef}
                  mode="grid"
                  estimateRowHeight={densityTokens.gridRowEstimate}
                  getLayout={densityGridLayout}
                  unvirtualizedClassName={
                    densityMode === 'compact'
                      ? 'grid grid-cols-[repeat(auto-fill,minmax(82px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(92px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(102px,1fr))] gap-x-2 gap-y-3'
                      : 'grid grid-cols-[repeat(auto-fill,minmax(90px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(102px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-3 gap-y-4'
                  }
                  getItemKey={(book) => book.id}
                  renderItem={(book, idx) => (
                    <BookCardGrid book={book} index={idx} onSelect={handleSelectBook} />
                  )}
                />
              ) : (
                <VirtualizedCollection
                  items={activeBooks.length > 60 ? filteredBooks : displayedBooks}
                  virtualizeThreshold={activeBooks.length > 60 ? 0 : 60}
                  scrollElementRef={mainScrollRef}
                  controllerRef={listControllerRef}
                  mode="list"
                  estimateRowHeight={densityTokens.listRowEstimate}
                  getLayout={densityListLayout}
                  unvirtualizedClassName={`grid grid-cols-1 ${
                    isTwoPane && selectedBook ? '' : 'lg:grid-cols-2'
                  } ${densityMode === 'compact' ? 'gap-1.5' : 'gap-2'}`}
                  getItemKey={(book) => book.id}
                  renderItem={(book, idx) => (
                    <BookCardList book={book} index={idx} onSelect={handleSelectBook} />
                  )}
                />
              )}

              {/* M3 Capsule Load More Pagination Button (only for small <= 60-book libraries) */}
              {activeBooks.length <= 60 && visibleCount < filteredBooks.length && (
                <div className="flex flex-col items-center justify-center pt-5 pb-3">
                  <button
                    onClick={() => setVisibleCount((prev) => prev + 24)}
                    className="m3-press min-h-[44px] px-6 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--amber-dim)] text-[var(--amber)] text-[12px] font-bold shadow-xs cursor-pointer"
                  >
                    Load More Books ({filteredBooks.length - visibleCount} remaining)
                  </button>
                  <span className="text-[11px] text-[var(--text3)] mt-1.5 font-mono">
                    Showing {displayedBooks.length} of {filteredBooks.length} books
                  </span>
                </div>
              )}
                </>
              ) : null}
            </div>
            );
          })()}
          </div>
        </main>
        {(viewMode === 'grid' || viewMode === 'list') &&
          alphaIndex &&
          alphaSortField &&
          filteredBooks.length > 0 &&
          !isSeedingLibrary && (
            <Suspense fallback={null}>
              <AlphaIndexScroller
                index={alphaIndex}
                scrollElementRef={mainScrollRef}
                onJumpToIndex={handleAlphaJump}
                wakeKey={`${sortBy}:${currentFilter}:${viewMode}:${filteredBooks.length}`}
              />
            </Suspense>
          )}
        </div>
            </>
            </ErrorBoundary>
          )}
          renderWorkspace={(page, isActive) => (
            <>
              {page === 'curated' && (
                <ErrorBoundary
                  screenName="tab:curated"
                  variant="panel"
                  onClose={() => startTransition(() => setIsCuratedPageOpen(false))}
                >
                  <CuratedPage
                    onBack={() => startTransition(() => setIsCuratedPageOpen(false))}
                    books={activeBooks}
                    shelves={activeShelves}
                    initialShelfId={curatedInitialShelfId}
                    onAddShelf={handleAddShelf}
                    onUpdateShelf={handleUpdateShelf}
                    onDeleteShelf={handleDeleteShelf}
                    onToggleBookInShelf={handleToggleBookInShelf}
                    onSelectBook={handleSelectBook}
                    onApplyFilterInLibrary={handleSelectFilter}
                    onCreateCuratedShelf={handleCreateCuratedShelf}
                    onAppendItemsToShelf={handleAppendItemsToShelf}
                    onReorderShelves={handleReorderShelves}
                    onDuplicateShelf={handleDuplicateShelf}
                    onConvertPlaceholderToBook={handleConvertPlaceholderToBook}
                    showToast={showToast}
                    isActive={isActive}
                  />
                </ErrorBoundary>
              )}

              {page === 'genres' && (
                <ErrorBoundary
                  screenName="tab:genres"
                  variant="panel"
                  onClose={() => startTransition(() => setIsGenresPageOpen(false))}
                >
                  <GenresPage
                    onBack={() => startTransition(() => setIsGenresPageOpen(false))}
                    books={activeBooks}
                    genres={genres}
                    initialGenre={genresInitialGenre}
                    onRenameGenre={handleRenameGenre}
                    onDeleteGenre={handleDeleteGenre}
                    onSelectBook={handleSelectBook}
                    onApplyFilterInLibrary={handleSelectFilter}
                    isActive={isActive}
                  />
                </ErrorBoundary>
              )}

              {page === 'vocab' && (
                <ErrorBoundary
                  screenName="tab:vocab"
                  variant="panel"
                  onClose={() => startTransition(() => setIsVocabOpen(false))}
                >
                  <VocabPage
                    onBack={() => startTransition(() => setIsVocabOpen(false))}
                    vocabWords={combinedVocabWords}
                    onUpdateVocab={(words) => {
                      const nowMs = Date.now();
                      const stamped = words.map((w) => ensureVocabTimestamp(w, nowMs));
                      const incomingMap = new Map(stamped.map((w) => [w.id, w]));
                      setCustomVocabWords((prev) => {
                        const merged = new Map(prev.map((w) => [w.id, w]));
                        for (const w of stamped) {
                          merged.set(w.id, w);
                        }
                        return Array.from(merged.values());
                      });
                      setBooks((prevBooks) =>
                        prevBooks.map((b) => {
                          if (!b.vocabWords?.length) return b;
                          let changed = false;
                          const nextVocab = b.vocabWords.map((v) => {
                            const updated = incomingMap.get(v.id);
                            if (updated && updated.deletedAt && !v.deletedAt) {
                              changed = true;
                              return { ...v, deletedAt: updated.deletedAt, updatedAt: nowMs };
                            }
                            return v;
                          });
                          return changed ? { ...b, vocabWords: nextVocab, updatedAt: nowMs } : b;
                        })
                      );
                    }}
                    showToast={showToast}
                    isActive={isActive}
                  />
                </ErrorBoundary>
              )}

              {page === 'quotes' && (
                <ErrorBoundary
                  screenName="tab:quotes"
                  variant="panel"
                  onClose={() => startTransition(() => setIsQuotesHubOpen(false))}
                >
                  <QuotesHubPage
                    initialView={quotesHubTarget.view}
                    initialEntryTypeFilter={quotesHubTarget.entryType}
                    filterRequestKey={quotesHubTarget.key}
                    onBack={() => startTransition(() => setIsQuotesHubOpen(false))}
                    books={activeBooks}
                    shelves={activeShelves}
                    onUpdateBook={handleSaveBook}
                    onSelectBook={(b, opts) => {
                      startTransition(() => {
                        setIsQuotesHubOpen(false);
                        handleSelectBook(b, opts);
                      });
                    }}
                    showToast={showToast}
                    isActive={isActive}
                  />
                </ErrorBoundary>
              )}

              {page === 'bin' && (
                <ErrorBoundary
                  screenName="tab:bin"
                  variant="panel"
                  onClose={() => startTransition(() => setIsBinOpen(false))}
                >
                  <BinPage
                    onBack={() => startTransition(() => setIsBinOpen(false))}
                    trashedBooks={trashedBooks}
                    trashedShelves={trashedShelves}
                    onRestoreBook={handleRestoreBook}
                    onDeleteBookForever={handleDeleteBookForever}
                    onRestoreShelf={handleRestoreShelf}
                    onDeleteShelfForever={handleDeleteShelfForever}
                    onEmptyBin={handleEmptyBin}
                    isActive={isActive}
                  />
                </ErrorBoundary>
              )}
            </>
          )}
        />
      </div>

      {/* Book Preview Sheet (lazy-loaded) */}
      {previewBook && (
        <ErrorBoundary
          screenName="modal:book-preview"
          variant="fullscreen"
          onClose={() => setPreviewBook(null)}
        >
          <Suspense fallback={null}>
            <BookPreviewModal
              book={previewBook}
              onClose={() => setPreviewBook(null)}
              onUpdateBook={handleSaveBook}
              onOpenFullDetail={(b) => {
                markBookOpenStart();
                setPreviewBook(null);
                setSelectedBook(b);
              }}
              onEditBook={handleEditBook}
              shelves={activeShelves}
              onToggleBookInShelf={handleToggleBookInShelf}
              showToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Book Detail: inline right-hand pane on wide screens, fullscreen overlay on mobile/tablet */}
      {selectedBook && (
        <div
          data-book-detail-pane={isTwoPane ? 'two-pane' : 'overlay'}
          className={isTwoPane ? 'w-[400px] xl:w-[440px] shrink-0 h-full overflow-hidden' : 'contents'}
        >
        <ErrorBoundary
          screenName="modal:book-detail"
          variant={isTwoPane ? 'panel' : 'fullscreen'}
          onClose={handleCloseBookDetail}
        >
          <Suspense
            fallback={
              <div
                role="status"
                aria-label="Loading book details"
                className={
                  isTwoPane
                    ? 'relative h-full w-full border-l border-[var(--border)] bg-[var(--bg)] flex flex-col'
                    : 'fixed inset-0 z-50 bg-[var(--bg)] flex flex-col'
                }
              >
                <header className="min-h-[var(--header-h,48px)] pt-[env(safe-area-inset-top,0px)] border-b border-[var(--border)]/50 px-3 sm:px-5 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleCloseBookDetail}
                    aria-label="Go Back"
                    className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] text-[var(--amber)] flex items-center justify-center cursor-pointer"
                  >
                    ←
                  </button>
                  <div className="min-w-0">
                    <div className="font-serif-title font-bold text-sm text-[var(--text)] truncate">
                      {selectedBook.title}
                    </div>
                    {selectedBook.author && (
                      <div className="text-[11px] text-[var(--text3)] truncate">{selectedBook.author}</div>
                    )}
                  </div>
                </header>
                <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6">
                  <div className="w-28 aspect-[5/7] rounded-xl bg-[var(--surface2)] animate-pulse border border-[var(--border)]" />
                  <div className="w-44 h-4 rounded-full bg-[var(--surface2)] animate-pulse" />
                  <div className="w-28 h-3 rounded-full bg-[var(--surface2)]/70 animate-pulse" />
                  <M3ExpressiveLoader size="md" className="text-[var(--amber)] mt-1" />
                </div>
              </div>
            }
          >
            <BookDetailPage
              book={selectedBook}
              embedded={isTwoPane}
              allBooks={activeBooks}
              initialTab={bookDetailTarget?.tab}
              initialNoteId={bookDetailTarget?.noteId ?? null}
              onBack={handleCloseBookDetail}
              onUpdateBook={handleSaveBook}
              onDeleteBook={handleDeleteBook}
              shelves={activeShelves}
              onToggleBookInShelf={handleToggleBookInShelf}
              onOpenCuratedList={(shelfId) => {
                handleCloseBookDetail();
                handleOpenCurated(shelfId);
              }}
              onEditBook={handleEditBook}
              onSelectRelatedBook={(rel) => handleSelectBook(rel)}
              onSelectBook={(b, opts) => handleSelectBook(b, opts)}
              onFilterByAuthor={(authorName) => {
                pushNavSnapshot();
                handleCloseBookDetail();
                setSearchQuery(authorName);
                setCurrentFilter('all');
                setViewMode('grid');
                showToast(`Showing books by ${authorName}`);
              }}
              onFilterBySeries={(seriesName) => {
                pushNavSnapshot();
                handleCloseBookDetail();
                setCurrentFilter(`series:${seriesName}`);
                setViewMode('grid');
              }}
              showToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
        </div>
      )}

      {/* Unified Add / Edit Book Modal (mounted AFTER BookDetailPage in its own Suspense at z-[60]) */}
      {isAddModalOpen && (
        <ErrorBoundary
          screenName="modal:add-book"
          variant="fullscreen"
          onClose={() => {
            setIsAddModalOpen(false);
            setEditingBook(null);
            setAddModalFocusSection(null);
            setAddModalInitialFiles([]);
          }}
        >
          <Suspense
            fallback={
              <div
                role="status"
                aria-label="Loading edit form"
                className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75"
              >
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl px-6 py-5 flex items-center gap-3 shadow-2xl">
                  <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {editingBook ? 'Opening editor…' : 'Loading…'}
                  </span>
                </div>
              </div>
            }
          >
            <AddBookModal
              isOpen={isAddModalOpen}
              onClose={() => {
                setIsAddModalOpen(false);
                setEditingBook(null);
                setAddModalFocusSection(null);
                setAddModalInitialFiles([]);
              }}
              onSaveBook={handleSaveBook}
              onImportBooks={handleImportBooks}
              onCommitQuickImport={handleCommitQuickImport}
              editingBook={editingBook}
              initialTab={addModalInitialTab}
              initialFiles={addModalInitialFiles}
              initialFocusSection={addModalFocusSection}
              shelves={activeShelves}
              libraryBooks={books}
              onOpenExistingBook={handleOpenBookById}
              onMergeCandidateIntoExisting={handleMergeCandidateIntoExisting}
              showToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <Suspense fallback={null}>

        {/* Reading Insights & Series Modal (BookFusion & Calibre-Web) */}
        {isInsightsOpen && (
          <ErrorBoundary
            screenName="modal:reading-insights"
            variant="fullscreen"
            onClose={() => setIsInsightsOpen(false)}
          >
            <ReadingInsightsModal
              isOpen={isInsightsOpen}
              onClose={() => setIsInsightsOpen(false)}
              books={activeBooks}
              onSelectBook={(b) => setSelectedBook(b)}
              onOpenYearInBooks={handleOpenYearInBooks}
            />
          </ErrorBoundary>
        )}

        {/* Full-screen Year in Books Analytics */}
        {yearInBooksState.isOpen && (
          <ErrorBoundary
            screenName="modal:year-in-books"
            variant="fullscreen"
            onClose={handleCloseYearInBooks}
          >
            <YearInBooksModal
              isOpen={yearInBooksState.isOpen}
              onClose={handleCloseYearInBooks}
              books={activeBooks}
              initialYear={yearInBooksState.year}
              weekStart={dashboardSettings.weekStart}
              onSelectBook={(b, opts) => handleSelectBook(b, opts)}
            />
          </ErrorBoundary>
        )}

        {/* Reading Goal Modal */}
        {isGoalModalOpen && (
          <ErrorBoundary
            screenName="modal:reading-goals"
            variant="fullscreen"
            onClose={() => setIsGoalModalOpen(false)}
          >
            <ReadingGoalsModal
              isOpen={isGoalModalOpen}
              onClose={() => setIsGoalModalOpen(false)}
              goal={readingGoal}
              completedCount={counts['completed'] || 0}
              completedPagesCount={completedPagesCount}
              onSaveGoal={(g) => {
                const stamped = { ...g, updatedAt: new Date().toISOString() };
                setReadingGoal(stamped);
                void saveReadingGoal(stamped).catch(() => {});
              }}
              showToast={showToast}
            />
          </ErrorBoundary>
        )}

        {/* Settings Modal (Includes Sync & Backup, Theme & Reading Report) */}
        {isSettingsOpen && (
          <ErrorBoundary
            screenName="modal:settings"
            variant="fullscreen"
            onClose={() => setIsSettingsOpen(false)}
          >
            <SettingsModal
              isOpen={isSettingsOpen}
              onClose={() => setIsSettingsOpen(false)}
              books={activeBooks}
              shelves={activeShelves}
              onImportBooks={(imported, options) => {
                const nowIso = new Date().toISOString();
                const stamped = dedupeBooksById(
                  imported.map((b) => ensureBookTimestamp(b, nowIso))
                );
                void ingestBookAssets(stamped).then((mergedImport) => {
                  if (options?.replaceAll) {
                    void saveBooks(mergedImport, { replaceAll: true, reason: 'json_import' })
                      .then((saved) => setBooks(saved))
                      .catch(() => {});
                  } else {
                    setBooks((prev) => dedupeBooksById([...mergedImport, ...prev]));
                    void saveBooks(mergedImport).catch(() => {});
                  }
                });
              }}
              onCommitExchangeImport={handleCommitExchangeImport}
              onMergeDuplicates={handleMergeDuplicates}
              theme={theme}
              onThemeChange={setTheme}
              densityMode={densityMode}
              onDensityChange={setDensityMode}
              startPage={dashboardSettings.startPage}
              onStartPageChange={(nextStartPage) =>
                handleDashboardSettingsChange({
                  ...dashboardSettings,
                  startPage: nextStartPage,
                  openOnDashboard: nextStartPage === 'dashboard',
                })
              }
              openOnDashboard={dashboardSettings.openOnDashboard}
              onOpenOnDashboardChange={(enabled) =>
                handleDashboardSettingsChange({
                  ...dashboardSettings,
                  startPage: enabled ? 'dashboard' : 'library',
                  openOnDashboard: enabled,
                })
              }
              weekStart={dashboardSettings.weekStart}
              onWeekStartChange={(nextWeekStart) =>
                handleDashboardSettingsChange({
                  ...dashboardSettings,
                  weekStart: nextWeekStart,
                })
              }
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
              updateSnapshot={updateSnapshot}
              isCheckingUpdates={isCheckingUpdates}
              updateStatusMessage={updateStatusMessage}
              onCheckUpdatesNow={handleCheckUpdatesNow}
              hasAppUpdate={hasAppUpdate}
            />
          </ErrorBoundary>
        )}

        {/* User Auth Modal (Direct Google OAuth profile card) */}
        {isAuthModalOpen && (
          <ErrorBoundary
            screenName="modal:auth"
            variant="fullscreen"
            onClose={() => setIsAuthModalOpen(false)}
          >
            <AuthModal
              isOpen={isAuthModalOpen}
              onClose={() => setIsAuthModalOpen(false)}
              showToast={showToast}
            />
          </ErrorBoundary>
        )}

        {/* ISBN Barcode Scanner Modal */}
        {isIsbnScannerOpen && (
          <ErrorBoundary
            screenName="modal:isbn-scanner"
            variant="fullscreen"
            onClose={() => setIsIsbnScannerOpen(false)}
          >
            <IsbnScannerModal
              isOpen={isIsbnScannerOpen}
              onClose={() => setIsIsbnScannerOpen(false)}
              onAddBook={(newBook) => {
                handleSaveBook(newBook);
              }}
              showToast={showToast}
            />
          </ErrorBoundary>
        )}
      </Suspense>

      {/* Single Portaled Update Progress Sheet (lazy-loaded) */}
      {progressSheet.isOpen && progressSheetBook && (
        <ErrorBoundary
          screenName="modal:update-progress"
          variant="fullscreen"
          onClose={closeProgressSheet}
        >
          <Suspense fallback={null}>
            <UpdateProgressSheet
              book={progressSheetBook}
              onClose={closeProgressSheet}
              onUpdateBook={handleSaveBook}
              showToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Single Portaled Quick Add / Edit Link Sheet (lazy-loaded) */}
      {linkSheet.isOpen && linkSheetBook && (
        <ErrorBoundary
          screenName="modal:add-link"
          variant="fullscreen"
          onClose={closeLinkSheet}
        >
          <Suspense fallback={null}>
            <AddLinkSheet
              book={linkSheetBook}
              editingSource={linkSheet.editingSource}
              onClose={closeLinkSheet}
              onUpdateBook={handleSaveBook}
              showToast={showToast}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Library View Dropdown (anchored portal, Poster & List only) */}
      {isViewMenuOpen && activePage === 'library' && (viewMode === 'grid' || viewMode === 'list') && (
        <Suspense fallback={null}>
          <ViewMenuSheet
            isOpen={isViewMenuOpen}
            viewMode={viewMode}
            anchorRef={viewButtonRef}
            onSelectViewMode={handleViewModeChange}
            onClose={() => setIsViewMenuOpen(false)}
          />
        </Suspense>
      )}

      {/* Toast */}
      <Toast
        message={toastState?.message ?? null}
        actionLabel={toastState?.actionLabel}
        onAction={toastState?.onAction}
        onDismiss={() => {
          if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = null;
          }
          setToastState(null);
        }}
      />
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
