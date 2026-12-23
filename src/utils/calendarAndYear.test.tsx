import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Book, ReadingActivityEntry } from '../types/book';
import {
  buildDayDetail,
  buildMonthCalendar,
  buildWeekCalendar,
  buildYearAnalytics,
  formatMonthYearHeader,
  formatShortMonthName,
  formatShortWeekdayName,
  getAvailableYears,
  getEffectiveActivityMap,
  getWeekStartKey,
} from './calendarSelectors';
import { buildDashboardSnapshot, buildHeatmapWeeks } from './dashboardSelectors';
import {
  DEFAULT_DASHBOARD_CARD_ORDER,
  getDefaultDashboardSettings,
  normalizeDashboardSettings,
} from './dashboardSettings';
import { findBackdropFilterClasses, findTransitionAllClasses } from './uiAudit';
import { CalendarCard } from '../components/CalendarCard';
import { YearCard } from '../components/YearCard';
import { YearInBooksModal } from '../components/YearInBooksModal';

function makeBook(overrides: Partial<Book> & { id: string }): Book {
  return {
    title: `Book ${overrides.id}`,
    author: 'Author Name',
    genre: 'Fiction',
    totalPages: 300,
    pagesRead: 0,
    status: 'planned',
    rating: 0,
    notes: '',
    addedAt: new Date(2026, 0, 1, 12).getTime(),
    ...overrides,
  };
}

function makeActivity(date: string, pages: number, bookIds: string[] = [], finishedIds: string[] = []): ReadingActivityEntry {
  return { date, pages, bookIds, finishedIds, updatedAt: new Date(2026, 11, 20, 12).getTime() };
}

describe('month & weekday label formatting', () => {
  it('returns English 3-letter names for en locales and localized short names for others', () => {
    const months = Array.from({ length: 12 }, (_, i) => formatShortMonthName(i, 'en-US'));
    expect(months).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ]);
    expect(formatMonthYearHeader(2026, 11, 'en')).toBe('Dec 2026');
    expect(formatShortWeekdayName(0, 'en')).toBe('Sun');
    expect(formatShortWeekdayName(1, 'en')).toBe('Mon');

    const frJan = formatShortMonthName(0, 'fr-FR');
    expect(typeof frJan).toBe('string');
    expect(frJan.length).toBeGreaterThanOrEqual(2);
    expect(frJan.toLowerCase()).toContain('jan');
  });
});

describe('week boundaries (Mon/Sun start & DST transition weeks)', () => {
  it('resolves Monday and Sunday week starts accurately', () => {
    // 2026-12-23 is a Wednesday
    expect(getWeekStartKey('2026-12-23', 1)).toBe('2026-12-21'); // Mon
    expect(getWeekStartKey('2026-12-23', 0)).toBe('2026-12-20'); // Sun
    // Sunday itself
    expect(getWeekStartKey('2026-12-20', 1)).toBe('2026-12-14'); // previous Mon
    expect(getWeekStartKey('2026-12-20', 0)).toBe('2026-12-20'); // same Sun
  });

  it('produces 7 unique consecutive local dates across spring-forward and fall-back DST weeks', () => {
    // US spring forward: 2026-03-08; US fall back: 2026-11-01
    for (const anchor of ['2026-03-08', '2026-11-01']) {
      for (const weekStart of [1, 0] as const) {
        const res = buildWeekCalendar({
          books: [],
          activityMap: {},
          anchorDateKey: anchor,
          todayKey: '2026-12-23',
          weekStart,
          locale: 'en',
        });
        expect(res.days).toHaveLength(7);
        const uniqueDates = new Set(res.days.map((d) => d.date));
        expect(uniqueDates.size).toBe(7);
        expect(res.prevWeekStartKey).not.toBe(res.weekStartKey);
        expect(res.nextWeekStartKey).not.toBe(res.weekStartKey);
      }
    }
  });

  it('computes week summary, up to 2 covers per day, and delta vs last week', () => {
    const books = [
      makeBook({ id: 'b1', status: 'reading' }),
      makeBook({ id: 'b2', status: 'completed', finishDate: '2026-12-22' }),
      makeBook({ id: 'b3', status: 'reading' }),
    ];
    const activityMap = {
      '2026-12-14': makeActivity('2026-12-14', 40, ['b1']),
      '2026-12-21': makeActivity('2026-12-21', 50, ['b1', 'b2', 'b3']),
      '2026-12-22': makeActivity('2026-12-22', 30, ['b2'], ['b2']),
    };

    const res = buildWeekCalendar({
      books,
      activityMap,
      anchorDateKey: '2026-12-23',
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });

    expect(res.monthYearLabel).toBe('Dec 2026');
    expect(res.totalPages).toBe(80);
    expect(res.activeDays).toBe(2);
    expect(res.finishedCount).toBe(1);
    expect(res.lastWeekPages).toBe(40);
    expect(res.pagesDeltaVsLastWeek).toBe(40);

    const mon = res.days.find((d) => d.date === '2026-12-21');
    expect(mon?.coverBooks).toHaveLength(2);
    expect(mon?.bookCount).toBe(3);

    const thu = res.days.find((d) => d.date === '2026-12-24');
    expect(thu?.isFuture).toBe(true);
  });
});

