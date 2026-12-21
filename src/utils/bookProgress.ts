import type { Book, BookStatus, ProgressLogEntry } from '../types/book';
import {
  isValidLocalDateKey,
  parseLocalDateKey,
  recordReadingActivityDelta,
  revertReadingActivityDelta,
  toLocalDateKey,
  type ReadingActivityUndoToken,
} from './readingActivity';

export const MAX_PROGRESS_LOG_ENTRIES = 30;

export interface BookProgressChange {
  pagesRead?: number;
  percent?: number;
  totalPages?: number;
  status?: BookStatus;
  startDate?: string;
  finishDate?: string;
  rating?: number;
  confirmed?: boolean;
  now?: number;
}

export interface BookProgressUndoSnapshot {
  pagesRead: number;
  totalPages: number;
  progressPercent?: number;
  status: BookStatus;
  startDate?: string;
  finishDate?: string;
  rating: number;
  previousPagesRead?: number;
  previousProgressPercent?: number;
  previousStatus?: BookStatus;
  progressLog?: ProgressLogEntry[];
  activityUndoToken?: ReadingActivityUndoToken | null;
}

export interface UpdateBookProgressResult {
  book: Book;
  changed: boolean;
  needsConfirm: boolean;
  confirmReason?: 'drop_over_20' | 'drop_to_zero' | 'total_below_pages';
  oldPercent: number;
  newPercent: number;
  oldPages: number;
  newPages: number;
  undoSnapshot: BookProgressUndoSnapshot;
}

function todayIso(nowMs: number): string {
  return new Date(nowMs).toISOString().split('T')[0];
}

