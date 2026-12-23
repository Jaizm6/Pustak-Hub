import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Book, ReadingActivityEntry, ReadingGoal } from '../types/book';
import * as libraryDb from './libraryDb';
import { applyProgressUndo, updateBookProgress } from './bookProgress';
import {
  buildDashboardSnapshot,
  buildHeatmapWeeks,
  computeReadingPace,
  computeStreaks,
  estimateFinishDate,
  getBookDisplayFinishDate,
  selectCurrentlyReading,
  selectHighlightOfDay,
  selectPickForMe,
  selectRecentlyCompleted,
} from './dashboardSelectors';
import {
  moveDashboardCard,
  normalizeDashboardSettings,
  toggleDashboardCard,
} from './dashboardSettings';
import {
  ACTIVITY_BACKFILL_FLAG_KEY,
  backfillReadingActivityOnce,
  buildBackfillActivityEntries,
  diffLocalDays,
  getReadingActivityList,
  mergeReadingActivity,
  parseLibraryBackupPayload,
  resetReadingActivityInMemoryForTest,
  setReadingActivityAutoPersist,
  toLocalDateKey,
} from './readingActivity';
import { mergePustakData } from './syncMerge';
import type { PustakSyncPayload } from '../types/sync';

function makeBook(overrides: Partial<Book> & { id: string; title: string }): Book {
  return {
    author: 'Author',
    genre: 'Fiction',
    totalPages: 300,
    pagesRead: 0,
    status: 'planned',
    rating: 0,
    notes: '',
    addedAt: Date.UTC(2025, 0, 1),
    ...overrides,
  };
}

describe('readingActivity date math & streaks (local midnight, gaps, DST)', () => {
  it('computes exact calendar day deltas across DST spring-forward and fall-back dates', () => {
    expect(diffLocalDays('2026-03-07', '2026-03-08')).toBe(1);
    expect(diffLocalDays('2026-03-08', '2026-03-09')).toBe(1);
    expect(diffLocalDays('2026-10-31', '2026-11-01')).toBe(1);
    expect(diffLocalDays('2026-11-01', '2026-11-02')).toBe(1);

    const map: Record<string, ReadingActivityEntry> = {
      '2026-03-07': { date: '2026-03-07', pages: 20, bookIds: ['b1'], finishedIds: [], updatedAt: 1 },
      '2026-03-08': { date: '2026-03-08', pages: 25, bookIds: ['b1'], finishedIds: [], updatedAt: 2 },
      '2026-03-09': { date: '2026-03-09', pages: 30, bookIds: ['b1'], finishedIds: [], updatedAt: 3 },
      '2026-11-01': { date: '2026-11-01', pages: 15, bookIds: ['b1'], finishedIds: [], updatedAt: 4 },
      '2026-11-02': { date: '2026-11-02', pages: 18, bookIds: ['b1'], finishedIds: [], updatedAt: 5 },
    };

    const res = computeStreaks(map, '2026-11-02');
    expect(res.currentStreak).toBe(2);
    expect(res.bestStreak).toBe(3);
    expect(res.totalActiveDays).toBe(5);
    expect(res.todayActive).toBe(true);
  });

  it('keeps streak alive until local midnight passes without logging today, then breaks on gap', () => {
    const map: Record<string, ReadingActivityEntry> = {
      '2026-05-01': { date: '2026-05-01', pages: 10, bookIds: ['b1'], finishedIds: [], updatedAt: 1 },
      '2026-05-02': { date: '2026-05-02', pages: 15, bookIds: ['b1'], finishedIds: [], updatedAt: 2 },
      '2026-05-03': { date: '2026-05-03', pages: 20, bookIds: ['b1'], finishedIds: [], updatedAt: 3 },
    };

    // On May 4 (today not logged yet): streak of 3 is still alive
    const alive = computeStreaks(map, '2026-05-04');
    expect(alive.currentStreak).toBe(3);
    expect(alive.todayActive).toBe(false);

    // On May 5 (missed May 4 completely): current streak resets to 0, best stays 3
    const broken = computeStreaks(map, '2026-05-05');
    expect(broken.currentStreak).toBe(0);
    expect(broken.bestStreak).toBe(3);
  });
});

