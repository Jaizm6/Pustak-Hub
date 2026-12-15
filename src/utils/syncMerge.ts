import { Book, BookHighlight, BookNote, Quote, ReadingGoal, Shelf, VocabWord } from '../types/book';
import { PustakSyncPayload, SyncConflictRecord } from '../types/sync';
import { mergeBookSources, normalizeBookSource } from './bookSources';
import { generateUuidV4, runLockedLibraryReplace } from './storage';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const CONFLICT_WINDOW_MS = 5 * 60 * 1000;

export function toTimestampMs(value?: number | string | null): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function getEntityTimestampMs(item: {
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
  addedAt?: number;
  createdAt?: number;
}): number {
  const updatedMs = toTimestampMs(item.updatedAt);
  const deletedMs = toTimestampMs(item.deletedAt);
  const purgedMs = toTimestampMs(item.purgedAt);
  const maxMs = Math.max(updatedMs, deletedMs, purgedMs);
  if (maxMs > 0) return maxMs;
  if (typeof item.addedAt === 'number' && item.addedAt > 0) return item.addedAt;
  if (typeof item.createdAt === 'number' && item.createdAt > 0) return item.createdAt;
  return 0;
}

function mergeStickyPurged<
  T extends {
    updatedAt?: number | string;
    deletedAt?: number | string | null;
    purgedAt?: number | string | null;
    addedAt?: number;
    createdAt?: number;
  }
>(localItem: T, remoteItem: T): T | null {
  const localPurged = toTimestampMs(localItem.purgedAt);
  const remotePurged = toTimestampMs(remoteItem.purgedAt);
  if (localPurged > 0 || remotePurged > 0) {
    const purgedAt = Math.max(localPurged, remotePurged);
    const purgedWinner = remotePurged >= localPurged ? remoteItem : localItem;
    const deletedAt = toTimestampMs(purgedWinner.deletedAt) || purgedAt;
    const updatedAt = Math.max(getEntityTimestampMs(localItem), getEntityTimestampMs(remoteItem), purgedAt);
    return { ...purgedWinner, deletedAt, purgedAt, updatedAt };
  }
  return null;
}