export function getBookProgressPercent(
  book: Pick<Book, 'pagesRead' | 'totalPages' | 'progressPercent'>
): number {
  const total = Number.isFinite(book.totalPages) ? Math.max(0, book.totalPages) : 0;
  if (total > 0) {
    const pages = Number.isFinite(book.pagesRead) ? Math.max(0, book.pagesRead) : 0;
    return Math.max(0, Math.min(100, Math.round((pages / total) * 100)));
  }
  const pct = typeof book.progressPercent === 'number' && Number.isFinite(book.progressPercent)
    ? book.progressPercent
    : 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/** Returns epoch ms for sorting finished books by finishDate newest first, falling back to updatedAt. */
export function getBookFinishTimestamp(
  book: Pick<Book, 'finishDate' | 'updatedAt'>
): number {
  const fd = typeof book.finishDate === 'string' ? book.finishDate.trim() : '';
  if (fd) {
    if (isValidLocalDateKey(fd)) {
      return parseLocalDateKey(fd).getTime();
    }
    const parsed = Date.parse(fd);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof book.updatedAt === 'number' && Number.isFinite(book.updatedAt)) {
    return book.updatedAt;
  }
  if (typeof book.updatedAt === 'string') {
    const parsed = Date.parse(book.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function captureProgressSnapshot(book: Book): BookProgressUndoSnapshot {
  return {
    pagesRead: book.pagesRead || 0,
    totalPages: book.totalPages || 0,
    progressPercent: book.progressPercent,
    status: book.status,
    startDate: book.startDate,
    finishDate: book.finishDate,
    rating: book.rating || 0,
    previousPagesRead: book.previousPagesRead,
    previousProgressPercent: book.previousProgressPercent,
    previousStatus: book.previousStatus,
    progressLog: book.progressLog ? [...book.progressLog] : undefined,
  };
}

export function applyProgressUndo(
  book: Book,
  snapshot: BookProgressUndoSnapshot,
  now: number = Date.now()
): Book {
  if (snapshot.activityUndoToken) {
    revertReadingActivityDelta(snapshot.activityUndoToken, now);
  }
  return {
    ...book,
    pagesRead: snapshot.pagesRead,
    totalPages: snapshot.totalPages,
    progressPercent: snapshot.progressPercent,
    status: snapshot.status,
    startDate: snapshot.startDate,
    finishDate: snapshot.finishDate,
    rating: snapshot.rating,
    previousPagesRead: snapshot.previousPagesRead,
    previousProgressPercent: snapshot.previousProgressPercent,
    previousStatus: snapshot.previousStatus,
    progressLog: snapshot.progressLog ? [...snapshot.progressLog].slice(-MAX_PROGRESS_LOG_ENTRIES) : undefined,
    updatedAt: now,
  };
}

/**
 * Single authoritative mutation helper for book progress, status, dates, and rating.
 * - Always sets `updatedAt = Date.now()`.
 * - Clamps `pagesRead` to `0..totalPages` (or stores `progressPercent` 0..100 when `totalPages` is unknown).
 * - Rating changes never touch progress or status.
 * - Marking Finished preserves `previousPagesRead` and `previousStatus`; un-finishing restores `previousPagesRead`.
 * - Sets `startDate` on first progress only and `finishDate` on Finished only.
 * - Returns `needsConfirm: true` on drops >20 percentage points or to 0 unless `confirmed: true`.
 * - Keeps `progressLog` capped at 30 entries.
 */
export function updateBookProgress(
  book: Book,
  change: BookProgressChange
): UpdateBookProgressResult {
  const now = typeof change.now === 'number' && Number.isFinite(change.now) ? change.now : Date.now();
  const undoSnapshot = captureProgressSnapshot(book);

  const oldTotal = Number.isFinite(book.totalPages) ? Math.max(0, Math.round(book.totalPages)) : 0;
  const oldPages = Number.isFinite(book.pagesRead) ? Math.max(0, Math.round(book.pagesRead)) : 0;
  const oldPercent = getBookProgressPercent(book);
  const oldStatus = book.status;

  const hasProgressInput =
    change.pagesRead !== undefined ||
    change.percent !== undefined ||
    change.totalPages !== undefined;
  const hasStatusInput = change.status !== undefined;
  const hasDateInput = change.startDate !== undefined || change.finishDate !== undefined;
  const hasRatingInput = change.rating !== undefined;

  // Rating-only change: NEVER modify progress, status, dates, or progressLog
  if (hasRatingInput && !hasProgressInput && !hasStatusInput && !hasDateInput) {
    const nextRating = Math.max(0, Math.min(5, Math.round(change.rating! * 2) / 2));
    const changed = nextRating !== (book.rating || 0);
    return {
      book: {
        ...book,
        rating: nextRating,
        updatedAt: now,
      },
      changed,
      needsConfirm: false,
      oldPercent,
      newPercent: oldPercent,
      oldPages,
      newPages: oldPages,
      undoSnapshot,
    };
  }

  const nextTotalPages =
    change.totalPages !== undefined
      ? Math.max(0, Math.round(Number.isFinite(change.totalPages) ? change.totalPages : 0))
      : oldTotal;

  let nextPagesRead = oldPages;
  let nextProgressPercent: number | undefined = book.progressPercent;
  let nextStatus: BookStatus = hasStatusInput ? change.status! : oldStatus;
  let nextPreviousPagesRead = book.previousPagesRead;
  let nextPreviousProgressPercent = book.previousProgressPercent;
  let nextPreviousStatus = book.previousStatus;

  // Compute clamped progress from explicit inputs
  if (nextTotalPages > 0) {
    let rawPages = oldPages;
    if (change.pagesRead !== undefined && Number.isFinite(change.pagesRead)) {
      rawPages = change.pagesRead;
    } else if (change.percent !== undefined && Number.isFinite(change.percent)) {
      rawPages = (Math.max(0, Math.min(100, change.percent)) / 100) * nextTotalPages;
    } else if (oldTotal <= 0 && typeof book.progressPercent === 'number' && book.progressPercent > 0) {
      rawPages = (Math.max(0, Math.min(100, book.progressPercent)) / 100) * nextTotalPages;
    }
    nextPagesRead = Math.max(0, Math.min(nextTotalPages, Math.round(rawPages)));
    nextProgressPercent = undefined;
  } else {
    let rawPercent = oldPercent;
    if (change.percent !== undefined && Number.isFinite(change.percent)) {
      rawPercent = change.percent;
    } else if (change.pagesRead !== undefined && Number.isFinite(change.pagesRead)) {
      rawPercent = change.pagesRead;
    }
    nextPagesRead = 0;
    nextProgressPercent = Math.max(0, Math.min(100, Math.round(rawPercent)));
  }

  // Handle status transitions for Finished <-> Reading/To read
  const isStatusOnlyChange = hasStatusInput && change.pagesRead === undefined && change.percent === undefined;

  if (nextStatus === 'completed' && oldStatus !== 'completed') {
    nextPreviousPagesRead = oldPages;
    nextPreviousProgressPercent = oldTotal <= 0 ? oldPercent : undefined;
    nextPreviousStatus = oldStatus;
    if (nextTotalPages > 0) {
      nextPagesRead = nextTotalPages;
      nextProgressPercent = undefined;
    } else {
      nextPagesRead = 0;
      nextProgressPercent = 100;
    }
  } else if (
    isStatusOnlyChange &&
    oldStatus === 'completed' &&
    (nextStatus === 'reading' || nextStatus === 'planned')
  ) {
    if (nextTotalPages > 0 && typeof book.previousPagesRead === 'number') {
      nextPagesRead = Math.max(0, Math.min(nextTotalPages, Math.round(book.previousPagesRead)));
      nextProgressPercent = undefined;
    } else if (nextTotalPages <= 0 && typeof book.previousProgressPercent === 'number') {
      nextPagesRead = 0;
      nextProgressPercent = Math.max(0, Math.min(100, Math.round(book.previousProgressPercent)));
    }
  }

  // Auto-derive status when progress is explicitly updated without an explicit status
  if (!hasStatusInput && hasProgressInput) {
    const reachedEnd =
      nextTotalPages > 0
        ? nextPagesRead >= nextTotalPages
        : (nextProgressPercent ?? 0) >= 100;
    const hasSomeProgress =
      nextTotalPages > 0 ? nextPagesRead > 0 : (nextProgressPercent ?? 0) > 0;

    if (reachedEnd && oldStatus !== 'completed') {
      nextPreviousPagesRead = oldPages;
      nextPreviousProgressPercent = oldTotal <= 0 ? oldPercent : undefined;
      nextPreviousStatus = oldStatus;
      nextStatus = 'completed';
    } else if (hasSomeProgress && (oldStatus === 'planned' || oldStatus === 'completed')) {
      nextStatus = 'reading';
    } else if (!hasSomeProgress && oldStatus === 'completed') {
      nextStatus = 'planned';
    }
  }

  const newPercent = getBookProgressPercent({
    pagesRead: nextPagesRead,
    totalPages: nextTotalPages,
    progressPercent: nextProgressPercent,
  });

  // Safety check: confirm drops >20 percentage points, drops to 0, or lowering totalPages below pagesRead
  if (hasProgressInput && !change.confirmed) {
    const droppedToZero =
      (oldPercent > 0 && newPercent === 0) ||
      (nextTotalPages > 0 && oldPages > 0 && nextPagesRead === 0);
    const droppedOver20 = oldPercent - newPercent > 20;
    const truncatedByTotalPages =
      change.totalPages !== undefined && nextTotalPages > 0 && nextTotalPages < oldPages;

    if (droppedToZero || droppedOver20 || truncatedByTotalPages) {
      return {
        book,
        changed: false,
        needsConfirm: true,
        confirmReason: droppedToZero
          ? 'drop_to_zero'
          : truncatedByTotalPages
            ? 'total_below_pages'
            : 'drop_over_20',
        oldPercent,
        newPercent,
        oldPages,
        newPages: nextPagesRead,
        undoSnapshot,
      };
    }
  }

  // Dates: startDate on first progress only; finishDate on Finished only
  let nextStartDate = book.startDate;
  if (change.startDate !== undefined) {
    nextStartDate = change.startDate.trim() || undefined;
  } else if (
    !book.startDate &&
    hasProgressInput &&
    oldPages === 0 &&
    oldPercent === 0 &&
    (nextPagesRead > 0 || (nextProgressPercent ?? 0) > 0)
  ) {
    nextStartDate = todayIso(now);
  }

  let nextFinishDate = book.finishDate;
  if (change.finishDate !== undefined) {
    nextFinishDate = change.finishDate.trim() || undefined;
  } else if (nextStatus === 'completed') {
    if (!book.finishDate) {
      nextFinishDate = todayIso(now);
    }
  } else if (oldStatus === 'completed') {
    nextFinishDate = undefined;
  }

  const nextRating = hasRatingInput
    ? Math.max(0, Math.min(5, Math.round(change.rating! * 2) / 2))
    : book.rating || 0;

  // Progress history log (capped at 30 entries)
  const fromLogValue = oldTotal > 0 ? oldPages : oldPercent;
  const toLogValue = nextTotalPages > 0 ? nextPagesRead : (nextProgressPercent ?? 0);
  const progressOrStatusChanged =
    nextPagesRead !== oldPages ||
    nextTotalPages !== oldTotal ||
    nextProgressPercent !== book.progressPercent ||
    nextStatus !== oldStatus;

  let nextProgressLog = book.progressLog ? [...book.progressLog] : undefined;
  if (progressOrStatusChanged) {
    const entry: ProgressLogEntry = {
      at: now,
      from: fromLogValue,
      to: toLogValue,
      status: nextStatus,
    };
    nextProgressLog = [...(book.progressLog || []), entry].slice(-MAX_PROGRESS_LOG_ENTRIES);
  } else if (nextProgressLog && nextProgressLog.length > MAX_PROGRESS_LOG_ENTRIES) {
    nextProgressLog = nextProgressLog.slice(-MAX_PROGRESS_LOG_ENTRIES);
  }

  const changed =
    progressOrStatusChanged ||
    nextStartDate !== book.startDate ||
    nextFinishDate !== book.finishDate ||
    nextRating !== (book.rating || 0);

  const updatedBook: Book = {
    ...book,
    pagesRead: nextPagesRead,
    totalPages: nextTotalPages,
    progressPercent: nextProgressPercent,
    status: nextStatus,
    startDate: nextStartDate,
    finishDate: nextFinishDate,
    rating: nextRating,
    previousPagesRead: nextPreviousPagesRead,
    previousProgressPercent: nextPreviousProgressPercent,
    previousStatus: nextPreviousStatus,
    progressLog: nextProgressLog,
    updatedAt: now,
  };

  // Record daily reading activity (ONLY inside this single mutation path)
  const pagesDelta =
    nextTotalPages > 0 && nextPagesRead > oldPages ? nextPagesRead - oldPages : 0;
  const finishedAdded = oldStatus !== 'completed' && nextStatus === 'completed';
  if (changed && book.id && (pagesDelta > 0 || finishedAdded)) {
    const token = recordReadingActivityDelta({
      date: toLocalDateKey(now),
      bookId: book.id,
      pagesDelta,
      finishedAdded,
      now,
    });
    undoSnapshot.activityUndoToken = token;
  }

  return {
    book: updatedBook,
    changed,
    needsConfirm: false,
    oldPercent,
    newPercent,
    oldPages,
    newPages: nextPagesRead,
    undoSnapshot,
  };
}
