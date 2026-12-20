import React, { useState, memo } from 'react';
import {
  BookOpen,
  Clock,
  Bookmark,
  Plus,
  Tag,
  BarChart3,
  BookMarked,
  GraduationCap,
  Trash2,
  Quote as QuoteIcon,
  Users,
  Library,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  PanelLeftClose,
  Home,
  Star,
  RefreshCw,
  Moon,
  Sun,
  Settings,
  Award,
} from 'lucide-react';
import { Book, ReadingGoal, Shelf, ThemeMode } from '../types/book';
import { GLOBAL_GENRES, normalizeGenre } from '../utils/genres';
import { PushtakLogo, PushtakBrandWordmark } from './PushtakLogo';
import type { LibraryViewMode } from './Topbar';
import { preloadWorkspaceTab } from '../utils/preloadChunks';
import { Drawer } from './Drawer';
import { StackedDeckCard } from './StackedDeckCard';
import { buildQuickStatusChips } from '../utils/quickStatus';

interface SidebarProps {
  currentFilter: string;
  onFilterChange: (filter: string) => void;
  counts: Record<string, number>;
  genres: Record<string, number>;
  readingGoal: ReadingGoal;
  seriesList?: { name: string; count: number }[];
  shelves?: Shelf[];
  readingBooks?: Book[];
  favoriteBooks?: Book[];
  onSelectBook?: (book: Book) => void;
  onAddShelf?: (name: string, icon?: string) => void;
  onDeleteShelf?: (id: string) => void;
  onOpenAddModal: () => void;
  onOpenGoalModal: () => void;
  onOpenBookDrop?: () => void;
  onOpenInsights?: () => void;
  onOpenSettings?: (screen?: 'main' | 'sync' | 'theme' | 'report' | 'storage' | 'about') => void;
  onOpenVocab?: () => void;
  onOpenQuotesHub?: () => void;
  quotesCount?: number;
  onOpenCurated?: (shelfId?: string) => void;
  onOpenGenres?: (genre?: string) => void;
  onOpenBin?: () => void;
  onOpenShelvesView?: () => void;
  onOpenHubsView?: () => void;
  onSelectViewMode?: (mode: LibraryViewMode) => void;
  currentViewMode?: LibraryViewMode;
  binCount?: number;
  activePage?: 'library' | 'vocab' | 'quotes' | 'curated' | 'genres' | 'bin';
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  syncStatusLabel?: string;
  isSyncing?: boolean;
  isOpen: boolean;
  onToggleSidebar: () => void;
  onSetOpen?: (open: boolean) => void;
  swipeEnabled?: boolean;
  canSwipe?: boolean;
  pinned?: boolean;
  backgroundRef?: React.RefObject<HTMLElement | null>;
}

const SHELF_ACCENTS = [
  {
    cover: 'from-sky-400 to-blue-600',
    text: 'text-sky-600 dark:text-sky-400',
    badge: 'bg-sky-500/12 text-sky-600 dark:text-sky-300',
  },
  {
    cover: 'from-violet-500 to-indigo-700',
    text: 'text-violet-600 dark:text-violet-400',
    badge: 'bg-violet-500/12 text-violet-600 dark:text-violet-300',
  },
  {
    cover: 'from-fuchsia-500 to-purple-700',
    text: 'text-fuchsia-600 dark:text-fuchsia-400',
    badge: 'bg-fuchsia-500/12 text-fuchsia-600 dark:text-fuchsia-300',
  },
  {
    cover: 'from-emerald-400 to-teal-600',
    text: 'text-emerald-600 dark:text-emerald-400',
    badge: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300',
  },
  {
    cover: 'from-amber-400 to-orange-600',
    text: 'text-amber-600 dark:text-amber-400',
    badge: 'bg-amber-500/12 text-amber-600 dark:text-amber-300',
  },
  {
    cover: 'from-rose-400 to-pink-600',
    text: 'text-rose-600 dark:text-rose-400',
    badge: 'bg-rose-500/12 text-rose-600 dark:text-rose-300',
  },
];

