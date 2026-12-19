import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, History, Minus, Plus, RotateCcw, X } from 'lucide-react';
import type { Book, BookStatus, ProgressLogEntry } from '../types/book';
import {
  applyProgressUndo,
  BookProgressChange,
  getBookProgressPercent,
  updateBookProgress,
  UpdateBookProgressResult,
} from '../utils/bookProgress';
import { triggerCompletionCelebration } from '../utils/completionParticles';
import { BottomSheet } from './BottomSheet';

export type ShowToastFn = (
  msg: string,
  options?: {
    durationMs?: number;
    actionLabel?: string;
    onAction?: () => void;
  }
) => void;

interface UpdateProgressSheetProps {
  book: Book | null;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
}

const STATUS_LABEL: Record<BookStatus, string> = {
  reading: 'Reading',
  planned: 'To Read',
  completed: 'Finished',
  paused: 'On Hold',
  abandoned: 'Dropped',
};

function toSafeNonNegInt(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num);
}

function getSafeHistory(book: Book): ProgressLogEntry[] {
  if (!Array.isArray(book.progressLog)) return [];
  return book.progressLog
    .filter(
      (entry): entry is ProgressLogEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        typeof entry.at === 'number' &&
        typeof entry.from === 'number' &&
        typeof entry.to === 'number'
    )
    .reverse();
}

function formatValueLabel(totalPages: number, pages: number, percent: number): string {
  const safeTotal = toSafeNonNegInt(totalPages);
  if (safeTotal > 0) {
    return `${toSafeNonNegInt(pages)} / ${safeTotal} pages (${percent}%)`;
  }
  return `${percent}%`;
}

function formatHistoryTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

interface ProgressSheetErrorBoundaryProps {
  onClose: () => void;
  resetKey: string;
  children: React.ReactNode;
}

interface ProgressSheetErrorBoundaryState {
  hasError: boolean;
}

export class ProgressSheetErrorBoundary extends React.Component<
  ProgressSheetErrorBoundaryProps,
  ProgressSheetErrorBoundaryState
