/**
 * Pure, memoizable Dashboard & Reading Insights selectors.
 * Single source of truth so Dashboard and ReadingInsightsModal always agree.
 *
 * ZERO mock numbers, ZERO hardcoded WPM, 100% real library + reading_activity data.
 */

import type { Book, ReadingActivityEntry, ReadingGoal } from '../types/book';
import { getBookFinishTimestamp, getBookProgressPercent } from './bookProgress';
import { addLocalDays, diffLocalDays, isValidLocalDateKey, parseLocalDateKey, toLocalDateKey } from './readingActivity';

export { getBookFinishTimestamp };

export type ActivityMap = Readonly<Record<string, ReadingActivityEntry>>;

export const PACE_WINDOW_DAYS = 30;
export const PACE_MIN_ACTIVE_DAYS = 3;
export const HEATMAP_DEFAULT_WEEKS = 26;

export interface ReadingPaceResult {
  windowDays: number;
  activeDays: number;
  totalPages: number;
  pagesPerActiveDay: number | null;
  hasEnoughData: boolean;
  emptyMessage: string;
}

export interface EstimatedFinishResult {
  dateKey: string;
  label: string;
  daysLeft: number;
}

export interface StreakResult {
  currentStreak: number;
  bestStreak: number;
  totalActiveDays: number;
  todayActive: boolean;
}

export interface HeatmapCell {
  date: string;
  pages: number;
  finishedCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
  estimated: boolean;
}

export interface HeatmapMonthLabel {
  weekIndex: number;
  label: string;
}

export interface HeatmapResult {
  weeks: HeatmapCell[][];
  monthLabels: HeatmapMonthLabel[];
  /** Week indices where a new calendar month begins (for subtle gap/separator). */
  monthStartWeeks: number[];
  /** Parity (0 | 1) per week column based on month index for subtle alternating tint. */
  weekMonthParity: Array<0 | 1>;
  maxPages: number;
  activeDaysInRange: number;
  totalPagesInRange: number;
}

export interface HighlightOfDay {
  id: string;
  kind: 'quote' | 'highlight';
  text: string;
  note?: string;
  page?: number | string;
  book: Book;
}

export interface PickForMeResult {
  book: Book;
  daysOnShelf: number;
}

export interface SeriesNextUpItem {
  seriesName: string;
  readCount: number;
  totalCount: number;
  pagesRead: number;
  totalPages: number;
  nextUpBook: Book;
  books: Book[];
  missingIndexes: number[];
}

export interface WeekDaySummary {
  date: string;
  dayLabel: string;
  dayNumber: number;
  isToday: boolean;
  pages: number;
  finishedCount: number;
  books: Book[];
  estimated: boolean;
}

export interface YourWeekResult {
  days: WeekDaySummary[];
  weekPagesTotal: number;
  activeDaysCount: number;
}

export interface YearlyGoalProgress {
  year: number;
  targetBooks: number;
  targetPages: number;
  completedBooks: number;
  completedPages: number;
  booksPercent: number;
  pagesPercent: number;
}

export interface LibraryBreakdown {
  totalBooks: number;
  completedCount: number;
  readingCount: number;
  plannedCount: number;
  pausedCount: number;
  totalPagesRead: number;
  totalMinutesLogged: number;
  hasLoggedMinutes: boolean;
  topGenres: Array<{ genre: string; count: number }>;
  avgRating: number | null;
  ratedCount: number;
}

