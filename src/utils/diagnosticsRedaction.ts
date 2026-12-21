export const APP_VERSION = '1.2.0';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogArea =
  | 'storage'
  | 'sync'
  | 'migration'
  | 'ui'
  | 'perf'
  | 'network'
  | 'startup';

export type DiagnosticPrimitive = string | number | boolean | null;
export type DiagnosticDetails = Record<string, DiagnosticPrimitive>;

export interface DiagnosticLogEntry {
  id: string;
  time: number;
  level: LogLevel;
  area: LogArea;
  code: string;
  message: string;
  details?: DiagnosticDetails;
}

export const LOG_MAX_ENTRIES = 500;
export const LOG_MAX_BYTES = 1024 * 1024; // 1 MB

/**
 * Known diagnostic error/warning codes mapped to plain-language suggested fixes.
 */
export const ERROR_FIX_SUGGESTIONS: Record<string, string> = {
  IDB_QUOTA_EXCEEDED:
    'Free space on your device, remove unused stored book files, or export a JSON backup before removing large covers.',
  STORAGE_WRITE_FAIL:
    'Wait a moment and retry saving, check device free space, and export a JSON backup in Settings → Import & Export.',
  STORAGE_WRITE_VERIFY_FAIL:
    'Reload the app and run Health Check in Settings → Diagnostics; if issues persist, export a JSON backup.',
  IDB_LOAD_FAIL:
    'IndexedDB could not open or read your library. Use "Restore from latest safety snapshot" or reload the app.',
  IDB_UNAVAILABLE:
    'Your browser is running in a restricted or private mode without IndexedDB. Data is saved in localStorage fallback.',
  MIGRATION_FAIL:
    'Library migration was aborted safely without modifying your original data. Export a JSON backup and try reloading.',
  SNAPSHOT_RESTORE_FAIL:
    'Could not restore from the safety snapshot. Export a JSON backup or try an earlier cloud/local backup.',
  SYNC_FAIL:
    'Check your internet connection, sign-in status, and Sync Rules in Settings → Backup & Sync.',
  SYNC_AUTH_EXPIRED:
    'Your cloud sign-in session expired. Reconnect your account in Settings → Backup & Sync.',
  GDRIVE_TOKEN_REFRESH_FAIL:
    'Google Drive could not refresh your sign-in silently. Tap "Reconnect Google" in Settings → Backup & Sync.',
  GOOGLE_RECONNECT_REQUIRED:
    'Google Drive session expired. Tap "Reconnect Google" to restore automatic backup.',
  SYNC_PASSPHRASE_REQUIRED:
    'Enter your E2EE sync passphrase in Settings → Backup & Sync to unlock encrypted sync.',
  SYNC_PASSPHRASE_INVALID:
    'The entered sync passphrase does not match your encrypted remote file. Re-enter the correct passphrase.',
  SYNC_DROP_GUARD:
    'Sync paused automatically to prevent accidental mass deletion. Review your library before confirming merge.',
  BACKUP_FAIL:
    'Verify backup destination permissions and free space, then trigger a manual backup in Settings → Backup & Sync.',
  UI_RENDER_CRASH:
    'Click Reload or Try Again. If the crash repeats on this screen, copy the diagnostics report or restore a safety snapshot.',
  WINDOW_ERROR:
    'Reload the app if features stop responding. If it happens repeatedly, copy the diagnostics report.',
  UNHANDLED_REJECTION:
    'An async background action failed. Check network/storage status and retry the action.',
  STARTUP_HEALTH_FAIL:
    'Open Settings → Diagnostics and run Health Check + Self-Test to inspect storage integrity.',
  SELF_TEST_FAIL:
    'Browser storage write/read-back failed. Ensure cookies/site storage are enabled and free space is available.',
  LONG_TASK:
    'A screen update took over 50 ms. Closing extra background modals or reducing large inline files can help.',
  SLOW_TAP:
    'A tap interaction took over 200 ms to respond. Try closing heavy panels or freeing device memory.',
};

export function getSuggestedFixForCode(code?: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return null;
  if (ERROR_FIX_SUGGESTIONS[trimmed]) return ERROR_FIX_SUGGESTIONS[trimmed];
  if (trimmed.includes('QUOTA')) return ERROR_FIX_SUGGESTIONS.IDB_QUOTA_EXCEEDED;
  if (trimmed.includes('SYNC')) return ERROR_FIX_SUGGESTIONS.SYNC_FAIL;
  if (trimmed.includes('MIGRAT')) return ERROR_FIX_SUGGESTIONS.MIGRATION_FAIL;
  if (trimmed.includes('STORAGE') || trimmed.includes('IDB')) return ERROR_FIX_SUGGESTIONS.STORAGE_WRITE_FAIL;
  return null;
}