> {
  constructor(props: ProgressSheetErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ProgressSheetErrorBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ProgressSheetErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          onClick={(e) => e.stopPropagation()}
          role="alertdialog"
          aria-modal="true"
          className="bg-[var(--surface)] border border-[var(--border)] rounded-[24px] w-full max-w-sm p-5 shadow-2xl space-y-4 text-center"
        >
          <div className="mx-auto w-10 h-10 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[var(--text)]">
            Couldn&apos;t open progress sheet
          </p>
          <button
            type="button"
            onClick={this.props.onClose}
            className="m3-press w-full h-10 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
          >
            Close
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export const UpdateProgressSheetContent: React.FC<{
  book: Book;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
}> = ({ book, onClose, onUpdateBook, showToast }) => {
  const safeBookTotal = toSafeNonNegInt(book.totalPages);
  const safeBookPages =
    safeBookTotal > 0 ? Math.min(safeBookTotal, toSafeNonNegInt(book.pagesRead)) : 0;
  const safeBookPercent = getBookProgressPercent({
    pagesRead: safeBookPages,
    totalPages: safeBookTotal,
    progressPercent:
      typeof book.progressPercent === 'number' && Number.isFinite(book.progressPercent)
        ? book.progressPercent
        : undefined,
  });

  const [draftTotalPages, setDraftTotalPages] = useState<number>(safeBookTotal);
  const [draftPages, setDraftPages] = useState<number>(safeBookPages);
  const [draftPercent, setDraftPercent] = useState<number>(safeBookPercent);
  const [pendingConfirm, setPendingConfirm] = useState<{
    change: BookProgressChange;
    result: UpdateBookProgressResult;
    label: string;
  } | null>(null);

  useEffect(() => {
    setDraftTotalPages(safeBookTotal);
    setDraftPages(safeBookPages);
    setDraftPercent(safeBookPercent);
    setPendingConfirm(null);
  }, [book.id, safeBookTotal, safeBookPages, safeBookPercent]);

  const hasKnownTotal = draftTotalPages > 0;
  const displayPercent = hasKnownTotal
    ? Math.max(0, Math.min(100, Math.round((draftPages / draftTotalPages) * 100)))
    : Math.max(0, Math.min(100, Math.round(draftPercent)));

  const handleStep = (delta: number) => {
    setPendingConfirm(null);
    if (hasKnownTotal) {
      const next = Math.max(0, Math.min(draftTotalPages, draftPages + delta));
      setDraftPages(next);
      setDraftPercent(Math.round((next / draftTotalPages) * 100));
    } else {
      const next = Math.max(0, Math.min(100, draftPercent + delta));
      setDraftPercent(next);
    }
  };

  const handleSliderChange = (raw: number) => {
    setPendingConfirm(null);
    const safeRaw = Number.isFinite(raw) ? raw : 0;
    if (hasKnownTotal) {
      const next = Math.max(0, Math.min(draftTotalPages, Math.round(safeRaw)));
      setDraftPages(next);
      setDraftPercent(Math.round((next / draftTotalPages) * 100));
    } else {
      const next = Math.max(0, Math.min(100, Math.round(safeRaw)));
      setDraftPercent(next);
    }
  };

  const handleTotalPagesInput = (rawStr: string) => {
    setPendingConfirm(null);
    const parsed = rawStr.trim() === '' ? 0 : Math.max(0, parseInt(rawStr, 10) || 0);
    setDraftTotalPages(parsed);
    if (parsed > 0) {
      const nextPages =
        draftTotalPages <= 0 && draftPercent > 0
          ? Math.round((draftPercent / 100) * parsed)
          : Math.min(parsed, draftPages);
      setDraftPages(nextPages);
      setDraftPercent(Math.round((nextPages / parsed) * 100));
    } else {
      setDraftPages(0);
    }
  };

  const commitChange = (change: BookProgressChange, toastLabel: string) => {
    const res = updateBookProgress(book, change);
    if (res.needsConfirm) {
      setPendingConfirm({ change, result: res, label: toastLabel });
      return;
    }
    if (!res.changed) {
      onClose();
      return;
    }
    const savedBook = res.book;
    onUpdateBook(savedBook);
    if (book.status !== 'completed' && savedBook.status === 'completed') {
      triggerCompletionCelebration();
    }
    showToast(toastLabel, {
      durationMs: 8000,
      actionLabel: 'Undo',
      onAction: () => {
        onUpdateBook(applyProgressUndo(savedBook, res.undoSnapshot));
        showToast('Progress change undone');
      },
    });
    onClose();
  };

  const handleSave = () => {
    const change: BookProgressChange = hasKnownTotal
      ? { pagesRead: draftPages, totalPages: draftTotalPages }
      : { percent: draftPercent, totalPages: 0 };
    const label = hasKnownTotal
      ? `Saved progress: ${draftPages} / ${draftTotalPages} pages (${displayPercent}%)`
      : `Saved progress: ${displayPercent}%`;
    commitChange(change, label);
  };

  const handleConfirmPending = () => {
    if (!pendingConfirm) return;
    commitChange({ ...pendingConfirm.change, confirmed: true }, pendingConfirm.label);
  };

  const handleRestoreHistoryEntry = (entry: ProgressLogEntry) => {
    const restoreChange: BookProgressChange =
      safeBookTotal > 0
        ? { pagesRead: entry.to, status: entry.status }
        : { percent: entry.to, status: entry.status };
    const unit = safeBookTotal > 0 ? `${entry.to} pages` : `${entry.to}%`;
    commitChange(restoreChange, `Restored progress to ${unit}`);
  };

  const historyEntries = getSafeHistory(book);

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Update progress"
      className="bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-[28px] sm:rounded-[28px] w-full max-w-md max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
    >

      {/* Header */}
      <div className="px-5 pt-4 pb-3 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h2 className="font-serif-title font-bold text-base text-[var(--text)] truncate">
            Update progress
          </h2>
          <p className="text-[11px] text-[var(--text3)] truncate">
            {book.title || 'Untitled Book'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="m3-press w-8 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-5">
        {/* Live Draft Summary */}
        <div className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-bold text-[var(--text)] font-mono tabular-nums">
              {hasKnownTotal ? `${draftPages} / ${draftTotalPages} pages` : `${displayPercent}%`}
            </span>
            <span className="text-xs font-mono font-bold text-[var(--amber)] tabular-nums">
              {displayPercent}%
            </span>
          </div>

          {/* Slider (updates local draft ONLY — never saves while dragging) */}
          <input
            type="range"
            aria-label={hasKnownTotal ? 'Pages read slider' : 'Progress percent slider'}
            min={0}
            max={hasKnownTotal ? draftTotalPages : 100}
            value={hasKnownTotal ? draftPages : displayPercent}
            onChange={(e) => handleSliderChange(parseInt(e.target.value, 10) || 0)}
            className="w-full accent-[var(--amber)] cursor-pointer h-2"
          />

          {/* Stepper + Exact Input */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStep(-10)}
                className="m3-press px-2.5 h-9 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-mono font-semibold text-[var(--text2)] cursor-pointer"
              >
                -10
              </button>
              <button
                type="button"
                onClick={() => handleStep(-1)}
                aria-label="Decrease by 1"
                className="m3-press w-9 h-9 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center bg-[var(--bg)] border border-[var(--border)] focus-within:border-[var(--amber)] rounded-xl px-2.5 h-9">
              <input
                type="number"
                min={0}
                max={hasKnownTotal ? draftTotalPages : 100}
                value={hasKnownTotal ? draftPages : displayPercent}
                onChange={(e) => handleSliderChange(parseInt(e.target.value, 10) || 0)}
                aria-label={hasKnownTotal ? 'Current page' : 'Progress percent'}
                className="w-16 bg-transparent text-xs font-mono font-bold text-[var(--text)] text-center outline-none tabular-nums"
              />
              <span className="text-[11px] text-[var(--text3)] ml-1 select-none">
                {hasKnownTotal ? 'pg' : '%'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStep(1)}
                aria-label="Increase by 1"
                className="m3-press w-9 h-9 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--amber)] flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleStep(10)}
                className="m3-press px-2.5 h-9 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-mono font-semibold text-[var(--amber)] cursor-pointer"
              >
                +10
              </button>
            </div>
          </div>

          {/* Optional Total Pages field */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border)]/60">
            <label className="text-xs text-[var(--text2)] font-medium">
              Total pages <span className="text-[10px] text-[var(--text3)]">(leave 0 for %)</span>
            </label>
            <input
              type="number"
              min={0}
              value={draftTotalPages || ''}
              placeholder="Unknown"
              onChange={(e) => handleTotalPagesInput(e.target.value)}
              className="w-24 bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-2.5 py-1.5 text-xs font-mono text-[var(--text)] text-right outline-none tabular-nums"
            />
          </div>
        </div>

        {/* Inline Drop Confirmation Dialog (>20 percentage points, drop to 0, or totalPages < pagesRead) */}
        {pendingConfirm && (
          <div className="m3-animate-in p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/40 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-xs text-[var(--text)] leading-relaxed">
                Confirm progress change from{' '}
                <strong className="font-mono">
                  {formatValueLabel(
                    safeBookTotal,
                    pendingConfirm.result.oldPages,
                    pendingConfirm.result.oldPercent
                  )}
                </strong>{' '}
                to{' '}
                <strong className="font-mono text-amber-300">
                  {formatValueLabel(
                    pendingConfirm.change.totalPages ?? safeBookTotal,
                    pendingConfirm.result.newPages,
                    pendingConfirm.result.newPercent
                  )}
                </strong>
                ?
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmPending}
                className="m3-press flex-1 h-9 px-3 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer"
              >
                Confirm Save
              </button>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="m3-press h-9 px-4 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Save / Cancel Footer inside sheet */}
        {!pendingConfirm && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="m3-press h-10 px-4 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="m3-press flex-1 h-10 px-5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold shadow-xs cursor-pointer"
            >
              Save progress
            </button>
          </div>
        )}

        {/* Progress History (max 30 entries) */}
        <div className="pt-3 border-t border-[var(--border)]/60 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[var(--text2)] flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Progress history</span>
            </span>
            <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums">
              {historyEntries.length} / 30
            </span>
          </div>

          {historyEntries.length === 0 ? (
            <p className="text-[11px] text-[var(--text3)]">
              No progress changes recorded yet.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {historyEntries.map((entry, idx) => {
                const unit = safeBookTotal > 0 ? 'p' : '%';
                return (
                  <div
                    key={`${entry.at}-${idx}`}
                    className="px-3 py-2 rounded-xl bg-[var(--surface2)]/70 border border-[var(--border)]/70 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-[var(--text)] tabular-nums">
                        {entry.from}
                        {unit} → {entry.to}
                        {unit}{' '}
                        <span className="font-sans font-normal text-[var(--text3)]">
                          · {STATUS_LABEL[entry.status] || entry.status || 'Reading'}
                        </span>
                      </div>
                      <div className="text-[10px] text-[var(--text3)]">
                        {formatHistoryTime(entry.at)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRestoreHistoryEntry(entry)}
                      className="m3-press px-2.5 py-1 rounded-full bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[10px] font-bold text-[var(--amber)] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Restore this</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const UpdateProgressSheet: React.FC<UpdateProgressSheetProps> = ({
  book,
  onClose,
  onUpdateBook,
  showToast,
}) => {
  if (!book || typeof document === 'undefined') return null;

  return createPortal(
    <BottomSheet
      onClose={onClose}
      ariaLabel="Update progress"
      zIndexClassName="z-[200]"
      maxWidthClassName="max-w-md"
    >
      <ProgressSheetErrorBoundary onClose={onClose} resetKey={book.id}>
        <UpdateProgressSheetContent
          book={book}
          onClose={onClose}
          onUpdateBook={onUpdateBook}
          showToast={showToast}
        />
      </ProgressSheetErrorBoundary>
    </BottomSheet>,
    document.body
  );
};
