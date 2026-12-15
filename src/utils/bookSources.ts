import type { Book, BookSource } from '../types/book';

export const MAX_SOURCE_URL_LENGTH = 500;
export const MAX_SOURCE_TITLE_LENGTH = 60;
export const MAX_SOURCES_PER_BOOK = 20;

const BARE_DOMAIN_RE =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?::\d{1,5})?(?:[/?#].*)?$/;

const EXPLICIT_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function generateSourceUuid(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface NormalizedSourceUrlResult {
  ok: boolean;
  url: string;
  error?: string;
}

/**
 * Validate and normalize an external link URL:
 * - Only http:// and https:// are allowed.
 * - Bare domains (e.g. "t.me/mybook", "example.com/read") get "https://" prepended.
 * - Max length 500 characters.
 */
export function normalizeAndValidateSourceUrl(raw?: string | null): NormalizedSourceUrlResult {
  if (!raw || typeof raw !== 'string') {
    return { ok: false, url: '', error: 'URL is required' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, url: '', error: 'URL is required' };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, url: '', error: 'URL cannot contain spaces' };
  }

  let candidate = trimmed;
  if (!EXPLICIT_SCHEME_RE.test(candidate)) {
    if (BARE_DOMAIN_RE.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return { ok: false, url: '', error: 'Enter a valid http:// or https:// URL' };
    }
  }

  if (candidate.length > MAX_SOURCE_URL_LENGTH) {
    return {
      ok: false,
      url: '',
      error: `URL must be ${MAX_SOURCE_URL_LENGTH} characters or less`,
    };
  }

  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) {
      return { ok: false, url: '', error: 'Only http:// and https:// links are allowed' };
    }
    return { ok: true, url: candidate };
  } catch {
    return { ok: false, url: '', error: 'Enter a valid http:// or https:// URL' };
  }
}

export function sanitizeSourceTitle(raw?: string | null, fallbackUrl?: string): string {
  const cleaned = (typeof raw === 'string' ? raw : '').trim().slice(0, MAX_SOURCE_TITLE_LENGTH);
  if (cleaned) return cleaned;
  if (fallbackUrl) {
    try {
      const host = new URL(fallbackUrl).hostname.replace(/^www\./, '');
      if (host) return host.slice(0, MAX_SOURCE_TITLE_LENGTH);
    } catch {
      // fall through
    }
  }
  return 'Link';
}

