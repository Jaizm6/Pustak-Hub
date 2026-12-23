import React, { lazy, Suspense, useState, useMemo, useEffect } from 'react';
import {
  X,
  ArrowLeft,
  Search,
  Download,
  Upload,
  AlertCircle,
  Palette,
  Info,
  Check,
  ChevronRight,
  HardDrive,
  BarChart3,
  Award,
  BookOpen,
  FileSpreadsheet,
  FileText,
  Copy,
  ShieldCheck,
  Layers,
  Zap,
  PanelLeftOpen,
  RefreshCw,
  Trash2,
  Activity,
  Share2,
} from 'lucide-react';
import { Book, BookStatus, Shelf, ThemeMode } from '../types/book';
import type { ExchangeImportCommitResult } from '../utils/exchangeFormat';
import type { ExchangeCommitMeta } from './ExchangeModal';

const ExchangePanel = lazy(() =>
  import('./ExchangeModal').then((m) => ({ default: m.ExchangePanel }))
);
import { PustakSyncPayload, SyncStatusBannerState } from '../types/sync';
import { formatSyncStatusSummary } from '../utils/backgroundSyncThrottle';
import { loadProviderStatuses, loadSyncRules } from '../utils/syncStorage';
import { getGoogleNeedsReconnect } from '../lib/googleOAuth';
import {
  getReadingActivityList,
  mergeAndPersistReadingActivity,
  parseLibraryBackupPayload,
} from '../utils/readingActivity';
import {
  getLibraryStorageMetrics,
  getLibraryStorageMetricsSync,
  getStoragePersistenceStatus,
  ingestBookAssets,
  kbSize,
  prepareBooksForJsonExport,
  uid,
} from '../utils/storage';
import {
  compressAllBookCovers,
  fetchAllMissingCovers,
} from '../utils/coverMaintenance';
import { clearStoredBookFiles, getStoredBookFilesMetrics } from '../utils/fileStore';
import type { LibraryStorageMetrics } from '../utils/libraryDb';
import { runLibraryHealthCheck, type HealthCheckReport } from '../utils/libraryHealthCheck';
import { M3ExpressiveLoader } from './M3Shapes';
import { SyncBackupPanel } from './SyncBackupPanel';
import { APP_LOGO_OPTIONS, AppLogoId, DEFAULT_APP_LOGO_ID } from '../lib/appLogos';
import { PushtakLogo, PushtakBrandWordmark, useAppLogo } from './PushtakLogo';
import {
  PRESET_BOOK_PACKS,
  instantiatePresetPack,
  loadStrictOfflineMode,
  saveStrictOfflineMode,
} from '../utils/presetCollections';
import {
  applyPerformanceModeToDom,
  loadPerformanceMode,
  type PerformanceModePreference,
  resolveEffectivePerformanceMode,
  savePerformanceMode,
} from '../utils/performanceMode';
import { parseJsonOffThread, stringifyJsonOffThread } from '../utils/jsonWorker';

import { DiagnosticsPanel } from './DiagnosticsPanel';
import { UpdatesPanel } from './UpdatesPanel';
import { DuplicateBooksPanel } from './DuplicateBooksPanel';
import { DENSITY_TOKENS, type DensityMode } from '../design/tokens';
import { getDiagnosticsStats } from '../utils/logger';
import type { UpdateCheckSnapshot } from '../utils/updateChecker';

export type ScreenView =
  | 'main'
  | 'sync'
  | 'export_share'
  | 'theme'
  | 'report'
  | 'about'
  | 'storage'
  | 'behaviour'
  | 'importer'
  | 'duplicates'
  | 'diagnostics'
  | 'updates';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  shelves?: Shelf[];
  onImportBooks: (imported: Book[], options?: { replaceAll?: boolean }) => void;
  onCommitExchangeImport?: (
    result: ExchangeImportCommitResult,
    meta: ExchangeCommitMeta
  ) => Promise<void> | void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  appLogoId?: AppLogoId;
  onAppLogoChange?: (logoId: AppLogoId) => void;
  showToast: (msg: string) => void;
  initialScreen?: ScreenView;
  onOpenInsightsModal?: () => void;
  onOpenAuthModal?: () => void;
  swipeDrawerEnabled?: boolean;
  onToggleSwipeDrawer?: (enabled: boolean) => void;
  syncBanner?: SyncStatusBannerState;
  onApplyMergedPayload?: (payload: PustakSyncPayload) => void | Promise<void>;
  updateSnapshot?: UpdateCheckSnapshot | null;
  isCheckingUpdates?: boolean;
  updateStatusMessage?: string | null;
  onCheckUpdatesNow?: () => void;
  hasAppUpdate?: boolean;
  onMergeDuplicates?: (keepId: string, mergeIds: string[]) => Promise<void> | void;
  densityMode?: DensityMode;
  onDensityChange?: (mode: DensityMode) => void;
  startPage?: 'dashboard' | 'library';
  onStartPageChange?: (page: 'dashboard' | 'library') => void;
  openOnDashboard?: boolean;
  onOpenOnDashboardChange?: (enabled: boolean) => void;
  weekStart?: 0 | 1;
  onWeekStartChange?: (weekStart: 0 | 1) => void;
}

interface SettingsRowDef {
  id: Exclude<ScreenView, 'main'>;
  group: 'personalize' | 'data' | 'advanced';
  title: string;
  keywords: string;
  icon: React.FC<{ className?: string }>;
  circleBg: string;
  rightValue?: string;
  showDot?: boolean;
}

interface PalettePreviewSpec {
  id: ThemeMode;
  name: string;
  desc: string;
  isLight: boolean;
  background: string;
  secondaryBackground: string;
  border: string;
  selectedBackground: string;
  heading: string;
  paragraph: string;
  secondaryParagraph: string;
  accent: string;
  accentForeground: string;
}

const PALETTE_PREVIEWS: PalettePreviewSpec[] = [
  {
    id: 'dark',
    name: 'Navy Dark',
    desc: 'Obsidian cinema dark',
    isLight: false,
    background: '#090A0F',
    secondaryBackground: '#11131B',
    border: 'rgba(255,255,255,0.1)',
    selectedBackground: 'rgba(232,166,62,0.16)',
    heading: '#F7F7FA',
    paragraph: '#C2C5D0',
    secondaryParagraph: '#838899',
    accent: '#E8A63E',
    accentForeground: '#090A0F',
  },
  {
    id: 'amoled',
    name: 'AMOLED Black',
    desc: 'Pure OLED zero-pixel black',
    isLight: false,
    background: '#000000',
    secondaryBackground: '#0A0A0A',
    border: '#2A2A2A',
    selectedBackground: 'rgba(229,168,59,0.18)',
    heading: '#FFFFFF',
    paragraph: '#D0D0D0',
    secondaryParagraph: '#9E9E9E',
    accent: '#E5A83B',
    accentForeground: '#000000',
  },
  {
    id: 'sage',
    name: 'Forest Sage',
    desc: 'Calming green botanical',
    isLight: false,
    background: '#0B1612',
    secondaryBackground: '#11221C',
    border: '#2A4A3E',
    selectedBackground: 'rgba(123,184,143,0.2)',
    heading: '#EBF5F0',
    paragraph: '#B8C8BF',
    secondaryParagraph: '#889C91',
    accent: '#7BB88F',
    accentForeground: '#0B1612',
  },
  {
    id: 'espresso',
    name: 'Espresso Roast',
    desc: 'Warm roasted sepia',
    isLight: false,
    background: '#140F0D',
    secondaryBackground: '#1C1714',
    border: '#443B35',
    selectedBackground: 'rgba(216,139,72,0.2)',
    heading: '#F7EFE8',
    paragraph: '#CFBFB4',
    secondaryParagraph: '#A08F83',
    accent: '#D88B48',
    accentForeground: '#140F0D',
  },
  {
    id: 'parchment',
    name: 'Warm Parchment',
    desc: 'Cozy antique paper',
    isLight: true,
    background: '#EAE3CD',
    secondaryBackground: '#F4EEDD',
    border: '#C8B896',
    selectedBackground: 'rgba(140,83,17,0.14)',
    heading: '#281D13',
    paragraph: '#5C4F42',
    secondaryParagraph: '#685848',
    accent: '#8C5311',
    accentForeground: '#FFFFFF',
  },
  {
    id: 'light',
    name: 'Crisp Light',
    desc: 'Warm cream daytime',
    isLight: true,
    background: '#F5EFE4',
    secondaryBackground: '#FDFAF4',
    border: '#D8CCBA',
    selectedBackground: 'rgba(154,96,16,0.14)',
    heading: '#1E1610',
    paragraph: '#5A5048',
    secondaryParagraph: '#6A6056',
    accent: '#9A6010',
    accentForeground: '#FFFFFF',
  },
  {
    id: 'white',
    name: 'Pure White',
    desc: 'Clean minimal white',
    isLight: true,
    background: '#FFFFFF',
    secondaryBackground: '#F8F9FA',
    border: '#DEE2E6',
    selectedBackground: 'rgba(217,119,6,0.14)',
    heading: '#111827',
    paragraph: '#4B5563',
    secondaryParagraph: '#6B7280',
    accent: '#D97706',
    accentForeground: '#FFFFFF',
  },
];

const FONT_OPTIONS = [
  {
    id: 'outfit',
    name: 'Outfit + Jakarta',
    desc: 'Modern M3 Geometric',
    sampleFont: "'Outfit', sans-serif",
  },
  {
    id: 'jakarta',
    name: 'Plus Jakarta Sans',
    desc: 'Clean Humanist UI',
    sampleFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    id: 'lora',
    name: 'Lora Editorial',
    desc: 'Warm Literary Serif',
    sampleFont: "'Lora', Georgia, serif",
  },
  {
    id: 'mono',
    name: 'JetBrains Mono',
    desc: 'Technical Studio',
    sampleFont: "'JetBrains Mono', monospace",
  },
];

