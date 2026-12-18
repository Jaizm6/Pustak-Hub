import type { Book, Shelf, ShelfColorToken, ShelfListItem } from '../types/book';
import { normalizeAndValidateSourceUrl } from './bookSources';

export interface ShelfColorOption {
  id: ShelfColorToken;
  label: string;
  swatchHex: string;
  badgeBgClass: string;
  badgeBorderClass: string;
  textClass: string;
  chipClass: string;
  barClass: string;
}

export const SHELF_COLOR_OPTIONS: readonly ShelfColorOption[] = [
  {
    id: 'amber',
    label: 'Amber',
    swatchHex: '#D97706',
    badgeBgClass: 'bg-amber-500/15',
    badgeBorderClass: 'border-amber-500/35',
    textClass: 'text-amber-500',
    chipClass: 'bg-amber-500/12 border-amber-500/35 text-amber-500',
    barClass: 'bg-amber-500',
  },
  {
    id: 'sage',
    label: 'Sage',
    swatchHex: '#65A30D',
    badgeBgClass: 'bg-lime-500/15',
    badgeBorderClass: 'border-lime-500/35',
    textClass: 'text-lime-500',
    chipClass: 'bg-lime-500/12 border-lime-500/35 text-lime-500',
    barClass: 'bg-lime-500',
  },
  {
    id: 'sky',
    label: 'Sky',
    swatchHex: '#0284C7',
    badgeBgClass: 'bg-sky-500/15',
    badgeBorderClass: 'border-sky-500/35',
    textClass: 'text-sky-500',
    chipClass: 'bg-sky-500/12 border-sky-500/35 text-sky-500',
    barClass: 'bg-sky-500',
  },
  {
    id: 'rose',
    label: 'Rose',
    swatchHex: '#E11D48',
    badgeBgClass: 'bg-rose-500/15',
    badgeBorderClass: 'border-rose-500/35',
    textClass: 'text-rose-500',
    chipClass: 'bg-rose-500/12 border-rose-500/35 text-rose-500',
    barClass: 'bg-rose-500',
  },
  {
    id: 'purple',
    label: 'Plum',
    swatchHex: '#9333EA',
    badgeBgClass: 'bg-purple-500/15',
    badgeBorderClass: 'border-purple-500/35',
    textClass: 'text-purple-500',
    chipClass: 'bg-purple-500/12 border-purple-500/35 text-purple-500',
    barClass: 'bg-purple-500',
  },
  {
    id: 'emerald',
    label: 'Forest',
    swatchHex: '#059669',
    badgeBgClass: 'bg-emerald-500/15',
    badgeBorderClass: 'border-emerald-500/35',
    textClass: 'text-emerald-500',
    chipClass: 'bg-emerald-500/12 border-emerald-500/35 text-emerald-500',
    barClass: 'bg-emerald-500',
  },
  {
    id: 'slate',
    label: 'Slate',
    swatchHex: '#64748B',
    badgeBgClass: 'bg-slate-500/15',
    badgeBorderClass: 'border-slate-500/35',
    textClass: 'text-slate-400',
    chipClass: 'bg-slate-500/12 border-slate-500/35 text-slate-400',
    barClass: 'bg-slate-500',
  },
] as const;

export function getShelfColorStyle(color?: string | null): ShelfColorOption {
  const found = SHELF_COLOR_OPTIONS.find((c) => c.id === color);
  return found ?? SHELF_COLOR_OPTIONS[0];
}

export function generateShelfUuid(): string {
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

function toTimestampMs(value?: number | string | null): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function validateOptionalSourceUrl(raw?: string | null): {
  ok: boolean;
  url?: string;
  error?: string;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { ok: true, url: undefined };
  }
  const res = normalizeAndValidateSourceUrl(trimmed);
  if (!res.ok) {
    return { ok: false, error: res.error || 'Enter a valid http:// or https:// URL' };
  }
  return { ok: true, url: res.url };
}

export function getBooksBySmartRule(books: readonly Book[], shelf: Shelf): Book[] {
  const live = books.filter((b) => b && !b.deletedAt && !b.purgedAt);
  if (shelf.rule === 'quick') {
    return live.filter((b) => b.totalPages > 0 && b.totalPages < 250);
  }
  if (shelf.rule === 'top') {
    return live.filter((b) => b.rating === 5 || (b.globalRating && b.globalRating >= 4.5));
  }
  if (shelf.rule === 'tomes') {
    return live.filter((b) => b.totalPages >= 500);
  }
  if (shelf.rule === 'backlog') {
    return live.filter((b) => b.pagesRead === 0 && (b.status === 'planned' || b.status === 'paused'));
  }
  return live.filter((b) => Array.isArray(b.shelves) && b.shelves.includes(shelf.id));
}

export interface ResolvedCuratedEntry {
  kind: 'book' | 'placeholder';
  item: ShelfListItem;
  book: Book | null;
  title: string;
  author: string;
  isSynthesizedFromBookShelf?: boolean;
}

