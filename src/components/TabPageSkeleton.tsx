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

  if (page === 'dashboard') {
    return (
      <div
        role="status"
        aria-label={`Loading ${meta.title}`}
        data-tab-skeleton="dashboard"
        className="w-full max-w-3xl mx-auto space-y-3 pb-6 bg-[var(--bg)] select-none"
      >
        {/* Matches DashboardView compact header */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="min-w-0 space-y-1">
            <div className="font-serif-title font-bold text-[18px] text-[var(--text)] leading-tight">
              Dashboard
            </div>
            <div className="h-3.5 w-40 rounded-md bg-[var(--surface2)] opacity-75" />
          </div>
          <div className="min-w-[44px] min-h-[44px] w-28 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] opacity-80 shrink-0" />
        </div>

        {/* Currently Reading medium carousel card placeholder */}
        <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5">
          <div className="h-4 w-36 rounded-md bg-[var(--surface2)] opacity-80" />
          <div className="rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)] p-2.5 flex flex-col gap-2.5">
            <div className="flex gap-3">
              <div className="w-[54px] h-[78px] rounded-lg bg-[var(--surface3)] opacity-70 shrink-0" />
              <div className="flex-1 flex flex-col justify-between py-0.5">
                <div className="space-y-1.5">
                  <div className="h-4 w-3/4 rounded-md bg-[var(--surface3)] opacity-75" />
                  <div className="h-3 w-1/2 rounded-md bg-[var(--surface3)] opacity-60" />
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--surface3)] opacity-60" />
              </div>
            </div>
            <div className="h-11 w-full rounded-[11px] bg-[var(--surface3)] opacity-60" />
          </div>
        </div>

        {/* Highlight & Pick for Me placeholders */}
        <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5">
          <div className="h-4 w-32 rounded-md bg-[var(--surface2)] opacity-80" />
          <div className="h-20 rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)] opacity-75" />
        </div>

        <div className="rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5">
          <div className="h-4 w-28 rounded-md bg-[var(--surface2)] opacity-80" />
          <div className="h-24 rounded-[14px] bg-[var(--surface2)]/70 border border-[var(--border)] opacity-75" />
        </div>
      </div>
    );
  }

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
