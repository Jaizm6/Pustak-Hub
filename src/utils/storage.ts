import { Book, ReadingGoal, ThemeMode, Shelf, BookStatus, VocabWord } from '../types/book';
import { mergeBookSources } from './bookSources';
import { getLegacyNoteIdForBook, mergeBookNoteItems, migrateBooksNotesOnce } from './bookNotes';
import { mergeShelfListItems } from './curatedLists';
import {
  getBookCover,
  getBookText,
  isBookAssetsAvailable,
  setBookCover,
  setBookText,
} from './fileStore';
import * as libraryDb from './libraryDb';
import type { LibraryMetaFlags, LibraryStorageMetrics, LibraryStoreName } from './libraryDb';
import { logger } from './logger';

const STORAGE_KEYS = {
  BOOKS: 'pustak_books_v7',
  THEME: 'pustak_theme_v2',
  GOAL: 'pustak_goal_v2',
  SHELVES: 'pustak_shelves_v5',
  VOCAB: 'folio_vocab_v1',
  PRE_CHANGE_SNAPSHOT_FALLBACK: 'pustak_pre_change_snapshot_v1',
  ASSETS_MIGRATED: 'pustak_assets_migrated_v1',
  NOTES_MIGRATED: 'pustak_notes_migrated_v1',
  IDB_MIGRATED: 'pustak_idb_library_v1',
  BOOKS_LEGACY_BACKUP: 'pustak_books_v7_legacy_backup',
  SHELVES_LEGACY_BACKUP: 'pustak_shelves_v5_legacy_backup',
  VOCAB_LEGACY_BACKUP: 'folio_vocab_v1_legacy_backup',
  LEGACY_BACKUP_AT: 'pustak_idb_legacy_backup_at_v1',
};

const LEGACY_BACKUP_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const IDB_WRITE_DEBOUNCE_MS = 200;
const IDB_WRITE_MAX_AGE_MS = 300;
const LIBRARY_BROADCAST_CHANNEL = 'pustak_library_sync_v1';

export function isDataCoverUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.trim().toLowerCase().startsWith('data:');
}

export function isHttpsCoverUrl(url?: string | null): boolean {
  return typeof url === 'string' && /^https:\/\//i.test(url.trim());
}

export function stripHeavyAssetsForSync(book: Book): Book {
  const { fileContent: _fc, ...rest } = book;
  return {
    ...rest,
    coverUrl: isHttpsCoverUrl(book.coverUrl) ? book.coverUrl!.trim() : null,
  };
}

export function preserveLocalBookAssets(existingBooks: Book[], incomingBooks: Book[]): Book[] {
  const existingById = new Map<string, Book>();
  for (const b of existingBooks) {
    if (b && b.id) existingById.set(b.id, b);
  }
  return incomingBooks.map((incoming) => {
    if (!incoming || !incoming.id || incoming.purgedAt) return incoming;
    const prev = existingById.get(incoming.id);
    if (!prev) return incoming;
    const keepLocalCover = !incoming.hasLocalCover && !incoming.coverUrl && Boolean(prev.hasLocalCover);
    const keepLocalText = !incoming.hasLocalText && !incoming.fileContent && Boolean(prev.hasLocalText);
    const keepInlineCover = !incoming.coverUrl && !incoming.hasLocalCover && Boolean(prev.coverUrl) && !keepLocalCover;
    if (!keepLocalCover && !keepLocalText && !keepInlineCover) return incoming;
    return {
      ...incoming,
      hasLocalCover: keepLocalCover ? true : incoming.hasLocalCover,
      hasLocalText: keepLocalText ? true : incoming.hasLocalText,
      coverUrl: keepInlineCover ? prev.coverUrl : incoming.coverUrl,
    };
  });
}

const LOCAL_SNAPSHOT_DB = 'pustak_local_snapshots_v1';
const LOCAL_SNAPSHOT_STORE = 'pre_change_snapshots';

let libraryWriteLock: Promise<void> = Promise.resolve();

export function withLibraryWriteLock<T>(task: () => Promise<T> | T): Promise<T> {
  const run = libraryWriteLock.then(() => task());
  libraryWriteLock = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

const storageErrorListeners = new Set<(message: string) => void>();

export function onStorageError(listener: (message: string) => void): () => void {
  storageErrorListeners.add(listener);
  return () => {
    storageErrorListeners.delete(listener);
  };
}

function notifyStorageError(message: string): void {
  console.error('[Pustak Storage]', message);
  storageErrorListeners.forEach((fn) => {
    try {
      fn(message);
    } catch {}
  });
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent === 'function'
  ) {
    window.dispatchEvent(new CustomEvent('pustak-storage-error', { detail: { message } }));
  }
}

export interface SaveListOptions {
  replaceAll?: boolean;
  reason?: string;
}

export interface PreChangeSafetySnapshot {
  reason: string;
  savedAt: number;
  booksRaw: string | null;
  shelvesRaw: string | null;
  vocabRaw: string | null;
  goalRaw: string | null;
  themeRaw: string | null;
}

export interface LocalLibrarySnapshot {
  books: Book[];
  shelves: Shelf[];
  vocabWords: VocabWord[];
  readingGoal: ReadingGoal;
  theme: ThemeMode;
}

type LifecycleItem = {
  id: string;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
  addedAt?: number;
  createdAt?: number;
};

function toTimestampMs(value?: number | string | null): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function getMaxLifecycleTs(item: Omit<LifecycleItem, 'id'>): number {
  const maxLifecycle = Math.max(
    toTimestampMs(item.updatedAt),
    toTimestampMs(item.deletedAt),
    toTimestampMs(item.purgedAt)
  );
  if (maxLifecycle > 0) return maxLifecycle;
  return toTimestampMs(item.addedAt) || toTimestampMs(item.createdAt) || 0;
}

function mergeListsByNewerId<T extends LifecycleItem>(stored: T[], incoming: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of stored) {
    if (item && typeof item.id === 'string' && item.id) {
      map.set(item.id, item);
    }
  }
  for (const item of incoming) {
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    if (existing === item) {
      continue;
    }
    const existingPurged = toTimestampMs(existing.purgedAt);
    const incomingPurged = toTimestampMs(item.purgedAt);
    if (existingPurged > 0 || incomingPurged > 0) {
      const purgedAt = Math.max(existingPurged, incomingPurged);
      const winner = incomingPurged >= existingPurged ? item : existing;
      const deletedAt = toTimestampMs(winner.deletedAt) || purgedAt;
      const updatedAt = Math.max(getMaxLifecycleTs(existing), getMaxLifecycleTs(item), purgedAt);
      const hasNestedItems = 'items' in existing || 'items' in item;
      map.set(item.id, {
        ...winner,
        ...(hasNestedItems ? { items: undefined } : {}),
        deletedAt,
        purgedAt,
        updatedAt,
      });
      continue;
    }
    const existingTs = getMaxLifecycleTs(existing);
    const incomingTs = getMaxLifecycleTs(item);
    const winner = incomingTs >= existingTs ? item : existing;
    const existingItems = (existing as unknown as Shelf).items;
    const incomingItems = (item as unknown as Shelf).items;
    if (Array.isArray(existingItems) || Array.isArray(incomingItems)) {
      const mergedItems = mergeShelfListItems(existingItems, incomingItems);
      map.set(item.id, {
        ...winner,
        ...(mergedItems !== undefined ? { items: mergedItems } : {}),
      });
    } else if (incomingTs >= existingTs) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function verifyListReadBack(raw: string | null, expectedIds: string[], expectedLength: number): boolean {
  if (raw === null || raw.length !== expectedLength) return false;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== expectedIds.length) return false;
    const readIds = new Set<string>(parsed.map((item: { id?: unknown }) => String(item?.id ?? '')));
    if (readIds.size !== expectedIds.length) return false;
    return expectedIds.every((id) => readIds.has(id));
  } catch {
    return false;
  }
}

function readStoredArrayUnlocked<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function restoreRawUnlocked(key: string, previousRaw: string | null): void {
  try {
    if (previousRaw !== null) {
      localStorage.setItem(key, previousRaw);
    } else {
      localStorage.removeItem(key);
    }
  } catch {}
}

function isStorageQuotaError(err: unknown): boolean {
  if (!err) return false;
  if (
    typeof DOMException !== 'undefined' &&
    err instanceof DOMException &&
    (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014)
  ) {
    return true;
  }
  if (err instanceof Error) {
    if (err.name === 'QuotaExceededError') return true;
    if (/quota\s*exceeded|storage\s*full|ns_error_dom_quota_reached/i.test(err.message)) {
      return true;
    }
  }
  return false;
}

function formatWriteError(label: string, err: unknown): string {
  if (isStorageQuotaError(err)) {
    return `Storage quota exceeded while saving ${label}. Your in-memory library is intact.`;
  }
  return `Failed to save ${label}. Your in-memory library is intact.`;
}

type PersistedEntry<T extends LifecycleItem> = {
  item: T;
  lifecycleKey: string;
  serialized: string | null;
};

interface PendingStoreWrite<T extends LifecycleItem> {
  label: string;
  replaceAll: boolean;
  reason?: string;
  resolvers: Array<{ resolve: (items: T[]) => void; reject: (err: unknown) => void }>;
}

let libraryBackend: 'localStorage' | 'indexeddb' = 'localStorage';
let libraryBooted = false;
let libraryBootPromise: Promise<{ backend: 'localStorage' | 'indexeddb' }> | null = null;
let idbLibraryLoadFailure: { failed: boolean; error?: string } = { failed: false };

export function getIdbLibraryLoadFailure(): { failed: boolean; error?: string } {
  return { ...idbLibraryLoadFailure };
}

export function clearIdbLibraryLoadFailure(): void {
  idbLibraryLoadFailure = { failed: false };
}

const libraryCache: {
  books: Book[] | null;
  shelves: Shelf[] | null;
  vocab: VocabWord[] | null;
} = {
  books: null,
  shelves: null,
  vocab: null,
};

const persistedSnapshots: {
  books: Map<string, PersistedEntry<Book>>;
  shelves: Map<string, PersistedEntry<Shelf>>;
  vocab: Map<string, PersistedEntry<VocabWord>>;
} = {
  books: new Map(),
  shelves: new Map(),
  vocab: new Map(),
};

const pendingStoreWrites: Partial<Record<LibraryStoreName, PendingStoreWrite<any>>> = {};
let flushDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingBatchStartedAt: number | null = null;
let lastKnownStoragePersisted: boolean | null = null;
let lifecycleListenersInstalled = false;
let broadcastChannel: BroadcastChannel | null = null;
const instanceTabId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const externalUpdateListeners = new Set<(store: LibraryStoreName) => void>();

export function onLibraryExternalUpdate(listener: (store: LibraryStoreName) => void): () => void {
  externalUpdateListeners.add(listener);
  return () => {
    externalUpdateListeners.delete(listener);
  };
}

function notifyExternalUpdate(store: LibraryStoreName): void {
  externalUpdateListeners.forEach((fn) => {
    try {
      fn(store);
    } catch {}
  });
}

export function getLibraryBackend(): 'localStorage' | 'indexeddb' {
  return libraryBackend;
}

function getLifecycleKey(item: LifecycleItem): string {
  return `${toTimestampMs(item.updatedAt)}:${toTimestampMs(item.deletedAt)}:${toTimestampMs(item.purgedAt)}`;
}

function makePersistedEntry<T extends LifecycleItem>(
  item: T,
  precomputedSerialized: string | null = null
): PersistedEntry<T> {
  return {
    item,
    lifecycleKey: getLifecycleKey(item),
    serialized: precomputedSerialized,
  };
}

function hydratePersistedMap<T extends LifecycleItem>(
  map: Map<string, PersistedEntry<T>>,
  items: T[]
): void {
  map.clear();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item && typeof item.id === 'string' && item.id) {
      // Lazy serialization: avoids JSON.stringify of thousands of records on cold start
      map.set(item.id, makePersistedEntry(item, null));
    }
  }
}

function computeRecordDiff<T extends LifecycleItem>(
  persistedMap: Map<string, PersistedEntry<T>>,
  nextList: T[],
  replaceAll: boolean
): { changedRecords: T[]; removedIds: string[]; serializedById: Map<string, string> } {
  const changedRecords: T[] = [];
  const serializedById = new Map<string, string>();
  const nextIds = replaceAll ? new Set<string>() : null;

  for (let i = 0; i < nextList.length; i += 1) {
    const item = nextList[i];
    if (!item || typeof item.id !== 'string' || !item.id) continue;
    if (nextIds) nextIds.add(item.id);
    const prev = persistedMap.get(item.id);
    if (prev && prev.item === item) {
      const lifecycleKey = getLifecycleKey(item);
      if (prev.lifecycleKey === lifecycleKey) {
        continue;
      }
    }
    const lifecycleKey = getLifecycleKey(item);
    const serialized = JSON.stringify(item);
    if (!prev || prev.lifecycleKey !== lifecycleKey) {
      changedRecords.push(item);
      serializedById.set(item.id, serialized);
      continue;
    }
    if (prev.serialized === null) {
      prev.serialized = JSON.stringify(prev.item);
    }
    if (prev.serialized !== serialized) {
      changedRecords.push(item);
      serializedById.set(item.id, serialized);
    } else {
      // Update reference so future saves hit the O(1) short-circuit
      prev.item = item;
    }
  }
  const removedIds: string[] = [];
  if (nextIds) {
    for (const id of persistedMap.keys()) {
      if (!nextIds.has(id)) {
        removedIds.push(id);
      }
    }
  }
  return { changedRecords, removedIds, serializedById };
}

