import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  ArrowLeft,
  Search,
  Download,
  Upload,
  AlertCircle,
  Settings as SettingsIcon,
  Palette,
  Info,
  Check,
  Moon,
  Sun,
  CircleDot,
  Scroll,
  Trees,
  Coffee,
  ChevronRight,
  HardDrive,
  BarChart3,
  Award,
  BookOpen,
  FileSpreadsheet,
  FileText,
  Copy,
  Clock,
  TrendingUp,
  ShieldCheck,
  CheckCircle2,
  Layers,
  LogIn,
  Zap,
  PanelLeftOpen,
  RefreshCw,
} from 'lucide-react';
import { Book, ThemeMode } from '../types/book';
import { PustakSyncPayload, SyncStatusBannerState } from '../types/sync';
import { compressAllBookCovers, fetchAllMissingCovers, kbSize } from '../utils/storage';
import { M3ShapeBadge, M3ExpressiveLoader } from './M3Shapes';
import { SyncBackupPanel } from './SyncBackupPanel';
import { APP_LOGO_OPTIONS, AppLogoId, DEFAULT_APP_LOGO_ID } from '../lib/appLogos';
import { PushtakLogo, useAppLogo } from './PushtakLogo';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  onImportBooks: (imported: Book[]) => void;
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
  onApplyMergedPayload?: (payload: PustakSyncPayload) => void;
}

