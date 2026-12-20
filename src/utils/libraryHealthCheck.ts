import type { Book, Shelf, VocabWord } from '../types/book';
import type { ActiveProviderId } from '../types/sync';
import * as libraryDb from './libraryDb';
import {
  getLibraryBackend,
  getLibraryStorageMetrics,
  getStoragePersistenceStatus,
  isDataCoverUrl,
  loadBooks,
  loadShelves,
  loadVocabWords,
} from './storage';
import { getBookCover, getCachedBookCover, inspectBookAssetsReadOnly } from './fileStore';
import { loadProviderStatuses } from './syncStorage';
import { getReadingActivityList, isValidLocalDateKey } from './readingActivity';

export type HealthLineStatus = 'PASS' | 'WARN' | 'FAIL';

export interface HealthReportLine {
  status: HealthLineStatus;
  section: string;
  message: string;
}

export interface LegacyBackupKeyInfo {
  name: string;
  bytes: number;
}

export interface ProviderHealthInfo {
  provider: ActiveProviderId;
  connected: boolean;
  lastSyncedAt: string | null;
  result: 'ok' | 'error' | 'never';
  safetyCopySavedAt: string | null;
}

export interface HealthCheckData {
  checkedAtIso: string;
  backend: 'indexeddb' | 'localStorage';
  flags: {
    assetsMigrated: boolean;
    idbLibrary: boolean;
  };
  legacyBackupKeys: LegacyBackupKeyInfo[];
  counts: {
    liveBooks: number;
    binnedBooks: number;
    purgedBooks: number;
    shelves: number;
    vocab: number;
    quotes: number;
    notes: number;
    readingActivityDays?: number;
    invalidActivityKeys?: number;
  };
  integrity: {
    duplicateBookIds: number;
    duplicateShelfIds: number;
    duplicateVocabIds: number;
    booksWithMissingShelfRefs: number;
    missingLocalCovers: number;
    missingLocalTexts: number;
    inlineDataCovers: number;
    inlineFileContents: number;
    assetsChecked: boolean;
  };
  readBackSample: {
    sampled: number;
    matched: number;
    mismatched: number;
  };
  sizes: {
    libraryBytes: number;
    assetsBytes: number;
    idbUsageBytes: number | null;
    idbQuotaBytes: number | null;
    persisted: boolean | null;
  };
  timing: {
    loadLibraryMs: number | null;
    coverCacheMs: number | null;
    coverIdbMs: number | null;
    recordWriteReadBackMs: number | null;
    recordWriteReadBackVerified: boolean | null;
    longTasksSkippedReason: string;
  };
  syncProviders: ProviderHealthInfo[];
}

export interface HealthCheckReport {
  lines: HealthReportLine[];
  text: string;
  passCount: number;
  warnCount: number;
  failCount: number;
}

const LEGACY_BACKUP_KEYS = [
  'pustak_books_v7_legacy_backup',
  'pustak_shelves_v5_legacy_backup',
  'folio_vocab_v1_legacy_backup',
] as const;

const SAFETY_COPY_DB_NAME = 'pustak_sync_safety_db_v1';
const SAFETY_COPY_STORE_NAME = 'remote_safety_copies';

export const ALL_SYNC_PROVIDERS: ActiveProviderId[] = [
  'gdrive',
  'dropbox',
  'webdav',
  'local_folder',
  'mega',
  's3',
];

export function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'n/a';
  return `${ms.toFixed(2)} ms`;
}

function utf8Bytes(str: string): number {
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length;
}

/**
 * Pure report builder.
 * Never includes book titles, notes, tokens, keys, emails, or URLs/links.
 */