describe('month calendar grid (incl. leap year Feb)', () => {
  it('includes Feb 29 in leap year 2024 and ends Feb 28 in non-leap year 2026', () => {
    const leap = buildMonthCalendar({
      books: [],
      activityMap: {},
      year: 2024,
      monthIndex: 1,
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });
    expect(leap.monthYearLabel).toBe('Feb 2024');
    expect(leap.rows.length).toBeLessThanOrEqual(6);
    const leapInMonth = leap.rows.flat().filter((c) => c.inMonth);
    expect(leapInMonth).toHaveLength(29);
    expect(leapInMonth[leapInMonth.length - 1].date).toBe('2024-02-29');

    const nonLeap = buildMonthCalendar({
      books: [],
      activityMap: {},
      year: 2026,
      monthIndex: 1,
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });
    const nonLeapInMonth = nonLeap.rows.flat().filter((c) => c.inMonth);
    expect(nonLeapInMonth).toHaveLength(28);
    expect(nonLeapInMonth[nonLeapInMonth.length - 1].date).toBe('2026-02-28');
  });

  it('uses at most 6 rows for months starting late in the week', () => {
    const grid = buildMonthCalendar({
      books: [],
      activityMap: {},
      year: 2026,
      monthIndex: 10, // Nov 2026 starts on Sunday -> 6 rows with Monday start
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });
    expect(grid.rows.length).toBe(6);
  });
});

describe('day detail data & estimated fallback', () => {
  it('aggregates books updated, progress change, started/finished flags, quotes, and notes', () => {
    const dayNoon = new Date(2026, 11, 22, 12, 0, 0).getTime();
    const book1 = makeBook({
      id: 'b1',
      title: 'Dune',
      status: 'completed',
      startDate: '2026-12-22',
      finishDate: '2026-12-22',
      progressLog: [{ at: dayNoon, from: 0, to: 120, status: 'completed' }],
      quotes: [{ id: 'q1', text: 'Fear is the mind-killer', createdAt: dayNoon, page: 18 }],
      noteItems: [{ id: 'n1', title: 'Ch 1', text: 'Strong opening', createdAt: dayNoon, page: 12 }],
    });
    const detail = buildDayDetail({
      books: [book1],
      activityMap: { '2026-12-22': makeActivity('2026-12-22', 120, ['b1'], ['b1']) },
      dateKey: '2026-12-22',
      locale: 'en',
    });

    expect(detail.isEmpty).toBe(false);
    expect(detail.booksUpdated).toHaveLength(1);
    expect(detail.booksUpdated[0].pagesDelta).toBe(120);
    expect(detail.booksUpdated[0].progressFrom).toBe(0);
    expect(detail.booksUpdated[0].progressTo).toBe(120);
    expect(detail.booksUpdated[0].startedToday).toBe(true);
    expect(detail.booksUpdated[0].finishedToday).toBe(true);
    expect(detail.quotesAdded).toHaveLength(1);
    expect(detail.notesAdded).toHaveLength(1);

    const empty = buildDayDetail({
      books: [book1],
      activityMap: {},
      dateKey: '2026-01-05',
      locale: 'en',
    });
    expect(empty.isEmpty).toBe(true);
  });

  it('falls back to estimated backfill data when reading_activity store is empty', () => {
    const books = [
      makeBook({
        id: 'est-1',
        status: 'completed',
        totalPages: 250,
        pagesRead: 250,
        finishDate: '2026-12-10',
      }),
    ];
    const eff = getEffectiveActivityMap(books, {});
    expect(eff.usingEstimatedFallback).toBe(true);
    expect(eff.map['2026-12-10']?.estimated).toBe(true);
    expect(eff.map['2026-12-10']?.pages).toBe(250);
  });
});