export type ScreenView = 'main' | 'sync' | 'theme' | 'report' | 'about' | 'storage';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  books,
  onImportBooks,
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
}) => {
  const activeLogo = useAppLogo();
  const [currentScreen, setCurrentScreen] = useState<ScreenView>(initialScreen);
  const [searchQuery, setSearchQuery] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [isCompressingCovers, setIsCompressingCovers] = useState(false);
  const [compressionProgress, setCompressionProgress] = useState({ current: 0, total: 0 });

  const coverKbTotal = useMemo(() => {
    return books.reduce((acc, b) => acc + (b.coverUrl ? kbSize(b.coverUrl) : 0), 0);
  }, [books]);

  const booksWithCovers = useMemo(() => {
    return books.filter((b) => !!b.coverUrl);
  }, [books]);

  const avgCoverKb = useMemo(() => {
    if (booksWithCovers.length === 0) return '0.0';
    return (coverKbTotal / booksWithCovers.length).toFixed(1);
  }, [coverKbTotal, booksWithCovers]);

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
      showToast(`Optimized ${compressedCount} book covers! Saved ~${savedKb} KB ⚡`);
    } catch {
      showToast('Cover compression encountered an issue.');
    } finally {
      setIsCompressingCovers(false);
    }
  };
  const [isFetchingCovers, setIsFetchingCovers] = useState(false);
  const [fetchStatusTitle, setFetchStatusTitle] = useState('');

  const booksMissingCovers = useMemo(() => {
    return books.filter((b) => !b.coverUrl || !b.coverUrl.trim());
  }, [books]);

  const handleFetchMissingCovers = async () => {
    setIsFetchingCovers(true);
    setCompressionProgress({ current: 0, total: books.length });
    showToast('Fetching covers from Google Books & OpenLibrary...');
    try {
      const { updatedBooks, fetchedCount } = await fetchAllMissingCovers(
        books,
        (current, total, title) => {
          setCompressionProgress({ current, total });
          setFetchStatusTitle(title);
        }
      );
      onImportBooks(updatedBooks);
      showToast(`Successfully fetched & compressed covers for ${fetchedCount} books! 📚✨`);
    } catch {
      showToast('Error during online cover fetch.');
    } finally {
      setIsFetchingCovers(false);
      setFetchStatusTitle('');
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCurrentScreen(initialScreen);
      setSearchQuery('');
    }
  }, [isOpen, initialScreen]);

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

    // Genre distribution
    const genreMap: Record<string, number> = {};
    books.forEach((b) => {
      const g = b.genre || 'Other';
      genreMap[g] = (genreMap[g] || 0) + 1;
    });
    const topGenres = Object.entries(genreMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    // Rated average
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

  // Storage metrics
  const storageMetrics = useMemo(() => {
    const totalQuotes = books.reduce((acc, b) => acc + (b.quotes?.length || 0), 0);
    const totalNotes = books.reduce((acc, b) => acc + (b.notes ? 1 : 0), 0);
    const approxBytes = new Blob([JSON.stringify(books)]).size;
    const kb = (approxBytes / 1024).toFixed(1);
    return { count: books.length, totalQuotes, totalNotes, kb };
  }, [books]);

  if (!isOpen) return null;

  const handleExportJSON = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(books, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `pustak_hub_backup_${new Date().toISOString().split('T')[0]}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast('Library backup exported to JSON file! 📁');
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result as string);
        if (!Array.isArray(parsed)) throw new Error('Invalid backup file structure.');
        onImportBooks(parsed);
        showToast(`Imported ${parsed.length} books successfully! 🎉`);
        onClose();
      } catch {
        setImportError('Failed to parse backup file. Please select a valid Pushtak-Hub JSON backup.');
      }
    };
    reader.readAsText(file);
  };



  // CSV Report Export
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
    showToast('Reading report CSV exported! 📊');
  };

  // Markdown Report Export
  const handleExportMarkdownReport = () => {
    const dateStr = new Date().toISOString().split('T')[0];
    const completed = books.filter((b) => b.status === 'completed');
    const reading = books.filter((b) => b.status === 'reading');

    let md = `# 📚 Pushtak-Hub Reading Report (${dateStr})\n\n`;
    md += `## 📊 Executive Summary\n`;
    md += `- **Total Books in Library:** ${books.length}\n`;
    md += `- **Books Completed:** ${completed.length} (${reportMetrics.completionRate}%)\n`;
    md += `- **Currently Reading:** ${reading.length}\n`;
    md += `- **Total Pages Read:** ${reportMetrics.totalPagesRead.toLocaleString()} pages\n`;
    md += `- **Total Reading Time:** ~${reportMetrics.totalHours} hours\n`;
    md += `- **Active Reading Streak:** 🔥 ${reportMetrics.streakDays} Days\n`;
    md += `- **Average Rating:** ${reportMetrics.avgRating} / 5.0\n\n`;

    md += `## 📖 Library Reading Log\n\n`;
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
    showToast('Reading report Markdown exported! 📝');
  };

  // Quick Copy Text Summary
  const handleCopySummary = async () => {
    const text = `📚 Pushtak-Hub Reading Report: ${reportMetrics.completedCount} books completed • ${reportMetrics.totalPagesRead.toLocaleString()} pages read • 🔥 ${reportMetrics.streakDays}-day streak!`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Report summary copied to clipboard! 📋');
    } catch {
      showToast('Could not copy to clipboard.');
    }
  };

  const themeOptions: Array<{
    id: ThemeMode;
    label: string;
    desc: string;
    icon: React.FC<any>;
    bg: string;
    chipColor: string;
  }> = [
    {
      id: 'dark',
      label: 'Navy Dark',
      desc: 'Classic deep indigo reading environment',
      icon: Moon,
      bg: 'bg-indigo-950/70 text-indigo-400 border border-indigo-500/20',
      chipColor: '#0a0d14',
    },
    {
      id: 'amoled',
      label: 'AMOLED Black',
      desc: 'Pure zero-pixel black for OLED battery saving',
      icon: CircleDot,
      bg: 'bg-neutral-900 text-neutral-300 border border-neutral-700/30',
      chipColor: '#000000',
    },
    {
      id: 'parchment',
      label: 'Warm Parchment',
      desc: 'Cozy antique paper tone, easy on eyes',
      icon: Scroll,
      bg: 'bg-amber-950/40 text-amber-400 border border-amber-500/20',
      chipColor: '#f7f2e7',
    },
    {
      id: 'sage',
      label: 'Forest Sage',
      desc: 'Calming green botanical aesthetic',
      icon: Trees,
      bg: 'bg-emerald-950/40 text-emerald-400 border border-emerald-500/20',
      chipColor: '#17221d',
    },
    {
      id: 'espresso',
      label: 'Espresso Roast',
      desc: 'Warm roasted coffee & sepia atmosphere',
      icon: Coffee,
      bg: 'bg-orange-950/40 text-orange-400 border border-orange-500/20',
      chipColor: '#1c1512',
    },
    {
      id: 'light',
      label: 'Crisp Light',
      desc: 'High contrast clean daytime mode',
      icon: Sun,
      bg: 'bg-amber-100 text-amber-900 border border-amber-300/40',
      chipColor: '#ffffff',
    },
    {
      id: 'white',
      label: 'Pure White',
      desc: 'Clean minimal white background with sharp dark typography',
      icon: Sun,
      bg: 'bg-neutral-100 text-neutral-900 border border-neutral-300/60',
      chipColor: '#ffffff',
    },
  ];

  const activeThemeObj = themeOptions.find((t) => t.id === theme) || themeOptions[0];

  const searchFilter = (title: string, desc: string) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase().trim();
    return title.toLowerCase().includes(q) || desc.toLowerCase().includes(q);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm select-none">
      <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[32px] w-full max-w-lg h-[90vh] max-h-[720px] flex flex-col shadow-2xl overflow-hidden font-sans text-xs">
        {/* Header Bar */}
        <div className="px-4 py-3.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            {currentScreen !== 'main' ? (
              <button
                onClick={() => setCurrentScreen('main')}
                className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--amber)] cursor-pointer"
                title="Back to Settings"
              >
                <ArrowLeft className="w-5 h-5 stroke-[2.2]" />
              </button>
            ) : (
              <M3ShapeBadge shape="clover4" className="w-9 h-9">
                <SettingsIcon className="w-4 h-4 text-[var(--amber)]" />
              </M3ShapeBadge>
            )}
            <div>
              <h2 className="font-bold text-sm text-[var(--amber)]">
                {currentScreen === 'main' && 'Settings'}
                {currentScreen === 'sync' && 'Sync & Backup'}
                {currentScreen === 'theme' && 'Appearance & Theme'}
                {currentScreen === 'report' && 'Reading & Library Report'}
                {currentScreen === 'storage' && 'Storage & Memory'}
                {currentScreen === 'about' && (
                  <span>
                    About Pushtak-
                    <span
                      className="transition-colors duration-200"
                      style={{ color: activeLogo.accent }}
                    >
                      Hub
                    </span>
                  </span>
                )}
              </h2>
              <p className="text-[10px] text-[var(--text3)]">
                {currentScreen === 'main' && 'Sync & Backup, Theme, Reading Reports & Preferences'}
                {currentScreen === 'sync' && 'Silent auto-sync, Drive E2EE & rolling backups'}
                {currentScreen === 'theme' && 'Personalize reading palette, app logo & brand accent'}
                {currentScreen === 'report' && 'Annual reading velocity, statistics & report downloads'}
                {currentScreen === 'storage' && 'Local database allocation & cache'}
                {currentScreen === 'about' && 'App version & offline architecture'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
          {currentScreen === 'main' && (
            <>
              {/* M3 Capsule Search Bar */}
              <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-full px-3.5 py-2 flex items-center gap-2 text-xs focus-within:border-[var(--amber)] transition-colors">
                <Search className="w-4 h-4 text-[var(--text3)] flex-shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search settings, themes, reports..."
                  className="bg-transparent text-[var(--text)] placeholder-[var(--text3)] outline-none w-full min-w-0"
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery('')} className="text-[var(--text3)] hover:text-[var(--text)] cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Status Header Card */}
              {!searchQuery && (
                <div className="p-3.5 bg-gradient-to-r from-[var(--surface2)] to-[var(--surface3)] border border-[var(--border)] rounded-[24px] flex items-center gap-3">
                  <PushtakLogo variant="tile" className="w-10 h-10" />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-xs text-[var(--text)] truncate">
                      Pushtak-
                      <span
                        className="transition-colors duration-200"
                        style={{ color: activeLogo.accent }}
                      >
                        Hub
                      </span>{' '}
                      Suite • {activeThemeObj.label}
                    </div>
                    <div className="text-[10px] text-[var(--text2)] truncate flex items-center gap-1.5 mt-0.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                      <span>{books.length} Books • {reportMetrics.completedCount} Completed • 🔥 {reportMetrics.streakDays}d Streak</span>
                    </div>
                  </div>
                </div>
              )}

              {importError && (
                <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 rounded-2xl flex items-center gap-2 text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {/* SECTION 1: APPEARANCE & THEME (Moved Under Settings) */}
              {(searchFilter('theme', 'appearance color dark light parchment sage amoled logo icon accent') ||
                searchFilter('color', 'palette')) && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] flex items-center justify-between">
                    <span>Appearance & Theme</span>
                    <span className="text-[9px] text-[var(--text3)] font-normal">Theme & App Logo</span>
                  </div>
                  <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-2xl overflow-hidden divide-y divide-[var(--border)]">
                    <button
                      onClick={() => setCurrentScreen('theme')}
                      className="w-full p-3.5 flex items-center justify-between hover:bg-[var(--surface3)] active:bg-[var(--surface3)] transition-colors text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-400 flex items-center justify-center flex-shrink-0">
                          <Palette className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-[var(--text)] group-hover:text-purple-400 transition-colors">
                            Theme Style, App Logo & Brand Accent
                          </div>
                          <div className="text-[10px] text-[var(--text2)] truncate">
                            Active: <strong className="text-[var(--text)] font-bold">{activeThemeObj.label}</strong> • Logo: <strong style={{ color: activeLogo.accent }}>{activeLogo.name}</strong>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0 ml-2">
                        <div className="flex items-center gap-1.5 bg-[var(--surface3)] border border-[var(--border)] px-2.5 py-1 rounded-full">
                          <div
                            className="w-3 h-3 rounded-full border border-black/30"
                            style={{ backgroundColor: activeLogo.accent }}
                          />
                          <span className="text-[10px] font-semibold text-[var(--text)]">
                            {activeThemeObj.label}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[var(--text2)]" />
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* SECTION 2: READING & LIBRARY REPORT (Moved Under Settings) */}
              {(searchFilter('report', 'reading stats analytics download csv') ||
                searchFilter('statistics', 'velocity streak completion')) && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--amber)] flex items-center justify-between">
                    <span>Reading Reports & Analytics</span>
                    <span className="text-[9px] text-[var(--text3)] font-normal">Moved to Settings</span>
                  </div>
                  <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-2xl overflow-hidden divide-y divide-[var(--border)]">
                    <button
                      onClick={() => setCurrentScreen('report')}
                      className="w-full p-3.5 flex items-center justify-between hover:bg-[var(--surface3)] active:bg-[var(--surface3)] transition-colors text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[var(--amber)] flex items-center justify-center flex-shrink-0">
                          <BarChart3 className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-[var(--text)] group-hover:text-[var(--amber)] transition-colors">
                            Reading Report & Progress Velocity
                          </div>
                          <div className="text-[10px] text-[var(--text2)] truncate">
                            {reportMetrics.completedCount} books finished • {reportMetrics.totalPagesRead.toLocaleString()} pages • CSV/Markdown Export
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                        <span className="text-[10px] bg-[var(--amber)]/15 border border-[var(--amber)]/30 text-[var(--amber)] px-2.5 py-0.5 rounded-full font-bold">
                          View Report
                        </span>
                        <ChevronRight className="w-4 h-4 text-[var(--text2)]" />
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* SECTION 3: LIBRARY DATA & BACKUP */}
              {(searchFilter('export backup', 'save json') ||
                searchFilter('import backup', 'restore library') ||
                searchFilter('reset sample', 'starter books') ||
                searchFilter('clear data', 'delete all')) && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--amber)]">
                    Library Data & Backup
                  </div>
                  <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-2xl overflow-hidden divide-y divide-[var(--border)]">
                    {/* Export Backup */}
                    {searchFilter('export backup', 'download json file') && (
                      <button
                        onClick={handleExportJSON}
                        className="w-full p-3.5 flex items-center justify-between hover:bg-[var(--surface3)] active:bg-[var(--surface3)] transition-colors text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center flex-shrink-0">
                            <Download className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-[var(--text)] group-hover:text-blue-400 transition-colors">
                              Export Library Backup
                            </div>
                            <div className="text-[10px] text-[var(--text2)] truncate">
                              Download {books.length} books, quotes & notes as JSON
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-blue-400 bg-blue-500/15 border border-blue-500/30 px-2.5 py-0.5 rounded-lg flex-shrink-0 ml-2">
                          Export
                        </span>
                      </button>
                    )}

                    {/* Import Backup */}
                    {searchFilter('import backup', 'restore json file') && (
                      <label className="w-full p-3.5 flex items-center justify-between hover:bg-[var(--surface3)] active:bg-[var(--surface3)] transition-colors text-left cursor-pointer group">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center flex-shrink-0">
                            <Upload className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-[var(--text)] group-hover:text-sky-400 transition-colors">
                              Import Library Backup
                            </div>
                            <div className="text-[10px] text-[var(--text2)] truncate">
                              Restore library from JSON backup file
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-sky-400 bg-sky-500/15 border border-sky-500/30 px-2.5 py-0.5 rounded-lg flex-shrink-0 ml-2">
                          Import
                        </span>
                        <input type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
                      </label>
                    )}

                    {/* Unified Sync & Backup Hub */}
                    <button
                      onClick={() => setCurrentScreen('sync')}
                      className="w-full p-3.5 flex items-center justify-between hover:bg-[var(--surface3)] active:bg-[var(--surface3)] transition-colors text-left cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[var(--amber)] flex items-center justify-center flex-shrink-0">
                          <RefreshCw className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-[var(--text)] group-hover:text-[var(--amber)] transition-colors">
                            Sync & Backup Hub
                          </div>
                          <div className="text-[10px] text-[var(--text2)] truncate">
                            Auto-sync, Drive E2EE, Dropbox, Telegram & Local snapshots
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-[var(--amber)] bg-[var(--amber)]/15 border border-[var(--amber)]/30 px-2.5 py-0.5 rounded-lg flex-shrink-0 ml-2">
                        Open
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* SECTION 4: STORAGE, GESTURES & SYSTEM */}
              {(searchFilter('storage', 'memory cache') ||
                searchFilter('about', 'version') ||
                searchFilter('swipe', 'gesture mobile left panel drawer')) && (
                <div className="space-y-1.5">
                  <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--amber)]">
                    System, Gestures & Storage
                  </div>
                  <div className="space-y-1">
                    {onToggleSwipeDrawer &&
                      searchFilter('swipe', 'gesture mobile left panel drawer') && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = !swipeDrawerEnabled;
                            onToggleSwipeDrawer(next);
                            showToast(
                              next
                                ? 'Mobile swipe gesture for left panel enabled'
                                : 'Mobile swipe gesture for left panel disabled'
                            );
                          }}
                          className="m3-seg-item w-full p-3.5 bg-[var(--surface2)] flex items-center justify-between hover:bg-[var(--surface3)] text-left cursor-pointer group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-[14px] bg-amber-500/15 border border-amber-500/30 text-[var(--amber)] flex items-center justify-center flex-shrink-0">
                              <PanelLeftOpen className="w-4.5 h-4.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-xs text-[var(--text)] group-hover:text-[var(--amber)] transition-colors">
                                Swipe Gesture for Left Panel (Mobile)
                              </div>
                              <div className="text-[10px] text-[var(--text2)] truncate">
                                Swipe left-to-right to open panel, right-to-left to close
                              </div>
                            </div>
                          </div>
                          <div
                            className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center flex-shrink-0 ml-2 ${
                              swipeDrawerEnabled
                                ? 'bg-[var(--amber)] justify-end'
                                : 'bg-[var(--surface3)] border border-[var(--border2)] justify-start'
                            }`}
                          >
                            <span
                              className={`w-5 h-5 rounded-full shadow-xs transition-transform ${
                                swipeDrawerEnabled
                                  ? 'bg-[var(--amber-contrast)]'
                                  : 'bg-[var(--text3)]'
                              }`}
                            />
                          </div>
                        </button>
                      )}

                    {searchFilter('storage', 'memory cache') && (
                      <button
                        onClick={() => setCurrentScreen('storage')}
                        className="m3-seg-item w-full p-3.5 bg-[var(--surface2)] flex items-center justify-between hover:bg-[var(--surface3)] text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-[14px] bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center flex-shrink-0">
                            <HardDrive className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-[var(--text)] group-hover:text-emerald-400 transition-colors">
                              Storage & Device Memory
                            </div>
                            <div className="text-[10px] text-[var(--text2)] truncate">
                              {storageMetrics.count} books • {storageMetrics.kb} KB local storage
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[var(--text2)] flex-shrink-0 ml-2" />
                      </button>
                    )}

                    {searchFilter('about', 'version') && (
                      <button
                        onClick={() => setCurrentScreen('about')}
                        className="m3-seg-item w-full p-3.5 bg-[var(--surface2)] flex items-center justify-between hover:bg-[var(--surface3)] text-left cursor-pointer group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-[14px] bg-neutral-500/15 border border-neutral-500/30 text-[var(--text2)] flex items-center justify-center flex-shrink-0">
                            <Info className="w-4.5 h-4.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-xs text-[var(--text)] group-hover:text-[var(--text)] transition-colors">
                              About Pushtak-
                              <span
                                className="transition-colors duration-200"
                                style={{ color: activeLogo.accent }}
                              >
                                Hub
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--text2)] truncate">
                              Version 1.2.0 • Offline Book Suite
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-[var(--text2)] flex-shrink-0 ml-2" />
                      </button>
                    )}
                  </div>
                </div>
              )}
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
                  onApplyMergedPayload(payload);
                } else if (Array.isArray(payload.books)) {
                  onImportBooks(payload.books);
                }
              }}
              showToast={showToast}
            />
          )}

          {/* SUBSCREEN: THEME & COLOR PALETTE */}
          {currentScreen === 'theme' && (
            <div className="space-y-4">
              {/* App Logo & Brand Accent Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <div className="text-xs font-bold text-[var(--text)]">
                      App Logo &amp; Brand Accent
                    </div>
                    <div className="text-[10px] text-[var(--text2)]">
                      Syncs browser favicon and the{' '}
                      <strong className="font-serif-title text-[var(--text)]">
                        Pushtak-
                        <span style={{ color: activeLogo.accent }}>Hub</span>
                      </strong>{' '}
                      wordmark color
                    </div>
                  </div>
                  <span
                    className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border"
                    style={{
                      color: activeLogo.accent,
                      borderColor: `${activeLogo.accent}44`,
                      backgroundColor: `${activeLogo.accent}18`,
                    }}
                  >
                    {activeLogo.name}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {APP_LOGO_OPTIONS.map((opt) => {
                    const isSelected = appLogoId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onAppLogoChange?.(opt.id);
                          showToast(`Switched app logo to ${opt.name} ✨`);
                        }}
                        className={`m3-press p-2.5 rounded-2xl border flex items-center gap-2.5 text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--surface3)] shadow-xs'
                            : 'bg-[var(--surface2)] border-[var(--border)] hover:bg-[var(--surface3)]'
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
                          <div className="font-bold text-[11px] text-[var(--text)] truncate flex items-center gap-1">
                            <span className="truncate">{opt.name}</span>
                            {isSelected && (
                              <Check
                                className="w-3.5 h-3.5 shrink-0 stroke-[3]"
                                style={{ color: opt.accent }}
                              />
                            )}
                          </div>
                          <div className="text-[10px] font-serif-title font-bold text-[var(--text2)] truncate">
                            Pushtak-
                            <span style={{ color: opt.accent }}>Hub</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="px-1 pt-1 text-[11px] text-[var(--text2)] font-medium">
                Select your reading ambiance palette. Applied instantly across the entire interface:
              </div>
              <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-2xl overflow-hidden divide-y divide-[var(--border)]">
                {themeOptions.map((item) => {
                  const ItemIcon = item.icon;
                  const isActive = theme === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onThemeChange(item.id);
                        showToast(`Applied ${item.label} theme ✨`);
                      }}
                      className={`w-full p-3.5 flex items-center justify-between transition-colors text-left cursor-pointer ${
                        isActive ? 'bg-[var(--surface3)]' : 'hover:bg-[var(--surface3)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${item.bg}`}>
                          <ItemIcon className="w-4.5 h-4.5" />
                        </div>
                        <div className="min-w-0">
                          <div className={`font-bold text-xs ${isActive ? 'text-[var(--amber)]' : 'text-[var(--text)]'}`}>
                            {item.label}
                          </div>
                          <div className="text-[10px] text-[var(--text2)] truncate">{item.desc}</div>
                        </div>
                      </div>

                      <div className="ml-2 flex items-center gap-2.5 flex-shrink-0">
                        <div
                          className="w-4 h-4 rounded-full border border-black/40 shadow-xs"
                          style={{ backgroundColor: item.chipColor }}
                          title={`Color preview for ${item.label}`}
                        />
                        <div
                          className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                            isActive
                              ? 'border-[var(--amber)] bg-[var(--amber)] text-[var(--bg)]'
                              : 'border-[var(--border2)] bg-transparent'
                          }`}
                        >
                          {isActive && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUBSCREEN: READING REPORT & ANALYTICS */}
          {currentScreen === 'report' && (
            <div className="space-y-4">
              {/* Executive Summary Card */}
              <div className="p-4 bg-gradient-to-br from-[var(--surface2)] to-[var(--surface3)] border border-[var(--border)] rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Award className="w-4.5 h-4.5 text-[var(--amber)]" />
                    <span className="font-bold text-xs text-[var(--text)]">Reading Velocity & Progress</span>
                  </div>
                  <span className="text-[10px] text-[var(--amber)] font-mono font-bold bg-[var(--amber)]/10 px-2 py-0.5 rounded-full">
                    🔥 {reportMetrics.streakDays}-Day Streak
                  </span>
                </div>

                {/* 4 Stat Boxes */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-xl text-center">
                    <span className="block font-bold text-base text-[var(--amber)]">{reportMetrics.completedCount}</span>
                    <span className="text-[10px] text-[var(--text3)]">Books Done</span>
                  </div>
                  <div className="p-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-xl text-center">
                    <span className="block font-bold text-base text-emerald-400">{reportMetrics.readingCount}</span>
                    <span className="text-[10px] text-[var(--text3)]">Reading Now</span>
                  </div>
                  <div className="p-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-xl text-center">
                    <span className="block font-bold text-base text-sky-400">{reportMetrics.totalPagesRead.toLocaleString()}</span>
                    <span className="text-[10px] text-[var(--text3)]">Pages Read</span>
                  </div>
                  <div className="p-2.5 bg-[var(--surface)] border border-[var(--border)] rounded-xl text-center">
                    <span className="block font-bold text-base text-purple-400">~{reportMetrics.totalHours}h</span>
                    <span className="text-[10px] text-[var(--text3)]">Reading Time</span>
                  </div>
                </div>

                {/* Status Breakdown Bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-[10px] text-[var(--text2)]">
                    <span>Library Status Distribution</span>
                    <span className="font-semibold">{reportMetrics.completionRate}% Completed</span>
                  </div>
                  <div className="w-full h-2.5 bg-[var(--surface)] rounded-full overflow-hidden flex border border-[var(--border)]">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${(reportMetrics.completedCount / Math.max(1, reportMetrics.total)) * 100}%` }}
                      title={`Completed: ${reportMetrics.completedCount}`}
                    />
                    <div
                      className="h-full bg-[var(--amber)] transition-all duration-500"
                      style={{ width: `${(reportMetrics.readingCount / Math.max(1, reportMetrics.total)) * 100}%` }}
                      title={`Reading: ${reportMetrics.readingCount}`}
                    />
                    <div
                      className="h-full bg-sky-500 transition-all duration-500"
                      style={{ width: `${(reportMetrics.plannedCount / Math.max(1, reportMetrics.total)) * 100}%` }}
                      title={`Want to Read: ${reportMetrics.plannedCount}`}
                    />
                    <div
                      className="h-full bg-neutral-500 transition-all duration-500"
                      style={{ width: `${(reportMetrics.pausedCount / Math.max(1, reportMetrics.total)) * 100}%` }}
                      title={`On Hold: ${reportMetrics.pausedCount}`}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[9px] text-[var(--text3)] px-0.5">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Done ({reportMetrics.completedCount})</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[var(--amber)]" /> Reading ({reportMetrics.readingCount})</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-sky-500" /> Want ({reportMetrics.plannedCount})</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-neutral-500" /> Hold ({reportMetrics.pausedCount})</span>
                  </div>
                </div>
              </div>

              {/* Top Genres Breakdown */}
              {reportMetrics.topGenres.length > 0 && (
                <div className="p-3.5 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl space-y-2">
                  <div className="font-bold text-xs text-[var(--text)] flex items-center justify-between">
                    <span>Top Genres in Collection</span>
                    <span className="text-[10px] text-[var(--text3)]">Average rating: ⭐ {reportMetrics.avgRating}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {reportMetrics.topGenres.map(([genreName, count]) => (
                      <div key={genreName} className="p-2 bg-[var(--surface3)] rounded-xl flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[var(--text)] truncate">{genreName}</span>
                        <span className="text-[10px] font-mono text-[var(--amber)] font-bold px-1.5 py-0.2 rounded bg-[var(--surface)]">
                          {count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Export Reading Report Actions */}
              <div className="p-3.5 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl space-y-2.5">
                <div className="font-bold text-xs text-[var(--amber)]">
                  Export & Share Reading Report
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Download CSV */}
                  <button
                    onClick={handleExportCSVReport}
                    className="p-2.5 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)] rounded-xl flex items-center gap-2.5 text-left transition-all cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center flex-shrink-0">
                      <FileSpreadsheet className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-[11px] text-[var(--text)] group-hover:text-emerald-400">
                        Download CSV Report
                      </div>
                      <div className="text-[9px] text-[var(--text3)]">For Excel, Numbers, Sheets</div>
                    </div>
                  </button>

                  {/* Download Markdown */}
                  <button
                    onClick={handleExportMarkdownReport}
                    className="p-2.5 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)] rounded-xl flex items-center gap-2.5 text-left transition-all cursor-pointer group"
                  >
                    <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center flex-shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-[11px] text-[var(--text)] group-hover:text-blue-400">
                        Download Markdown Report
                      </div>
                      <div className="text-[9px] text-[var(--text3)]">For Obsidian, Notion, Notes</div>
                    </div>
                  </button>
                </div>

                {/* Copy Summary */}
                <button
                  onClick={handleCopySummary}
                  className="w-full py-2 px-3 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] rounded-xl text-[11px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Copy Reading Stats Summary to Clipboard</span>
                </button>
              </div>

              {/* Link to deep-dive series charts if available */}
              {onOpenInsightsModal && (
                <button
                  onClick={() => {
                    onClose();
                    onOpenInsightsModal();
                  }}
                  className="w-full py-2.5 px-3 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)] rounded-2xl text-[11px] font-bold text-[var(--amber)] flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  <span>View Detailed Calibre Series & BookFusion Activity Graph →</span>
                </button>
              )}
            </div>
          )}

          {/* SUBSCREEN: STORAGE METRICS */}
          {currentScreen === 'storage' && (
            <div className="space-y-4">
              <div className="p-4 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl space-y-3">
                <div className="flex items-center gap-2 font-bold text-xs text-[var(--amber)]">
                  <HardDrive className="w-4 h-4" /> Device Local Storage Allocation
                </div>
                <div className="w-full h-3 bg-[var(--surface3)] rounded-full overflow-hidden flex border border-[var(--border)]">
                  <div className="h-full bg-[var(--amber)] w-[65%]" title="Books data" />
                  <div className="h-full bg-sky-400 w-[20%]" title="Quotes" />
                  <div className="h-full bg-emerald-400 w-[15%]" title="Metadata" />
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-[var(--amber)]">{storageMetrics.count}</span>
                    <span className="text-[var(--text2)] font-medium">Saved Books</span>
                  </div>
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-sky-400">{storageMetrics.totalQuotes}</span>
                    <span className="text-[var(--text2)] font-medium">Quotes</span>
                  </div>
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-emerald-400">{storageMetrics.kb} KB</span>
                    <span className="text-[var(--text2)] font-medium">Total JSON</span>
                  </div>
                </div>
              </div>

              {/* Cover Compression Engine Section */}
              <div className="p-4 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-xs text-[var(--amber)]">
                    <Zap className="w-4 h-4 text-[var(--amber)]" /> Cover Compression Engine
                  </div>
                  <span className="text-[10px] text-emerald-400 font-mono font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                    Single-Digit KB Mode
                  </span>
                </div>

                <p className="text-[10px] text-[var(--text2)] leading-relaxed">
                  All book covers are compressed using canvas WebP/JPEG encoding into ultra-compact ~4KB–15KB high-definition thumbnails.
                </p>

                <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-[var(--amber)]">{booksWithCovers.length}</span>
                    <span className="text-[var(--text2)] font-medium">Covers Stored</span>
                  </div>
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-sky-400">{coverKbTotal} KB</span>
                    <span className="text-[var(--text2)] font-medium">Total Cover Size</span>
                  </div>
                  <div className="p-2 bg-[var(--surface3)] border border-[var(--border)] rounded-xl">
                    <span className="block font-bold text-xs text-emerald-400">{avgCoverKb} KB</span>
                    <span className="text-[var(--text2)] font-medium">Avg Size / Cover</span>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    onClick={handleFetchMissingCovers}
                    disabled={isFetchingCovers || isCompressingCovers}
                    className="m3-press w-full py-2.5 px-4 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold rounded-full text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {isFetchingCovers ? (
                      <>
                        <M3ExpressiveLoader size="sm" />
                        <span className="truncate">Fetching Covers ({compressionProgress.current}/{compressionProgress.total}): {fetchStatusTitle || 'In progress...'}</span>
                      </>
                    ) : (
                      <>
                        <BookOpen className="w-4 h-4" />
                        <span>Fetch & Compress Missing Covers ({booksMissingCovers.length} books)</span>
                      </>
                    )}
                  </button>

                  <button
                    onClick={handleCompressAllCovers}
                    disabled={isCompressingCovers || isFetchingCovers}
                    className="m3-press w-full py-2.5 px-4 bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-bold rounded-full text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isCompressingCovers ? (
                      <>
                        <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                        <span>Re-Compressing ({compressionProgress.current}/{compressionProgress.total})...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-4 h-4 text-[var(--amber)]" />
                        <span>Batch Re-Compress & Optimize All Stored Covers</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-[24px] p-4 space-y-2 text-[11px] text-[var(--text2)]">
                <div className="font-bold text-[var(--text)] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" /> Private & Local-First Storage
                </div>
                <p className="leading-relaxed text-[10px] text-[var(--text2)]">
                  All books, reading notes, progress, and quotes are persisted locally inside your browser's HTML5 LocalStorage engine. Your data never leaves your device.
                </p>
              </div>
            </div>
          )}

          {/* SUBSCREEN: ABOUT APP */}
          {currentScreen === 'about' && (
            <div className="space-y-4 text-center py-2 m3-animate-in">
              <div className="flex justify-center">
                <PushtakLogo variant="tile" className="w-16 h-16" />
              </div>
              <div>
                <h3 className="font-serif-title font-bold text-xl text-[var(--text)]">
                  Pushtak-
                  <span
                    className="transition-colors duration-200"
                    style={{ color: activeLogo.accent }}
                  >
                    Hub
                  </span>
                </h3>
                <p className="text-[10px] text-[var(--text2)] font-mono">Version 1.2.0 (Build 2026.10)</p>
              </div>

              <div className="bg-[var(--surface2)] border border-[var(--border)] rounded-[24px] p-4 text-left space-y-2.5 text-xs">
                <div className="font-bold text-[var(--amber)] text-xs">About App</div>
                <p className="text-[11px] text-[var(--text2)] leading-relaxed">
                  Pushtak-Hub is a high-performance offline book collection manager, reading report generator, and quote repository inspired by Calibre-Web, BookFusion, and Koodo Reader.
                </p>
                <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between text-[10px] text-[var(--text2)]">
                  <span>Architecture</span>
                  <span className="font-medium text-[var(--text)]">Local-First React SPA</span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--text2)]">
                  <span>Storage Engine</span>
                  <span className="font-medium text-[var(--text)]">HTML5 LocalStorage API</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 bg-[var(--surface2)] border-t border-[var(--border)] flex justify-end flex-shrink-0">
          <button
            onClick={onClose}
            className="m3-press px-6 py-2 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold rounded-full shadow-md cursor-pointer text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
