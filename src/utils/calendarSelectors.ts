/**
 * Pure, DST-safe Calendar & Year-in-Books selectors.
 * Single source of truth shared by CalendarCard, YearCard, YearInBooksModal,
 * and ReadingInsightsModal.
 *
 * ZERO mock data, ZERO 24h millisecond arithmetic (all local YYYY-MM-DD keys),
 * bounded WeakMap reference caching keyed by books + activityMap refs.
 */

import type { Book, ReadingActivityEntry } from '../types/book';
import type { ActivityMap } from './dashboardSelectors';
import { getHeatmapIntensityLevel, isActiveActivityDay } from './dashboardSelectors';
import {
  addLocalDays,
  buildBackfillActivityEntries,
  diffLocalDays,
  isValidLocalDateKey,
  parseLocalDateKey,
  toLocalDateKey,
} from './readingActivity';
import type { WeekStart } from './dashboardSettings';

export const ENGLISH_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export const ENGLISH_WEEKDAYS_SHORT = [
  'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',
] as const;

const monthFormatterCache = new Map<string, Intl.DateTimeFormat>();
const weekdayFormatterCache = new Map<string, Intl.DateTimeFormat>();

function resolveEffectiveLocale(locale?: string): string {
  if (locale && locale.trim()) return locale.trim();
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en';
}

function isEnglishLocale(locale: string): boolean {
  return /^en($|-)/i.test(locale);
}

/**
 * 3-letter month name: English "Jan".."Dec", or the device locale's short form
 * when not English.
 */
export function formatShortMonthName(monthIndex: number, locale?: string): string {
  const safe = ((Math.trunc(monthIndex) % 12) + 12) % 12;
  const effLocale = resolveEffectiveLocale(locale);
  if (isEnglishLocale(effLocale)) {
    return ENGLISH_MONTHS_SHORT[safe];
  }
  try {
    let fmt = monthFormatterCache.get(effLocale);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat(effLocale, { month: 'short' });
      monthFormatterCache.set(effLocale, fmt);
    }
    return fmt.format(new Date(2026, safe, 15, 12, 0, 0, 0));
  } catch {
    return ENGLISH_MONTHS_SHORT[safe];
  }
}

/** 3-letter weekday name: Sun..Sat (0..6), localized when device isn't English. */
export function formatShortWeekdayName(dow: number, locale?: string): string {
  const safe = ((Math.trunc(dow) % 7) + 7) % 7;
  const effLocale = resolveEffectiveLocale(locale);
  if (isEnglishLocale(effLocale)) {
    return ENGLISH_WEEKDAYS_SHORT[safe];
  }
  try {
    let fmt = weekdayFormatterCache.get(effLocale);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat(effLocale, { weekday: 'short' });
      weekdayFormatterCache.set(effLocale, fmt);
    }
    // 2026-02-01 is a Sunday (dow 0)
    return fmt.format(new Date(2026, 1, 1 + safe, 12, 0, 0, 0));
  } catch {
    return ENGLISH_WEEKDAYS_SHORT[safe];
  }
}

export function formatMonthYearHeader(year: number, monthIndex: number, locale?: string): string {
  return `${formatShortMonthName(monthIndex, locale)} ${year}`;
}