describe('year analytics & undated finished books', () => {
  it('separates undated finished books from monthly numbers and computes exact totals', () => {
    const books: Book[] = [
      makeBook({ id: 'd1', status: 'completed', genre: 'Sci-Fi', totalPages: 300, rating: 5, finishDate: '2026-01-12' }),
      makeBook({ id: 'd2', status: 'completed', genre: 'Sci-Fi', totalPages: 200, rating: 4, finishDate: '2026-12-03' }),
      makeBook({ id: 'd3', status: 'completed', genre: 'History', totalPages: 400, rating: 3, finishDate: '2026-12-18' }),
      makeBook({ id: 'old', status: 'completed', genre: 'Fiction', totalPages: 250, rating: 5, finishDate: '2025-07-04' }),
      makeBook({ id: 'u1', status: 'completed', genre: 'Fiction', totalPages: 180, finishDate: undefined }),
      makeBook({ id: 'u2', status: 'completed', genre: 'Fiction', totalPages: 220, finishDate: '' }),
    ];
    const activityMap: Record<string, ReadingActivityEntry> = {
      '2026-12-01': makeActivity('2026-12-01', 50, ['d2']),
      '2026-12-02': makeActivity('2026-12-02', 70, ['d2']),
      '2026-12-03': makeActivity('2026-12-03', 80, ['d2'], ['d2']),
    };

    const years = getAvailableYears(books, activityMap, 2026);
    expect(years).toEqual([2026, 2025]);

    const yr = buildYearAnalytics({
      books,
      activityMap,
      year: 2026,
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });

    expect(yr.booksFinished).toBe(3); // excludes 2025 and 2 undated
    expect(yr.undatedFinishedCount).toBe(2);
    expect(yr.undatedFinishedBooks.map((b) => b.id).sort()).toEqual(['u1', 'u2']);
    expect(yr.activeDays).toBe(3);
    expect(yr.bestStreak).toBe(3);
    expect(yr.bestMonth?.label).toBe('Dec');
    expect(yr.bestMonth?.books).toBe(2);
    expect(yr.averageRating).toBeCloseTo(4.0, 2);
    expect(yr.topGenres[0]).toEqual({ genre: 'Sci-Fi', count: 2 });
    expect(yr.heatmapBlocks).toHaveLength(12);
    expect(yr.heatmapBlocks[0].label).toBe('Jan');
    expect(yr.heatmapBlocks[11].label).toBe('Dec');
    expect(yr.heatmapBlocks[11].isCurrentMonth).toBe(true);
    expect(yr.monthGroups.map((g) => g.label)).toEqual(['Dec', 'Jan']);
  });

  it('tracks month boundaries and alternating parity on the 26-week Streak heatmap', () => {
    const hm = buildHeatmapWeeks({}, '2026-12-23', 26);
    expect(hm.weeks).toHaveLength(26);
    expect(hm.monthLabels.length).toBeGreaterThanOrEqual(5);
    expect(hm.monthStartWeeks.length).toBeGreaterThanOrEqual(4);
    expect(hm.weekMonthParity).toHaveLength(26);
  });
});

describe('layout migration (keeps order, appends Year card visible by default)', () => {
  it('appends year_analytics at the end without resetting saved cardOrder or hiddenCards', () => {
    const saved = normalizeDashboardSettings({
      startPage: 'library',
      cardOrder: ['yearly_goal', 'your_week', 'currently_reading'],
      hiddenCards: ['pick_for_me'],
    });
    expect(saved.cardOrder.slice(0, 3)).toEqual(['yearly_goal', 'your_week', 'currently_reading']);
    expect(saved.cardOrder[saved.cardOrder.length - 1]).toBe('year_analytics');
    expect(saved.hiddenCards).toEqual(['pick_for_me']);
    expect(saved.hiddenCards).not.toContain('year_analytics');
    expect(saved.weekStart).toBe(1);

    const sun = normalizeDashboardSettings({ weekStart: 0 });
    expect(sun.weekStart).toBe(0);

    const defaults = getDefaultDashboardSettings();
    expect(defaults.cardOrder).toEqual(DEFAULT_DASHBOARD_CARD_ORDER);
    expect(defaults.cardOrder[defaults.cardOrder.length - 1]).toBe('year_analytics');
  });
});

