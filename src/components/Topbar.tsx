import React, { useState, useEffect, useRef, memo } from 'react';
import {
  ArrowLeft,
  Search,
  LayoutGrid,
  List,
  Users,
  Settings,
  SlidersHorizontal,
  X,
  Menu,
  Scan,
  User as UserIcon,
  Quote as QuoteIcon,
  Library,
} from 'lucide-react';
import { PushtakLogo, PushtakBrandWordmark } from './PushtakLogo';

export type LibraryViewMode = 'shelves' | 'grid' | 'list' | 'hubs';

interface TopbarProps {
  title: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  onOpenSettings: (screen?: 'main' | 'sync' | 'theme' | 'report' | 'storage' | 'updates' | 'about') => void;
  onOpenVocab: () => void;
  onOpenQuotesHub?: () => void;
  onOpenIsbnScanner?: () => void;
  onOpenAuthModal?: () => void;
  isFilterPanelOpen: boolean;
  onToggleFilterPanel: () => void;
  activeFilterCount: number;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  canGoBack?: boolean;
  onBack?: () => void;
  hasAppUpdate?: boolean;
}

export const Topbar: React.FC<TopbarProps> = memo(({
  title,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  onOpenSettings,
  onOpenQuotesHub,
  onOpenIsbnScanner,
  onOpenAuthModal,
  isFilterPanelOpen,
  onToggleFilterPanel,
  activeFilterCount,
  isSidebarOpen,
  onToggleSidebar,
  canGoBack = false,
  onBack,
  hasAppUpdate = false,
}) => {
  const [isSearchExpanded, setIsSearchExpanded] = useState(() => searchQuery.trim().length > 0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const prevSearchQueryRef = useRef(searchQuery);

  useEffect(() => {
    const prev = prevSearchQueryRef.current;
    prevSearchQueryRef.current = searchQuery;

    if (searchQuery.trim().length > 0 && prev.trim().length === 0) {
      setIsSearchExpanded(true);
    } else if (
      searchQuery === '' &&
      prev !== '' &&
      typeof document !== 'undefined' &&
      document.activeElement !== searchInputRef.current
    ) {
      setIsSearchExpanded(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    if (!isSearchExpanded) return;
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [isSearchExpanded]);

  return (
    <header className="sticky top-0 z-20 h-14 bg-[var(--bg)]/95 border-b border-[var(--border)]/70 px-2 sm:px-4 flex items-center justify-between gap-1 sm:gap-2 select-none min-w-0 overflow-hidden">
      {/* Top-Left Navigation Slot (Consistent <- Back when opened/filtered, plus Menu Drawer toggle) */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
        {canGoBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            title="Go Back"
            aria-label="Go Back"
            className="m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
          </button>
        )}
        <button
          onClick={onToggleSidebar}
          title={isSidebarOpen ? 'Toggle Left Panel' : 'Open Left Panel'}
          aria-label="Toggle Sidebar Menu"
          className={`${
            canGoBack ? 'hidden sm:flex' : 'flex'
          } m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full items-center justify-center text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]/80 transition-colors cursor-pointer flex-shrink-0`}
        >
          <Menu className="w-5 h-5 stroke-[2]" />
        </button>
        <div
          className={`items-center gap-1.5 sm:gap-2 min-w-0 ${
            isSearchExpanded ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <PushtakLogo variant="tile" className="w-7 h-7 sm:w-8.5 sm:h-8.5 shrink-0" />
          <h2 className="font-serif-title text-[15px] sm:text-[19px] font-bold text-[var(--text)] tracking-tight whitespace-nowrap shrink-0">
            <PushtakBrandWordmark />
          </h2>
        </div>
        {title !== 'Pustak Hub' && (
          <span className="text-xs sm:text-[13px] font-medium text-[var(--text3)] border-l border-[var(--border2)] pl-2.5 ml-0.5 truncate hidden md:inline-block">
            {title}
          </span>
        )}
      </div>

      {/* Right Controls Container — Fits cleanly inside 360px+ mobile with zero right-edge clipping */}
      <div
        className={`flex items-center gap-0.5 sm:gap-1 min-w-0 ${
          isSearchExpanded ? 'flex-1 sm:flex-initial justify-end' : 'flex-shrink-0'
        }`}
      >
        {/* Search Expansion Container (M3 Frosted Capsule Search) */}
        {isSearchExpanded ? (
          <div className="m3-animate-in flex items-center gap-1.5 bg-[var(--surface2)]/90 border border-[var(--amber)]/60 rounded-full px-3 py-1.5 flex-1 max-w-full sm:flex-none sm:w-64 shadow-sm min-w-0">
            <Search className="w-3.5 h-3.5 text-[var(--amber)] flex-shrink-0" />
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsSearchExpanded(false);
                  if (searchQuery) onSearchChange('');
                } else if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search title, author, genre..."
              aria-label="Search library"
              className="bg-transparent text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none w-full min-w-0 [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="button"
              onClick={() => {
                setIsSearchExpanded(false);
                if (searchQuery) onSearchChange('');
              }}
              aria-label="Clear and close search"
              className="m3-press p-0.5 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsSearchExpanded(true)}
            title="Search Books"
            aria-label="Search Books"
            className={`m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              searchQuery
                ? 'bg-[var(--amber)]/18 text-[var(--amber)]'
                : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]/80'
            }`}
          >
            <Search className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
          </button>
        )}

        {/* ISBN Barcode Scanner Button (Desktop/Tablet; mobile uses Add Book / FAB) */}
        {onOpenIsbnScanner && (
          <button
            onClick={onOpenIsbnScanner}
            title="Scan ISBN Barcode"
            aria-label="Scan ISBN Barcode"
            className="hidden sm:flex m3-press w-9 h-9 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)]/80 items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Scan className="w-[18px] h-[18px]" />
          </button>
        )}

        {/* Quotes & Citations Hub Quick Button */}
        {onOpenQuotesHub && (
          <button
            onClick={onOpenQuotesHub}
            title="Open Global Quotes & Citations Hub"
            aria-label="Open Global Quotes & Citations Hub"
            className="hidden md:flex m3-press w-9 h-9 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)]/80 items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <QuoteIcon className="w-[17px] h-[17px]" />
          </button>
        )}

        {/* 4-Mode View Cycle Button (Shelves · Poster · List · Hubs) */}
        <button
          onClick={() => {
            const order: LibraryViewMode[] = ['shelves', 'grid', 'list', 'hubs'];
            const next = order[(order.indexOf(viewMode) + 1) % order.length];
            onViewModeChange(next);
          }}
          title={`Current layout: ${viewMode.toUpperCase()} — Click to cycle (Shelves · Poster · List · Hubs)`}
          aria-label="Cycle Library View Mode"
          className="m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)]/80 flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          {viewMode === 'shelves' && <Library className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />}
          {viewMode === 'grid' && <LayoutGrid className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />}
          {viewMode === 'list' && <List className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />}
          {viewMode === 'hubs' && <Users className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />}
        </button>

        {/* Filter & Sort Toggle Button */}
        <button
          onClick={onToggleFilterPanel}
          title="Filter & Sort Library"
          aria-label="Filter & Sort Library"
          className={`m3-press h-8 sm:h-9 min-w-[32px] sm:min-w-[36px] px-1.5 sm:px-2 rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
            isFilterPanelOpen || activeFilterCount > 0
              ? 'bg-[var(--amber)]/18 text-[var(--amber)] font-semibold'
              : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]/80'
          }`}
        >
          <SlidersHorizontal className="w-[16px] h-[16px] sm:w-[17px] sm:h-[17px]" />
          {activeFilterCount > 0 && (
            <span className="w-4 h-4 bg-[var(--amber)] text-[var(--amber-contrast)] rounded-full text-[9px] font-black flex items-center justify-center tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Subtle Hairline Divider */}
        <div className="hidden sm:block w-px h-5 bg-[var(--border2)] mx-1" />

        {/* Settings Button */}
        <button
          type="button"
          onClick={() => onOpenSettings()}
          title="Settings & Backup"
          aria-label="Open Settings"
          className={`${
            isSearchExpanded ? 'hidden sm:flex' : 'flex'
          } relative m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]/80 items-center justify-center transition-colors cursor-pointer shrink-0`}
        >
          <Settings className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
          {hasAppUpdate && (
            <span
              aria-label="Update available"
              className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--amber)] ring-2 ring-[var(--surface)]"
            />
          )}
        </button>

        {/* User Account & Cloud Sync Button */}
        {onOpenAuthModal && (
          <button
            type="button"
            onClick={onOpenAuthModal}
            title="User Account & Cloud Sync"
            aria-label="User Account & Cloud Sync"
            className={`${
              isSearchExpanded ? 'hidden sm:flex' : 'flex'
            } m3-press w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[var(--surface2)]/80 hover:bg-[var(--surface3)] border border-[var(--border2)] text-[var(--amber)] items-center justify-center transition-colors cursor-pointer shrink-0 ml-0.5`}
          >
            <UserIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        )}
      </div>
    </header>
  );
});

Topbar.displayName = 'Topbar';