export function getOrderedWeekdays(weekStart: WeekStart, locale?: string): Array<{ dow: number; label: string }> {
  const out: Array<{ dow: number; label: string }> = [];
  for (let i = 0; i < 7; i += 1) {
    const dow = (weekStart + i) % 7;
    out.push({ dow, label: formatShortWeekdayName(dow, locale) });
  }
  return out;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function makeLocalDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

/** Returns the local YYYY-MM-DD key of the start of the week containing `dateKey`. */
export function getWeekStartKey(dateKey: string, weekStart: WeekStart = 1): string {
  const dt = parseLocalDateKey(dateKey);
  const dow = dt.getDay(); // 0=Sun..6=Sat
  const offset = (dow - weekStart + 7) % 7;
  return offset === 0 ? dateKey : addLocalDays(dateKey, -offset);
}

/** Extracts a valid YYYY-MM-DD finish date key if present (strictly no fallback to updatedAt). */
export function getValidFinishDateKey(book: Pick<Book, 'finishDate'>): string | null {
  if (typeof book.finishDate !== 'string') return null;
  const trimmed = book.finishDate.trim();
  const candidate = trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
  return isValidLocalDateKey(candidate) ? candidate : null;
}

export function isBookCompleted(book: Pick<Book, 'status'>): boolean {
  const st = String(book.status || '').toLowerCase();
  return st === 'completed' || st === 'finished';
}

// ---------------------------------------------------------------------------
// Effective Activity Map (reading_activity store primary, estimated fallback)
// ---------------------------------------------------------------------------

const fallbackActivityCache = new WeakMap<ReadonlyArray<Book>, ActivityMap>();

export interface EffectiveActivityResult {
  map: ActivityMap;
  usingEstimatedFallback: boolean;
}

/**
 * Returns the daily `reading_activity` map directly when non-empty.
 * If the store has no entries yet, falls back to pure estimated entries built
 * from `progressLog`, `startDate`, and `finishDate` (never invents data).
 */
export function getEffectiveActivityMap(
  books: ReadonlyArray<Book>,
  activityMap: ActivityMap
): EffectiveActivityResult {
  if (activityMap && Object.keys(activityMap).length > 0) {
    return { map: activityMap, usingEstimatedFallback: false };
  }
  let cached = fallbackActivityCache.get(books);
  if (!cached) {
    const built = buildBackfillActivityEntries(books);
    const next: Record<string, ReadingActivityEntry> = {};
    for (const entry of built) {
      next[entry.date] = entry;
    }
    cached = next;
    fallbackActivityCache.set(books, cached);
  }
  return { map: cached, usingEstimatedFallback: Object.keys(cached).length > 0 };
}

function buildActiveBookIndex(books: ReadonlyArray<Book>): Map<string, Book> {
  const byId = new Map<string, Book>();
  for (const b of books) {
    if (!b || !b.id || b.deletedAt || b.purgedAt) continue;
    byId.set(b.id, b);
  }
  return byId;
}

// ---------------------------------------------------------------------------
// Week Calendar Selector (Task A §1–§2)
// ---------------------------------------------------------------------------

export interface CalendarWeekDay {
  date: string;
  dayOfWeek: number;
  weekdayLabel: string;
  dayNumber: number;
  isToday: boolean;
  isFuture: boolean;
  pages: number;
  finishedCount: number;
  bookCount: number;
  /** Up to 2 books with activity that day for mini covers. */
  coverBooks: Book[];
  bookIds: string[];
  estimated: boolean;
  hasPagesRead: boolean;
  hasFinished: boolean;
  hasQuoteOrNote: boolean;
  hasStarted: boolean;
}

export interface WeekCalendarResult {
  weekStart: WeekStart;
  weekStartKey: string;
  weekEndKey: string;
  prevWeekStartKey: string;
  nextWeekStartKey: string;
  headerYear: number;
  headerMonthIndex: number;
  monthYearLabel: string;
  days: CalendarWeekDay[];
  totalPages: number;
  activeDays: number;
  finishedCount: number;
  lastWeekPages: number;
  pagesDeltaVsLastWeek: number;
  usingEstimatedFallback: boolean;
}

export function buildWeekCalendar(params: {
  books: ReadonlyArray<Book>;
  activityMap: ActivityMap;
  anchorDateKey: string;
  todayKey: string;
  weekStart?: WeekStart;
  locale?: string;
}): WeekCalendarResult {
  const weekStart: WeekStart = params.weekStart === 0 ? 0 : 1;
  const { map: effMap, usingEstimatedFallback } = getEffectiveActivityMap(
    params.books,
    params.activityMap
  );
  const bookById = buildActiveBookIndex(params.books);
  const weekStartKey = getWeekStartKey(params.anchorDateKey, weekStart);
  const weekEndKey = addLocalDays(weekStartKey, 6);
  const prevWeekStartKey = addLocalDays(weekStartKey, -7);
  const nextWeekStartKey = addLocalDays(weekStartKey, 7);

  // Pick header month from the middle (4th) day of the week so cross-month weeks show the majority month
  const midDt = parseLocalDateKey(addLocalDays(weekStartKey, 3));
  const headerYear = midDt.getFullYear();
  const headerMonthIndex = midDt.getMonth();

  // Single-pass scan for started books, finished books, and quotes/highlights/notes inside this week
  const startedDates = new Set<string>();
  const finishedDates = new Set<string>();
  const quoteOrNoteDates = new Set<string>();
  for (const book of params.books) {
    if (!book || !book.id || book.deletedAt || book.purgedAt) continue;

    if (typeof book.startDate === 'string') {
      const sk = book.startDate.trim().slice(0, 10);
      if (sk >= weekStartKey && sk <= weekEndKey && sk <= params.todayKey && isValidLocalDateKey(sk)) {
        startedDates.add(sk);
      }
    }

    if (isBookCompleted(book)) {
      const fk = getValidFinishDateKey(book);
      if (fk && fk >= weekStartKey && fk <= weekEndKey && fk <= params.todayKey) {
        finishedDates.add(fk);
      }
    }

    if (Array.isArray(book.progressLog)) {
      for (const pl of book.progressLog) {
        if (!pl || typeof pl.at !== 'number' || !Number.isFinite(pl.at)) continue;
        const pk = toLocalDateKey(pl.at);
        if (pk < weekStartKey || pk > weekEndKey || pk > params.todayKey) continue;
        if (pl.from === 0 && pl.to > 0) startedDates.add(pk);
        if (pl.status === 'completed') finishedDates.add(pk);
      }
    }

    if (Array.isArray(book.quotes)) {
      for (const q of book.quotes) {
        if (!q || q.deletedAt || q.purgedAt || !q.text?.trim()) continue;
        if (typeof q.createdAt !== 'number' || !Number.isFinite(q.createdAt)) continue;
        const qk = toLocalDateKey(q.createdAt);
        if (qk >= weekStartKey && qk <= weekEndKey && qk <= params.todayKey) {
          quoteOrNoteDates.add(qk);
        }
      }
    }

    if (Array.isArray(book.highlights)) {
      for (const h of book.highlights) {
        if (!h || h.deletedAt || h.purgedAt || !h.text?.trim()) continue;
        if (typeof h.createdAt !== 'number' || !Number.isFinite(h.createdAt)) continue;
        const hk = toLocalDateKey(h.createdAt);
        if (hk >= weekStartKey && hk <= weekEndKey && hk <= params.todayKey) {
          quoteOrNoteDates.add(hk);
        }
      }
    }

    if (Array.isArray(book.noteItems)) {
      for (const n of book.noteItems) {
        if (!n || n.deletedAt || n.purgedAt || !n.text?.trim()) continue;
        if (typeof n.createdAt !== 'number' || !Number.isFinite(n.createdAt)) continue;
        const nk = toLocalDateKey(n.createdAt);
        if (nk >= weekStartKey && nk <= weekEndKey && nk <= params.todayKey) {
          quoteOrNoteDates.add(nk);
        }
      }
    }
  }

  const days: CalendarWeekDay[] = [];
  let totalPages = 0;
  let activeDays = 0;
  let finishedCount = 0;

  for (let i = 0; i < 7; i += 1) {
    const date = addLocalDays(weekStartKey, i);
    const dt = parseLocalDateKey(date);
    const isFuture = date > params.todayKey;
    const entry = effMap[date];
    const pages = isFuture ? 0 : (entry?.pages || 0);
    const finishedIds = isFuture ? [] : (entry?.finishedIds || []);
    const allIds: string[] = [];
    const seen = new Set<string>();
    if (!isFuture && entry) {
      for (const id of entry.finishedIds || []) {
        if (!seen.has(id) && bookById.has(id)) {
          seen.add(id);
          allIds.push(id);
        }
      }
      for (const id of entry.bookIds || []) {
        if (!seen.has(id) && bookById.has(id)) {
          seen.add(id);
          allIds.push(id);
        }
      }
    }
    const coverBooks: Book[] = [];
    for (let k = 0; k < Math.min(2, allIds.length); k += 1) {
      const b = bookById.get(allIds[k]);
      if (b) coverBooks.push(b);
    }

    if (!isFuture && isActiveActivityDay(entry)) {
      activeDays += 1;
      totalPages += pages;
      finishedCount += finishedIds.length;
    }

    const hasPagesRead = !isFuture && pages > 0;
    const hasFinished = !isFuture && (finishedIds.length > 0 || finishedDates.has(date));
    const hasQuoteOrNote = !isFuture && quoteOrNoteDates.has(date);
    const hasStarted = !isFuture && startedDates.has(date);

    days.push({
      date,
      dayOfWeek: dt.getDay(),
      weekdayLabel: formatShortWeekdayName(dt.getDay(), params.locale),
      dayNumber: dt.getDate(),
      isToday: date === params.todayKey,
      isFuture,
      pages,
      finishedCount: finishedIds.length,
      bookCount: allIds.length,
      coverBooks,
      bookIds: allIds,
      estimated: Boolean(entry?.estimated),
      hasPagesRead,
      hasFinished,
      hasQuoteOrNote,
      hasStarted,
    });
  }

  let lastWeekPages = 0;
  for (let i = 0; i < 7; i += 1) {
    const dKey = addLocalDays(prevWeekStartKey, i);
    const entry = effMap[dKey];
    if (entry && entry.pages > 0) lastWeekPages += entry.pages;
  }

  return {
    weekStart,
    weekStartKey,
    weekEndKey,
    prevWeekStartKey,
    nextWeekStartKey,
    headerYear,
    headerMonthIndex,
    monthYearLabel: formatMonthYearHeader(headerYear, headerMonthIndex, params.locale),
    days,
    totalPages,
    activeDays,
    finishedCount,
    lastWeekPages,
    pagesDeltaVsLastWeek: totalPages - lastWeekPages,
    usingEstimatedFallback,
  };
}

// ---------------------------------------------------------------------------
// Month Calendar Grid Selector (Task A §3)
// ---------------------------------------------------------------------------

export interface CalendarMonthCell {
  date: string;
  inMonth: boolean;
  dayNumber: number;
  isToday: boolean;
  isFuture: boolean;
  pages: number;
  finishedCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  estimated: boolean;
}

export interface MonthCalendarResult {
  year: number;
  monthIndex: number;
  monthYearLabel: string;
  weekStart: WeekStart;
  weekdays: Array<{ dow: number; label: string }>;
  rows: CalendarMonthCell[][];
  totalPages: number;
  activeDays: number;
  finishedCount: number;
  maxPages: number;
  usingEstimatedFallback: boolean;
}

export function buildMonthCalendar(params: {
  books: ReadonlyArray<Book>;
  activityMap: ActivityMap;
  year: number;
  monthIndex: number;
  todayKey: string;
  weekStart?: WeekStart;
  locale?: string;
}): MonthCalendarResult {
  const weekStart: WeekStart = params.weekStart === 0 ? 0 : 1;
  const { map: effMap, usingEstimatedFallback } = getEffectiveActivityMap(
    params.books,
    params.activityMap
  );
  const year = params.year;
  const monthIndex = ((Math.trunc(params.monthIndex) % 12) + 12) % 12;
  const firstDayKey = makeLocalDateKey(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
  const lastDayKey = makeLocalDateKey(year, monthIndex, daysInMonth);

  const gridStartKey = getWeekStartKey(firstDayKey, weekStart);
  const totalSpanDays = diffLocalDays(gridStartKey, lastDayKey) + 1;
  const rowCount = Math.min(6, Math.max(4, Math.ceil(totalSpanDays / 7)));

  // First pass: month totals & max pages for intensity buckets
  let maxPages = 0;
  let totalPages = 0;
  let activeDays = 0;
  let finishedCount = 0;

  for (let d = 1; d <= daysInMonth; d += 1) {
    const key = makeLocalDateKey(year, monthIndex, d);
    if (key > params.todayKey) continue;
    const entry = effMap[key];
    if (isActiveActivityDay(entry)) {
      activeDays += 1;
      const p = entry?.pages || 0;
      totalPages += p;
      finishedCount += entry?.finishedIds?.length || 0;
      if (p > maxPages) maxPages = p;
    }
  }

  const rows: CalendarMonthCell[][] = [];
  for (let r = 0; r < rowCount; r += 1) {
    const row: CalendarMonthCell[] = [];
    for (let c = 0; c < 7; c += 1) {
      const date = addLocalDays(gridStartKey, r * 7 + c);
      const dt = parseLocalDateKey(date);
      const inMonth = dt.getFullYear() === year && dt.getMonth() === monthIndex;
      const isFuture = date > params.todayKey;
      const entry = isFuture ? undefined : effMap[date];
      const pages = entry?.pages || 0;
      const finCount = entry?.finishedIds?.length || 0;

      row.push({
        date,
        inMonth,
        dayNumber: dt.getDate(),
        isToday: date === params.todayKey,
        isFuture,
        pages,
        finishedCount: finCount,
        level: isFuture ? 0 : getHeatmapIntensityLevel(pages, finCount, maxPages),
        estimated: Boolean(entry?.estimated),
      });
    }
    rows.push(row);
  }

  return {
    year,
    monthIndex,
    monthYearLabel: formatMonthYearHeader(year, monthIndex, params.locale),
    weekStart,
    weekdays: getOrderedWeekdays(weekStart, params.locale),
    rows,
    totalPages,
    activeDays,
    finishedCount,
    maxPages,
    usingEstimatedFallback,
  };
}

// ---------------------------------------------------------------------------
// Inline Day Detail Selector (Task A §4)
// ---------------------------------------------------------------------------

export interface DayBookActivityItem {
  book: Book;
  pagesDelta: number;
  progressFrom: number | null;
  progressTo: number | null;
  startedToday: boolean;
  finishedToday: boolean;
  estimated: boolean;
}

export interface DayQuoteOrHighlightItem {
  id: string;
  kind: 'quote' | 'highlight';
  text: string;
  page?: number | string;
  book: Book;
}

export interface DayNoteItem {
  id: string;
  title?: string;
  text: string;
  page?: number | string;
  book: Book;
}

export interface DayDetailResult {
  dateKey: string;
  displayLabel: string;
  totalPages: number;
  finishedCount: number;
  booksUpdated: DayBookActivityItem[];
  quotesAdded: DayQuoteOrHighlightItem[];
  notesAdded: DayNoteItem[];
  estimated: boolean;
  isEmpty: boolean;
}

export function buildDayDetail(params: {
  books: ReadonlyArray<Book>;
  activityMap: ActivityMap;
  dateKey: string;
  locale?: string;
}): DayDetailResult {
  const { dateKey } = params;
  const { map: effMap } = getEffectiveActivityMap(params.books, params.activityMap);
  const entry = effMap[dateKey];
  const bookById = buildActiveBookIndex(params.books);

  const dt = parseLocalDateKey(dateKey);
  const displayLabel = `${formatShortWeekdayName(dt.getDay(), params.locale)}, ${dt.getDate()} ${formatShortMonthName(dt.getMonth(), params.locale)} ${dt.getFullYear()}`;

  const itemMap = new Map<string, DayBookActivityItem>();
  const ensureBookItem = (book: Book, estimated = false): DayBookActivityItem => {
    let existing = itemMap.get(book.id);
    if (!existing) {
      existing = {
        book,
        pagesDelta: 0,
        progressFrom: null,
        progressTo: null,
        startedToday: false,
        finishedToday: false,
        estimated,
      };
      itemMap.set(book.id, existing);
    }
    return existing;
  };

  // 1. Pull from reading_activity entry
  if (entry) {
    for (const id of entry.bookIds || []) {
      const b = bookById.get(id);
      if (b) ensureBookItem(b, Boolean(entry.estimated));
    }
    for (const id of entry.finishedIds || []) {
      const b = bookById.get(id);
      if (b) {
        const it = ensureBookItem(b, Boolean(entry.estimated));
        it.finishedToday = true;
      }
    }
  }

  // 2. Scan books for exact progressLog, startDate, finishDate, quotes, highlights, notes
  const quotesAdded: DayQuoteOrHighlightItem[] = [];
  const notesAdded: DayNoteItem[] = [];
  const seenQuoteKey = new Set<string>();

  for (const book of params.books) {
    if (!book || !book.id || book.deletedAt || book.purgedAt) continue;

    if (typeof book.startDate === 'string' && book.startDate.trim().slice(0, 10) === dateKey) {
      const it = ensureBookItem(book, Boolean(entry?.estimated));
      it.startedToday = true;
    }

    if (isBookCompleted(book) && getValidFinishDateKey(book) === dateKey) {
      const it = ensureBookItem(book, Boolean(entry?.estimated));
      it.finishedToday = true;
    }

    if (Array.isArray(book.progressLog) && book.progressLog.length > 0) {
      for (const pl of book.progressLog) {
        if (!pl || typeof pl.at !== 'number' || !Number.isFinite(pl.at)) continue;
        if (toLocalDateKey(pl.at) !== dateKey) continue;
        const it = ensureBookItem(book, false);
        const rawDelta = (pl.to || 0) - (pl.from || 0);
        if (rawDelta > 0) it.pagesDelta += Math.round(rawDelta);
        if (it.progressFrom === null || pl.from < it.progressFrom) {
          it.progressFrom = pl.from;
        }
        if (it.progressTo === null || pl.to > it.progressTo) {
          it.progressTo = pl.to;
        }
        if (pl.status === 'completed') it.finishedToday = true;
        if (pl.from === 0 && pl.to > 0) it.startedToday = true;
      }
    }

    if (Array.isArray(book.quotes)) {
      for (const q of book.quotes) {
        if (!q || q.deletedAt || q.purgedAt || !q.text?.trim()) continue;
        if (typeof q.createdAt !== 'number' || toLocalDateKey(q.createdAt) !== dateKey) continue;
        const txt = q.text.trim();
        const dedupeKey = `${book.id}:${txt}`;
        if (seenQuoteKey.has(dedupeKey)) continue;
        seenQuoteKey.add(dedupeKey);
        quotesAdded.push({
          id: `q:${book.id}:${q.id}`,
          kind: 'quote',
          text: txt,
          page: q.page,
          book,
        });
      }
    }

    if (Array.isArray(book.highlights)) {
      for (const h of book.highlights) {
        if (!h || h.deletedAt || h.purgedAt || !h.text?.trim()) continue;
        if (typeof h.createdAt !== 'number' || toLocalDateKey(h.createdAt) !== dateKey) continue;
        const txt = h.text.trim();
        const dedupeKey = `${book.id}:${txt}`;
        if (seenQuoteKey.has(dedupeKey)) continue;
        seenQuoteKey.add(dedupeKey);
        quotesAdded.push({
          id: `h:${book.id}:${h.id}`,
          kind: 'highlight',
          text: txt,
          page: h.page,
          book,
        });
      }
    }

    if (Array.isArray(book.noteItems)) {
      for (const n of book.noteItems) {
        if (!n || n.deletedAt || n.purgedAt || !n.text?.trim()) continue;
        if (typeof n.createdAt !== 'number' || toLocalDateKey(n.createdAt) !== dateKey) continue;
        notesAdded.push({
          id: `n:${book.id}:${n.id}`,
          title: n.title?.trim() || undefined,
          text: n.text.trim(),
          page: n.page,
          book,
        });
      }
    }
  }

  const booksUpdated = Array.from(itemMap.values()).sort((a, b) => {
    if (a.finishedToday !== b.finishedToday) return a.finishedToday ? -1 : 1;
    if (b.pagesDelta !== a.pagesDelta) return b.pagesDelta - a.pagesDelta;
    return a.book.title.localeCompare(b.book.title);
  });

  const finishedCount = booksUpdated.filter((i) => i.finishedToday).length;
  const totalPages = entry?.pages ?? booksUpdated.reduce((sum, i) => sum + i.pagesDelta, 0);
  const isEmpty =
    booksUpdated.length === 0 &&
    quotesAdded.length === 0 &&
    notesAdded.length === 0 &&
    totalPages <= 0;

  return {
    dateKey,
    displayLabel,
    totalPages,
    finishedCount,
    booksUpdated,
    quotesAdded,
    notesAdded,
    estimated: Boolean(entry?.estimated),
    isEmpty,
  };
}

// ---------------------------------------------------------------------------
// Year Analytics & 12-Month Heatmap (Task B)
// ---------------------------------------------------------------------------

export interface YearHeatmapDayCell {
  date: string;
  dayNumber: number;
  inMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  pages: number;
  finishedCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  estimated: boolean;
}

export interface YearMonthBlock {
  monthIndex: number;
  label: string;
  year: number;
  isCurrentMonth: boolean;
  booksFinishedCount: number;
  pagesTotal: number;
  activeDays: number;
  /** Week columns; each column has 7 rows aligned to weekStart (default Mon..Sun). */
  weeks: YearHeatmapDayCell[][];
}

export interface YearMonthBarItem {
  monthIndex: number;
  label: string;
  books: number;
  pages: number;
  activeDays: number;
}

export interface YearLogMonthGroup {
  monthIndex: number;
  label: string;
  books: Book[];
  count: number;
  pages: number;
}

export interface YearAnalyticsResult {
  year: number;
  availableYears: number[];
  booksFinished: number;
  pagesRead: number;
  pagesEstimated: boolean;
  activeDays: number;
  bestStreak: number;
  bestMonth: { monthIndex: number; label: string; books: number; pages: number } | null;
  monthlyAverageBooks: number;
  averageRating: number | null;
  ratedCount: number;
  topGenres: Array<{ genre: string; count: number }>;
  monthlyBars: YearMonthBarItem[];
  heatmapBlocks: YearMonthBlock[];
  monthGroups: YearLogMonthGroup[];
  undatedFinishedBooks: Book[];
  undatedFinishedCount: number;
  usingEstimatedFallback: boolean;
}

export function getAvailableYears(
  books: ReadonlyArray<Book>,
  activityMap: ActivityMap,
  fallbackYear: number
): number[] {
  const years = new Set<number>();

  for (const key of Object.keys(activityMap)) {
    if (!isValidLocalDateKey(key)) continue;
    const entry = activityMap[key];
    if (isActiveActivityDay(entry)) {
      const y = Number(key.slice(0, 4));
      if (y >= 1900 && y <= 2200) years.add(y);
    }
  }

  for (const b of books) {
    if (!b || b.deletedAt || b.purgedAt) continue;
    if (isBookCompleted(b)) {
      const fk = getValidFinishDateKey(b);
      if (fk) {
        const y = Number(fk.slice(0, 4));
        if (y >= 1900 && y <= 2200) years.add(y);
      }
    }
  }

  if (years.size === 0) {
    years.add(fallbackYear);
  }
  return Array.from(years).sort((a, b) => b - a);
}

interface CachedYearEntry {
  activityMap: ActivityMap;
  result: YearAnalyticsResult;
}

const MAX_YEAR_CACHE_PER_BOOKS = 12;
const yearAnalyticsCache = new WeakMap<ReadonlyArray<Book>, Map<string, CachedYearEntry>>();

function computeBestStreakInYear(
  activityMap: ActivityMap,
  year: number,
  todayKey: string
): number {
  const prefix = `${year}-`;
  const activeDates: string[] = [];
  for (const key of Object.keys(activityMap)) {
    if (!key.startsWith(prefix) || !isValidLocalDateKey(key)) continue;
    if (key > todayKey) continue;
    if (isActiveActivityDay(activityMap[key])) {
      activeDates.push(key);
    }
  }
  if (activeDates.length === 0) return 0;
  activeDates.sort();

  let best = 1;
  let running = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    const delta = diffLocalDays(activeDates[i - 1], activeDates[i]);
    if (delta === 1) {
      running += 1;
      if (running > best) best = running;
    } else if (delta > 1) {
      running = 1;
    }
  }
  return best;
}

function getBookSortTimestamp(book: Book): number {
  if (typeof book.updatedAt === 'number' && Number.isFinite(book.updatedAt)) return book.updatedAt;
  if (typeof book.updatedAt === 'string') {
    const p = Date.parse(book.updatedAt);
    if (Number.isFinite(p)) return p;
  }
  return book.addedAt || 0;
}

/**
 * Computes full Year analytics + 12-month heatmap blocks + month-grouped Year Log.
 * Finished books WITHOUT a valid `finishDate` are excluded from monthly counts
 * and placed in `undatedFinishedBooks`.
 * Cached by `books` reference + `activityMap` reference + scalar key.
 */
export function buildYearAnalytics(params: {
  books: ReadonlyArray<Book>;
  activityMap: ActivityMap;
  year: number;
  todayKey: string;
  weekStart?: WeekStart;
  locale?: string;
}): YearAnalyticsResult {
  const weekStart: WeekStart = params.weekStart === 0 ? 0 : 1;
  const localeKey = resolveEffectiveLocale(params.locale);
  const cacheKey = `${params.year}|${params.todayKey}|${weekStart}|${localeKey}`;

  let inner = yearAnalyticsCache.get(params.books);
  if (inner) {
    const hit = inner.get(cacheKey);
    if (hit && hit.activityMap === params.activityMap) {
      return hit.result;
    }
  } else {
    inner = new Map<string, CachedYearEntry>();
    yearAnalyticsCache.set(params.books, inner);
  }

  const { map: effMap, usingEstimatedFallback } = getEffectiveActivityMap(
    params.books,
    params.activityMap
  );
  const todayDt = parseLocalDateKey(params.todayKey);
  const currentYear = todayDt.getFullYear();
  const currentMonth = todayDt.getMonth();
  const availableYears = getAvailableYears(params.books, effMap, currentYear);
  const targetYear = params.year;

  // 1. Bucket finished books strictly by valid finishDate (undated kept separate!)
  const booksByMonth: Book[][] = Array.from({ length: 12 }, () => []);
  const undatedFinishedBooks: Book[] = [];
  const genreCounts = new Map<string, number>();
  let booksFinished = 0;
  let datedFinishedPages = 0;
  let ratingSum = 0;
  let ratedCount = 0;

  for (const b of params.books) {
    if (!b || !b.id || b.deletedAt || b.purgedAt || !isBookCompleted(b)) continue;
    const fk = getValidFinishDateKey(b);
    if (!fk) {
      undatedFinishedBooks.push(b);
      continue;
    }
    const y = Number(fk.slice(0, 4));
    if (y !== targetYear) continue;
    const m = Number(fk.slice(5, 7)) - 1;
    if (m < 0 || m > 11) {
      undatedFinishedBooks.push(b);
      continue;
    }
    booksByMonth[m].push(b);
    booksFinished += 1;
    datedFinishedPages += b.totalPages > 0 ? b.totalPages : (b.pagesRead || 0);
    if (b.rating && b.rating > 0) {
      ratingSum += b.rating;
      ratedCount += 1;
    }
    if (b.genre && b.genre.trim()) {
      const g = b.genre.trim();
      genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    }
  }

  undatedFinishedBooks.sort((a, b) => getBookSortTimestamp(b) - getBookSortTimestamp(a));

  // 2. Scan reading_activity for targetYear (peak pages for heatmap normalization)
  let maxDayPages = 0;
  let activityPagesTotal = 0;
  let activeDays = 0;
  const monthActivityPages = new Array<number>(12).fill(0);
  const monthActiveDays = new Array<number>(12).fill(0);

  for (let m = 0; m < 12; m += 1) {
    const daysInMonth = new Date(targetYear, m + 1, 0, 12, 0, 0, 0).getDate();
    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = makeLocalDateKey(targetYear, m, d);
      if (key > params.todayKey) continue;
      const entry = effMap[key];
      if (isActiveActivityDay(entry)) {
        activeDays += 1;
        monthActiveDays[m] += 1;
        const p = entry?.pages || 0;
        activityPagesTotal += p;
        monthActivityPages[m] += p;
        if (p > maxDayPages) maxDayPages = p;
      }
    }
  }

  const hasActivityPages = activityPagesTotal > 0;
  const pagesRead = hasActivityPages ? activityPagesTotal : datedFinishedPages;
  const pagesEstimated = usingEstimatedFallback || (!hasActivityPages && datedFinishedPages > 0);

  // 3. Build 12 month heatmap blocks + monthly bars + month groups
  const heatmapBlocks: YearMonthBlock[] = [];
  const monthlyBars: YearMonthBarItem[] = [];
  const monthGroups: YearLogMonthGroup[] = [];
  let bestMonth: { monthIndex: number; label: string; books: number; pages: number } | null = null;

  for (let m = 0; m < 12; m += 1) {
    const label = formatShortMonthName(m, params.locale);
    const finishedInMonth = booksByMonth[m];
    // Sort newest finishDate first within month
    finishedInMonth.sort((a, b) => {
      const fa = getValidFinishDateKey(a) || '';
      const fb = getValidFinishDateKey(b) || '';
      if (fb !== fa) return fb.localeCompare(fa);
      return a.title.localeCompare(b.title);
    });

    const monthFinishedPages = finishedInMonth.reduce(
      (sum, b) => sum + (b.totalPages > 0 ? b.totalPages : (b.pagesRead || 0)),
      0
    );
    const mPages = monthActivityPages[m] > 0 ? monthActivityPages[m] : monthFinishedPages;

    const firstKey = makeLocalDateKey(targetYear, m, 1);
    const daysInMonth = new Date(targetYear, m + 1, 0, 12, 0, 0, 0).getDate();
    const lastKey = makeLocalDateKey(targetYear, m, daysInMonth);
    const startKey = getWeekStartKey(firstKey, weekStart);
    const colCount = Math.min(6, Math.max(4, Math.ceil((diffLocalDays(startKey, lastKey) + 1) / 7)));

    const weeks: YearHeatmapDayCell[][] = [];
    for (let w = 0; w < colCount; w += 1) {
      const col: YearHeatmapDayCell[] = [];
      for (let r = 0; r < 7; r += 1) {
        const date = addLocalDays(startKey, w * 7 + r);
        const dt = parseLocalDateKey(date);
        const inMonth = dt.getFullYear() === targetYear && dt.getMonth() === m;
        const isFuture = date > params.todayKey;
        const entry = inMonth && !isFuture ? effMap[date] : undefined;
        const pages = entry?.pages || 0;
        const finCount = inMonth && !isFuture ? (entry?.finishedIds?.length || 0) : 0;

        col.push({
          date,
          dayNumber: dt.getDate(),
          inMonth,
          isToday: date === params.todayKey,
          isFuture,
          pages,
          finishedCount: finCount,
          level: !inMonth || isFuture ? 0 : getHeatmapIntensityLevel(pages, finCount, maxDayPages),
          estimated: Boolean(entry?.estimated),
        });
      }
      weeks.push(col);
    }

    heatmapBlocks.push({
      monthIndex: m,
      label,
      year: targetYear,
      isCurrentMonth: targetYear === currentYear && m === currentMonth,
      booksFinishedCount: finishedInMonth.length,
      pagesTotal: mPages,
      activeDays: monthActiveDays[m],
      weeks,
    });

    monthlyBars.push({
      monthIndex: m,
      label,
      books: finishedInMonth.length,
      pages: mPages,
      activeDays: monthActiveDays[m],
    });

    if (
      (finishedInMonth.length > 0 || mPages > 0) &&
      (!bestMonth ||
        finishedInMonth.length > bestMonth.books ||
        (finishedInMonth.length === bestMonth.books && mPages > bestMonth.pages))
    ) {
      bestMonth = {
        monthIndex: m,
        label,
        books: finishedInMonth.length,
        pages: mPages,
      };
    }

    if (finishedInMonth.length > 0) {
      monthGroups.push({
        monthIndex: m,
        label,
        books: finishedInMonth,
        count: finishedInMonth.length,
        pages: monthFinishedPages,
      });
    }
  }

  // Show newest month first in the Year Log
  monthGroups.reverse();

  const elapsedMonths =
    targetYear === currentYear ? Math.max(1, currentMonth + 1) : 12;
  const monthlyAverageBooks = booksFinished / elapsedMonths;

  const topGenres = Array.from(genreCounts.entries())
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const result: YearAnalyticsResult = {
    year: targetYear,
    availableYears,
    booksFinished,
    pagesRead,
    pagesEstimated,
    activeDays,
    bestStreak: computeBestStreakInYear(effMap, targetYear, params.todayKey),
    bestMonth,
    monthlyAverageBooks,
    averageRating: ratedCount > 0 ? ratingSum / ratedCount : null,
    ratedCount,
    topGenres,
    monthlyBars,
    heatmapBlocks,
    monthGroups,
    undatedFinishedBooks,
    undatedFinishedCount: undatedFinishedBooks.length,
    usingEstimatedFallback,
  };

  if (inner.size >= MAX_YEAR_CACHE_PER_BOOKS) {
    const oldest = inner.keys().next().value;
    if (oldest !== undefined) inner.delete(oldest);
  }
  inner.set(cacheKey, { activityMap: params.activityMap, result });
  return result;
}