describe('rendering, motion safety & 2,000-book perf', () => {
  it('renders CalendarCard, YearCard, and YearInBooksModal cleanly with zero backdrop-filter/transition-all', () => {
    const books = [
      makeBook({ id: 'b1', status: 'completed', finishDate: '2026-12-20', rating: 4.5, totalPages: 320 }),
      makeBook({ id: 'b2', status: 'completed', finishDate: undefined, totalPages: 210 }),
    ];
    const calHtml = renderToStaticMarkup(
      <CalendarCard books={books} activityMap={{}} todayKey="2026-12-23" weekStart={1} onSelectBook={vi.fn()} />
    );
    expect(calHtml).toContain('Dec 2026');
    expect(calHtml).toContain('Week');
    expect(calHtml).toContain('Month');

    const yearHtml = renderToStaticMarkup(
      <YearCard
        books={books}
        activityMap={{}}
        todayKey="2026-12-23"
        weekStart={1}
        onOpenYearInBooks={vi.fn()}
        onSelectBook={vi.fn()}
      />
    );
    expect(yearHtml).toContain('Year in Books');
    expect(yearHtml).toContain('Less');
    expect(yearHtml).toContain('More');

    const modalHtml = renderToStaticMarkup(
      <YearInBooksModal
        isOpen
        onClose={vi.fn()}
        books={books}
        initialYear={2026}
        weekStart={1}
        onSelectBook={vi.fn()}
      />
    );
    expect(modalHtml).toContain('Year in Books');
    expect(modalHtml).toContain('1 finished book has no date');

    for (const file of [
      'src/components/CalendarCard.tsx',
      'src/components/DayDetailInline.tsx',
      'src/components/YearCard.tsx',
      'src/components/YearHeatmapGrid.tsx',
      'src/components/YearInBooksModal.tsx',
    ]) {
      const src = readFileSync(resolve(file), 'utf8');
      expect(findBackdropFilterClasses(src), file).toEqual([]);
      expect(findTransitionAllClasses(src), file).toEqual([]);
    }
  });

  it('meets 834-book (<50ms) and 2,000-book (<100ms) perf budgets with WeakMap caching', () => {
    const books2000: Book[] = Array.from({ length: 2000 }, (_, i) =>
      makeBook({
        id: `p-${i}`,
        status: i % 3 === 0 ? 'completed' : i % 3 === 1 ? 'reading' : 'planned',
        genre: ['Fiction', 'History', 'Science'][i % 3],
        rating: (i % 5) + 1,
        finishDate: i % 3 === 0 && i % 9 !== 0 ? `2026-${String((i % 12) + 1).padStart(2, '0')}-15` : undefined,
        totalPages: 280,
        pagesRead: i % 3 === 0 ? 280 : 50,
      })
    );
    const activityMap: Record<string, ReadingActivityEntry> = {};
    for (let d = 1; d <= 28; d += 1) {
      const key = `2026-12-${String(d).padStart(2, '0')}`;
      activityMap[key] = makeActivity(key, 30 + d, [`p-${d}`]);
    }

    const t0 = performance.now();
    const s834 = buildDashboardSnapshot({
      books: books2000.slice(0, 834),
      activityMap,
      goal: { year: 2026, targetBooks: 24, targetPages: 8000 },
      todayKey: '2026-12-23',
    });
    expect(performance.now() - t0).toBeLessThan(50);
    expect(s834.breakdown.totalBooks).toBe(834);

    const t1 = performance.now();
    const y1 = buildYearAnalytics({
      books: books2000,
      activityMap,
      year: 2026,
      todayKey: '2026-12-23',
      weekStart: 1,
    });
    const coldMs = performance.now() - t1;
    expect(coldMs).toBeLessThan(100);

    const t2 = performance.now();
    const y2 = buildYearAnalytics({
      books: books2000,
      activityMap,
      year: 2026,
      todayKey: '2026-12-23',
      weekStart: 1,
    });
    expect(y2).toBe(y1); // Exact cached reference!
    expect(performance.now() - t2).toBeLessThan(2);
  });
});
