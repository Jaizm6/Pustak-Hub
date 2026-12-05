import React from 'react';

interface ToastProps {
  message: string | null;
}

export const Toast: React.FC<ToastProps> = ({ message }) => {
  if (!message) return null;

  return (
    <div className="m3-animate-in fixed bottom-24 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[var(--surface3)] border border-[var(--border2)] text-[var(--text)] px-4.5 py-2.5 rounded-full shadow-2xl text-xs font-semibold flex items-center gap-2 max-w-[90vw]">
      <span className="w-2 h-2 rounded-full bg-[var(--amber)] shrink-0" />
      <span className="truncate">{message}</span>
    </div>
  );
};