export interface ShelfReadingProgress {
  readCount: number;
  totalCount: number;
  linkedCount: number;
  placeholderCount: number;
  percent: number;
  label: string;
}

export function getLiveShelfItems(shelf: Shelf): ShelfListItem[] {
  if (!Array.isArray(shelf.items)) return [];
  return shelf.items
    .filter((item) => Boolean(item && item.id && !item.deletedAt && !item.purgedAt))
    .slice()
    .sort((a, b) => {
      const orderDiff = (a.order ?? 0) - (b.order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

/**
 * Resolves ordered list items for both smart lists and custom lists.
 * Combines explicit `shelf.items` (preserving exact order + placeholders)
 * with any active library books whose `book.shelves` includes `shelf.id`
 * that weren't explicitly tombstoned in `shelf.items`.
 */
export function resolveShelfEntries(books: readonly Book[], shelf: Shelf): ResolvedCuratedEntry[] {
  const liveBooks = books.filter((b) => b && !b.deletedAt && !b.purgedAt);
  if (shelf.rule) {
    return getBooksBySmartRule(liveBooks, shelf).map((book, index) => ({
      kind: 'book' as const,
      item: {
        id: `smart:${shelf.id}:${book.id}`,
        order: index,
        bookId: book.id,
        createdAt: book.addedAt || 0,
        updatedAt: toTimestampMs(book.updatedAt) || book.addedAt || 0,
        deletedAt: null,
      },
      book,
      title: book.title,
      author: book.author || 'Unknown Author',
      isSynthesizedFromBookShelf: true,
    }));
  }

  const bookMap = new Map<string, Book>();
  for (const b of liveBooks) {
    bookMap.set(b.id, b);
  }

  const tombstonedBookIds = new Set<string>();
  if (Array.isArray(shelf.items)) {
    for (const raw of shelf.items) {
      if (raw && raw.bookId && (raw.deletedAt || raw.purgedAt)) {
        tombstonedBookIds.add(raw.bookId);
      }
    }
  }

  const entries: ResolvedCuratedEntry[] = [];
  const seenBookIds = new Set<string>();

  for (const item of getLiveShelfItems(shelf)) {
    if (item.bookId) {
      const linked = bookMap.get(item.bookId);
      if (!linked) {
        // If book was binned/deleted but item retains placeholder metadata, degrade gracefully;
        // otherwise skip stale book reference.
        if (item.placeholderTitle) {
          entries.push({
            kind: 'placeholder',
            item: { ...item, bookId: undefined },
            book: null,
            title: item.placeholderTitle,
            author: item.placeholderAuthor || '',
          });
        }
        continue;
      }
      if (seenBookIds.has(linked.id)) continue;
      seenBookIds.add(linked.id);
      entries.push({
        kind: 'book',
        item,
        book: linked,
        title: linked.title,
        author: linked.author || 'Unknown Author',
      });
    } else if ((item.placeholderTitle || '').trim()) {
      entries.push({
        kind: 'placeholder',
        item,
        book: null,
        title: (item.placeholderTitle || '').trim(),
        author: (item.placeholderAuthor || '').trim(),
      });
    }
  }

  // Append any library book carrying book.shelves.includes(shelf.id) not yet in shelf.items
  let synthOrder = entries.length;
  for (const b of liveBooks) {
    if (!Array.isArray(b.shelves) || !b.shelves.includes(shelf.id)) continue;
    if (seenBookIds.has(b.id) || tombstonedBookIds.has(b.id)) continue;
    seenBookIds.add(b.id);
    entries.push({
      kind: 'book',
      item: {
        id: `link:${shelf.id}:${b.id}`,
        order: synthOrder++,
        bookId: b.id,
        createdAt: b.addedAt || 0,
        updatedAt: toTimestampMs(b.updatedAt) || b.addedAt || 0,
        deletedAt: null,
      },
      book: b,
      title: b.title,
      author: b.author || 'Unknown Author',
      isSynthesizedFromBookShelf: true,
    });
  }

  return entries;
}

export function getShelfReadingProgress(
  books: readonly Book[],
  shelf: Shelf
): ShelfReadingProgress {
  const entries = resolveShelfEntries(books, shelf);
  const totalCount = entries.length;
  let readCount = 0;
  let linkedCount = 0;
  let placeholderCount = 0;

  for (const entry of entries) {
    if (entry.kind === 'book' && entry.book) {
      linkedCount += 1;
      if (entry.book.status === 'completed') {
        readCount += 1;
      }
    } else {
      placeholderCount += 1;
    }
  }

  const percent = totalCount > 0 ? Math.round((readCount / totalCount) * 100) : 0;
  return {
    readCount,
    totalCount,
    linkedCount,
    placeholderCount,
    percent,
    label: `${readCount} of ${totalCount} read`,
  };
}

export function sortCuratedShelves(shelves: readonly Shelf[]): Shelf[] {
  return shelves
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => {
      const aSmart = Boolean(a.s.isSmart || a.s.rule);
      const bSmart = Boolean(b.s.isSmart || b.s.rule);
      if (aSmart !== bSmart) return aSmart ? -1 : 1;
      if (!aSmart && !bSmart) {
        const aOrder = typeof a.s.order === 'number' ? a.s.order : Number.MAX_SAFE_INTEGER;
        const bOrder = typeof b.s.order === 'number' ? b.s.order : Number.MAX_SAFE_INTEGER;
        if (aOrder !== bOrder) return aOrder - bOrder;
      }
      return a.idx - b.idx;
    })
    .map((pair) => pair.s);
}

/**
 * Materializes explicit ShelfListItem entries for a custom shelf when reordering
 * or modifying items so synthesized book.shelves links become concrete ordered items.
 */
export function materializeShelfItems(
  books: readonly Book[],
  shelf: Shelf,
  now: number = Date.now()
): ShelfListItem[] {
  const entries = resolveShelfEntries(books, shelf);
  const tombstoned = Array.isArray(shelf.items)
    ? shelf.items.filter((it) => it && it.id && (it.deletedAt || it.purgedAt))
    : [];

  const concrete = entries.map((entry, idx): ShelfListItem => {
    const existing = !entry.isSynthesizedFromBookShelf ? entry.item : undefined;
    if (existing) {
      return {
        ...existing,
        order: idx,
      };
    }
    return {
      id: generateShelfUuid(),
      order: idx,
      bookId: entry.book?.id,
      placeholderTitle: entry.book ? undefined : entry.title,
      placeholderAuthor: entry.book ? undefined : entry.author || undefined,
      createdAt: entry.item.createdAt || now,
      updatedAt: now,
      deletedAt: null,
      purgedAt: null,
    };
  });

  return [...concrete, ...tombstoned];
}

export function reorderShelfItemsList(
  items: readonly ShelfListItem[],
  fromIndex: number,
  toIndex: number,
  now: number = Date.now()
): ShelfListItem[] {
  const active = items
    .filter((i) => i && i.id && !i.deletedAt && !i.purgedAt)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0));
  const tombstoned = items.filter((i) => i && i.id && (i.deletedAt || i.purgedAt));

  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= active.length ||
    toIndex >= active.length ||
    fromIndex === toIndex
  ) {
    return items.slice();
  }

  const [moved] = active.splice(fromIndex, 1);
  active.splice(toIndex, 0, moved);

  const reindexed = active.map((item, idx) =>
    item.order === idx && item.id !== moved.id
      ? item
      : { ...item, order: idx, updatedAt: now }
  );
  return [...reindexed, ...tombstoned];
}

