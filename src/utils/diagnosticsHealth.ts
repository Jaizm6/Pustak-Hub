import * as libraryDb from './libraryDb';
import { logger } from './logger';
import {
  getIdbLibraryLoadFailure,
  getLibraryBackend,
  getLibraryStorageMetrics,
  getStoragePersistenceStatus,
  loadBooks,
  loadShelves,
} from './storage';
import { formatKb, type HealthReportLine } from './libraryHealthCheck';

export interface SelfTestLine {
  name: string;
  status: 'PASS' | 'FAIL';
  detail: string;
  durationMs?: number;
}

export interface DiagnosticsSelfTestResult {
  ranAtIso: string;
  lines: SelfTestLine[];
  passCount: number;
  failCount: number;
}

export interface StartupLightHealthResult {
  checkedAtIso: string;
  failLines: HealthReportLine[];
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export interface LightStartupEvaluationInput {
  idbLoadFailed: boolean;
  idbLoadError?: string;
  duplicateBookIds: number;
  duplicateShelfIds: number;
  storageAvailable: boolean;
  quotaUsageRatio: number | null;
}

export function evaluateLightStartupHealth(input: LightStartupEvaluationInput): HealthReportLine[] {
  const fails: HealthReportLine[] = [];

  if (input.idbLoadFailed) {
    fails.push({
      status: 'FAIL',
      section: 'Storage',
      message: `IndexedDB library failed to load (${input.idbLoadError || 'read error'}).`,
    });
  }

  if (!input.storageAvailable) {
    fails.push({
      status: 'FAIL',
      section: 'Storage',
      message: 'Browser local storage is unavailable; changes may not persist.',
    });
  }

  if (input.duplicateBookIds > 0) {
    fails.push({
      status: 'FAIL',
      section: 'Integrity',
      message: `Found ${input.duplicateBookIds} duplicate book ID(s) in library.`,
    });
  }

  if (input.duplicateShelfIds > 0) {
    fails.push({
      status: 'FAIL',
      section: 'Integrity',
      message: `Found ${input.duplicateShelfIds} duplicate shelf ID(s) in library.`,
    });
  }

  if (input.quotaUsageRatio !== null && input.quotaUsageRatio >= 0.95) {
    fails.push({
      status: 'FAIL',
      section: 'Quota',
      message: `Storage usage is critically high (${Math.round(input.quotaUsageRatio * 100)}%). Free space or export a backup.`,
    });
  }

  return fails;
}

export async function runLightStartupHealthCheck(): Promise<StartupLightHealthResult> {
  const checkedAtIso = new Date().toISOString();
  const idbFailure = getIdbLibraryLoadFailure();

  let storageAvailable = true;
  try {
    if (typeof localStorage === 'undefined') {
      storageAvailable = false;
    } else {
      const testKey = '__pustak_ls_probe__';
      localStorage.setItem(testKey, '1');
      if (localStorage.getItem(testKey) !== '1') storageAvailable = false;
      localStorage.removeItem(testKey);
    }
  } catch {
    storageAvailable = false;
  }

  let rawBooks: Array<{ id?: string }> = [];
  let rawShelves: Array<{ id?: string }> = [];
  const backend = getLibraryBackend();
  if (backend === 'indexeddb' && libraryDb.isLibraryIdbAvailable()) {
    try {
      const [idbBooks, idbShelves] = await Promise.all([
        libraryDb.idbGetAllRecords<{ id?: string }>('books'),
        libraryDb.idbGetAllRecords<{ id?: string }>('shelves'),
      ]);
      rawBooks = idbBooks;
      rawShelves = idbShelves;
    } catch {
      rawBooks = loadBooks();
      rawShelves = loadShelves();
    }
  } else if (typeof localStorage !== 'undefined') {
    const parseRaw = (key: string): Array<{ id?: string }> => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    rawBooks = parseRaw('pustak_books_v7');
    rawShelves = parseRaw('pustak_shelves_v5');
  }

  const countDuplicates = (items: Array<{ id?: string }>): number => {
    const seen = new Set<string>();
    let dups = 0;
    for (const item of items) {
      if (!item?.id) continue;
      if (seen.has(item.id)) dups++;
      else seen.add(item.id);
    }
    return dups;
  };

  let quotaUsageRatio: number | null = null;
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
        quotaUsageRatio = est.usage / est.quota;
      }
    } catch {}
  }

  const failLines = evaluateLightStartupHealth({
    idbLoadFailed: idbFailure.failed,
    idbLoadError: idbFailure.error,
    duplicateBookIds: countDuplicates(rawBooks),
    duplicateShelfIds: countDuplicates(rawShelves),
    storageAvailable,
    quotaUsageRatio,
  });

  for (const line of failLines) {
    logger.error('startup', 'STARTUP_HEALTH_FAIL', line.message, {
      section: line.section,
      backend: getLibraryBackend(),
    });
  }

  return { checkedAtIso, failLines };
}