export function buildLibraryHealthReport(data: HealthCheckData): HealthCheckReport {
  const lines: HealthReportLine[] = [];
  const push = (status: HealthLineStatus, section: string, message: string) => {
    lines.push({ status, section, message });
  };

  // 1. Backend, flags, and legacy backup keys
  push(
    data.backend === 'indexeddb' ? 'PASS' : 'WARN',
    'Backend',
    `active=${data.backend}`
  );
  push(
    data.flags.idbLibrary && data.flags.assetsMigrated ? 'PASS' : 'WARN',
    'Flags',
    `pustak_idb_library_v1=${data.flags.idbLibrary ? '1' : 'unset'}, pustak_assets_migrated_v1=${data.flags.assetsMigrated ? '1' : 'unset'}`
  );
  if (data.legacyBackupKeys.length === 0) {
    push('PASS', 'LegacyBackups', 'none');
  } else {
    const summary = data.legacyBackupKeys
      .map((k) => `${k.name} (${formatKb(k.bytes)})`)
      .join(', ');
    push('PASS', 'LegacyBackups', `${data.legacyBackupKeys.length} present: ${summary}`);
  }

  // 2. Counts
  const activitySuffix =
    typeof data.counts.readingActivityDays === 'number'
      ? `, activityDays=${data.counts.readingActivityDays}`
      : '';
  push(
    'PASS',
    'Counts',
    `liveBooks=${data.counts.liveBooks}, binned=${data.counts.binnedBooks}, purged=${data.counts.purgedBooks}, shelves=${data.counts.shelves}, vocab=${data.counts.vocab}, quotes=${data.counts.quotes}, notes=${data.counts.notes}${activitySuffix}`
  );
  if (typeof data.counts.readingActivityDays === 'number') {
    const badKeys = data.counts.invalidActivityKeys ?? 0;
    push(
      badKeys === 0 ? 'PASS' : 'WARN',
      'ReadingActivity',
      `days=${data.counts.readingActivityDays}, invalidKeys=${badKeys}`
    );
  }

  // 3. Integrity
  const totalDups =
    data.integrity.duplicateBookIds +
    data.integrity.duplicateShelfIds +
    data.integrity.duplicateVocabIds;
  push(
    totalDups === 0 ? 'PASS' : 'FAIL',
    'UniqueIDs',
    totalDups === 0
      ? 'all record ids unique'
      : `duplicates books=${data.integrity.duplicateBookIds}, shelves=${data.integrity.duplicateShelfIds}, vocab=${data.integrity.duplicateVocabIds}`
  );
  push(
    data.integrity.booksWithMissingShelfRefs === 0 ? 'PASS' : 'WARN',
    'ShelfRefs',
    data.integrity.booksWithMissingShelfRefs === 0
      ? 'all book shelf references valid'
      : `${data.integrity.booksWithMissingShelfRefs} book(s) reference missing shelf id(s)`
  );
  if (!data.integrity.assetsChecked) {
    push('WARN', 'LocalAssets', 'IndexedDB book_assets unavailable (not checked)');
  } else {
    const missingTotal = data.integrity.missingLocalCovers + data.integrity.missingLocalTexts;
    push(
      missingTotal === 0 ? 'PASS' : 'WARN',
      'LocalAssets',
      `missingCovers=${data.integrity.missingLocalCovers}, missingTexts=${data.integrity.missingLocalTexts}`
    );
  }
  const inlineTotal = data.integrity.inlineDataCovers + data.integrity.inlineFileContents;
  push(
    inlineTotal === 0 ? 'PASS' : 'WARN',
    'InlineHeavy',
    `inlineDataCovers=${data.integrity.inlineDataCovers}, inlineFileContent=${data.integrity.inlineFileContents}`
  );

  // 4. Read-back sample
  const rb = data.readBackSample;
  push(
    rb.mismatched === 0 ? 'PASS' : 'FAIL',
    'ReadBack',
    `sampled=${rb.sampled}, matched=${rb.matched}, mismatched=${rb.mismatched}`
  );

  // 5. Sizes & quota
  const usageStr =
    data.sizes.idbUsageBytes !== null && data.sizes.idbQuotaBytes !== null
      ? `${formatKb(data.sizes.idbUsageBytes)} / ${formatKb(data.sizes.idbQuotaBytes)}`
      : 'n/a';
  const persistedStr =
    data.sizes.persisted === true ? 'yes' : data.sizes.persisted === false ? 'no' : 'unsupported';
  push(
    'PASS',
    'Sizes',
    `library=${formatKb(data.sizes.libraryBytes)}, assets=${formatKb(data.sizes.assetsBytes)}, storageEstimate=${usageStr}, persisted=${persistedStr}`
  );

  // 6. Timing
  push(
    'PASS',
    'TimingLoad',
    `loadLibrary=${formatMs(data.timing.loadLibraryMs)}, coverCache=${formatMs(data.timing.coverCacheMs)}, coverIdb=${formatMs(data.timing.coverIdbMs)}`
  );
  push(
    data.timing.recordWriteReadBackVerified === false ? 'FAIL' : 'PASS',
    'TimingWrite',
    data.timing.recordWriteReadBackMs === null
      ? 'metaLogWriteReadBack=skipped (IndexedDB inactive)'
      : `metaLogWriteReadBack=${formatMs(data.timing.recordWriteReadBackMs)} (verified=${data.timing.recordWriteReadBackVerified ? 'yes' : 'no'})`
  );
  push('WARN', 'TimingScroll', `longTasks(>50ms)=skipped (${data.timing.longTasksSkippedReason})`);

  // 7. Sync providers & safety copies (provider + timestamps/status only)
  for (const p of data.syncProviders) {
    const syncStatus: HealthLineStatus = p.result === 'error' ? 'WARN' : 'PASS';
    const lastSync = p.lastSyncedAt || 'never';
    const safety = p.safetyCopySavedAt ? `present(${p.safetyCopySavedAt})` : 'none';
    push(
      syncStatus,
      `Sync:${p.provider}`,
      `connected=${p.connected ? 'yes' : 'no'}, lastSync=${lastSync}, result=${p.result}, safetyCopy=${safety}`
    );
  }

  let passCount = 0;
  let warnCount = 0;
  let failCount = 0;
  for (const line of lines) {
    if (line.status === 'PASS') passCount += 1;
    else if (line.status === 'WARN') warnCount += 1;
    else failCount += 1;
  }

  const header = `Library Health Check (${data.checkedAtIso}) — PASS:${passCount} WARN:${warnCount} FAIL:${failCount}`;
  const body = lines.map((l) => `[${l.status}] ${l.section}: ${l.message}`).join('\n');

  return {
    lines,
    text: `${header}\n${body}`,
    passCount,
    warnCount,
    failCount,
  };
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function pickRandomSample<T>(items: T[], maxCount: number): T[] {
  if (items.length <= maxCount) return items.slice();
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, maxCount);
}

