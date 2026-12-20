import { Book, BookHighlight, BookNote, ProgressLogEntry, Quote, ReadingGoal, Shelf, ShelfListItem, VocabWord } from '../types/book';
import { CURRENT_SYNC_PAYLOAD_VERSION, PustakSyncPayload, SyncConflictRecord } from '../types/sync';
import { mergeBookSources, normalizeBookSource } from './bookSources';
import { mergeBookNoteItems } from './bookNotes';
import { mergeCuratedShelves, normalizeShelfListItem } from './curatedLists';
import { repointShelfItemsForMergedBooks } from './duplicateBooks';
import {
  getReadingActivityList,
  mergeReadingActivity,
  replaceAndPersistReadingActivity,
  sanitizeActivityList,
} from './readingActivity';
import { generateUuidV4, runLockedLibraryReplace } from './storage';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const CONFLICT_WINDOW_MS = 5 * 60 * 1000;
const MAX_PROGRESS_LOG = 30;
const DANGEROUS_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function preserveUnknownFields<T extends object>(winner: T, loser: T): T {
  const winnerRec = winner as Record<string, unknown>;
  const loserRec = loser as Record<string, unknown>;
  let extras: Record<string, unknown> | null = null;
  for (const key of Object.keys(loserRec)) {
    if (DANGEROUS_MERGE_KEYS.has(key)) continue;
    if (!(key in winnerRec) || winnerRec[key] === undefined) {
      if (!extras) extras = {};
      extras[key] = loserRec[key];
    }
  }
  return extras ? ({ ...extras, ...winner } as T) : winner;
}