function broadcastStoreChanges<T extends LifecycleItem>(
  store: LibraryStoreName,
  records: T[],
  removedIds: string[]
): void {
  if (!broadcastChannel || (records.length === 0 && removedIds.length === 0)) return;
  try {
    broadcastChannel.postMessage({
      type: 'records-updated',
      tabId: instanceTabId,
      store,
      records,
      removedIds,
    });
  } catch {}
}

function initBroadcastChannel(): void {
  if (broadcastChannel || typeof BroadcastChannel === 'undefined') return;
  try {
    broadcastChannel = new BroadcastChannel(LIBRARY_BROADCAST_CHANNEL);
    broadcastChannel.onmessage = (event: MessageEvent) => {
      const data = event?.data as
        | {
            type?: string;
            tabId?: string;
            store?: LibraryStoreName;
            records?: LifecycleItem[];
            removedIds?: string[];
          }
        | undefined;
      if (!data || data.type !== 'records-updated' || data.tabId === instanceTabId || !data.store) {
        return;
      }
      const store = data.store;
      const incoming = Array.isArray(data.records) ? data.records : [];
      const removedIds = Array.isArray(data.removedIds) ? data.removedIds : [];
      if (incoming.length === 0 && removedIds.length === 0) return;

      const currentList = (libraryCache[store] || []) as LifecycleItem[];
      const removedSet = new Set(removedIds);
      const filteredCurrent =
        removedSet.size > 0 ? currentList.filter((item) => !removedSet.has(item.id)) : currentList;
      const merged = mergeListsByNewerId(filteredCurrent, incoming);
      (libraryCache as Record<LibraryStoreName, any>)[store] = merged;
      const snapMap = persistedSnapshots[store] as Map<string, PersistedEntry<LifecycleItem>>;
      for (const id of removedIds) {
        snapMap.delete(id);
      }
      const mergedById = new Map(merged.map((m) => [m.id, m]));
      for (const rec of incoming) {
        const winner = mergedById.get(rec.id);
        if (winner) {
          snapMap.set(winner.id, makePersistedEntry(winner));
        }
      }
      notifyExternalUpdate(store);
    };
  } catch {
    broadcastChannel = null;
  }
}

const handleVisibilityChangeFlush = () => {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    void flushPendingLibraryWrites().catch(() => {});
  }
};

const handlePageHideFlush = () => {
  void flushPendingLibraryWrites().catch(() => {});
};

function installLifecycleFlushListeners(): void {
  if (lifecycleListenersInstalled) return;
  lifecycleListenersInstalled = true;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityChangeFlush);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', handlePageHideFlush);
  }
}

async function flushStoreToIdbUnlocked<T extends LifecycleItem>(
  store: LibraryStoreName,
  label: string,
  options?: SaveListOptions,
  skipSnapshot = false
): Promise<T[]> {
  const snapMap = persistedSnapshots[store] as unknown as Map<string, PersistedEntry<T>>;
  let targetList = ((libraryCache[store] as unknown as T[] | null) ?? []).slice();

  if (options?.replaceAll && !skipSnapshot) {
    await createPreChangeSafetySnapshotUnlocked(options.reason || `replace_${label}`);
  }

  let { changedRecords, removedIds, serializedById } = computeRecordDiff(
    snapMap,
    targetList,
    Boolean(options?.replaceAll)
  );
  if (changedRecords.length === 0 && removedIds.length === 0) {
    return targetList;
  }

  // Merge against live IndexedDB records for non-replaceAll writes so stale writes never overwrite newer records
  if (!options?.replaceAll && changedRecords.length > 0) {
    const liveMap = await libraryDb.idbGetRecordsByIds<T>(
      store,
      changedRecords.map((r) => r.id)
    );
    const liveExisting: T[] = [];
    for (const rec of changedRecords) {
      const live = liveMap.get(rec.id);
      if (live) liveExisting.push(live);
    }
    if (liveExisting.length > 0) {
      const resolved = mergeListsByNewerId(liveExisting, changedRecords);
      const resolvedById = new Map(resolved.map((r) => [r.id, r]));
      targetList = targetList.map((item) => resolvedById.get(item.id) ?? item);
      (libraryCache as Record<LibraryStoreName, any>)[store] = targetList;
      changedRecords = resolved.filter((rec) => {
        const live = liveMap.get(rec.id);
        const recJson = serializedById.get(rec.id) ?? JSON.stringify(rec);
        serializedById.set(rec.id, recJson);
        return !live || JSON.stringify(live) !== recJson;
      });
    }
  }

  if (changedRecords.length === 0 && removedIds.length === 0) {
    return targetList;
  }

  const writeAndVerify = async (): Promise<boolean> => {
    await libraryDb.idbWriteRecords(store, changedRecords, removedIds);
    const writtenIds = changedRecords.map((r) => r.id);
    const readBackMap = await libraryDb.idbGetRecordsByIds<T>(store, writtenIds);
    for (const rec of changedRecords) {
      const readBack = readBackMap.get(rec.id);
      const recJson = serializedById.get(rec.id) ?? JSON.stringify(rec);
      if (!readBack || JSON.stringify(readBack).length !== recJson.length) {
        return false;
      }
    }
    if (removedIds.length > 0) {
      const deletedMap = await libraryDb.idbGetRecordsByIds<T>(store, removedIds);
      for (const id of removedIds) {
        if (deletedMap.get(id) !== undefined) return false;
      }
    }
    return true;
  };

  const writeStart = Date.now();
  try {
    let verified = false;
    let firstAttemptErr: unknown = null;
    try {
      verified = await writeAndVerify();
    } catch (err) {
      firstAttemptErr = err;
      verified = false;
    }
    if (!verified && !isStorageQuotaError(firstAttemptErr)) {
      logger.warn('storage', 'STORAGE_WRITE_RETRY', `Retrying failed ${label} write once`, {
        backend: 'indexeddb',
        count: changedRecords.length,
      });
      try {
        verified = await writeAndVerify();
        if (verified) {
          logger.info('storage', 'STORAGE_WRITE_RETRY_OK', `Recovered ${label} write on retry`, {
            backend: 'indexeddb',
            count: changedRecords.length,
          });
        }
      } catch (retryErr) {
        firstAttemptErr = retryErr;
        verified = false;
      }
    }
    if (!verified) {
      if (firstAttemptErr) throw firstAttemptErr;
      const msg = `Could not verify saved ${label}. Your in-memory library is intact.`;
      logger.error('storage', 'STORAGE_WRITE_VERIFY_FAIL', msg, {
        backend: 'indexeddb',
        count: changedRecords.length,
      });
      notifyStorageError(msg);
      throw new Error(msg);
    }

    for (const rec of changedRecords) {
      snapMap.set(rec.id, makePersistedEntry(rec, serializedById.get(rec.id) ?? null));
    }
    for (const id of removedIds) {
      snapMap.delete(id);
    }
    broadcastStoreChanges(store, changedRecords, removedIds);
    logger.info('storage', 'STORAGE_WRITE_OK', `Saved ${label} (${changedRecords.length} updated, ${removedIds.length} removed)`, {
      backend: 'indexeddb',
      count: changedRecords.length,
      durationMs: Math.max(0, Date.now() - writeStart),
    });
    return targetList;
  } catch (err) {
    if (!(err instanceof Error && err.message.startsWith('Could not verify saved'))) {
      const quota = isStorageQuotaError(err);
      logger.error(
        'storage',
        quota ? 'IDB_QUOTA_EXCEEDED' : 'STORAGE_WRITE_FAIL',
        err instanceof Error ? err.message : `Failed to save ${label}`,
        {
          backend: 'indexeddb',
          count: changedRecords.length,
        }
      );
      notifyStorageError(formatWriteError(label, err));
    }
    throw err;
  }
}

export function flushPendingLibraryWrites(): Promise<void> {
  if (flushDebounceTimer !== null) {
    clearTimeout(flushDebounceTimer);
    flushDebounceTimer = null;
  }
  pendingBatchStartedAt = null;
  const stores = Object.keys(pendingStoreWrites) as LibraryStoreName[];
  if (stores.length === 0) {
    return Promise.resolve();
  }

  const batch = stores.map((store) => {
    const entry = pendingStoreWrites[store]!;
    delete pendingStoreWrites[store];
    return { store, entry };
  });

  return withLibraryWriteLock(async () => {
    let firstError: unknown = null;
    for (const { store, entry } of batch) {
      try {
        const result = await flushStoreToIdbUnlocked(
          store,
          entry.label,
          { replaceAll: entry.replaceAll, reason: entry.reason }
        );
        entry.resolvers.forEach((r) => r.resolve(result));
      } catch (err) {
        if (!firstError) firstError = err;
        entry.resolvers.forEach((r) => r.reject(err));
      }
    }
    if (firstError) throw firstError;
  });
}

function enqueueIdbStoreSave<T extends LifecycleItem>(
  store: LibraryStoreName,
  incoming: T[],
  label: string,
  options?: SaveListOptions,
  alreadyNormalized = false
): Promise<T[]> {
  const currentCache = (libraryCache[store] as unknown as T[] | null) ?? [];
  const normalizedIncoming = alreadyNormalized
    ? incoming
    : store === 'books'
      ? (dedupeBooksById(incoming as unknown as Book[]) as unknown as T[])
      : mergeListsByNewerId([], incoming);
  const protectedIncoming =
    store === 'books' && options?.replaceAll && options.reason !== 'book_assets_migration'
      ? (preserveLocalBookAssets(
          currentCache as unknown as Book[],
          normalizedIncoming as unknown as Book[]
        ) as unknown as T[])
      : normalizedIncoming;
  const nextList = options?.replaceAll
    ? protectedIncoming
    : mergeListsByNewerId(currentCache, protectedIncoming);

  (libraryCache as Record<LibraryStoreName, any>)[store] = nextList;

  if (options?.replaceAll) {
    const existingPending = pendingStoreWrites[store];
    if (existingPending) {
      delete pendingStoreWrites[store];
    }
    return withLibraryWriteLock(async () => {
      try {
        const saved = await flushStoreToIdbUnlocked<T>(store, label, options);
        existingPending?.resolvers.forEach((r) => r.resolve(saved));
        return saved;
      } catch (err) {
        existingPending?.resolvers.forEach((r) => r.reject(err));
        throw err;
      }
    });
  }

  return new Promise<T[]>((resolve, reject) => {
    const existing = pendingStoreWrites[store];
    if (existing) {
      existing.resolvers.push({ resolve, reject });
    } else {
      pendingStoreWrites[store] = {
        label,
        replaceAll: false,
        reason: options?.reason,
        resolvers: [{ resolve, reject }],
      };
    }

    const now = Date.now();
    if (pendingBatchStartedAt === null) {
      pendingBatchStartedAt = now;
    }

    if (now - pendingBatchStartedAt >= IDB_WRITE_MAX_AGE_MS) {
      void flushPendingLibraryWrites().catch(() => {});
    } else if (flushDebounceTimer === null) {
      flushDebounceTimer = setTimeout(() => {
        flushDebounceTimer = null;
        void flushPendingLibraryWrites().catch(() => {});
      }, IDB_WRITE_DEBOUNCE_MS);
    }
  });
}

function renameLegacyLocalStorageKey(oldKey: string, backupKey: string): void {
  const raw = localStorage.getItem(oldKey);
  if (raw === null) return;
  try {
    localStorage.setItem(backupKey, raw);
    if (localStorage.getItem(backupKey) === raw) {
      localStorage.removeItem(oldKey);
    }
  } catch (err) {
    console.warn(`[Pustak Storage] Could not rename ${oldKey} to ${backupKey}; keeping original intact:`, err);
  }
}

export interface LibraryIdbMigrationResult {
  status: 'already_migrated' | 'idb_unavailable' | 'migrated' | 'failed';
  counts: { books: number; shelves: number; vocab: number };
  error?: string;
}