async function readSafetyCopyDatesReadOnly(): Promise<Map<ActiveProviderId, string>> {
  const result = new Map<ActiveProviderId, string>();
  if (typeof indexedDB === 'undefined') return result;
  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(SAFETY_COPY_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(SAFETY_COPY_STORE_NAME)) {
          d.createObjectStore(SAFETY_COPY_STORE_NAME, { keyPath: 'providerId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open safety copy DB'));
    });
    try {
      if (db.objectStoreNames.contains(SAFETY_COPY_STORE_NAME)) {
        const rows = await new Promise<Array<{ providerId?: string; savedAt?: number }>>(
          (resolve, reject) => {
            const tx = db.transaction(SAFETY_COPY_STORE_NAME, 'readonly');
            const req = tx.objectStore(SAFETY_COPY_STORE_NAME).getAll();
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => reject(req.error || new Error('Failed reading safety copies'));
          }
        );
        for (const row of rows) {
          if (
            row?.providerId &&
            ALL_SYNC_PROVIDERS.includes(row.providerId as ActiveProviderId) &&
            typeof row.savedAt === 'number' &&
            Number.isFinite(row.savedAt)
          ) {
            result.set(row.providerId as ActiveProviderId, new Date(row.savedAt).toISOString());
          }
        }
      }
    } finally {
      if (typeof db.close === 'function') db.close();
    }
  } catch {}
  return result;
}

function countDuplicateIds(items: Array<{ id?: string }>): number {
  const seen = new Set<string>();
  let dups = 0;
  for (const item of items) {
    const id = item?.id || '';
    if (!id) {
      dups += 1;
      continue;
    }
    if (seen.has(id)) dups += 1;
    else seen.add(id);
  }
  return dups;
}

/**
 * Runs a strictly read-only Library Health Check on this device.
 * Does NOT modify, migrate, delete, or write any library records
 * (only writes a tiny `healthCheckLog` metadata entry for write+read-back timing).
 */
