import React, { useState } from 'react';
import {
  Search,
  LayoutGrid,
  List,
  Settings,
  SlidersHorizontal,
  X,
  Menu,
  Scan,
  User as UserIcon,
} from 'lucide-react';
import { PushtakLogo, useAppLogo } from './PushtakLogo';

interface TopbarProps {
  title: string;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  viewMode: 'grid' | 'list';
  onViewModeChange: (mode: 'grid' | 'list') => void;
  onOpenSettings: (screen?: 'main' | 'sync' | 'theme' | 'report' | 'storage' | 'about') => void;
  onOpenVocab: () => void;
  onOpenIsbnScanner?: () => void;
  onOpenAuthModal?: () => void;
  isFilterPanelOpen: boolean;
  onToggleFilterPanel: () => void;
  activeFilterCount: number;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

export const Topbar: React.FC<TopbarProps> = ({
  title,
  searchQuery,
  onSearchChange,
  viewMode,
  onViewModeChange,
  onOpenSettings,
  onOpenIsbnScanner,
  onOpenAuthModal,
  isFilterPanelOpen,
  onToggleFilterPanel,
  activeFilterCount,
  isSidebarOpen,
  onToggleSidebar,
}) => {
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const activeLogo = useAppLogo();

  return (
    <header className="sticky top-0 z-20 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)] pl-2 sm:pl-3 pr-3 sm:pr-5 py-2 sm:py-2.5 flex items-center justify-between gap-2 select-none min-w-0">
      {/* Pushtak-Hub Branding on Topbar */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        <button
          onClick={onToggleSidebar}
          title={isSidebarOpen ? 'Toggle Left Panel' : 'Open Left Panel'}
          aria-label="Toggle Sidebar Menu"
          className="m3-press p-2 rounded-2xl text-[var(--amber)] hover:bg-[var(--surface2)] active:rounded-full cursor-pointer flex-shrink-0"
        >
          <Menu className="w-5 h-5 stroke-[2.2]" />
        </button>
        <PushtakLogo variant="tile" className="w-8 h-8 sm:w-9 sm:h-9" />
        <h2 className="font-serif-title text-base sm:text-xl font-bold text-[var(--text)] tracking-tight truncate">
          Pushtak-
          <span
            className="transition-colors duration-200"
            style={{ color: activeLogo.accent }}
          >
            Hub
          </span>
        </h2>
        {title !== 'Pushtak-Hub' && title !== 'Pustak Hub' && (
          <span className="text-xs sm:text-sm font-medium text-[var(--text2)] border-l border-[var(--border)] pl-2.5 ml-0.5 truncate hidden sm:inline-block">
            {title}
          </span>
        )}
      </div>

      {/* Right Controls Container */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
        {/* Search Expansion Container (M3 Capsule Search) */}
        {isSearchExpanded ? (
          <div className="m3-animate-in flex items-center gap-1.5 bg-[var(--surface2)] border border-[var(--amber)] rounded-full px-3 py-1.5 w-44 sm:w-64 shadow-xs">
            <Search className="w-3.5 h-3.5 text-[var(--amber)] flex-shrink-0" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search library..."
              className="bg-transparent text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none w-full min-w-0"
            />
            <button
              onClick={() => {
                setIsSearchExpanded(false);
                if (searchQuery) onSearchChange('');
              }}
              className="m3-press p-0.5 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            onClick={() => setIsSearchExpanded(true)}
            title="Search Books"
            className={`m3-press p-2 sm:p-2.5 border rounded-2xl hover:rounded-full flex items-center justify-center cursor-pointer ${
              searchQuery
                ? 'bg-[var(--amber)]/18 border-[var(--amber)] text-[var(--amber)] rounded-full'
                : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface3)]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>
        )}

        {/* Connected Button Group for Quick Utilities */}
        <div className="flex items-center gap-1 bg-[var(--surface2)]/70 p-0.5 rounded-[18px] border border-[var(--border)]">
          {/* ISBN Barcode Scanner Button */}
          {onOpenIsbnScanner && (
            <button
              onClick={onOpenIsbnScanner}
              title="Scan ISBN Barcode"
              aria-label="Scan ISBN Barcode"
              className="m3-press p-1.5 sm:p-2 hover:bg-[var(--surface3)] rounded-xl hover:rounded-2xl text-[var(--amber)] flex items-center justify-center cursor-pointer"
            >
              <Scan className="w-4 h-4" />
            </button>
          )}

          {/* Single View Mode Toggle Button */}
          <button
            onClick={() => onViewModeChange(viewMode === 'grid' ? 'list' : 'grid')}
            title={viewMode === 'grid' ? 'Switch to List View' : 'Switch to Grid View'}
            aria-label="Toggle View Mode"
            className="m3-press p-1.5 sm:p-2 hover:bg-[var(--surface3)] rounded-xl hover:rounded-2xl text-[var(--amber)] flex items-center justify-center cursor-pointer"
          >
            {viewMode === 'grid' ? (
              <LayoutGrid className="w-4 h-4" />
            ) : (
              <List className="w-4 h-4" />
            )}
          </button>

          {/* Filter & Sort Toggle Button */}
          <button
            onClick={onToggleFilterPanel}
            title="Filter & Sort Library"
            className={`m3-press p-1.5 sm:p-2 rounded-xl hover:rounded-2xl flex items-center gap-1 cursor-pointer ${
              isFilterPanelOpen || activeFilterCount > 0
                ? 'bg-[var(--amber)]/20 text-[var(--amber)] font-bold rounded-2xl'
                : 'text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface3)]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="w-4 h-4 bg-[var(--amber)] text-[var(--amber-contrast)] rounded-full text-[9px] font-black flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Settings Button */}
        <button
          onClick={() => onOpenSettings()}
          title="Settings & Backup"
          aria-label="Open Settings"
          className="m3-press p-2 sm:p-2.5 bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber-dim)] hover:bg-[var(--surface3)] rounded-2xl hover:rounded-full text-[var(--amber)] flex items-center justify-center cursor-pointer shadow-2xs"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* User Account & Cloud Sync Button */}
        {onOpenAuthModal && (
          <button
            onClick={onOpenAuthModal}
            title="User Account & Cloud Sync"
            aria-label="User Account & Cloud Sync"
            className="m3-press p-2 sm:p-2.5 bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber)] hover:bg-[var(--surface3)] rounded-full text-[var(--amber)] flex items-center justify-center cursor-pointer shadow-2xs"
          >
            <UserIcon className="w-4 h-4" />
          </button>
        )}
      </div>
    </header>
  );
};