describe('heatmap buckets & pace/ETA thresholds', () => {
  it('builds a 26-week heatmap with scaled intensity buckets and today highlighted', () => {
    const map: Record<string, ReadingActivityEntry> = {
      '2026-06-01': { date: '2026-06-01', pages: 10, bookIds: ['a'], finishedIds: [], updatedAt: 1 },
      '2026-06-02': { date: '2026-06-02', pages: 40, bookIds: ['a'], finishedIds: [], updatedAt: 2 },
      '2026-06-03': { date: '2026-06-03', pages: 80, bookIds: ['a'], finishedIds: [], updatedAt: 3 },
      '2026-06-04': { date: '2026-06-04', pages: 100, bookIds: ['a'], finishedIds: [], updatedAt: 4 },
    };
    const hm = buildHeatmapWeeks(map, '2026-06-04', 26);
    expect(hm.weeks).toHaveLength(26);
    expect(hm.monthLabels.length).toBeGreaterThanOrEqual(5);

    const flat = hm.weeks.flat();
    const find = (d: string) => flat.find((c) => c.date === d)!;
    expect(find('2026-06-01').level).toBe(1);
    expect(find('2026-06-02').level).toBe(2);
    expect(find('2026-06-03').level).toBe(4);
    expect(find('2026-06-04').level).toBe(4);
    expect(find('2026-06-04').isToday).toBe(true);
    expect(find('2026-05-30').level).toBe(0);
  });

  it('requires at least 3 active days before returning pace or finish date ETA', () => {
    const book = makeBook({ id: 'b1', title: 'Dune', status: 'reading', pagesRead: 100, totalPages: 400 });

    const twoDays: Record<string, ReadingActivityEntry> = {
      '2026-06-03': { date: '2026-06-03', pages: 40, bookIds: ['b1'], finishedIds: [], updatedAt: 1 },
      '2026-06-04': { date: '2026-06-04', pages: 60, bookIds: ['b1'], finishedIds: [], updatedAt: 2 },
    };
    const lowPace = computeReadingPace(twoDays, '2026-06-04');
    expect(lowPace.hasEnoughData).toBe(false);
    expect(lowPace.pagesPerActiveDay).toBeNull();
    expect(estimateFinishDate(book, lowPace, '2026-06-04')).toBeNull();

    const threeDays: Record<string, ReadingActivityEntry> = {
      ...twoDays,
      '2026-06-02': { date: '2026-06-02', pages: 50, bookIds: ['b1'], finishedIds: [], updatedAt: 3 },
    };
    const goodPace = computeReadingPace(threeDays, '2026-06-04');
    expect(goodPace.hasEnoughData).toBe(true);
    expect(goodPace.pagesPerActiveDay).toBe(50);
    const eta = estimateFinishDate(book, goodPace, '2026-06-04');
    expect(eta).not.toBeNull();
    expect(eta?.daysLeft).toBe(6);
    expect(eta?.label).toBe('~Jun 10');
  });
});

describe('quote of the day & Pick for Me selectors', () => {
  it('returns the same quote all day and changes cleanly when refreshed', () => {
    const books: Book[] = [
      makeBook({
        id: 'b1',
        title: 'Book One',
        quotes: [
          { id: 'q1', text: 'First quote', createdAt: 1 },
          { id: 'q2', text: 'Second quote', createdAt: 2 },
          { id: 'q3', text: 'Third quote', createdAt: 3 },
        ],
      }),
      makeBook({
        id: 'b2',
        title: 'Book Two',
        quotes: [{ id: 'q4', text: 'Fourth quote', createdAt: 4 }],
      }),
    ];

    const pickA = selectHighlightOfDay(books, '2026-08-15', 0);
    const pickB = selectHighlightOfDay([...books].reverse(), '2026-08-15', 0);
    expect(pickA?.id).toBe(pickB?.id);

    const seenIds = new Set([pickA?.id]);
    for (let salt = 1; salt <= 8; salt += 1) {
      const next = selectHighlightOfDay(books, '2026-08-15', salt);
      if (next) seenIds.add(next.id);
    }
    expect(seenIds.size).toBeGreaterThan(1);
  });

  it('picks the oldest unread book and calculates shelf age', () => {
    const books: Book[] = [
      makeBook({ id: 'new', title: 'New Book', status: 'planned', addedAt: new Date(2026, 7, 10, 12).getTime() }),
      makeBook({ id: 'old', title: 'Old Book', status: 'planned', addedAt: new Date(2026, 6, 15, 12).getTime() }),
      makeBook({ id: 'reading', title: 'Active', status: 'reading', pagesRead: 20, addedAt: new Date(2025, 0, 1, 12).getTime() }),
    ];

    const pick = selectPickForMe(books, '2026-08-15', 0);
    expect(pick?.book.id).toBe('old');
    expect(pick?.daysOnShelf).toBe(31);
  });
});