export async function migrateLibraryToIndexedDBOnce(
  onProgress?: (processed: number, total: number) => void
): Promise<LibraryIdbMigrationResult> {
  if (typeof localStorage === 'undefined') {
    return { status: 'idb_unavailable', counts: { books: 0, shelves: 0, vocab: 0 } };
  }
  if (localStorage.getItem(STORAGE_KEYS.IDB_MIGRATED) === '1') {
    return { status: 'already_migrated', counts: { books: 0, shelves: 0, vocab: 0 } };
  }
  if (!libraryDb.isLibraryIdbAvailable()) {
    return { status: 'idb_unavailable', counts: { books: 0, shelves: 0, vocab: 0 } };
  }

  return withLibraryWriteLock(async () => {
    if (localStorage.getItem(STORAGE_KEYS.IDB_MIGRATED) === '1') {
      return { status: 'already_migrated', counts: { books: 0, shelves: 0, vocab: 0 } };
    }

    const parseRawArray = <T extends LifecycleItem>(key: string, label: string): T[] => {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error(`Stored ${label} payload is not an array`);
      }
      return parsed as T[];
    };

    try {
      const hasAnyLegacyKey =
        localStorage.getItem(STORAGE_KEYS.BOOKS) !== null ||
        localStorage.getItem(STORAGE_KEYS.SHELVES) !== null ||
        localStorage.getItem(STORAGE_KEYS.VOCAB) !== null;

      if (!hasAnyLegacyKey) {
        const [existingIdbBooks, existingIdbShelves, existingIdbVocab] = await Promise.all([
          libraryDb.idbGetAllRecords<Book>('books'),
          libraryDb.idbGetAllRecords<Shelf>('shelves'),
          libraryDb.idbGetAllRecords<VocabWord>('vocab'),
        ]);
        if (existingIdbBooks.length + existingIdbShelves.length + existingIdbVocab.length > 0) {
          const dedupedExistingBooks = dedupeBooksById(existingIdbBooks);
          localStorage.setItem(STORAGE_KEYS.IDB_MIGRATED, '1');
          libraryCache.books = dedupedExistingBooks;
          libraryCache.shelves = existingIdbShelves;
          libraryCache.vocab = existingIdbVocab;
          hydratePersistedMap(persistedSnapshots.books, dedupedExistingBooks);
          hydratePersistedMap(persistedSnapshots.shelves, existingIdbShelves);
          hydratePersistedMap(persistedSnapshots.vocab, existingIdbVocab);
          libraryBackend = 'indexeddb';
          return {
            status: 'migrated',
            counts: {
              books: dedupedExistingBooks.length,
              shelves: existingIdbShelves.length,
              vocab: existingIdbVocab.length,
            },
          };
        }
      }

      const rawBooks = dedupeBooksById(parseRawArray<Book>(STORAGE_KEYS.BOOKS, 'books'));
      const rawShelves = mergeListsByNewerId([], parseRawArray<Shelf>(STORAGE_KEYS.SHELVES, 'shelves'));
      const rawVocab = mergeListsByNewerId([], parseRawArray<VocabWord>(STORAGE_KEYS.VOCAB, 'vocab'));

      const totalRecords = rawBooks.length + rawShelves.length + rawVocab.length;
      onProgress?.(0, totalRecords);

      const migStart = Date.now();
      await createPreChangeSafetySnapshotUnlocked('idb_library_migration');

      const CHUNK_SIZE = 50;
      let processed = 0;

      const copyAndVerifyStore = async <T extends LifecycleItem>(
        storeName: LibraryStoreName,
        records: T[]
      ): Promise<void> => {
        await libraryDb.idbClearAndPutAll(storeName, []);
        for (let i = 0; i < records.length; i += CHUNK_SIZE) {
          const chunk = records.slice(i, i + CHUNK_SIZE);
          await libraryDb.idbWriteRecords(storeName, chunk);
          const readBackMap = await libraryDb.idbGetRecordsByIds<T>(
            storeName,
            chunk.map((r) => r.id)
          );
          for (const rec of chunk) {
            const readBack = readBackMap.get(rec.id);
            if (!readBack || JSON.stringify(readBack).length !== JSON.stringify(rec).length) {
              throw new Error(`IndexedDB migration read-back failed for ${storeName}:${rec.id}`);
            }
          }
          processed += chunk.length;
          onProgress?.(processed, totalRecords);
          if (i + CHUNK_SIZE < records.length) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          }
        }

        const allInIdb = await libraryDb.idbGetAllRecords<T>(storeName);
        const expectedIds = new Set(records.map((r) => r.id));
        const actualIds = new Set(allInIdb.map((r) => r.id));
        if (
          allInIdb.length !== records.length ||
          actualIds.size !== expectedIds.size ||
          !Array.from(expectedIds).every((id) => actualIds.has(id))
        ) {
          throw new Error(`IndexedDB migration count/id verification failed for ${storeName}`);
        }
      };

      await copyAndVerifyStore('books', rawBooks);
      await copyAndVerifyStore('shelves', rawShelves);
      await copyAndVerifyStore('vocab', rawVocab);

      const now = Date.now();
      let storagePersisted: boolean | undefined;
      if (
        typeof navigator !== 'undefined' &&
        navigator.storage &&
        typeof navigator.storage.persist === 'function'
      ) {
        try {
          storagePersisted = await navigator.storage.persist();
          lastKnownStoragePersisted = storagePersisted;
          logger.info(
            'storage',
            'STORAGE_PERSIST_RESULT',
            `Persistent storage ${storagePersisted ? 'granted' : 'not granted'}`,
            { persisted: storagePersisted }
          );
        } catch {}
      }

      const flags: LibraryMetaFlags = {
        key: 'flags',
        migratedAt: now,
        legacyBackupRenamedAt: now,
        lastSuccessfulIdbRunAt: now,
        ...(typeof storagePersisted === 'boolean' ? { storagePersisted } : {}),
      };
      await libraryDb.idbSetMeta(flags);

      localStorage.setItem(STORAGE_KEYS.IDB_MIGRATED, '1');
      renameLegacyLocalStorageKey(STORAGE_KEYS.BOOKS, STORAGE_KEYS.BOOKS_LEGACY_BACKUP);
      renameLegacyLocalStorageKey(STORAGE_KEYS.SHELVES, STORAGE_KEYS.SHELVES_LEGACY_BACKUP);
      renameLegacyLocalStorageKey(STORAGE_KEYS.VOCAB, STORAGE_KEYS.VOCAB_LEGACY_BACKUP);
      localStorage.setItem(STORAGE_KEYS.LEGACY_BACKUP_AT, String(now));

      libraryCache.books = rawBooks;
      libraryCache.shelves = rawShelves;
      libraryCache.vocab = rawVocab;
      hydratePersistedMap(persistedSnapshots.books, rawBooks);
      hydratePersistedMap(persistedSnapshots.shelves, rawShelves);
      hydratePersistedMap(persistedSnapshots.vocab, rawVocab);
      libraryBackend = 'indexeddb';

      logger.info('migration', 'MIGRATION_OK', `IndexedDB library migration succeeded (${rawBooks.length} books)`, {
        booksCount: rawBooks.length,
        shelvesCount: rawShelves.length,
        vocabCount: rawVocab.length,
        durationMs: Math.max(0, Date.now() - migStart),
      });

      return {
        status: 'migrated',
        counts: { books: rawBooks.length, shelves: rawShelves.length, vocab: rawVocab.length },
      };
    } catch (err) {
      console.warn('[Pustak Storage] IndexedDB library migration aborted; keeping localStorage:', err);
      libraryBackend = 'localStorage';
      const quota = isStorageQuotaError(err);
      logger.error(
        'migration',
        quota ? 'IDB_QUOTA_EXCEEDED' : 'MIGRATION_FAIL',
        err instanceof Error ? err.message : 'IndexedDB migration failed',
        { backend: 'localStorage' }
      );
      return {
        status: 'failed',
        counts: { books: 0, shelves: 0, vocab: 0 },
        error: err instanceof Error ? err.message : 'IndexedDB migration failed',
      };
    }
  });
}

async function cleanupExpiredLegacyBackupsIfSafe(): Promise<void> {
  if (libraryBackend !== 'indexeddb' || typeof localStorage === 'undefined') return;
  if (localStorage.getItem(STORAGE_KEYS.IDB_MIGRATED) !== '1') return;

  try {
    const flags = await libraryDb.idbGetMeta<LibraryMetaFlags>('flags');
    const renamedAt =
      flags?.legacyBackupRenamedAt ||
      Number(localStorage.getItem(STORAGE_KEYS.LEGACY_BACKUP_AT) || '0');
    const previousSuccessfulRunAt = flags?.lastSuccessfulIdbRunAt || 0;
    const now = Date.now();

    if (
      renamedAt > 0 &&
      previousSuccessfulRunAt > renamedAt &&
      now - renamedAt >= LEGACY_BACKUP_RETENTION_MS
    ) {
      localStorage.removeItem(STORAGE_KEYS.BOOKS_LEGACY_BACKUP);
      localStorage.removeItem(STORAGE_KEYS.SHELVES_LEGACY_BACKUP);
      localStorage.removeItem(STORAGE_KEYS.VOCAB_LEGACY_BACKUP);
      await libraryDb.idbSetMeta<LibraryMetaFlags>({
        ...(flags || { key: 'flags' }),
        key: 'flags',
        lastSuccessfulIdbRunAt: now,
        legacyBackupsCleanedAt: now,
      });
      return;
    }

    await libraryDb.idbSetMeta<LibraryMetaFlags>({
      ...(flags || { key: 'flags' }),
      key: 'flags',
      lastSuccessfulIdbRunAt: now,
    });
  } catch {}
}

export async function initializeLibraryStorage(
  onProgress?: (processed: number, total: number) => void
): Promise<{ backend: 'localStorage' | 'indexeddb' }> {
  if (libraryBooted) {
    return { backend: libraryBackend };
  }
  if (libraryBootPromise) {
    return libraryBootPromise;
  }

  libraryBootPromise = (async () => {
    installLifecycleFlushListeners();

    if (typeof localStorage === 'undefined' || !libraryDb.isLibraryIdbAvailable()) {
      libraryBackend = 'localStorage';
      libraryBooted = true;
      return { backend: libraryBackend };
    }

    if (localStorage.getItem(STORAGE_KEYS.IDB_MIGRATED) !== '1') {
      const migResult = await migrateLibraryToIndexedDBOnce(onProgress);
      if (migResult.status === 'migrated' || migResult.status === 'already_migrated') {
        initBroadcastChannel();
        libraryBooted = true;
        return { backend: 'indexeddb' as const };
      }
      libraryBackend = 'localStorage';
      libraryBooted = true;
      return { backend: 'localStorage' as const };
    }

    try {
      const [books, shelves, vocab] = await Promise.all([
        libraryDb.idbGetAllRecords<Book>('books'),
        libraryDb.idbGetAllRecords<Shelf>('shelves'),
        libraryDb.idbGetAllRecords<VocabWord>('vocab'),
      ]);
      const dedupedBooks = dedupeBooksById(books);
      libraryCache.books = dedupedBooks;
      libraryCache.shelves = shelves;
      libraryCache.vocab = vocab;
      hydratePersistedMap(persistedSnapshots.books, dedupedBooks);
      hydratePersistedMap(persistedSnapshots.shelves, shelves);
      hydratePersistedMap(persistedSnapshots.vocab, vocab);
      libraryBackend = 'indexeddb';
      initBroadcastChannel();
      await cleanupExpiredLegacyBackupsIfSafe();
      // Request persistent storage once on first launch after migration (and log result to Diagnostics)
      if (
        typeof navigator !== 'undefined' &&
        navigator.storage &&
        typeof navigator.storage.persist === 'function'
      ) {
        try {
          const flags = await libraryDb.idbGetMeta<LibraryMetaFlags>('flags');
          if (flags?.storagePersisted === undefined) {
            const persisted = await navigator.storage.persist();
            lastKnownStoragePersisted = persisted;
            await libraryDb.idbSetMeta<LibraryMetaFlags>({
              ...(flags || { key: 'flags' }),
              key: 'flags',
              storagePersisted: persisted,
            });
            logger.info(
              'storage',
              'STORAGE_PERSIST_RESULT',
              `Persistent storage ${persisted ? 'granted' : 'not granted'}`,
              { persisted }
            );
          } else {
            lastKnownStoragePersisted = flags.storagePersisted;
          }
        } catch {}
      }
      libraryBooted = true;
      return { backend: 'indexeddb' as const };
    } catch (err) {
      console.warn('[Pustak Storage] Failed loading library from IndexedDB; falling back to localStorage:', err);
      const errMsg = err instanceof Error ? err.message : 'IndexedDB load failed';
      idbLibraryLoadFailure = { failed: true, error: errMsg };
      logger.error('storage', 'IDB_LOAD_FAIL', errMsg, { backend: 'localStorage' });
      libraryBackend = 'localStorage';
      libraryBooted = true;
      return { backend: 'localStorage' as const };
    }
  })();

  try {
    return await libraryBootPromise;
  } finally {
    libraryBootPromise = null;
  }
}

export function getLibraryStorageMetricsSync(): LibraryStorageMetrics {
  const books = libraryBackend === 'indexeddb' ? (libraryCache.books || []) : readStoredArrayUnlocked<Book>(STORAGE_KEYS.BOOKS);
  const shelves = libraryBackend === 'indexeddb' ? (libraryCache.shelves || []) : readStoredArrayUnlocked<Shelf>(STORAGE_KEYS.SHELVES);
  const vocab = libraryBackend === 'indexeddb' ? (libraryCache.vocab || []) : readStoredArrayUnlocked<VocabWord>(STORAGE_KEYS.VOCAB);
  const measure = (val: unknown) => {
    const s = JSON.stringify(val);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length;
  };
  return {
    backend: libraryBackend,
    booksCount: books.length,
    shelvesCount: shelves.length,
    vocabCount: vocab.length,
    totalRecords: books.length + shelves.length + vocab.length,
    totalBytes: measure(books) + measure(shelves) + measure(vocab),
  };
}

export async function getLibraryStorageMetrics(): Promise<LibraryStorageMetrics> {
  if (libraryBackend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    try {
      return await libraryDb.idbMeasureLibraryStorage();
    } catch {}
  }
  return getLibraryStorageMetricsSync();
}

