import React from 'react';
import type { WorkspacePage } from '../utils/bottomTabNav';

export type TabSkeletonPage = Exclude<WorkspacePage, 'library'> | 'dashboard' | 'hubs';

const TAB_SKELETON_TITLES: Record<TabSkeletonPage, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard', subtitle: 'Loading your reading overview…' },
  hubs: { title: 'Author & Series Hubs', subtitle: 'Loading grouped libraries…' },
  vocab: { title: 'Flashcards & Vocab', subtitle: 'Loading your saved words…' },
  quotes: { title: 'Quotes & Highlights', subtitle: 'Loading your passages…' },
  curated: { title: 'Curated Lists', subtitle: 'Loading your collections…' },
  genres: { title: 'Genres', subtitle: 'Loading your genre shelves…' },
  bin: { title: 'Trash Bin', subtitle: 'Loading deleted items…' },
};

interface TabPageSkeletonProps {
  page: TabSkeletonPage;
  inline?: boolean;
}

export const TabPageSkeleton: React.FC<TabPageSkeletonProps> = ({ page, inline = false }) => {
  const meta = TAB_SKELETON_TITLES[page];

  return (
    <div
      role="status"
      aria-label={`Loading ${meta.title}`}
      data-tab-skeleton={page}
      className={`${
        inline ? 'w-full min-h-[60vh]' : 'absolute inset-0 z-[25]'
      } bg-[var(--bg)] flex flex-col overflow-hidden select-none`}
    >
      {!inline && (
        <header className="shrink-0 h-14 px-4 sm:px-6 border-b border-[var(--border)] flex items-center justify-between">
          <div className="space-y-1">
            <div className="font-serif-title font-bold text-base text-[var(--text)]">{meta.title}</div>
            <div className="text-[11px] text-[var(--text3)]">{meta.subtitle}</div>
          </div>
          <div className="w-20 h-8 rounded-full bg-[var(--surface2)] opacity-70" />
        </header>
      )}

      <div className={`flex-1 ${inline ? 'py-1 space-y-3' : 'p-4 sm:p-6 pb-28 space-y-4'} overflow-hidden`}>
        <div className="h-10 w-full max-w-md rounded-2xl bg-[var(--surface)] border border-[var(--border)] opacity-80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col justify-between opacity-80"
            >
              <div className="h-4 w-2/3 rounded-md bg-[var(--surface2)]" />
              <div className="h-3 w-1/2 rounded-md bg-[var(--surface2)] opacity-70" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
