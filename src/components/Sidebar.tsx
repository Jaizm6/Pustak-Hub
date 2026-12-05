import React, { useState } from 'react';
import {
  BookOpen,
  Clock,
  Bookmark,
  CheckCircle2,
  PauseCircle,
  Plus,
  Tag,
  Award,
  PanelLeftClose,
  Layers,
  Sparkles,
  BarChart3,
  BookMarked,
  GraduationCap,
  Trash2,
} from 'lucide-react';
import { ReadingGoal, Shelf } from '../types/book';
import { GLOBAL_GENRES, normalizeGenre } from '../utils/genres';
import { PushtakLogo, useAppLogo } from './PushtakLogo';

interface SidebarProps {
  currentFilter: string;
  onFilterChange: (filter: string) => void;
  counts: Record<string, number>;
  genres: Record<string, number>;
  readingGoal: ReadingGoal;
  seriesList?: { name: string; count: number }[];
  shelves?: Shelf[];
  onAddShelf?: (name: string, icon?: string) => void;
  onDeleteShelf?: (id: string) => void;
  onOpenAddModal: () => void;
  onOpenGoalModal: () => void;
  onOpenBookDrop?: () => void;
  onOpenInsights?: () => void;
  onOpenVocab?: () => void;
  onOpenCurated?: (shelfId?: string) => void;
  onOpenGenres?: (genre?: string) => void;
  onOpenBin?: () => void;
  binCount?: number;
  activePage?: 'library' | 'vocab' | 'curated' | 'genres' | 'bin';
  isOpen: boolean;
  onToggleSidebar: () => void;
  onSetOpen?: (open: boolean) => void;
  swipeEnabled?: boolean;
  canSwipe?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentFilter,
  onFilterChange,
  counts,
  genres,
  seriesList,
  shelves = [],
  onAddShelf,
  readingGoal,
  onOpenAddModal,
  onOpenGoalModal,
  onOpenInsights,
  onOpenVocab,
  onOpenCurated,
  onOpenGenres,
  onOpenBin,
  binCount = 0,
  activePage = 'library',
  isOpen,
  onToggleSidebar,
  onSetOpen,
}) => {
  const [isAddingShelf, setIsAddingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfIcon, setNewShelfIcon] = useState('📚');
  const activeLogo = useAppLogo();

  const closeDrawer = () => {
    if (onSetOpen) onSetOpen(false);
    else if (isOpen) onToggleSidebar();
  };

  // Helper: execute navigation action and auto-close the drawer
  const navigateAndClose = (action: () => void) => {
    action();
    closeDrawer();
  };

  const completedCount = counts['completed'] || 0;
  const goalPercent = Math.min(100, Math.round((completedCount / readingGoal.targetBooks) * 100));

  const allGenreKeys = Array.from(
    new Set([...Object.keys(genres).map((g) => normalizeGenre(g)), ...GLOBAL_GENRES])
  ).sort((a, b) => {
    const countA = genres[a] || 0;
    const countB = genres[b] || 0;
    if (countA !== countB) return countB - countA;
    return a.localeCompare(b);
  });

  const filterItems = [
    { id: 'all', label: 'All Books', icon: BookOpen, count: counts['all'] || 0 },
    { id: 'reading', label: 'Reading Now', icon: Clock, count: counts['reading'] || 0 },
    { id: 'planned', label: 'Want to Read', icon: Bookmark, count: counts['planned'] || 0 },
    { id: 'completed', label: 'Completed', icon: CheckCircle2, count: counts['completed'] || 0 },
    { id: 'paused', label: 'On Hold', icon: PauseCircle, count: counts['paused'] || 0 },
  ];

  const allShelves = shelves || [];

  const handleCreateShelf = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShelfName.trim()) return;
    if (onAddShelf) {
      onAddShelf(newShelfName.trim(), newShelfIcon);
    }
    setNewShelfName('');
    setIsAddingShelf(false);
  };

  return (
    <>
      {/* 1. Desktop Left-Edge Mouse Drag Strip */}
      <div
        data-drawer-edge-sensor="true"
        aria-hidden="true"
        title="Swipe right to open Left Panel (Ctrl+B)"
        className={`hidden sm:block fixed top-12 bottom-0 left-0 z-[35] w-2.5 touch-pan-y select-none ${
          isOpen ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      />

      {/* 2. Always-Mounted GPU Scrim Backdrop */}
      <div
        data-drawer-backdrop="true"
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden="true"
        onClick={closeDrawer}
        className="fixed inset-0 z-[70] bg-slate-950/45"
      />

      {/* 3. Always-Mounted Slide-Over Left Panel */}
      <aside
        data-drawer-sidebar="true"
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden={!isOpen}
        className="fixed inset-y-0 left-0 z-[80] w-[288px] sm:w-[304px] bg-[var(--surface)] border-r border-[var(--border)] flex flex-col select-none touch-pan-y overscroll-contain shadow-2xl"
      >
        <div className="flex flex-col h-full min-h-0 p-2.5 sm:p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] gap-2 overflow-hidden">
          {/* Top Header Card (fixed, shrink-0) */}
          <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-[22px] bg-[var(--surface2)] border border-[var(--border)] shadow-2xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <PushtakLogo variant="tile" className="w-8 h-8 shrink-0" />
              <span className="font-serif-title font-bold text-base text-[var(--text)] truncate">
                Pushtak-
                <span
                  className="transition-colors duration-200"
                  style={{ color: activeLogo.accent }}
                >
                  Hub
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={closeDrawer}
              title="Close Panel (Ctrl+B or Swipe Left)"
              aria-label="Close Left Panel"
              className="w-9 h-9 rounded-2xl bg-[var(--surface3)] hover:bg-[var(--amber)]/20 text-[var(--text2)] hover:text-[var(--amber)] flex items-center justify-center transition active:scale-95 shrink-0 cursor-pointer"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          {/* Middle Scrollable Navigation Content */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-0.5">
            {/* Main Library Filters */}
            <div className="space-y-1">
              <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-[var(--text3)] mb-1">
                Library
              </div>
              {filterItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === 'library' && currentFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateAndClose(() => onFilterChange(item.id))}
                    className={`m3-press w-full flex items-center justify-between px-3.5 py-2 rounded-full text-xs font-medium cursor-pointer ${
                      isActive
                        ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold border border-[var(--amber)]/30 shadow-2xs'
                        : 'text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${isActive ? 'text-[var(--amber)]' : 'opacity-75'}`} />
                      <span>{item.label}</span>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                        isActive
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold'
                          : 'bg-[var(--surface2)] text-[var(--text2)]'
                      }`}
                    >
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Curated Lists */}
            <div className="pt-2.5 border-t border-[var(--border)] space-y-1.5">
              <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-[var(--text3)] flex items-center justify-between gap-1">
                {onOpenCurated ? (
                  <button
                    type="button"
                    onClick={() => navigateAndClose(() => onOpenCurated())}
                    className="flex items-center gap-1.5 text-[var(--amber)] hover:underline cursor-pointer"
                    title="Open Curated Lists Page"
                  >
                    <BookMarked className="w-3 h-3 text-[var(--amber)] opacity-85" />
                    <span>Curated Lists</span>
                  </button>
                ) : (
                  <span className="flex items-center gap-1.5 text-[var(--amber)]">
                    <Sparkles className="w-3 h-3 text-[var(--amber)] opacity-85" /> Curated Lists
                  </span>
                )}
                <div className="flex items-center gap-1">
                  {onOpenCurated && (
                    <button
                      type="button"
                      onClick={() => navigateAndClose(() => onOpenCurated())}
                      title="Open Curated Lists Page"
                      className="m3-press px-2 py-0.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[9px] text-[var(--text2)] hover:text-[var(--amber)] font-bold cursor-pointer"
                    >
                      Page
                    </button>
                  )}
                  {onAddShelf && (
                    <button
                      type="button"
                      onClick={() => setIsAddingShelf(!isAddingShelf)}
                      title="Add a Curated List"
                      className="m3-press px-2 py-0.5 rounded-full bg-[var(--amber)]/12 hover:bg-[var(--amber)]/20 text-[10px] text-[var(--amber)] flex items-center gap-0.5 font-bold cursor-pointer"
                    >
                      <Plus className="w-3 h-3 stroke-[2.5]" /> Add
                    </button>
                  )}
                </div>
              </div>

              {isAddingShelf && (
                <form
                  onSubmit={handleCreateShelf}
                  className="m3-animate-in p-2.5 mb-1 rounded-[18px] bg-[var(--surface2)] border border-[var(--amber)]/40 space-y-2 text-xs"
                >
                  <input
                    type="text"
                    autoFocus
                    required
                    placeholder="Shelf name (e.g. Chanakya Neeti)"
                    value={newShelfName}
                    onChange={(e) => setNewShelfName(e.target.value)}
                    className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-[12px] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                  />
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 overflow-x-auto py-0.5 max-w-[125px]">
                      {['📚', '⭐', '💡', '🧘', '🌿', '🎯', '📖', '🏛️', '🔥', '👑'].map((em) => (
                        <button
                          type="button"
                          key={em}
                          onClick={() => setNewShelfIcon(em)}
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs cursor-pointer transition-transform active:scale-90 ${
                            newShelfIcon === em
                              ? 'bg-[var(--amber)]/30 ring-1 ring-[var(--amber)]'
                              : 'hover:bg-[var(--surface)]'
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsAddingShelf(false)}
                        className="m3-press px-2 py-1 rounded-full text-[10px] text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="m3-press px-2.5 py-1 text-[10px] bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </form>
              )}

              <div className="space-y-1 max-h-[164px] overflow-y-auto pr-0.5">
                {allShelves.map((shelf) => {
                  const isActive = currentFilter === shelf.id;
                  const shelfCount = counts[shelf.id] || 0;
                  return (
                    <button
                      key={shelf.id}
                      type="button"
                      onClick={() => navigateAndClose(() => onFilterChange(shelf.id))}
                      className={`m3-seg-item w-full flex items-center justify-between px-3 py-1.5 text-xs font-medium cursor-pointer ${
                        isActive
                          ? 'bg-[var(--surface3)] text-[var(--amber)] font-bold shadow-2xs border border-[var(--amber)]/25'
                          : 'bg-[var(--surface2)]/40 text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-xs flex-shrink-0">{shelf.icon || '📚'}</span>
                        <span className="truncate">{shelf.name}</span>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                          isActive
                            ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold'
                            : 'bg-[var(--surface)] text-[var(--text3)]'
                        }`}
                      >
                        {shelfCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Genres */}
            <div className="pt-2.5 border-t border-[var(--border)] space-y-1.5">
              <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-[var(--text3)] flex items-center justify-between">
                {onOpenGenres ? (
                  <button
                    type="button"
                    onClick={() => navigateAndClose(() => onOpenGenres())}
                    className="hover:text-[var(--amber)] hover:underline cursor-pointer flex items-center gap-1.5"
                    title="Open Genres Page"
                  >
                    <span>Genres</span>
                  </button>
                ) : (
                  <span>Genres</span>
                )}
                <div className="flex items-center gap-1">
                  {onOpenGenres && (
                    <button
                      type="button"
                      onClick={() => navigateAndClose(() => onOpenGenres())}
                      title="Open Genres Page"
                      className="m3-press px-2 py-0.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[9px] text-[var(--text2)] hover:text-[var(--amber)] font-bold cursor-pointer"
                    >
                      Page
                    </button>
                  )}
                  <Tag className="w-3 h-3 opacity-60" />
                </div>
              </div>
              <div className="space-y-1 max-h-[136px] overflow-y-auto pr-1">
                {allGenreKeys.map((genre) => {
                  const count = genres[genre] || 0;
                  const filterId = `genre:${genre}`;
                  const isActive =
                    currentFilter === filterId || currentFilter === `genre:${genre.toLowerCase()}`;
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => navigateAndClose(() => onFilterChange(filterId))}
                      className={`m3-seg-item w-full flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer ${
                        isActive
                          ? 'bg-[var(--surface3)] text-[var(--amber)] font-semibold border border-[var(--amber)]/25'
                          : 'bg-[var(--surface2)]/40 text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span className="truncate">{genre}</span>
                      {count > 0 && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                            isActive
                              ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold'
                              : 'bg-[var(--surface)] text-[var(--text3)]'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Calibre-Web Series Navigation */}
            {seriesList && seriesList.length > 0 && (
              <div className="pt-2.5 border-t border-[var(--border)] space-y-1.5">
                <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-[var(--text3)] flex items-center justify-between">
                  <span>Series (Calibre)</span>
                  <Layers className="w-3 h-3 opacity-65 text-[var(--amber)]" />
                </div>
                <div className="space-y-1 max-h-[116px] overflow-y-auto pr-1">
                  {seriesList.map((s) => {
                    const filterId = `series:${s.name}`;
                    const isActive = currentFilter === filterId;
                    return (
                      <button
                        key={s.name}
                        type="button"
                        onClick={() => navigateAndClose(() => onFilterChange(filterId))}
                        className={`m3-seg-item w-full flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer ${
                          isActive
                            ? 'bg-[var(--surface3)] text-[var(--amber)] font-semibold border border-[var(--amber)]/25'
                            : 'bg-[var(--surface2)]/40 text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="truncate">{s.name}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                            isActive
                              ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold'
                              : 'bg-[var(--surface)] text-[var(--text3)]'
                          }`}
                        >
                          {s.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Reading Hub Quick Tools */}
            {(onOpenInsights || onOpenVocab) && (
              <div className="pt-2.5 border-t border-[var(--border)] space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-[var(--text3)] mb-1">
                  Reading Hub
                </div>
                {onOpenInsights && (
                  <button
                    type="button"
                    onClick={() => navigateAndClose(() => onOpenInsights())}
                    className="m3-seg-item w-full flex items-center justify-between px-3 py-2 text-xs font-medium bg-[var(--surface2)]/45 text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Reading Report & Stats</span>
                    </div>
                    <span className="text-[10px] text-[var(--amber)] font-mono font-bold">🔥 5d</span>
                  </button>
                )}
                {onOpenVocab && (
                  <button
                    type="button"
                    onClick={() => navigateAndClose(() => onOpenVocab())}
                    className="m3-seg-item w-full flex items-center justify-between px-3 py-2 text-xs font-medium bg-[var(--surface2)]/45 text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <GraduationCap className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>Vocabulary Vault</span>
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* 30-Day Bin Button */}
            {onOpenBin && (
              <div className="pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => navigateAndClose(() => onOpenBin())}
                  className={`m3-press w-full flex items-center justify-between px-3.5 py-2 rounded-full text-xs font-medium cursor-pointer ${
                    activePage === 'bin'
                      ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold border border-[var(--amber)]/30 shadow-2xs'
                      : 'text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)] border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Trash2 className={`w-4 h-4 ${activePage === 'bin' ? 'text-[var(--amber)]' : 'opacity-75'}`} />
                    <span>Bin</span>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-mono ${
                      activePage === 'bin'
                        ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold'
                        : 'bg-[var(--surface2)] text-[var(--text2)]'
                    }`}
                  >
                    {binCount}
                  </span>
                </button>
              </div>
            )}

            {/* Reading Challenge Card (M3 Expressive Tonal Card) */}
            <div className="pt-2.5 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => navigateAndClose(() => onOpenGoalModal())}
                className="m3-press w-full text-left p-3.5 rounded-[22px] bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber-dim)] group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--amber)] flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5" /> {readingGoal.year} Challenge
                  </span>
                  <span className="text-[11px] text-[var(--text2)] font-mono font-medium">
                    {completedCount}/{readingGoal.targetBooks}
                  </span>
                </div>
                <div className="relative w-full h-2 bg-[var(--surface)] rounded-full overflow-hidden mb-1.5 border border-[var(--border)] flex items-center">
                  <div
                    className="h-full bg-[var(--amber)] transition-all duration-500 ease-[cubic-bezier(0.2,0,0,1)] rounded-full"
                    style={{ width: `${goalPercent}%` }}
                  />
                  {goalPercent < 98 && (
                    <span className="absolute right-0.5 w-1 h-1 rounded-full bg-[var(--amber)]/50" />
                  )}
                </div>
                <p className="text-[10px] text-[var(--text3)] group-hover:text-[var(--text2)] transition-colors">
                  {goalPercent}% completed (
                  {readingGoal.targetBooks - completedCount > 0
                    ? `${readingGoal.targetBooks - completedCount} more to go`
                    : 'Goal reached! 🎉'}
                  )
                </p>
              </button>
            </div>
          </div>

          {/* Bottom Docked Action Bar (fixed, shrink-0) */}
          <div className="shrink-0 pt-1 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => navigateAndClose(() => onOpenAddModal())}
              title="Add book manually, search online, or drop EPUB/PDF/CBZ files"
              className="m3-morph-pill w-full min-h-[44px] py-2.5 px-4 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center justify-center gap-2 shadow-md hover:shadow-lg cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.75]" />
              <span>Add Book</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Petal Browser Floating Capsule Bottom Navigation Bar (Mobile) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 pointer-events-none px-3 pb-2.5"
      >
        <div className="pointer-events-auto mx-auto max-w-md bg-[var(--surface2)]/95 backdrop-blur-md border border-[var(--border2)] rounded-full px-2 py-1.5 flex items-center justify-around text-[10px] shadow-2xl">
          {/* Slot 1: All */}
          <button
            type="button"
            onClick={() => onFilterChange('all')}
            className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-full cursor-pointer ${
              activePage === 'library' && currentFilter === 'all'
                ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>All</span>
          </button>

          {/* Slot 2: Reading */}
          <button
            type="button"
            onClick={() => onFilterChange('reading')}
            className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-full cursor-pointer ${
              activePage === 'library' && currentFilter === 'reading'
                ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Reading</span>
          </button>

          {/* Slot 3: Flashcards & Word List */}
          {onOpenVocab ? (
            <button
              type="button"
              onClick={() => onOpenVocab()}
              className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2 rounded-full cursor-pointer ${
                activePage === 'vocab'
                  ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                  : 'text-[var(--text2)] hover:text-[var(--text)]'
              }`}
              title="Flashcards & Word List"
            >
              <GraduationCap
                className={`w-4 h-4 ${
                  activePage === 'vocab' ? 'text-[var(--amber)]' : 'text-[var(--amber)]/85'
                }`}
              />
              <span className="text-[10px]">Flashcards</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onFilterChange('planned')}
              className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-full cursor-pointer ${
                activePage === 'library' && currentFilter === 'planned'
                  ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                  : 'text-[var(--text2)]'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span>Want</span>
            </button>
          )}

          {/* Slot 4: Curated Lists Dedicated Page */}
          <button
            type="button"
            onClick={() => onOpenCurated?.()}
            className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2 rounded-full cursor-pointer ${
              activePage === 'curated' ||
              (activePage === 'library' && currentFilter.startsWith('shelf:'))
                ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <BookMarked className="w-4 h-4 text-[var(--amber)]" />
            <span>Curated</span>
          </button>

          {/* Slot 5: Genre Dedicated Page */}
          <button
            type="button"
            onClick={() => onOpenGenres?.()}
            className={`m3-press flex flex-col items-center gap-0.5 py-1 px-2 rounded-full cursor-pointer ${
              activePage === 'genres' ||
              (activePage === 'library' && currentFilter.startsWith('genre:'))
                ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-bold'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Tag className="w-4 h-4" />
            <span>Genre</span>
          </button>

          {/* Slot 6: Add Book Accent FAB Pill */}
          <button
            type="button"
            onClick={onOpenAddModal}
            aria-label="Add Book"
            className="m3-morph-pill flex items-center justify-center w-9 h-9 bg-[var(--amber)] text-[var(--amber-contrast)] font-bold shadow-md cursor-pointer"
          >
            <Plus className="w-4.5 h-4.5 stroke-[2.75]" />
          </button>
        </div>
      </nav>
    </>
  );
};