export async function runLibraryHealthCheck(): Promise<HealthCheckReport> {
  const checkedAtIso = new Date().toISOString();
  const backend = getLibraryBackend();

  const assetsMigrated =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('pustak_assets_migrated_v1') === '1';
  const idbLibrary =
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('pustak_idb_library_v1') === '1';

  const legacyBackupKeys: LegacyBackupKeyInfo[] = [];
  if (typeof localStorage !== 'undefined') {
    for (const keyName of LEGACY_BACKUP_KEYS) {
      const raw = localStorage.getItem(keyName);
      if (raw !== null) {
        legacyBackupKeys.push({ name: keyName, bytes: utf8Bytes(raw) });
      }
    }
  }

  // Measure library load timing (read-only)
  const loadStart = nowMs();
  let storedBooks: Book[] = [];
  let storedShelves: Shelf[] = [];
  let storedVocab: VocabWord[] = [];
  if (backend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    [storedBooks, storedShelves, storedVocab] = await Promise.all([
      libraryDb.idbGetAllRecords<Book>('books'),
      libraryDb.idbGetAllRecords<Shelf>('shelves'),
      libraryDb.idbGetAllRecords<VocabWord>('vocab'),
    ]);
  } else {
    storedBooks = loadBooks();
    storedShelves = loadShelves();
    storedVocab = loadVocabWords();
  }
  const loadLibraryMs = nowMs() - loadStart;

  const memBooks = loadBooks();
  const memShelves = loadShelves();
  const memVocab = loadVocabWords();

  // Counts
  let liveBooks = 0;
  let binnedBooks = 0;
  let purgedBooks = 0;
  let quotes = 0;
  let notes = 0;
  for (const b of memBooks) {
    if (b.purgedAt) {
      purgedBooks += 1;
    } else if (b.deletedAt) {
      binnedBooks += 1;
    } else {
      liveBooks += 1;
      quotes += b.quotes?.filter((q) => !q.deletedAt && !q.purgedAt).length || 0;
      const hasMainNote = typeof b.notes === 'string' && b.notes.trim().length > 0;
      const liveNoteItems = b.noteItems?.filter((n) => !n.deletedAt && !n.purgedAt).length || 0;
      notes += (hasMainNote ? 1 : 0) + liveNoteItems;
    }
  }
  const liveShelves = memShelves.filter((s) => !s.deletedAt && !s.purgedAt);
  const liveVocab = memVocab.filter((v) => !v.deletedAt && !v.purgedAt);

  // Integrity checks
  const duplicateBookIds = countDuplicateIds(storedBooks);
  const duplicateShelfIds = countDuplicateIds(storedShelves);
  const duplicateVocabIds = countDuplicateIds(storedVocab);

  const validShelfIds = new Set(liveShelves.map((s) => s.id));
  let booksWithMissingShelfRefs = 0;
  let inlineDataCovers = 0;
  let inlineFileContents = 0;
  for (const b of memBooks) {
    if (!b.deletedAt && !b.purgedAt && Array.isArray(b.shelves) && b.shelves.length > 0) {
      if (b.shelves.some((sid) => !validShelfIds.has(sid))) {
        booksWithMissingShelfRefs += 1;
      }
    }
    if (isDataCoverUrl(b.coverUrl)) inlineDataCovers += 1;
    if (typeof b.fileContent === 'string' && b.fileContent.length > 0) inlineFileContents += 1;
  }

  const assetInspection = await inspectBookAssetsReadOnly();
  let missingLocalCovers = 0;
  let missingLocalTexts = 0;
  let sampleLocalCoverBookId: string | null = null;
  for (const b of memBooks) {
    if (b.purgedAt) continue;
    if (b.hasLocalCover) {
      if (assetInspection.available && !assetInspection.keys.has(`${b.id}:cover`)) {
        missingLocalCovers += 1;
      } else if (!sampleLocalCoverBookId && assetInspection.keys.has(`${b.id}:cover`)) {
        sampleLocalCoverBookId = b.id;
      }
    }
    if (b.hasLocalText && assetInspection.available && !assetInspection.keys.has(`${b.id}:text`)) {
      missingLocalTexts += 1;
    }
  }

  // Read-back sample (up to 20 random records across books, shelves, vocab)
  type SampleItem = { store: libraryDb.LibraryStoreName; record: { id: string } };
  const allCandidates: SampleItem[] = [
    ...memBooks.map((record) => ({ store: 'books' as const, record })),
    ...storedShelves.map((record) => ({ store: 'shelves' as const, record })),
    ...memVocab.map((record) => ({ store: 'vocab' as const, record })),
  ];
  const sample = pickRandomSample(allCandidates, 20);
  let matched = 0;
  let mismatched = 0;

  if (backend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    const byStore: Record<libraryDb.LibraryStoreName, Array<{ id: string }>> = {
      books: [],
      shelves: [],
      vocab: [],
    };
    for (const s of sample) byStore[s.store].push(s.record);

    for (const storeName of ['books', 'shelves', 'vocab'] as const) {
      const records = byStore[storeName];
      if (records.length === 0) continue;
      const map = await libraryDb.idbGetRecordsByIds<{ id: string }>(
        storeName,
        records.map((r) => r.id)
      );
      for (const rec of records) {
        const readBack = map.get(rec.id);
        if (readBack && JSON.stringify(readBack).length === JSON.stringify(rec).length) {
          matched += 1;
        } else {
          mismatched += 1;
        }
      }
    }
  } else {
    const storedMap = {
      books: new Map(storedBooks.map((r) => [r.id, r])),
      shelves: new Map(storedShelves.map((r) => [r.id, r])),
      vocab: new Map(storedVocab.map((r) => [r.id, r])),
    };
    for (const item of sample) {
      const readBack = storedMap[item.store].get(item.record.id);
      if (readBack && JSON.stringify(readBack).length === JSON.stringify(item.record).length) {
        matched += 1;
      } else {
        mismatched += 1;
      }
    }
  }

  // Sizes & storage estimate
  const libMetrics = await getLibraryStorageMetrics();
  const persisted = await getStoragePersistenceStatus();
  let idbUsageBytes: number | null = null;
  let idbQuotaBytes: number | null = null;
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') idbUsageBytes = est.usage;
      if (typeof est.quota === 'number') idbQuotaBytes = est.quota;
    } catch {}
  }

  // Cover lookup timing (IndexedDB vs LRU cache)
  let coverIdbMs: number | null = null;
  let coverCacheMs: number | null = null;
  if (sampleLocalCoverBookId) {
    const idbStart = nowMs();
    await getBookCover(sampleLocalCoverBookId, { bypassCache: true });
    coverIdbMs = nowMs() - idbStart;

    // Warm cache if not already cached (read-only) then measure cache hit
    if (getCachedBookCover(sampleLocalCoverBookId) === undefined) {
      await getBookCover(sampleLocalCoverBookId);
    }
    const cacheStart = nowMs();
    getCachedBookCover(sampleLocalCoverBookId);
    coverCacheMs = nowMs() - cacheStart;
  }

  // Timing: 1 record write + read-back strictly into the non-library `meta` result log key
  let recordWriteReadBackMs: number | null = null;
  let recordWriteReadBackVerified: boolean | null = null;
  if (backend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    try {
      const logRecord = {
        key: 'healthCheckLog',
        checkedAt: checkedAtIso,
        backend,
        sampled: sample.length,
      };
      const expectedLen = JSON.stringify(logRecord).length;
      const wStart = nowMs();
      await libraryDb.idbSetMeta(logRecord);
      const readLog = await libraryDb.idbGetMeta<typeof logRecord>('healthCheckLog');
      recordWriteReadBackMs = nowMs() - wStart;
      recordWriteReadBackVerified = Boolean(readLog && JSON.stringify(readLog).length === expectedLen);
    } catch {
      recordWriteReadBackVerified = false;
    }
  }

  // Sync providers & safety copies (strictly provider + date/status only)
  const providerStatuses = loadProviderStatuses();
  const safetyDates = await readSafetyCopyDatesReadOnly();
  const syncProviders: ProviderHealthInfo[] = ALL_SYNC_PROVIDERS.map((provider) => {
    const status = providerStatuses[provider];
    const hasError = Boolean(status?.lastError);
    const hasSynced = Boolean(status?.lastSyncedAt);
    const result: 'ok' | 'error' | 'never' = hasError ? 'error' : hasSynced ? 'ok' : 'never';
    return {
      provider,
      connected: Boolean(status?.connected),
      lastSyncedAt: status?.lastSyncedAt || null,
      result,
      safetyCopySavedAt: safetyDates.get(provider) || null,
    };
  });

  // Reading activity days check (read-only)
  let readingActivityDays = 0;
  let invalidActivityKeys = 0;
  try {
    const activityRows =
      backend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()
        ? await libraryDb.idbGetAllReadingActivity()
        : getReadingActivityList();
    readingActivityDays = activityRows.length;
    for (const row of activityRows) {
      if (!isValidLocalDateKey(row?.date)) invalidActivityKeys += 1;
    }
  } catch {}

  return buildLibraryHealthReport({
    checkedAtIso,
    backend,
    flags: { assetsMigrated, idbLibrary },
    legacyBackupKeys,
    counts: {
      liveBooks,
      binnedBooks,
      purgedBooks,
      shelves: liveShelves.length,
      vocab: liveVocab.length,
      quotes,
      notes,
      readingActivityDays,
      invalidActivityKeys,
    },
    integrity: {
      duplicateBookIds,
      duplicateShelfIds,
      duplicateVocabIds,
      booksWithMissingShelfRefs,
      missingLocalCovers,
      missingLocalTexts,
      inlineDataCovers,
      inlineFileContents,
      assetsChecked: assetInspection.available,
    },
    readBackSample: {
      sampled: sample.length,
      matched,
      mismatched,
    },
    sizes: {
      libraryBytes: libMetrics.totalBytes,
      assetsBytes: assetInspection.assetBytes + assetInspection.fileBytes,
      idbUsageBytes,
      idbQuotaBytes,
      persisted,
    },
    timing: {
      loadLibraryMs,
      coverCacheMs,
      coverIdbMs,
      recordWriteReadBackMs,
      recordWriteReadBackVerified,
      longTasksSkippedReason: '3s automated list scroll skipped inside Settings modal',
    },
    syncProviders,
  });
}