export function createBookSource(
  title: string,
  url: string,
  now: number = Date.now()
): BookSource {
  const checked = normalizeAndValidateSourceUrl(url);
  const safeUrl = checked.ok ? checked.url : url.trim().slice(0, MAX_SOURCE_URL_LENGTH);
  return {
    id: generateSourceUuid(),
    title: sanitizeSourceTitle(title, safeUrl),
    url: safeUrl,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

export function getLiveBookSources(sources?: BookSource[] | null): BookSource[] {
  if (!Array.isArray(sources)) return [];
  return sources.filter((s) => s && typeof s === 'object' && !s.deletedAt);
}

const LEGACY_SOURCE_MAP: Array<{ key: 'tgLink' | 'gdriveUrl' | 'pdfDriveUrl'; title: string }> = [
  { key: 'tgLink', title: 'Telegram' },
  { key: 'gdriveUrl', title: 'Google Drive' },
  { key: 'pdfDriveUrl', title: 'PDF Drive' },
];

/**
 * One-time idempotent migration from legacy tgLink / gdriveUrl / pdfDriveUrl into book.sources.
 * - Leaves old fields untouched.
 * - Skips books that already have sources (non-empty or already initialized array).
 */
export function migrateBookLegacyLinks(
  book: Book,
  now: number = Date.now()
): { book: Book; migrated: boolean } {
  if (Array.isArray(book.sources) && book.sources.length > 0) {
    return { book, migrated: false };
  }
  if (Array.isArray(book.sources)) {
    return { book, migrated: false };
  }

  const migratedSources: BookSource[] = [];
  const seenUrls = new Set<string>();

  for (const field of LEGACY_SOURCE_MAP) {
    const raw = book[field.key];
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const normalized = normalizeAndValidateSourceUrl(raw);
    if (!normalized.ok) continue;
    if (seenUrls.has(normalized.url)) continue;
    seenUrls.add(normalized.url);
    migratedSources.push({
      id: generateSourceUuid(),
      title: field.title,
      url: normalized.url,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    if (migratedSources.length >= MAX_SOURCES_PER_BOOK) break;
  }

  if (migratedSources.length === 0) {
    return { book, migrated: false };
  }

  return {
    book: {
      ...book,
      sources: migratedSources,
    },
    migrated: true,
  };
}

export function migrateBooksSourcesOnce(
  books: Book[],
  now: number = Date.now()
): { books: Book[]; migratedCount: number } {
  let migratedCount = 0;
  const next = books.map((book) => {
    const res = migrateBookLegacyLinks(book, now);
    if (res.migrated) {
      migratedCount += 1;
      return res.book;
    }
    return book;
  });
  return { books: migratedCount > 0 ? next : books, migratedCount };
}

function toTs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function normalizeBookSource(
  raw: Partial<BookSource>,
  fallbackMs: number = Date.now()
): BookSource {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : generateSourceUuid();
  const createdAt = toTs(raw.createdAt) || fallbackMs;
  const deletedMs = toTs(raw.deletedAt);
  const updatedAt = Math.max(toTs(raw.updatedAt) || createdAt, deletedMs);
  const urlStr = typeof raw.url === 'string' ? raw.url.trim() : '';
  const checked = normalizeAndValidateSourceUrl(urlStr);
  const safeUrl = checked.ok ? checked.url : urlStr.slice(0, MAX_SOURCE_URL_LENGTH);
  return {
    id,
    title: sanitizeSourceTitle(raw.title, safeUrl),
    url: safeUrl,
    createdAt,
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
  };
}

/**
 * Per-id merge for book.sources:
 * - Sources added on different devices with distinct ids are both kept.
 * - For matching ids, newest updatedAt wins.
 * - A tombstone (deletedAt) beats an older or equal-timestamp edit.
 */
export function mergeBookSources(
  localSources?: BookSource[] | null,
  remoteSources?: BookSource[] | null
): BookSource[] | undefined {
  const hasLocal = Array.isArray(localSources);
  const hasRemote = Array.isArray(remoteSources);
  if (!hasLocal && !hasRemote) return undefined;

  const map = new Map<string, BookSource>();

  const upsert = (raw: BookSource) => {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return;
    const incoming = normalizeBookSource(raw, raw.updatedAt || raw.createdAt || 0);
    const existing = map.get(incoming.id);
    if (!existing) {
      map.set(incoming.id, incoming);
      return;
    }

    const existingDeleted = typeof existing.deletedAt === 'number' && existing.deletedAt > 0;
    const incomingDeleted = typeof incoming.deletedAt === 'number' && incoming.deletedAt > 0;
    const existingTime = Math.max(existing.updatedAt || 0, existing.deletedAt || 0);
    const incomingTime = Math.max(incoming.updatedAt || 0, incoming.deletedAt || 0);

    if (existingDeleted !== incomingDeleted) {
      const tombstone = existingDeleted ? existing : incoming;
      const edit = existingDeleted ? incoming : existing;
      const tombstoneTime = Math.max(tombstone.updatedAt || 0, tombstone.deletedAt || 0);
      const editTime = edit.updatedAt || 0;
      map.set(incoming.id, tombstoneTime >= editTime ? tombstone : edit);
      return;
    }

    if (incomingTime > existingTime) {
      map.set(incoming.id, incoming);
    }
  };

  if (hasLocal) {
    for (const s of localSources!) upsert(s);
  }
  if (hasRemote) {
    for (const s of remoteSources!) upsert(s);
  }

  return Array.from(map.values());
}

export type UpsertBookSourceResult =
  | { ok: true; book: Book; source: BookSource; isEdit: boolean }
  | { ok: false; error: string };

/**
 * Validate and add or edit a single book.sources entry (UUID, createdAt/updatedAt).
 * Uses normalizeAndValidateSourceUrl (auto-https for bare domains, http/https only, length limit)
 * and enforces MAX_SOURCES_PER_BOOK.
 */
export function upsertBookSource(
  book: Book,
  input: { id?: string; title?: string; url: string; legacyUrl?: string },
  now: number = Date.now()
): UpsertBookSourceResult {
  const checked = normalizeAndValidateSourceUrl(input.url);
  if (!checked.ok) {
    return { ok: false, error: checked.error || 'Enter a valid http:// or https:// URL' };
  }

  const baseBook = migrateBookLegacyLinks(book, now).book;
  const existingSources = Array.isArray(baseBook.sources) ? [...baseBook.sources] : [];
  const nextTitle = sanitizeSourceTitle(input.title, checked.url);

  let targetIdx = -1;
  if (input.id) {
    targetIdx = existingSources.findIndex((s) => s.id === input.id);
    if (targetIdx === -1 && input.id.startsWith('legacy:') && input.legacyUrl) {
      targetIdx = existingSources.findIndex((s) => !s.deletedAt && s.url === input.legacyUrl);
    }
  }

  if (targetIdx >= 0) {
    const prev = existingSources[targetIdx];
    const updatedSource: BookSource = {
      ...prev,
      title: nextTitle,
      url: checked.url,
      updatedAt: Math.max(now, (prev.updatedAt || 0) + 1),
      deletedAt: null,
    };
    existingSources[targetIdx] = updatedSource;
    return {
      ok: true,
      book: {
        ...baseBook,
        sources: existingSources,
        updatedAt: updatedSource.updatedAt,
      },
      source: updatedSource,
      isEdit: true,
    };
  }

  const liveCount = getLiveBookSources(existingSources).length;
  if (liveCount >= MAX_SOURCES_PER_BOOK) {
    return { ok: false, error: `Maximum ${MAX_SOURCES_PER_BOOK} links per book allowed` };
  }

  const created: BookSource = {
    id: generateSourceUuid(),
    title: nextTitle,
    url: checked.url,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  existingSources.push(created);

  return {
    ok: true,
    book: {
      ...baseBook,
      sources: existingSources,
      updatedAt: now,
    },
    source: created,
    isEdit: false,
  };
}

/**
 * Tombstone an existing link in book.sources (sets deletedAt and updatedAt).
 */
export function tombstoneBookSource(
  book: Book,
  sourceId: string,
  sourceUrl?: string,
  now: number = Date.now()
): { book: Book; deletedSource: BookSource } | null {
  const baseBook = migrateBookLegacyLinks(book, now).book;
  const existingSources = Array.isArray(baseBook.sources) ? [...baseBook.sources] : [];

  let targetIdx = existingSources.findIndex((s) => s.id === sourceId && !s.deletedAt);
  if (targetIdx === -1 && sourceId.startsWith('legacy:') && sourceUrl) {
    targetIdx = existingSources.findIndex((s) => !s.deletedAt && s.url === sourceUrl);
  }
  if (targetIdx === -1) return null;

  const prev = existingSources[targetIdx];
  const deletedAt = Math.max(now, (prev.updatedAt || 0) + 1);
  const tombstoned: BookSource = {
    ...prev,
    deletedAt,
    updatedAt: deletedAt,
  };
  existingSources[targetIdx] = tombstoned;

  return {
    book: {
      ...baseBook,
      sources: existingSources,
      updatedAt: deletedAt,
    },
    deletedSource: tombstoned,
  };
}

/**
 * Restore a tombstoned link with a strictly fresher updatedAt so Undo wins LWW sync merges.
 */
export function restoreBookSource(
  book: Book,
  sourceId: string,
  now: number = Date.now()
): Book {
  const existingSources = Array.isArray(book.sources) ? [...book.sources] : [];
  const targetIdx = existingSources.findIndex((s) => s.id === sourceId);
  if (targetIdx === -1) return book;

  const prev = existingSources[targetIdx];
  const restoredAt = Math.max(now, (prev.updatedAt || 0) + 1, (prev.deletedAt || 0) + 1);
  existingSources[targetIdx] = {
    ...prev,
    deletedAt: null,
    updatedAt: restoredAt,
  };

  return {
    ...book,
    sources: existingSources,
    updatedAt: restoredAt,
  };
}

