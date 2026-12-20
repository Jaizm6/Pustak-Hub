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
  LayoutDashboard,
} from 'lucide-react';
import { PushtakLogo, PushtakBrandWordmark } from './PushtakLogo';

export type LibraryViewMode = 'dashboard' | 'shelves' | 'grid' | 'list' | 'hubs';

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
    <header className="sticky top-0 z-20 min-h-[var(--header-h,48px)] pt-[env(safe-area-inset-top,0px)] pl-[max(0.25rem,env(safe-area-inset-left,0px))] pr-[max(0.25rem,env(safe-area-inset-right,0px))] bg-[var(--bg)] border-b border-[var(--border)]/70 flex items-center justify-between gap-1 select-none min-w-0 overflow-hidden">
      {/* Top-Left Navigation Slot */}
      <div className="flex items-center gap-0.5 sm:gap-1.5 min-w-0 shrink-0">
        {canGoBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            title="Go Back"
            aria-label="Go Back"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--amber)] hover:bg-[var(--surface2)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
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
          } lg:hidden m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full items-center justify-center text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)] transition-colors cursor-pointer flex-shrink-0`}
        >
          <Menu className="w-5 h-5 stroke-[2]" />
        </button>
        <div
          className={`items-center gap-1.5 min-w-0 lg:pl-2 ${
            isSearchExpanded ? 'hidden sm:flex' : 'flex'
          }`}
        >
          <PushtakLogo variant="tile" className="w-7 h-7 shrink-0" />
          <h2 className="font-serif-title text-[16px] font-bold text-[var(--text)] tracking-tight whitespace-nowrap shrink-0">
            <PushtakBrandWordmark />
          </h2>
        </div>
        {title !== 'Pustak Hub' && (
          <span className="text-[12px] font-medium text-[var(--text3)] border-l border-[var(--border2)] pl-2 ml-1 truncate hidden md:inline-block">
            {title}
          </span>
        )}
      </div>

      {/* Right Controls Container — Fits cleanly inside 360px with 44x44 hit targets and zero clipping */}
      <div
        className={`flex items-center gap-0 sm:gap-0.5 min-w-0 ${
          isSearchExpanded ? 'flex-1 sm:flex-initial justify-end' : 'flex-shrink-0'
        }`}
      >
        {/* Search Expansion Container */}
        {isSearchExpanded ? (
          <div className="m3-animate-in flex items-center gap-1.5 bg-[var(--surface2)] border border-[var(--amber)]/60 rounded-full pl-3 pr-1 min-h-[40px] flex-1 max-w-full sm:flex-none sm:w-64 shadow-sm min-w-0">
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
              className="bg-transparent text-[13px] text-[var(--text)] placeholder-[var(--text3)] outline-none w-full min-w-0 [&::-webkit-search-cancel-button]:hidden"
            />
            <button
              type="button"
              onClick={() => {
                setIsSearchExpanded(false);
                if (searchQuery) onSearchChange('');
              }}
              aria-label="Clear and close search"
              className="m3-press min-w-[44px] min-h-[44px] -mr-1.5 rounded-full text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer shrink-0"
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
            className={`m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              searchQuery
                ? 'bg-[var(--amber)]/15 text-[var(--amber)]'
                : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]'
            }`}
          >
            <Search className="w-[18px] h-[18px]" />
          </button>
        )}

        {/* ISBN Barcode Scanner Button (Tablet/Desktop) */}
        {onOpenIsbnScanner && (
          <button
            onClick={onOpenIsbnScanner}
            title="Scan ISBN Barcode"
            aria-label="Scan ISBN Barcode"
            className="hidden sm:flex m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] items-center justify-center transition-colors cursor-pointer shrink-0"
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
            className="hidden md:flex m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <QuoteIcon className="w-[17px] h-[17px]" />
          </button>
        )}

        {/* View cycle kept on md+ only to eliminate duplicate view toolbar on mobile */}
        <button
          onClick={() => {
            const order: LibraryViewMode[] = ['dashboard', 'shelves', 'grid', 'list', 'hubs'];
            const next = order[(order.indexOf(viewMode) + 1) % order.length];
            onViewModeChange(next);
          }}
          title={`Current layout: ${viewMode.toUpperCase()} — Click to cycle`}
          aria-label="Cycle Library View Mode"
          className="hidden md:flex m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          {viewMode === 'dashboard' && <LayoutDashboard className="w-[18px] h-[18px]" />}
          {viewMode === 'shelves' && <Library className="w-[18px] h-[18px]" />}
          {viewMode === 'grid' && <LayoutGrid className="w-[18px] h-[18px]" />}
          {viewMode === 'list' && <List className="w-[18px] h-[18px]" />}
          {viewMode === 'hubs' && <Users className="w-[18px] h-[18px]" />}
        </button>

        {/* Filter & Sort Toggle Button */}
        <button
          onClick={onToggleFilterPanel}
          title="Filter & Sort Library"
          aria-label="Filter & Sort Library"
          className={`m3-press min-w-[44px] min-h-[44px] h-11 px-1.5 rounded-full flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
            isFilterPanelOpen || activeFilterCount > 0
              ? 'bg-[var(--amber)]/15 text-[var(--amber)] font-semibold'
              : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)]'
          }`}
        >
          <SlidersHorizontal className="w-[17px] h-[17px]" />
          {activeFilterCount > 0 && (
            <span className="w-4 h-4 bg-[var(--amber)] text-[var(--amber-contrast)] rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Settings Button */}
        <button
          type="button"
          onClick={() => onOpenSettings()}
          title="Settings & Backup"
          aria-label="Open Settings"
          className={`${
            isSearchExpanded ? 'hidden sm:flex' : 'flex'
          } relative m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)] items-center justify-center transition-colors cursor-pointer shrink-0`}
        >
          <Settings className="w-[18px] h-[18px]" />
          {hasAppUpdate && (
            <span
              aria-label="Update available"
              className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-[var(--amber)] ring-2 ring-[var(--surface)]"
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
            } m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--amber)] hover:bg-[var(--surface2)] items-center justify-center transition-colors cursor-pointer shrink-0`}
          >
            <UserIcon className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
});

Topbar.displayName = 'Topbar';