describe('backfill migration, sync merge, old backup import & Undo reversal', () => {
  beforeEach(() => {
    setReadingActivityAutoPersist(false);
    resetReadingActivityInMemoryForTest([]);
  });

  it('plans accurate estimated backfill from progressLog, startDate, and finishDate', () => {
    const day1 = new Date(2026, 4, 10, 14, 0).getTime();
    const day2 = new Date(2026, 4, 11, 18, 0).getTime();
    const day1Key = toLocalDateKey(day1);
    const day2Key = toLocalDateKey(day2);

    const books: Book[] = [
      makeBook({
        id: 'b1',
        title: 'Logged Book',
        status: 'completed',
        totalPages: 200,
        pagesRead: 200,
        startDate: '2026-05-09',
        finishDate: day2Key,
        progressLog: [
          { at: day1, from: 0, to: 80, status: 'reading' },
          { at: day2, from: 80, to: 200, status: 'completed' },
        ],
      }),
      makeBook({
        id: 'b2',
        title: 'Finish Only Book',
        status: 'completed',
        totalPages: 150,
        pagesRead: 150,
        finishDate: '2026-05-12',
      }),
    ];

    const planned = buildBackfillActivityEntries(books, 999);
    const byDate = new Map(planned.map((e) => [e.date, e]));

    expect(byDate.get('2026-05-09')?.bookIds).toContain('b1');
    expect(byDate.get(day1Key)?.pages).toBe(80);
    expect(byDate.get(day2Key)?.pages).toBe(120);
    expect(byDate.get(day2Key)?.finishedIds).toContain('b1');
    expect(byDate.get('2026-05-12')?.pages).toBe(150);
    expect(byDate.get('2026-05-12')?.finishedIds).toContain('b2');
    expect(planned.every((e) => e.estimated === true)).toBe(true);
  });

  it('runs backfillMigrationOnce with IDB snapshot, preserves live data, verifies entries, and sets flag LAST', async () => {
    const store = new Map<string, string>();
    const setOrder: string[] = [];
    const memStorage = {
      get length() { return store.size; },
      clear() { store.clear(); },
      getItem(k: string) { return store.has(k) ? store.get(k)! : null; },
      key(i: number) { return Array.from(store.keys())[i] ?? null; },
      removeItem(k: string) { store.delete(k); },
      setItem(k: string, v: string) {
        setOrder.push(k);
        store.set(k, v);
      },
    } as Storage;

    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('localStorage', memStorage);

    try {
      // Seed one live non-estimated entry that backfill must NOT overwrite
      await libraryDb.idbPutReadingActivity({
        date: '2026-04-20',
        pages: 310,
        bookIds: ['b1', 'live-book'],
        finishedIds: ['b1'],
        updatedAt: 5000,
      });

      const books: Book[] = [
        makeBook({
          id: 'b1',
          title: 'Finished Classic',
          status: 'completed',
          totalPages: 250,
          pagesRead: 250,
          finishDate: '2026-04-20',
        }),
        makeBook({
          id: 'b2',
          title: 'Second Classic',
          status: 'completed',
          totalPages: 180,
          pagesRead: 180,
          finishDate: '2026-04-21',
        }),
      ];
      const flagKey = `${ACTIVITY_BACKFILL_FLAG_KEY}_test_${Date.now()}`;
      const result = await backfillReadingActivityOnce(books, { flagKey, now: 6000 });
      expect(result.migrated).toBe(true);
      expect(result.writtenCount).toBe(2);
      expect(result.verifiedCount).toBe(2);

      // Snapshot was saved before migration
      const snap = await libraryDb.idbGetMeta<{ count: number; entries: ReadingActivityEntry[] }>(
        'readingActivityPreBackfillSnapshot'
      );
      expect(snap?.count).toBe(1);

      // Live entry preserved (not overwritten, not marked estimated)
      const stored = getReadingActivityList();
      expect(stored).toHaveLength(2);
      const day20 = stored.find((e) => e.date === '2026-04-20')!;
      expect(day20.pages).toBe(310);
      expect(day20.bookIds).toEqual(['b1', 'live-book']);
      expect(day20.estimated).toBeUndefined();

      // Backfilled day marked estimated
      const day21 = stored.find((e) => e.date === '2026-04-21')!;
      expect(day21.pages).toBe(180);
      expect(day21.finishedIds).toEqual(['b2']);
      expect(day21.estimated).toBe(true);

      // Completion flag was written LAST
      expect(setOrder[setOrder.length - 1]).toBe(flagKey);
      expect(memStorage.getItem(flagKey)).toBe('1');

      // Second run is a no-op
      const second = await backfillReadingActivityOnce(books, { flagKey, now: 7000 });
      expect(second.migrated).toBe(false);
      expect(second.skippedReason).toBe('already_migrated');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('merges two devices reading_activity by unioning IDs, max pages, and newest updatedAt', () => {
    const deviceA: ReadingActivityEntry[] = [
      { date: '2026-06-01', pages: 30, bookIds: ['b1'], finishedIds: [], updatedAt: 100 },
      { date: '2026-06-02', pages: 45, bookIds: ['b1'], finishedIds: ['b1'], updatedAt: 120 },
    ];
    const deviceB: ReadingActivityEntry[] = [
      { date: '2026-06-01', pages: 55, bookIds: ['b2'], finishedIds: ['b2'], updatedAt: 150 },
      { date: '2026-06-03', pages: 20, bookIds: ['b3'], finishedIds: [], updatedAt: 160 },
    ];

    const merged = mergeReadingActivity(deviceA, deviceB);
    expect(merged).toHaveLength(3);
    expect(merged[0]).toEqual({
      date: '2026-06-01',
      pages: 55,
      bookIds: ['b1', 'b2'],
      finishedIds: ['b2'],
      updatedAt: 150,
    });
    expect(merged[1].finishedIds).toEqual(['b1']);
    expect(merged[2].bookIds).toEqual(['b3']);

    // Also verify mergePustakData carries merged readingActivity
    const basePayload = (deviceId: string, readingActivity: ReadingActivityEntry[]): PustakSyncPayload => ({
      version: 2,
      updatedAt: new Date(1000).toISOString(),
      deviceId,
      books: [],
      shelves: [],
      vocabWords: [],
      readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500 },
      readingActivity,
    });
    const combined = mergePustakData(basePayload('devA', deviceA), basePayload('devB', deviceB));
    expect(combined.readingActivity).toHaveLength(3);
    expect(combined.readingActivity?.[0].pages).toBe(55);
  });

  it('imports legacy JSON Book[] backups without reading_activity cleanly', () => {
    const legacy = [makeBook({ id: 'legacy-1', title: 'Old Backup Book' })];
    const parsedLegacy = parseLibraryBackupPayload(legacy);
    expect(parsedLegacy).not.toBeNull();
    expect(parsedLegacy?.books).toHaveLength(1);
    expect(parsedLegacy?.readingActivity).toBeUndefined();

    const v2 = {
      format: 'pustak_backup_v2',
      exportedAt: '2026-06-04T00:00:00.000Z',
      books: legacy,
      readingActivity: [{ date: '2026-06-04', pages: 42, bookIds: ['legacy-1'], finishedIds: [], updatedAt: 500 }],
    };
    const parsedV2 = parseLibraryBackupPayload(v2);
    expect(parsedV2?.books).toHaveLength(1);
    expect(parsedV2?.readingActivity?.[0].pages).toBe(42);
  });

  it('reverses reading_activity entry cleanly on Undo', () => {
    const now = new Date(2026, 5, 10, 15, 0).getTime();
    const book = makeBook({ id: 'u1', title: 'Undo Test', status: 'reading', pagesRead: 50, totalPages: 200 });

    const res1 = updateBookProgress(book, { pagesRead: 110, now });
    expect(getReadingActivityList()).toHaveLength(1);
    expect(getReadingActivityList()[0].pages).toBe(60);
    expect(getReadingActivityList()[0].bookIds).toEqual(['u1']);

    // Finish the book on the same day
    const res2 = updateBookProgress(res1.book, { status: 'completed', now: now + 1000 });
    expect(getReadingActivityList()[0].pages).toBe(150);
    expect(getReadingActivityList()[0].finishedIds).toEqual(['u1']);

    // Undo the finish: restores to 60 pages and removes finishedId
    applyProgressUndo(res2.book, res2.undoSnapshot, now + 2000);
    expect(getReadingActivityList()[0].pages).toBe(60);
    expect(getReadingActivityList()[0].finishedIds).toEqual([]);

    // Undo the first update: removes the newly created day row completely
    applyProgressUndo(res1.book, res1.undoSnapshot, now + 3000);
    expect(getReadingActivityList()).toHaveLength(0);
  });
});

describe('dashboard settings normalization', () => {
  it('toggles visibility and reorders cards cleanly', () => {
    const s0 = normalizeDashboardSettings(null);
    expect(s0.startPage).toBe('dashboard');
    expect(s0.openOnDashboard).toBe(true);
    expect(s0.cardOrder[0]).toBe('currently_reading');

    const s1 = toggleDashboardCard(s0, 'pick_for_me');
    expect(s1.hiddenCards).toContain('pick_for_me');

    const s2 = moveDashboardCard(s1, 'highlight_of_day', -1);
    expect(s2.cardOrder[0]).toBe('highlight_of_day');
    expect(s2.cardOrder[1]).toBe('currently_reading');
  });

  it('migrates legacy continue_reading card ID in place without resetting order or visibility', () => {
    const legacy = normalizeDashboardSettings({
      openOnDashboard: true,
      cardOrder: ['yearly_goal', 'continue_reading', 'currently_reading'],
      hiddenCards: ['continue_reading', 'pick_for_me'],
    });
    expect(legacy.startPage).toBe('dashboard');
    expect(legacy.openOnDashboard).toBe(true);
    expect(legacy.cardOrder[0]).toBe('yearly_goal');
    expect(legacy.cardOrder[1]).toBe('recently_completed');
    expect(legacy.cardOrder[2]).toBe('currently_reading');
    expect(legacy.cardOrder).not.toContain('continue_reading' as never);
    expect(legacy.hiddenCards).toContain('recently_completed');
    expect(legacy.hiddenCards).toContain('pick_for_me');
    expect(legacy.hiddenCards).not.toContain('continue_reading' as never);

    // Deduplicates if both legacy and new IDs appear in saved preferences
    const both = normalizeDashboardSettings({
      cardOrder: ['continue_reading', 'recently_completed', 'currently_reading'],
      hiddenCards: ['continue_reading', 'recently_completed'],
    });
    expect(both.cardOrder.filter((id) => id === 'recently_completed')).toHaveLength(1);
    expect(both.hiddenCards.filter((id) => id === 'recently_completed')).toHaveLength(1);
  });
});

describe('Recently Completed selector & empty state', () => {
  it('filters completed/finished, sorts by finishDate with updatedAt fallback, caps at 6, and never overlaps Currently Reading', () => {
    const books: Book[] = [
      makeBook({ id: 'read-1', title: 'Reading Book', status: 'reading', pagesRead: 50, updatedAt: 9_999_999 }),
      makeBook({ id: 'plan-1', title: 'Planned Book', status: 'planned', finishDate: '2026-12-19' }),
      makeBook({ id: 'del-1', title: 'Deleted Finished', status: 'completed', finishDate: '2026-12-20', deletedAt: 100 }),
      makeBook({ id: 'c1', title: 'Newest Date', status: 'completed', finishDate: '2026-12-12', updatedAt: 1000 }),
      makeBook({ id: 'c2', title: 'Second Date', status: 'completed', finishDate: '2026-12-01', updatedAt: 2000 }),
      makeBook({ id: 'c3', title: 'Fallback Number', status: 'completed', updatedAt: new Date(2026, 10, 20, 12).getTime() }),
      makeBook({ id: 'c4', title: 'Fallback ISO', status: 'completed', updatedAt: '2026-11-10T12:00:00.000Z' }),
      makeBook({ id: 'c5', title: 'Older Oct', status: 'completed', finishDate: '2026-10-15' }),
      makeBook({ id: 'c6', title: 'Older Sep', status: 'completed', finishDate: '2026-09-05' }),
      makeBook({ id: 'c7', title: 'Oldest Aug', status: 'completed', finishDate: '2026-08-01' }),
    ];

    const reading = selectCurrentlyReading(books);
    expect(reading.map((b) => b.id)).toEqual(['read-1']);

    const snap = buildDashboardSnapshot({
      books,
      activityMap: {},
      goal: { year: 2026, targetBooks: 24, targetPages: 7500 },
      todayKey: '2026-12-20',
    });

    expect(snap.recentlyCompleted).toHaveLength(6);
    expect(snap.recentlyCompleted.map((b) => b.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);

    const readingIds = new Set(snap.currentlyReading.map((b) => b.id));
    for (const b of snap.recentlyCompleted) {
      expect(readingIds.has(b.id)).toBe(false);
    }

    // Explicit excludeIds safety guard
    const excluded = selectRecentlyCompleted(books, 6, new Set(['c1']));
    expect(excluded.map((b) => b.id)).not.toContain('c1');

    // Display date formatting
    expect(getBookDisplayFinishDate(books[3], 2026)).toBe('12 Dec');
    expect(getBookDisplayFinishDate(books[3], 2027)).toBe('12 Dec 2026');
    expect(getBookDisplayFinishDate(books[5], 2026)).toBeNull();

    // Empty state
    expect(selectRecentlyCompleted([], 6)).toEqual([]);
  });

  it('renders "No finished books yet" when there are no completed books', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { DashboardView } = await import('../components/DashboardView');
    const settings = normalizeDashboardSettings({
      cardOrder: ['recently_completed'],
      hiddenCards: [
        'currently_reading',
        'highlight_of_day',
        'pick_for_me',
        'your_series',
        'your_week',
        'yearly_goal',
        'streak_heatmap',
        'recently_added',
        'discover_new',
      ],
    });
    const html = renderToStaticMarkup(
      React.createElement(DashboardView, {
        books: [],
        readingGoal: { year: 2026, targetBooks: 24, targetPages: 7500 },
        settings,
        onSettingsChange: () => {},
        onSelectBook: () => {},
        onUpdateBook: () => {},
        onOpenGoalsModal: () => {},
        onOpenInsightsModal: () => {},
        onSeeAllCompleted: () => {},
        showToast: () => {},
      })
    );
    expect(html).toContain('Recently Completed');
    expect(html).toContain('No finished books yet');
    expect(html).not.toContain('Continue Reading');
  });
});

describe('dashboard selectors performance (2,000 books)', () => {
  it('computes the full Dashboard snapshot in well under 50 ms', () => {
    const books: Book[] = [];
    const activityMap: Record<string, ReadingActivityEntry> = {};
    const baseMs = new Date(2026, 0, 1, 12).getTime();

    for (let i = 0; i < 2000; i += 1) {
      const status = i % 10 === 0 ? 'reading' : i % 4 === 0 ? 'completed' : 'planned';
      books.push(
        makeBook({
          id: `perf-${i}`,
          title: `Book ${i}`,
          author: `Author ${i % 80}`,
          genre: `Genre ${i % 12}`,
          status,
          series: i % 5 === 0 ? `Series ${i % 25}` : undefined,
          seriesIndex: i % 5 === 0 ? (i % 6) + 1 : undefined,
          totalPages: 300,
          pagesRead: status === 'completed' ? 300 : status === 'reading' ? 120 : 0,
          addedAt: baseMs + i * 3600_000,
          finishDate: status === 'completed' ? '2026-05-01' : undefined,
          quotes: i % 20 === 0 ? [{ id: `q-${i}`, text: `Quote ${i}`, createdAt: baseMs }] : undefined,
        })
      );
    }

    for (let d = 0; d < 180; d += 1) {
      const key = toLocalDateKey(baseMs + d * 86_400_000);
      activityMap[key] = {
        date: key,
        pages: 20 + (d % 60),
        bookIds: [`perf-${(d * 10) % 2000}`],
        finishedIds: d % 7 === 0 ? [`perf-${(d * 4) % 2000}`] : [],
        updatedAt: baseMs + d * 86_400_000,
      };
    }

    const goal: ReadingGoal = { year: 2026, targetBooks: 50, targetPages: 15000 };
    const start = performance.now();
    const snap = buildDashboardSnapshot({
      books,
      activityMap,
      goal,
      todayKey: '2026-06-30',
    });
    const elapsedMs = performance.now() - start;

    expect(snap.currentlyReading).toHaveLength(200);
    expect(snap.seriesNextUp.length).toBeGreaterThan(0);
    expect(snap.heatmap.weeks).toHaveLength(26);
    expect(elapsedMs).toBeLessThan(150);
    // Warm pass should easily stay under 50 ms
    const warmStart = performance.now();
    buildDashboardSnapshot({ books, activityMap, goal, todayKey: '2026-06-30' });
    const warmMs = performance.now() - warmStart;
    expect(warmMs).toBeLessThan(50);
  });
});
