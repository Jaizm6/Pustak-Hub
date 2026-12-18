import React, { useState } from 'react';
import { toProgressScale } from '../utils/uiAudit';
import { ArrowLeft, X, Award, BookOpen, FileText } from 'lucide-react';
import { ReadingGoal } from '../types/book';
import { M3ShapeBadge } from './M3Shapes';

interface ReadingGoalsModalProps {
  isOpen: boolean;
  onClose: () => void;
  goal: ReadingGoal;
  completedCount: number;
  completedPagesCount: number;
  onSaveGoal: (updated: ReadingGoal) => void;
  showToast: (msg: string) => void;
}

export const ReadingGoalsModal: React.FC<ReadingGoalsModalProps> = ({
  isOpen,
  onClose,
  goal,
  completedCount,
  completedPagesCount,
  onSaveGoal,
  showToast,
}) => {
  const [targetBooks, setTargetBooks] = useState(goal.targetBooks || 24);
  const [targetPages, setTargetPages] = useState(goal.targetPages || 7500);

  if (!isOpen) return null;

  const safeBooksGoal = Math.max(1, targetBooks);
  const safePagesGoal = Math.max(1, targetPages);

  const booksPercent = Math.min(100, Math.round((completedCount / safeBooksGoal) * 100));
  const pagesPercent = Math.min(100, Math.round((completedPagesCount / safePagesGoal) * 100));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: ReadingGoal = {
      ...goal,
      targetBooks: safeBooksGoal,
      targetPages: safePagesGoal,
    };
    onSaveGoal(updated);
    showToast(`Updated ${goal.year} challenge: ${safeBooksGoal} books & ${safePagesGoal.toLocaleString()} pages! 🎯`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] w-full max-w-md p-5 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go Back"
              title="Go Back"
              className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <h3 className="font-serif-title font-bold text-lg text-[var(--text)]">
              {goal.year} Reading Challenge
            </h3>
          </div>
          <button
            onClick={onClose}
            className="m3-press p-1.5 rounded-full bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Dual Progress Cards (Single-Elevation Tonal) */}
        <div className="space-y-3">
          {/* Books Progress */}
          <div className="p-3.5 bg-[var(--surface2)] rounded-2xl space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-[var(--text2)] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[var(--amber)]" />
                Books Goal Progress
              </span>
              <span className="font-mono font-bold text-[var(--amber)]">
                {completedCount} / {safeBooksGoal} books ({booksPercent}%)
              </span>
            </div>

            <div className="relative w-full h-3 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
              <div
                className="h-full w-full origin-left bg-[var(--amber)] rounded-full transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]"
                style={{ transform: `scaleX(${toProgressScale(booksPercent)})` }}
              />
              {booksPercent < 98 && (
                <span className="absolute right-1 w-1.5 h-1.5 rounded-full bg-[var(--amber)]/50" />
              )}
            </div>
          </div>

          {/* Pages Progress */}
          <div className="p-3.5 bg-[var(--surface2)] rounded-2xl space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-[var(--text2)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--amber)]" />
                Pages Goal Progress
              </span>
              <span className="font-mono font-bold text-[var(--amber)]">
                {completedPagesCount.toLocaleString()} / {safePagesGoal.toLocaleString()} pages ({pagesPercent}%)
              </span>
            </div>

            <div className="relative w-full h-3 bg-[var(--surface3)] rounded-full overflow-hidden flex items-center">
              <div
                className="h-full w-full origin-left bg-[var(--amber)] rounded-full transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)]"
                style={{ transform: `scaleX(${toProgressScale(pagesPercent)})` }}
              />
              {pagesPercent < 98 && (
                <span className="absolute right-1 w-1.5 h-1.5 rounded-full bg-[var(--amber)]/50" />
              )}
            </div>
          </div>
        </div>

        {/* Form Inputs */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[var(--text2)] block mb-1">
                Target Books ({goal.year})
              </label>
              <input
                type="number"
                min="1"
                max="1000"
                value={targetBooks}
                onChange={(e) => setTargetBooks(parseInt(e.target.value) || 0)}
                className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-[14px] p-2.5 text-xs text-[var(--text)] font-mono outline-none"
              />
            </div>

            <div>
              <label className="font-semibold text-[var(--text2)] block mb-1">
                Target Pages ({goal.year})
              </label>
              <input
                type="number"
                min="10"
                max="1000000"
                step="50"
                value={targetPages}
                onChange={(e) => setTargetPages(parseInt(e.target.value) || 0)}
                className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-[14px] p-2.5 text-xs text-[var(--text)] font-mono outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={onClose}
              className="m3-press px-4 py-2 bg-[var(--surface2)] text-[var(--text2)] rounded-full font-semibold hover:bg-[var(--surface3)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="m3-press px-5 py-2 bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold rounded-full hover:bg-[var(--amber-light)] cursor-pointer shadow-sm"
            >
              Save Goals
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