export function reorderCustomShelvesOrder(
  shelves: readonly Shelf[],
  fromShelfId: string,
  toShelfId: string,
  now: number = Date.now()
): Shelf[] {
  if (fromShelfId === toShelfId) return shelves.slice();
  const sorted = sortCuratedShelves(shelves);
  const custom = sorted.filter((s) => !s.isSmart && !s.rule && !s.deletedAt && !s.purgedAt);
  const fromIdx = custom.findIndex((s) => s.id === fromShelfId);
  const toIdx = custom.findIndex((s) => s.id === toShelfId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return shelves.slice();

  const [moved] = custom.splice(fromIdx, 1);
  custom.splice(toIdx, 0, moved);

  const orderMap = new Map<string, number>();
  custom.forEach((s, idx) => orderMap.set(s.id, idx));

  const nowIso = new Date(now).toISOString();
  return shelves.map((s) => {
    const nextOrder = orderMap.get(s.id);
    if (nextOrder === undefined) return s;
    if (s.order === nextOrder && s.id !== fromShelfId) return s;
    return {
      ...s,
      order: nextOrder,
      updatedAt: s.order !== nextOrder || s.id === fromShelfId ? nowIso : s.updatedAt,
    };
  });
}

// ==================== OFFLINE TEXT PARSER & FUZZY MATCHING ====================

export interface ParsedCuratedTextLine {
  rawLine: string;
  title: string;
  author: string;
}

export function normalizeTextForMatch(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`ʻ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0900-\u097f]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingArticles(normalized: string): string {
  return normalized.replace(/^(the|a|an)\s+/i, '').trim();
}

function stripWrappingQuotes(str: string): string {
  const s = str.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'")) ||
    (s.startsWith('“') && s.endsWith('”')) ||
    (s.startsWith('‘') && s.endsWith('’'))
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
}

function stripTrailingYearOrMeta(str: string): string {
  // Strip trailing year/tag notes like "(2018)" or "[PDF]" on pasted entries
  return str
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/i, '')
    .replace(/\s*\[[^\]]{1,24}\]\s*$/i, '')
    .trim();
}

/**
 * Parses pasted book list text (offline, zero network) handling messy inputs:
 * - "Title - Author", "Title — Author", "Title – Author", "Title | Author"
 * - "Title by Author" (case-insensitive)
 * - Numbered ("1. ...", "2) ...", "03 - ...", "#4 ...")
 * - Bulleted ("- ...", "* ...", "• ...", "[ ] ...", "- [x] ...")
 * - Bare titles without an author ("Atomic Habits")
 */
export function parseCuratedTextLines(rawText: string): ParsedCuratedTextLine[] {
  if (!rawText || typeof rawText !== 'string') return [];

  const lines = rawText.split(/\r?\n/);
  const parsed: ParsedCuratedTextLine[] = [];

  for (const originalLine of lines) {
    let line = originalLine.trim();
    if (!line) continue;
    // Skip pure horizontal rules / markdown dividers / headers with no book info
    if (/^[-=*_•·]{3,}$/.test(line)) continue;

    // Repeatedly strip common list / checkbox / numbering prefixes
    let prev = '';
    while (line !== prev) {
      prev = line;
      line = line
        .replace(/^[-*•·‣◦–—+]\s+/, '')
        .replace(/^\[[ xX]?\]\s+/, '')
        .replace(/^#?\(?\d{1,3}[.):\-]\s+/, '')
        .replace(/^#?\d{1,3}\s+(?=[A-Z"'“‘a-z])/, '')
        .trim();
    }

    if (!line || /^[-=*_]{2,}$/.test(line)) continue;

    let title = '';
    let author = '';

    // 1. Prefer explicit pipe separator or spaced dashes ("Title - Author", "Title — Author", "Title – Author")
    // Note: require whitespace around `-` so hyphenated titles like "Catch-22" stay intact!
    const pipeMatch = /^(.+?)\s+\|\s+(.+)$/.exec(line);
    const spacedDashMatch = /^(.+?)\s+(?:—|–|-)\s+(.+)$/.exec(line);
    // For "by", find the last occurrence of whitespace + by + whitespace (so "Stand by Me by Stephen King" works!)
    const byMatch = /^(.+)\s+by\s+([^–—|\n]{2,80})$/i.exec(line);
    // Compact em-dash without spaces ("Atomic Habits—James Clear")
    const tightEmDashMatch = /^(.+?)—(.+)$/.exec(line);

    if (pipeMatch) {
      title = pipeMatch[1];
      author = pipeMatch[2];
    } else if (spacedDashMatch) {
      title = spacedDashMatch[1];
      author = spacedDashMatch[2];
    } else if (byMatch) {
      title = byMatch[1];
      author = byMatch[2];
    } else if (tightEmDashMatch) {
      title = tightEmDashMatch[1];
      author = tightEmDashMatch[2];
    } else {
      title = line;
      author = '';
    }

    title = stripWrappingQuotes(stripTrailingYearOrMeta(title));
    author = stripWrappingQuotes(stripTrailingYearOrMeta(author));
    // Re-strip quotes inside split sides (e.g. `"Atomic Habits" - James Clear`)
    title = stripWrappingQuotes(title);
    author = stripWrappingQuotes(author);

    if (!title) continue;

    parsed.push({
      rawLine: originalLine.trim(),
      title,
      author,
    });
  }

  return parsed;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) dp[j] = j;

  for (let i = 1; i <= m; i += 1) {
    let prevDiag = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      if (a.charCodeAt(i - 1) === b.charCodeAt(j - 1)) {
        dp[j] = prevDiag;
      } else {
        dp[j] = 1 + Math.min(prevDiag, dp[j], dp[j - 1]);
      }
      prevDiag = temp;
    }
  }
  return dp[n];
}

function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  const dist = levenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 ? intersection / union : 0;
}

export function computeBookMatchScore(
  queryTitle: string,
  queryAuthor: string,
  book: Book
): number {
  const qTitleNorm = normalizeTextForMatch(queryTitle);
  const bTitleNorm = normalizeTextForMatch(book.title);
  if (!qTitleNorm || !bTitleNorm) return 0;

  const qTitleNoArt = stripLeadingArticles(qTitleNorm);
  const bTitleNoArt = stripLeadingArticles(bTitleNorm);

  // Also compare main title before ":" subtitle when exact main title matches
  const bMainTitle = normalizeTextForMatch((book.title || '').split(':')[0]);

  let titleScore = Math.max(
    stringSimilarity(qTitleNorm, bTitleNorm),
    stringSimilarity(qTitleNoArt, bTitleNoArt),
    tokenOverlapScore(qTitleNoArt, bTitleNoArt)
  );

  if (qTitleNorm === bTitleNorm || qTitleNoArt === bTitleNoArt) {
    titleScore = 1;
  } else if (qTitleNoArt.length >= 4 && qTitleNoArt === stripLeadingArticles(bMainTitle)) {
    titleScore = Math.max(titleScore, 0.92);
  }

  if (titleScore < 0.72) return 0;

  const qAuthorNorm = normalizeTextForMatch(queryAuthor);
  const bAuthorNorm = normalizeTextForMatch(book.author);

  if (!qAuthorNorm || !bAuthorNorm) {
    return titleScore >= 0.88 ? titleScore * 0.94 : 0;
  }

  const authorSim = Math.max(
    stringSimilarity(qAuthorNorm, bAuthorNorm),
    tokenOverlapScore(qAuthorNorm, bAuthorNorm),
    // Handle last-name / initials vs full author name (e.g. "Clear" vs "James Clear")
    bAuthorNorm.includes(qAuthorNorm) || qAuthorNorm.includes(bAuthorNorm) ? 0.9 : 0
  );

  if (titleScore >= 0.95 && authorSim >= 0.45) {
    return 0.85 * titleScore + 0.15 * authorSim;
  }
  if (titleScore >= 0.84 && authorSim >= 0.68) {
    return 0.72 * titleScore + 0.28 * authorSim;
  }
  return 0;
}

export function findBestBookMatch(
  queryTitle: string,
  queryAuthor: string,
  books: readonly Book[]
): { book: Book; score: number } | null {
  let bestBook: Book | null = null;
  let bestScore = 0;

  for (const book of books) {
    if (!book || book.deletedAt || book.purgedAt) continue;
    const score = computeBookMatchScore(queryTitle, queryAuthor, book);
    if (score > bestScore) {
      bestScore = score;
      bestBook = book;
    }
  }

  if (!bestBook || bestScore < 0.8) return null;
  return { book: bestBook, score: bestScore };
}

export type ParsedPreviewRowStatus = 'matched' | 'placeholder' | 'duplicate';

export interface CuratedImportPreviewRow {
  rowId: string;
  rawLine: string;
  title: string;
  author: string;
  status: ParsedPreviewRowStatus;
  matchedBook: Book | null;
  matchScore: number;
  included: boolean;
  duplicateReason?: 'in_paste' | 'in_list';
}

export function matchParsedLinesToBooks(
  parsedLines: readonly ParsedCuratedTextLine[],
  books: readonly Book[],
  existingShelfEntries: readonly ResolvedCuratedEntry[] = []
): CuratedImportPreviewRow[] {
  const existingBookIds = new Set(
    existingShelfEntries
      .map((e) => e.book?.id)
      .filter((id): id is string => Boolean(id))
  );
  const existingKeys = new Set(
    existingShelfEntries.map((e) => {
      const t = stripLeadingArticles(normalizeTextForMatch(e.title));
      const a = normalizeTextForMatch(e.author);
      return `${t}::${a}`;
    })
  );

  const seenBookIds = new Set<string>();
  const seenTextKeys = new Set<string>();

  return parsedLines.map((parsed, idx) => {
    const match = findBestBookMatch(parsed.title, parsed.author, books);
    const normKey = `${stripLeadingArticles(normalizeTextForMatch(parsed.title))}::${normalizeTextForMatch(parsed.author)}`;
    const titleOnlyKey = `${stripLeadingArticles(normalizeTextForMatch(parsed.title))}::`;

    let duplicateReason: 'in_paste' | 'in_list' | undefined;
    if (match) {
      if (existingBookIds.has(match.book.id)) duplicateReason = 'in_list';
      else if (seenBookIds.has(match.book.id)) duplicateReason = 'in_paste';
      seenBookIds.add(match.book.id);
    } else {
      if (existingKeys.has(normKey) || existingKeys.has(titleOnlyKey)) {
        duplicateReason = 'in_list';
      } else if (seenTextKeys.has(normKey)) {
        duplicateReason = 'in_paste';
      }
      seenTextKeys.add(normKey);
    }

    const status: ParsedPreviewRowStatus = duplicateReason
      ? 'duplicate'
      : match
        ? 'matched'
        : 'placeholder';

    return {
      rowId: `row-${idx}-${generateShelfUuid().slice(0, 8)}`,
      rawLine: parsed.rawLine,
      title: match ? match.book.title : parsed.title,
      author: match ? match.book.author || parsed.author : parsed.author,
      status,
      matchedBook: match?.book ?? null,
      matchScore: match?.score ?? 0,
      included: status !== 'duplicate',
      duplicateReason,
    };
  });
}

// ==================== LIST ACTIONS (CONVERT, DUPLICATE, EXPORT) ====================

export function buildShelfItemsFromPreviewRows(
  rows: readonly CuratedImportPreviewRow[],
  startOrder = 0,
  now: number = Date.now()
): { items: ShelfListItem[]; linkedBookIds: string[] } {
  const items: ShelfListItem[] = [];
  const linkedBookIds: string[] = [];
  let order = startOrder;

  for (const row of rows) {
    if (!row.included) continue;
    if (row.matchedBook) {
      linkedBookIds.push(row.matchedBook.id);
      items.push({
        id: generateShelfUuid(),
        order: order++,
        bookId: row.matchedBook.id,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgedAt: null,
      });
    } else if (row.title.trim()) {
      items.push({
        id: generateShelfUuid(),
        order: order++,
        placeholderTitle: row.title.trim(),
        placeholderAuthor: row.author.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgedAt: null,
      });
    }
  }

  return { items, linkedBookIds };
}

export function createBookFromPlaceholderItem(
  shelf: Shelf,
  item: ShelfListItem,
  newBookId: string = generateShelfUuid(),
  now: number = Date.now()
): { newBook: Book; updatedShelf: Shelf } {
  const title = (item.placeholderTitle || 'Untitled Book').trim();
  const author = (item.placeholderAuthor || 'Unknown Author').trim();
  const nowIso = new Date(now).toISOString();

  const newBook: Book = {
    id: newBookId,
    title,
    author,
    genre: 'Others',
    totalPages: 0,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    format: 'paperback',
    shelves: [shelf.id],
    addedAt: now,
    updatedAt: nowIso,
    deletedAt: null,
    purgedAt: null,
  };

  const existingItems = Array.isArray(shelf.items) ? shelf.items : [];
  const updatedItems = existingItems.map((it) =>
    it.id === item.id
      ? {
          ...it,
          bookId: newBookId,
          updatedAt: now,
        }
      : it
  );

  return {
    newBook,
    updatedShelf: {
      ...shelf,
      items: updatedItems,
      updatedAt: nowIso,
    },
  };
}

export function duplicateCuratedShelf(
  source: Shelf,
  books: readonly Book[],
  newShelfId: string = `shelf:custom_${generateShelfUuid()}`,
  now: number = Date.now()
): { duplicatedShelf: Shelf; linkedBookIds: string[] } {
  const entries = resolveShelfEntries(books, source);
  const items: ShelfListItem[] = [];
  const linkedBookIds: string[] = [];

  entries.forEach((entry, idx) => {
    if (entry.kind === 'book' && entry.book) {
      linkedBookIds.push(entry.book.id);
      items.push({
        id: generateShelfUuid(),
        order: idx,
        bookId: entry.book.id,
        note: entry.item.note,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgedAt: null,
      });
    } else {
      items.push({
        id: generateShelfUuid(),
        order: idx,
        placeholderTitle: entry.title,
        placeholderAuthor: entry.author || undefined,
        note: entry.item.note,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgedAt: null,
      });
    }
  });

  const nowIso = new Date(now).toISOString();
  const baseName = (source.name || 'Curated List').trim();
  const duplicatedShelf: Shelf = {
    id: newShelfId,
    name: `${baseName} (Copy)`,
    icon: source.icon || '📚',
    color: source.color,
    description: source.description,
    sourceNote: source.sourceNote,
    sourceUrl: source.sourceUrl,
    items,
    createdAt: now,
    updatedAt: nowIso,
    deletedAt: null,
    purgedAt: null,
  };

  return { duplicatedShelf, linkedBookIds };
}

export function exportCuratedShelfToMarkdown(
  shelf: Shelf,
  books: readonly Book[]
): string {
  const entries = resolveShelfEntries(books, shelf);
  const progress = getShelfReadingProgress(books, shelf);
  const lines: string[] = [];

  lines.push(`# ${shelf.icon ? `${shelf.icon} ` : ''}${shelf.name}`);
  if (shelf.description?.trim()) {
    lines.push('');
    lines.push(`> ${shelf.description.trim()}`);
  }

  lines.push('');
  if (shelf.sourceNote?.trim() || shelf.sourceUrl?.trim()) {
    const srcParts: string[] = [];
    if (shelf.sourceNote?.trim()) srcParts.push(shelf.sourceNote.trim());
    if (shelf.sourceUrl?.trim()) srcParts.push(shelf.sourceUrl.trim());
    lines.push(`- **Source:** ${srcParts.join(' · ')}`);
  }
  lines.push(`- **Progress:** ${progress.label} (${progress.percent}%)`);
  lines.push('');

  if (entries.length === 0) {
    lines.push('_No books in this list yet._');
  } else {
    entries.forEach((entry, idx) => {
      const checked = entry.book?.status === 'completed' ? 'x' : ' ';
      const authorPart = entry.author ? ` — ${entry.author}` : '';
      const statusPart = entry.book
        ? entry.book.status === 'completed'
          ? ' *(Completed)*'
          : entry.book.status === 'reading'
            ? ' *(Reading)*'
            : entry.book.status === 'paused'
              ? ' *(On Hold)*'
              : entry.book.status === 'abandoned'
                ? ' *(Dropped)*'
                : ' *(To Read)*'
        : ' *(Placeholder)*';
      lines.push(`${idx + 1}. [${checked}] **${entry.title}**${authorPart}${statusPart}`);
    });
  }

  return lines.join('\n');
}

// ==================== PER-LIST & PER-ITEM SYNC MERGE ====================

const RESERVED_SHELF_ITEM_KEYS = new Set([
  'id',
  'order',
  'bookId',
  'placeholderTitle',
  'placeholderAuthor',
  'note',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'purgedAt',
]);

const RESERVED_SHELF_KEYS = new Set([
  'id',
  'name',
  'icon',
  'color',
  'description',
  'sourceNote',
  'sourceUrl',
  'order',
  'items',
  'isSmart',
  'rule',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'purgedAt',
]);

function extractUnknownFields<T extends object>(
  obj: T,
  reservedKeys: ReadonlySet<string>
): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (!reservedKeys.has(key) && val !== undefined) {
      extra[key] = val;
    }
  }
  return extra;
}