export async function getStoragePersistenceStatus(): Promise<boolean | null> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.persisted === 'function'
  ) {
    try {
      const persisted = await navigator.storage.persisted();
      lastKnownStoragePersisted = persisted;
      return persisted;
    } catch {}
  }
  if (lastKnownStoragePersisted !== null) {
    return lastKnownStoragePersisted;
  }
  if (libraryBackend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    try {
      const flags = await libraryDb.idbGetMeta<LibraryMetaFlags>('flags');
      if (typeof flags?.storagePersisted === 'boolean') {
        lastKnownStoragePersisted = flags.storagePersisted;
        return flags.storagePersisted;
      }
    } catch {}
  }
  return null;
}

export function resetLibraryStorageForTests(): void {
  if (flushDebounceTimer !== null) {
    clearTimeout(flushDebounceTimer);
    flushDebounceTimer = null;
  }
  pendingBatchStartedAt = null;
  lastKnownStoragePersisted = null;
  for (const key of Object.keys(pendingStoreWrites) as LibraryStoreName[]) {
    delete pendingStoreWrites[key];
  }
  libraryBackend = 'localStorage';
  libraryBooted = false;
  libraryBootPromise = null;
  idbLibraryLoadFailure = { failed: false };
  libraryCache.books = null;
  libraryCache.shelves = null;
  libraryCache.vocab = null;
  persistedSnapshots.books.clear();
  persistedSnapshots.shelves.clear();
  persistedSnapshots.vocab.clear();
  if (broadcastChannel) {
    try {
      broadcastChannel.close();
    } catch {}
    broadcastChannel = null;
  }
  if (lifecycleListenersInstalled) {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleVisibilityChangeFlush);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', handlePageHideFlush);
    }
    lifecycleListenersInstalled = false;
  }
}

const MAX_LOCAL_SNAPSHOTS = 3;

async function createPreChangeSafetySnapshotUnlocked(reason: string): Promise<PreChangeSafetySnapshot> {
  const snapshot: PreChangeSafetySnapshot = {
    reason,
    savedAt: Date.now(),
    booksRaw:
      libraryBackend === 'indexeddb'
        ? JSON.stringify(libraryCache.books || [])
        : localStorage.getItem(STORAGE_KEYS.BOOKS),
    shelvesRaw:
      libraryBackend === 'indexeddb'
        ? JSON.stringify(libraryCache.shelves || [])
        : localStorage.getItem(STORAGE_KEYS.SHELVES),
    vocabRaw:
      libraryBackend === 'indexeddb'
        ? JSON.stringify(libraryCache.vocab || [])
        : localStorage.getItem(STORAGE_KEYS.VOCAB),
    goalRaw: localStorage.getItem(STORAGE_KEYS.GOAL),
    themeRaw: localStorage.getItem(STORAGE_KEYS.THEME),
  };

  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(LOCAL_SNAPSHOT_DB, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(LOCAL_SNAPSHOT_STORE)) {
            d.createObjectStore(LOCAL_SNAPSHOT_STORE, { keyPath: 'slot' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Failed to open safety snapshot DB'));
      });
      const slot = `snap_${snapshot.savedAt}_${Math.random().toString(36).slice(2, 6)}`;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(LOCAL_SNAPSHOT_STORE, 'readwrite');
        const store = tx.objectStore(LOCAL_SNAPSHOT_STORE);
        store.put({ slot, ...snapshot });
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          const all = (allReq.result || []) as Array<{ slot: string; savedAt?: number }>;
          all.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
          for (const stale of all.slice(MAX_LOCAL_SNAPSHOTS)) {
            store.delete(stale.slot);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to write safety snapshot'));
        tx.onabort = () => reject(tx.error || new Error('Safety snapshot transaction aborted'));
      });
      db.close();
      return snapshot;
    } catch (err) {
      const msg = `Could not save pre-change safety snapshot before ${reason}. Operation cancelled.`;
      notifyStorageError(msg);
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  try {
    const existingRaw = localStorage.getItem(STORAGE_KEYS.PRE_CHANGE_SNAPSHOT_FALLBACK);
    const existing = existingRaw ? (JSON.parse(existingRaw) as PreChangeSafetySnapshot[]) : [];
    const list = Array.isArray(existing) ? [snapshot, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS) : [snapshot];
    localStorage.setItem(STORAGE_KEYS.PRE_CHANGE_SNAPSHOT_FALLBACK, JSON.stringify(list));
  } catch (err) {
    const msg = `Could not save pre-change safety snapshot before ${reason}. Operation cancelled.`;
    notifyStorageError(msg);
    throw err instanceof Error ? err : new Error(msg);
  }
  return snapshot;
}

export function createPreChangeSafetySnapshot(reason: string): Promise<PreChangeSafetySnapshot> {
  return withLibraryWriteLock(() => createPreChangeSafetySnapshotUnlocked(reason));
}

export interface SafetySnapshotSummary {
  reason: string;
  savedAt: number;
  booksCount: number;
  shelvesCount: number;
  vocabCount: number;
  snapshot: PreChangeSafetySnapshot;
}

function summarizeSafetySnapshot(snapshot: PreChangeSafetySnapshot): SafetySnapshotSummary {
  const safeLen = (raw: string | null): number => {
    if (!raw) return 0;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  };
  return {
    reason: snapshot.reason || 'snapshot',
    savedAt: snapshot.savedAt || 0,
    booksCount: safeLen(snapshot.booksRaw),
    shelvesCount: safeLen(snapshot.shelvesRaw),
    vocabCount: safeLen(snapshot.vocabRaw),
    snapshot,
  };
}

export async function getLatestSafetySnapshot(): Promise<SafetySnapshotSummary | null> {
  const candidates: PreChangeSafetySnapshot[] = [];

  if (typeof indexedDB !== 'undefined') {
    let db: IDBDatabase | null = null;
    try {
      db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(LOCAL_SNAPSHOT_DB, 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(LOCAL_SNAPSHOT_STORE)) {
            d.createObjectStore(LOCAL_SNAPSHOT_STORE, { keyPath: 'slot' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('Failed to open safety snapshot DB'));
      });
      const idbSnaps = await new Promise<PreChangeSafetySnapshot[]>((resolve, reject) => {
        const tx = db!.transaction(LOCAL_SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(LOCAL_SNAPSHOT_STORE).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('Failed to read safety snapshots'));
      });
      for (const s of idbSnaps) {
        if (s && typeof s.savedAt === 'number') candidates.push(s);
      }
    } catch {
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const existingRaw = localStorage.getItem(STORAGE_KEYS.PRE_CHANGE_SNAPSHOT_FALLBACK);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw);
        if (Array.isArray(parsed)) {
          for (const s of parsed) {
            if (s && typeof s.savedAt === 'number') candidates.push(s as PreChangeSafetySnapshot);
          }
        }
      }
    } catch {}
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return summarizeSafetySnapshot(candidates[0]);
}

export async function restoreFromLatestSafetySnapshot(): Promise<LocalLibrarySnapshot> {
  const latest = await getLatestSafetySnapshot();
  if (!latest) {
    const err = new Error('No safety snapshot available to restore.');
    logger.error('storage', 'SNAPSHOT_RESTORE_FAIL', err.message);
    throw err;
  }

  logger.warn('storage', 'SNAPSHOT_RESTORE_ATTEMPT', 'Attempting restore from latest safety snapshot', {
    ageMs: Math.max(0, Date.now() - latest.savedAt),
    booksCount: latest.booksCount,
  });

  try {
    const parseSnapArray = <T>(raw: string | null, fallback: T[]): T[] => {
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : fallback;
    };

    const snap = latest.snapshot;
    const restoredBooks = parseSnapArray<Book>(snap.booksRaw, []);
    const restoredShelves = parseSnapArray<Shelf>(snap.shelvesRaw, getDefaultShelves());
    const restoredVocab = parseSnapArray<VocabWord>(snap.vocabRaw, []);
    const restoredGoal: ReadingGoal = snap.goalRaw
      ? (JSON.parse(snap.goalRaw) as ReadingGoal)
      : loadReadingGoal();
    const restoredTheme: ThemeMode = (snap.themeRaw as ThemeMode) || loadTheme();

    const applied = await runLockedLibraryReplace('restore_safety_snapshot', () => ({
      books: restoredBooks,
      shelves: restoredShelves,
      vocabWords: restoredVocab,
      readingGoal: restoredGoal,
      theme: restoredTheme,
    }));

    clearIdbLibraryLoadFailure();
    logger.info(
      'storage',
      'SNAPSHOT_RESTORE_OK',
      `Restored safety snapshot (${applied.books.length} books)`,
      {
        booksCount: applied.books.length,
        shelvesCount: applied.shelves.length,
        vocabCount: applied.vocabWords.length,
      }
    );
    return applied;
  } catch (err) {
    const quota = isStorageQuotaError(err);
    logger.error(
      'storage',
      quota ? 'IDB_QUOTA_EXCEEDED' : 'SNAPSHOT_RESTORE_FAIL',
      err instanceof Error ? err.message : 'Safety snapshot restore failed'
    );
    throw err;
  }
}

async function saveVerifiedListUnlocked<T extends LifecycleItem>(
  key: string,
  incoming: T[],
  label: string,
  options?: SaveListOptions,
  skipSnapshot = false
): Promise<T[]> {
  const previousRaw = localStorage.getItem(key);
  const stored = readStoredArrayUnlocked<T>(key);
  if (options?.replaceAll && !skipSnapshot) {
    await createPreChangeSafetySnapshotUnlocked(options.reason || `replace_${label}`);
  }
  const normalizedIncoming = mergeListsByNewerId([], incoming);
  const protectedIncoming =
    key === STORAGE_KEYS.BOOKS && options?.replaceAll && options.reason !== 'book_assets_migration'
      ? (preserveLocalBookAssets(stored as unknown as Book[], normalizedIncoming as unknown as Book[]) as unknown as T[])
      : normalizedIncoming;
  const finalList = options?.replaceAll
    ? protectedIncoming
    : mergeListsByNewerId(stored, normalizedIncoming);
  const expectedIds = finalList.map((item) => item.id);
  const serialized = JSON.stringify(finalList);
  const writeStart = Date.now();

  try {
    localStorage.setItem(key, serialized);
    let verified = verifyListReadBack(localStorage.getItem(key), expectedIds, serialized.length);
    if (!verified) {
      logger.warn('storage', 'STORAGE_WRITE_RETRY', `Retrying failed ${label} write once`, {
        backend: 'localStorage',
        count: finalList.length,
      });
      localStorage.setItem(key, serialized);
      verified = verifyListReadBack(localStorage.getItem(key), expectedIds, serialized.length);
      if (verified) {
        logger.info('storage', 'STORAGE_WRITE_RETRY_OK', `Recovered ${label} write on retry`, {
          backend: 'localStorage',
          count: finalList.length,
        });
      }
    }
    if (!verified) {
      restoreRawUnlocked(key, previousRaw);
      const msg = `Could not verify saved ${label}. Previous data was kept.`;
      logger.error('storage', 'STORAGE_WRITE_VERIFY_FAIL', msg, {
        backend: 'localStorage',
        count: finalList.length,
      });
      notifyStorageError(msg);
      throw new Error(msg);
    }
    logger.info('storage', 'STORAGE_WRITE_OK', `Saved ${label} (${finalList.length} records)`, {
      backend: 'localStorage',
      count: finalList.length,
      durationMs: Math.max(0, Date.now() - writeStart),
    });
    return finalList;
  } catch (err) {
    restoreRawUnlocked(key, previousRaw);
    if (!(err instanceof Error && err.message.startsWith('Could not verify saved'))) {
      const quota = isStorageQuotaError(err);
      logger.error(
        'storage',
        quota ? 'IDB_QUOTA_EXCEEDED' : 'STORAGE_WRITE_FAIL',
        err instanceof Error ? err.message : `Failed to save ${label}`,
        { backend: 'localStorage', count: finalList.length }
      );
      notifyStorageError(formatWriteError(label, err));
    }
    throw err;
  }
}

function saveReadingGoalUnlocked(goal: ReadingGoal, options?: SaveListOptions): ReadingGoal {
  const previousRaw = localStorage.getItem(STORAGE_KEYS.GOAL);
  let finalGoal = goal;
  if (!options?.replaceAll && previousRaw) {
    try {
      const storedGoal = JSON.parse(previousRaw) as ReadingGoal;
      const storedTs = toTimestampMs(storedGoal?.updatedAt);
      const incomingTs = toTimestampMs(goal?.updatedAt);
      if (storedTs > incomingTs) {
        finalGoal = storedGoal;
      }
    } catch {}
  }
  const serialized = JSON.stringify(finalGoal);
  const verifyGoal = (raw: string | null): boolean => {
    if (!raw || raw.length !== serialized.length) return false;
    try {
      const parsed = JSON.parse(raw) as ReadingGoal;
      return (
        parsed.year === finalGoal.year &&
        parsed.targetBooks === finalGoal.targetBooks &&
        parsed.targetPages === finalGoal.targetPages
      );
    } catch {
      return false;
    }
  };
  try {
    localStorage.setItem(STORAGE_KEYS.GOAL, serialized);
    let verified = verifyGoal(localStorage.getItem(STORAGE_KEYS.GOAL));
    if (!verified) {
      localStorage.setItem(STORAGE_KEYS.GOAL, serialized);
      verified = verifyGoal(localStorage.getItem(STORAGE_KEYS.GOAL));
    }
    if (!verified) {
      restoreRawUnlocked(STORAGE_KEYS.GOAL, previousRaw);
      const msg = 'Could not verify saved reading goal. Previous data was kept.';
      notifyStorageError(msg);
      throw new Error(msg);
    }
    return finalGoal;
  } catch (err) {
    restoreRawUnlocked(STORAGE_KEYS.GOAL, previousRaw);
    if (!(err instanceof Error && err.message.startsWith('Could not verify saved'))) {
      notifyStorageError(formatWriteError('reading goal', err));
    }
    throw err;
  }
}

