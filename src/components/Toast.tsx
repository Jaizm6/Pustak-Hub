import React from 'react';

interface ToastProps {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, actionLabel, onAction }) => {
  if (!message) return null;

  return (
    <div className="m3-animate-in fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 z-[210] bg-[var(--surface3)] border border-[var(--border2)] text-[var(--text)] px-4 py-2.5 rounded-full shadow-2xl text-xs font-semibold flex items-center gap-2.5 max-w-[92vw]">
      <span className="w-2 h-2 rounded-full bg-[var(--amber)] shrink-0" />
      <span className="truncate">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="m3-press ml-1 px-2.5 py-1 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-[11px] font-extrabold cursor-pointer shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