/** JivanOS rounded-[22px] tonal card container with optional uppercase caption */
function SettingsCard({
  caption,
  children,
}: {
  caption?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      {caption && (
        <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-[var(--text3)]">
          {caption}
        </p>
      )}
      <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]/75 shadow-2xs">
        {children}
      </div>
    </div>
  );
}

/** JivanOS clean two-column settings row inside SettingsCard */
function CardRow({
  title,
  description,
  control,
}: {
  title: string;
  description?: string;
  control: React.ReactNode;
}) {
  return (
    <div className="px-4 py-3.5 min-h-[56px] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
      <div className="min-w-0 flex-1 pr-1">
        <p className="text-[14px] font-medium text-[var(--text)] leading-snug">{title}</p>
        {description && (
          <p className="text-[12px] text-[var(--text3)] mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      <div className="shrink-0 flex items-center gap-2">{control}</div>
    </div>
  );
}

/** JivanOS pill toggle switch */
function M3Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center shrink-0 cursor-pointer ${
        checked ? 'bg-emerald-600 justify-end' : 'bg-[var(--surface3)] border border-[var(--border2)] justify-start'
      }`}
    >
      <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
    </button>
  );
}

/** JivanLekh-style Miniature Workspace Preview Card for Light & Dark Palettes */
function MiniWorkspacePreview({
  palette,
  active,
  onClick,
}: {
  palette: PalettePreviewSpec;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-1.5 group w-full text-left cursor-pointer"
    >
      <div
        className={`w-full rounded-[18px] border-2 overflow-hidden transition-[transform,opacity] shadow-2xs ${
          active
            ? 'border-emerald-500 ring-2 ring-emerald-500/20'
            : 'border-[var(--border)] opacity-90 group-hover:opacity-100'
        }`}
        style={{ backgroundColor: palette.background }}
      >
        <div className="grid grid-cols-12 h-24">
          {/* Mini Left Sidebar */}
          <div
            className="col-span-4 p-2 border-r flex flex-col justify-between"
            style={{
              backgroundColor: palette.secondaryBackground,
              borderColor: palette.border,
            }}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-[4px] shrink-0"
                  style={{ backgroundColor: palette.accent }}
                />
                <span
                  className="h-1.5 w-8 rounded-full"
                  style={{ backgroundColor: palette.heading }}
                />
              </div>
              <div
                className="h-3 rounded px-1 flex items-center"
                style={{ backgroundColor: palette.selectedBackground }}
              >
                <span
                  className="h-1 w-7 rounded-full"
                  style={{ backgroundColor: palette.accent }}
                />
              </div>
              <div
                className="h-1.5 w-7 rounded-full opacity-50"
                style={{ backgroundColor: palette.secondaryParagraph }}
              />
            </div>
            <div
              className="h-1.5 w-5 rounded-full opacity-40"
              style={{ backgroundColor: palette.secondaryParagraph }}
            />
          </div>

          {/* Mini Library Canvas */}
          <div className="col-span-8 p-2.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div
                className="h-2.5 w-3/4 rounded-full"
                style={{ backgroundColor: palette.heading }}
              />
              <div className="grid grid-cols-3 gap-1 pt-0.5">
                <div
                  className="h-7 rounded-[4px] opacity-85"
                  style={{ backgroundColor: palette.secondaryBackground, border: `1px solid ${palette.border}` }}
                />
                <div
                  className="h-7 rounded-[4px] opacity-85"
                  style={{ backgroundColor: palette.secondaryBackground, border: `1px solid ${palette.border}` }}
                />
                <div
                  className="h-7 rounded-[4px] opacity-85"
                  style={{ backgroundColor: palette.secondaryBackground, border: `1px solid ${palette.border}` }}
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-1">
              <span
                className="text-[9.5px] font-semibold truncate"
                style={{ color: palette.secondaryParagraph }}
              >
                {palette.name}
              </span>
              <span
                className="px-1.5 py-0.5 rounded-md text-[8px] font-bold shrink-0"
                style={{
                  backgroundColor: palette.accent,
                  color: palette.accentForeground,
                }}
              >
                {active ? 'Active' : 'Apply'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </button>
  );
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  books,
  shelves = [],
  onImportBooks,
  onCommitExchangeImport,
  theme,
  onThemeChange,
  appLogoId = DEFAULT_APP_LOGO_ID,
  onAppLogoChange,
  showToast,
  initialScreen = 'main',
  onOpenInsightsModal,
  onOpenAuthModal,
  swipeDrawerEnabled = true,
  onToggleSwipeDrawer,
  syncBanner = { status: 'idle', lastMessage: 'Ready' },
  onApplyMergedPayload,
  updateSnapshot = null,
  isCheckingUpdates = false,
  updateStatusMessage = null,
  onCheckUpdatesNow,
  hasAppUpdate = false,
  onMergeDuplicates,
  densityMode = 'compact',
  onDensityChange,
  startPage,
  onStartPageChange,
  openOnDashboard = true,
  onOpenOnDashboardChange,
  weekStart = 1,
  onWeekStartChange,
}) => {
  const activeLogo = useAppLogo();
  const [currentScreen, setCurrentScreen] = useState<ScreenView>(initialScreen);
  const [searchQuery, setSearchQuery] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [isCompressingCovers, setIsCompressingCovers] = useState(false);
  const [compressionProgress, setCompressionProgress] = useState({ current: 0, total: 0 });
  const [strictOfflineMode, setStrictOfflineMode] = useState<boolean>(() =>
    loadStrictOfflineMode()
  );
  const [perfMode, setPerfMode] = useState<PerformanceModePreference>(() =>
    loadPerformanceMode()
  );
  const [activeFont, setActiveFont] = useState<string>(
    () => document.documentElement.getAttribute('data-font') || 'outfit'
  );
  const [isFetchingCovers, setIsFetchingCovers] = useState(false);
  const [fetchStatusTitle, setFetchStatusTitle] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCurrentScreen(initialScreen);
      setSearchQuery('');
      setActiveFont(document.documentElement.getAttribute('data-font') || 'outfit');
      setPerfMode(loadPerformanceMode());
    }
  }, [isOpen, initialScreen]);

  const coverKbTotal = useMemo(() => {
    return books.reduce((acc, b) => acc + (b.coverUrl ? kbSize(b.coverUrl) : 0), 0);
  }, [books]);

  const booksWithCovers = useMemo(() => {
    return books.filter((b) => Boolean(b.coverUrl?.trim() || b.hasLocalCover));
  }, [books]);

  const avgCoverKb = useMemo(() => {
    if (booksWithCovers.length === 0) return '0.0';
    return (coverKbTotal / booksWithCovers.length).toFixed(1);
  }, [coverKbTotal, booksWithCovers]);

  const booksMissingCovers = useMemo(() => {
    return books.filter((b) => (!b.coverUrl || !b.coverUrl.trim()) && !b.hasLocalCover);
  }, [books]);

  // Aggregate stats for Reading Report
  const reportMetrics = useMemo(() => {
    const total = books.length;
    const completed = books.filter((b) => b.status === 'completed');
    const reading = books.filter((b) => b.status === 'reading');
    const planned = books.filter((b) => b.status === 'planned');
    const paused = books.filter((b) => b.status === 'paused');
    const totalPagesRead = books.reduce((acc, b) => acc + (b.pagesRead || 0), 0);
    const totalLibraryPages = books.reduce((acc, b) => acc + (b.totalPages || 0), 0);
    const totalMinutes = books.reduce(
      (acc, b) => acc + (b.readingTimeMinutes || Math.round((b.pagesRead || 0) * 1.5)),
      0
    );
    const totalHours = Math.floor(totalMinutes / 60);

    const genreMap: Record<string, number> = {};
    books.forEach((b) => {
      const g = b.genre || 'Other';
      genreMap[g] = (genreMap[g] || 0) + 1;
    });
    const topGenres = Object.entries(genreMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    const ratedBooks = books.filter((b) => (b.rating || 0) > 0);
    const avgRating =
      ratedBooks.length > 0
        ? (ratedBooks.reduce((acc, b) => acc + (b.rating || 0), 0) / ratedBooks.length).toFixed(1)
        : '0.0';

    const completionRate = total > 0 ? Math.round((completed.length / total) * 100) : 0;

    return {
      total,
      completedCount: completed.length,
      readingCount: reading.length,
      plannedCount: planned.length,
      pausedCount: paused.length,
      totalPagesRead,
      totalLibraryPages,
      totalHours,
      completionRate,
      topGenres,
      avgRating,
      streakDays: 5,
    };
  }, [books]);

  const [libraryMetrics, setLibraryMetrics] = useState<LibraryStorageMetrics>(() =>
    getLibraryStorageMetricsSync()
  );
  const [storedFilesMetrics, setStoredFilesMetrics] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });
  const [isConfirmingClearStoredFiles, setIsConfirmingClearStoredFiles] = useState(false);
  const [isClearingStoredFiles, setIsClearingStoredFiles] = useState(false);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null);
  const [healthReport, setHealthReport] = useState<HealthCheckReport | null>(null);
  const [isRunningHealthCheck, setIsRunningHealthCheck] = useState(false);

  const handleClearStoredBookFiles = async () => {
    setIsClearingStoredFiles(true);
    try {
      await clearStoredBookFiles();
      const updated = await getStoredBookFilesMetrics();
      setStoredFilesMetrics(updated);
      setIsConfirmingClearStoredFiles(false);
      showToast('Removed stored book files.');
    } catch {
      showToast('Failed to remove stored book files.');
    } finally {
      setIsClearingStoredFiles(false);
    }
  };

  const formatByteSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const handleRunHealthCheck = async () => {
    setIsRunningHealthCheck(true);
    try {
      const report = await runLibraryHealthCheck();
      setHealthReport(report);
    } catch {
      showToast('Library Health Check failed to complete.');
    } finally {
      setIsRunningHealthCheck(false);
    }
  };

  const handleCopyHealthReport = async () => {
    if (!healthReport) return;
    try {
      await navigator.clipboard.writeText(healthReport.text);
      showToast('Health report copied to clipboard!');
    } catch {
      showToast('Unable to copy report on this browser.');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setIsConfirmingClearStoredFiles(false);
    let active = true;
    void Promise.all([
      getLibraryStorageMetrics(),
      getStoragePersistenceStatus(),
      getStoredBookFilesMetrics(),
    ])
      .then(([metrics, persisted, storedFiles]) => {
        if (active) {
          setLibraryMetrics(metrics);
          setStoragePersisted(persisted);
          setStoredFilesMetrics(storedFiles);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, books]);

  // Storage metrics
  const storageMetrics = useMemo(() => {
    const liveBooks = books.filter((b) => !b.deletedAt);
    const totalQuotes = liveBooks.reduce(
      (acc, b) => acc + (b.quotes?.filter((q) => !q.deletedAt).length || 0),
      0
    );
    const totalNotes = liveBooks.reduce((acc, b) => acc + (b.notes ? 1 : 0), 0);
    const kb = (libraryMetrics.totalBytes / 1024).toFixed(1);
    return {
      count: liveBooks.length,
      totalQuotes,
      totalNotes,
      kb,
      backend: libraryMetrics.backend,
      booksCount: libraryMetrics.booksCount,
      shelvesCount: libraryMetrics.shelvesCount,
      vocabCount: libraryMetrics.vocabCount,
      totalRecords: libraryMetrics.totalRecords,
    };
  }, [books, libraryMetrics]);

  const activePalette = useMemo(
    () => PALETTE_PREVIEWS.find((p) => p.id === theme) || PALETTE_PREVIEWS[0],
    [theme]
  );

  const darkPalettes = useMemo(() => PALETTE_PREVIEWS.filter((p) => !p.isLight), []);
  const lightPalettes = useMemo(() => PALETTE_PREVIEWS.filter((p) => p.isLight), []);

  const settingsRows: SettingsRowDef[] = useMemo(
    () => [
      {
        id: 'theme',
        group: 'personalize',
        title: 'Display & appearance',
        keywords: 'theme palette dark light amoled parchment sage espresso logo icon accent font typography density compact comfortable',
        icon: Palette,
        circleBg: 'bg-violet-500',
        rightValue: `${activePalette.name} · ${DENSITY_TOKENS[densityMode].label}`,
      },
      {
        id: 'report',
        group: 'personalize',
        title: 'Reading reports & analytics',
        keywords: 'reading report stats velocity streak wrapped csv markdown export analytics',
        icon: BarChart3,
        circleBg: 'bg-amber-500',
        rightValue: `${reportMetrics.completedCount} done`,
      },
      {
        id: 'behaviour',
        group: 'personalize',
        title: 'Behaviour, performance & privacy',
        keywords: 'swipe gesture left panel drawer mobile strict offline privacy network block performance mode lite smooth blur hardware',
        icon: PanelLeftOpen,
        circleBg: 'bg-teal-500',
        rightValue: perfMode === 'on' ? 'Lite' : strictOfflineMode ? 'Offline' : swipeDrawerEnabled ? 'Swipe on' : 'Swipe off',
      },
      {
        id: 'sync',
        group: 'data',
        title: 'Backup & sync',
        keywords: 'sync google drive dropbox e2ee auto backup cloud account snapshots',
        icon: RefreshCw,
        circleBg: 'bg-sky-500',
        rightValue: (() => {
          const rules = loadSyncRules();
          const statuses = loadProviderStatuses();
          const active = rules.activeProvider !== 'none' ? rules.activeProvider : statuses.gdrive?.connected ? 'gdrive' : null;
          const lastSynced = active ? statuses[active]?.lastSyncedAt : undefined;
          const needsReconnect = active === 'gdrive' && getGoogleNeedsReconnect().needed;
          return formatSyncStatusSummary(syncBanner, lastSynced, needsReconnect).label;
        })(),
      },
      {
        id: 'export_share',
        group: 'data',
        title: 'Export and share',
        keywords: 'export share markdown zip json jivanlekh obsidian notes quotes front matter',
        icon: Share2,
        circleBg: 'bg-amber-500',
        rightValue: '.md / .zip / .json',
      },
      {
        id: 'importer',
        group: 'data',
        title: 'Import & export library',
        keywords: 'import export json backup restore goodreads storygraph csv preset packs starter',
        icon: FileSpreadsheet,
        circleBg: 'bg-emerald-500',
        rightValue: 'JSON / CSV',
      },
      {
        id: 'duplicates',
        group: 'data',
        title: 'Find duplicate books',
        keywords: 'library duplicates merge cleanup isbn title author copies',
        icon: Copy,
        circleBg: 'bg-rose-500',
        rightValue: 'Review',
      },
      {
        id: 'storage',
        group: 'data',
        title: 'Storage & cover cache',
        keywords: 'storage memory cache cover compression verify fetch high-res localstorage indexeddb health check diagnostic',
        icon: HardDrive,
        circleBg: 'bg-indigo-500',
        rightValue: `${storageMetrics.kb} KB`,
      },
      {
        id: 'diagnostics',
        group: 'advanced',
        title: 'Diagnostics',
        keywords: 'diagnostics logs error report health check self test performance long task slow tap quota snapshot',
        icon: Activity,
        circleBg: 'bg-rose-500',
        rightValue: (() => {
          const stats = getDiagnosticsStats();
          return stats.errorCount24h > 0 ? `${stats.errorCount24h} errors` : 'Healthy';
        })(),
      },
      {
        id: 'updates',
        group: 'advanced',
        title: 'Updates',
        keywords: 'update updates release apk version github jivan jivanlekh jivanos download',
        icon: Download,
        circleBg: 'bg-amber-500',
        rightValue: hasAppUpdate
          ? 'Update available'
          : updateSnapshot?.installed?.versionName
            ? `v${updateSnapshot.installed.versionName}`
            : undefined,
        showDot: hasAppUpdate,
      },
      {
        id: 'about',
        group: 'advanced',
        title: 'About Pustak Hub',
        keywords: 'about version build architecture offline suite',
        icon: Info,
        circleBg: 'bg-slate-600',
        rightValue: 'v1.2.0',
      },
    ],
    [
      activePalette.name,
      densityMode,
      reportMetrics.completedCount,
      perfMode,
      strictOfflineMode,
      swipeDrawerEnabled,
      syncBanner.status,
      syncBanner.lastSyncedAt,
      syncBanner.lastMessage,
      storageMetrics.kb,
      hasAppUpdate,
      updateSnapshot?.installed?.versionName,
    ]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return settingsRows;
    return settingsRows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.keywords.toLowerCase().includes(q) ||
        (r.rightValue && r.rightValue.toLowerCase().includes(q))
    );
  }, [settingsRows, searchQuery]);

  if (!isOpen) return null;

  const handleCompressAllCovers = async () => {
    setIsCompressingCovers(true);
    setCompressionProgress({ current: 0, total: books.length });
    showToast('Compressing all book covers to single-digit KB...');
    try {
      const { updatedBooks, compressedCount, savedKb } = await compressAllBookCovers(
        books,
        (current, total) => setCompressionProgress({ current, total })
      );
      onImportBooks(updatedBooks);
      showToast(`Optimized ${compressedCount} book covers! Saved ~${savedKb} KB`);
    } catch {
      showToast('Cover compression encountered an issue.');
    } finally {
      setIsCompressingCovers(false);
    }
  };

  const handleFetchMissingCovers = async (reverifyExternal = true) => {
    setIsFetchingCovers(true);
    setCompressionProgress({ current: 0, total: books.length });
    showToast('Verifying high-res 2:3 covers & synopses across Apple Books, Google Books & OpenLibrary...');
    try {
      const { updatedBooks, fetchedCount } = await fetchAllMissingCovers(
        books,
        (current, total, title) => {
          setCompressionProgress({ current, total });
          setFetchStatusTitle(title);
        },
        { reverifyExternal }
      );
      onImportBooks(updatedBooks);
      showToast(`Verified library covers: updated ${fetchedCount} books with high-res 2:3 covers!`);
    } catch {
      showToast('Error during online cover verification.');
    } finally {
      setIsFetchingCovers(false);
      setFetchStatusTitle('');
    }
  };

  const handleExportJSON = async () => {
    const filtered = books
      .filter((b) => !b.deletedAt)
      .map((b) => ({
        ...b,
        quotes: b.quotes?.filter((q) => !q.deletedAt),
        highlights: b.highlights?.filter((h) => !h.deletedAt),
        noteItems: b.noteItems?.filter((n) => !n.deletedAt),
        vocabWords: b.vocabWords?.filter((v) => !v.deletedAt),
      }));
    const exportable = await prepareBooksForJsonExport(filtered);
    const backupPayload = {
      format: 'pustak_backup_v2',
      exportedAt: new Date().toISOString(),
      books: exportable,
      readingActivity: getReadingActivityList(),
    };
    const jsonText = await stringifyJsonOffThread(backupPayload, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', objectUrl);
    downloadAnchor.setAttribute(
      'download',
      `pustak_hub_backup_${new Date().toISOString().split('T')[0]}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    showToast('Library backup exported to JSON file!');
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const stripDangerousKeys = (value: unknown, depth = 0): unknown => {
      if (depth > 8 || value === null || value === undefined) return value;
      if (typeof value === 'string') return value.length > 50_000 ? value.slice(0, 50_000) : value;
      if (typeof value === 'number' || typeof value === 'boolean') return value;
      if (Array.isArray(value)) return value.slice(0, 5000).map((item) => stripDangerousKeys(item, depth + 1));
      if (typeof value === 'object') {
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          clean[k] = stripDangerousKeys(v, depth + 1);
        }
        return clean;
      }
      return undefined;
    };

    const isSafeHttpOrEmpty = (raw: unknown): string | undefined => {
      if (typeof raw !== 'string') return undefined;
      const t = raw.trim();
      if (!t) return undefined;
      try {
        const u = new URL(t);
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined;
      } catch {
        return undefined;
      }
    };

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const rawText = typeof ev.target?.result === 'string' ? ev.target.result : '';
        if (!rawText || rawText.length > 25 * 1024 * 1024) {
          throw new Error('Backup file is empty or exceeds size limit.');
        }
        const parsed = await parseJsonOffThread<unknown>(rawText);
        const envelope = parseLibraryBackupPayload(parsed);
        if (!envelope) throw new Error('Invalid backup file structure.');
        const sanitized = envelope.books
          .slice(0, 5000)
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
          .map((item) => {
            const clean = stripDangerousKeys(item) as Record<string, unknown>;
            if (typeof clean.title !== 'string' || !clean.title.trim()) return null;
            if (clean.coverUrl !== undefined && clean.coverUrl !== null) {
              const cover = String(clean.coverUrl).trim();
              const isSafeDataImage = /^data:image\/(webp|jpeg|jpg|png|gif);base64,/i.test(cover);
              clean.coverUrl = isSafeDataImage ? cover : isSafeHttpOrEmpty(cover) ?? null;
            }
            if (clean.fileUrl !== undefined && clean.fileUrl !== null) {
              clean.fileUrl = isSafeHttpOrEmpty(clean.fileUrl) ?? null;
            }
            if (clean.gdriveUrl !== undefined) {
              clean.gdriveUrl = isSafeHttpOrEmpty(clean.gdriveUrl);
            }
            if (clean.tgLink !== undefined) {
              clean.tgLink = isSafeHttpOrEmpty(clean.tgLink);
            }
            return clean as unknown as Book;
          })
          .filter((b): b is Book => b !== null);
        if (sanitized.length === 0) throw new Error('No valid books found in backup file.');
        const cleaned = await ingestBookAssets(sanitized);
        if (envelope.readingActivity && envelope.readingActivity.length > 0) {
          await mergeAndPersistReadingActivity(envelope.readingActivity);
        }
        onImportBooks(cleaned, { replaceAll: true });
        showToast(`Imported ${cleaned.length} books successfully!`);
        onClose();
      } catch {
        setImportError('Failed to parse backup file. Please select a valid Pustak Hub JSON backup.');
      }
    };
    reader.readAsText(file);
  };

  const handleImportGoodreadsCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const parseCsvLine = (line: string): string[] => {
      const cells: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === ',' && !inQuotes) {
          cells.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    };

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const raw = (ev.target?.result as string) || '';
        const lines = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length < 2) throw new Error('CSV file has no book rows.');

        const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
        const findCol = (...names: string[]) =>
          headers.findIndex((h) => names.some((n) => h === n || h.includes(n)));

        const titleIdx = findCol('title');
        const authorIdx = findCol('author', 'authors');
        const ratingIdx = findCol('my rating', 'star rating', 'rating');
        const avgRatingIdx = findCol('average rating');
        const pagesIdx = findCol('number of pages', 'pages');
        const yearIdx = findCol('year published', 'original publication year');
        const shelfIdx = findCol('exclusive shelf', 'read status', 'status');
        const dateReadIdx = findCol('date read', 'last date read');
        const reviewIdx = findCol('my review', 'review', 'notes');
        const isbnIdx = findCol('isbn13', 'isbn/uid', 'isbn');

        if (titleIdx === -1) {
          throw new Error('Could not find a Title column in the CSV.');
        }

        const nowIso = new Date().toISOString();
        const importedBooks: Book[] = [];

        for (let r = 1; r < lines.length; r++) {
          const cols = parseCsvLine(lines[r]);
          const title = (cols[titleIdx] || '').replace(/^="|"$/g, '').trim();
          if (!title) continue;

          const author =
            authorIdx >= 0 ? (cols[authorIdx] || 'Unknown Author').trim() : 'Unknown Author';
          const rawShelf = shelfIdx >= 0 ? (cols[shelfIdx] || '').toLowerCase() : '';
          let status: BookStatus = 'planned';
          if (rawShelf.includes('currently') || rawShelf === 'reading') {
            status = 'reading';
          } else if (rawShelf === 'read' || rawShelf === 'completed' || rawShelf === 'finished') {
            status = 'completed';
          } else if (rawShelf.includes('hold') || rawShelf.includes('pause') || rawShelf.includes('did-not-finish')) {
            status = 'paused';
          }

          const totalPages =
            pagesIdx >= 0 ? Math.max(0, parseInt(cols[pagesIdx] || '0', 10) || 0) : 0;
          const pagesRead = status === 'completed' ? totalPages : 0;
          const rating =
            ratingIdx >= 0
              ? Math.min(5, Math.max(0, Math.round(parseFloat(cols[ratingIdx] || '0') || 0)))
              : 0;
          const globalRating =
            avgRatingIdx >= 0 ? parseFloat(cols[avgRatingIdx] || '0') || undefined : undefined;
          const publishedYear =
            yearIdx >= 0 ? parseInt(cols[yearIdx] || '0', 10) || undefined : undefined;
          const finishDate =
            dateReadIdx >= 0 && cols[dateReadIdx]
              ? cols[dateReadIdx].replace(/\//g, '-').slice(0, 10)
              : undefined;
          const notes = reviewIdx >= 0 ? (cols[reviewIdx] || '').trim() : '';
          const isbn =
            isbnIdx >= 0 ? (cols[isbnIdx] || '').replace(/[="]/g, '').trim() : undefined;

          importedBooks.push({
            id: uid(),
            title,
            author,
            genre: 'General',
            totalPages,
            pagesRead,
            status,
            finishDate,
            notes,
            rating,
            globalRating,
            publishedYear,
            isbn,
            format: 'epub',
            addedAt: Date.now() - r * 1000,
            updatedAt: nowIso,
            deletedAt: null,
          });
        }

        if (importedBooks.length === 0) {
          throw new Error('No valid books found in CSV.');
        }

        onImportBooks([...importedBooks, ...books]);
        showToast(`Imported ${importedBooks.length} books from Goodreads / StoryGraph CSV!`);
      } catch (err: any) {
        setImportError(err?.message || 'Failed to parse Goodreads / StoryGraph CSV file.');
      }
    };
    reader.readAsText(file);
  };

  const handleExportGoodreadsCSV = () => {
    const headers = [
      'Title',
      'Author',
      'ISBN13',
      'My Rating',
      'Average Rating',
      'Number of Pages',
      'Year Published',
      'Date Read',
      'Exclusive Shelf',
      'My Review',
    ];
    const rows = books.map((b) => {
      const shelf =
        b.status === 'reading'
          ? 'currently-reading'
          : b.status === 'completed'
            ? 'read'
            : 'to-read';
      return [
        `"${(b.title || '').replace(/"/g, '""')}"`,
        `"${(b.author || '').replace(/"/g, '""')}"`,
        `"${(b.isbn || '').replace(/"/g, '""')}"`,
        b.rating || 0,
        b.globalRating || '',
        b.totalPages || 0,
        b.publishedYear || '',
        b.finishDate || '',
        shelf,
        `"${(b.notes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pushtak_hub_goodreads_export_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported Goodreads-compatible CSV library!');
  };

  const handleExportCSVReport = () => {
    const headers = [
      'Title',
      'Author',
      'Status',
      'Progress %',
      'Pages Read',
      'Total Pages',
      'Rating',
      'Genre',
      'Format',
      'Series',
      'Published Year',
      'Date Added',
    ];
    const rows = books.map((b) => {
      const pct = b.totalPages > 0 ? Math.round(((b.pagesRead || 0) / b.totalPages) * 100) : 0;
      return [
        `"${(b.title || '').replace(/"/g, '""')}"`,
        `"${(b.author || '').replace(/"/g, '""')}"`,
        b.status,
        `${pct}%`,
        b.pagesRead || 0,
        b.totalPages || 0,
        b.rating || 0,
        `"${(b.genre || '').replace(/"/g, '""')}"`,
        b.format || 'epub',
        `"${(b.series || '').replace(/"/g, '""')}"`,
        b.publishedYear || '',
        b.addedAt ? new Date(b.addedAt).toISOString().split('T')[0] : '',
      ].join(',');
    });
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pustak_hub_reading_report_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Reading report CSV exported!');
  };

  const handleExportMarkdownReport = () => {
    const dateStr = new Date().toISOString().split('T')[0];
    const completed = books.filter((b) => b.status === 'completed');
    const reading = books.filter((b) => b.status === 'reading');

    let md = `# Pustak Hub Reading Report (${dateStr})\n\n`;
    md += `## Executive Summary\n`;
    md += `- **Total Books in Library:** ${books.length}\n`;
    md += `- **Books Completed:** ${completed.length} (${reportMetrics.completionRate}%)\n`;
    md += `- **Currently Reading:** ${reading.length}\n`;
    md += `- **Total Pages Read:** ${reportMetrics.totalPagesRead.toLocaleString()} pages\n`;
    md += `- **Total Reading Time:** ~${reportMetrics.totalHours} hours\n`;
    md += `- **Active Reading Streak:** ${reportMetrics.streakDays} Days\n`;
    md += `- **Average Rating:** ${reportMetrics.avgRating} / 5.0\n\n`;

    md += `## Library Reading Log\n\n`;
    md += `| Title | Author | Status | Progress | Rating | Genre |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    books.forEach((b) => {
      const pct = b.totalPages > 0 ? Math.round(((b.pagesRead || 0) / b.totalPages) * 100) : 0;
      const stars = b.rating ? '★'.repeat(b.rating) : '-';
      md += `| ${b.title} | ${b.author} | ${b.status} | ${b.pagesRead || 0}/${b.totalPages || 0} (${pct}%) | ${stars} | ${b.genre || 'General'} |\n`;
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pustak_hub_reading_report_${dateStr}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Reading report Markdown exported!');
  };

  const handleCopySummary = async () => {
    const text = `Pustak Hub Reading Report: ${reportMetrics.completedCount} books completed · ${reportMetrics.totalPagesRead.toLocaleString()} pages read · ${reportMetrics.streakDays}-day streak`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Report summary copied to clipboard!');
    } catch {
      showToast('Could not copy to clipboard.');
    }
  };

  const sectionTitles: Record<ScreenView, string> = {
    main: 'Settings',
    theme: 'Display & appearance',
    report: 'Reading reports & analytics',
    behaviour: 'Behaviour, gestures & privacy',
    sync: 'Backup & sync',
    export_share: 'Export & share notes',
    importer: 'Import & export library',
    duplicates: 'Find duplicate books',
    storage: 'Storage & cover cache',
    diagnostics: 'Diagnostics',
    updates: 'Updates',
    about: 'About Pustak Hub',
  };

  const renderGroupCard = (rows: SettingsRowDef[]) => (
    <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden divide-y divide-[var(--border)]/75 shadow-2xs">
      {rows.map((row) => {
        const Icon = row.icon;
        return (
          <button
            key={row.id}
            type="button"
            onClick={() => setCurrentScreen(row.id)}
            className="w-full min-h-[56px] px-4 py-2.5 hover:bg-[var(--surface2)] active:bg-[var(--surface3)] transition flex items-center justify-between gap-3 text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span
                className={`relative w-8 h-8 rounded-full ${row.circleBg} text-white flex items-center justify-center shrink-0 shadow-2xs`}
              >
                <Icon className="w-4 h-4" />
                {row.showDot && (
                  <span
                    aria-label="Update available"
                    className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--amber)] ring-2 ring-[var(--surface)]"
                  />
                )}
              </span>
              <span className="text-[14.5px] font-medium text-[var(--text)] truncate">
                {row.title}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 max-w-[44%]">
              {row.rightValue && (
                <span className="text-[12.5px] text-[var(--text3)] truncate tabular-nums">
                  {row.rightValue}
                </span>
              )}
              <ChevronRight className="w-4 h-4 text-[var(--text3)] opacity-60 group-hover:opacity-100 transition shrink-0" />
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--text)] flex flex-col select-none">
      {/* Unified Clean Top Bar (JivanOS Single-Row Back + Title) */}
      <header className="shrink-0 h-14 px-3 sm:px-5 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (currentScreen !== 'main') {
                setCurrentScreen('main');
              } else {
                onClose();
              }
            }}
            className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            aria-label={currentScreen !== 'main' ? 'Back to Settings' : 'Go Back'}
            title={currentScreen !== 'main' ? 'Back to Settings' : 'Go Back'}
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
          </button>
          <h1 className="text-[17px] sm:text-lg font-bold tracking-tight text-[var(--text)] truncate">
            {currentScreen === 'about' ? (
              <span>
                About <PushtakBrandWordmark />
              </span>
            ) : (
              sectionTitles[currentScreen]
            )}
          </h1>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Settings"
          className="m3-press w-9 h-9 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {/* Main Scrollable JivanOS Settings Canvas */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        <div className="max-w-2xl mx-auto px-3.5 sm:px-6 py-4 sm:py-6 pb-16 w-full min-w-0">
          {currentScreen === 'main' ? (
            /* ===================== JIVANOS SETTINGS HUB ===================== */
            <div className="space-y-3.5 w-full min-w-0 m3-animate-in">
              {/* Pill Search Bar */}
              <div className="h-11 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--border)] flex items-center gap-2.5 shadow-2xs focus-within:ring-2 focus-within:ring-emerald-500/25 focus-within:border-emerald-500/60 transition">
                <Search className="w-4 h-4 text-[var(--text3)] shrink-0 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search settings"
                  aria-label="Search settings"
                  className="w-full h-full bg-transparent border-0 text-[14px] text-[var(--text)] placeholder:text-[var(--text3)] outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="w-6 h-6 rounded-full bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {importError && (
                <div className="p-3.5 rounded-[22px] bg-red-500/10 border border-red-500/30 text-red-400 flex items-center gap-2 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {searchQuery.trim() ? (
                filteredRows.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[var(--text3)] bg-[var(--surface)] rounded-[22px] border border-[var(--border)]">
                    No settings matching &ldquo;{searchQuery}&rdquo;
                  </div>
                ) : (
                  renderGroupCard(filteredRows)
                )
              ) : (
                <div className="space-y-3.5 w-full min-w-0">
                  {/* Single Compact Account / Library Profile Card */}
                  <button
                    type="button"
                    onClick={() => setCurrentScreen('sync')}
                    className="w-full rounded-[22px] px-4 py-3.5 bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--surface2)] active:bg-[var(--surface3)] transition flex items-center justify-between gap-3 text-left group shadow-2xs cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <PushtakLogo variant="tile" className="w-11 h-11 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[15.5px] font-semibold text-[var(--text)] leading-tight truncate">
                          <PushtakBrandWordmark /> Account
                        </div>
                        <p className="text-xs text-[var(--text3)] truncate mt-0.5">
                          {books.length} books · {reportMetrics.completedCount} completed · Manage cloud &amp; sync
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text3)] opacity-60 group-hover:opacity-100 transition shrink-0" />
                  </button>

                  {/* Group 1: Personalize */}
                  <div className="space-y-1.5">
                    <div className="px-1 flex items-center">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                        Personalize
                      </span>
                    </div>
                    {renderGroupCard(settingsRows.filter((r) => r.group === 'personalize'))}
                  </div>

                  {/* Group 2: Data & Privacy */}
                  <div className="space-y-1.5">
                    <div className="px-1 flex items-center">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-sky-500/15 text-sky-600 dark:text-sky-300">
                        Data &amp; Privacy
                      </span>
                    </div>
                    {renderGroupCard(settingsRows.filter((r) => r.group === 'data'))}
                  </div>

                  {/* Group 3: Support & About */}
                  <div className="space-y-1.5">
                    <div className="px-1 flex items-center">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-[var(--surface2)] text-[var(--text2)]">
                        Support &amp; About
                      </span>
                    </div>
                    {renderGroupCard(settingsRows.filter((r) => r.group === 'advanced'))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ===================== JIVANOS IN-PAGE SUBSCREENS ===================== */
            <div key={currentScreen} className="space-y-4 w-full min-w-0 m3-animate-in">
              {/* SUBSCREEN: DISPLAY & APPEARANCE */}
              {currentScreen === 'theme' && (
                <>
                  {/* Density Selector (Compact default / Comfortable) */}
                  {onDensityChange && (
                    <SettingsCard caption="Density">
                      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(['compact', 'comfortable'] as const).map((mode) => {
                          const spec = DENSITY_TOKENS[mode];
                          const active = densityMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              data-density-option={mode}
                              aria-pressed={active}
                              onClick={() => {
                                onDensityChange(mode);
                                showToast(`Density set to ${spec.label}`);
                              }}
                              className={`m3-press min-h-[44px] px-3 py-2.5 rounded-[14px] border text-left transition-[transform,opacity] cursor-pointer flex items-start justify-between gap-2 ${
                                active
                                  ? 'bg-[var(--surface2)] border-[var(--amber)] ring-1 ring-[var(--amber)]/35'
                                  : 'bg-[var(--bg)]/60 border-[var(--border)] hover:bg-[var(--surface2)]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-[13px] font-bold text-[var(--text)] flex items-center gap-1.5">
                                  <span>{spec.label}</span>
                                  {mode === 'compact' && (
                                    <span className="text-[11px] font-semibold text-[var(--text3)]">
                                      Default
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[var(--text3)] leading-snug mt-0.5">
                                  {spec.description}
                                </div>
                              </div>
                              {active && (
                                <Check className="w-4 h-4 text-[var(--amber)] shrink-0 stroke-[3] mt-0.5" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </SettingsCard>
                  )}

                  {/* Startup View: Start page (Dashboard or Library, default Dashboard) */}
                  {(onStartPageChange || onOpenOnDashboardChange) && (() => {
                    const effectiveStartPage: 'dashboard' | 'library' =
                      startPage ?? (openOnDashboard === false ? 'library' : 'dashboard');
                    const selectStartPage = (next: 'dashboard' | 'library') => {
                      if (next === effectiveStartPage) return;
                      if (onStartPageChange) {
                        onStartPageChange(next);
                      } else if (onOpenOnDashboardChange) {
                        onOpenOnDashboardChange(next === 'dashboard');
                      }
                      showToast(
                        next === 'dashboard'
                          ? 'Start page set to Dashboard'
                          : 'Start page set to Library'
                      );
                    };
                    return (
                      <SettingsCard caption="Start page">
                        <div className="px-3.5 py-3 space-y-2.5">
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-[var(--text)]">Start page</div>
                            <div className="text-[11px] text-[var(--text3)] leading-snug">
                              Choose which page opens first on cold start
                            </div>
                          </div>
                          <div
                            role="radiogroup"
                            aria-label="Start page"
                            data-start-page-control="true"
                            className="grid grid-cols-2 gap-1.5 p-1 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)]"
                          >
                            {(['dashboard', 'library'] as const).map((option) => {
                              const selected = effectiveStartPage === option;
                              return (
                                <button
                                  key={option}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  data-start-page-option={option}
                                  onClick={() => selectStartPage(option)}
                                  className={`m3-press min-h-[44px] px-3 rounded-[10px] text-[12.5px] font-bold transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                                      : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface)]/70'
                                  }`}
                                >
                                  {option === 'dashboard' ? 'Dashboard' : 'Library'}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </SettingsCard>
                    );
                  })()}

                  {/* Calendar Week Start (Monday default / Sunday) */}
                  {onWeekStartChange && (
                    <SettingsCard caption="Calendar week start">
                      <div className="px-3.5 py-3 space-y-2.5">
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold text-[var(--text)]">Week starts on</div>
                          <div className="text-[11px] text-[var(--text3)] leading-snug">
                            First day column in Calendar &amp; Year heatmaps
                          </div>
                        </div>
                        <div
                          role="radiogroup"
                          aria-label="Week starts on"
                          data-week-start-control="true"
                          className="grid grid-cols-2 gap-1.5 p-1 rounded-[14px] bg-[var(--surface2)] border border-[var(--border)]"
                        >
                          {([
                            { value: 1 as const, label: 'Monday' },
                            { value: 0 as const, label: 'Sunday' },
                          ]).map((option) => {
                            const selected = weekStart === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                data-week-start-option={option.value}
                                onClick={() => {
                                  if (weekStart === option.value) return;
                                  onWeekStartChange(option.value);
                                  showToast(`Week starts on ${option.label}`);
                                }}
                                className={`m3-press min-h-[44px] px-3 rounded-[10px] text-[12.5px] font-bold transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-xs'
                                    : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface)]/70'
                                }`}
                              >
                                {option.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </SettingsCard>
                  )}

                  {/* App Logo & Brand Accent Card */}
                  <SettingsCard caption="App Logo & Brand Accent">
                    <div className="p-3.5">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {APP_LOGO_OPTIONS.map((opt) => {
                          const isSelected = appLogoId === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                onAppLogoChange?.(opt.id);
                                showToast(`Switched app logo to ${opt.name}`);
                              }}
                              className={`m3-press p-2.5 rounded-[18px] border flex items-center gap-2.5 text-left transition-[transform,opacity] cursor-pointer ${
                                isSelected
                                  ? 'bg-[var(--surface2)] shadow-xs'
                                  : 'bg-[var(--bg)]/60 border-[var(--border)] hover:bg-[var(--surface2)]'
                              }`}
                              style={
                                isSelected
                                  ? {
                                      borderColor: opt.accent,
                                      boxShadow: `0 0 0 1px ${opt.accent}55`,
                                    }
                                  : undefined
                              }
                            >
                              <PushtakLogo variant="tile" logoId={opt.id} className="w-9 h-9" />
                              <div className="min-w-0 flex-1">
                                <div className="font-bold text-[11.5px] text-[var(--text)] truncate flex items-center gap-1">
                                  <span className="truncate">{opt.name}</span>
                                  {isSelected && (
                                    <Check
                                      className="w-3.5 h-3.5 shrink-0 stroke-[3]"
                                      style={{ color: opt.accent }}
                                    />
                                  )}
                                </div>
                                <div className="text-[10.5px] font-serif-title font-bold text-[var(--text)] truncate">
                                  <PushtakBrandWordmark logoId={opt.id} />
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </SettingsCard>

                  {/* Dark Palettes Visual Preview Grid */}
                  <SettingsCard caption={`Dark Palettes (${darkPalettes.length})`}>
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {darkPalettes.map((palette) => (
                        <MiniWorkspacePreview
                          key={palette.id}
                          palette={palette}
                          active={theme === palette.id}
                          onClick={() => {
                            onThemeChange(palette.id);
                            showToast(`Applied ${palette.name} theme`);
                          }}
                        />
                      ))}
                    </div>
                  </SettingsCard>

                  {/* Light Palettes Visual Preview Grid */}
                  <SettingsCard caption={`Light Palettes (${lightPalettes.length})`}>
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {lightPalettes.map((palette) => (
                        <MiniWorkspacePreview
                          key={palette.id}
                          palette={palette}
                          active={theme === palette.id}
                          onClick={() => {
                            onThemeChange(palette.id);
                            showToast(`Applied ${palette.name} theme`);
                          }}
                        />
                      ))}
                    </div>
                  </SettingsCard>

                  {/* App Typography */}
                  <SettingsCard caption="Typography & Font Style">
                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {FONT_OPTIONS.map((f) => {
                        const isFontSelected = activeFont === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              document.documentElement.setAttribute('data-font', f.id);
                              setActiveFont(f.id);
                              try {
                                localStorage.setItem('pustak_app_font_v1', f.id);
                              } catch {}
                              showToast(`Switched app font to ${f.name}`);
                            }}
                            className={`m3-press p-3 rounded-[16px] border text-left transition-[transform,opacity] cursor-pointer flex items-center justify-between gap-2 ${
                              isFontSelected
                                ? 'bg-[var(--surface2)] border-emerald-500 ring-1 ring-emerald-500/25'
                                : 'bg-[var(--bg)]/60 border-[var(--border)] hover:bg-[var(--surface2)]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div
                                className="text-[13px] font-bold text-[var(--text)] truncate"
                                style={{ fontFamily: f.sampleFont }}
                              >
                                {f.name}
                              </div>
                              <div className="text-[11px] text-[var(--text3)] truncate">{f.desc}</div>
                            </div>
                            {isFontSelected && (
                              <Check className="w-4 h-4 text-emerald-500 shrink-0 stroke-[3]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: BEHAVIOUR, PERFORMANCE & PRIVACY */}
              {currentScreen === 'behaviour' && (
                <>
                  <SettingsCard caption="Performance & Smoothness">
                    <CardRow
                      title="Performance mode"
                      description={
                        resolveEffectivePerformanceMode(perfMode) === 'lite'
                          ? 'Lite active: plain 150 ms ease-out motion, no stagger, no particles.'
                          : 'Standard active: light spring physics, first-render stagger, and subtle completion particles enabled.'
                      }
                      control={
                        <div
                          role="group"
                          aria-label="Performance mode"
                          className="inline-flex items-center p-1 rounded-full bg-[var(--surface2)] border border-[var(--border)] gap-0.5"
                        >
                          {(
                            [
                              { id: 'auto', label: 'Auto' },
                              { id: 'on', label: 'On' },
                              { id: 'off', label: 'Off' },
                            ] as const
                          ).map((opt) => {
                            const selected = perfMode === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => {
                                  setPerfMode(opt.id);
                                  savePerformanceMode(opt.id);
                                  const effective = applyPerformanceModeToDom(opt.id);
                                  showToast(
                                    opt.id === 'auto'
                                      ? `Performance mode: Auto (${effective === 'lite' ? 'Lite' : 'Standard'})`
                                      : opt.id === 'on'
                                        ? 'Performance Lite mode enabled'
                                        : 'Performance Lite mode turned off'
                                  );
                                }}
                                className={`m3-press px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                                  selected
                                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold'
                                    : 'text-[var(--text2)] hover:text-[var(--text)]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      }
                    />
                  </SettingsCard>

                  <SettingsCard caption="Navigation & Gestures">
                    {onToggleSwipeDrawer && (
                      <CardRow
                        title="Swipe gesture for left panel"
                        description="Swipe right across the left side of the screen (away from the phone's edge) to open the drawer, and swipe left to dismiss."
                        control={
                          <M3Switch
                            checked={swipeDrawerEnabled}
                            label="Swipe gesture for left panel"
                            onChange={(next) => {
                              onToggleSwipeDrawer(next);
                              showToast(
                                next
                                  ? 'Left panel swipe gesture enabled'
                                  : 'Left panel swipe gesture disabled'
                              );
                            }}
                          />
                        }
                      />
                    )}
                  </SettingsCard>

                  <SettingsCard caption="Privacy & Network">
                    <CardRow
                      title="Strict offline privacy mode"
                      description="Block all external book cover, metadata, OpenLibrary, and dictionary lookups."
                      control={
                        <M3Switch
                          checked={strictOfflineMode}
                          label="Strict offline privacy mode"
                          onChange={(next) => {
                            setStrictOfflineMode(next);
                            saveStrictOfflineMode(next);
                            showToast(
                              next
                                ? 'Strict Offline Privacy Mode enabled — external API lookups paused'
                                : 'Strict Offline Privacy Mode disabled — live metadata lookups active'
                            );
                          }}
                        />
                      }
                    />
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: UNIFIED SYNC & BACKUP */}
              {currentScreen === 'sync' && (
                <SyncBackupPanel
                  syncBanner={syncBanner}
                  onOpenCloudSignIn={() => {
                    onOpenAuthModal?.();
                  }}
                  onApplyMergedPayload={(payload) => {
                    if (onApplyMergedPayload) {
                      return onApplyMergedPayload(payload);
                    } else if (Array.isArray(payload.books)) {
                      onImportBooks(payload.books, { replaceAll: true });
                    }
                  }}
                  showToast={showToast}
                />
              )}

              {/* SUBSCREEN: IMPORT & EXPORT LIBRARY */}
              {currentScreen === 'importer' && (
                <>
                  {importError && (
                    <div className="p-3.5 rounded-[22px] bg-red-500/10 border border-red-500/30 text-red-400 flex items-center gap-2 text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{importError}</span>
                    </div>
                  )}

                  <SettingsCard caption="JSON Library Backups">
                    <CardRow
                      title="Export library backup"
                      description={`Download ${books.length} books, quotes, highlights, and notes as JSON.`}
                      control={
                        <button
                          type="button"
                          onClick={handleExportJSON}
                          className="m3-press h-9 px-3.5 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export JSON
                        </button>
                      }
                    />
                    <CardRow
                      title="Import library backup"
                      description="Restore books and reading history from a Pustak Hub JSON file."
                      control={
                        <label className="m3-press h-9 px-3.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          Import JSON
                          <input
                            type="file"
                            accept=".json"
                            onChange={handleImportJSON}
                            className="hidden"
                          />
                        </label>
                      }
                    />
                  </SettingsCard>

                  <SettingsCard caption="Goodreads & StoryGraph CSV">
                    <CardRow
                      title="Import Goodreads / StoryGraph CSV"
                      description="Auto-maps shelves, star ratings, read dates, ISBNs, and reviews."
                      control={
                        <label className="m3-press h-9 px-3.5 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          Import CSV
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            onChange={handleImportGoodreadsCSV}
                            className="hidden"
                          />
                        </label>
                      }
                    />
                    <CardRow
                      title="Export Goodreads-compatible CSV"
                      description="Two-way portability for Goodreads, StoryGraph, and spreadsheets."
                      control={
                        <button
                          type="button"
                          onClick={handleExportGoodreadsCSV}
                          className="m3-press h-9 px-3.5 rounded-full bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/30 text-teal-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export CSV
                        </button>
                      }
                    />
                  </SettingsCard>

                  <SettingsCard caption={`1-Tap Preset Reading Packs (${PRESET_BOOK_PACKS.length})`}>
                    {PRESET_BOOK_PACKS.map((pack) => (
                      <CardRow
                        key={pack.id}
                        title={pack.name}
                        description={`${pack.badge} · ${pack.subtitle}`}
                        control={
                          <button
                            type="button"
                            onClick={() => {
                              const fresh = instantiatePresetPack(pack, books);
                              if (fresh.length === 0) {
                                showToast(`All books from "${pack.name}" are already in your library!`);
                                return;
                              }
                              onImportBooks([...fresh, ...books]);
                              showToast(`Added ${fresh.length} books from "${pack.name}"`);
                            }}
                            className="m3-press h-8 px-3 rounded-full bg-[var(--amber)]/15 hover:bg-[var(--amber)]/25 border border-[var(--amber)]/35 text-[var(--amber)] text-xs font-bold cursor-pointer"
                          >
                            + Add Pack
                          </button>
                        }
                      />
                    ))}
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: READING REPORT & ANALYTICS */}
              {currentScreen === 'report' && (
                <>
                  <SettingsCard caption="Reading Velocity & Progress">
                    <div className="p-4 space-y-3.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Award className="w-4 h-4 text-[var(--amber)]" />
                          <span className="font-bold text-[13.5px] text-[var(--text)]">
                            Library Overview
                          </span>
                        </div>
                        <span className="text-[11px] text-[var(--amber)] font-mono font-bold bg-[var(--amber)]/12 px-2.5 py-0.5 rounded-full">
                          {reportMetrics.streakDays}-Day Streak
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-3 bg-[var(--bg)] rounded-2xl text-center">
                          <span className="block font-bold text-lg text-[var(--amber)] tabular-nums">
                            {reportMetrics.completedCount}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Books Done</span>
                        </div>
                        <div className="p-3 bg-[var(--bg)] rounded-2xl text-center">
                          <span className="block font-bold text-lg text-emerald-500 tabular-nums">
                            {reportMetrics.readingCount}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Reading Now</span>
                        </div>
                        <div className="p-3 bg-[var(--bg)] rounded-2xl text-center">
                          <span className="block font-bold text-lg text-sky-500 tabular-nums">
                            {reportMetrics.totalPagesRead.toLocaleString()}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Pages Read</span>
                        </div>
                        <div className="p-3 bg-[var(--bg)] rounded-2xl text-center">
                          <span className="block font-bold text-lg text-violet-500 tabular-nums">
                            ~{reportMetrics.totalHours}h
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Reading Time</span>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-xs text-[var(--text2)]">
                          <span>Status Distribution</span>
                          <span className="font-semibold tabular-nums">
                            {reportMetrics.completionRate}% Completed
                          </span>
                        </div>
                        <div className="w-full h-2.5 bg-[var(--bg)] rounded-full overflow-hidden flex">
                          <div
                            className="h-full bg-emerald-500"
                            style={{
                              width: `${(reportMetrics.completedCount / Math.max(1, reportMetrics.total)) * 100}%`,
                            }}
                          />
                          <div
                            className="h-full bg-[var(--amber)]"
                            style={{
                              width: `${(reportMetrics.readingCount / Math.max(1, reportMetrics.total)) * 100}%`,
                            }}
                          />
                          <div
                            className="h-full bg-sky-500"
                            style={{
                              width: `${(reportMetrics.plannedCount / Math.max(1, reportMetrics.total)) * 100}%`,
                            }}
                          />
                          <div
                            className="h-full bg-neutral-500"
                            style={{
                              width: `${(reportMetrics.pausedCount / Math.max(1, reportMetrics.total)) * 100}%`,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--text3)] pt-0.5">
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Done ({reportMetrics.completedCount})
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-[var(--amber)]" /> Reading ({reportMetrics.readingCount})
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-sky-500" /> To Read ({reportMetrics.plannedCount})
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-neutral-500" /> On Hold ({reportMetrics.pausedCount})
                          </span>
                        </div>
                      </div>
                    </div>
                  </SettingsCard>

                  {/* Reading Wrapped Card */}
                  <div
                    className="p-4 rounded-[22px] bg-[var(--surface)] border relative overflow-hidden space-y-3 shadow-2xs"
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${activeLogo.accent}18 0%, transparent 70%)`,
                      borderColor: `${activeLogo.accent}44`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <PushtakLogo variant="tile" className="w-9 h-9" />
                        <div>
                          <div className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--amber)]">
                            {new Date().getFullYear()} Reading Wrapped
                          </div>
                          <div className="font-serif-title font-bold text-sm text-[var(--text)]">
                            <PushtakBrandWordmark /> Milestone Card
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const topGenre = reportMetrics.topGenres[0]?.[0] || 'Literature';
                          const recap = `Pustak Hub ${new Date().getFullYear()} Reading Wrapped\nBooks Completed: ${reportMetrics.completedCount}/${reportMetrics.total}\nPages Turned: ${reportMetrics.totalPagesRead.toLocaleString()} pages (~${reportMetrics.totalHours}h)\nTop Genre: ${topGenre}\nAvg Rating: ${reportMetrics.avgRating}/5.0 · ${reportMetrics.streakDays}-Day Streak`;
                          try {
                            await navigator.clipboard.writeText(recap);
                            showToast('Copied Reading Wrapped card to clipboard!');
                          } catch {
                            showToast('Could not copy Reading Wrapped card');
                          }
                        }}
                        className="m3-press px-3 py-1.5 rounded-full bg-[var(--bg)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[11px] font-bold text-[var(--text)] flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                        Share Wrapped
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="p-2.5 rounded-2xl bg-[var(--bg)]/80">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text3)]">
                          Top Genre
                        </div>
                        <div className="font-bold text-xs text-[var(--text)] truncate mt-0.5">
                          {reportMetrics.topGenres[0]?.[0] || 'General'}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-2xl bg-[var(--bg)]/80">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text3)]">
                          Avg Score
                        </div>
                        <div className="font-bold text-xs text-[var(--amber)] mt-0.5">
                          ★ {reportMetrics.avgRating} / 5.0
                        </div>
                      </div>
                      <div className="p-2.5 rounded-2xl bg-[var(--bg)]/80">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--text3)]">
                          Completion
                        </div>
                        <div className="font-bold text-xs text-emerald-500 mt-0.5">
                          {reportMetrics.completionRate}% Rate
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Export Reading Reports */}
                  <SettingsCard caption="Export & Share Reports">
                    <CardRow
                      title="Download CSV report"
                      description="Full spreadsheet of progress, ratings, genres, and dates."
                      control={
                        <button
                          type="button"
                          onClick={handleExportCSVReport}
                          className="m3-press h-8 px-3 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          CSV
                        </button>
                      }
                    />
                    <CardRow
                      title="Download Markdown report"
                      description="Formatted reading log ready for Obsidian, Notion, or notes."
                      control={
                        <button
                          type="button"
                          onClick={handleExportMarkdownReport}
                          className="m3-press h-8 px-3 rounded-full bg-sky-500/15 hover:bg-sky-500/25 text-sky-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Markdown
                        </button>
                      }
                    />
                    <CardRow
                      title="Copy text summary"
                      description="Copy a compact summary of your milestones to clipboard."
                      control={
                        <button
                          type="button"
                          onClick={handleCopySummary}
                          className="m3-press h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                          Copy
                        </button>
                      }
                    />
                    {onOpenInsightsModal && (
                      <CardRow
                        title="Series & Activity Graph"
                        description="Open detailed reading charts and series progression insights."
                        control={
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenInsightsModal();
                            }}
                            className="m3-press h-8 px-3 rounded-full bg-[var(--amber)]/15 hover:bg-[var(--amber)]/25 text-[var(--amber)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            Open
                          </button>
                        }
                      />
                    )}
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: STORAGE & COVER CACHE */}
              {currentScreen === 'storage' && (
                <>
                  <SettingsCard
                    caption={`Local Vault Storage · ${storageMetrics.totalRecords} records (${storageMetrics.booksCount} books · ${storageMetrics.shelvesCount} shelves · ${storageMetrics.vocabCount} vocab)`}
                  >
                    <div className="p-4 space-y-3">
                      <div className="w-full h-3 bg-[var(--bg)] rounded-full overflow-hidden flex">
                        <div className="h-full bg-[var(--amber)] w-[65%]" title="Books data" />
                        <div className="h-full bg-sky-400 w-[20%]" title="Quotes" />
                        <div className="h-full bg-emerald-400 w-[15%]" title="Metadata" />
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-[var(--amber)] tabular-nums">
                            {storageMetrics.count}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Saved Books</span>
                        </div>
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-sky-500 tabular-nums">
                            {storageMetrics.totalQuotes}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Quotes</span>
                        </div>
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-emerald-500 tabular-nums">
                            {storageMetrics.kb} KB
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">
                            {storageMetrics.backend === 'indexeddb' ? 'IndexedDB' : 'Local JSON'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--text3)] px-1">
                        <span>Browser Storage Guarantee</span>
                        <span className="font-semibold text-[var(--text2)]">
                          Persistent: {storagePersisted === true ? 'yes' : 'no'}
                        </span>
                      </div>

                      <div className="pt-2 border-t border-[var(--border)]/60 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] px-1">
                          <span className="text-[var(--text3)]">
                            Stored book files (folio_books_storage_v1)
                          </span>
                          <span className="font-mono font-semibold text-[var(--text2)] tabular-nums">
                            {formatByteSize(storedFilesMetrics.totalBytes)} ({storedFilesMetrics.count}{' '}
                            {storedFilesMetrics.count === 1 ? 'file' : 'files'})
                          </span>
                        </div>

                        {isConfirmingClearStoredFiles ? (
                          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2.5">
                            <p className="text-xs text-[var(--text)] leading-relaxed">
                              Remove all stored book files ({formatByteSize(storedFilesMetrics.totalBytes)})?{' '}
                              <strong className="text-rose-400">This cannot be undone.</strong> Your
                              library entries, highlights, quotes, notes, and covers will not be affected.
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleClearStoredBookFiles}
                                disabled={isClearingStoredFiles}
                                className="m3-press flex-1 h-9 px-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                              >
                                {isClearingStoredFiles ? 'Removing…' : 'Confirm Remove'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsConfirmingClearStoredFiles(false)}
                                disabled={isClearingStoredFiles}
                                className="m3-press h-9 px-4 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setIsConfirmingClearStoredFiles(true)}
                            disabled={storedFilesMetrics.count === 0 && storedFilesMetrics.totalBytes === 0}
                            className="m3-press w-full h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-rose-500/15 hover:text-rose-400 text-[var(--text2)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove stored book files</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </SettingsCard>

                  <SettingsCard caption="Library Health Check (Read-Only)">
                    <div className="p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleRunHealthCheck}
                          disabled={isRunningHealthCheck}
                          className="m3-press flex-1 h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[var(--amber)]" />
                          <span>{isRunningHealthCheck ? 'Checking…' : 'Library Health Check'}</span>
                        </button>
                        {healthReport && (
                          <button
                            type="button"
                            onClick={handleCopyHealthReport}
                            className="m3-press h-9 px-3.5 rounded-full bg-[var(--amber)]/15 hover:bg-[var(--amber)]/25 text-[var(--amber)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy report</span>
                          </button>
                        )}
                      </div>
                      {healthReport && (
                        <pre className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)] text-[11px] leading-relaxed font-mono text-[var(--text2)] whitespace-pre-wrap break-words max-h-64 overflow-y-auto select-all">
                          {healthReport.text}
                        </pre>
                      )}
                    </div>
                  </SettingsCard>

                  <SettingsCard caption="Cover Compression Engine">
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-semibold text-[var(--text)] flex items-center gap-2">
                          <Zap className="w-4 h-4 text-[var(--amber)]" />
                          Single-Digit KB Thumbnails
                        </span>
                        <span className="text-[11px] text-emerald-500 font-mono font-bold">
                          ~{avgCoverKb} KB avg
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-[var(--amber)] tabular-nums">
                            {booksWithCovers.length}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Covers Stored</span>
                        </div>
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-sky-500 tabular-nums">
                            {coverKbTotal} KB
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Total Size</span>
                        </div>
                        <div className="p-2.5 bg-[var(--bg)] rounded-2xl">
                          <span className="block font-bold text-sm text-emerald-500 tabular-nums">
                            {booksMissingCovers.length}
                          </span>
                          <span className="text-[11px] text-[var(--text3)]">Missing</span>
                        </div>
                      </div>

                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleFetchMissingCovers(true)}
                          disabled={isFetchingCovers || isCompressingCovers}
                          className="m3-press w-full h-10 px-4 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-bold rounded-full text-xs flex items-center justify-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          {isFetchingCovers ? (
                            <>
                              <M3ExpressiveLoader size="sm" />
                              <span className="truncate">
                                Verifying ({compressionProgress.current}/{compressionProgress.total}):{' '}
                                {fetchStatusTitle || 'In progress...'}
                              </span>
                            </>
                          ) : (
                            <>
                              <BookOpen className="w-4 h-4" />
                              <span>
                                Verify &amp; Fetch High-Res Covers (
                                {booksMissingCovers.length > 0
                                  ? `${booksMissingCovers.length} missing`
                                  : 'All Books'}
                                )
                              </span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleCompressAllCovers}
                          disabled={isCompressingCovers || isFetchingCovers}
                          className="m3-press w-full h-10 px-4 bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] font-semibold rounded-full text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {isCompressingCovers ? (
                            <>
                              <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                              <span>
                                Re-Compressing ({compressionProgress.current}/{compressionProgress.total})...
                              </span>
                            </>
                          ) : (
                            <>
                              <Zap className="w-4 h-4 text-[var(--amber)]" />
                              <span>Batch Optimize All Stored Covers</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </SettingsCard>

                  <SettingsCard caption="Privacy Architecture">
                    <div className="p-4 flex items-start gap-3">
                      <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[13.5px] font-semibold text-[var(--text)]">
                          Private &amp; Local-First Storage
                        </p>
                        <p className="text-xs text-[var(--text3)] mt-1 leading-relaxed">
                          All books, reading notes, progress, and quotes are persisted locally inside your browser&apos;s storage engine. Cloud sync only runs when you explicitly connect a provider.
                        </p>
                      </div>
                    </div>
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: ABOUT APP */}
              {currentScreen === 'about' && (
                <>
                  <SettingsCard>
                    <div className="p-6 text-center space-y-2.5">
                      <div className="flex justify-center">
                        <PushtakLogo variant="tile" className="w-16 h-16" />
                      </div>
                      <div>
                        <h3 className="font-serif-title font-bold text-xl text-[var(--text)]">
                          <PushtakBrandWordmark />
                        </h3>
                        <p className="text-xs text-[var(--text3)] font-mono mt-0.5">
                          Version 1.2.0 (Build 2026.10)
                        </p>
                      </div>
                      <p className="text-xs text-[var(--text2)] leading-relaxed max-w-md mx-auto">
                        Offline-first book collection manager, reading progress tracker, quote vault, and vocabulary studio.
                      </p>
                    </div>
                  </SettingsCard>

                  <SettingsCard caption="Technical Details">
                    <CardRow
                      title="Architecture"
                      control={<span className="text-xs font-medium text-[var(--text2)]">Local-First React SPA</span>}
                    />
                    <CardRow
                      title="Storage Engine"
                      control={<span className="text-xs font-medium text-[var(--text2)]">LocalStorage &amp; IndexedDB</span>}
                    />
                    <CardRow
                      title="Active Theme & Logo"
                      control={
                        <span className="text-xs font-medium text-[var(--text2)]">
                          {activePalette.name} · {activeLogo.name}
                        </span>
                      }
                    />
                  </SettingsCard>
                </>
              )}

              {/* SUBSCREEN: EXPORT AND SHARE */}
              {currentScreen === 'export_share' && (
                <SettingsCard caption="Portable Markdown, ZIP & JSON Exchange">
                  <div className="p-4">
                    <Suspense
                      fallback={
                        <div className="py-8 text-center text-xs text-[var(--text3)]">
                          Loading export &amp; share tools…
                        </div>
                      }
                    >
                      <ExchangePanel
                        books={books}
                        shelves={shelves}
                        scope={{ kind: 'all' }}
                        onCommitImport={onCommitExchangeImport}
                        showToast={showToast}
                      />
                    </Suspense>
                  </div>
                </SettingsCard>
              )}

              {/* SUBSCREEN: DUPLICATES */}
              {currentScreen === 'duplicates' && (
                <DuplicateBooksPanel
                  books={books}
                  shelves={shelves}
                  onMergeDuplicates={onMergeDuplicates}
                  showToast={showToast}
                />
              )}

              {/* SUBSCREEN: DIAGNOSTICS */}
              {currentScreen === 'diagnostics' && <DiagnosticsPanel showToast={showToast} />}

              {/* SUBSCREEN: UPDATES */}
              {currentScreen === 'updates' && (
                <UpdatesPanel
                  snapshot={updateSnapshot}
                  isChecking={isCheckingUpdates}
                  statusMessage={updateStatusMessage}
                  onCheckNow={() => onCheckUpdatesNow?.()}
                  showToast={showToast}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
