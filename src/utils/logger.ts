import {
  APP_VERSION,
  DiagnosticDetails,
  DiagnosticLogEntry,
  ERROR_FIX_SUGGESTIONS,
  LOG_MAX_BYTES,
  LOG_MAX_ENTRIES,
  LogArea,
  LogLevel,
  clearSensitiveDiagnosticTermsForTests,
  enforceLogBufferLimits,
  extractSensitiveDetailValues,
  formatDiagnosticsReport,
  getSuggestedFixForCode,
  redactDiagnosticString,
  registerSensitiveDiagnosticTerms,
  sanitizeLogDetails,
  type DiagnosticsSummaryInput,
} from './diagnosticsRedaction';

export {
  APP_VERSION,
  ERROR_FIX_SUGGESTIONS,
  LOG_MAX_BYTES,
  LOG_MAX_ENTRIES,
  clearSensitiveDiagnosticTermsForTests,
  enforceLogBufferLimits,
  formatDiagnosticsReport,
  getSuggestedFixForCode,
  redactDiagnosticString,
  registerSensitiveDiagnosticTerms,
  sanitizeLogDetails,
};

export type {
  DiagnosticDetails,
  DiagnosticLogEntry,
  DiagnosticsSummaryInput,
  LogArea,
  LogLevel,
};

const DIAGNOSTICS_DB_NAME = 'pustak_diagnostics_db_v1';
const DIAGNOSTICS_DB_VERSION = 1;
const LOGS_STORE = 'logs';
const BATCH_FLUSH_DELAY_MS = 250;
const DAY_MS = 24 * 60 * 60 * 1000;

let logSeq = 0;
let memoryEntries: DiagnosticLogEntry[] = [];
let pendingBatch: DiagnosticLogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeFlushPromise: Promise<void> | null = null;
let dbLoaded = false;
let dbLoadPromise: Promise<DiagnosticLogEntry[]> | null = null;
let lifecycleHooked = false;