const BLOCKED_DETAIL_KEYS = new Set([
  'title',
  'booktitle',
  'originaltitle',
  'author',
  'authors',
  'notes',
  'note',
  'quote',
  'quotes',
  'text',
  'snippet',
  'synopsis',
  'description',
  'content',
  'filecontent',
  'meaning',
  'example',
  'word',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'authtoken',
  'bearer',
  'key',
  'apikey',
  'secret',
  'clientsecret',
  'passphrase',
  'password',
  'pin',
  'email',
  'useremail',
  'url',
  'href',
  'uri',
  'link',
  'tglink',
  'gdriveurl',
  'pdfdriveurl',
  'sources',
  'books',
  'highlights',
  'noteitems',
  'vocabwords',
  'shelfname',
  'query',
  'searchquery',
  'payload',
  'body',
  'raw',
  'draft',
]);

// Explicitly allow safe numeric/ID/enum detail fields
const SAFE_DETAIL_KEY_PATTERN =
  /^(id|bookId|shelfId|count|total|totalCount|booksCount|shelvesCount|vocabCount|migratedCount|bytes|sizeBytes|kb|sizeKb|mainChunkBytes|mainChunkKb|startupMs|firstBookOpenMs|perfMode|effectivePerf|durationMs|delayMs|ageMs|chars|percent|status|code|area|backend|provider|screen|activeScreen|phase|step|attempt|retry|persisted|available|passCount|failCount|warnCount|version|kind|format|type|method|line|col|quotaBytes|usageBytes)$/i;

interface SensitiveTermEntry {
  lower: string;
  regex: RegExp | null;
}

// Registry of active sensitive terms (book titles, authors, note snippets, etc.) to scrub if accidentally interpolated into errors
const registeredSensitiveTerms = new Map<string, SensitiveTermEntry>();
const MAX_REGISTERED_TERMS = 1200;

export function registerSensitiveDiagnosticTerms(terms: Array<string | null | undefined>): void {
  for (const raw of terms) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed.length < 5) continue;
    const lower = trimmed.toLowerCase();
    if (registeredSensitiveTerms.has(lower)) continue;
    if (registeredSensitiveTerms.size >= MAX_REGISTERED_TERMS) {
      // Drop oldest entry to keep memory bounded
      const first = registeredSensitiveTerms.keys().next().value;
      if (first !== undefined) registeredSensitiveTerms.delete(first);
    }
    registeredSensitiveTerms.set(lower, { lower, regex: null });
  }
}

