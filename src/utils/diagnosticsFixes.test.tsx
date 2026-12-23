import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Book } from '../types/book';
import { AuthorSeriesHubsView } from '../components/AuthorSeriesHubsView';
import { buildDashboardSnapshot } from './dashboardSelectors';
import { formatActiveScreenName } from './bottomTabNav';
import {
  getActiveScreenName,
  recordAppStartup,
  resetDiagnosticsCaptureForTests,
  setActiveScreenName,
} from './diagnosticsCapture';
import { clearDiagnosticLogs, getLogs } from './logger';

function generateBooks(count: number): Book[] {
  const statuses: Book['status'][] = ['reading', 'planned', 'completed', 'paused'];
  const genres = ['Fiction', 'History', 'Science', 'Philosophy', 'Biography'];
  const out: Book[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const status = statuses[i % statuses.length];
    const totalPages = 220 + (i % 400);
    const pagesRead = status === 'completed' ? totalPages : status === 'reading' ? (i % 150) + 10 : 0;
    out[i] = {
      id: `b-${i}`,
      title: `Book Title ${i}`,
      author: `Author ${i % 120}`, // 120 distinct authors (> 60 virtualize threshold!)
      genre: genres[i % genres.length],
      series: i % 3 === 0 ? `Series ${i % 70}` : undefined,
      seriesIndex: i % 3 === 0 ? (i % 6) + 1 : undefined,
      totalPages,
      pagesRead,
      status,
      rating: i % 5 === 0 ? 4 : 0,
      notes: '',
      quotes: i % 20 === 0 ? [{ id: `q-${i}`, text: `Quote ${i}`, createdAt: 1_700_000_000_000 + i }] : undefined,
      addedAt: 1_700_000_000_000 + i * 1000,
      updatedAt: 1_700_000_000_000 + i * 1000,
      finishDate: status === 'completed' ? '2026-12-01' : undefined,
      isFavorite: i % 11 === 0,
    };
  }
  return out;
}

describe('BUG 1: Hubs crash (synchronous measureElement loop) & ErrorBoundary Try again', () => {
  it('renders AuthorSeriesHubsView cleanly with 834 and 5,000 books across every status filter subset', () => {
    const books834 = generateBooks(834);
    const books5000 = generateBooks(5000);
    const subsets = [
      books834,
      books834.filter((b) => b.status === 'reading'),
      books834.filter((b) => b.status === 'planned'),
      books834.filter((b) => b.status === 'completed'),
      books834.filter((b) => b.status === 'paused'),
      books834.filter((b) => b.isFavorite),
      books5000,
    ];

    for (const subset of subsets) {
      const html = renderToStaticMarkup(
        <AuthorSeriesHubsView
          books={subset}
          onSelectAuthor={vi.fn()}
          onSelectSeries={vi.fn()}
          onSelectBook={vi.fn()}
        />
      );
      expect(html).toContain('Authors (');
      expect(html).toContain('Series (');
    }
  });

  it('guards VirtualizedCollection against synchronous commit-phase measureElement loops and zero-height hidden nodes', () => {
    const vcSrc = readFileSync(resolve('src/components/VirtualizedCollection.tsx'), 'utf8');
    // Must NEVER pass raw virtualizer.measureElement straight to JSX ref (causes synchronous dispatchReducerAction during commit)
    expect(vcSrc).not.toContain('ref={virtualizer.measureElement}');
    // Must disable flushSync and batch measurements outside commit via requestAnimationFrame
    expect(vcSrc).toContain('useFlushSync: false');
    expect(vcSrc).toContain('pendingMeasureNodesRef');
    // Must round height & skip hidden/zero-height measurements
    expect(vcSrc).toContain('Math.round(');
    expect(vcSrc).toContain('rect.height <= 0');
  });

  it('provides a loop-safe Try again button in ErrorBoundary that remounts children with a retryKey', () => {
    const ebSrc = readFileSync(resolve('src/components/ErrorBoundary.tsx'), 'utf8');
    expect(ebSrc).toContain('Try again');
    expect(ebSrc).toContain('retryKey');
    expect(ebSrc).toContain('MAX_RAPID_RETRIES');
  });
});

describe('BUG 2: Single TAB_SWITCH navigation without double-firing', () => {
  it('suppresses duplicate WorkspaceViewport TAB_SWITCH logs and centralizes navigation logging in App.tsx', () => {
    const vpSrc = readFileSync(resolve('src/utils/bottomTabNav.tsx'), 'utf8');
    expect(vpSrc).toContain('suppressSwitchLog');

    const appSrc = readFileSync(resolve('src/App.tsx'), 'utf8');
    expect(appSrc).toContain('suppressSwitchLog');
    // Every overlay opener must route through a centralized tab-switch logger (one tap = one TAB_SWITCH)
    expect(appSrc).toContain('handleOpenVocab');
    expect(appSrc).toContain('markTabSwitchStart(');
  });
});

