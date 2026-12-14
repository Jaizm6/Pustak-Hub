import { describe, it, expect } from 'vitest';
import { buildLibraryHealthReport, type HealthCheckData } from './libraryHealthCheck';

const SAMPLE_HEALTH_DATA: HealthCheckData = {
  checkedAtIso: '2026-12-13T22:00:00.000Z',
  backend: 'indexeddb',
  flags: {
    assetsMigrated: true,
    idbLibrary: true,
  },
  legacyBackupKeys: [
    { name: 'pustak_books_v7_legacy_backup', bytes: 42_500 },
  ],
  counts: {
    liveBooks: 120,
    binnedBooks: 3,
    purgedBooks: 2,
    shelves: 18,
    vocab: 45,
    quotes: 64,
    notes: 31,
  },
  integrity: {
    duplicateBookIds: 0,
    duplicateShelfIds: 0,
    duplicateVocabIds: 0,
    booksWithMissingShelfRefs: 0,
    missingLocalCovers: 1,
    missingLocalTexts: 0,
    inlineDataCovers: 0,
    inlineFileContents: 0,
    assetsChecked: true,
  },
  readBackSample: {
    sampled: 20,
    matched: 20,
    mismatched: 0,
  },
  sizes: {
    libraryBytes: 58_368,
    assetsBytes: 420_864,
    idbUsageBytes: 1_258_291,
    idbQuotaBytes: 524_288_000,
    persisted: true,
  },
  timing: {
    loadLibraryMs: 14.25,
    coverCacheMs: 0.04,
    coverIdbMs: 2.81,
    recordWriteReadBackMs: 3.12,
    recordWriteReadBackVerified: true,
    longTasksSkippedReason: '3s automated list scroll skipped inside Settings modal',
  },
  syncProviders: [
    {
      provider: 'gdrive',
      connected: true,
      lastSyncedAt: '2026-12-13T21:40:00.000Z',
      result: 'ok',
      safetyCopySavedAt: '2026-12-13T21:40:00.000Z',
    },
    {
      provider: 'dropbox',
      connected: false,
      lastSyncedAt: null,
      result: 'never',
      safetyCopySavedAt: null,
    },
  ],
};

describe('buildLibraryHealthReport (pure report builder)', () => {
  it('formats all required sections with PASS/WARN/FAIL lines and never leaks private fields', () => {
    const report = buildLibraryHealthReport(SAMPLE_HEALTH_DATA);

    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(2); // missingLocalCovers=1 + skipped longTasks scroll
    expect(report.passCount).toBeGreaterThanOrEqual(11);

    expect(report.text).toContain('[PASS] Backend: active=indexeddb');
    expect(report.text).toContain('[PASS] Flags: pustak_idb_library_v1=1, pustak_assets_migrated_v1=1');
    expect(report.text).toContain('[PASS] LegacyBackups: 1 present: pustak_books_v7_legacy_backup (41.5 KB)');
    expect(report.text).toContain('[PASS] Counts: liveBooks=120, binned=3, purged=2, shelves=18, vocab=45, quotes=64, notes=31');
    expect(report.text).toContain('[PASS] UniqueIDs: all record ids unique');
    expect(report.text).toContain('[WARN] LocalAssets: missingCovers=1, missingTexts=0');
    expect(report.text).toContain('[PASS] ReadBack: sampled=20, matched=20, mismatched=0');
    expect(report.text).toContain('[PASS] Sizes: library=57.0 KB, assets=411.0 KB, storageEstimate=1.20 MB / 500.00 MB, persisted=yes');
    expect(report.text).toContain('[PASS] TimingLoad: loadLibrary=14.25 ms, coverCache=0.04 ms, coverIdb=2.81 ms');
    expect(report.text).toContain('[PASS] TimingWrite: metaLogWriteReadBack=3.12 ms (verified=yes)');
    expect(report.text).toContain('[WARN] TimingScroll: longTasks(>50ms)=skipped');
    expect(report.text).toContain('[PASS] Sync:gdrive: connected=yes, lastSync=2026-12-13T21:40:00.000Z, result=ok, safetyCopy=present(2026-12-13T21:40:00.000Z)');
    expect(report.text).not.toMatch(/https?:\/\/|Bearer |token|secret/i);
  });

  it('flags FAIL when duplicate ids or read-back mismatches occur', () => {
    const report = buildLibraryHealthReport({
      ...SAMPLE_HEALTH_DATA,
      integrity: { ...SAMPLE_HEALTH_DATA.integrity, duplicateBookIds: 2 },
      readBackSample: { sampled: 20, matched: 18, mismatched: 2 },
    });

    expect(report.failCount).toBe(2);
    expect(report.text).toContain('[FAIL] UniqueIDs:');
    expect(report.text).toContain('[FAIL] ReadBack: sampled=20, matched=18, mismatched=2');
  });
});