export function ensureQuoteIdentity(quote: Quote, fallbackMs?: number | string): Quote {
  const updatedAt = toTimestampMs(quote.updatedAt) || quote.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(quote.purgedAt);
  const deletedMs = toTimestampMs(quote.deletedAt) || purgedMs;
  return {
    ...quote,
    id: quote.id && typeof quote.id === 'string' ? quote.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function ensureHighlightIdentity(highlight: BookHighlight, fallbackMs?: number | string): BookHighlight {
  const updatedAt = toTimestampMs(highlight.updatedAt) || highlight.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(highlight.purgedAt);
  const deletedMs = toTimestampMs(highlight.deletedAt) || purgedMs;
  return {
    ...highlight,
    id: highlight.id && typeof highlight.id === 'string' ? highlight.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function ensureNoteIdentity(note: BookNote, fallbackMs?: number | string): BookNote {
  const updatedAt = toTimestampMs(note.updatedAt) || note.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(note.purgedAt);
  const deletedMs = toTimestampMs(note.deletedAt) || purgedMs;
  return {
    ...note,
    id: note.id && typeof note.id === 'string' ? note.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function ensureBookTimestamp(book: Book, fallbackMs?: number | string): Book {
  const updatedAt = toTimestampMs(book.updatedAt) || toTimestampMs(fallbackMs) || book.addedAt || Date.now();
  const purgedMs = toTimestampMs(book.purgedAt);
  const deletedMs = toTimestampMs(book.deletedAt) || purgedMs;
  return {
    ...book,
    id: book.id && typeof book.id === 'string' ? book.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
    quotes: Array.isArray(book.quotes) ? book.quotes.map((q) => ensureQuoteIdentity(q, updatedAt)) : book.quotes,
    highlights: Array.isArray(book.highlights)
      ? book.highlights.map((h) => ensureHighlightIdentity(h, updatedAt))
      : book.highlights,
    noteItems: Array.isArray(book.noteItems)
      ? book.noteItems.map((n) => ensureNoteIdentity(n, updatedAt))
      : book.noteItems,
    sources: Array.isArray(book.sources)
      ? book.sources.map((s) => normalizeBookSource(s, updatedAt))
      : book.sources,
  };
}

export function ensureShelfTimestamp(shelf: Shelf, fallbackMs?: number | string): Shelf {
  const updatedAt = toTimestampMs(shelf.updatedAt) || toTimestampMs(fallbackMs) || shelf.createdAt || Date.now();
  const purgedMs = toTimestampMs(shelf.purgedAt);
  const deletedMs = toTimestampMs(shelf.deletedAt) || purgedMs;
  return {
    ...shelf,
    id: shelf.id && typeof shelf.id === 'string' ? shelf.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function ensureVocabTimestamp(word: VocabWord, fallbackMs?: number | string): VocabWord {
  const updatedAt = toTimestampMs(word.updatedAt) || toTimestampMs(fallbackMs) || word.createdAt || Date.now();
  const purgedMs = toTimestampMs(word.purgedAt);
  const deletedMs = toTimestampMs(word.deletedAt) || purgedMs;
  return {
    ...word,
    id: word.id && typeof word.id === 'string' ? word.id : generateUuidV4(),
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function mergeEntityList<
  T extends {
    id: string;
    updatedAt?: number | string;
    deletedAt?: number | string | null;
    purgedAt?: number | string | null;
    addedAt?: number;
    createdAt?: number;
  }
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
    const stickyPurged = mergeStickyPurged(existing, remoteItem);
    if (stickyPurged) {
      map.set(remoteItem.id, stickyPurged);
      continue;
    }
    const localTime = getEntityTimestampMs(existing);
    const remoteTime = getEntityTimestampMs(remoteItem);
    if (remoteTime > localTime) {
      map.set(remoteItem.id, remoteItem);
    } else if (remoteTime === localTime) {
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

    const stickyPurged = mergeStickyPurged(localBook, remoteBook);
    if (stickyPurged) {
      map.set(remoteBook.id, stickyPurged);
      continue;
    }

    const localMs = getEntityTimestampMs(localBook);
    const remoteMs = getEntityTimestampMs(remoteBook);

    const bothActive = !localBook.deletedAt && !remoteBook.deletedAt;
    const withinConflictWindow = Math.abs(remoteMs - localMs) <= CONFLICT_WINDOW_MS;
    const distinctNotes =
      Boolean(localBook.notes?.trim()) &&
      Boolean(remoteBook.notes?.trim()) &&
      localBook.notes.trim() !== remoteBook.notes.trim();
    const isAlreadyConflictCopy =
      Boolean(localBook.conflictOf) ||
      Boolean(remoteBook.conflictOf) ||
      localBook.title.includes('(conflict)') ||
      remoteBook.title.includes('(conflict)') ||
      localBook.title.includes('[Conflict Copy]') ||
      remoteBook.title.includes('[Conflict Copy]');

    if (bothActive && withinConflictWindow && distinctNotes && !isAlreadyConflictCopy && remoteMs !== localMs) {
      const winner = remoteMs > localMs ? remoteBook : localBook;
      const loser = remoteMs > localMs ? localBook : remoteBook;
      const copyId = generateUuidV4();

      if (!map.has(copyId)) {
        const copyTitle = loser.title.endsWith('(conflict)')
          ? loser.title
          : `${loser.title} (conflict)`;
        conflictCopies.push({
          ...loser,
          id: copyId,
          title: copyTitle,
          conflictOf: winner.id,
          updatedAt: Date.now(),
          deletedAt: null,
        });
        newConflicts.push({
          id: `conflict_${copyId}`,
          bookId: winner.id,
          title: winner.title,
          detectedAt: new Date().toISOString(),
          copyBookId: copyId,
        });
      }
      const mergedSources = mergeBookSources(localBook.sources, remoteBook.sources);
      map.set(winner.id, mergedSources !== undefined ? { ...winner, sources: mergedSources } : winner);
      continue;
    }

    const mergedSources = mergeBookSources(localBook.sources, remoteBook.sources);
    const winningBook =
      remoteMs > localMs
        ? remoteBook
        : remoteMs === localMs && remoteBook.deletedAt && !localBook.deletedAt
          ? remoteBook
          : localBook;
    map.set(
      winningBook.id,
      mergedSources !== undefined ? { ...winningBook, sources: mergedSources } : winningBook
    );
  }

  for (const copy of conflictCopies) {
    map.set(copy.id, copy);
  }

  return { merged: Array.from(map.values()), newConflicts };
}

export function mergeReadingGoals(local: ReadingGoal, remote?: ReadingGoal): ReadingGoal {
  if (!remote) return local;
  const localMs = toTimestampMs(local.updatedAt);
  const remoteMs = toTimestampMs(remote.updatedAt);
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

  const localPayloadMs = toTimestampMs(local.updatedAt);
  const remotePayloadMs = toTimestampMs(remote.updatedAt);

  return {
    version: 1,
    updatedAt: new Date(Math.max(Date.now(), localPayloadMs, remotePayloadMs)).toISOString(),
    deviceId: local.deviceId,
    books: mergedBooks,
    shelves: mergedShelves,
    vocabWords: mergedVocab,
    readingGoal: mergedGoal,
    theme: remotePayloadMs > localPayloadMs && remote.theme ? remote.theme : local.theme,
    appLogoId: remotePayloadMs > localPayloadMs && remote.appLogoId ? remote.appLogoId : local.appLogoId,
    conflicts: Array.from(conflictMap.values()).slice(-20),
  };
}

export async function applyMergedPayloadSafely(
  incomingMerged: PustakSyncPayload,
  inMemoryLocal?: Partial<PustakSyncPayload>,
  reason = 'sync_apply'
): Promise<PustakSyncPayload> {
  let finalMerged!: PustakSyncPayload;
  const saved = await runLockedLibraryReplace(reason, (currentStored) => {
    const storedPayload: PustakSyncPayload = {
      version: 1,
      updatedAt: inMemoryLocal?.updatedAt || new Date(0).toISOString(),
      deviceId: inMemoryLocal?.deviceId || incomingMerged.deviceId || 'local',
      books: currentStored.books,
      shelves: currentStored.shelves,
      vocabWords: currentStored.vocabWords,
      readingGoal: currentStored.readingGoal,
      theme: currentStored.theme,
      appLogoId: inMemoryLocal?.appLogoId,
    };
    const currentLocal = inMemoryLocal
      ? mergePustakData(storedPayload, {
          version: 1,
          updatedAt: inMemoryLocal.updatedAt || storedPayload.updatedAt,
          deviceId: storedPayload.deviceId,
          books: inMemoryLocal.books ?? currentStored.books,
          shelves: inMemoryLocal.shelves ?? currentStored.shelves,
          vocabWords: inMemoryLocal.vocabWords ?? currentStored.vocabWords,
          readingGoal: inMemoryLocal.readingGoal ?? currentStored.readingGoal,
          theme: inMemoryLocal.theme ?? currentStored.theme,
          appLogoId: inMemoryLocal.appLogoId,
        })
      : storedPayload;
    finalMerged = mergePustakData(currentLocal, incomingMerged);
    return {
      books: finalMerged.books,
      shelves: finalMerged.shelves.length > 0 ? finalMerged.shelves : currentStored.shelves,
      vocabWords: finalMerged.vocabWords,
      readingGoal: finalMerged.readingGoal,
      theme: finalMerged.theme || currentStored.theme,
    };
  });
  return {
    ...finalMerged,
    books: saved.books,
    shelves: saved.shelves,
    vocabWords: saved.vocabWords,
    readingGoal: saved.readingGoal,
    theme: saved.theme,
  };
}

export function isExpiredTrashItem(deletedAt?: number | string | null, retentionDays = 30): boolean {
  const deletedMs = toTimestampMs(deletedAt);
  if (!deletedMs) return false;
  const retentionMs = retentionDays * 24 * 60 * 60 * 1000;
  return Date.now() - deletedMs >= retentionMs;
}

export function getDaysRemainingInBin(deletedAt?: number | string | null, retentionDays = 30): number {
  const deletedMs = toTimestampMs(deletedAt);
  if (!deletedMs) return retentionDays;
  const elapsedMs = Math.max(0, Date.now() - deletedMs);
  const remainingMs = Math.max(0, retentionDays * 24 * 60 * 60 * 1000 - elapsedMs);
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
}

// Tombstone-safe: never hard-delete records from local collections
export function purgeExpiredTrash(
  books: Book[],
  shelves: Shelf[],
  vocabWords: VocabWord[] = [],
  _retentionDays = 30
): {
  books: Book[];
  shelves: Shelf[];
  vocabWords: VocabWord[];
  purgedCount: number;
} {
  void THIRTY_DAYS_MS;
  return {
    books,
    shelves,
    vocabWords,
    purgedCount: 0,
  };
}