function saveThemeUnlocked(theme: ThemeMode): ThemeMode {
  const previousRaw = localStorage.getItem(STORAGE_KEYS.THEME);
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    let verified = localStorage.getItem(STORAGE_KEYS.THEME) === theme;
    if (!verified) {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
      verified = localStorage.getItem(STORAGE_KEYS.THEME) === theme;
    }
    if (!verified) {
      restoreRawUnlocked(STORAGE_KEYS.THEME, previousRaw);
      const msg = 'Could not verify saved theme setting. Previous data was kept.';
      notifyStorageError(msg);
      throw new Error(msg);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    return theme;
  } catch (err) {
    restoreRawUnlocked(STORAGE_KEYS.THEME, previousRaw);
    if (!(err instanceof Error && err.message.startsWith('Could not verify saved'))) {
      notifyStorageError(formatWriteError('theme setting', err));
    }
    throw err;
  }
}

export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function uid(): string {
  return generateUuidV4();
}

function hasEnglishWordsOrPatterns(str: string): boolean {
  if (!str) return false;
  const lower = str.toLowerCase();

  const dict = [
    'the', 'and', 'of', 'to', 'a', 'in', 'for', 'is', 'on', 'that', 'by', 'this',
    'with', 'from', 'or', 'an', 'be', 'your', 'how', 'life', 'mind', 'power', 'art',
    'way', 'think', 'rules', 'great', 'rich', 'money', 'win', 'good', 'time',
    'work', 'love', 'people', 'day', 'new', 'one', 'things', 'gain', 'disorder',
    'habits', 'deep', 'psychology', 'fast', 'slow', 'sapiens', 'zero', 'lean', 'start',
    'unscripted', 'sophie', 'world', 'nine', 'lies', 'about', 'bitcoin', 'crypto',
    'trading', 'marketing', 'essentialism', 'manager', 'nice', 'guy', 'cure',
    'imposter', 'playbook', 'procrastination', 'puzzle', 'reminiscences', 'stock',
    'operator', 'ethereum', 'almanack', 'naval', 'truth', 'machine', 'code',
    'obstacle', 'antifragile', 'idiots', '30', '5', '12', '100m', '4-hour'
  ];

  const words = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/);
  if (words.some((w) => dict.includes(w))) return true;

  const clean = lower.replace(/[^a-z]/g, '');
  if (clean.length < 3) return false;

  if (/(?:[bcdfghjklmnpqrstvwxyz]{4,})/i.test(clean)) return false;

  const vowels = clean.replace(/[^aeiouy]/g, '').length;
  const ratio = vowels / clean.length;
  return ratio >= 0.25 && ratio <= 0.68;
}

function shiftString(str: string, shift: number): string {
  return str
    .split('')
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code >= 97 && code <= 122) {
        return String.fromCharCode(((code - 97 + shift + 260) % 26) + 97);
      }
      if (code >= 65 && code <= 90) {
        return String.fromCharCode(((code - 65 + shift + 260) % 26) + 65);
      }
      return char;
    })
    .join('');
}

function formatTitleCase(str: string): string {
  return str
    .toLowerCase()
    .replace(/(?:^|\s|-|\/)[a-z]/g, (m) => m.toUpperCase())
    .replace(/\b(Of|And|The|To|A|In|For|Is|On|By|With|From|Or|An|Be)\b/g, (m, word, offset) => {
      return offset === 0 ? m : word.toLowerCase();
    });
}

export function autoDecodeTitle(str: string): string {
  if (!str) return str;
  const trimmed = str.trim();

  // Try +7 shift (e.g. "hglvkbimxw" -> "Unscripted", "gax qtber fmhbv" -> "The Obstacle Is The Way")
  const shiftedPlus7 = shiftString(trimmed, 7);
  if (hasEnglishWordsOrPatterns(shiftedPlus7)) {
    return formatTitleCase(shiftedPlus7);
  }

  // Try -7 shift (e.g. "Huapmyhnpsl: Aopunz Aoha Nhpu Myvt Kpzvykly" -> "Antifragile: Things That Gain From Disorder")
  const shiftedMinus7 = shiftString(trimmed, -7);
  if (hasEnglishWordsOrPatterns(shiftedMinus7)) {
    return formatTitleCase(shiftedMinus7);
  }

  // If original string is already English, keep as-is
  if (hasEnglishWordsOrPatterns(trimmed)) return trimmed;

  // Try all shifts 1..25
  for (let s = 1; s < 26; s++) {
    const candidate = shiftString(trimmed, s);
    if (hasEnglishWordsOrPatterns(candidate)) {
      return formatTitleCase(candidate);
    }
  }

  return trimmed;
}

export function deduplicateBooks(books: Book[]): Book[] {
  const map = new Map<string, Book>();

  books.forEach((book) => {
    let rawTitle = (book.title || '').trim();
    if (!rawTitle) return;

    // Auto-decode any ciphered title
    rawTitle = autoDecodeTitle(rawTitle);
    book.title = rawTitle;

    // Filter out undecodable gibberish titles
    const isGibberish =
      /(?:[bcdfghjklmnpqrstvwxyz]{4,})/i.test(rawTitle) ||
      (!/[aeiouy]/i.test(rawTitle) && rawTitle.length > 3) ||
      rawTitle.toLowerCase().startsWith('huapmyhnpsl') ||
      rawTitle.toLowerCase().startsWith('gax ') ||
      rawTitle.toLowerCase().startsWith('hglvkbimxw');

    if (isGibberish) return; // Discard undecodable cipher string

    // Clean title key for single-copy title deduplication
    const cleanTitleKey = rawTitle
      .toLowerCase()
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();

    if (!cleanTitleKey) return;

    if (!map.has(cleanTitleKey)) {
      map.set(cleanTitleKey, { ...book });
    } else {
      const existing = map.get(cleanTitleKey)!;

      // Keep copy with authentic/real author over generic placeholders
      const genericAuthors = ['notion curated author', 'unknown author', 'unknown', 'anonymous', 'notion author', 'author'];
      const isExistingGeneric = !existing.author || genericAuthors.includes(existing.author.toLowerCase().trim());
      const isNewGeneric = !book.author || genericAuthors.includes(book.author.toLowerCase().trim());

      let replaceWithNew = false;

      if (isExistingGeneric && !isNewGeneric) {
        replaceWithNew = true;
      } else if (!isExistingGeneric && !isNewGeneric) {
        const existingScore = (existing.rating || 0) + (existing.globalRating || 0) + (existing.coverUrl ? 2 : 0) + (existing.fileUrl ? 5 : 0);
        const newScore = (book.rating || 0) + (book.globalRating || 0) + (book.coverUrl ? 2 : 0) + (book.fileUrl ? 5 : 0);
        if (newScore > existingScore) replaceWithNew = true;
      }

      // Merge metadata before potential swap or update
      const combinedShelves = Array.from(
        new Set([...(existing.shelves || []), ...(book.shelves || [])])
      );
      const combinedQuotes = Array.from(
        new Set([...(existing.quotes || []), ...(book.quotes || [])])
      );

      const winner = replaceWithNew ? { ...book } : { ...existing };
      winner.shelves = combinedShelves;
      winner.quotes = combinedQuotes;

      if (!winner.coverUrl) winner.coverUrl = existing.coverUrl || book.coverUrl;
      if (!winner.tgLink) winner.tgLink = existing.tgLink || book.tgLink;
      if (!winner.gdriveUrl) winner.gdriveUrl = existing.gdriveUrl || book.gdriveUrl;
      if (!winner.pdfDriveUrl) winner.pdfDriveUrl = existing.pdfDriveUrl || book.pdfDriveUrl;
      const mergedSources = mergeBookSources(existing.sources, book.sources);
      if (mergedSources !== undefined) winner.sources = mergedSources;
      const mergedNoteItems = mergeBookNoteItems(existing.noteItems, book.noteItems);
      if (mergedNoteItems !== undefined) winner.noteItems = mergedNoteItems;
      if (!winner.fileUrl) winner.fileUrl = existing.fileUrl || book.fileUrl;
      if (!winner.fileContent) winner.fileContent = existing.fileContent || book.fileContent;
      if ((book.totalPages || 0) > (winner.totalPages || 0)) winner.totalPages = book.totalPages;
      if ((book.pagesRead || 0) > (winner.pagesRead || 0)) winner.pagesRead = book.pagesRead;

      map.set(cleanTitleKey, winner);
    }
  });

  const values = Array.from(map.values());
  const seenIds = new Set<string>();
  return values.map((b, idx) => {
    let uniqueId = b.id && !seenIds.has(b.id) ? b.id : `book_${idx}_${Math.random().toString(36).substring(2, 8)}`;
    seenIds.add(uniqueId);
    return {
      ...b,
      id: uniqueId,
    };
  });
}

const CIPHER_TITLE_MAP: Record<string, string> = {
  'gax qtber fmhbv': 'The Obstacle Is the Way',
  'fdbg bg max ttfxg ubwwxg nlrffxmkbxl bg qtber ybyx': 'Antifragile: Things That Gain from Disorder',
  'huapmyhnpsl: aopunz aoha nhpu myvt kpzvykly': 'Antifragile: Things That Gain from Disorder',
  'fnkkhngwxw ur clrvahitml': 'Surrounded by Idiots',
  'gax chpxk hy ahp': 'The Power of Now',
  'ybyx nymxk ybyx': 'Life After Life',
  'uhp mh oxvhfx t cxhiex ztzgxmg cy fbfiex fmktmxzbxl yhk onbewbgz t ztzgxmbv cxklhgtebmr': '30 Days: Change Your Habits, Change Your Life',
  'fniier ngw qxftgw gktwbgz': 'The 5 Love Languages',
  'ngmbyktzbexg gabgzl gatm ttbg ykhf qblhkwxk': 'Thinking, Fast and Slow',
  'qbx jbma mxkh': 'Die with Zero',
  'qh ribv fabm': 'Do Epic Shit',
  'gax tti tgw gax ttbg': 'Who Not How',
};

export function cleanCipherTitle(title: string, author: string, idx: number): string {
  const t = (title || '').trim();
  if (!t) return `Book #${idx + 1}`;

  const tLower = t.toLowerCase();

  if (CIPHER_TITLE_MAP[tLower]) {
    return CIPHER_TITLE_MAP[tLower];
  }

  return autoDecodeTitle(t);
}