export function normalizeShelfListItem(
  raw: ShelfListItem,
  fallbackMs: number = Date.now()
): ShelfListItem {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : generateShelfUuid();
  const createdAt = toTimestampMs(raw.createdAt) || fallbackMs;
  const purgedMs = toTimestampMs(raw.purgedAt);
  const deletedMs = toTimestampMs(raw.deletedAt) || purgedMs;
  const updatedAt = Math.max(toTimestampMs(raw.updatedAt) || createdAt, deletedMs, purgedMs);
  const order = typeof raw.order === 'number' && Number.isFinite(raw.order) ? raw.order : 0;

  return {
    ...raw,
    id,
    order,
    createdAt,
    updatedAt,
    deletedAt: deletedMs > 0 ? deletedMs : null,
    purgedAt: purgedMs > 0 ? purgedMs : null,
  };
}

export function mergeShelfListItems(
  localItems?: ShelfListItem[] | null,
  remoteItems?: ShelfListItem[] | null
): ShelfListItem[] | undefined {
  const hasLocal = Array.isArray(localItems);
  const hasRemote = Array.isArray(remoteItems);
  if (!hasLocal && !hasRemote) return undefined;
  if (hasLocal && !hasRemote) {
    return localItems!.filter((i) => i && typeof i === 'object').map((i) => normalizeShelfListItem(i));
  }
  if (!hasLocal && hasRemote) {
    return remoteItems!.filter((i) => i && typeof i === 'object').map((i) => normalizeShelfListItem(i));
  }

  const map = new Map<string, ShelfListItem>();

  for (const raw of localItems!) {
    if (!raw || typeof raw !== 'object') continue;
    const item = normalizeShelfListItem(raw);
    const prev = map.get(item.id);
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(item.id, item);
    }
  }

  for (const raw of remoteItems!) {
    if (!raw || typeof raw !== 'object') continue;
    const incoming = normalizeShelfListItem(raw);
    const existing = map.get(incoming.id);
    if (!existing) {
      map.set(incoming.id, incoming);
      continue;
    }

    const existingPurged = toTimestampMs(existing.purgedAt);
    const incomingPurged = toTimestampMs(incoming.purgedAt);
    if (existingPurged > 0 || incomingPurged > 0) {
      const purgedAt = Math.max(existingPurged, incomingPurged);
      const winner = incomingPurged >= existingPurged ? incoming : existing;
      const loser = winner === incoming ? existing : incoming;
      const deletedAt = toTimestampMs(winner.deletedAt) || purgedAt;
      const updatedAt = Math.max(existing.updatedAt, incoming.updatedAt, purgedAt);
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_ITEM_KEYS),
        ...winner,
        placeholderTitle: undefined,
        placeholderAuthor: undefined,
        note: undefined,
        deletedAt,
        purgedAt,
        updatedAt,
      });
      continue;
    }

    const existingDeleted = toTimestampMs(existing.deletedAt);
    const incomingDeleted = toTimestampMs(incoming.deletedAt);
    if ((existingDeleted > 0) !== (incomingDeleted > 0)) {
      const tombstone = existingDeleted > 0 ? existing : incoming;
      const active = existingDeleted > 0 ? incoming : existing;
      const tombstoneTime = Math.max(tombstone.updatedAt, toTimestampMs(tombstone.deletedAt));
      const activeTime = active.updatedAt;
      const winner = tombstoneTime >= activeTime ? tombstone : active;
      const loser = winner === tombstone ? active : tombstone;
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_ITEM_KEYS),
        ...winner,
      });
      continue;
    }

    if (existingDeleted > 0 && incomingDeleted > 0) {
      const winner = incoming.updatedAt > existing.updatedAt ? incoming : existing;
      const loser = winner === incoming ? existing : incoming;
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_ITEM_KEYS),
        ...winner,
      });
      continue;
    }

    // Both active: newest item wins; preserve unknown fields from both
    const winner = incoming.updatedAt > existing.updatedAt ? incoming : existing;
    const loser = winner === incoming ? existing : incoming;
    map.set(incoming.id, {
      ...extractUnknownFields(loser, RESERVED_SHELF_ITEM_KEYS),
      ...winner,
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    const orderDiff = (a.order ?? 0) - (b.order ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

function getShelfTimestampMs(shelf: Shelf): number {
  return Math.max(
    toTimestampMs(shelf.updatedAt),
    toTimestampMs(shelf.deletedAt),
    toTimestampMs(shelf.purgedAt),
    shelf.createdAt || 0
  );
}

/**
 * Per-list and per-item sync merge for Shelf / Curated Lists:
 * - Deleting a list never deletes books (books stay intact).
 * - Preserves unknown fields on both Shelf and ShelfListItem for forward/backward compatibility.
 * - Merges `items` independently per item.id so edits/additions on two devices to the same list combine cleanly.
 * - Preserves local `items` if an older v1 remote payload lacks `items`.
 */
export function mergeCuratedShelves(
  localShelves: readonly Shelf[],
  remoteShelves: readonly Shelf[]
): Shelf[] {
  const map = new Map<string, Shelf>();

  for (const shelf of localShelves) {
    if (!shelf || !shelf.id) continue;
    map.set(shelf.id, shelf);
  }

  for (const incoming of remoteShelves) {
    if (!incoming || !incoming.id) continue;
    const existing = map.get(incoming.id);
    if (!existing) {
      map.set(incoming.id, incoming);
      continue;
    }

    const existingPurged = toTimestampMs(existing.purgedAt);
    const incomingPurged = toTimestampMs(incoming.purgedAt);
    if (existingPurged > 0 || incomingPurged > 0) {
      const purgedAt = Math.max(existingPurged, incomingPurged);
      const winner = incomingPurged >= existingPurged ? incoming : existing;
      const loser = winner === incoming ? existing : incoming;
      const deletedAt = toTimestampMs(winner.deletedAt) || purgedAt;
      const updatedAt = Math.max(getShelfTimestampMs(existing), getShelfTimestampMs(incoming), purgedAt);
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_KEYS),
        ...winner,
        description: undefined,
        sourceNote: undefined,
        sourceUrl: undefined,
        items: undefined,
        deletedAt,
        purgedAt,
        updatedAt,
      });
      continue;
    }

    const existingDeleted = toTimestampMs(existing.deletedAt);
    const incomingDeleted = toTimestampMs(incoming.deletedAt);
    if ((existingDeleted > 0) !== (incomingDeleted > 0)) {
      const tombstone = existingDeleted > 0 ? existing : incoming;
      const active = existingDeleted > 0 ? incoming : existing;
      const tombstoneTime = Math.max(getShelfTimestampMs(tombstone), toTimestampMs(tombstone.deletedAt));
      const activeTime = getShelfTimestampMs(active);
      const winner = tombstoneTime >= activeTime ? tombstone : active;
      const loser = winner === tombstone ? active : tombstone;
      const mergedItems = mergeShelfListItems(existing.items, incoming.items);
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_KEYS),
        ...winner,
        ...(mergedItems !== undefined ? { items: mergedItems } : {}),
      });
      continue;
    }

    if (existingDeleted > 0 && incomingDeleted > 0) {
      const remoteWins = getShelfTimestampMs(incoming) > getShelfTimestampMs(existing);
      const winner = remoteWins ? incoming : existing;
      const loser = remoteWins ? existing : incoming;
      const mergedItems = mergeShelfListItems(existing.items, incoming.items);
      map.set(incoming.id, {
        ...extractUnknownFields(loser, RESERVED_SHELF_KEYS),
        ...winner,
        ...(mergedItems !== undefined ? { items: mergedItems } : {}),
      });
      continue;
    }

    // Both active: newest timestamp wins for list metadata,
    // unknown fields preserved from both sides, AND items merged per item.id!
    const localTime = getShelfTimestampMs(existing);
    const remoteTime = getShelfTimestampMs(incoming);
    const remoteWins = remoteTime > localTime;
    const winner = remoteWins ? incoming : existing;
    const loser = remoteWins ? existing : incoming;
    const mergedItems = mergeShelfListItems(existing.items, incoming.items);

    map.set(incoming.id, {
      ...extractUnknownFields(loser, RESERVED_SHELF_KEYS),
      ...winner,
      // Preserve curated fields from v2 local when incoming v1 lacks them
      color: winner.color ?? loser.color,
      sourceNote: winner.sourceNote ?? (remoteWins && !('sourceNote' in incoming) ? existing.sourceNote : winner.sourceNote),
      sourceUrl: winner.sourceUrl ?? (remoteWins && !('sourceUrl' in incoming) ? existing.sourceUrl : winner.sourceUrl),
      order: winner.order ?? (remoteWins && !('order' in incoming) ? existing.order : winner.order),
      ...(mergedItems !== undefined ? { items: mergedItems } : {}),
    });
  }

  return Array.from(map.values());
}
