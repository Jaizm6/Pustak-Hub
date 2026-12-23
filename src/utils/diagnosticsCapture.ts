import {
  APP_VERSION,
  DiagnosticsSummaryInput,
  getDiagnosticsStats,
  logger,
} from './logger';
import {
  getLibraryBackend,
  getLibraryStorageMetrics,
  getStoragePersistenceStatus,
} from './storage';
import { ALL_SYNC_PROVIDERS } from './libraryHealthCheck';
import { loadProviderStatuses } from './syncStorage';

let activeScreenName = 'library:dashboard';
let startupRecorded = false;
let globalCaptureInstalled = false;
let measuredMainChunkBytes: number | null = null;
let mainChunkLogged = false;
let recordedStartupMs: number | null = null;
let pendingBookOpenStartMs: number | null = null;
let recordedFirstBookOpenMs: number | null = null;
const cleanupCallbacks: Array<() => void> = [];

export function setActiveScreenName(name: string): void {
  const clean = (name || '').trim();
  if (clean) {
    activeScreenName = clean.slice(0, 64);
  }
}

export function getActiveScreenName(): string {
  return activeScreenName;
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    if (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014) {
      return true;
    }
  }
  if (err instanceof Error) {
    if (err.name === 'QuotaExceededError') return true;
    if (/quota\s*exceeded|storage\s*full|ns_error_dom_quota_reached/i.test(err.message)) {
      return true;
    }
  }
  if (typeof err === 'string' && /quota\s*exceeded/i.test(err)) {
    return true;
  }
  return false;
}

export function measureMainChunkSizeBytes(): number | null {
  if (measuredMainChunkBytes !== null) return measuredMainChunkBytes;
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return null;
  }
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const entry of entries) {
      if (!entry || typeof entry.name !== 'string') continue;
      if (/\/assets\/index-[^/?#]+\.js(?:[?#]|$)/i.test(entry.name)) {
        const size = entry.decodedBodySize || entry.encodedBodySize || entry.transferSize || 0;
        if (size > 0) {
          measuredMainChunkBytes = size;
          return size;
        }
      }
    }
  } catch {
    // Ignore unsupported performance API errors
  }
  return null;
}

export function recordMainChunkSizeIfAvailable(): void {
  if (mainChunkLogged) return;
  const bytes = measureMainChunkSizeBytes();
  if (bytes === null) return;
  mainChunkLogged = true;
  const kb = Math.round((bytes / 1024) * 10) / 10;
  logger.info('perf', 'MAIN_CHUNK_SIZE', `Main bundle chunk measured (${kb} kB)`, {
    mainChunkBytes: bytes,
    mainChunkKb: kb,
  });
}

export function markBookOpenStart(): void {
  if (recordedFirstBookOpenMs !== null) return;
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    pendingBookOpenStartMs = performance.now();
  } else {
    pendingBookOpenStartMs = Date.now();
  }
}

export function recordFirstBookOpenIfPending(bookId?: string): number | null {
  if (recordedFirstBookOpenMs !== null) return recordedFirstBookOpenMs;
  if (pendingBookOpenStartMs === null) return null;
  const now =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const elapsed = Math.max(0, Math.round(now - pendingBookOpenStartMs));
  pendingBookOpenStartMs = null;
  recordedFirstBookOpenMs = elapsed;
  logger.info('perf', 'BOOK_FIRST_OPEN', `First book opened in ${elapsed} ms`, {
    ...(bookId ? { bookId } : {}),
    durationMs: elapsed,
    firstBookOpenMs: elapsed,
    activeScreen: activeScreenName,
  });
  return elapsed;
}

export function markTabSwitchStart(from: string, to: string): void {
  if (!import.meta.env?.DEV) return;
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  try {
    performance.mark(`pustak:tab-switch-start:${from}->${to}`);
  } catch {
    // Ignore unsupported performance API errors
  }
}

export function recordTabSwitchEnd(from: string, to: string): number | null {
  if (!import.meta.env?.DEV) return null;
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return null;
  const startMark = `pustak:tab-switch-start:${from}->${to}`;
  const endMark = `pustak:tab-switch-end:${from}->${to}`;
  const measureName = `pustak:tab-switch:${from}->${to}`;
  try {
    performance.mark(endMark);
    let durationMs = 0;
    if (typeof performance.measure === 'function') {
      const m = performance.measure(measureName, startMark, endMark);
      durationMs = Math.max(0, Math.round(m.duration));
    }
    performance.clearMarks?.(startMark);
    performance.clearMarks?.(endMark);
    performance.clearMeasures?.(measureName);
    logger.info('perf', 'TAB_SWITCH', `Tab switch ${from} → ${to} (${durationMs} ms)`, {
      from,
      to,
      durationMs,
    });
    return durationMs;
  } catch {
    return null;
  }
}

