/**
 * Daily Reading Activity store (`reading_activity` in IndexedDB v2).
 *
 * Key: local calendar date YYYY-MM-DD (device local time).
 * Value: { date, pages, bookIds[], finishedIds[], updatedAt, estimated? }
 *
 * Features:
 * - Pure local date math safe across DST transitions.
 * - Reversible delta recording (called from the single updateBookProgress path & undo).
 * - One-time non-destructive backfill migration (snapshot -> copy -> verify -> flag LAST).
 * - Sync merge per day (union of bookIds/finishedIds, max pages, newest updatedAt).
 * - Reactive in-memory cache via useSyncExternalStore so Dashboard & Insights stay in sync.
 */

import { useSyncExternalStore } from 'react';
import type { Book, ReadingActivityEntry } from '../types/book';
import * as libraryDb from './libraryDb';

export const ACTIVITY_BACKFILL_FLAG_KEY = 'pustak_reading_activity_backfilled_v1';
export const ACTIVITY_BACKFILL_SNAPSHOT_META_KEY = 'readingActivityPreBackfillSnapshot';
export const ACTIVITY_FALLBACK_LS_KEY = 'pustak_reading_activity_fallback_v1';

const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ReadingActivityDelta {
  date: string;
  bookId: string;
  pagesDelta: number;
  finishedAdded: boolean;
  now: number;
}

export interface ReadingActivityState {
  entries: Record<string, ReadingActivityEntry>;
  version: number;
  loaded: boolean;
}