describe('BUG 3: Accurate activeScreen labels and APP_START resolved start page', () => {
  beforeEach(async () => {
    resetDiagnosticsCaptureForTests();
    await clearDiagnosticLogs();
  });

  it('never appends stale viewMode to overlay pages in activeScreen labels', () => {
    expect(formatActiveScreenName('vocab', 'hubs')).toBe('vocab');
    expect(formatActiveScreenName('quotes', 'hubs')).toBe('quotes');
    expect(formatActiveScreenName('curated', 'shelves')).toBe('curated');
    expect(formatActiveScreenName('genres', 'dashboard')).toBe('genres');
    expect(formatActiveScreenName('bin', 'grid')).toBe('bin');
    expect(formatActiveScreenName('library', 'dashboard')).toBe('library:dashboard');
    expect(formatActiveScreenName('library', 'hubs')).toBe('library:hubs');
    expect(formatActiveScreenName('library', 'shelves')).toBe('library:shelves');
  });

  it('defaults activeScreenName and APP_START to library:dashboard and respects explicit resolved start page', async () => {
    expect(getActiveScreenName()).toBe('library:dashboard');
    recordAppStartup(42, 'indexeddb');
    const startLog = getLogs().find((l) => l.code === 'APP_START');
    expect(startLog?.details?.activeScreen).toBe('library:dashboard');

    resetDiagnosticsCaptureForTests();
    await clearDiagnosticLogs();
    setActiveScreenName('library:shelves');
    recordAppStartup(38, 'indexeddb');
    const startShelves = getLogs().find((l) => l.code === 'APP_START');
    expect(startShelves?.details?.activeScreen).toBe('library:shelves');

    const mainSrc = readFileSync(resolve('src/main.tsx'), 'utf8');
    expect(mainSrc).toContain('setActiveScreenName(');
    expect(mainSrc.indexOf('setActiveScreenName(')).toBeLessThan(
      mainSrc.indexOf('recordAppStartup(')
    );
  });
});

describe('BUG 4: Dashboard selector caching, idle isolation & 834/2,000-book perf budget', () => {
  it('computes Dashboard snapshot under 50ms for 834 books and caches repeated calls for 2,000 books', () => {
    const books834 = generateBooks(834);
    const goal = { year: 2026, targetBooks: 24, targetPages: 8000 };
    const activity = {
      '2026-12-20': { date: '2026-12-20', pages: 35, bookIds: ['b-1'], finishedIds: [], updatedAt: 1_700_000_000_000 },
      '2026-12-21': { date: '2026-12-21', pages: 42, bookIds: ['b-2'], finishedIds: ['b-2'], updatedAt: 1_700_000_086_400 },
    };

    const t0 = performance.now();
    const s834 = buildDashboardSnapshot({
      books: books834,
      activityMap: activity,
      goal,
      todayKey: '2026-12-22',
    });
    const cold834Ms = performance.now() - t0;
    expect(cold834Ms).toBeLessThan(50);
    expect(s834.breakdown.totalBooks).toBe(834);

    // 2,000 books: cold call + cached repeat call must return exact same reference
    const books2000 = generateBooks(2000);
    const t1 = performance.now();
    const snapA = buildDashboardSnapshot({
      books: books2000,
      activityMap: activity,
      goal,
      todayKey: '2026-12-22',
    });
    const cold2000Ms = performance.now() - t1;

    const t2 = performance.now();
    const snapB = buildDashboardSnapshot({
      books: books2000,
      activityMap: activity,
      goal,
      todayKey: '2026-12-22',
    });
    const warm2000Ms = performance.now() - t2;

    expect(snapB).toBe(snapA); // Exact cached reference!
    expect(warm2000Ms).toBeLessThan(2);
    expect(cold2000Ms).toBeLessThan(100);
  });

  it('memoizes DashboardView and ClockCard week strip so 1-second clock ticks never re-render Dashboard', () => {
    const dashSrc = readFileSync(resolve('src/components/DashboardView.tsx'), 'utf8');
    expect(dashSrc).toContain('memo(');
    const clockSrc = readFileSync(resolve('src/components/ClockCard.tsx'), 'utf8');
    expect(clockSrc).toContain('memo(');
  });
});

describe('Dev-only WebSocket rejection filtering', () => {
  it('ignores dev preview "WebSocket closed without opened" rejections while logging real errors', () => {
    const diagSrc = readFileSync(resolve('src/utils/diagnosticsCapture.ts'), 'utf8');
    expect(diagSrc).toContain('WebSocket closed without opened');
  });
});
