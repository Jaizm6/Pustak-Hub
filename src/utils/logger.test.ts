import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  clearDiagnosticLogs,
  enforceLogBufferLimits,
  flushLogs,
  formatDiagnosticsReport,
  getLogs,
  getSuggestedFixForCode,
  loadLogsFromDb,
  LOG_MAX_BYTES,
  LOG_MAX_ENTRIES,
  logger,
  registerSensitiveDiagnosticTerms,
  resetLoggerForTests,
  type DiagnosticLogEntry,
} from './logger';

describe('diagnostics logger & mandatory redaction', () => {
  beforeEach(async () => {
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    await resetLoggerForTests();
  });

  afterEach(async () => {
    await resetLoggerForTests();
  });

  it('redacts tokens, JWTs, titles, authors, notes, quotes, query URLs, keys, passphrases, and emails across logs and reports', async () => {
    const secrets = {
      title: 'The Secret Almanac of Wealth',
      author: 'Vikramaditya Sen',
      notes: 'Private personal reflection note that must never appear in logs',
      quote: 'Never leak this highlighted quote sentence',
      bearer: 'Bearer super_secret_oauth_token_987654',
      oauthToken: ['ya29', 'a0AfB_secret_oauth_value_123456'].join('.'),
      jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMyJ9.secretSignaturePartXYZ',
      apiKey: ['AIza', 'SySecretApiKeyForTesting99887766'].join(''),
      passphrase: 'correct-horse-battery-staple-99',
      email: 'reader.private@example.com',
      querySecret: 'secret_query_tok_42',
      urlWithQuery: 'https://drive.google.com/uc?id=file99&token=secret_query_tok_42',
    };

    registerSensitiveDiagnosticTerms([secrets.title, secrets.author]);

    // 1. Sensitive fields passed in details AND embedded in message
    logger.error(
      'sync',
      'SYNC_FAIL',
      `Failed syncing "${secrets.title}" by ${secrets.author} using ${secrets.bearer} and ${secrets.jwt} for ${secrets.email} at ${secrets.urlWithQuery} with passphrase=${secrets.passphrase} api_key=${secrets.apiKey} token=${secrets.oauthToken}`,
      {
        bookId: 'book_42',
        count: 3,
        durationMs: 145,
        title: secrets.title,
        author: secrets.author,
        notes: secrets.notes,
        quote: secrets.quote,
        token: secrets.oauthToken,
        apiKey: secrets.apiKey,
        passphrase: secrets.passphrase,
        email: secrets.email,
        url: secrets.urlWithQuery,
      }
    );

    await flushLogs();
    const logs = getLogs();
    expect(logs).toHaveLength(1);

    const reportText = formatDiagnosticsReport(
      {
        backend: 'indexeddb',
        libraryBytes: 4096,
        booksCount: 12,
        shelvesCount: 4,
        vocabCount: 8,
        persisted: true,
        lastSyncByProvider: [
          {
            provider: 'gdrive',
            lastSyncedAt: '2026-10-01T10:00:00.000Z',
            lastError: `Auth failed for ${secrets.email} token=${secrets.oauthToken}`,
          },
        ],
        errorCount24h: 1,
        longTaskCount: 0,
      },
      logs
    );

    const combinedSerialized = JSON.stringify(logs) + '\n' + reportText;

    expect(combinedSerialized).not.toContain(secrets.title);
    expect(combinedSerialized).not.toContain(secrets.author);
    expect(combinedSerialized).not.toContain(secrets.notes);
    expect(combinedSerialized).not.toContain(secrets.quote);
    expect(combinedSerialized).not.toContain('super_secret_oauth_token_987654');
    expect(combinedSerialized).not.toContain(secrets.oauthToken);
    expect(combinedSerialized).not.toContain('secretSignaturePartXYZ');
    expect(combinedSerialized).not.toContain(secrets.apiKey);
    expect(combinedSerialized).not.toContain(secrets.passphrase);
    expect(combinedSerialized).not.toContain(secrets.email);
    expect(combinedSerialized).not.toContain(secrets.querySecret);

    // Safe IDs, counts, and durations MUST be preserved
    expect(logs[0].details?.bookId).toBe('book_42');
    expect(logs[0].details?.count).toBe(3);
    expect(logs[0].details?.durationMs).toBe(145);
    expect(combinedSerialized).toContain('Suggested fix:');
  });

  it('enforces max 500 entries and max 1 MB ring buffer by dropping oldest entries', () => {
    const baseTime = 1_700_000_000_000;
    const manyEntries: DiagnosticLogEntry[] = Array.from({ length: 560 }, (_, i) => ({
      id: `id_${i}`,
      time: baseTime + i,
      level: 'info',
      area: 'storage',
      code: 'STORAGE_WRITE_OK',
      message: `Saved batch #${i}`,
    }));

    const cappedCount = enforceLogBufferLimits(manyEntries, LOG_MAX_ENTRIES, LOG_MAX_BYTES);
    expect(cappedCount).toHaveLength(500);
    expect(cappedCount[0].id).toBe('id_60');
    expect(cappedCount[cappedCount.length - 1].id).toBe('id_559');

    // Now test byte limit (1 MB) with fewer than 500 large entries
    const bigMessage = 'x'.repeat(8000);
    const largeEntries: DiagnosticLogEntry[] = Array.from({ length: 200 }, (_, i) => ({
      id: `big_${i}`,
      time: baseTime + i,
      level: 'warn',
      area: 'perf',
      code: 'LONG_TASK',
      message: bigMessage,
    }));

    const cappedBytes = enforceLogBufferLimits(largeEntries, LOG_MAX_ENTRIES, LOG_MAX_BYTES);
    expect(cappedBytes.length).toBeLessThan(200);
    expect(cappedBytes[cappedBytes.length - 1].id).toBe('big_199');
    expect(Buffer.byteLength(JSON.stringify(cappedBytes), 'utf8')).toBeLessThanOrEqual(LOG_MAX_BYTES);
  });

  it('persists batched entries to IndexedDB and clears cleanly', async () => {
    logger.info('startup', 'APP_START', 'Started app', { version: '1.2.0', durationMs: 42 });
    logger.warn('perf', 'LONG_TASK', 'Long task on library:shelves', { durationMs: 75 });
    await flushLogs();

    const loaded = await loadLogsFromDb();
    expect(loaded.length).toBe(2);

    const filteredPerf = getLogs({ level: 'warn', area: 'perf' });
    expect(filteredPerf).toHaveLength(1);
    expect(filteredPerf[0].code).toBe('LONG_TASK');

    await clearDiagnosticLogs();
    expect(getLogs()).toHaveLength(0);
  });

  it('maps known error codes to plain-language suggested fixes', () => {
    expect(getSuggestedFixForCode('IDB_QUOTA_EXCEEDED')).toMatch(/free space/i);
    expect(getSuggestedFixForCode('SYNC_PASSPHRASE_INVALID')).toMatch(/passphrase/i);
    expect(getSuggestedFixForCode('UI_RENDER_CRASH')).toMatch(/reload/i);
    expect(getSuggestedFixForCode('UNKNOWN_CUSTOM_EVENT')).toBeNull();
  });
});
