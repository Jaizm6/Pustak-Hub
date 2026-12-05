import { Book, ReadingGoal, Shelf, VocabWord } from '../types/book';
import { PustakSyncPayload, SyncConflictRecord } from '../types/sync';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const CONFLICT_WINDOW_MS = 5 * 60 * 1000;

export function getEntityTimestampMs(item: {
  updatedAt?: string;
  deletedAt?: string | null;
  addedAt?: number;
  createdAt?: number;
}): number {
  const updatedMs = item.updatedAt ? Date.parse(item.updatedAt) : NaN;
  const deletedMs = item.deletedAt ? Date.parse(item.deletedAt) : NaN;
  const maxIso = Math.max(
    Number.isFinite(updatedMs) ? updatedMs : 0,
    Number.isFinite(deletedMs) ? deletedMs : 0
  );
  if (maxIso > 0) return maxIso;
  if (typeof item.addedAt === 'number' && item.addedAt > 0) return item.addedAt;
  if (typeof item.createdAt === 'number' && item.createdAt > 0) return item.createdAt;
  return 0;
}

export function ensureBookTimestamp(book: Book, fallbackIso?: string): Book {
  if (book.updatedAt) return book;
  const fallback =
    fallbackIso ||
    (book.addedAt ? new Date(book.addedAt).toISOString() : new Date().toISOString());
  return { ...book, updatedAt: fallback, deletedAt: book.deletedAt ?? null };
}

export function ensureShelfTimestamp(shelf: Shelf, fallbackIso?: string): Shelf {
  if (shelf.updatedAt) return shelf;
  const fallback =
    fallbackIso ||
    (shelf.createdAt ? new Date(shelf.createdAt).toISOString() : new Date().toISOString());
  return { ...shelf, updatedAt: fallback, deletedAt: shelf.deletedAt ?? null };
}

export function ensureVocabTimestamp(word: VocabWord, fallbackIso?: string): VocabWord {
  if (word.updatedAt) return word;
  const fallback =
    fallbackIso ||
    (word.createdAt ? new Date(word.createdAt).toISOString() : new Date().toISOString());
  return { ...word, updatedAt: fallback, deletedAt: word.deletedAt ?? null };
}

export function mergeEntityList<
  T extends { id: string; updatedAt?: string; deletedAt?: string | null; addedAt?: number; createdAt?: number }
>(localList: T[], remoteList: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of localList) {
    map.set(item.id, item);
  }
  for (const remoteItem of remoteList) {
    const existing = map.get(remoteItem.id);
    if (!existing) {
      map.set(remoteItem.id, remoteItem);
      continue;
    }
    const localTime = getEntityTimestampMs(existing);
    const remoteTime = getEntityTimestampMs(remoteItem);
    if (remoteTime > localTime) {
      map.set(remoteItem.id, remoteItem);
    } else if (remoteTime === localTime) {
      // Tie-breaker: prefer deleted tombstone if timestamps match exactly, otherwise keep local
      if (remoteItem.deletedAt && !existing.deletedAt) {
        map.set(remoteItem.id, remoteItem);
      }
    }
  }
  return Array.from(map.values());
}

export function mergeBooksSilent(
  localBooks: Book[],
  remoteBooks: Book[]
): { merged: Book[]; newConflicts: SyncConflictRecord[] } {
  const map = new Map<string, Book>();
  const newConflicts: SyncConflictRecord[] = [];
  const conflictCopies: Book[] = [];

  for (const book of localBooks) {
    map.set(book.id, ensureBookTimestamp(book));
  }

  for (const rawRemote of remoteBooks) {
    const remoteBook = ensureBookTimestamp(rawRemote);
    const localBook = map.get(remoteBook.id);
    if (!localBook) {
      map.set(remoteBook.id, remoteBook);
      continue;
    }

    const localMs = getEntityTimestampMs(localBook);
    const remoteMs = getEntityTimestampMs(remoteBook);

    // Check for simultaneous content edit on notes/synopsis in active (non-trashed) books
    const bothActive = !localBook.deletedAt && !remoteBook.deletedAt;
    const withinConflictWindow = Math.abs(remoteMs - localMs) <= CONFLICT_WINDOW_MS;
    const distinctNotes =
      Boolean(localBook.notes?.trim()) &&
      Boolean(remoteBook.notes?.trim()) &&
      localBook.notes.trim() !== remoteBook.notes.trim();
    const isAlreadyConflictCopy =
      Boolean(localBook.conflictOf) ||
      Boolean(remoteBook.conflictOf) ||
      localBook.title.includes('[Conflict Copy]') ||
      remoteBook.title.includes('[Conflict Copy]');

    if (bothActive && withinConflictWindow && distinctNotes && !isAlreadyConflictCopy && remoteMs !== localMs) {
      const winner = remoteMs > localMs ? remoteBook : localBook;
      const loser = remoteMs > localMs ? localBook : remoteBook;
      const copyId = `${loser.id}_conflict_${Math.max(localMs, remoteMs)}`;

      // Only create if copy doesn't already exist
      if (!map.has(copyId)) {
        const copyTitle = loser.title.endsWith('[Conflict Copy]')
          ? loser.title
          : `${loser.title} [Conflict Copy]`;
        conflictCopies.push({
          ...loser,
          id: copyId,
          title: copyTitle,
          conflictOf: winner.id,
          updatedAt: new Date().toISOString(),
        });
        newConflicts.push({
          id: `conflict_${copyId}`,
          bookId: winner.id,
          title: winner.title,
          detectedAt: new Date().toISOString(),
          copyBookId: copyId,
        });
      }
      map.set(winner.id, winner);
      continue;
    }

    if (remoteMs > localMs) {
      map.set(remoteBook.id, remoteBook);
    } else if (remoteMs === localMs && remoteBook.deletedAt && !localBook.deletedAt) {
      map.set(remoteBook.id, remoteBook);
    }
  }

  for (const copy of conflictCopies) {
    map.set(copy.id, copy);
  }

  return { merged: Array.from(map.values()), newConflicts };
}

