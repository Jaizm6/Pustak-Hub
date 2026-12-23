import React from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, X } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import {
  DASHBOARD_CARDS,
  type DashboardCardId,
  type DashboardSettings,
  getDefaultDashboardSettings,
  moveDashboardCard,
  toggleDashboardCard,
} from '../utils/dashboardSettings';

interface DashboardCustomizeSheetProps {
  isOpen: boolean;
  settings: DashboardSettings;
  onChange: (next: DashboardSettings) => void;
  onClose: () => void;
}

const CARD_META_MAP = new Map(DASHBOARD_CARDS.map((c) => [c.id, c]));

export const DashboardCustomizeSheet: React.FC<DashboardCustomizeSheetProps> = ({
  isOpen,
  settings,
  onChange,
  onClose,
}) => {
  if (!isOpen || typeof document === 'undefined') return null;

  const hiddenSet = new Set<DashboardCardId>(settings.hiddenCards);
  const visibleCount = settings.cardOrder.length - hiddenSet.size;

  return createPortal(
    <BottomSheet
      onClose={onClose}
      ariaLabel="Customize dashboard cards"
      zIndexClassName="z-[150]"
      maxWidthClassName="max-w-md"
      dataAttr={{ 'data-dashboard-customize-sheet': 'true' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Customize dashboard"
        className="bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[82vh] flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="font-serif-title font-bold text-[15px] text-[var(--text)]">
              Customize Dashboard
            </h2>
            <p className="text-[11px] text-[var(--text3)] tabular-nums">
              {visibleCount} of {settings.cardOrder.length} cards visible · Stored on this device only
            </p>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const defaults = getDefaultDashboardSettings();
                onChange({
                  ...defaults,
                  startPage: settings.startPage,
                  openOnDashboard: settings.openOnDashboard,
                  weekStart: settings.weekStart,
                });
              }}
              aria-label="Reset dashboard layout"
              title="Reset order & visibility"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text2)] hover:text-[var(--amber)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close customize dashboard"
              className="m3-press min-w-[44px] min-h-[44px] w-11 h-11 -mr-2 rounded-full text-[var(--text2)] hover:bg-[var(--surface2)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Ordered Card List */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {settings.cardOrder.map((cardId, idx) => {
            const meta = CARD_META_MAP.get(cardId);
            if (!meta) return null;
            const isHidden = hiddenSet.has(cardId);
            const isFirst = idx === 0;
            const isLast = idx === settings.cardOrder.length - 1;

            return (
              <div
                key={cardId}
                className={`px-2.5 py-1.5 rounded-[14px] border flex items-center justify-between gap-2 transition-opacity ${
                  isHidden
                    ? 'bg-[var(--bg)]/40 border-[var(--border)]/50 opacity-65'
                    : 'bg-[var(--surface2)]/70 border-[var(--border)]'
                }`}
              >
                <div className="min-w-0 flex-1 pl-1">
                  <div className="text-[13px] font-bold text-[var(--text)] truncate leading-tight">
                    {meta.label}
                  </div>
                  <div className="text-[11px] text-[var(--text3)] truncate">{meta.description}</div>
                </div>

                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    disabled={isFirst}
                    onClick={() => onChange(moveDashboardCard(settings, cardId, -1))}
                    aria-label={`Move ${meta.label} up`}
                    className="m3-press min-w-[44px] min-h-[44px] w-10 h-11 rounded-full text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface3)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isLast}
                    onClick={() => onChange(moveDashboardCard(settings, cardId, 1))}
                    aria-label={`Move ${meta.label} down`}
                    className="m3-press min-w-[44px] min-h-[44px] w-10 h-11 rounded-full text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface3)] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-default"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isHidden}
                    aria-label={isHidden ? `Show ${meta.label}` : `Hide ${meta.label}`}
                    onClick={() => onChange(toggleDashboardCard(settings, cardId))}
                    className={`m3-press min-w-[44px] min-h-[44px] w-10 h-11 rounded-full flex items-center justify-center cursor-pointer ${
                      isHidden
                        ? 'text-[var(--text3)] hover:bg-[var(--surface3)]'
                        : 'text-[var(--amber)] hover:bg-[var(--amber)]/15'
                    }`}
                  >
                    {isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </BottomSheet>,
    document.body
  );
};