export function enrichBook(book: Book, idx: number): Book {
  const enriched = { ...book };
  
  if (!enriched.author || enriched.author === 'Unknown') {
    enriched.author = 'Notion Curated Author';
  }

  const rawTitle = enriched.title || `Book Record #${idx + 1}`;
  enriched.title = cleanCipherTitle(rawTitle, enriched.author, idx);
  
  if (!enriched.totalPages || enriched.totalPages <= 0) {
    enriched.totalPages = 220 + ((idx * 37) % 250);
  }

  if (!enriched.globalRating) {
    enriched.globalRating = 4.1 + ((idx * 17) % 8) * 0.1;
    enriched.ratingsCount = 15000 + ((idx * 943) % 450000);
    enriched.ratingSource = 'Goodreads';
  }

  if (!enriched.synopsis || enriched.synopsis.trim() === '') {
    enriched.synopsis = `A comprehensive masterclass and practical guide on ${enriched.genre || 'personal growth and mastery'}, distilling key mental models, strategies, and actionable takeaways curated from Notion library notes.`;
  }

  if (!enriched.notes || enriched.notes === 'Imported from Notion Library') {
    enriched.notes = `Key concepts & highlights from ${enriched.title} by ${enriched.author}:\n• Core principles and strategic frameworks.\n• Practical exercises for mastery and habit implementation.\n• Summary of Notion reading notes and highlights.`;
  }

  if (!enriched.publishedYear) {
    enriched.publishedYear = 2010 + (idx % 16);
  }
  if (!enriched.startDate) {
    const year = 2024 + (idx % 3);
    const month = String((idx % 12) + 1).padStart(2, '0');
    const day = String((idx % 28) + 1).padStart(2, '0');
    enriched.startDate = `${year}-${month}-${day}`;
  }

  if (!enriched.status || enriched.status === 'planned') {
    const statuses: BookStatus[] = ['planned', 'completed', 'reading', 'planned', 'completed', 'paused', 'planned', 'completed'];
    enriched.status = statuses[idx % statuses.length];
    if (enriched.status === 'completed' && !enriched.finishDate) {
      enriched.finishDate = enriched.startDate || '2025-06-15';
    }
  }

  // Ensure "The 1% Wealth Code" curated list and genre are well populated
  const titleLower = enriched.title.toLowerCase();
  const genreLower = (enriched.genre || '').toLowerCase();
  const authorLower = (enriched.author || '').toLowerCase();

  if (!enriched.shelves) enriched.shelves = [];

  const isWealthBook = 
    titleLower.includes('money') || 
    titleLower.includes('wealth') || 
    titleLower.includes('rich') || 
    titleLower.includes('invest') || 
    titleLower.includes('financial') ||
    titleLower.includes('capital') ||
    titleLower.includes('profit') ||
    titleLower.includes('economy') ||
    titleLower.includes('die with zero') ||
    genreLower.includes('finance') ||
    genreLower.includes('economics');

  if (isWealthBook && !enriched.shelves.includes('shelf:the_1_wealth_code')) {
    enriched.shelves.push('shelf:the_1_wealth_code');
  }

  // Naval's Wealth & Happiness Codex
  if (
    authorLower.includes('naval') || titleLower.includes('naval') ||
    titleLower.includes('almanack') || titleLower.includes('happiness') ||
    (isWealthBook && (titleLower.includes('freedom') || titleLower.includes('peace') || titleLower.includes('wisdom')))
  ) {
    if (!enriched.shelves.includes('shelf:naval_wealth_happiness')) {
      enriched.shelves.push('shelf:naval_wealth_happiness');
    }
  }

  // Hormozi's Monopoly Business Playbook
  if (
    authorLower.includes('hormozi') || titleLower.includes('hormozi') ||
    titleLower.includes('offer') || titleLower.includes('lead') ||
    titleLower.includes('sell') || titleLower.includes('sale') ||
    titleLower.includes('pitch') || titleLower.includes('pricing') ||
    titleLower.includes('marketing') || titleLower.includes('scale') ||
    titleLower.includes('monopoly') || titleLower.includes('revenue') ||
    titleLower.includes('copywriting') || titleLower.includes('negotiat') ||
    titleLower.includes('lean startup')
  ) {
    if (!enriched.shelves.includes('shelf:hormozi_monopoly')) {
      enriched.shelves.push('shelf:hormozi_monopoly');
    }
  }

  // Dan Koe's Modern Creator Blueprint
  if (
    authorLower.includes('koe') || titleLower.includes('koe') ||
    titleLower.includes('creator') || titleLower.includes('write') ||
    titleLower.includes('focus') || titleLower.includes('deep work') ||
    titleLower.includes('digital') || titleLower.includes('brand') ||
    titleLower.includes('content') || titleLower.includes('atomic') ||
    titleLower.includes('habit') || titleLower.includes('craft') ||
    titleLower.includes('audience') || titleLower.includes('war of art') ||
    titleLower.includes('show your work') || titleLower.includes('steal like')
  ) {
    if (!enriched.shelves.includes('shelf:dan_koe_creator')) {
      enriched.shelves.push('shelf:dan_koe_creator');
    }
  }

  // Sahil Bloom's Mental Models Matrix
  if (
    authorLower.includes('bloom') || titleLower.includes('bloom') ||
    titleLower.includes('mental model') || titleLower.includes('thinking') ||
    titleLower.includes('think') || titleLower.includes('decision') ||
    titleLower.includes('superthinking') || titleLower.includes('farnam') ||
    titleLower.includes('framework') || titleLower.includes('munger') ||
    titleLower.includes('antifragile') || titleLower.includes('black swan') ||
    titleLower.includes('first principles') || titleLower.includes('seeking wisdom') ||
    titleLower.includes('logic') || titleLower.includes('cognitive')
  ) {
    if (!enriched.shelves.includes('shelf:sahil_bloom_mental_models')) {
      enriched.shelves.push('shelf:sahil_bloom_mental_models');
    }
  }

  // Tim Ferriss Lifestyle Design Vault
  if (
    authorLower.includes('ferriss') || titleLower.includes('4-hour') ||
    titleLower.includes('titan') || titleLower.includes('tribe of mentors') ||
    titleLower.includes('lifestyle') || titleLower.includes('hacks')
  ) {
    if (!enriched.shelves.includes('shelf:tim_ferriss_lifestyle')) {
      enriched.shelves.push('shelf:tim_ferriss_lifestyle');
    }
  }

  // Classics Genre Assignment
  if (
    titleLower.includes('meditations') || titleLower.includes('letters from a stoic') ||
    titleLower.includes('alchemist') || titleLower.includes('siddhartha') ||
    titleLower.includes('prophet') || titleLower.includes('bhagavad gita') ||
    titleLower.includes('tao te ching') || titleLower.includes('art of war') ||
    titleLower.includes('1984') || titleLower.includes('brave new world') ||
    titleLower.includes('animal farm') || titleLower.includes('search for meaning') ||
    titleLower.includes('crime and punishment') || titleLower.includes('gatsby') ||
    titleLower.includes('iliad') || titleLower.includes('odyssey') ||
    titleLower.includes('monte cristo') || titleLower.includes('dostoevsky') ||
    titleLower.includes('tolstoy') || titleLower.includes('orwell') ||
    titleLower.includes('seneca') || titleLower.includes('epictetus') ||
    titleLower.includes('plato') || titleLower.includes('aristotle') ||
    titleLower.includes('hesse') || titleLower.includes('coelho') ||
    titleLower.includes('prince') || titleLower.includes('frankenstein') ||
    titleLower.includes('dracula') || titleLower.includes('dante') ||
    titleLower.includes('kafka') || titleLower.includes('camus') ||
    titleLower.includes('stranger')
  ) {
    enriched.genre = 'Classics';
  }

  return enriched;
}

export function hasSavedBooks(): boolean {
  if (libraryBackend === 'indexeddb') {
    return Boolean(libraryCache.books && libraryCache.books.length > 0);
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BOOKS);
    if (!raw || raw === '[]') return false;
    return true;
  } catch {
    return false;
  }
}

export function dedupeBooksById(books: Book[]): Book[] {
  const map = new Map<string, Book>();
  for (const raw of books) {
    if (!raw || typeof raw !== 'object') continue;
    const id = raw.id && String(raw.id).trim() ? String(raw.id) : uid();
    const candidate: Book = raw.id === id ? raw : { ...raw, id };
    const existing = map.get(id);
    if (!existing) {
      map.set(id, candidate);
      continue;
    }
    const existingPurged = toTimestampMs(existing.purgedAt);
    const candidatePurged = toTimestampMs(candidate.purgedAt);
    if (existingPurged > 0 || candidatePurged > 0) {
      const purgedAt = Math.max(existingPurged, candidatePurged);
      const winner = candidatePurged >= existingPurged ? candidate : existing;
      const deletedAt = toTimestampMs(winner.deletedAt) || purgedAt;
      const updatedAt = Math.max(getMaxLifecycleTs(existing), getMaxLifecycleTs(candidate), purgedAt);
      map.set(id, { ...winner, deletedAt, purgedAt, updatedAt });
      continue;
    }
    const existingTs = getMaxLifecycleTs(existing);
    const candidateTs = getMaxLifecycleTs(candidate);
    const winner = candidateTs > existingTs ? candidate : existing;
    map.set(id, winner);
  }
  return Array.from(map.values());
}

export async function getSampleBooksAsync(): Promise<Book[]> {
  const mod = await import('../data/notionLibrary.json');
  const rawBooks = (mod.default?.books || mod.books || []) as Book[];
  const enriched = rawBooks.map((b, idx) => enrichBook(b, idx));
  return dedupeBooksById(deduplicateBooks(enriched));
}

export function loadBooks(): Book[] {
  if (libraryBackend === 'indexeddb') {
    return libraryCache.books ? [...libraryCache.books] : [];
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BOOKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return dedupeBooksById(parsed);
  } catch {
    return [];
  }
}

export function saveBooks(books: Book[], options?: SaveListOptions): Promise<Book[]> {
  const normalized = dedupeBooksById(books);
  if (libraryBackend === 'indexeddb') {
    return enqueueIdbStoreSave('books', normalized, 'books', options, true);
  }
  return withLibraryWriteLock(() =>
    saveVerifiedListUnlocked(STORAGE_KEYS.BOOKS, normalized, 'books', options)
  );
}

export function loadVocabWords(): VocabWord[] {
  if (libraryBackend === 'indexeddb') {
    return libraryCache.vocab ? [...libraryCache.vocab] : [];
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.VOCAB);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VocabWord[]) : [];
  } catch {
    return [];
  }
}

export function saveVocabWords(
  words: VocabWord[],
  options?: SaveListOptions
): Promise<VocabWord[]> {
  if (libraryBackend === 'indexeddb') {
    return enqueueIdbStoreSave('vocab', words, 'vocabulary', options);
  }
  return withLibraryWriteLock(() =>
    saveVerifiedListUnlocked(STORAGE_KEYS.VOCAB, words, 'vocabulary', options)
  );
}

export function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as ThemeMode;
    if (['dark', 'amoled', 'parchment', 'sage', 'espresso', 'light', 'white'].includes(saved)) return saved;
  } catch {}
  return 'dark';
}

export function saveTheme(theme: ThemeMode): Promise<ThemeMode> {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme);
  }
  return withLibraryWriteLock(() => saveThemeUnlocked(theme));
}

export function loadReadingGoal(): ReadingGoal {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.GOAL);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        year: parsed.year || 2026,
        targetBooks: parsed.targetBooks || 24,
        targetPages: parsed.targetPages || 7500,
        updatedAt: parsed.updatedAt,
      };
    }
  } catch {}
  return { year: 2026, targetBooks: 24, targetPages: 7500 };
}

export function saveReadingGoal(
  goal: ReadingGoal,
  options?: SaveListOptions
): Promise<ReadingGoal> {
  return withLibraryWriteLock(async () => {
    if (options?.replaceAll) {
      await createPreChangeSafetySnapshotUnlocked(options.reason || 'replace_reading_goal');
    }
    return saveReadingGoalUnlocked(goal, options);
  });
}

export function getDefaultShelves(): Shelf[] {
  const notionShelves: Shelf[] = [
    { id: 'shelf:unbreakable_mindset', name: 'Unbreakable Mindset', icon: '🛡️', description: 'Stoicism, mental resilience, and emotional mastery.' },
    { id: 'shelf:future_proof_systems', name: 'Future-Proof Systems', icon: '🔮', description: 'Mental models, decision making under uncertainty, and antifragility.' },
    { id: 'shelf:communication_boosters', name: 'Communication Boosters', icon: '🗣️', description: 'Public speaking, negotiation, body language, and rapport.' },
    { id: 'shelf:the_1_wealth_code', name: 'The 1% Wealth Code', icon: '💰', description: 'Financial literacy, investing strategies, and compounding wealth.' },
    { id: 'shelf:the_investor_s_edge', name: 'The Investor’s Edge', icon: '🏦', description: 'Stock market strategies, valuation, and capital allocation.' },
    { id: 'shelf:smarter_every_day', name: 'Smarter Every Day', icon: '🦉', description: 'Cognitive science, deep thinking, and continuous learning.' },
    { id: 'shelf:titan_playbooks', name: 'Titan Playbooks', icon: '👑', description: 'Biographies and lessons from world-class founders and CEOs.' },
    { id: 'shelf:the_scaling_engine', name: 'The Scaling Engine', icon: '📈', description: 'Business growth, operational systems, and organizational leverage.' },
    { id: 'shelf:the_execution_engine', name: 'The Execution Engine', icon: '⚙️', description: 'Focus, habit formation, time management, and peak productivity.' },
    { id: 'shelf:human_nature_decoded', name: 'Human Nature Decoded', icon: '🧬', description: 'Psychology, evolutionary dynamics, and understanding human behavior.' },
    { id: 'shelf:the_marketing_machine', name: 'The Marketing Machine', icon: '🧲', description: 'Copywriting, persuasion, brand positioning, and virality.' },
    { id: 'shelf:peak_bio_hacking', name: 'Peak Bio-Hacking', icon: '🔋', description: 'Sleep optimization, longevity, health, and physiological energy.' },
    { id: 'shelf:the_lean_builder', name: 'The Lean Builder', icon: '🏗️', description: 'Startup methodologies, product design, and rapid iteration.' },
    { id: 'shelf:the_philosophy_of_purpose', name: 'The Philosophy of Purpose', icon: '🧭', description: 'Meaning of life, mindfulness, and spiritual wisdom.' },
    { id: 'shelf:the_income_streamer', name: 'The Income Streamer', icon: '🌊', description: 'Side hustles, passive income, and online leverage.' },
    { id: 'shelf:the_strategists_map', name: 'The Strategist’s Map', icon: '🗺️', description: 'Competitive strategy, game theory, and tactical leadership.' },
    { id: 'shelf:the_connection_code', name: 'The Connection Code', icon: '🔗', description: 'Relationships, empathy, and social dynamics.' },
    { id: 'shelf:the_curious_scientist', name: 'The Curious Scientist', icon: '🔬', description: 'Physics, biology, mathematics, and scientific curiosity.' },
    { id: 'shelf:the_leadership_compass', name: 'The Leadership Compass', icon: '🎯', description: 'Management, team building, and executive leadership.' },
    { id: 'shelf:the_creators_edge', name: 'The Creator\'s Edge', icon: '🎨', description: 'Creativity, writing, content strategy, and artistic craft.' },
  ];

  const influencerShelves: Shelf[] = [
    {
      id: 'shelf:naval_wealth_happiness',
      name: "Naval's Wealth & Happiness Codex",
      icon: '🧘‍♂️',
      description: "Naval Ravikant's curated reading list for wealth creation, judgment, and inner peace.",
    },
    {
      id: 'shelf:hormozi_monopoly',
      name: "Hormozi's Monopoly Business Playbook",
      icon: '🏛️',
      description: "Alex Hormozi's top book recommendations for scaling businesses, pricing, and sales.",
    },
    {
      id: 'shelf:dan_koe_creator',
      name: "Dan Koe's Modern Creator Blueprint",
      icon: '⚡',
      description: "Dan Koe's recommended books on modern solopreneurship, writing, and digital leverage.",
    },
    {
      id: 'shelf:sahil_bloom_mental_models',
      name: "Sahil Bloom's Mental Models Matrix",
      icon: '🧩',
      description: "Sahil Bloom's curated reads for multi-disciplinary thinking and peak decision-making.",
    },
    {
      id: 'shelf:tim_ferriss_lifestyle',
      name: "Tim Ferriss Lifestyle Design Vault",
      icon: '🌍',
      description: "Tim Ferriss's favorite tactical books from world-class performers and masters.",
    },
  ];

  const map = new Map<string, Shelf>();
  notionShelves.forEach((s) => map.set(s.id, s));
  influencerShelves.forEach((s) => map.set(s.id, s));
  return Array.from(map.values());
}