export function clearSensitiveDiagnosticTermsForTests(): void {
  registeredSensitiveTerms.clear();
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redactUrlQueries(input: string): string {
  // Replace full URLs containing query strings, hashes, or userinfo
  return input.replace(
    /https?:\/\/[^\s"'<>)]+/gi,
    (match) => {
      try {
        const parsed = new URL(match);
        const hasSensitiveParts =
          Boolean(parsed.search) ||
          Boolean(parsed.hash) ||
          Boolean(parsed.username) ||
          Boolean(parsed.password);
        if (hasSensitiveParts) {
          return `${parsed.origin}${parsed.pathname}[redacted-query]`;
        }
        return `${parsed.origin}${parsed.pathname}`;
      } catch {
        const qIdx = match.indexOf('?');
        const hIdx = match.indexOf('#');
        const cutAt =
          qIdx >= 0 && hIdx >= 0
            ? Math.min(qIdx, hIdx)
            : qIdx >= 0
              ? qIdx
              : hIdx;
        return cutAt >= 0 ? `${match.slice(0, cutAt)}[redacted-query]` : match;
      }
    }
  );
}

export function redactDiagnosticString(input: unknown, maxLen = 240): string {
  if (input === null || input === undefined) return '';
  let text = typeof input === 'string' ? input : String(input);

  // 1. Redact URLs with queries/hashes/userinfo (and bare ?token=... / &key=... patterns)
  text = redactUrlQueries(text);
  text = text.replace(
    /([?&](?:token|access_token|refresh_token|id_token|key|api_key|apikey|secret|passphrase|password|auth|code|session|sig|signature|email|q|query)=)[^\s&"']+/gi,
    '$1[redacted]'
  );

  // 2. Redact email addresses
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]');

  // 3. Redact JWTs (three base64url segments)
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, '[redacted-jwt]');

  // 4. Redact Bearer / Basic / Token headers
  text = text.replace(/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [redacted-token]');

  // 5. Redact common API / OAuth / provider tokens
  text = text.replace(/\b(ya29\.[A-Za-z0-9._-]+|AIza[0-9A-Za-z_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|sk-[A-Za-z0-9_-]{12,}|sl\.[A-Za-z0-9_-]{12,})\b/g, '[redacted-token]');

  // 6. Redact explicit key=value / key: value secrets, passphrases, titles, authors, notes, quotes
  text = text.replace(
    /\b(passphrase|password|secret|api_?key|access_?token|refresh_?token|id_?token|auth_?token|token|email|title|author|notes?|quotes?)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    (_m, label) => `${label}=[redacted]`
  );

  // 7. Redact any registered book titles / authors / notes / quotes
  if (registeredSensitiveTerms.size > 0 && text.length >= 5) {
    let lowerText = text.toLowerCase();
    for (const entry of registeredSensitiveTerms.values()) {
      if (lowerText.includes(entry.lower)) {
        if (!entry.regex) {
          entry.regex = new RegExp(escapeRegExp(entry.lower), 'gi');
        }
        text = text.replace(entry.regex, '[redacted-text]');
        lowerText = text.toLowerCase();
      }
    }
  }

  // Collapse whitespace and enforce bounded length
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > maxLen) {
    text = `${text.slice(0, maxLen - 1)}…`;
  }
  return text;
}

function isSensitiveKey(key: string): boolean {
  const norm = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (BLOCKED_DETAIL_KEYS.has(norm)) return true;
  if (
    norm.includes('title') ||
    norm.includes('author') ||
    norm.includes('note') ||
    norm.includes('quote') ||
    norm.includes('token') ||
    norm.includes('secret') ||
    norm.includes('passphrase') ||
    norm.includes('password') ||
    norm.includes('apikey') ||
    norm.includes('email') ||
    norm.includes('synopsis') ||
    norm.includes('snippet') ||
    norm.includes('content')
  ) {
    return true;
  }
  return false;
}

export function sanitizeLogDetails(raw?: Record<string, unknown> | null): DiagnosticDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: DiagnosticDetails = {};
  let count = 0;

  for (const [key, val] of Object.entries(raw)) {
    if (count >= 16) break;
    if (!key || isSensitiveKey(key)) continue;
    if (val === undefined) continue;

    // Only keep explicitly safe metadata fields or numeric/boolean/null metrics
    const isSafeKey = SAFE_DETAIL_KEY_PATTERN.test(key);
    if (typeof val === 'number') {
      if (Number.isFinite(val)) {
        out[key] = Math.round(val * 100) / 100;
        count++;
      }
      continue;
    }
    if (typeof val === 'boolean' || val === null) {
      out[key] = val;
      count++;
      continue;
    }
    if (typeof val === 'string') {
      if (!isSafeKey && val.length > 48) {
        // Long unrecognized strings might carry user content; omit unless recognized safe key
        continue;
      }
      // Reject anything resembling a URL with query or email or token on unknown string keys
      if (!isSafeKey && (/https?:\/\//i.test(val) || val.includes('@') || /\s/.test(val.trim()))) {
        continue;
      }
      out[key] = redactDiagnosticString(val, 80);
      count++;
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

export function estimateEntryBytes(entry: DiagnosticLogEntry): number {
  const s = JSON.stringify(entry);
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : s.length * 2;
}

export function enforceLogBufferLimits(
  entries: DiagnosticLogEntry[],
  maxEntries = LOG_MAX_ENTRIES,
  maxBytes = LOG_MAX_BYTES
): DiagnosticLogEntry[] {
  const sorted = [...entries].sort((a, b) => a.time - b.time);
  const sliced = sorted.length > maxEntries ? sorted.slice(sorted.length - maxEntries) : sorted;

  // Enforce total serialized byte budget by dropping oldest entries first
  const sizes = sliced.map((e) => estimateEntryBytes(e));
  let totalBytes = 2; // '[' + ']'
  for (let i = 0; i < sizes.length; i++) {
    totalBytes += sizes[i] + (i > 0 ? 1 : 0);
  }

  let startIdx = 0;
  while (startIdx < sliced.length && totalBytes > maxBytes) {
    totalBytes -= sizes[startIdx] + (startIdx < sliced.length - 1 ? 1 : 0);
    startIdx++;
  }

  return startIdx === 0 ? sliced : sliced.slice(startIdx);
}

export interface DiagnosticsSummaryInput {
  appVersion?: string;
  backend: 'indexeddb' | 'localStorage';
  libraryBytes: number;
  booksCount: number;
  shelvesCount: number;
  vocabCount: number;
  persisted: boolean | null;
  lastSyncByProvider: Array<{ provider: string; lastSyncedAt?: string | null; lastError?: string | null }>;
  errorCount24h: number;
  longTaskCount: number;
  mainChunkBytes?: number | null;
  mainChunkKb?: number | null;
  startupMs?: number | null;
  firstBookOpenMs?: number | null;
}

export function extractSensitiveDetailValues(raw?: Record<string, unknown> | null): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const found: string[] = [];
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string' && val.trim().length >= 4 && isSensitiveKey(key)) {
      found.push(val.trim());
    }
  }
  return found;
}

export function redactMultilineDiagnosticText(input: string, maxLen = 2500): string {
  const lines = input.split(/\r?\n/).map((line) => redactDiagnosticString(line, 300));
  const joined = lines.join('\n').trim();
  return joined.length > maxLen ? `${joined.slice(0, maxLen - 1)}…` : joined;
}

export function formatDiagnosticsReport(
  summary: DiagnosticsSummaryInput,
  entries: DiagnosticLogEntry[],
  healthReportText?: string
): string {
  const lines: string[] = [];
  const version = summary.appVersion || APP_VERSION;
  const persistedLabel =
    summary.persisted === true ? 'yes' : summary.persisted === false ? 'no' : 'unsupported';
  const sizeKb = (summary.libraryBytes / 1024).toFixed(1);

  lines.push(`=== Pustak Hub Diagnostics Report ===`);
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`App Version: ${version}`);
  lines.push(`Storage Backend: ${summary.backend}`);
  lines.push(
    `Library Size: ${sizeKb} KB (${summary.booksCount} books, ${summary.shelvesCount} shelves, ${summary.vocabCount} vocab)`
  );
  lines.push(`Persistent Storage: ${persistedLabel}`);
  lines.push(
    `Main Chunk Size: ${typeof summary.mainChunkKb === 'number' ? `${summary.mainChunkKb.toFixed(1)} kB` : 'unavailable (dev/offline)'}`
  );
  lines.push(
    `Startup Time: ${typeof summary.startupMs === 'number' ? `${Math.round(summary.startupMs)} ms` : 'unavailable'}`
  );
  lines.push(
    `First Book Open Time: ${typeof summary.firstBookOpenMs === 'number' ? `${Math.round(summary.firstBookOpenMs)} ms` : 'not opened yet'}`
  );
  lines.push(`Errors (24h): ${summary.errorCount24h}`);
  lines.push(`Long Tasks (>50ms): ${summary.longTaskCount}`);

  if (summary.lastSyncByProvider.length > 0) {
    lines.push('Last Sync Per Provider:');
    for (const item of summary.lastSyncByProvider) {
      const safeProvider = redactDiagnosticString(item.provider, 40);
      const synced = item.lastSyncedAt || 'never';
      const errPart = item.lastError
        ? ` | lastError: ${redactDiagnosticString(item.lastError, 100)}`
        : '';
      lines.push(`  - ${safeProvider}: ${synced}${errPart}`);
    }
  } else {
    lines.push('Last Sync Per Provider: none connected');
  }

  if (healthReportText && healthReportText.trim()) {
    lines.push('');
    lines.push('--- Health Check ---');
    lines.push(redactMultilineDiagnosticText(healthReportText, 2500));
  }

  lines.push('');
  lines.push(`--- Diagnostic Log (${entries.length} entries, newest first) ---`);
  const newestFirst = [...entries].sort((a, b) => b.time - a.time);
  for (const e of newestFirst) {
    const iso = new Date(e.time).toISOString();
    const det = e.details ? ` ${JSON.stringify(e.details)}` : '';
    const fix = e.level === 'error' ? getSuggestedFixForCode(e.code) : null;
    lines.push(
      `[${iso}] ${e.level.toUpperCase()} ${e.area}/${redactDiagnosticString(e.code, 48)}: ${redactDiagnosticString(e.message, 240)}${det}`
    );
    if (fix) {
      lines.push(`  Suggested fix: ${fix}`);
    }
  }

  return lines.join('\n');
}