// ---------------------------------------------------------------------------
// DST-safe Local Calendar Date Helpers
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Formats an epoch timestamp or Date as device-local YYYY-MM-DD. */
export function toLocalDateKey(input: number | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`;
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isValidLocalDateKey(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !LOCAL_DATE_RE.test(raw.trim())) return false;
  const trimmed = raw.trim();
  const [y, m, d] = trimmed.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Parses YYYY-MM-DD to local noon so +/- day arithmetic never crosses midnight on DST days. */
export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/** Adds signed calendar days safely across DST boundaries. */
export function addLocalDays(dateKey: string, deltaDays: number): string {
  const dt = parseLocalDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

/** Exact integer day difference (toKey - fromKey), immune to DST hour shifts. */
export function diffLocalDays(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const fromUtc = Date.UTC(fy, (fm || 1) - 1, fd || 1);
  const toUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Pure Normalization, Delta Application, Undo, and Sync Merge
// ---------------------------------------------------------------------------

function dedupeIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function normalizeActivityEntry(raw: unknown): ReadingActivityEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const date = typeof rec.date === 'string' ? rec.date.trim() : '';
  if (!isValidLocalDateKey(date)) return null;

  const pages =
    typeof rec.pages === 'number' && Number.isFinite(rec.pages)
      ? Math.max(0, Math.round(rec.pages))
      : 0;
  const bookIds = dedupeIds(rec.bookIds);
  const finishedIds = dedupeIds(rec.finishedIds);
  const updatedAt =
    typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt) && rec.updatedAt > 0
      ? Math.round(rec.updatedAt)
      : 0;

  return {
    date,
    pages,
    bookIds,
    finishedIds,
    updatedAt,
    ...(rec.estimated === true ? { estimated: true } : {}),
  };
}

export function sanitizeActivityList(raw: unknown): ReadingActivityEntry[] {
  if (!Array.isArray(raw)) return [];
  const byDate = new Map<string, ReadingActivityEntry>();
  for (const item of raw.slice(0, 10_000)) {
    const clean = normalizeActivityEntry(item);
    if (!clean) continue;
    const existing = byDate.get(clean.date);
    byDate.set(clean.date, existing ? mergeSingleActivityDay(existing, clean) : clean);
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function mergeSingleActivityDay(
  local: ReadingActivityEntry,
  remote: ReadingActivityEntry
): ReadingActivityEntry {
  const bookIds = dedupeIds([...local.bookIds, ...remote.bookIds]);
  const finishedIds = dedupeIds([...local.finishedIds, ...remote.finishedIds]);
  const pages = Math.max(
    Number.isFinite(local.pages) ? Math.max(0, Math.round(local.pages)) : 0,
    Number.isFinite(remote.pages) ? Math.max(0, Math.round(remote.pages)) : 0
  );
  const updatedAt = Math.max(local.updatedAt || 0, remote.updatedAt || 0);
  const bothEstimated = local.estimated === true && remote.estimated === true;

  return {
    date: local.date,
    pages,
    bookIds,
    finishedIds,
    updatedAt,
    ...(bothEstimated ? { estimated: true } : {}),
  };
}

/**
 * Merges two devices' reading_activity arrays per local date:
 * union of bookIds & finishedIds, max pages, newest updatedAt.
 */
export function mergeReadingActivity(
  local: ReadonlyArray<ReadingActivityEntry> | undefined,
  remote: ReadonlyArray<ReadingActivityEntry> | undefined
): ReadingActivityEntry[] {
  const map = new Map<string, ReadingActivityEntry>();
  for (const raw of local || []) {
    const entry = normalizeActivityEntry(raw);
    if (!entry) continue;
    const existing = map.get(entry.date);
    map.set(entry.date, existing ? mergeSingleActivityDay(existing, entry) : entry);
  }
  for (const raw of remote || []) {
    const entry = normalizeActivityEntry(raw);
    if (!entry) continue;
    const existing = map.get(entry.date);
    map.set(entry.date, existing ? mergeSingleActivityDay(existing, entry) : entry);
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Accepts both legacy JSON backups (plain Book[]) and v2 backups
 * ({ format, exportedAt, books, readingActivity? }).
 */
export function parseLibraryBackupPayload(parsed: unknown): {
  books: unknown[];
  readingActivity: ReadingActivityEntry[] | undefined;
} | null {
  if (Array.isArray(parsed)) {
    return { books: parsed, readingActivity: undefined };
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (Array.isArray(rec.books)) {
      return {
        books: rec.books,
        readingActivity: Array.isArray(rec.readingActivity)
          ? sanitizeActivityList(rec.readingActivity)
          : undefined,
      };
    }
  }
  return null;
}

/**
 * Applies a positive progress/finish delta to a day's entry.
 * Returns the updated entry and a reversible undo descriptor.
 */
export function applyActivityDeltaToEntry(
  existing: ReadingActivityEntry | undefined,
  delta: ReadingActivityDelta
): { next: ReadingActivityEntry; addedBookId: boolean; addedFinishedId: boolean } {
  const base: ReadingActivityEntry = existing
    ? {
        date: existing.date,
        pages: Math.max(0, existing.pages || 0),
        bookIds: [...existing.bookIds],
        finishedIds: [...existing.finishedIds],
        updatedAt: existing.updatedAt || 0,
        ...(existing.estimated ? { estimated: true } : {}),
      }
    : {
        date: delta.date,
        pages: 0,
        bookIds: [],
        finishedIds: [],
        updatedAt: 0,
      };

  const safePages = Math.max(0, Math.round(delta.pagesDelta || 0));
  const nextPages = base.pages + safePages;
  const hadBookId = base.bookIds.includes(delta.bookId);
  const nextBookIds = hadBookId ? base.bookIds : [...base.bookIds, delta.bookId];
  const hadFinishedId = base.finishedIds.includes(delta.bookId);
  const nextFinishedIds =
    delta.finishedAdded && !hadFinishedId
      ? [...base.finishedIds, delta.bookId]
      : base.finishedIds;

  // Real user activity removes the estimated flag
  return {
    next: {
      date: delta.date,
      pages: nextPages,
      bookIds: nextBookIds,
      finishedIds: nextFinishedIds,
      updatedAt: Math.max(base.updatedAt, delta.now),
    },
    addedBookId: !hadBookId,
    addedFinishedId: Boolean(delta.finishedAdded && !hadFinishedId),
  };
}

export interface ReadingActivityUndoToken {
  date: string;
  bookId: string;
  pagesDelta: number;
  finishedAdded: boolean;
  addedBookId?: boolean;
  addedFinishedId?: boolean;
  previousUpdatedAt?: number;
  previousEstimated?: boolean;
  existedBefore?: boolean;
}

/**
 * Reverses a previously applied ReadingActivityUndoToken against the current day's entry.
 * Returns null if the entry should be deleted (empty after undo and did not exist before).
 */
export function reverseActivityUndoOnEntry(
  current: ReadingActivityEntry | undefined,
  token: ReadingActivityUndoToken,
  now: number = Date.now()
): ReadingActivityEntry | null {
  if (!current) return null;
  const nextPages = Math.max(0, Math.round((current.pages || 0) - Math.max(0, token.pagesDelta || 0)));
  const nextFinishedIds =
    token.addedFinishedId ?? token.finishedAdded
      ? current.finishedIds.filter((id) => id !== token.bookId)
      : [...current.finishedIds];
  const nextBookIds = token.addedBookId
    ? current.bookIds.filter((id) => id !== token.bookId)
    : [...current.bookIds];

  const isEmpty = nextPages === 0 && nextBookIds.length === 0 && nextFinishedIds.length === 0;
  if (isEmpty && token.existedBefore === false) {
    return null;
  }

  return {
    date: current.date,
    pages: nextPages,
    bookIds: nextBookIds,
    finishedIds: nextFinishedIds,
    updatedAt: token.previousUpdatedAt ?? now,
    ...(token.previousEstimated ? { estimated: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// One-Time Backfill Planner & Safe Migration
// ---------------------------------------------------------------------------

/**
 * Pure backfill builder: derives estimated daily entries from existing books'
 * `progressLog`, `startDate`, and `finishDate` without modifying any book.
 */
export function buildBackfillActivityEntries(
  books: ReadonlyArray<Book>,
  now: number = Date.now()
): ReadingActivityEntry[] {
  const byDate = new Map<
    string,
    { pages: number; bookIds: Set<string>; finishedIds: Set<string>; updatedAt: number }
  >();

  const ensureDay = (date: string) => {
    let day = byDate.get(date);
    if (!day) {
      day = { pages: 0, bookIds: new Set(), finishedIds: new Set(), updatedAt: now };
      byDate.set(date, day);
    }
    return day;
  };

  for (const book of books) {
    if (!book || !book.id || book.deletedAt || book.purgedAt) continue;
    const total = Number.isFinite(book.totalPages) && book.totalPages > 0 ? book.totalPages : 0;
    const loggedDates = new Set<string>();

    if (Array.isArray(book.progressLog) && book.progressLog.length > 0) {
      for (const entry of book.progressLog) {
        if (!entry || typeof entry.at !== 'number' || !Number.isFinite(entry.at)) continue;
        const dateKey = toLocalDateKey(entry.at);
        const rawDelta = (entry.to || 0) - (entry.from || 0);
        const pagesDelta = total > 0 && rawDelta > 0 ? Math.min(total, Math.round(rawDelta)) : 0;
        const isFinish = entry.status === 'completed';

        if (pagesDelta > 0 || isFinish) {
          const day = ensureDay(dateKey);
          day.pages += pagesDelta;
          day.bookIds.add(book.id);
          if (isFinish) day.finishedIds.add(book.id);
          day.updatedAt = Math.max(day.updatedAt, entry.at);
          loggedDates.add(dateKey);
        }
      }
    }

    if (isValidLocalDateKey(book.startDate)) {
      const day = ensureDay(book.startDate.trim());
      day.bookIds.add(book.id);
    }

    if (book.status === 'completed' && isValidLocalDateKey(book.finishDate)) {
      const finKey = book.finishDate.trim();
      const day = ensureDay(finKey);
      day.bookIds.add(book.id);
      day.finishedIds.add(book.id);
      // Avoid double counting if progressLog already recorded this book on finishDate
      if (!loggedDates.has(finKey) && total > 0 && book.pagesRead >= total && !book.progressLog?.length) {
        day.pages += Math.round(total);
      }
    }
  }

  return Array.from(byDate.entries())
    .map(([date, info]) => ({
      date,
      pages: Math.round(info.pages),
      bookIds: Array.from(info.bookIds),
      finishedIds: Array.from(info.finishedIds),
      updatedAt: info.updatedAt,
      estimated: true as const,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface BackfillMigrationResult {
  migrated: boolean;
  writtenCount: number;
  verifiedCount: number;
  skippedReason?: 'already_migrated' | 'verification_failed';
}

function isFlagSet(flagKey: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(flagKey) === '1';
  } catch {
    return false;
  }
}

function setFlag(flagKey: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(flagKey, '1');
    }
  } catch {}
}

/**
 * One-time safe backfill migration:
 * 1. Check flag (skip if already set).
 * 2. Snapshot existing reading_activity into IDB meta.
 * 3. Merge planned estimated entries (never overwrite non-estimated live data).
 * 4. Read back and verify every written key + count matches.
 * 5. Set the completion flag LAST.
 */
export async function backfillReadingActivityOnce(
  books: ReadonlyArray<Book>,
  options?: { now?: number; flagKey?: string }
): Promise<BackfillMigrationResult> {
  const flagKey = options?.flagKey ?? ACTIVITY_BACKFILL_FLAG_KEY;
  if (isFlagSet(flagKey)) {
    return { migrated: false, writtenCount: 0, verifiedCount: 0, skippedReason: 'already_migrated' };
  }

  const now = options?.now ?? Date.now();
  const planned = buildBackfillActivityEntries(books, now);

  if (libraryDb.isLibraryIdbAvailable()) {
    // 1. Check IDB meta flag too (survives localStorage clear)
    try {
      const metaFlag = await libraryDb.idbGetMeta<{ key: string; migratedAt?: number }>(flagKey);
      if (metaFlag?.migratedAt) {
        setFlag(flagKey);
        return { migrated: false, writtenCount: 0, verifiedCount: 0, skippedReason: 'already_migrated' };
      }
    } catch {}

    // 2. Snapshot existing entries before touching anything
    const existing = await libraryDb.idbGetAllReadingActivity().catch(() => [] as ReadingActivityEntry[]);
    await libraryDb.idbSetMeta({
      key: ACTIVITY_BACKFILL_SNAPSHOT_META_KEY,
      savedAt: now,
      count: existing.length,
      entries: existing,
    });

    // 3. Merge planned entries with existing entries (never overwrite live non-estimated data)
    const merged = mergeReadingActivity(existing, planned);
    await libraryDb.idbPutAllReadingActivity(merged);

    // 4. Verify counts and dates match by reading back
    const readBack = await libraryDb.idbGetAllReadingActivity();
    const readBackMap = new Map(readBack.map((e) => [e.date, e]));
    let verifiedCount = 0;
    for (const item of merged) {
      const found = readBackMap.get(item.date);
      if (found && found.pages === item.pages && found.bookIds.length === item.bookIds.length) {
        verifiedCount += 1;
      }
    }

    if (verifiedCount !== merged.length) {
      return {
        migrated: false,
        writtenCount: merged.length,
        verifiedCount,
        skippedReason: 'verification_failed',
      };
    }

    // 5. Update in-memory store & set flag LAST
    replaceInMemoryActivity(merged);
    await libraryDb.idbSetMeta({ key: flagKey, migratedAt: now, count: merged.length });
    setFlag(flagKey);
    return { migrated: true, writtenCount: merged.length, verifiedCount };
  }

  // Fallback for environments without IndexedDB
  const existing = loadFallbackActivityFromLs();
  const merged = mergeReadingActivity(existing, planned);
  saveFallbackActivityToLs(merged);
  const verified = loadFallbackActivityFromLs();
  if (verified.length !== merged.length) {
    return {
      migrated: false,
      writtenCount: merged.length,
      verifiedCount: verified.length,
      skippedReason: 'verification_failed',
    };
  }
  replaceInMemoryActivity(merged);
  setFlag(flagKey);
  return { migrated: true, writtenCount: merged.length, verifiedCount: verified.length };
}

// ---------------------------------------------------------------------------
// Reactive In-Memory Store + Persistence
// ---------------------------------------------------------------------------

function loadFallbackActivityFromLs(): ReadingActivityEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ACTIVITY_FALLBACK_LS_KEY);
    if (!raw) return [];
    return sanitizeActivityList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function saveFallbackActivityToLs(entries: ReadingActivityEntry[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVITY_FALLBACK_LS_KEY, JSON.stringify(entries));
    }
  } catch {}
}

let activityState: ReadingActivityState = {
  entries: {},
  version: 0,
  loaded: false,
};

const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

function replaceInMemoryActivity(entries: ReadonlyArray<ReadingActivityEntry>): void {
  const next: Record<string, ReadingActivityEntry> = {};
  for (const raw of entries) {
    const clean = normalizeActivityEntry(raw);
    if (clean) next[clean.date] = clean;
  }
  activityState = {
    entries: next,
    version: activityState.version + 1,
    loaded: true,
  };
  emit();
}

export function getReadingActivityState(): ReadingActivityState {
  return activityState;
}

export function getReadingActivityList(): ReadingActivityEntry[] {
  return Object.values(activityState.entries).sort((a, b) => a.date.localeCompare(b.date));
}

export function subscribeReadingActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReadingActivityState(): ReadingActivityState {
  return useSyncExternalStore(
    subscribeReadingActivity,
    getReadingActivityState,
    getReadingActivityState
  );
}

/** Loads all reading_activity entries from IDB (or fallback LS) into memory. */
export async function loadReadingActivity(): Promise<ReadingActivityEntry[]> {
  let list: ReadingActivityEntry[] = [];
  if (libraryDb.isLibraryIdbAvailable()) {
    try {
      list = sanitizeActivityList(await libraryDb.idbGetAllReadingActivity());
    } catch {
      list = loadFallbackActivityFromLs();
    }
  } else {
    list = loadFallbackActivityFromLs();
  }
  replaceInMemoryActivity(list);
  return list;
}

/** Merges incoming entries (from sync or backup import) into the store and persists. */
export async function mergeAndPersistReadingActivity(
  incoming: ReadonlyArray<ReadingActivityEntry> | undefined
): Promise<ReadingActivityEntry[]> {
  const currentList = getReadingActivityList();
  const merged = mergeReadingActivity(currentList, incoming);
  if (libraryDb.isLibraryIdbAvailable()) {
    try {
      await libraryDb.idbPutAllReadingActivity(merged);
    } catch {
      saveFallbackActivityToLs(merged);
    }
  } else {
    saveFallbackActivityToLs(merged);
  }
  replaceInMemoryActivity(merged);
  return merged;
}

/** Replaces the store with a merged set of entries (used during sync apply). */
export async function replaceAndPersistReadingActivity(
  entries: ReadonlyArray<ReadingActivityEntry>
): Promise<void> {
  const clean = sanitizeActivityList(entries);
  if (libraryDb.isLibraryIdbAvailable()) {
    try {
      await libraryDb.idbReplaceAllReadingActivity(clean);
    } catch {
      saveFallbackActivityToLs(clean);
    }
  } else {
    saveFallbackActivityToLs(clean);
  }
  replaceInMemoryActivity(clean);
}

let autoPersistEnabled = true;

/** Allows tests to disable/enable background IDB writes from updateBookProgress. */
export function setReadingActivityAutoPersist(enabled: boolean): void {
  autoPersistEnabled = enabled;
}

/**
 * Records a progress/finish delta synchronously in memory and asynchronously in IDB.
 * Returns a reversible undo token capturing exact changes made to that day.
 */
export function recordReadingActivityDelta(delta: ReadingActivityDelta): ReadingActivityUndoToken | null {
  if (!delta.bookId || !isValidLocalDateKey(delta.date)) return null;
  if (delta.pagesDelta <= 0 && !delta.finishedAdded) return null;

  const existing = activityState.entries[delta.date];
  const { next, addedBookId, addedFinishedId } = applyActivityDeltaToEntry(existing, delta);

  const token: ReadingActivityUndoToken = {
    date: delta.date,
    bookId: delta.bookId,
    pagesDelta: Math.max(0, Math.round(delta.pagesDelta || 0)),
    finishedAdded: delta.finishedAdded,
    addedBookId,
    addedFinishedId,
    previousUpdatedAt: existing?.updatedAt,
    previousEstimated: existing?.estimated,
    existedBefore: Boolean(existing),
  };

  activityState = {
    entries: { ...activityState.entries, [delta.date]: next },
    version: activityState.version + 1,
    loaded: activityState.loaded,
  };
  emit();

  if (autoPersistEnabled) {
    if (libraryDb.isLibraryIdbAvailable()) {
      void libraryDb.idbPutReadingActivity(next).catch(() => {
        saveFallbackActivityToLs(getReadingActivityList());
      });
    } else if (typeof window !== 'undefined') {
      saveFallbackActivityToLs(getReadingActivityList());
    }
  }

  return token;
}

/**
 * Reverses a previously recorded activity delta synchronously in memory and asynchronously in IDB.
 */
export function revertReadingActivityDelta(
  token: ReadingActivityUndoToken | undefined | null,
  now: number = Date.now()
): void {
  if (!token || !isValidLocalDateKey(token.date)) return;
  const current = activityState.entries[token.date];
  if (!current) return;

  const next = reverseActivityUndoOnEntry(current, token, now);
  const nextMap = { ...activityState.entries };
  if (next === null) {
    delete nextMap[token.date];
  } else {
    nextMap[token.date] = next;
  }

  activityState = {
    entries: nextMap,
    version: activityState.version + 1,
    loaded: activityState.loaded,
  };
  emit();

  if (autoPersistEnabled) {
    if (libraryDb.isLibraryIdbAvailable()) {
      if (next === null) {
        void libraryDb.idbDeleteReadingActivity(token.date).catch(() => {
          saveFallbackActivityToLs(getReadingActivityList());
        });
      } else {
        void libraryDb.idbPutReadingActivity(next).catch(() => {
          saveFallbackActivityToLs(getReadingActivityList());
        });
      }
    } else if (typeof window !== 'undefined') {
      saveFallbackActivityToLs(getReadingActivityList());
    }
  }
}

/** Test-only helper to reset the in-memory store. */
export function resetReadingActivityInMemoryForTest(
  entries: ReadonlyArray<ReadingActivityEntry> = []
): void {
  replaceInMemoryActivity(entries);
}