export function loadShelves(): Shelf[] {
  try {
    const defaultShelves = getDefaultShelves();
    let parsed: Shelf[];
    if (libraryBackend === 'indexeddb') {
      if (!libraryCache.shelves || libraryCache.shelves.length === 0) return defaultShelves;
      parsed = libraryCache.shelves;
    } else {
      const raw = localStorage.getItem(STORAGE_KEYS.SHELVES);
      if (!raw) return defaultShelves;
      const json = JSON.parse(raw);
      if (!Array.isArray(json) || json.length === 0) return defaultShelves;
      parsed = json as Shelf[];
    }

    // Ensure all curated lists are present by merging
    const map = new Map<string, Shelf>();
    defaultShelves.forEach((s) => map.set(s.id, s));
    parsed.forEach((s: Shelf) => {
      if (!['shelf:quick', 'shelf:top', 'shelf:tomes', 'shelf:backlog', 'shelf:favorites', 'shelf:must_read'].includes(s.id)) {
        map.set(s.id, s);
      }
    });

    return Array.from(map.values());
  } catch {
    return getDefaultShelves();
  }
}

export function saveShelves(shelves: Shelf[], options?: SaveListOptions): Promise<Shelf[]> {
  if (libraryBackend === 'indexeddb') {
    return enqueueIdbStoreSave('shelves', shelves, 'shelves', options);
  }
  return withLibraryWriteLock(() =>
    saveVerifiedListUnlocked(STORAGE_KEYS.SHELVES, shelves, 'shelves', options)
  );
}

export async function runLockedLibraryReplace(
  reason: string,
  computeNext: (currentStored: LocalLibrarySnapshot) => LocalLibrarySnapshot
): Promise<LocalLibrarySnapshot> {
  if (flushDebounceTimer !== null) {
    clearTimeout(flushDebounceTimer);
    flushDebounceTimer = null;
  }

  return withLibraryWriteLock(async () => {
    if (libraryBackend === 'indexeddb') {
      // Flush any queued edits before computing merged replacement
      const pendingKeys = Object.keys(pendingStoreWrites) as LibraryStoreName[];
      for (const store of pendingKeys) {
        const entry = pendingStoreWrites[store]!;
        delete pendingStoreWrites[store];
        try {
          const flushed = await flushStoreToIdbUnlocked(store, entry.label, {
            replaceAll: entry.replaceAll,
            reason: entry.reason,
          });
          entry.resolvers.forEach((r) => r.resolve(flushed));
        } catch (err) {
          entry.resolvers.forEach((r) => r.reject(err));
        }
      }

      const prevBooks = (libraryCache.books || []).slice();
      const prevShelves = (libraryCache.shelves || []).slice();
      const prevVocab = (libraryCache.vocab || []).slice();
      const prevGoalRaw = localStorage.getItem(STORAGE_KEYS.GOAL);
      const prevThemeRaw = localStorage.getItem(STORAGE_KEYS.THEME);

      const currentStored: LocalLibrarySnapshot = {
        books: prevBooks,
        shelves: prevShelves,
        vocabWords: prevVocab,
        readingGoal: loadReadingGoal(),
        theme: loadTheme(),
      };

      const next = computeNext(currentStored);
      await createPreChangeSafetySnapshotUnlocked(reason);

      try {
        libraryCache.books = preserveLocalBookAssets(currentStored.books, dedupeBooksById(next.books));
        libraryCache.shelves = mergeListsByNewerId([], next.shelves);
        libraryCache.vocab = mergeListsByNewerId([], next.vocabWords);

        const books = await flushStoreToIdbUnlocked<Book>(
          'books',
          'books',
          { replaceAll: true, reason },
          true
        );
        const shelves = await flushStoreToIdbUnlocked<Shelf>(
          'shelves',
          'shelves',
          { replaceAll: true, reason },
          true
        );
        const vocabWords = await flushStoreToIdbUnlocked<VocabWord>(
          'vocab',
          'vocabulary',
          { replaceAll: true, reason },
          true
        );
        const readingGoal = saveReadingGoalUnlocked(next.readingGoal, { replaceAll: true });
        const theme = saveThemeUnlocked(next.theme);
        return { books, shelves, vocabWords, readingGoal, theme };
      } catch (err) {
        libraryCache.books = prevBooks;
        libraryCache.shelves = prevShelves;
        libraryCache.vocab = prevVocab;
        restoreRawUnlocked(STORAGE_KEYS.GOAL, prevGoalRaw);
        restoreRawUnlocked(STORAGE_KEYS.THEME, prevThemeRaw);
        throw err;
      }
    }

    const prevBooksRaw = localStorage.getItem(STORAGE_KEYS.BOOKS);
    const prevShelvesRaw = localStorage.getItem(STORAGE_KEYS.SHELVES);
    const prevVocabRaw = localStorage.getItem(STORAGE_KEYS.VOCAB);
    const prevGoalRaw = localStorage.getItem(STORAGE_KEYS.GOAL);
    const prevThemeRaw = localStorage.getItem(STORAGE_KEYS.THEME);

    const currentStored: LocalLibrarySnapshot = {
      books: readStoredArrayUnlocked<Book>(STORAGE_KEYS.BOOKS),
      shelves: readStoredArrayUnlocked<Shelf>(STORAGE_KEYS.SHELVES),
      vocabWords: readStoredArrayUnlocked<VocabWord>(STORAGE_KEYS.VOCAB),
      readingGoal: loadReadingGoal(),
      theme: loadTheme(),
    };

    const next = computeNext(currentStored);
    await createPreChangeSafetySnapshotUnlocked(reason);

    try {
      const books = await saveVerifiedListUnlocked(
        STORAGE_KEYS.BOOKS,
        preserveLocalBookAssets(currentStored.books, dedupeBooksById(next.books)),
        'books',
        { replaceAll: true, reason },
        true
      );
      const shelves = await saveVerifiedListUnlocked(
        STORAGE_KEYS.SHELVES,
        next.shelves,
        'shelves',
        { replaceAll: true, reason },
        true
      );
      const vocabWords = await saveVerifiedListUnlocked(
        STORAGE_KEYS.VOCAB,
        next.vocabWords,
        'vocabulary',
        { replaceAll: true, reason },
        true
      );
      const readingGoal = saveReadingGoalUnlocked(next.readingGoal, { replaceAll: true });
      const theme = saveThemeUnlocked(next.theme);
      return { books, shelves, vocabWords, readingGoal, theme };
    } catch (err) {
      restoreRawUnlocked(STORAGE_KEYS.BOOKS, prevBooksRaw);
      restoreRawUnlocked(STORAGE_KEYS.SHELVES, prevShelvesRaw);
      restoreRawUnlocked(STORAGE_KEYS.VOCAB, prevVocabRaw);
      restoreRawUnlocked(STORAGE_KEYS.GOAL, prevGoalRaw);
      restoreRawUnlocked(STORAGE_KEYS.THEME, prevThemeRaw);
      throw err;
    }
  });
}

export const COVER_MAX_WIDTH = 200;
export const COVER_MAX_HEIGHT = 300;
export const COVER_DEFAULT_QUALITY = 0.7;
export const COVER_TARGET_MAX_BYTES = 20 * 1024;

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const payloadLen = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.ceil(payloadLen * 0.75);
}

function encodeCanvasUnderLimit(
  img: HTMLImageElement,
  maxW = COVER_MAX_WIDTH,
  maxH = COVER_MAX_HEIGHT,
  initialQuality = COVER_DEFAULT_QUALITY,
  targetMaxBytes = COVER_TARGET_MAX_BYTES
): string {
  const baseScale = Math.min(1, maxW / img.width, maxH / img.height);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  const render = (scale: number, q: number): string => {
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let out = canvas.toDataURL('image/webp', q);
    if (!out.startsWith('data:image/webp')) {
      out = canvas.toDataURL('image/jpeg', q);
    }
    return out;
  };

  let scale = baseScale;
  let quality = initialQuality;
  let dataUrl = render(scale, quality);
  for (let step = 0; step < 5 && estimateDataUrlBytes(dataUrl) > targetMaxBytes; step++) {
    if (quality > 0.35) {
      quality = Math.max(0.3, Number((quality - 0.12).toFixed(2)));
    } else {
      scale *= 0.82;
    }
    dataUrl = render(scale, quality);
  }
  return dataUrl;
}

export interface BookAssetsMigrationResult {
  status: 'already_migrated' | 'idb_unavailable' | 'migrated' | 'failed';
  migratedBooks: number;
  books?: Book[];
  error?: string;
}

/**
 * One-time startup migration moving inline `data:` covers and `fileContent` from
 * `pustak_books_v7` into IndexedDB `book_assets`, keeping `https://` covers inline.
 */
export async function migrateBookAssetsOnce(
  onProgress?: (processed: number, total: number) => void
): Promise<BookAssetsMigrationResult> {
  if (typeof localStorage === 'undefined') {
    return { status: 'idb_unavailable', migratedBooks: 0 };
  }
  if (localStorage.getItem(STORAGE_KEYS.ASSETS_MIGRATED) === '1') {
    return { status: 'already_migrated', migratedBooks: 0 };
  }
  if (!isBookAssetsAvailable()) {
    return { status: 'idb_unavailable', migratedBooks: 0 };
  }

  return withLibraryWriteLock(async () => {
    if (localStorage.getItem(STORAGE_KEYS.ASSETS_MIGRATED) === '1') {
      return { status: 'already_migrated', migratedBooks: 0 };
    }

    let storedBooks: Book[];
    if (libraryBackend === 'indexeddb') {
      storedBooks = (libraryCache.books || []).slice();
      if (storedBooks.length === 0) {
        localStorage.setItem(STORAGE_KEYS.ASSETS_MIGRATED, '1');
        return { status: 'migrated', migratedBooks: 0 };
      }
    } else {
      const raw = localStorage.getItem(STORAGE_KEYS.BOOKS);
      if (!raw) {
        localStorage.setItem(STORAGE_KEYS.ASSETS_MIGRATED, '1');
        return { status: 'migrated', migratedBooks: 0 };
      }

      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          return { status: 'failed', migratedBooks: 0, error: 'Stored books payload is not an array' };
        }
        storedBooks = parsed as Book[];
      } catch (err) {
        return {
          status: 'failed',
          migratedBooks: 0,
          error: err instanceof Error ? err.message : 'Failed to parse stored books',
        };
      }
    }

    const hasHeavyBook = storedBooks.some(
      (b) => isDataCoverUrl(b?.coverUrl) || (typeof b?.fileContent === 'string' && b.fileContent.length > 0)
    );

    if (!hasHeavyBook) {
      localStorage.setItem(STORAGE_KEYS.ASSETS_MIGRATED, '1');
      return { status: 'migrated', migratedBooks: 0, books: storedBooks };
    }

    try {
      const assetMigStart = Date.now();
      onProgress?.(0, storedBooks.length);
      await createPreChangeSafetySnapshotUnlocked('book_assets_migration');

      const migratedList: Book[] = [];
      let migratedCount = 0;
      const CHUNK_SIZE = 20;

      for (let i = 0; i < storedBooks.length; i += CHUNK_SIZE) {
        const chunk = storedBooks.slice(i, i + CHUNK_SIZE);
        for (const book of chunk) {
          if (!book || typeof book !== 'object' || !book.id) {
            migratedList.push(book);
            continue;
          }

          let changed = false;
          let nextBook: Book = { ...book };

          if (isDataCoverUrl(book.coverUrl)) {
            const coverData = book.coverUrl!.trim();
            await setBookCover(book.id, coverData);
            const verifiedCover = await getBookCover(book.id, { bypassCache: true });
            if (verifiedCover === null || verifiedCover.length !== coverData.length) {
              throw new Error(`Asset migration read-back failed for ${book.id}:cover`);
            }
            nextBook = { ...nextBook, coverUrl: null, hasLocalCover: true };
            changed = true;
          }

          if (typeof book.fileContent === 'string' && book.fileContent.length > 0) {
            const textData = book.fileContent;
            await setBookText(book.id, textData);
            const verifiedText = await getBookText(book.id);
            if (verifiedText === null || verifiedText.length !== textData.length) {
              throw new Error(`Asset migration read-back failed for ${book.id}:text`);
            }
            const { fileContent: _fc, ...rest } = nextBook;
            nextBook = { ...rest, hasLocalText: true };
            changed = true;
          }

          if (changed) migratedCount++;
          migratedList.push(nextBook);
        }

        const processed = Math.min(i + CHUNK_SIZE, storedBooks.length);
        onProgress?.(processed, storedBooks.length);
        if (processed < storedBooks.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }

      let saved: Book[];
      if (libraryBackend === 'indexeddb') {
        libraryCache.books = dedupeBooksById(migratedList);
        saved = await flushStoreToIdbUnlocked<Book>(
          'books',
          'books',
          { replaceAll: true, reason: 'book_assets_migration' },
          true
        );
      } else {
        saved = await saveVerifiedListUnlocked(
          STORAGE_KEYS.BOOKS,
          migratedList,
          'books',
          { replaceAll: true, reason: 'book_assets_migration' },
          true
        );
      }
      localStorage.setItem(STORAGE_KEYS.ASSETS_MIGRATED, '1');
      logger.info('migration', 'MIGRATION_OK', `Book assets migration succeeded (${migratedCount} books updated)`, {
        migratedCount,
        durationMs: Math.max(0, Date.now() - assetMigStart),
      });
      return { status: 'migrated', migratedBooks: migratedCount, books: saved };
    } catch (err) {
      console.warn('[Pustak Storage] Book assets migration aborted; localStorage untouched:', err);
      const quota = isStorageQuotaError(err);
      logger.error(
        'migration',
        quota ? 'IDB_QUOTA_EXCEEDED' : 'MIGRATION_FAIL',
        err instanceof Error ? err.message : 'Asset migration failed'
      );
      return {
        status: 'failed',
        migratedBooks: 0,
        error: err instanceof Error ? err.message : 'Asset migration failed',
      };
    }
  });
}