export function getCapturedPerfMetrics(): {
  mainChunkBytes: number | null;
  mainChunkKb: number | null;
  startupMs: number | null;
  firstBookOpenMs: number | null;
} {
  const bytes = measureMainChunkSizeBytes();
  return {
    mainChunkBytes: bytes,
    mainChunkKb: bytes !== null ? Math.round((bytes / 1024) * 10) / 10 : null,
    startupMs: recordedStartupMs,
    firstBookOpenMs: recordedFirstBookOpenMs,
  };
}

export function recordAppStartup(
  durationMs: number,
  backend: 'indexeddb' | 'localStorage',
  activeScreen?: string
): void {
  if (startupRecorded) return;
  startupRecorded = true;
  if (activeScreen && activeScreen.trim()) {
    activeScreenName = activeScreen.trim().slice(0, 64);
  }
  const roundedMs = Math.max(0, Math.round(durationMs));
  recordedStartupMs = roundedMs;
  const chunkBytes = measureMainChunkSizeBytes();
  const chunkKb = chunkBytes !== null ? Math.round((chunkBytes / 1024) * 10) / 10 : null;
  if (chunkBytes !== null) {
    mainChunkLogged = true;
  }
  logger.info('startup', 'APP_START', `App started (v${APP_VERSION}) in ${roundedMs} ms`, {
    version: APP_VERSION,
    durationMs: roundedMs,
    startupMs: roundedMs,
    ...(chunkBytes !== null ? { mainChunkBytes: chunkBytes, mainChunkKb: chunkKb } : {}),
    backend,
    activeScreen: activeScreenName,
  });
  if (chunkBytes === null && typeof setTimeout === 'function') {
    setTimeout(() => {
      recordMainChunkSizeIfAvailable();
    }, 450);
  }
}

export function installGlobalDiagnosticsCapture(): () => void {
  if (globalCaptureInstalled || typeof window === 'undefined') {
    return () => {};
  }
  globalCaptureInstalled = true;

  const isIgnoredDevWebSocketError = (msg: string): boolean =>
    Boolean(import.meta.env?.DEV) && /WebSocket closed without opened/i.test(msg);

  const handleWindowError = (event: ErrorEvent) => {
    const rawMsg = event?.message || event?.error?.message || 'Uncaught runtime error';
    if (/ResizeObserver loop/i.test(rawMsg)) return;
    if (isIgnoredDevWebSocketError(rawMsg)) return;
    const isQuota = isQuotaExceededError(event?.error) || isQuotaExceededError(rawMsg);
    logger.error(
      isQuota ? 'storage' : 'ui',
      isQuota ? 'IDB_QUOTA_EXCEEDED' : 'WINDOW_ERROR',
      rawMsg,
      {
        activeScreen: activeScreenName,
        line: typeof event?.lineno === 'number' ? event.lineno : 0,
        col: typeof event?.colno === 'number' ? event.colno : 0,
      }
    );
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event?.reason;
    const rawMsg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    if (isIgnoredDevWebSocketError(rawMsg)) return;
    const isQuota = isQuotaExceededError(reason) || isQuotaExceededError(rawMsg);
    logger.error(
      isQuota ? 'storage' : 'ui',
      isQuota ? 'IDB_QUOTA_EXCEEDED' : 'UNHANDLED_REJECTION',
      rawMsg,
      {
        activeScreen: activeScreenName,
      }
    );
  };

  window.addEventListener('error', handleWindowError);
  window.addEventListener('unhandledrejection', handleUnhandledRejection);
  cleanupCallbacks.push(() => {
    window.removeEventListener('error', handleWindowError);
    window.removeEventListener('unhandledrejection', handleUnhandledRejection);
  });

  // Long Tasks (> 50 ms) via PerformanceObserver
  if (typeof PerformanceObserver !== 'undefined') {
    const supported = (PerformanceObserver as unknown as { supportedEntryTypes?: string[] })
      .supportedEntryTypes;

    if (!supported || supported.includes('longtask')) {
      try {
        const longTaskObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration > 50) {
              logger.warn('perf', 'LONG_TASK', `Long task (${Math.round(entry.duration)} ms) on ${activeScreenName}`, {
                activeScreen: activeScreenName,
                durationMs: Math.round(entry.duration),
              });
            }
          }
        });
        longTaskObserver.observe({ entryTypes: ['longtask'] });
        cleanupCallbacks.push(() => longTaskObserver.disconnect());
      } catch {}
    }

    // Slow taps (> 200 ms input delay) via Event Timing API / first-input
    let lastSlowTapLoggedAt = 0;
    const recordSlowTap = (delayMs: number, durationMs: number, kind: string) => {
      const now = Date.now();
      if (now - lastSlowTapLoggedAt < 500) return;
      lastSlowTapLoggedAt = now;
      logger.warn(
        'perf',
        'SLOW_TAP',
        `Slow tap (${Math.round(delayMs)} ms delay) on ${activeScreenName}`,
        {
          activeScreen: activeScreenName,
          delayMs: Math.round(delayMs),
          durationMs: Math.round(durationMs),
          kind,
        }
      );
    };

    if (supported?.includes('event')) {
      try {
        const eventObserver = new PerformanceObserver((list) => {
          for (const rawEntry of list.getEntries()) {
            const entry = rawEntry as PerformanceEntry & {
              processingStart?: number;
              name?: string;
            };
            const name = entry.name || '';
            if (name !== 'pointerdown' && name !== 'pointerup' && name !== 'click' && name !== 'touchstart') {
              continue;
            }
            const inputDelay =
              typeof entry.processingStart === 'number'
                ? entry.processingStart - entry.startTime
                : entry.duration;
            if (inputDelay > 200) {
              recordSlowTap(inputDelay, entry.duration, name);
            }
          }
        });
        eventObserver.observe({ type: 'event', durationThreshold: 104 } as PerformanceObserverInit);
        cleanupCallbacks.push(() => eventObserver.disconnect());
      } catch {}
    } else if (!supported || supported.includes('first-input')) {
      try {
        const firstInputObserver = new PerformanceObserver((list) => {
          for (const rawEntry of list.getEntries()) {
            const entry = rawEntry as PerformanceEntry & { processingStart?: number };
            const inputDelay =
              typeof entry.processingStart === 'number'
                ? entry.processingStart - entry.startTime
                : entry.duration;
            if (inputDelay > 200) {
              recordSlowTap(inputDelay, entry.duration, entry.name || 'first-input');
            }
          }
        });
        firstInputObserver.observe({ type: 'first-input', buffered: true });
        cleanupCallbacks.push(() => firstInputObserver.disconnect());
      } catch {}
    }
  }

  // Fallback slow-tap lag detector: measures delay between pointerdown event timestamp and handler/frame completion
  let lastFallbackTapAt = 0;
  const handlePointerDownLag = (ev: PointerEvent) => {
    const startTs = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : performance.now();
    const nowPerf = performance.now();
    const dispatchDelay = nowPerf - startTs;
    if (dispatchDelay > 200 && dispatchDelay < 15000) {
      const now = Date.now();
      if (now - lastFallbackTapAt >= 500) {
        lastFallbackTapAt = now;
        logger.warn(
          'perf',
          'SLOW_TAP',
          `Slow tap (${Math.round(dispatchDelay)} ms input delay) on ${activeScreenName}`,
          {
            activeScreen: activeScreenName,
            delayMs: Math.round(dispatchDelay),
            kind: 'pointerdown',
          }
        );
      }
    }
  };
  window.addEventListener('pointerdown', handlePointerDownLag, { passive: true, capture: true });
  cleanupCallbacks.push(() => {
    window.removeEventListener('pointerdown', handlePointerDownLag, { capture: true });
  });

  return () => {
    while (cleanupCallbacks.length > 0) {
      const fn = cleanupCallbacks.pop();
      try {
        fn?.();
      } catch {}
    }
    globalCaptureInstalled = false;
  };
}

