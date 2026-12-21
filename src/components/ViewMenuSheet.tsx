import React from 'react';
import { createPortal } from 'react-dom';
import { Check, LayoutDashboard, LayoutGrid, Library, List, Users, X } from 'lucide-react';
import type { LibraryViewMode } from './Topbar';
import { BottomSheet } from './BottomSheet';
import { preloadAuthorSeriesHubsView, preloadDashboardView } from '../utils/preloadChunks';

interface ViewMenuSheetProps {
  isOpen: boolean;
  viewMode: LibraryViewMode;
  onSelectViewMode: (mode: LibraryViewMode) => void;
  onClose: () => void;
}

const VIEW_OPTIONS: Array<{
  id: LibraryViewMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', description: 'Reading streak, pace, picks & activity', icon: LayoutDashboard },
  { id: 'shelves', label: 'Shelves', description: 'Grouped wooden reading shelves', icon: Library },
  { id: 'grid', label: 'Poster', description: 'Compact 5:7 cover grid', icon: LayoutGrid },
  { id: 'list', label: 'List', description: 'Dense rows with status & progress', icon: List },
  { id: 'hubs', label: 'Hubs', description: 'Grouped by author & series', icon: Users },
];

export const ViewMenuSheet: React.FC<ViewMenuSheetProps> = ({
  isOpen,
  viewMode,
  onSelectViewMode,
  onClose,
}) => {
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <BottomSheet
      onClose={onClose}
      ariaLabel="Choose library view"
      zIndexClassName="z-[140]"
      maxWidthClassName="max-w-md"
      dataAttr={{ 'data-view-menu-sheet': 'true' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Library view"
        className="bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2">
          <h2 className="font-serif-title font-bold text-[15px] text-[var(--text)]">Library view</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close view menu"
            className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 -mr-2 rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-2.5 space-y-1">
          {VIEW_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = viewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onPointerDown={() => {
                  if (opt.id === 'dashboard') void preloadDashboardView();
                  else if (opt.id === 'hubs') void preloadAuthorSeriesHubsView();
                }}
                onTouchStart={() => {
                  if (opt.id === 'dashboard') void preloadDashboardView();
                  else if (opt.id === 'hubs') void preloadAuthorSeriesHubsView();
                }}
                onClick={() => {
                  onSelectViewMode(opt.id);
                  onClose();
                }}
                className={`m3-press w-full min-h-[48px] px-3 py-2 rounded-[14px] flex items-center justify-between gap-3 text-left cursor-pointer border ${
                  active
                    ? 'bg-[var(--surface2)] border-[var(--amber)]/50 text-[var(--amber)]'
                    : 'bg-transparent border-transparent hover:bg-[var(--surface2)] text-[var(--text)]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      active ? 'bg-[var(--amber)]/15 text-[var(--amber)]' : 'bg-[var(--surface2)] text-[var(--text2)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold leading-tight">{opt.label}</span>
                    <span className="block text-[11px] text-[var(--text3)] truncate">{opt.description}</span>
                  </span>
                </span>
                {active && <Check className="w-4 h-4 text-[var(--amber)] shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>,
    document.body
  );
};