export interface DashboardSnapshot {
  todayKey: string;
  currentlyReading: Book[];
  highlightOfDay: HighlightOfDay | null;
  pickForMe: PickForMeResult | null;
  seriesNextUp: SeriesNextUpItem[];
  yourWeek: YourWeekResult;
  yearlyGoal: YearlyGoalProgress;
  streak: StreakResult;
  heatmap: HeatmapResult;
  pace: ReadingPaceResult;
  recentlyCompleted: Book[];
  recentlyAdded: Book[];
  discoverUnread: Book | null;
  breakdown: LibraryBreakdown;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getLastProgressTimestamp(book: Book): number {
  if (Array.isArray(book.progressLog) && book.progressLog.length > 0) {
    const last = book.progressLog[book.progressLog.length - 1];
    if (last && typeof last.at === 'number' && Number.isFinite(last.at)) {
      return last.at;
    }
  }
  if (typeof book.updatedAt === 'number' && Number.isFinite(book.updatedAt)) {
    return book.updatedAt;
  }
  if (typeof book.updatedAt === 'string') {
    const parsed = Date.parse(book.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return book.addedAt || 0;
}

export function isActiveActivityDay(entry: ReadingActivityEntry | undefined | null): boolean {
  if (!entry) return false;
  return (entry.pages || 0) > 0 || (Array.isArray(entry.finishedIds) && entry.finishedIds.length > 0);
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatShortLocalDate(dateKey: string, referenceYear: number): string {
  const dt = parseLocalDateKey(dateKey);
  const base = `${MONTH_SHORT[dt.getMonth()]} ${dt.getDate()}`;
  return dt.getFullYear() !== referenceYear ? `${base}, ${dt.getFullYear()}` : base;
}

export function getBookPrimaryLink(book: Book): string | null {
  if (Array.isArray(book.sources)) {
    const live = book.sources.find((s) => !s.deletedAt && typeof s.url === 'string' && s.url.trim().length > 0);
    if (live) return live.url.trim();
  }
  if (book.gdriveUrl && book.gdriveUrl.trim()) return book.gdriveUrl.trim();
  if (book.pdfDriveUrl && book.pdfDriveUrl.trim()) return book.pdfDriveUrl.trim();
  if (book.tgLink && book.tgLink.trim()) return book.tgLink.trim();
  if (book.fileUrl && book.fileUrl.trim()) return book.fileUrl.trim();
  return null;
}

export function bookHasReadableLink(book: Book): boolean {
  return getBookPrimaryLink(book) !== null;
}

// ---------------------------------------------------------------------------
// Streaks & Heatmap (DST-proof local calendar math)
// ---------------------------------------------------------------------------

/**
 * Counts a day as active if pages > 0 or at least one book was finished.
 * A missed day breaks the current streak ONLY after local midnight:
 * if today isn't logged yet, an active run ending yesterday stays alive.
 */
export function computeStreaks(activityMap: ActivityMap, todayKey: string): StreakResult {
  const activeDates: string[] = [];
  for (const key of Object.keys(activityMap)) {
    if (!isValidLocalDateKey(key)) continue;
    if (key > todayKey) continue;
    if (isActiveActivityDay(activityMap[key])) {
      activeDates.push(key);
    }
  }

  if (activeDates.length === 0) {
    return { currentStreak: 0, bestStreak: 0, totalActiveDays: 0, todayActive: false };
  }

  activeDates.sort();

  // Best streak across entire history (DST-proof calendar day delta === 1)
  let bestStreak = 1;
  let running = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    const delta = diffLocalDays(activeDates[i - 1], activeDates[i]);
    if (delta === 1) {
      running += 1;
      if (running > bestStreak) bestStreak = running;
    } else if (delta > 1) {
      running = 1;
    }
  }

  const todayActive = isActiveActivityDay(activityMap[todayKey]);
  const anchorKey = todayActive ? todayKey : addLocalDays(todayKey, -1);

  let currentStreak = 0;
  let cursor = anchorKey;
  while (isActiveActivityDay(activityMap[cursor])) {
    currentStreak += 1;
    cursor = addLocalDays(cursor, -1);
  }

  return {
    currentStreak,
    bestStreak: Math.max(bestStreak, currentStreak),
    totalActiveDays: activeDates.length,
    todayActive,
  };
}

export function getHeatmapIntensityLevel(
  pages: number,
  finishedCount: number,
  maxPages: number
): 0 | 1 | 2 | 3 | 4 {
  if (pages <= 0 && finishedCount <= 0) return 0;
  if (pages <= 0 && finishedCount > 0) return 2;
  if (maxPages <= 0) return 1;
  const ratio = pages / maxPages;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.5) return 3;
  if (ratio >= 0.25) return 2;
  return 1;
}

/**
 * Builds a 26-week heatmap grid (Mon..Sun columns or Sun..Sat aligned so the last
 * column contains `todayKey`). Intensity buckets scale cleanly against peak pages.
 */
export function buildHeatmapWeeks(
  activityMap: ActivityMap,
  todayKey: string,
  weekCount = HEATMAP_DEFAULT_WEEKS
): HeatmapResult {
  const safeWeeks = Math.max(1, Math.trunc(weekCount));
  const todayDt = parseLocalDateKey(todayKey);
  const todayDow = todayDt.getDay(); // 0=Sun..6=Sat
  const endOfWeekKey = addLocalDays(todayKey, 6 - todayDow);
  const startKey = addLocalDays(endOfWeekKey, -(safeWeeks * 7 - 1));

  // First pass: find max pages inside window for relative intensity buckets
  let maxPages = 0;
  let activeDaysInRange = 0;
  let totalPagesInRange = 0;
  const rawDates: string[] = [];

  for (let i = 0; i < safeWeeks * 7; i += 1) {
    const key = addLocalDays(startKey, i);
    rawDates.push(key);
    if (key > todayKey) continue;
    const entry = activityMap[key];
    if (isActiveActivityDay(entry)) {
      activeDaysInRange += 1;
      const p = entry?.pages || 0;
      totalPagesInRange += p;
      if (p > maxPages) maxPages = p;
    }
  }

  const weeks: HeatmapCell[][] = [];
  const monthLabels: HeatmapMonthLabel[] = [];
  const monthStartWeeks: number[] = [];
  const weekMonthParity: Array<0 | 1> = [];
  let lastLabeledMonth = -1;
  let lastColMonth = -1;
  let parity: 0 | 1 = 0;

  for (let w = 0; w < safeWeeks; w += 1) {
    const col: HeatmapCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const key = rawDates[w * 7 + d];
      const isFuture = key > todayKey;
      const entry = isFuture ? undefined : activityMap[key];
      const pages = entry?.pages || 0;
      const finishedCount = entry?.finishedIds?.length || 0;
      col.push({
        date: key,
        pages,
        finishedCount,
        level: isFuture ? 0 : getHeatmapIntensityLevel(pages, finishedCount, maxPages),
        isToday: key === todayKey,
        isFuture,
        estimated: Boolean(entry?.estimated),
      });
    }

    // Use the first day of the week column to anchor month boundaries (if a day inside the week is the 1st, prefer that month)
    const firstInMonthCell = col.find((c) => c.date.endsWith('-01'));
    const anchorDt = parseLocalDateKey(firstInMonthCell ? firstInMonthCell.date : col[0].date);
    const colMonth = anchorDt.getMonth();

    if (lastColMonth !== -1 && colMonth !== lastColMonth) {
      monthStartWeeks.push(w);
      parity = parity === 0 ? 1 : 0;
    }
    lastColMonth = colMonth;
    weekMonthParity.push(parity);

    if (colMonth !== lastLabeledMonth) {
      // Avoid crowding two labels in adjacent columns at the very left edge
      const prev = monthLabels[monthLabels.length - 1];
      if (!prev || w - prev.weekIndex >= 2) {
        const locale =
          typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en';
        let label = MONTH_SHORT[colMonth];
        if (!/^en($|-)/i.test(locale)) {
          try {
            label = new Intl.DateTimeFormat(locale, { month: 'short' }).format(anchorDt);
          } catch {
            label = MONTH_SHORT[colMonth];
          }
        }
        monthLabels.push({ weekIndex: w, label });
        lastLabeledMonth = colMonth;
      }
    }

    weeks.push(col);
  }

  return {
    weeks,
    monthLabels,
    monthStartWeeks,
    weekMonthParity,
    maxPages,
    activeDaysInRange,
    totalPagesInRange,
  };
}

// ---------------------------------------------------------------------------
// Pace & Finish Date Estimate (No hardcoded WPM or mocks)
// ---------------------------------------------------------------------------

export function computeReadingPace(
  activityMap: ActivityMap,
  todayKey: string,
  windowDays = PACE_WINDOW_DAYS,
  minActiveDays = PACE_MIN_ACTIVE_DAYS
): ReadingPaceResult {
  let activeDays = 0;
  let totalPages = 0;

  for (let offset = 0; offset < windowDays; offset += 1) {
    const key = addLocalDays(todayKey, -offset);
    const entry = activityMap[key];
    if (isActiveActivityDay(entry)) {
      activeDays += 1;
      totalPages += entry?.pages || 0;
    }
  }

  const hasEnoughData = activeDays >= minActiveDays && totalPages > 0;
  return {
    windowDays,
    activeDays,
    totalPages,
    pagesPerActiveDay: hasEnoughData ? totalPages / activeDays : null,
    hasEnoughData,
    emptyMessage: 'Log a few days to see an estimate',
  };
}

export function estimateFinishDate(
  book: Pick<Book, 'pagesRead' | 'totalPages' | 'status'>,
  pace: ReadingPaceResult,
  todayKey: string
): EstimatedFinishResult | null {
  if (!pace.hasEnoughData || !pace.pagesPerActiveDay || pace.pagesPerActiveDay <= 0) {
    return null;
  }
  if (book.status === 'completed') return null;
  if (!book.totalPages || book.totalPages <= 0) return null;
  const remaining = book.totalPages - (book.pagesRead || 0);
  if (remaining <= 0) return null;

  const daysLeft = Math.max(1, Math.ceil(remaining / pace.pagesPerActiveDay));
  const dateKey = addLocalDays(todayKey, daysLeft);
  const currentYear = parseLocalDateKey(todayKey).getFullYear();

  return {
    dateKey,
    label: `~${formatShortLocalDate(dateKey, currentYear)}`,
    daysLeft,
  };
}

// ---------------------------------------------------------------------------
// Card Selectors
// ---------------------------------------------------------------------------

export function selectCurrentlyReading(books: ReadonlyArray<Book>): Book[] {
  return books
    .filter((b) => !b.deletedAt && !b.purgedAt && b.status === 'reading')
    .sort((a, b) => getLastProgressTimestamp(b) - getLastProgressTimestamp(a));
}

export function selectHighlightOfDay(
  books: ReadonlyArray<Book>,
  todayKey: string,
  salt = 0
): HighlightOfDay | null {
  const pool: HighlightOfDay[] = [];
  for (const book of books) {
    if (book.deletedAt || book.purgedAt) continue;
    if (Array.isArray(book.quotes)) {
      for (const q of book.quotes) {
        if (!q || q.deletedAt || q.purgedAt || !q.text?.trim()) continue;
        pool.push({
          id: `q:${book.id}:${q.id}`,
          kind: 'quote',
          text: q.text.trim(),
          note: q.note?.trim() || undefined,
          page: q.page,
          book,
        });
      }
    }
    if (Array.isArray(book.highlights)) {
      for (const h of book.highlights) {
        if (!h || h.deletedAt || h.purgedAt || !h.text?.trim()) continue;
        // Avoid duplicating quote entries mirrored into highlights with same text
        if (pool.some((p) => p.book.id === book.id && p.text === h.text.trim())) continue;
        pool.push({
          id: `h:${book.id}:${h.id}`,
          kind: 'highlight',
          text: h.text.trim(),
          note: h.note?.trim() || undefined,
          page: h.page,
          book,
        });
      }
    }
  }
  if (pool.length === 0) return null;
  // Sort deterministically so array order changes don't jitter today's pick
  pool.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seed = hashString(`${todayKey}#${salt}`);
  return pool[seed % pool.length];
}

export function selectPickForMe(
  books: ReadonlyArray<Book>,
  todayKey: string,
  salt = 0
): PickForMeResult | null {
  const unread = books
    .filter(
      (b) =>
        !b.deletedAt &&
        !b.purgedAt &&
        b.status === 'planned' &&
        (b.pagesRead || 0) === 0 &&
        getBookProgressPercent(b) === 0
    )
    .sort(
      (a, b) =>
        (a.addedAt || 0) - (b.addedAt || 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );

  if (unread.length === 0) return null;

  const picked = salt === 0 ? unread[0] : unread[hashString(`pick:${todayKey}:${salt}`) % unread.length];
  const addedKey = picked.addedAt ? toLocalDateKey(picked.addedAt) : todayKey;
  const daysOnShelf = Math.max(0, diffLocalDays(addedKey, todayKey));

  return { book: picked, daysOnShelf };
}

export function selectSeriesNextUp(books: ReadonlyArray<Book>): SeriesNextUpItem[] {
  const map = new Map<string, Book[]>();
  for (const b of books) {
    if (b.deletedAt || b.purgedAt || !b.series?.trim()) continue;
    const key = b.series.trim();
    const list = map.get(key);
    if (list) list.push(b);
    else map.set(key, [b]);
  }

  const items: SeriesNextUpItem[] = [];
  map.forEach((groupBooks, seriesName) => {
    const sorted = groupBooks
      .slice()
      .sort(
        (a, b) =>
          (a.seriesIndex ?? 9999) - (b.seriesIndex ?? 9999) ||
          (a.title < b.title ? -1 : a.title > b.title ? 1 : 0)
      );

    let readCount = 0;
    let pagesRead = 0;
    let totalPages = 0;
    const presentNums = new Set<number>();

    for (const b of sorted) {
      if (b.status === 'completed') readCount += 1;
      pagesRead += b.pagesRead || 0;
      totalPages += b.totalPages || 0;
      if (typeof b.seriesIndex === 'number' && Number.isInteger(b.seriesIndex) && b.seriesIndex >= 1) {
        presentNums.add(b.seriesIndex);
      }
    }

    const missingIndexes: number[] = [];
    if (presentNums.size >= 2) {
      const nums = Array.from(presentNums).sort((a, b) => a - b);
      const maxNum = Math.min(nums[nums.length - 1], 50);
      for (let n = 1; n < maxNum; n += 1) {
        if (!presentNums.has(n)) missingIndexes.push(n);
      }
    }

    const inProgress = sorted.find((b) => b.status === 'reading');
    const nextUnread = sorted.find((b) => b.status !== 'completed');
    const nextUpBook = inProgress || nextUnread || sorted[0];

    items.push({
      seriesName,
      readCount,
      totalCount: sorted.length,
      pagesRead,
      totalPages,
      nextUpBook,
      books: sorted,
      missingIndexes,
    });
  });

  // Sort: active unfinished series first, then by count desc, then alphabetically
  return items.sort((a, b) => {
    const aDone = a.readCount >= a.totalCount ? 1 : 0;
    const bDone = b.readCount >= b.totalCount ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const aReading = a.nextUpBook.status === 'reading' ? 0 : 1;
    const bReading = b.nextUpBook.status === 'reading' ? 0 : 1;
    if (aReading !== bReading) return aReading - bReading;
    return b.totalCount - a.totalCount || (a.seriesName < b.seriesName ? -1 : a.seriesName > b.seriesName ? 1 : 0);
  });
}

export function selectYourWeek(
  books: ReadonlyArray<Book>,
  activityMap: ActivityMap,
  todayKey: string
): YourWeekResult {
  const bookById = new Map<string, Book>();
  for (const b of books) {
    if (!b.deletedAt && !b.purgedAt) bookById.set(b.id, b);
  }

  const days: WeekDaySummary[] = [];
  let weekPagesTotal = 0;
  let activeDaysCount = 0;

  for (let i = 6; i >= 0; i -= 1) {
    const date = addLocalDays(todayKey, -i);
    const dt = parseLocalDateKey(date);
    const entry = activityMap[date];
    const pages = entry?.pages || 0;
    const finishedCount = entry?.finishedIds?.length || 0;
    const ids = new Set<string>([...(entry?.finishedIds || []), ...(entry?.bookIds || [])]);
    const dayBooks: Book[] = [];
    ids.forEach((id) => {
      const b = bookById.get(id);
      if (b) dayBooks.push(b);
    });

    if (pages > 0 || finishedCount > 0) {
      activeDaysCount += 1;
      weekPagesTotal += pages;
    }

    days.push({
      date,
      dayLabel: DAY_SHORT[dt.getDay()],
      dayNumber: dt.getDate(),
      isToday: date === todayKey,
      pages,
      finishedCount,
      books: dayBooks,
      estimated: Boolean(entry?.estimated),
    });
  }

  return { days, weekPagesTotal, activeDaysCount };
}

export function selectYearlyGoalProgress(
  books: ReadonlyArray<Book>,
  goal: ReadingGoal,
  currentYear: number
): YearlyGoalProgress {
  let completedBooks = 0;
  let completedPages = 0;

  for (const b of books) {
    if (b.deletedAt || b.purgedAt || b.status !== 'completed') continue;
    let finishYear: number | null = null;
    const finishDate = b.finishDate;
    if (typeof finishDate === 'string' && (isValidLocalDateKey(finishDate) || /^\d{4}/.test(finishDate))) {
      finishYear = Number(finishDate.slice(0, 4));
    }
    if (finishYear === null) {
      if (typeof b.updatedAt === 'number' && b.updatedAt > 0) {
        finishYear = new Date(b.updatedAt).getFullYear();
      } else if (typeof b.updatedAt === 'string') {
        const parsed = Date.parse(b.updatedAt);
        if (Number.isFinite(parsed)) finishYear = new Date(parsed).getFullYear();
      }
    }

    if (finishYear === currentYear) {
      completedBooks += 1;
      completedPages += b.totalPages > 0 ? b.totalPages : (b.pagesRead || 0);
    }
  }

  const targetBooks = Math.max(1, goal?.targetBooks || 24);
  const targetPages = Math.max(1, goal?.targetPages || 7500);

  return {
    year: goal?.year || currentYear,
    targetBooks,
    targetPages,
    completedBooks,
    completedPages,
    booksPercent: Math.min(100, Math.round((completedBooks / targetBooks) * 100)),
    pagesPercent: Math.min(100, Math.round((completedPages / targetPages) * 100)),
  };
}

export function getBookDisplayFinishDate(
  book: Pick<Book, 'finishDate'>,
  referenceYear: number
): string | null {
  const fd = typeof book.finishDate === 'string' ? book.finishDate.trim() : '';
  if (!fd) return null;
  let dt: Date | null = null;
  if (isValidLocalDateKey(fd)) {
    dt = parseLocalDateKey(fd);
  } else {
    const parsed = Date.parse(fd);
    if (Number.isFinite(parsed)) dt = new Date(parsed);
  }
  if (!dt) return null;
  const base = `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;
  return dt.getFullYear() !== referenceYear ? `${base} ${dt.getFullYear()}` : base;
}

export function selectRecentlyCompleted(
  books: ReadonlyArray<Book>,
  limit = 6,
  excludeIds?: ReadonlySet<string>
): Book[] {
  return books
    .filter((b) => {
      if (b.deletedAt || b.purgedAt) return false;
      if (excludeIds && excludeIds.has(b.id)) return false;
      const st = String(b.status || '').toLowerCase();
      return st === 'completed' || st === 'finished';
    })
    .sort((a, b) => getBookFinishTimestamp(b) - getBookFinishTimestamp(a))
    .slice(0, Math.max(0, limit));
}

export function selectRecentlyAdded(books: ReadonlyArray<Book>, limit = 10): Book[] {
  return books
    .filter((b) => !b.deletedAt && !b.purgedAt)
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
    .slice(0, limit);
}

export function selectDiscoverUnread(
  books: ReadonlyArray<Book>,
  todayKey: string,
  salt = 0
): Book | null {
  const pool = books.filter(
    (b) => !b.deletedAt && !b.purgedAt && b.status === 'planned' && (b.pagesRead || 0) === 0
  );
  if (pool.length === 0) return null;
  pool.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return pool[hashString(`discover:${todayKey}:${salt}`) % pool.length];
}

export function selectLibraryBreakdown(books: ReadonlyArray<Book>): LibraryBreakdown {
  let totalBooks = 0;
  let completedCount = 0;
  let readingCount = 0;
  let plannedCount = 0;
  let pausedCount = 0;
  let totalPagesRead = 0;
  let totalMinutesLogged = 0;
  let ratingSum = 0;
  let ratedCount = 0;
  const genreCounts = new Map<string, number>();

  for (const b of books) {
    if (b.deletedAt || b.purgedAt) continue;
    totalBooks += 1;
    if (b.status === 'completed') completedCount += 1;
    else if (b.status === 'reading') readingCount += 1;
    else if (b.status === 'planned') plannedCount += 1;
    else if (b.status === 'paused') pausedCount += 1;

    totalPagesRead += b.pagesRead || 0;
    if (typeof b.readingTimeMinutes === 'number' && b.readingTimeMinutes > 0) {
      totalMinutesLogged += b.readingTimeMinutes;
    }
    if (b.rating && b.rating > 0) {
      ratingSum += b.rating;
      ratedCount += 1;
    }
    if (b.genre && b.genre.trim()) {
      const g = b.genre.trim();
      genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    }
  }

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  return {
    totalBooks,
    completedCount,
    readingCount,
    plannedCount,
    pausedCount,
    totalPagesRead,
    totalMinutesLogged,
    hasLoggedMinutes: totalMinutesLogged > 0,
    topGenres,
    avgRating: ratedCount > 0 ? ratingSum / ratedCount : null,
    ratedCount,
  };
}

interface CachedDashboardSnapshot {
  activityMap: ActivityMap;
  snapshot: DashboardSnapshot;
}

const MAX_SNAPSHOT_CACHE_PER_BOOKS = 8;
const dashboardSnapshotCache = new WeakMap<
  ReadonlyArray<Book>,
  Map<string, CachedDashboardSnapshot>
>();

/** Builds the complete Dashboard snapshot in a single cohesive pass (with reference caching). */
export function buildDashboardSnapshot(params: {
  books: ReadonlyArray<Book>;
  activityMap: ActivityMap;
  goal: ReadingGoal;
  todayKey?: string;
  highlightSalt?: number;
  pickSalt?: number;
  discoverSalt?: number;
}): DashboardSnapshot {
  const todayKey = params.todayKey ?? toLocalDateKey(Date.now());
  const highlightSalt = params.highlightSalt ?? 0;
  const pickSalt = params.pickSalt ?? 0;
  const discoverSalt = params.discoverSalt ?? 0;
  const cacheKey = `${todayKey}|${params.goal?.year ?? 0}|${params.goal?.targetBooks ?? 0}|${params.goal?.targetPages ?? 0}|${highlightSalt}|${pickSalt}|${discoverSalt}`;

  let inner = dashboardSnapshotCache.get(params.books);
  if (inner) {
    const hit = inner.get(cacheKey);
    if (hit && hit.activityMap === params.activityMap) {
      return hit.snapshot;
    }
  } else {
    inner = new Map<string, CachedDashboardSnapshot>();
    dashboardSnapshotCache.set(params.books, inner);
  }

  const currentYear = parseLocalDateKey(todayKey).getFullYear();
  const currentlyReading = selectCurrentlyReading(params.books);
  const readingIds = new Set(currentlyReading.map((b) => b.id));

  const snapshot: DashboardSnapshot = {
    todayKey,
    currentlyReading,
    highlightOfDay: selectHighlightOfDay(params.books, todayKey, highlightSalt),
    pickForMe: selectPickForMe(params.books, todayKey, pickSalt),
    seriesNextUp: selectSeriesNextUp(params.books),
    yourWeek: selectYourWeek(params.books, params.activityMap, todayKey),
    yearlyGoal: selectYearlyGoalProgress(params.books, params.goal, currentYear),
    streak: computeStreaks(params.activityMap, todayKey),
    heatmap: buildHeatmapWeeks(params.activityMap, todayKey, HEATMAP_DEFAULT_WEEKS),
    pace: computeReadingPace(params.activityMap, todayKey, PACE_WINDOW_DAYS, PACE_MIN_ACTIVE_DAYS),
    recentlyCompleted: selectRecentlyCompleted(params.books, 6, readingIds),
    recentlyAdded: selectRecentlyAdded(params.books, 10),
    discoverUnread: selectDiscoverUnread(params.books, todayKey, discoverSalt),
    breakdown: selectLibraryBreakdown(params.books),
  };

  if (inner.size >= MAX_SNAPSHOT_CACHE_PER_BOOKS) {
    const oldestKey = inner.keys().next().value;
    if (oldestKey !== undefined) inner.delete(oldestKey);
  }
  inner.set(cacheKey, { activityMap: params.activityMap, snapshot });
  return snapshot;
}