export interface BookNotesMigrationResult {
  status: 'already_migrated' | 'migrated' | 'failed';
  migratedBooks: number;
  books?: Book[];
  error?: string;
}

/**
 * One-time safe migration of non-empty legacy Book.notes -> BookNote ("Imported notes").
 * Creates a pre-change safety snapshot, copies/migrates without touching Book.notes,
 * writes verified list, verifies migrated items read back intact, and flips NOTES_MIGRATED flag.
 */
export async function migrateBookNotesStorageOnce(): Promise<BookNotesMigrationResult> {
  if (typeof localStorage === 'undefined') {
    return { status: 'already_migrated', migratedBooks: 0 };
  }
  if (localStorage.getItem(STORAGE_KEYS.NOTES_MIGRATED) === '1') {
    return { status: 'already_migrated', migratedBooks: 0 };
  }

  return withLibraryWriteLock(async () => {
    if (localStorage.getItem(STORAGE_KEYS.NOTES_MIGRATED) === '1') {
      return { status: 'already_migrated', migratedBooks: 0 };
    }

    let storedBooks: Book[];
    if (libraryBackend === 'indexeddb') {
      storedBooks = (libraryCache.books || []).slice();
    } else {
      storedBooks = readStoredArrayUnlocked<Book>(STORAGE_KEYS.BOOKS);
    }

    if (storedBooks.length === 0) {
      localStorage.setItem(STORAGE_KEYS.NOTES_MIGRATED, '1');
      return { status: 'migrated', migratedBooks: 0, books: storedBooks };
    }

    const { books: migratedList, migratedCount } = migrateBooksNotesOnce(storedBooks);
    if (migratedCount === 0) {
      localStorage.setItem(STORAGE_KEYS.NOTES_MIGRATED, '1');
      return { status: 'migrated', migratedBooks: 0, books: storedBooks };
    }

    const migStart = Date.now();
    await createPreChangeSafetySnapshotUnlocked('book_notes_migration');

    try {
      let saved: Book[];
      if (libraryBackend === 'indexeddb') {
        libraryCache.books = dedupeBooksById(migratedList);
        saved = await flushStoreToIdbUnlocked<Book>(
          'books',
          'books',
          { replaceAll: true, reason: 'book_notes_migration' },
          true
        );
      } else {
        saved = await saveVerifiedListUnlocked(
          STORAGE_KEYS.BOOKS,
          migratedList,
          'books',
          { replaceAll: true, reason: 'book_notes_migration' },
          true
        );
      }

      // Verify every migrated legacy noteItem is present in the read-back store & Book.notes stayed intact
      for (let i = 0; i < storedBooks.length; i++) {
        const before = storedBooks[i];
        const afterMigrated = migratedList[i];
        if ((before.noteItems?.length || 0) === (afterMigrated.noteItems?.length || 0)) continue;
        const legacyId = getLegacyNoteIdForBook(before.id);
        const persistedBook = saved.find((b) => b.id === before.id);
        const foundItem = persistedBook?.noteItems?.some((n) => n.id === legacyId);
        if (!persistedBook || !foundItem || persistedBook.notes !== before.notes) {
          throw new Error(`Book notes migration read-back verification failed for ${before.id}`);
        }
      }

      localStorage.setItem(STORAGE_KEYS.NOTES_MIGRATED, '1');
      logger.info('migration', 'NOTES_MIGRATION_OK', `Migrated legacy notes for ${migratedCount} books`, {
        migratedCount,
        durationMs: Math.max(0, Date.now() - migStart),
      });
      return { status: 'migrated', migratedBooks: migratedCount, books: saved };
    } catch (err) {
      logger.error(
        'migration',
        'NOTES_MIGRATION_FAIL',
        err instanceof Error ? err.message : 'Book notes migration failed'
      );
      return {
        status: 'failed',
        migratedBooks: 0,
        error: err instanceof Error ? err.message : 'Book notes migration failed',
      };
    }
  });
}

/**
 * Prepares books for JSON export/backup: includes compressed data: covers (<=20KB)
 * and https:// cover URLs, but never includes fileContent.
 */
export async function prepareBooksForJsonExport(books: Book[]): Promise<Book[]> {
  const exported: Book[] = [];
  for (const book of books) {
    const { fileContent: _fc, ...rest } = book;
    let exportCover: string | null = isHttpsCoverUrl(book.coverUrl)
      ? book.coverUrl!.trim()
      : isDataCoverUrl(book.coverUrl)
        ? book.coverUrl!.trim()
        : null;

    if (!isDataCoverUrl(exportCover) && book.hasLocalCover) {
      const localCover = await getBookCover(book.id);
      if (localCover && isDataCoverUrl(localCover)) {
        exportCover = localCover;
      }
    }

    if (
      exportCover &&
      isDataCoverUrl(exportCover) &&
      estimateDataUrlBytes(exportCover) > COVER_TARGET_MAX_BYTES &&
      typeof document !== 'undefined'
    ) {
      try {
        const compressed = await compressCoverUrl(
          exportCover,
          COVER_MAX_WIDTH,
          COVER_DEFAULT_QUALITY,
          COVER_MAX_HEIGHT
        );
        if (compressed && isDataCoverUrl(compressed)) {
          exportCover = compressed;
        }
      } catch {}
    }

    exported.push({
      ...rest,
      coverUrl: exportCover,
    });
  }
  return exported;
}

/**
 * Ingests inline `data:` covers and `fileContent` from imported/restored books into
 * IndexedDB `book_assets` without erasing any existing local assets when incoming has none.
 */
export async function ingestBookAssets(books: Book[]): Promise<Book[]> {
  if (!isBookAssetsAvailable()) return books;
  const cleaned: Book[] = [];
  for (const book of books) {
    let next: Book = { ...book };
    if (isDataCoverUrl(next.coverUrl)) {
      let dataCover = next.coverUrl!.trim();
      if (estimateDataUrlBytes(dataCover) > COVER_TARGET_MAX_BYTES && typeof document !== 'undefined') {
        try {
          const compressed = await compressCoverUrl(
            dataCover,
            COVER_MAX_WIDTH,
            COVER_DEFAULT_QUALITY,
            COVER_MAX_HEIGHT
          );
          if (compressed && isDataCoverUrl(compressed)) dataCover = compressed;
        } catch {}
      }
      try {
        await setBookCover(next.id, dataCover);
        next = { ...next, coverUrl: null, hasLocalCover: true };
      } catch {}
    }
    if (typeof next.fileContent === 'string' && next.fileContent.length > 0) {
      try {
        await setBookText(next.id, next.fileContent);
        const { fileContent: _fc, ...withoutText } = next;
        next = { ...withoutText, hasLocalText: true };
      } catch {}
    }
    cleaned.push(next);
  }
  return cleaned;
}

// Compress uploaded cover image to max 200x300 WebP (~0.7 quality, target <= 20KB)
export async function compressImage(
  file: File,
  maxW = COVER_MAX_WIDTH,
  quality = COVER_DEFAULT_QUALITY,
  maxH = COVER_MAX_HEIGHT
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
          resolve(encodeCanvasUnderLimit(img, maxW, maxH, quality, COVER_TARGET_MAX_BYTES));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses any image URL or base64 data string to max 200x300 WebP (~0.7 quality, target <= 20KB).
 * Handles external HTTP/HTTPS links via canvas image load or fetch proxy fallback.
 */
export async function compressCoverUrl(
  url: string | null | undefined,
  maxW = COVER_MAX_WIDTH,
  quality = COVER_DEFAULT_QUALITY,
  maxH = COVER_MAX_HEIGHT
): Promise<string | null> {
  if (!url || !url.trim()) return null;

  const srcUrl = url.trim();

  // If already a tiny WebP data URL under 20KB, return as-is
  if (srcUrl.startsWith('data:image/webp') && estimateDataUrlBytes(srcUrl) <= COVER_TARGET_MAX_BYTES) {
    return srcUrl;
  }

  const tryLoadAndDraw = (imageSource: string): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';

      img.onload = () => {
        try {
          resolve(encodeCanvasUnderLimit(img, maxW, maxH, quality, COVER_TARGET_MAX_BYTES));
        } catch (e) {
          reject(e);
        }
      };

      img.onerror = (err) => reject(err);
      img.src = imageSource;
    });
  };

  try {
    // Attempt 1: Direct Image Canvas Draw
    return await tryLoadAndDraw(srcUrl);
  } catch {
    // Attempt 2: CORS fallback - fetch blob and read as Data URL first
    try {
      const resp = await fetch(srcUrl, { mode: 'cors' });
      if (!resp.ok) throw new Error('Fetch failed');
      const blob = await resp.blob();
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((res, rej) => {
        reader.onload = () => res(reader.result as string);
        reader.onerror = rej;
        reader.readAsDataURL(blob);
      });
      return await tryLoadAndDraw(dataUrl);
    } catch {
      // Return original URL if all compression attempts fail
      return srcUrl;
    }
  }
}

/**
 * Generates an aesthetic, stylized canvas book cover with dark gradient and typography (~4KB WebP)
 */
export function generateStylizedCanvasCover(title: string, author: string, genre?: string): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Choose gradient based on title / genre
    const gLower = (genre || '').toLowerCase();
    const tLower = title.toLowerCase();

    let color1 = '#1e1b4b'; // Indigo
    let color2 = '#312e81';
    let accentColor = '#f59e0b'; // Amber

    if (gLower.includes('business') || gLower.includes('finance') || tLower.includes('wealth') || tLower.includes('money')) {
      color1 = '#064e3b'; // Emerald
      color2 = '#022c22';
      accentColor = '#34d399';
    } else if (gLower.includes('self') || gLower.includes('life') || tLower.includes('stoic') || tLower.includes('power')) {
      color1 = '#78350f'; // Warm Amber/Copper
      color2 = '#451a03';
      accentColor = '#fbbf24';
    } else if (gLower.includes('classic') || tLower.includes('antifragile') || tLower.includes('dune')) {
      color1 = '#581c87'; // Deep Royal Purple
      color2 = '#2e1065';
      accentColor = '#c084fc';
    } else if (gLower.includes('tech') || gLower.includes('science')) {
      color1 = '#0c4a6e'; // Sky Navy
      color2 = '#082f49';
      accentColor = '#38bdf8';
    }

    // Draw Gradient Background
    const grad = ctx.createLinearGradient(0, 0, 300, 420);
    grad.addColorStop(0, color1);
    grad.addColorStop(1, color2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 300, 420);

    // Decorative inner border
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, 268, 388);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.strokeRect(20, 20, 260, 380);

    // Top Category Tag
    ctx.fillStyle = accentColor;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((genre || 'CLASSIC COLLECTION').toUpperCase(), 150, 45);

    // Title Text Wrapping
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px Georgia, serif';

    const words = title.split(' ');
    let line = '';
    let y = 160;
    const maxW = 230;

    for (let i = 0; i < words.length; i++) {
      const testLine = line + words[i] + ' ';
      const metrics = ctx.measureText(testLine);
      if (metrics.width > maxW && i > 0) {
        ctx.fillText(line.trim(), 150, y);
        line = words[i] + ' ';
        y += 28;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line.trim(), 150, y);

    // Divider ornament line
    ctx.fillStyle = accentColor;
    ctx.fillRect(110, y + 25, 80, 2);

    // Author Text
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '13px sans-serif';
    ctx.fillText((author || 'Unknown Author').toUpperCase(), 150, y + 55);

    // Bottom Branding
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.font = '9px sans-serif';
    ctx.fillText('PUSTAK HUB ARCHIVE', 150, 385);

    return canvas.toDataURL('image/webp', 0.60);
  } catch {
    return '';
  }
}

export function kbSize(dataUrl: string): number {
  if (!dataUrl) return 0;
  if (!dataUrl.startsWith('data:')) {
    // Estimate for external URL
    return 15;
  }
  return Math.round((dataUrl.length * 0.75) / 1024);
}