const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function makeLogId(now: number): string {
  logSeq = (logSeq + 1) % 100000;
  return `log_${now.toString(36)}_${logSeq.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDiagnosticsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DIAGNOSTICS_DB_NAME, DIAGNOSTICS_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LOGS_STORE)) {
        const store = db.createObjectStore(LOGS_STORE, { keyPath: 'id' });
        store.createIndex('time', 'time', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open diagnostics DB'));
  });
}

function installLifecycleHooks(): void {
  if (lifecycleHooked) return;
  lifecycleHooked = true;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void flushLogs().catch(() => {});
      }
    });
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', () => {
      void flushLogs().catch(() => {});
    });
  }
}

export async function loadLogsFromDb(): Promise<DiagnosticLogEntry[]> {
  if (dbLoaded) return memoryEntries.slice();
  if (dbLoadPromise) return dbLoadPromise;

  dbLoadPromise = (async () => {
    installLifecycleHooks();
    if (!isIndexedDbAvailable()) {
      dbLoaded = true;
      return memoryEntries.slice();
    }
    let db: IDBDatabase | null = null;
    try {
      db = await openDiagnosticsDb();
      const stored = await new Promise<DiagnosticLogEntry[]>((resolve, reject) => {
        const tx = db!.transaction(LOGS_STORE, 'readonly');
        const store = tx.objectStore(LOGS_STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('Failed to read diagnostic logs'));
      });
      // Merge stored entries with any entries logged synchronously before DB load finished
      const byId = new Map<string, DiagnosticLogEntry>();
      for (const e of stored) {
        if (e && typeof e.id === 'string') byId.set(e.id, e);
      }
      for (const e of memoryEntries) {
        byId.set(e.id, e);
      }
      memoryEntries = enforceLogBufferLimits(Array.from(byId.values()), LOG_MAX_ENTRIES, LOG_MAX_BYTES);
      dbLoaded = true;
      notifyListeners();
      return memoryEntries.slice();
    } catch {
      dbLoaded = true;
      return memoryEntries.slice();
    } finally {
      try {
        db?.close();
      } catch {}
    }
  })();

  try {
    return await dbLoadPromise;
  } finally {
    dbLoadPromise = null;
  }
}

async function flushBatchUnlocked(batch: DiagnosticLogEntry[]): Promise<void> {
  if (batch.length === 0 || !isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDiagnosticsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(LOGS_STORE, 'readwrite');
      const store = tx.objectStore(LOGS_STORE);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        const existing = Array.isArray(getAllReq.result) ? (getAllReq.result as DiagnosticLogEntry[]) : [];
        const combinedMap = new Map<string, DiagnosticLogEntry>();
        for (const e of existing) {
          if (e && typeof e.id === 'string') combinedMap.set(e.id, e);
        }
        for (const e of batch) {
          combinedMap.set(e.id, e);
        }

        const merged = Array.from(combinedMap.values());
        const kept = enforceLogBufferLimits(merged, LOG_MAX_ENTRIES, LOG_MAX_BYTES);
        const keptIds = new Set(kept.map((k) => k.id));

        for (const e of existing) {
          if (e && typeof e.id === 'string' && !keptIds.has(e.id)) {
            store.delete(e.id);
          }
        }
        for (const e of batch) {
          if (keptIds.has(e.id)) {
            store.put(e);
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to flush diagnostic logs'));
      tx.onabort = () => reject(tx.error || new Error('Diagnostic log flush aborted'));
    });
  } catch {
    // Diagnostics persistence must never crash the app
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

export async function flushLogs(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeFlushPromise) {
    await activeFlushPromise;
  }
  if (pendingBatch.length === 0) return;

  const batchToWrite = pendingBatch.splice(0, pendingBatch.length);
  const run = flushBatchUnlocked(batchToWrite);
  activeFlushPromise = run;
  try {
    await run;
  } finally {
    if (activeFlushPromise === run) {
      activeFlushPromise = null;
    }
    if (pendingBatch.length > 0) {
      scheduleBatchFlush();
    }
  }
}

function scheduleBatchFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushLogs().catch(() => {});
  }, BATCH_FLUSH_DELAY_MS);
}

function scrubExplicitSensitiveTerms(message: string, rawDetails?: Record<string, unknown> | null): string {
  const secretValues = extractSensitiveDetailValues(rawDetails);
  let out = message;
  for (const val of secretValues) {
    if (out.toLowerCase().includes(val.toLowerCase())) {
      const escaped = val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(escaped, 'gi'), '[redacted-text]');
    }
  }
  return out;
}

export function logDiagnostic(
  level: LogLevel,
  area: LogArea,
  code: string,
  message: string,
  details?: Record<string, unknown> | null
): DiagnosticLogEntry {
  installLifecycleHooks();
  const now = Date.now();
  const safeCode = redactDiagnosticString(code || 'EVENT', 48).toUpperCase().replace(/\s+/g, '_') || 'EVENT';
  const preScrubbed = scrubExplicitSensitiveTerms(message || '', details);
  const safeMessage = redactDiagnosticString(preScrubbed, 240);
  const safeDetails = sanitizeLogDetails(details);

  const entry: DiagnosticLogEntry = {
    id: makeLogId(now),
    time: now,
    level,
    area,
    code: safeCode,
    message: safeMessage,
    ...(safeDetails ? { details: safeDetails } : {}),
  };

  memoryEntries = enforceLogBufferLimits([...memoryEntries, entry], LOG_MAX_ENTRIES, LOG_MAX_BYTES);
  pendingBatch.push(entry);
  scheduleBatchFlush();
  notifyListeners();
  return entry;
}

export const logger = {
  log: logDiagnostic,
  debug: (area: LogArea, code: string, message: string, details?: Record<string, unknown> | null) =>
    logDiagnostic('debug', area, code, message, details),
  info: (area: LogArea, code: string, message: string, details?: Record<string, unknown> | null) =>
    logDiagnostic('info', area, code, message, details),
  warn: (area: LogArea, code: string, message: string, details?: Record<string, unknown> | null) =>
    logDiagnostic('warn', area, code, message, details),
  error: (area: LogArea, code: string, message: string, details?: Record<string, unknown> | null) =>
    logDiagnostic('error', area, code, message, details),
  flush: flushLogs,
  load: loadLogsFromDb,
};

export function getLogs(filter?: { level?: LogLevel | 'all'; area?: LogArea | 'all' }): DiagnosticLogEntry[] {
  const levelFilter = filter?.level && filter.level !== 'all' ? filter.level : null;
  const areaFilter = filter?.area && filter.area !== 'all' ? filter.area : null;
  return memoryEntries
    .filter((entry) => {
      if (levelFilter && entry.level !== levelFilter) return false;
      if (areaFilter && entry.area !== areaFilter) return false;
      return true;
    })
    .slice()
    .sort((a, b) => b.time - a.time);
}

export function getDiagnosticsStats(now = Date.now()): {
  total: number;
  errorCount24h: number;
  longTaskCount: number;
} {
  const cutoff = now - DAY_MS;
  let errorCount24h = 0;
  let longTaskCount = 0;
  for (const e of memoryEntries) {
    if (e.level === 'error' && e.time >= cutoff) errorCount24h++;
    if (e.area === 'perf' && e.code === 'LONG_TASK') longTaskCount++;
  }
  return {
    total: memoryEntries.length,
    errorCount24h,
    longTaskCount,
  };
}

export function subscribeDiagnosticLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function clearDiagnosticLogs(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingBatch = [];
  memoryEntries = [];
  notifyListeners();

  if (activeFlushPromise) {
    try {
      await activeFlushPromise;
    } catch {}
  }

  if (!isIndexedDbAvailable()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDiagnosticsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(LOGS_STORE, 'readwrite');
      tx.objectStore(LOGS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to clear diagnostic logs'));
    });
  } catch {
  } finally {
    try {
      db?.close();
    } catch {}
  }
}

/**
 * Triggers a client-side file download using the same Blob + <a download> method
 * used by SettingsModal CSV/Markdown exports.
 */
export function exportDiagnosticsTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function resetLoggerForTests(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingBatch = [];
  memoryEntries = [];
  dbLoaded = false;
  dbLoadPromise = null;
  clearSensitiveDiagnosticTermsForTests();
  if (activeFlushPromise) {
    try {
      await activeFlushPromise;
    } catch {}
    activeFlushPromise = null;
  }
  if (isIndexedDbAvailable()) {
    await new Promise<void>((resolve) => {
      try {
        const req = indexedDB.deleteDatabase(DIAGNOSTICS_DB_NAME);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}