export const Sidebar: React.FC<SidebarProps> = memo(({
  currentFilter,
  onFilterChange,
  counts,
  genres,
  shelves = [],
  readingBooks = [],
  favoriteBooks = [],
  onSelectBook,
  onAddShelf,
  readingGoal,
  onOpenAddModal,
  onOpenGoalModal,
  onOpenInsights,
  onOpenSettings,
  onOpenVocab,
  onOpenQuotesHub,
  quotesCount = 0,
  onOpenCurated,
  onOpenGenres,
  onOpenBin,
  onOpenShelvesView,
  onOpenHubsView,
  onSelectViewMode,
  currentViewMode = 'shelves',
  binCount = 0,
  activePage = 'library',
  theme = 'dark',
  onToggleTheme,
  syncStatusLabel = 'Sync · Google Drive',
  isSyncing = false,
  isOpen,
  onToggleSidebar,
  onSetOpen,
  swipeEnabled = true,
  canSwipe = true,
  pinned = false,
  backgroundRef,
}) => {
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);
  const [isAddingShelf, setIsAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfIcon, setNewShelfIcon] = useState('📚');

  const closeDrawer = () => {
    if (onSetOpen) onSetOpen(false);
    else if (isOpen) onToggleSidebar();
  };

  const navigateAndClose = (action: () => void) => {
    action();
    closeDrawer();
  };

  const completedCount = counts['completed'] || 0;
  const totalBooksCount = counts['all'] || 0;
  const goalPercent = Math.min(100, Math.round((completedCount / Math.max(1, readingGoal.targetBooks)) * 100));

  const populatedGenres = Array.from(
    new Set(Object.keys(genres).map((g) => normalizeGenre(g)))
  )
    .filter((g) => (genres[g] || 0) > 0)
    .sort((a, b) => (genres[b] || 0) - (genres[a] || 0));

  const genreTotalCount = populatedGenres.length > 0 ? populatedGenres.length : GLOBAL_GENRES.length;

  const allShelves = shelves || [];
  const visibleShelves = allShelves.slice(0, 4);

  const isLightTheme = theme === 'light' || theme === 'white' || theme === 'parchment';

  // Ordered identically to the main library switcher: Shelves 1st -> Poster -> List -> Hubs
  const viewModeItems: Array<{
    id: LibraryViewMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'shelves', label: 'Shelves', icon: Library },
    { id: 'grid', label: 'Poster', icon: LayoutGrid },
    { id: 'list', label: 'List', icon: List },
    { id: 'hubs', label: 'Hubs', icon: Users },
  ];

  const handleViewClick = (mode: LibraryViewMode) => {
    if (onSelectViewMode) {
      navigateAndClose(() => onSelectViewMode(mode));
    } else if (mode === 'shelves' && onOpenShelvesView) {
      navigateAndClose(() => onOpenShelvesView());
    } else if (mode === 'hubs' && onOpenHubsView) {
      navigateAndClose(() => onOpenHubsView());
    } else {
      navigateAndClose(() => onFilterChange('all'));
    }
  };

  const handleCreateShelf = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShelfName.trim()) return;
    if (onAddShelf) {
      onAddShelf(newShelfName.trim(), newShelfIcon);
    }
    setNewShelfName('');
    setIsAddingShelf(false);
  };

  const activeWorkspaceLabel =
    activePage === 'quotes'
      ? 'Quotes'
      : activePage === 'vocab'
        ? 'Vocab'
        : activePage === 'curated'
          ? 'Curated'
          : activePage === 'genres'
            ? 'Genres'
            : activePage === 'bin'
              ? 'Trash Bin'
              : currentViewMode === 'shelves'
                ? 'Shelves'
                : currentViewMode === 'list'
                  ? 'List View'
                  : currentViewMode === 'hubs'
                    ? 'Hubs'
                    : 'Library';

  const quickStatusChips = buildQuickStatusChips({
    counts,
    quotesCount,
    genreCount: genreTotalCount,
    activePage,
    currentFilter,
  });

  const handleQuickStatusClick = (id: (typeof quickStatusChips)[number]['id']) => {
    if (id === 'quotes') {
      navigateAndClose(() => (onOpenQuotesHub ? onOpenQuotesHub() : onFilterChange('all')));
    } else if (id === 'genres') {
      navigateAndClose(() => (onOpenGenres ? onOpenGenres() : onFilterChange('all')));
    } else {
      navigateAndClose(() => onFilterChange(id));
    }
  };

  return (
    <>
      <Drawer
        isOpen={isOpen}
        onOpenChange={(next) => {
          if (onSetOpen) onSetOpen(next);
          else if (next !== isOpen) onToggleSidebar();
        }}
        ariaLabel="Library Navigation"
        swipeEnabled={swipeEnabled}
        disabled={!canSwipe}
        pinned={pinned}
        backgroundRef={backgroundRef}
      >
        {/* Single scrollable column so the whole panel fits cleanly on 360x640 or scrolls as one piece (zero nested scrollbars) */}
        <div className="flex flex-col h-full min-h-0 overflow-y-auto overscroll-contain no-scrollbar p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] gap-1.5">
          {/* CARD 1: Compact Brand Header */}
          <div className="shrink-0 rounded-[18px] bg-[var(--surface)] border border-[var(--border)] px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <PushtakLogo variant="tile" className="w-8 h-8 shrink-0" />
              <div className="min-w-0">
                <div className="font-serif-title font-extrabold text-[15.5px] leading-tight text-[var(--text)] truncate">
                  <PushtakBrandWordmark />
                </div>
                <button
                  type="button"
                  onClick={() => navigateAndClose(() => onOpenSettings?.('sync'))}
                  className="text-[11px] text-[var(--text3)] hover:text-[var(--amber)] font-medium truncate block max-w-full text-left transition-colors cursor-pointer leading-tight"
                  title="Open Cloud Sync & Backup"
                >
                  {syncStatusLabel}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {onOpenInsights && (
                <button
                  type="button"
                  onClick={() => navigateAndClose(() => onOpenInsights())}
                  title="Reading Insights & Reports"
                  aria-label="Reading Insights"
                  className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4" />
                </button>
              )}
              {!pinned && (
                <button
                  type="button"
                  onClick={closeDrawer}
                  title="Collapse Left Panel (Ctrl+B)"
                  aria-label="Collapse Left Panel"
                  className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-1.5 flex-1">
            {/* CARD 2: Compact Expandable Workspace Switcher */}
            <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
              <button
                type="button"
                onClick={() => setIsWorkspaceOpen((prev) => !prev)}
                className="w-full min-h-[44px] px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--surface2)]/40 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                    <Home className="w-4 h-4" />
                  </span>
                  <span className="text-[13.5px] font-bold text-[var(--text)] truncate">
                    {activeWorkspaceLabel}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface2)] text-[11px] font-bold font-mono tabular-nums text-[var(--text2)]">
                    {totalBooksCount}
                  </span>
                </div>
                <span className="w-7 h-7 rounded-full bg-[var(--surface2)] text-[var(--text3)] flex items-center justify-center shrink-0">
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isWorkspaceOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {isWorkspaceOpen && (
                <div className="px-2.5 pb-2.5 pt-1 border-t border-[var(--border)]/60 space-y-2">
                  {/* View Mode Switcher: Shelves -> Poster -> List -> Hubs */}
                  <div className="grid grid-cols-4 gap-1">
                    {viewModeItems.map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        activePage === 'library' &&
                        currentViewMode === item.id &&
                        (item.id === 'shelves' || item.id === 'hubs' || currentFilter === 'all');
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleViewClick(item.id)}
                          className={`m3-press flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-2xl text-[10.5px] font-semibold transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[var(--amber)]/18 text-[var(--amber)]'
                              : 'bg-[var(--surface2)]/70 text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Vaults & Reading Goal */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {onOpenQuotesHub && (
                      <button
                        type="button"
                        onPointerDown={() => preloadWorkspaceTab('quotes')}
                        onTouchStart={() => preloadWorkspaceTab('quotes')}
                        onClick={() => navigateAndClose(() => onOpenQuotesHub())}
                        className={`m3-press flex items-center justify-between px-2.5 py-2 rounded-2xl text-[11.5px] font-semibold transition-colors cursor-pointer ${
                          activePage === 'quotes'
                            ? 'bg-[var(--amber)]/16 text-[var(--amber)]'
                            : 'bg-[var(--surface2)]/60 hover:bg-[var(--surface2)] text-[var(--text2)]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <QuoteIcon className="w-3.5 h-3.5 shrink-0" />
                          Quotes
                        </span>
                        <span className="text-[10px] font-mono tabular-nums opacity-75">{quotesCount}</span>
                      </button>
                    )}

                    {onOpenVocab && (
                      <button
                        type="button"
                        onPointerDown={() => preloadWorkspaceTab('vocab')}
                        onTouchStart={() => preloadWorkspaceTab('vocab')}
                        onClick={() => navigateAndClose(() => onOpenVocab())}
                        className={`m3-press flex items-center justify-between px-2.5 py-2 rounded-2xl text-[11.5px] font-semibold transition-colors cursor-pointer ${
                          activePage === 'vocab'
                            ? 'bg-[var(--amber)]/16 text-[var(--amber)]'
                            : 'bg-[var(--surface2)]/60 hover:bg-[var(--surface2)] text-[var(--text2)]'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                          Vocab
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => navigateAndClose(() => onOpenGoalModal())}
                      className="m3-press flex items-center justify-between px-2.5 py-2 rounded-2xl bg-[var(--surface2)]/60 hover:bg-[var(--surface2)] text-[var(--text2)] text-[11.5px] font-semibold transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <Award className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                        Goal {readingGoal.year}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-[var(--amber)] font-bold">
                        {goalPercent}%
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateAndClose(() => onOpenAddModal())}
                      className="m3-press flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-2xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-[11.5px] font-bold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      Add Book
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* CARD 3: Vertically Swipeable Stacked Deck — READING NOW */}
            <StackedDeckCard
              books={readingBooks}
              variant="reading"
              title="Reading Now"
              emptyTitle="Nil"
              emptySubtitle="No books currently reading"
              fallbackIcon={<BookOpen className="w-4 h-4 text-emerald-500" />}
              onSelectBook={(book) => {
                if (onSelectBook) navigateAndClose(() => onSelectBook(book));
                else navigateAndClose(() => onFilterChange('reading'));
              }}
              onEmptyClick={() => navigateAndClose(() => onFilterChange('reading'))}
            />

            {/* CARD 4: FAVORITES (One-line row when empty; full stacked card only when 1+ favorites) */}
            {favoriteBooks.length === 0 ? (
              <button
                type="button"
                onClick={() => navigateAndClose(() => onFilterChange('favorites'))}
                className="m3-press w-full rounded-[14px] bg-[var(--surface)] border border-amber-400/35 px-3 py-2 flex items-center gap-2 text-left text-[12px] text-[var(--text2)] hover:bg-[var(--surface2)]/45 transition-colors cursor-pointer"
              >
                <Star className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="truncate">Favorites · none yet</span>
              </button>
            ) : (
              <StackedDeckCard
                books={favoriteBooks}
                variant="favorites"
                title="Favorites"
                fallbackIcon={<Star className="w-4 h-4 text-amber-500 fill-amber-500" />}
                onSelectBook={(book) => {
                  if (onSelectBook) navigateAndClose(() => onSelectBook(book));
                  else navigateAndClose(() => onFilterChange('favorites'));
                }}
                onEmptyClick={() => navigateAndClose(() => onFilterChange('favorites'))}
              />
            )}

            {/* CARD 5: Compact Curated Lists (max 4 rows + "See all N" row, zero nested scrollbar) */}
            <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] px-2.5 py-2">
              <div className="flex items-center justify-between gap-2 mb-1 px-0.5">
                <button
                  type="button"
                  onPointerDown={() => preloadWorkspaceTab('curated')}
                  onTouchStart={() => preloadWorkspaceTab('curated')}
                  onClick={() => navigateAndClose(() => onOpenCurated?.())}
                  className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer"
                >
                  <BookMarked className="w-3.5 h-3.5 text-[var(--text3)]" />
                  <span>Curated Lists</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text3)]" />
                </button>

                <div className="flex items-center gap-1">
                  {onAddShelf && (
                    <button
                      type="button"
                      onClick={() => setIsAddingShelf((v) => !v)}
                      title="Create new list"
                      aria-label="Create new list"
                      className="min-w-[32px] min-h-[32px] w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--amber)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <span className="text-[11px] font-bold font-mono tabular-nums text-[var(--text3)]">
                    {allShelves.length}
                  </span>
                </div>
              </div>

              {isAddingShelf && (
                <form onSubmit={handleCreateShelf} className="mb-1.5 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newShelfIcon}
                    onChange={(e) => setNewShelfIcon(e.target.value)}
                    maxLength={2}
                    aria-label="List emoji"
                    className="w-8 h-8 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-center text-sm outline-none focus:border-[var(--amber)]"
                  />
                  <input
                    type="text"
                    value={newShelfName}
                    onChange={(e) => setNewShelfName(e.target.value)}
                    placeholder="New list name..."
                    autoFocus
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                  />
                  <button
                    type="submit"
                    className="h-8 px-2.5 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}

              <div className="space-y-0.5">
                {visibleShelves.length > 0 ? (
                  <>
                    {visibleShelves.map((shelf, index) => {
                      const accent = SHELF_ACCENTS[index % SHELF_ACCENTS.length];
                      const isActive = activePage === 'library' && currentFilter === shelf.id;
                      const shelfCount = counts[shelf.id] || 0;
                      return (
                        <button
                          key={shelf.id}
                          type="button"
                          onClick={() => navigateAndClose(() => onFilterChange(shelf.id))}
                          className={`m3-press w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-xl transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[var(--surface2)] ring-1 ring-[var(--amber)]/40'
                              : 'hover:bg-[var(--surface2)]/65'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-[7px] bg-gradient-to-br ${accent.cover} text-white flex items-center justify-center text-[12px] shrink-0`}
                            >
                              {shelf.icon || '📚'}
                            </span>
                            <span className={`text-[12px] font-semibold truncate ${accent.text}`}>
                              {shelf.name}
                            </span>
                          </div>
                          <span
                            className={`min-w-[24px] h-5 px-1.5 rounded-md text-[10.5px] font-bold font-mono tabular-nums flex items-center justify-center shrink-0 ${accent.badge}`}
                          >
                            {shelfCount}
                          </span>
                        </button>
                      );
                    })}
                    {allShelves.length > 4 && (
                      <button
                        type="button"
                        onPointerDown={() => preloadWorkspaceTab('curated')}
                        onTouchStart={() => preloadWorkspaceTab('curated')}
                        onClick={() => navigateAndClose(() => onOpenCurated?.())}
                        className="m3-press w-full flex items-center justify-between px-2 py-1 rounded-xl text-[11.5px] font-bold text-[var(--amber)] hover:bg-[var(--surface2)]/60 transition-colors cursor-pointer"
                      >
                        <span>See all {allShelves.length}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <div className="py-2 text-center text-xs text-[var(--text3)]">
                    No curated lists yet
                  </div>
                )}
              </div>
            </div>

            {/* CARD 6: Compact Quick Status Chips (~28px visual, 44px hit area, wraps cleanly on 360px) */}
            <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] px-2.5 py-2">
              <div className="text-[11px] font-bold text-[var(--text3)] px-0.5 mb-0.5">
                Quick Status
              </div>

              <div className="flex flex-wrap items-center gap-x-1 gap-y-0 -my-1">
                {quickStatusChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleQuickStatusClick(chip.id)}
                    aria-label={`${chip.fullLabel}: ${chip.count}`}
                    aria-pressed={chip.isActive}
                    className="m3-press min-h-[44px] py-2 inline-flex items-center cursor-pointer"
                  >
                    <span
                      className={`h-[28px] px-2 rounded-full inline-flex items-center gap-1.5 text-[11px] font-semibold bg-[var(--surface2)] text-[var(--text)] whitespace-nowrap ${
                        chip.isActive
                          ? 'ring-2 ring-[var(--amber)] border border-transparent'
                          : 'border border-[var(--border)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: chip.color }}
                      />
                      <span>{chip.shortLabel}</span>
                      <span className="font-mono tabular-nums text-[var(--text2)] font-bold">
                        {chip.count}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* CARD 7: Compact Bottom Utility Dock (keeps Settings because Topbar gear is only on Library screen) */}
          <div className="shrink-0 mt-auto rounded-full bg-[var(--surface)] border border-[var(--border)] p-1 flex items-center gap-1">
            {/* Sync */}
            <button
              type="button"
              onClick={() => navigateAndClose(() => onOpenSettings?.('sync'))}
              title="Cloud Sync & Backup"
              aria-label="Cloud Sync & Backup"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-4 h-4 text-sky-500 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={() => onToggleTheme?.()}
              title={isLightTheme ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              aria-label="Toggle Light or Dark Theme"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer shrink-0"
            >
              {isLightTheme ? (
                <Moon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Sun className="w-4 h-4 text-amber-400" />
              )}
            </button>

            {/* Settings (kept because header gear only renders on Library screen) */}
            <button
              type="button"
              onClick={() => navigateAndClose(() => onOpenSettings?.('main'))}
              title="Open Settings"
              aria-label="Open Settings"
              className="m3-press flex-1 min-h-[44px] h-11 rounded-full bg-emerald-500/12 hover:bg-emerald-500/18 border border-emerald-500/35 px-2.5 flex items-center justify-center gap-1.5 transition-colors cursor-pointer min-w-0"
            >
              <Settings className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-[12px] font-bold text-emerald-700 dark:text-emerald-300 truncate">
                Settings
              </span>
            </button>

            {/* 30-Day Bin / Trash */}
            <button
              type="button"
              onPointerDown={() => preloadWorkspaceTab('bin')}
              onTouchStart={() => preloadWorkspaceTab('bin')}
              onClick={() => navigateAndClose(() => onOpenBin?.())}
              title={binCount > 0 ? `Trash Bin (${binCount} items)` : 'Trash Bin'}
              aria-label="Trash Bin"
              className="m3-press relative min-w-[44px] min-h-[44px] w-11 h-11 rounded-full hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Trash2 className="w-4 h-4 text-rose-500" />
              {binCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold font-mono flex items-center justify-center">
                  {binCount > 99 ? '99+' : binCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </Drawer>

      {/* High-Visibility Hybrid Floating Bottom Dock (Visible on Mobile & PC) */}
      <nav
        aria-label="Bottom quick navigation"
        className={`fixed bottom-0 right-0 z-30 pointer-events-none pt-5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/85 to-transparent ${
          pinned ? 'left-[272px]' : 'left-0'
        }`}
      >
        <div className="mx-auto max-w-[444px] flex items-center gap-2">
          {/* Primary High-Contrast Elevated Capsule */}
          <div className="pointer-events-auto flex-1 bg-[var(--surface2)] border border-[var(--border2)] rounded-full px-1 py-1 flex items-center justify-between text-[11px] shadow-[0_10px_28px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)]">
            {/* Slot 1: All */}
            <button
              type="button"
              onClick={() => onFilterChange('all')}
              className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                activePage === 'library' && currentFilter === 'all'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                  : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <BookOpen className="w-[17px] h-[17px]" />
              <span className="leading-none tracking-tight">All</span>
            </button>

            {/* Slot 2: Reading */}
            <button
              type="button"
              onClick={() => onFilterChange('reading')}
              className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                activePage === 'library' && currentFilter === 'reading'
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                  : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <Clock className="w-[17px] h-[17px]" />
              <span className="leading-none tracking-tight">Reading</span>
            </button>

            {/* Slot 3: Flashcards & Word List */}
            {onOpenVocab ? (
              <button
                type="button"
                onPointerDown={() => preloadWorkspaceTab('vocab')}
                onTouchStart={() => preloadWorkspaceTab('vocab')}
                onClick={() => onOpenVocab()}
                className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                  activePage === 'vocab'
                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                    : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
                }`}
                title="Flashcards & Word List"
              >
                <GraduationCap className="w-[17px] h-[17px]" />
                <span className="leading-none tracking-tight">Cards</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onFilterChange('planned')}
                className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                  activePage === 'library' && currentFilter === 'planned'
                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                    : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
                }`}
              >
                <Bookmark className="w-[17px] h-[17px]" />
                <span className="leading-none tracking-tight">Want</span>
              </button>
            )}

            {/* Slot 4: Curated Lists */}
            <button
              type="button"
              onPointerDown={() => preloadWorkspaceTab('curated')}
              onTouchStart={() => preloadWorkspaceTab('curated')}
              onClick={() => onOpenCurated?.()}
              className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                activePage === 'curated' ||
                (activePage === 'library' && currentFilter.startsWith('shelf:'))
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                  : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <BookMarked className="w-[17px] h-[17px]" />
              <span className="leading-none tracking-tight">Curated</span>
            </button>

            {/* Slot 5: Genres */}
            <button
              type="button"
              onPointerDown={() => preloadWorkspaceTab('genres')}
              onTouchStart={() => preloadWorkspaceTab('genres')}
              onClick={() => onOpenGenres?.()}
              className={`m3-press flex-1 min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-full transition-[transform,opacity] duration-200 cursor-pointer ${
                activePage === 'genres' ||
                (activePage === 'library' && currentFilter.startsWith('genre:'))
                  ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-sm'
                  : 'text-[var(--text2)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <Tag className="w-[17px] h-[17px]" />
              <span className="leading-none tracking-tight">Genre</span>
            </button>
          </div>

          {/* Detached High-Contrast Luminous Circular Add Book FAB */}
          <button
            type="button"
            onClick={onOpenAddModal}
            aria-label="Add Book"
            title="Add Book"
            className="pointer-events-auto m3-press shrink-0 w-12 h-12 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] border border-white/25 flex items-center justify-center shadow-[0_10px_28px_rgba(232,166,62,0.45),inset_0_1px_0_rgba(255,255,255,0.4)] hover:brightness-105 active:scale-95 transition-[transform,opacity] duration-200 cursor-pointer"
          >
            <Plus className="w-5 h-5 stroke-[2.75]" />
          </button>
        </div>
      </nav>
    </>
  );
});

Sidebar.displayName = 'Sidebar';