export async function collectDiagnosticsSummary(): Promise<DiagnosticsSummaryInput> {
  const [metrics, persisted] = await Promise.all([
    getLibraryStorageMetrics().catch(() => ({
      backend: getLibraryBackend(),
      booksCount: 0,
      shelvesCount: 0,
      vocabCount: 0,
      totalRecords: 0,
      totalBytes: 0,
    })),
    getStoragePersistenceStatus().catch(() => null),
  ]);

  const statuses = loadProviderStatuses();
  const lastSyncByProvider = ALL_SYNC_PROVIDERS.filter(
    (p) => Boolean(statuses[p]?.connected) || Boolean(statuses[p]?.lastSyncedAt) || Boolean(statuses[p]?.lastError)
  ).map((p) => ({
    provider: p,
    lastSyncedAt: statuses[p]?.lastSyncedAt || null,
    lastError: statuses[p]?.lastError || null,
  }));

  const stats = getDiagnosticsStats();
  const perfMetrics = getCapturedPerfMetrics();

  return {
    appVersion: APP_VERSION,
    backend: metrics.backend,
    libraryBytes: metrics.totalBytes,
    booksCount: metrics.booksCount,
    shelvesCount: metrics.shelvesCount,
    vocabCount: metrics.vocabCount,
    persisted,
    lastSyncByProvider,
    errorCount24h: stats.errorCount24h,
    longTaskCount: stats.longTaskCount,
    mainChunkBytes: perfMetrics.mainChunkBytes,
    mainChunkKb: perfMetrics.mainChunkKb,
    startupMs: perfMetrics.startupMs,
    firstBookOpenMs: perfMetrics.firstBookOpenMs,
  };
}

export function resetDiagnosticsCaptureForTests(): void {
  while (cleanupCallbacks.length > 0) {
    const fn = cleanupCallbacks.pop();
    try {
      fn?.();
    } catch {}
  }
  globalCaptureInstalled = false;
  startupRecorded = false;
  measuredMainChunkBytes = null;
  mainChunkLogged = false;
  recordedStartupMs = null;
  pendingBookOpenStartMs = null;
  recordedFirstBookOpenMs = null;
  activeScreenName = 'library:dashboard';
}