export async function runDiagnosticsSelfTest(): Promise<DiagnosticsSelfTestResult> {
  const ranAtIso = new Date().toISOString();
  const lines: SelfTestLine[] = [];

  // 1. IndexedDB available
  const idbAvail = libraryDb.isLibraryIdbAvailable();
  lines.push({
    name: 'IndexedDB Available',
    status: idbAvail ? 'PASS' : 'FAIL',
    detail: idbAvail ? 'indexedDB API available' : 'indexedDB unavailable (running fallback)',
  });

  // 2. Write + read-back a test record
  const writeStart = nowMs();
  let writePass = false;
  let writeDetail = '';
  const testToken = `self_test_${Date.now().toString(36)}`;
  if (idbAvail) {
    try {
      const payload = { key: 'diagnosticsSelfTest', token: testToken, checkedAt: ranAtIso };
      await libraryDb.idbSetMeta(payload);
      const readBack = await libraryDb.idbGetMeta<typeof payload>('diagnosticsSelfTest');
      writePass = Boolean(readBack && readBack.token === testToken);
      writeDetail = writePass ? 'IndexedDB meta write & read-back verified' : 'Read-back mismatch';
    } catch (err) {
      writePass = false;
      writeDetail = err instanceof Error ? err.message : 'IndexedDB write failed';
    }
  } else if (typeof localStorage !== 'undefined') {
    try {
      const k = '__pustak_diag_selftest__';
      localStorage.setItem(k, testToken);
      const readBack = localStorage.getItem(k);
      localStorage.removeItem(k);
      writePass = readBack === testToken;
      writeDetail = writePass ? 'localStorage write & read-back verified' : 'Read-back mismatch';
    } catch (err) {
      writePass = false;
      writeDetail = err instanceof Error ? err.message : 'localStorage write failed';
    }
  } else {
    writeDetail = 'No writable storage backend';
  }
  const writeMs = Math.round(nowMs() - writeStart);
  lines.push({
    name: 'Write & Read-Back Test',
    status: writePass ? 'PASS' : 'FAIL',
    detail: `${writeDetail} (${writeMs} ms)`,
    durationMs: writeMs,
  });

  // 3. Load timing
  const loadStart = nowMs();
  let loadPass = false;
  let loadDetail = '';
  try {
    const metrics = await getLibraryStorageMetrics();
    const loadMs = Math.round(nowMs() - loadStart);
    loadPass = true;
    loadDetail = `${metrics.backend} metrics loaded (${metrics.totalRecords} records, ${loadMs} ms)`;
    lines.push({
      name: 'Load Timing',
      status: 'PASS',
      detail: loadDetail,
      durationMs: loadMs,
    });
  } catch (err) {
    const loadMs = Math.round(nowMs() - loadStart);
    lines.push({
      name: 'Load Timing',
      status: 'FAIL',
      detail: err instanceof Error ? err.message : 'Failed to read library timing',
      durationMs: loadMs,
    });
    loadPass = false;
  }

  // 4. Quota check
  let quotaPass = false;
  let quotaDetail = 'Quota API unsupported';
  if (
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.estimate === 'function'
  ) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && est.quota > 0) {
        const usage = typeof est.usage === 'number' ? est.usage : 0;
        const pct = Math.round((usage / est.quota) * 100);
        quotaPass = pct < 95;
        quotaDetail = `${formatKb(usage)} used of ${formatKb(est.quota)} (${pct}%)`;
      } else {
        quotaPass = false;
        quotaDetail = 'Storage quota reported 0 bytes';
      }
    } catch (err) {
      quotaPass = false;
      quotaDetail = err instanceof Error ? err.message : 'Quota estimate failed';
    }
  }
  lines.push({
    name: 'Storage Quota',
    status: quotaPass ? 'PASS' : 'FAIL',
    detail: quotaDetail,
  });

  // 5. Persistent storage
  const persisted = await getStoragePersistenceStatus();
  lines.push({
    name: 'Persistent Storage',
    status: persisted === true ? 'PASS' : 'FAIL',
    detail:
      persisted === true
        ? 'granted (yes)'
        : persisted === false
          ? 'not granted (no)'
          : 'unsupported on this browser',
  });

  const passCount = lines.filter((l) => l.status === 'PASS').length;
  const failCount = lines.length - passCount;

  if (failCount > 0 || !loadPass || !writePass) {
    logger.warn('storage', 'SELF_TEST_FAIL', `Diagnostics self-test: ${passCount} PASS, ${failCount} FAIL`, {
      passCount,
      failCount,
    });
  } else {
    logger.info('storage', 'SELF_TEST_OK', `Diagnostics self-test: ${passCount}/${lines.length} PASS`, {
      passCount,
      failCount,
    });
  }

  return { ranAtIso, lines, passCount, failCount };
}
