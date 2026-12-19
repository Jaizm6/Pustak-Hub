import React, { useState, useEffect, useRef, memo } from 'react';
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
import { M3ShapeBadge } from './M3Shapes';
import type { LibraryViewMode } from './Topbar';
import { preloadWorkspaceTab } from '../utils/preloadChunks';
import { Drawer } from './Drawer';
import { resolveDeckSwipeDirection, triggerHaptic } from '../utils/haptics';
import { MOTION_DURATION, MOTION_EASING, resolveMotionConfig } from '../utils/motion';

interface StackedDeckCardProps {
  count: number;
  activeIndex: number;
  onStep: (delta: -1 | 1) => void;
  ariaLabel: string;
  outerClassName: string;
  peekClassName: string;
  children: React.ReactNode;
}

const StackedDeckCard: React.FC<StackedDeckCardProps> = ({
  count,
  activeIndex,
  onStep,
  ariaLabel,
  outerClassName,
  peekClassName,
  children,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: number;
    source: 'touch' | 'pointer';
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityPxPerMs: number;
    locked: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const prevIndexRef = useRef(activeIndex);
  const swipeDirRef = useRef<-1 | 1>(1);

  useEffect(() => {
    const prev = prevIndexRef.current;
    prevIndexRef.current = activeIndex;
    if (prev === activeIndex || count <= 1) return;
    const el = cardRef.current;
    if (!el || typeof el.animate !== 'function') return;

    const cfg = resolveMotionConfig();
    if (cfg.profile === 'reduced') {
      el.animate([{ opacity: 0.45 }, { opacity: 1 }], {
        duration: MOTION_DURATION.reducedFade,
        easing: 'ease-out',
      });
      return;
    }

    const fromX = swipeDirRef.current * 24;
    el.animate(
      [
        { opacity: 0.65, transform: `translate3d(${fromX}px, 0, 0) scale(0.98)` },
        { opacity: 1, transform: 'translate3d(0px, 0, 0) scale(1)' },
      ],
      {
        duration: cfg.profile === 'lite' ? MOTION_DURATION.perfLite : 200,
        easing: cfg.profile === 'lite' ? MOTION_EASING.liteEaseOut : MOTION_EASING.decelerate,
      }
    );
  }, [activeIndex, count]);

  const resetCardTransform = (animate: boolean) => {
    const el = cardRef.current;
    if (!el) return;
    if (animate && typeof el.animate === 'function') {
      const cfg = resolveMotionConfig();
      const from = el.style.transform || 'translate3d(0px, 0, 0)';
      el.style.transform = '';
      el.style.opacity = '';
      if (from !== 'translate3d(0px, 0, 0)') {
        el.animate(
          [
            { transform: from, opacity: 0.9 },
            { transform: 'translate3d(0px, 0, 0) rotate(0deg)', opacity: 1 },
          ],
          {
            duration: cfg.profile === 'reduced' ? MOTION_DURATION.reducedFade : cfg.profile === 'lite' ? MOTION_DURATION.perfLite : 180,
            easing: cfg.profile === 'full' ? MOTION_EASING.decelerate : MOTION_EASING.liteEaseOut,
          }
        );
      }
      return;
    }
    el.style.transform = '';
    el.style.opacity = '';
  };

  const startDrag = (source: 'touch' | 'pointer', id: number, x: number, y: number) => {
    if (count <= 1) return;
    dragRef.current = {
      id,
      source,
      startX: x,
      startY: y,
      lastX: x,
      lastTime: performance.now(),
      velocityPxPerMs: 0,
      locked: false,
    };
  };

  const moveDrag = (source: 'touch' | 'pointer', id: number, x: number, y: number, cancel: () => void) => {
    const d = dragRef.current;
    if (!d || d.source !== source || d.id !== id) return;
    const dx = x - d.startX;
    const dy = y - d.startY;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    d.velocityPxPerMs = (x - d.lastX) / dt;
    d.lastX = x;
    d.lastTime = now;

    if (!d.locked) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.1) {
        dragRef.current = null;
        return;
      }
      d.locked = true;
    }

    cancel();
    const el = cardRef.current;
    if (el) {
      const clampedX = Math.max(-72, Math.min(72, dx));
      const tiltDeg = Math.max(-4, Math.min(4, clampedX * 0.045));
      const fade = Math.max(0.72, 1 - Math.abs(clampedX) / 260);
      el.style.transform = `translate3d(${clampedX.toFixed(1)}px, 0, 0) rotate(${tiltDeg.toFixed(2)}deg)`;
      el.style.opacity = fade.toFixed(2);
    }
  };

  const endDrag = (source: 'touch' | 'pointer', id: number, x: number, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d || d.source !== source || d.id !== id) return;
    dragRef.current = null;

    if (!d.locked) return;
    suppressClickUntilRef.current = performance.now() + 260;

    if (cancelled) {
      resetCardTransform(true);
      return;
    }

    const dx = x - d.startX;
    const dir = resolveDeckSwipeDirection({
      dx,
      velocityPxPerMs: d.velocityPxPerMs,
      count,
    });

    if (dir !== 0) {
      swipeDirRef.current = dir;
      resetCardTransform(false);
      triggerHaptic('tick');
      onStep(dir);
    } else {
      resetCardTransform(true);
    }
  };

  return (
    <div
      className="relative"
      data-no-drawer-swipe="true"
      data-stacked-deck="true"
      aria-label={ariaLabel}
    >
      <div
        ref={cardRef}
        className={`relative z-10 touch-pan-y will-change-transform ${outerClassName}`}
        onClickCapture={(e) => {
          if (performance.now() < suppressClickUntilRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          const t = e.touches[0];
          startDrag('touch', t.identifier, t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const d = dragRef.current;
          if (!d || d.source !== 'touch') return;
          const t = Array.from(e.touches).find((item) => item.identifier === d.id);
          if (!t) return;
          moveDrag('touch', t.identifier, t.clientX, t.clientY, () => {
            if (e.cancelable) e.preventDefault();
          });
        }}
        onTouchEnd={(e) => {
          const d = dragRef.current;
          if (!d || d.source !== 'touch') return;
          const t = Array.from(e.changedTouches).find((item) => item.identifier === d.id);
          endDrag('touch', d.id, t ? t.clientX : d.lastX, false);
        }}
        onTouchCancel={() => {
          const d = dragRef.current;
          if (!d || d.source !== 'touch') return;
          endDrag('touch', d.id, d.lastX, true);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || (e.pointerType === 'mouse' && e.button !== 0)) return;
          startDrag('pointer', e.pointerId, e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          moveDrag('pointer', e.pointerId, e.clientX, e.clientY, () => {
            if (e.cancelable) e.preventDefault();
          });
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          endDrag('pointer', e.pointerId, e.clientX, false);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          endDrag('pointer', e.pointerId, e.clientX, true);
        }}
      >
        {children}
      </div>
      {count > 1 && <div aria-hidden="true" className={peekClassName} />}
    </div>
  );
};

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
  const [readingDeckIdx, setReadingDeckIdx] = useState(0);
  const [favDeckIdx, setFavDeckIdx] = useState(0);
  const [hoveredDotLabel, setHoveredDotLabel] = useState<string | null>(null);

  useEffect(() => {
    if (readingDeckIdx >= readingBooks.length) {
      setReadingDeckIdx(0);
    }
  }, [readingBooks.length, readingDeckIdx]);

  useEffect(() => {
    if (favDeckIdx >= favoriteBooks.length) {
      setFavDeckIdx(0);
    }
  }, [favoriteBooks.length, favDeckIdx]);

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
  const currentReadingBook = readingBooks.length > 0 ? readingBooks[readingDeckIdx % readingBooks.length] : null;
  const currentFavoriteBook = favoriteBooks.length > 0 ? favoriteBooks[favDeckIdx % favoriteBooks.length] : null;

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

  // 7 Color-Coded Quick Filter Circles (mirroring JivanLekh's Colors card)
  const colorDots = [
    {
      id: 'all',
      label: 'All Books',
      count: totalBooksCount,
      color: '#F43F5E',
      isActive: activePage === 'library' && currentFilter === 'all',
      onClick: () => navigateAndClose(() => onFilterChange('all')),
    },
    {
      id: 'reading',
      label: 'Reading',
      count: counts['reading'] || 0,
      color: '#F97316',
      isActive: activePage === 'library' && currentFilter === 'reading',
      onClick: () => navigateAndClose(() => onFilterChange('reading')),
    },
    {
      id: 'planned',
      label: 'To Read',
      count: counts['planned'] || 0,
      color: '#EAB308',
      isActive: activePage === 'library' && currentFilter === 'planned',
      onClick: () => navigateAndClose(() => onFilterChange('planned')),
    },
    {
      id: 'completed',
      label: 'Finished',
      count: completedCount,
      color: '#10B981',
      isActive: activePage === 'library' && currentFilter === 'completed',
      onClick: () => navigateAndClose(() => onFilterChange('completed')),
    },
    {
      id: 'paused',
      label: 'On Hold',
      count: counts['paused'] || 0,
      color: '#0EA5E9',
      isActive: activePage === 'library' && currentFilter === 'paused',
      onClick: () => navigateAndClose(() => onFilterChange('paused')),
    },
    {
      id: 'quotes',
      label: 'Quotes',
      count: quotesCount,
      color: '#8B5CF6',
      isActive: activePage === 'quotes',
      onClick: () => navigateAndClose(() => (onOpenQuotesHub ? onOpenQuotesHub() : onFilterChange('all'))),
    },
    {
      id: 'genres',
      label: 'Genres',
      count: genreTotalCount,
      color: '#64748B',
      isActive: activePage === 'genres',
      onClick: () => navigateAndClose(() => (onOpenGenres ? onOpenGenres() : onFilterChange('all'))),
    },
  ];

  const activeDotLabel =
    hoveredDotLabel || colorDots.find((d) => d.isActive)?.label || 'All Books';

  const formatCompactCount = (n: number) => (n > 999 ? '999+' : String(n));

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
        <div className="flex flex-col h-full min-h-0 p-[var(--page-py,8px)] px-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] gap-[var(--section-gap,8px)] overflow-hidden">
          {/* CARD 1: Brand Header Card (No back arrow — PanelLeftClose on top-right just like JivanLekh) */}
          <div className="shrink-0 rounded-[24px] bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 shadow-[0_2px_10px_rgba(0,0,0,0.06)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <PushtakLogo variant="tile" className="w-10 h-10 shrink-0" />
              <div className="min-w-0">
                <div className="font-serif-title font-extrabold text-[17.5px] leading-tight text-[var(--text)] truncate">
                  <PushtakBrandWordmark />
                </div>
                <button
                  type="button"
                  onClick={() => navigateAndClose(() => onOpenSettings?.('sync'))}
                  className="text-[11px] text-[var(--text3)] hover:text-[var(--amber)] font-medium truncate mt-0.5 block max-w-full text-left transition-colors cursor-pointer"
                  title="Open Cloud Sync & Backup"
                >
                  {syncStatusLabel}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenInsights && (
                <button
                  type="button"
                  onClick={() => navigateAndClose(() => onOpenInsights())}
                  title="Reading Insights & Reports"
                  aria-label="Reading Insights"
                  className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer"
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

          {/* SCROLLABLE MIDDLE CARDS STACK */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-0.5 no-scrollbar">
            {/* CARD 2: Expandable Workspace / Library Switcher Pill (JivanLekh "Personal [9] v" pattern) */}
            <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--border)] shadow-[0_2px_10px_rgba(0,0,0,0.05)] overflow-hidden">
              <button
                type="button"
                onClick={() => setIsWorkspaceOpen((prev) => !prev)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-[var(--surface2)]/40 transition-colors cursor-pointer"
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

            {/* CARD 3: Stacked Deck — READING NOW (Mint/Emerald card matching JivanLekh PINNED NOTES) */}
            <StackedDeckCard
              count={readingBooks.length}
              activeIndex={readingDeckIdx}
              ariaLabel="Reading Now stacked deck — swipe left or right to switch books"
              onStep={(delta) =>
                setReadingDeckIdx((i) => (i + delta + readingBooks.length) % readingBooks.length)
              }
              outerClassName="rounded-[22px] bg-[var(--surface)] border border-emerald-500/35 shadow-[0_2px_10px_rgba(16,185,129,0.08)] overflow-hidden"
              peekClassName="mx-3.5 h-1.5 -mt-0.5 rounded-b-xl border-x border-b border-emerald-500/30 bg-emerald-500/[0.07]"
            >
              <div className="flex items-center gap-2.5 px-3 py-2.5 bg-emerald-500/[0.04]">
                <button
                  type="button"
                  onClick={() => {
                    if (currentReadingBook && onSelectBook) {
                      navigateAndClose(() => onSelectBook(currentReadingBook));
                    } else {
                      navigateAndClose(() => onFilterChange('reading'));
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                >
                  <M3ShapeBadge
                    shape="cookie8"
                    className="w-10 h-10 shrink-0"
                    fillClassName="fill-emerald-500/18"
                    strokeClassName="stroke-emerald-500/35"
                  >
                    <BookOpen className="w-4 h-4 text-emerald-500" />
                  </M3ShapeBadge>

                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 leading-tight">
                      Reading Now ({readingBooks.length})
                    </div>
                    {currentReadingBook ? (
                      <>
                        <div className="text-[12.5px] font-extrabold uppercase tracking-tight text-[var(--text)] group-hover:text-emerald-500 truncate mt-0.5 transition-colors">
                          {currentReadingBook.title}
                        </div>
                        <div className="text-[11px] text-[var(--text3)] truncate mt-0.5">
                          {currentReadingBook.author || 'Unknown Author'}
                          {currentReadingBook.totalPages > 0
                            ? ` · ${Math.min(
                                100,
                                Math.round(((currentReadingBook.pagesRead || 0) / currentReadingBook.totalPages) * 100)
                              )}%`
                            : ''}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-[12.5px] font-bold text-[var(--text2)] mt-0.5">Nil</div>
                        <div className="text-[11px] text-[var(--text3)] truncate">
                          No books currently reading
                        </div>
                      </>
                    )}
                  </div>
                </button>

                {readingBooks.length > 1 && (
                  <div className="flex flex-col items-center justify-center pl-2 border-l border-emerald-500/20 shrink-0 gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tick');
                        setReadingDeckIdx((i) => (i - 1 + readingBooks.length) % readingBooks.length);
                      }}
                      aria-label="Previous reading book"
                      className="p-0.5 rounded-md text-[var(--text3)] hover:text-emerald-500 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-bold font-mono tabular-nums text-[var(--text2)] leading-none">
                      {(readingDeckIdx % readingBooks.length) + 1}/{readingBooks.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tick');
                        setReadingDeckIdx((i) => (i + 1) % readingBooks.length);
                      }}
                      aria-label="Next reading book"
                      className="p-0.5 rounded-md text-[var(--text3)] hover:text-emerald-500 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </StackedDeckCard>

            {/* CARD 4: Stacked Deck — FAVORITES (Warm Gold/Amber card matching JivanLekh FAVORITES) */}
            <StackedDeckCard
              count={favoriteBooks.length}
              activeIndex={favDeckIdx}
              ariaLabel="Favorites stacked deck — swipe left or right to switch books"
              onStep={(delta) =>
                setFavDeckIdx((i) => (i + delta + favoriteBooks.length) % favoriteBooks.length)
              }
              outerClassName="rounded-[22px] bg-[var(--surface)] border border-amber-400/40 shadow-[0_2px_10px_rgba(245,158,11,0.08)] overflow-hidden"
              peekClassName="mx-3.5 h-1.5 -mt-0.5 rounded-b-xl border-x border-b border-amber-400/30 bg-amber-400/[0.07]"
            >
              <div className="flex items-center gap-2.5 px-3 py-2.5 bg-amber-400/[0.04]">
                <button
                  type="button"
                  onClick={() => {
                    if (currentFavoriteBook && onSelectBook) {
                      navigateAndClose(() => onSelectBook(currentFavoriteBook));
                    } else {
                      navigateAndClose(() => onFilterChange('favorites'));
                    }
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
                >
                  <M3ShapeBadge
                    shape="cookie6"
                    className="w-10 h-10 shrink-0"
                    fillClassName="fill-amber-400/22"
                    strokeClassName="stroke-amber-400/40"
                  >
                    <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  </M3ShapeBadge>

                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400 leading-tight">
                      Favorites ({favoriteBooks.length})
                    </div>
                    {currentFavoriteBook ? (
                      <>
                        <div className="text-[12.5px] font-extrabold uppercase tracking-tight text-[var(--text)] group-hover:text-amber-500 truncate mt-0.5 transition-colors">
                          {currentFavoriteBook.title}
                        </div>
                        <div className="text-[11px] text-[var(--text3)] truncate mt-0.5">
                          {currentFavoriteBook.author || 'Unknown Author'}
                          {currentFavoriteBook.rating > 0 ? ` · ★ ${currentFavoriteBook.rating}` : ''}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-[12.5px] font-bold text-[var(--text2)] mt-0.5">Nil</div>
                        <div className="text-[11px] text-[var(--text3)] truncate">
                          No favorite books yet
                        </div>
                      </>
                    )}
                  </div>
                </button>

                {favoriteBooks.length > 1 && (
                  <div className="flex flex-col items-center justify-center pl-2 border-l border-amber-400/25 shrink-0 gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tick');
                        setFavDeckIdx((i) => (i - 1 + favoriteBooks.length) % favoriteBooks.length);
                      }}
                      aria-label="Previous favorite book"
                      className="p-0.5 rounded-md text-[var(--text3)] hover:text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-bold font-mono tabular-nums text-[var(--text2)] leading-none">
                      {(favDeckIdx % favoriteBooks.length) + 1}/{favoriteBooks.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('tick');
                        setFavDeckIdx((i) => (i + 1) % favoriteBooks.length);
                      }}
                      aria-label="Next favorite book"
                      className="p-0.5 rounded-md text-[var(--text3)] hover:text-amber-500 hover:bg-amber-500/10 transition-colors cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </StackedDeckCard>

            {/* CARD 5: Scrollable Curated Lists Card (matching JivanLekh "Notebooks > 6" card) */}
            <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-3 shadow-[0_2px_10px_rgba(0,0,0,0.05)]">
              <div className="flex items-center justify-between gap-2 mb-2.5 px-0.5">
                <button
                  type="button"
                  onPointerDown={() => preloadWorkspaceTab('curated')}
                  onTouchStart={() => preloadWorkspaceTab('curated')}
                  onClick={() => navigateAndClose(() => onOpenCurated?.())}
                  className="flex items-center gap-2 text-[12.5px] font-bold text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer"
                >
                  <BookMarked className="w-4 h-4 text-[var(--text3)]" />
                  <span>Curated Lists</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--text3)]" />
                </button>

                <div className="flex items-center gap-1.5">
                  {onAddShelf && (
                    <button
                      type="button"
                      onClick={() => setIsAddingShelf((v) => !v)}
                      title="Create new list"
                      aria-label="Create new list"
                      className="w-6 h-6 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--amber)] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <span className="text-[12px] font-bold font-mono tabular-nums text-[var(--text3)]">
                    {allShelves.length}
                  </span>
                </div>
              </div>

              {isAddingShelf && (
                <form onSubmit={handleCreateShelf} className="mb-2.5 flex items-center gap-1.5">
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

              <div className="max-h-[162px] overflow-y-auto overscroll-contain pr-1 space-y-1">
                {allShelves.length > 0 ? (
                  allShelves.map((shelf, index) => {
                    const accent = SHELF_ACCENTS[index % SHELF_ACCENTS.length];
                    const isActive = activePage === 'library' && currentFilter === shelf.id;
                    const shelfCount = counts[shelf.id] || 0;
                    return (
                      <button
                        key={shelf.id}
                        type="button"
                        onClick={() => navigateAndClose(() => onFilterChange(shelf.id))}
                        className={`m3-press w-full flex items-center justify-between gap-2.5 px-2 py-1.5 rounded-2xl transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--surface2)] ring-1 ring-[var(--amber)]/40'
                            : 'hover:bg-[var(--surface2)]/65'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-7 h-8 rounded-[8px] bg-gradient-to-br ${accent.cover} text-white flex items-center justify-center text-[13px] shadow-2xs shrink-0`}
                          >
                            {shelf.icon || '📚'}
                          </span>
                          <span className={`text-[13px] font-semibold truncate ${accent.text}`}>
                            {shelf.name}
                          </span>
                        </div>
                        <span
                          className={`min-w-[26px] h-6 px-1.5 rounded-lg text-[11px] font-bold font-mono tabular-nums flex items-center justify-center shrink-0 ${accent.badge}`}
                        >
                          {shelfCount}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="py-4 text-center text-xs text-[var(--text3)]">
                    No curated lists yet
                  </div>
                )}
              </div>
            </div>

            {/* CARD 6: Color-Coded Status Circles Card (matching JivanLekh "Colors" 7-circle card) */}
            <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--border)] px-3.5 py-3 shadow-[0_2px_10px_rgba(0,0,0,0.05)]">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11.5px] font-bold text-[var(--text3)]">Quick Status</span>
                <span className="text-[11px] font-semibold text-[var(--text2)] truncate">
                  {activeDotLabel}
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {colorDots.map((dot) => (
                  <button
                    key={dot.id}
                    type="button"
                    onClick={dot.onClick}
                    onMouseEnter={() => setHoveredDotLabel(dot.label)}
                    onMouseLeave={() => setHoveredDotLabel(null)}
                    title={`${dot.label} (${dot.count})`}
                    aria-label={`${dot.label}: ${dot.count}`}
                    style={{ backgroundColor: dot.color }}
                    className={`m3-press w-8 h-8 mx-auto rounded-full text-white text-[11px] font-extrabold font-mono tabular-nums flex items-center justify-center shadow-xs transition-transform hover:scale-110 active:scale-95 cursor-pointer ${
                      dot.isActive ? 'ring-2 ring-offset-2 ring-offset-[var(--surface)] ring-[var(--text)] scale-105' : ''
                    }`}
                  >
                    {formatCompactCount(dot.count)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* CARD 7: Bottom Expressive Utility Dock Pill (matching JivanLekh Sync | Theme | Settings | Trash bar) */}
          <div className="shrink-0 rounded-full bg-[var(--surface)] border border-[var(--border)] p-1.5 shadow-[0_4px_14px_rgba(0,0,0,0.08)] flex items-center gap-1.5">
            {/* Sync */}
            <button
              type="button"
              onClick={() => navigateAndClose(() => onOpenSettings?.('sync'))}
              title="Cloud Sync & Backup"
              aria-label="Cloud Sync & Backup"
              className="m3-press cursor-pointer shrink-0"
            >
              <M3ShapeBadge
                shape="cookie8"
                className="w-10 h-10"
                fillClassName="fill-sky-500/18"
                strokeClassName="stroke-sky-500/35"
              >
                <RefreshCw
                  className={`w-4 h-4 text-sky-500 ${isSyncing ? 'animate-spin' : ''}`}
                />
              </M3ShapeBadge>
            </button>

            {/* Dark / Light Theme Toggle */}
            <button
              type="button"
              onClick={() => onToggleTheme?.()}
              title={isLightTheme ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              aria-label="Toggle Light or Dark Theme"
              className="m3-press cursor-pointer shrink-0"
            >
              <M3ShapeBadge
                shape="sunny"
                className="w-10 h-10"
                fillClassName="fill-slate-500/15"
                strokeClassName="stroke-slate-500/25"
              >
                {isLightTheme ? (
                  <Moon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Sun className="w-4 h-4 text-amber-400" />
                )}
              </M3ShapeBadge>
            </button>

            {/* Expanded Settings Pill */}
            <button
              type="button"
              onClick={() => navigateAndClose(() => onOpenSettings?.('main'))}
              title="Open Settings"
              className="m3-press flex-1 h-10 rounded-full bg-emerald-500/12 hover:bg-emerald-500/18 border border-emerald-500/35 px-2.5 flex items-center justify-center gap-2 transition-colors cursor-pointer min-w-0"
            >
              <M3ShapeBadge
                shape="cookie8"
                className="w-7 h-7 shrink-0"
                fillClassName="fill-emerald-500/25"
                strokeClassName="stroke-emerald-500/40"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              </M3ShapeBadge>
              <span className="text-[13px] font-bold text-emerald-700 dark:text-emerald-300 truncate">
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
              className="m3-press relative cursor-pointer shrink-0"
            >
              <M3ShapeBadge
                shape="gem"
                className="w-10 h-10"
                fillClassName={activePage === 'bin' ? 'fill-rose-500/30' : 'fill-rose-500/18'}
                strokeClassName="stroke-rose-500/35"
              >
                <Trash2 className="w-4 h-4 text-rose-500" />
              </M3ShapeBadge>
              {binCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold font-mono flex items-center justify-center shadow-xs">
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