export function mergeReadingGoals(local: ReadingGoal, remote?: ReadingGoal): ReadingGoal {
  if (!remote) return local;
  const localMs = local.updatedAt ? Date.parse(local.updatedAt) : 0;
  const remoteMs = remote.updatedAt ? Date.parse(remote.updatedAt) : 0;
  return remoteMs > localMs ? remote : local;
}

export function mergePustakData(
  local: PustakSyncPayload,
  remote: PustakSyncPayload
): PustakSyncPayload {
  const { merged: mergedBooks, newConflicts } = mergeBooksSilent(
    local.books || [],
    remote.books || []
  );
  const mergedShelves = mergeEntityList(
    (local.shelves || []).map((s) => ensureShelfTimestamp(s)),
    (remote.shelves || []).map((s) => ensureShelfTimestamp(s))
  );
  const mergedVocab = mergeEntityList(
    (local.vocabWords || []).map((v) => ensureVocabTimestamp(v)),
    (remote.vocabWords || []).map((v) => ensureVocabTimestamp(v))
  );
  const mergedGoal = mergeReadingGoals(local.readingGoal, remote.readingGoal);

  const conflictMap = new Map<string, SyncConflictRecord>();
  [...(local.conflicts || []), ...(remote.conflicts || []), ...newConflicts].forEach((c) =>
    conflictMap.set(c.id, c)
  );

  const localPayloadMs = Date.parse(local.updatedAt || '') || 0;
  const remotePayloadMs = Date.parse(remote.updatedAt || '') || 0;

  return {
    version: 1,
    updatedAt: new Date(Math.max(Date.now(), localPayloadMs, remotePayloadMs)).toISOString(),
    deviceId: local.deviceId,
    books: mergedBooks,
    shelves: mergedShelves,
    vocabWords: mergedVocab,
    readingGoal: mergedGoal,
    theme: remotePayloadMs > localPayloadMs && remote.theme ? remote.theme : local.theme,
    conflicts: Array.from(conflictMap.values()).slice(-20),
  };
}

export function isExpiredTrashItem(deletedAt?: string | null, retentionDays = 30): boolean {
  if (!deletedAt) return false;
  const deletedMs = Date.parse(deletedAt);
  if (!Number.isFinite(deletedMs)) return false;
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
  return Date.now() - deletedMs >= retentionMs;
}

export function getDaysRemainingInBin(deletedAt?: string | null, retentionDays = 30): number {
  if (!deletedAt) return retentionDays;
  const deletedMs = Date.parse(deletedAt);
  if (!Number.isFinite(deletedMs)) return retentionDays;
  const elapsedMs = Math.max(0, Date.now() - deletedMs);
  const remainingMs = Math.max(0, retentionDays * 24 * 60 * 60 * 1000 - elapsedMs);
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
}

export function purgeExpiredTrash(
  books: Book[],
  shelves: Shelf[],
  vocabWords: VocabWord[] = [],
  retentionDays = 30
): {
  books: Book[];
  shelves: Shelf[];
  vocabWords: VocabWord[];
  purgedCount: number;
} {
  let purgedCount = 0;

  const nextBooks = books.filter((b) => {
    if (isExpiredTrashItem(b.deletedAt, retentionDays)) {
      purgedCount++;
      return false;
    }
    return true;
  });

  const nextShelves = shelves.filter((s) => {
    if (isExpiredTrashItem(s.deletedAt, retentionDays)) {
      purgedCount++;
      return false;
    }
    return true;
  });

  const nextVocab = vocabWords.filter((v) => {
    if (isExpiredTrashItem(v.deletedAt, retentionDays)) {
      purgedCount++;
      return false;
    }
    return true;
  });

  // Also ensure any legacy items without updatedAt receive stable timestamps on startup
  void THIRTY_DAYS_MS;

  return {
    books: nextBooks,
    shelves: nextShelves,
    vocabWords: nextVocab,
    purgedCount,
  };
}