function mergeProgressLogs(
  localLog?: ProgressLogEntry[],
  remoteLog?: ProgressLogEntry[]
): ProgressLogEntry[] | undefined {
  if (!Array.isArray(localLog) && !Array.isArray(remoteLog)) return undefined;
  const byKey = new Map<string, ProgressLogEntry>();
  for (const entry of [...(localLog || []), ...(remoteLog || [])]) {
    if (!entry || typeof entry !== 'object') continue;
    const key = `${entry.at}|${entry.from}|${entry.to}|${entry.status}`;
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  return Array.from(byKey.values())
    .sort((a, b) => (a.at || 0) - (b.at || 0))
    .slice(-MAX_PROGRESS_LOG);
}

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

function mergeStickyMergedTombstone(localBook: Book, remoteBook: Book): Book | null {
  const localDeleted = toTimestampMs(localBook.deletedAt);
  const remoteDeleted = toTimestampMs(remoteBook.deletedAt);
  const localMerged = Boolean(localBook.mergedInto && localDeleted > 0);
  const remoteMerged = Boolean(remoteBook.mergedInto && remoteDeleted > 0);
  if (!localMerged && !remoteMerged) return null;

  let winner: Book;
  let loser: Book;
  if (localMerged && remoteMerged) {
    if (localDeleted < remoteDeleted) {
      winner = localBook;
      loser = remoteBook;
    } else if (remoteDeleted < localDeleted) {
      winner = remoteBook;
      loser = localBook;
    } else {
      winner = String(localBook.mergedInto) <= String(remoteBook.mergedInto) ? localBook : remoteBook;
      loser = winner === localBook ? remoteBook : localBook;
    }
  } else {
    winner = remoteMerged ? remoteBook : localBook;
    loser = remoteMerged ? localBook : remoteBook;
  }

  const deletedAt = toTimestampMs(winner.deletedAt) || Math.max(localDeleted, remoteDeleted);
  const updatedAt = Math.max(getEntityTimestampMs(localBook), getEntityTimestampMs(remoteBook), deletedAt);
  return {
    ...preserveUnknownFields(winner, loser),
    deletedAt,
    updatedAt,
    mergedInto: winner.mergedInto,
  };
}

export function ensureQuoteIdentity(quote: Quote, fallbackMs?: number | string): Quote {
  const updatedAt = toTimestampMs(quote.updatedAt) || quote.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(quote.purgedAt);
  const deletedMs = toTimestampMs(quote.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;
  if (
    quote.id &&
    typeof quote.id === 'string' &&
    quote.updatedAt === updatedAt &&
    (quote.deletedAt ?? null) === nextDeletedAt &&
    (quote.purgedAt ?? null) === nextPurgedAt
  ) {
    return quote;
  }
  return {
    ...quote,
    id: quote.id && typeof quote.id === 'string' ? quote.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
  };
}

export function ensureHighlightIdentity(highlight: BookHighlight, fallbackMs?: number | string): BookHighlight {
  const updatedAt = toTimestampMs(highlight.updatedAt) || highlight.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(highlight.purgedAt);
  const deletedMs = toTimestampMs(highlight.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;
  if (
    highlight.id &&
    typeof highlight.id === 'string' &&
    highlight.updatedAt === updatedAt &&
    (highlight.deletedAt ?? null) === nextDeletedAt &&
    (highlight.purgedAt ?? null) === nextPurgedAt
  ) {
    return highlight;
  }
  return {
    ...highlight,
    id: highlight.id && typeof highlight.id === 'string' ? highlight.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
  };
}

export function ensureNoteIdentity(note: BookNote, fallbackMs?: number | string): BookNote {
  const updatedAt = toTimestampMs(note.updatedAt) || note.createdAt || toTimestampMs(fallbackMs) || Date.now();
  const purgedMs = toTimestampMs(note.purgedAt);
  const deletedMs = toTimestampMs(note.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;
  if (
    note.id &&
    typeof note.id === 'string' &&
    note.updatedAt === updatedAt &&
    (note.deletedAt ?? null) === nextDeletedAt &&
    (note.purgedAt ?? null) === nextPurgedAt
  ) {
    return note;
  }
  return {
    ...note,
    id: note.id && typeof note.id === 'string' ? note.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
  };
}

function mapPreservingArray<T>(
  list: T[] | undefined,
  transform: (item: T) => T
): T[] | undefined {
  if (!Array.isArray(list)) return list;
  let changed = false;
  let next: T[] | null = null;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const mapped = transform(item);
    if (mapped !== item) {
      if (!changed) {
        changed = true;
        next = list.slice();
      }
      next![i] = mapped;
    }
  }
  return changed ? next! : list;
}

export function ensureBookTimestamp(book: Book, fallbackMs?: number | string): Book {
  const updatedAt = toTimestampMs(book.updatedAt) || toTimestampMs(fallbackMs) || book.addedAt || Date.now();
  const purgedMs = toTimestampMs(book.purgedAt);
  const deletedMs = toTimestampMs(book.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;

  const quotes = mapPreservingArray(book.quotes, (q) => ensureQuoteIdentity(q, updatedAt));
  const highlights = mapPreservingArray(book.highlights, (h) => ensureHighlightIdentity(h, updatedAt));
  const noteItems = mapPreservingArray(book.noteItems, (n) => ensureNoteIdentity(n, updatedAt));
  const sources = mapPreservingArray(book.sources, (s) => normalizeBookSource(s, updatedAt));

  if (
    book.id &&
    typeof book.id === 'string' &&
    book.updatedAt === updatedAt &&
    (book.deletedAt ?? null) === nextDeletedAt &&
    (book.purgedAt ?? null) === nextPurgedAt &&
    quotes === book.quotes &&
    highlights === book.highlights &&
    noteItems === book.noteItems &&
    sources === book.sources
  ) {
    return book;
  }

  return {
    ...book,
    id: book.id && typeof book.id === 'string' ? book.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
    quotes,
    highlights,
    noteItems,
    sources,
  };
}

export function ensureShelfTimestamp(shelf: Shelf, fallbackMs?: number | string): Shelf {
  const updatedAt = toTimestampMs(shelf.updatedAt) || toTimestampMs(fallbackMs) || shelf.createdAt || Date.now();
  const purgedMs = toTimestampMs(shelf.purgedAt);
  const deletedMs = toTimestampMs(shelf.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;
  const items = mapPreservingArray<ShelfListItem>(shelf.items, (it) =>
    normalizeShelfListItem(it, updatedAt)
  );
  if (
    shelf.id &&
    typeof shelf.id === 'string' &&
    shelf.updatedAt === updatedAt &&
    (shelf.deletedAt ?? null) === nextDeletedAt &&
    (shelf.purgedAt ?? null) === nextPurgedAt &&
    items === shelf.items
  ) {
    return shelf;
  }
  return {
    ...shelf,
    id: shelf.id && typeof shelf.id === 'string' ? shelf.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
    ...(items !== undefined ? { items } : {}),
  };
}

export function ensureVocabTimestamp(word: VocabWord, fallbackMs?: number | string): VocabWord {
  const updatedAt = toTimestampMs(word.updatedAt) || toTimestampMs(fallbackMs) || word.createdAt || Date.now();
  const purgedMs = toTimestampMs(word.purgedAt);
  const deletedMs = toTimestampMs(word.deletedAt) || purgedMs;
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;
  if (
    word.id &&
    typeof word.id === 'string' &&
    word.updatedAt === updatedAt &&
    (word.deletedAt ?? null) === nextDeletedAt &&
    (word.purgedAt ?? null) === nextPurgedAt
  ) {
    return word;
  }
  return {
    ...word,
    id: word.id && typeof word.id === 'string' ? word.id : generateUuidV4(),
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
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

    const stickyMerged = mergeStickyMergedTombstone(localBook, remoteBook);
    if (stickyMerged) {
      map.set(remoteBook.id, stickyMerged);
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
      const mergedNoteItems = mergeBookNoteItems(localBook.noteItems, remoteBook.noteItems);
      const mergedQuotes =
        Array.isArray(localBook.quotes) || Array.isArray(remoteBook.quotes)
          ? mergeEntityList(localBook.quotes || [], remoteBook.quotes || [])
          : undefined;
      const mergedHighlights =
        Array.isArray(localBook.highlights) || Array.isArray(remoteBook.highlights)
          ? mergeEntityList(localBook.highlights || [], remoteBook.highlights || [])
          : undefined;
      const mergedProgressLog = mergeProgressLogs(localBook.progressLog, remoteBook.progressLog);
      const baseWinner = preserveUnknownFields(winner, loser);
      map.set(winner.id, {
        ...baseWinner,
        ...(mergedSources !== undefined ? { sources: mergedSources } : {}),
        ...(mergedNoteItems !== undefined ? { noteItems: mergedNoteItems } : {}),
        ...(mergedQuotes !== undefined ? { quotes: mergedQuotes } : {}),
        ...(mergedHighlights !== undefined ? { highlights: mergedHighlights } : {}),
        ...(mergedProgressLog !== undefined ? { progressLog: mergedProgressLog } : {}),
      });
      continue;
    }

    const mergedSources = mergeBookSources(localBook.sources, remoteBook.sources);
    const mergedNoteItems = mergeBookNoteItems(localBook.noteItems, remoteBook.noteItems);
    const mergedQuotes =
      Array.isArray(localBook.quotes) || Array.isArray(remoteBook.quotes)
        ? mergeEntityList(localBook.quotes || [], remoteBook.quotes || [])
        : undefined;
    const mergedHighlights =
      Array.isArray(localBook.highlights) || Array.isArray(remoteBook.highlights)
        ? mergeEntityList(localBook.highlights || [], remoteBook.highlights || [])
        : undefined;
    const mergedProgressLog = mergeProgressLogs(localBook.progressLog, remoteBook.progressLog);
    const remoteWins =
      remoteMs > localMs ||
      (remoteMs === localMs && Boolean(remoteBook.deletedAt) && !localBook.deletedAt);
    const winningBook = remoteWins ? remoteBook : localBook;
    const losingBook = remoteWins ? localBook : remoteBook;
    const baseWinner = preserveUnknownFields(winningBook, losingBook);
    if (
      mergedSources === undefined &&
      mergedNoteItems === undefined &&
      mergedQuotes === undefined &&
      mergedHighlights === undefined &&
      mergedProgressLog === undefined
    ) {
      map.set(winningBook.id, baseWinner);
    } else {
      map.set(winningBook.id, {
        ...baseWinner,
        ...(mergedSources !== undefined ? { sources: mergedSources } : {}),
        ...(mergedNoteItems !== undefined ? { noteItems: mergedNoteItems } : {}),
        ...(mergedQuotes !== undefined ? { quotes: mergedQuotes } : {}),
        ...(mergedHighlights !== undefined ? { highlights: mergedHighlights } : {}),
        ...(mergedProgressLog !== undefined ? { progressLog: mergedProgressLog } : {}),
      });
    }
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
  return remoteMs > localMs
    ? preserveUnknownFields(remote, local)
    : preserveUnknownFields(local, remote);
}

export function mergePustakData(
  local: PustakSyncPayload,
  remote: PustakSyncPayload
): PustakSyncPayload {
  const { merged: mergedBooks, newConflicts } = mergeBooksSilent(
    local.books || [],
    remote.books || []
  );
  const mergedShelvesInitial = mergeCuratedShelves(
    (local.shelves || []).map((s) => ensureShelfTimestamp(s)),
    (remote.shelves || []).map((s) => ensureShelfTimestamp(s))
  );

  // Resolve mergedInto redirect chains (cycle-safe) so synced list items & conflict copies repoint cleanly
  const rawRedirect = new Map<string, string>();
  for (const b of mergedBooks) {
    if (b.mergedInto && b.mergedInto !== b.id && toTimestampMs(b.deletedAt) > 0) {
      rawRedirect.set(b.id, b.mergedInto);
    }
  }
  const resolveRedirect = (id: string): string => {
    let cur = id;
    const visited = new Set<string>([id]);
    while (rawRedirect.has(cur)) {
      const next = rawRedirect.get(cur)!;
      if (visited.has(next)) break;
      visited.add(next);
      cur = next;
    }
    return cur;
  };
  let finalBooks = mergedBooks;
  let mergedShelves = mergedShelvesInitial;
  if (rawRedirect.size > 0) {
    const mergeIdsByTarget = new Map<string, Set<string>>();
    rawRedirect.forEach((_rawTarget, fromId) => {
      const targetId = resolveRedirect(fromId);
      if (targetId === fromId) return;
      const set = mergeIdsByTarget.get(targetId) || new Set<string>();
      set.add(fromId);
      mergeIdsByTarget.set(targetId, set);
    });
    const repointNow = Math.max(Date.now(), toTimestampMs(local.updatedAt), toTimestampMs(remote.updatedAt));
    mergeIdsByTarget.forEach((mergeIds, keepId) => {
      mergedShelves = repointShelfItemsForMergedBooks(mergedShelves, keepId, mergeIds, repointNow).nextShelves;
    });
    let booksChanged = false;
    finalBooks = mergedBooks.map((b) => {
      if (!b.conflictOf || !rawRedirect.has(b.conflictOf)) return b;
      const nextConflictOf = resolveRedirect(b.conflictOf);
      if (nextConflictOf === b.conflictOf) return b;
      booksChanged = true;
      return { ...b, conflictOf: nextConflictOf };
    });
    if (!booksChanged) finalBooks = mergedBooks;
  }

  const mergedVocab = mergeEntityList(
    (local.vocabWords || []).map((v) => ensureVocabTimestamp(v)),
    (remote.vocabWords || []).map((v) => ensureVocabTimestamp(v))
  );
  const mergedGoal = mergeReadingGoals(local.readingGoal, remote.readingGoal);
  const hasActivity =
    Array.isArray(local.readingActivity) || Array.isArray(remote.readingActivity);
  const mergedReadingActivity = hasActivity
    ? mergeReadingActivity(local.readingActivity, remote.readingActivity)
    : undefined;

  const conflictMap = new Map<string, SyncConflictRecord>();
  [...(local.conflicts || []), ...(remote.conflicts || []), ...newConflicts].forEach((c) =>
    conflictMap.set(c.id, c)
  );

  const localPayloadMs = toTimestampMs(local.updatedAt);
  const remotePayloadMs = toTimestampMs(remote.updatedAt);

  return {
    ...(remote as unknown as Record<string, unknown>),
    ...(local as unknown as Record<string, unknown>),
    version: CURRENT_SYNC_PAYLOAD_VERSION,
    updatedAt: new Date(Math.max(Date.now(), localPayloadMs, remotePayloadMs)).toISOString(),
    deviceId: local.deviceId,
    books: finalBooks,
    shelves: mergedShelves,
    vocabWords: mergedVocab,
    readingGoal: mergedGoal,
    ...(mergedReadingActivity !== undefined ? { readingActivity: mergedReadingActivity } : {}),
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
      version: CURRENT_SYNC_PAYLOAD_VERSION,
      updatedAt: inMemoryLocal?.updatedAt || new Date(0).toISOString(),
      deviceId: inMemoryLocal?.deviceId || incomingMerged.deviceId || 'local',
      books: currentStored.books,
      shelves: currentStored.shelves,
      vocabWords: currentStored.vocabWords,
      readingGoal: currentStored.readingGoal,
      readingActivity: getReadingActivityList(),
      theme: currentStored.theme,
      appLogoId: inMemoryLocal?.appLogoId,
    };
    const currentLocal = inMemoryLocal
      ? mergePustakData(storedPayload, {
          version: CURRENT_SYNC_PAYLOAD_VERSION,
          updatedAt: inMemoryLocal.updatedAt || storedPayload.updatedAt,
          deviceId: storedPayload.deviceId,
          books: inMemoryLocal.books ?? currentStored.books,
          shelves: inMemoryLocal.shelves ?? currentStored.shelves,
          vocabWords: inMemoryLocal.vocabWords ?? currentStored.vocabWords,
          readingGoal: inMemoryLocal.readingGoal ?? currentStored.readingGoal,
          readingActivity: inMemoryLocal.readingActivity ?? storedPayload.readingActivity,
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
  if (Array.isArray(finalMerged.readingActivity)) {
    const cleanActivity = sanitizeActivityList(finalMerged.readingActivity);
    await replaceAndPersistReadingActivity(cleanActivity);
  }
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
