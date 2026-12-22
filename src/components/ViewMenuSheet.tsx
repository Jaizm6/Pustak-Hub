import React, { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, LayoutGrid, List } from 'lucide-react';
import type { LibraryViewMode } from './Topbar';

export interface ViewMenuOption {
  id: 'grid' | 'list';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const LIBRARY_VIEW_OPTIONS: readonly ViewMenuOption[] = [
  { id: 'grid', label: 'Poster', icon: LayoutGrid },
  { id: 'list', label: 'List', icon: List },
] as const;

interface ViewMenuSheetProps {
  isOpen: boolean;
  viewMode: LibraryViewMode;
  anchorRef?: React.RefObject<HTMLElement | null>;
  onSelectViewMode: (mode: 'grid' | 'list') => void;
  onClose: () => void;
}

const DROPDOWN_WIDTH = 152;
const ESTIMATED_HEIGHT = 104;
const VIEWPORT_MARGIN = 8;

/**
 * Compact anchored dropdown (portal to document.body, ~150px wide, no dim overlay,
 * NOT a bottom sheet). Only exposes Poster & List for the Library page.
 * Opens downward when space allows, otherwise flips upward.
 * Closes on selection, outside tap, browser back, or Escape.
 */
export const ViewMenuSheet: React.FC<ViewMenuSheetProps> = ({
  isOpen,
  viewMode,
  anchorRef,
  onSelectViewMode,
  onClose,
}) => {
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    openUp: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      setCoords(null);
      return;
    }
    const updatePosition = () => {
      const anchor = anchorRef?.current;
      if (!anchor) {
        setCoords({ top: 112, right: 12, openUp: false });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN;
      const openUp = spaceBelow < ESTIMATED_HEIGHT && rect.top - VIEWPORT_MARGIN >= ESTIMATED_HEIGHT;
      const right = Math.max(VIEWPORT_MARGIN, Math.round(vw - rect.right));

      if (openUp) {
        setCoords({
          bottom: Math.max(VIEWPORT_MARGIN, Math.round(vh - rect.top + 6)),
          right,
          openUp: true,
        });
      } else {
        setCoords({
          top: Math.max(VIEWPORT_MARGIN, Math.round(rect.bottom + 6)),
          right,
          openUp: false,
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, anchorRef]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    const handlePopState = () => {
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined' || !coords) return null;

  return createPortal(
    <>
      {/* Transparent click-outside layer (no dim overlay) */}
      <div
        aria-hidden="true"
        data-view-dropdown-backdrop="true"
        className="fixed inset-0 z-[139] bg-transparent"
        onMouseDown={(e) => {
          e.preventDefault();
          onClose();
        }}
        onTouchStart={() => {
          onClose();
        }}
      />
      <div
        role="menu"
        aria-label="Library view"
        data-view-menu-dropdown="true"
        data-open-up={coords.openUp ? 'true' : 'false'}
        style={{
          position: 'fixed',
          top: coords.top,
          bottom: coords.bottom,
          right: coords.right,
          width: `${DROPDOWN_WIDTH}px`,
          transformOrigin: coords.openUp ? 'bottom right' : 'top right',
        }}
        className="view-dropdown-panel z-[140] rounded-[14px] bg-[var(--surface)] border border-[var(--border)] shadow-[0_12px_32px_rgba(0,0,0,0.28)] p-1.5"
      >
        {LIBRARY_VIEW_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = viewMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => {
                onSelectViewMode(opt.id);
                onClose();
              }}
              className={`m3-press w-full min-h-[42px] px-2.5 py-2 rounded-[10px] flex items-center justify-between gap-2 text-left cursor-pointer ${
                active
                  ? 'bg-[var(--surface2)] text-[var(--amber)]'
                  : 'text-[var(--text)] hover:bg-[var(--surface2)]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[13px] font-semibold truncate">{opt.label}</span>
              </span>
              {active && <Check className="w-4 h-4 text-[var(--amber)] shrink-0" />}
            </button>
          );
        })}
      </div>
    </>,
    document.body
  );
};
