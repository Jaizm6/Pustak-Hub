import type {
  Book,
  BookHighlight,
  BookNote,
  BookSource,
  BookStatus,
  ProgressLogEntry,
  Quote,
  Shelf,
  ShelfListItem,
} from '../types/book';
import { getBookProgressPercent } from './bookProgress';

export type DuplicateConfidence = 'exact-isbn' | 'exact-title-author' | 'fuzzy-title-author';

export interface DuplicateGroup {
  id: string;
  confidence: DuplicateConfidence;
  confidenceLabel: string;
  confidenceScore: number;
  reason: string;
  books: Book[];
  defaultKeepId: string;
}

export interface DuplicateMatchResult {
  book: Book;
  confidence: DuplicateConfidence;
  confidenceLabel: string;
  confidenceScore: number;
  reason: string;
}

export interface DuplicateMergeStats {
  mergedBooksCount: number;
  keptQuotesCount: number;
  duplicateQuotesMarked: number;
  keptNotesCount: number;
  duplicateNotesMarked: number;
  mergedLinksCount: number;
  repointedListItems: number;
}

export interface DuplicateMergeResult {
  nextBooks: Book[];
  nextShelves: Shelf[];
  keptBook: Book;
  stats: DuplicateMergeStats;
}

const STATUS_RANK: Record<BookStatus, number> = {
  planned: 0,
  paused: 1,
  abandoned: 1,
  reading: 2,
  completed: 3,
};

const CONFIDENCE_META: Record<
  DuplicateConfidence,
  { label: string; score: number }
> = {
  'exact-isbn': { label: 'Exact ISBN', score: 100 },
  'exact-title-author': { label: 'Exact title & author', score: 92 },
  'fuzzy-title-author': { label: 'Similar title & author', score: 78 },
};

export function normalizeIsbnForDup(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[^0-9xX]/g, '').toUpperCase();
  if (cleaned.length === 10 || cleaned.length === 13) return cleaned;
  return '';
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeTitleForDup(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  let s = stripAccents(raw).toLowerCase().trim();
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) {
    s = s.slice(0, colonIdx).trim();
  }
  s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(the|a|an)\s+/i, '').trim();
  return s;
}

export function normalizeFirstAuthorForDup(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const firstSegment = raw.split(/\s*(?:,|;|&|\/|\band\b)\s*/i)[0] || '';
  return stripAccents(firstSegment)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const alen = a.length;
  const blen = b.length;
  if (alen === 0) return blen;
  if (blen === 0) return alen;
  if (Math.abs(alen - blen) > 3) return Math.abs(alen - blen);

  const dp: number[][] = Array.from({ length: alen + 1 }, () => new Array<number>(blen + 1).fill(0));
  for (let i = 0; i <= alen; i += 1) dp[i][0] = i;
  for (let j = 0; j <= blen; j += 1) dp[0][j] = j;

  for (let i = 1; i <= alen; i += 1) {
    for (let j = 1; j <= blen; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[alen][blen];
}

function titleEditThreshold(len: number): number {
  if (len >= 10) return 2;
  if (len >= 5) return 1;
  return 0;
}

function authorEditThreshold(len: number): number {
  return len >= 5 ? 1 : 0;
}

interface IndexedBook {
  book: Book;
  isbn: string;
  normTitle: string;
  normAuthor: string;
}

function indexBook(book: Book): IndexedBook {
  return {
    book,
    isbn: normalizeIsbnForDup(book.isbn),
    normTitle: normalizeTitleForDup(book.title),
    normAuthor: normalizeFirstAuthorForDup(book.author),
  };
}

function comparePair(
  a: IndexedBook,
  b: IndexedBook
): { confidence: DuplicateConfidence; reason: string } | null {
  if (a.isbn && b.isbn && a.isbn === b.isbn) {
    return { confidence: 'exact-isbn', reason: `Matching ISBN (${a.isbn})` };
  }
  if (!a.normTitle || !b.normTitle) return null;

  const bothHaveAuthors = Boolean(a.normAuthor && b.normAuthor);
  if (!bothHaveAuthors) return null;

  if (a.normTitle === b.normTitle && a.normAuthor === b.normAuthor) {
    return { confidence: 'exact-title-author', reason: 'Same normalized title & author' };
  }

  const maxTitleLen = Math.max(a.normTitle.length, b.normTitle.length);
  const titleDist = damerauLevenshtein(a.normTitle, b.normTitle);
  if (titleDist > titleEditThreshold(maxTitleLen)) return null;

  const maxAuthorLen = Math.max(a.normAuthor.length, b.normAuthor.length);
  const authorDist = damerauLevenshtein(a.normAuthor, b.normAuthor);
  if (authorDist > authorEditThreshold(maxAuthorLen)) return null;

  return { confidence: 'fuzzy-title-author', reason: 'Similar title & author' };
}

export function getBookDataRichnessScore(book: Book): number {
  const activeNotes = (book.noteItems || []).filter((n) => !n.deletedAt && !n.purgedAt).length;
  const legacyNote = book.notes?.trim() ? 1 : 0;
  const activeQuotes = (book.quotes || []).filter((q) => !q.deletedAt && !q.purgedAt).length;
  const activeHighlights = (book.highlights || []).filter((h) => !h.deletedAt && !h.purgedAt).length;
  const activeSources = (book.sources || []).filter((s) => !s.deletedAt).length;
  const legacyLinks = (book.tgLink ? 1 : 0) + (book.gdriveUrl ? 1 : 0) + (book.pdfDriveUrl ? 1 : 0);

  return (
    activeNotes * 10 +
    legacyNote * 6 +
    activeQuotes * 8 +
    activeHighlights * 5 +
    (activeSources + legacyLinks) * 4 +
    (book.shelves?.length || 0) * 2 +
    (book.tags?.length || 0) * 2 +
    (book.hasLocalCover || book.coverUrl ? 6 : 0) +
    (book.synopsis?.trim() ? 4 : 0) +
    (book.isbn?.trim() ? 3 : 0) +
    (book.rating > 0 ? 3 : 0) +
    (book.pagesRead > 0 ? 3 : 0) +
    STATUS_RANK[book.status] * 2
  );
}

function pickDefaultKeepId(books: Book[]): string {
  return books
    .slice()
    .sort((a, b) => {
      const scoreDiff = getBookDataRichnessScore(b) - getBookDataRichnessScore(a);
      if (scoreDiff !== 0) return scoreDiff;
      return (a.addedAt || 0) - (b.addedAt || 0);
    })[0].id;
}

function higherConfidence(a: DuplicateConfidence, b: DuplicateConfidence): DuplicateConfidence {
  return CONFIDENCE_META[a].score >= CONFIDENCE_META[b].score ? a : b;
}

export function detectDuplicateGroups(books: Book[]): DuplicateGroup[] {
  const active = books.filter((b) => !b.deletedAt && !b.purgedAt);
  if (active.length < 2) return [];

  const indexed = active.map(indexBook);
  const parent = indexed.map((_, idx) => idx);
  const find = (x: number): number => {
    let cur = x;
    while (parent[cur] !== cur) {
      parent[cur] = parent[parent[cur]];
      cur = parent[cur];
    }
    return cur;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Bucket by ISBN and normalized title prefix/first char to stay fast on large libraries
  const isbnBuckets = new Map<string, number[]>();
  const titleBuckets = new Map<string, number[]>();
  indexed.forEach((item, idx) => {
    if (item.isbn) {
      const list = isbnBuckets.get(item.isbn) || [];
      list.push(idx);
      isbnBuckets.set(item.isbn, list);
    }
    if (item.normTitle) {
      const key = item.normTitle.slice(0, 2);
      const list = titleBuckets.get(key) || [];
      list.push(idx);
      titleBuckets.set(key, list);
    }
  });

  const edgeConfidence = new Map<number, { confidence: DuplicateConfidence; reason: string }>();
  const seenPairs = new Set<string>();

  const recordEdge = (i: number, j: number, match: { confidence: DuplicateConfidence; reason: string }) => {
    union(i, j);
    const root = find(i);
    const existing = edgeConfidence.get(root);
    if (!existing || CONFIDENCE_META[match.confidence].score > CONFIDENCE_META[existing.confidence].score) {
      edgeConfidence.set(root, match);
    }
  };

  const inspectBucket = (indices: number[]) => {
    for (let x = 0; x < indices.length; x += 1) {
      for (let y = x + 1; y < indices.length; y += 1) {
        const i = indices[x];
        const j = indices[y];
        const pairKey = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);
        const match = comparePair(indexed[i], indexed[j]);
        if (match) recordEdge(i, j, match);
      }
    }
  };

  isbnBuckets.forEach(inspectBucket);
  titleBuckets.forEach(inspectBucket);

  const grouped = new Map<number, { books: Book[]; confidence: DuplicateConfidence; reason: string }>();
  indexed.forEach((item, idx) => {
    const root = find(idx);
    const entry = grouped.get(root);
    if (!entry) {
      const meta = edgeConfidence.get(root) || {
        confidence: 'fuzzy-title-author' as DuplicateConfidence,
        reason: 'Similar title & author',
      };
      grouped.set(root, { books: [item.book], confidence: meta.confidence, reason: meta.reason });
    } else {
      entry.books.push(item.book);
      const meta = edgeConfidence.get(root);
      if (meta) {
        entry.confidence = higherConfidence(entry.confidence, meta.confidence);
      }
    }
  });

  const groups: DuplicateGroup[] = [];
  grouped.forEach((entry) => {
    if (entry.books.length < 2) return;
    const defaultKeepId = pickDefaultKeepId(entry.books);
    const meta = CONFIDENCE_META[entry.confidence];
    const sortedIds = entry.books.map((b) => b.id).sort().join('|');
    groups.push({
      id: `dup_${sortedIds}`,
      confidence: entry.confidence,
      confidenceLabel: meta.label,
      confidenceScore: meta.score,
      reason: entry.reason,
      books: entry.books,
      defaultKeepId,
    });
  });

  return groups.sort((a, b) => b.confidenceScore - a.confidenceScore);
}

export function findExistingDuplicateMatch(
  candidate: Partial<Pick<Book, 'title' | 'author' | 'isbn' | 'id'>>,
  libraryBooks: Book[]
): DuplicateMatchResult | null {
  const probe = indexBook({
    id: candidate.id || '__candidate__',
    title: candidate.title || '',
    author: candidate.author || '',
    genre: '',
    totalPages: 0,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    addedAt: 0,
    isbn: candidate.isbn,
  });
  if (!probe.isbn && (!probe.normTitle || !probe.normAuthor)) return null;

  let best: DuplicateMatchResult | null = null;
  for (const existing of libraryBooks) {
    if (existing.deletedAt || existing.purgedAt) continue;
    if (candidate.id && existing.id === candidate.id) continue;
    const match = comparePair(probe, indexBook(existing));
    if (!match) continue;
    const meta = CONFIDENCE_META[match.confidence];
    if (!best || meta.score > best.confidenceScore) {
      best = {
        book: existing,
        confidence: match.confidence,
        confidenceLabel: meta.label,
        confidenceScore: meta.score,
        reason: match.reason,
      };
    }
  }
  return best;
}

function normalizeUrlKey(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '').toLowerCase();
}

function unionSources(books: Book[], now: number): BookSource[] {
  const byUrl = new Map<string, BookSource>();
  for (const b of books) {
    const entries: BookSource[] = [];
    if (Array.isArray(b.sources)) {
      entries.push(...b.sources);
    }
    const legacyUrls: Array<[string, string | undefined]> = [
      ['Telegram', b.tgLink],
      ['Google Drive', b.gdriveUrl],
      ['PDF Drive', b.pdfDriveUrl],
    ];
    for (const [label, rawUrl] of legacyUrls) {
      if (rawUrl && rawUrl.trim()) {
        entries.push({
          id: `legacy_${b.id}_${label.toLowerCase().replace(/\s+/g, '_')}`,
          title: label,
          url: rawUrl.trim(),
          createdAt: b.addedAt || now,
          updatedAt: Number(b.updatedAt) || b.addedAt || now,
          deletedAt: null,
        });
      }
    }

    for (const src of entries) {
      if (!src || src.deletedAt) continue;
      const key = normalizeUrlKey(src.url);
      if (!key) continue;
      const existing = byUrl.get(key);
      if (!existing || (src.updatedAt || 0) > (existing.updatedAt || 0)) {
        byUrl.set(key, src);
      }
    }
  }
  return Array.from(byUrl.values());
}

function unionStringsCaseInsensitive(lists: Array<string[] | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const trimmed = typeof item === 'string' ? item.trim() : '';
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function unionQuotesKeepAllMarkIdentical(books: Book[], now: number): { quotes: Quote[]; duplicateMarked: number } {
  const out: Quote[] = [];
  const seenIds = new Set<string>();
  const firstIdByText = new Map<string, string>();
  let duplicateMarked = 0;

  for (const b of books) {
    for (const q of b.quotes || []) {
      if (!q || q.purgedAt || seenIds.has(q.id)) continue;
      seenIds.add(q.id);
      if (q.deletedAt) {
        out.push(q);
        continue;
      }
      const key = (q.text || '').trim();
      const firstId = key ? firstIdByText.get(key) : undefined;
      if (firstId) {
        duplicateMarked += 1;
        out.push({ ...q, duplicateOf: q.duplicateOf || firstId, updatedAt: now });
      } else {
        if (key) firstIdByText.set(key, q.id);
        out.push(q);
      }
    }
  }
  return { quotes: out, duplicateMarked };
}

function unionNotesKeepAllMarkIdentical(books: Book[], now: number): { notes: BookNote[]; duplicateMarked: number } {
  const out: BookNote[] = [];
  const seenIds = new Set<string>();
  const firstIdByText = new Map<string, string>();
  let duplicateMarked = 0;

  for (const b of books) {
    for (const n of b.noteItems || []) {
      if (!n || n.purgedAt || seenIds.has(n.id)) continue;
      seenIds.add(n.id);
      if (n.deletedAt) {
        out.push(n);
        continue;
      }
      const key = (n.text || '').trim();
      const firstId = key ? firstIdByText.get(key) : undefined;
      if (firstId) {
        duplicateMarked += 1;
        out.push({ ...n, duplicateOf: n.duplicateOf || firstId, updatedAt: now });
      } else {
        if (key) firstIdByText.set(key, n.id);
        out.push(n);
      }
    }
  }
  return { notes: out, duplicateMarked };
}

function mergeLegacyNotesText(books: Book[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const b of books) {
    const t = (b.notes || '').trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    parts.push(t);
  }
  return parts.join('\n\n---\n\n');
}

function unionHighlights(books: Book[]): BookHighlight[] {
  const byId = new Map<string, BookHighlight>();
  for (const b of books) {
    for (const h of b.highlights || []) {
      if (!h || byId.has(h.id)) continue;
      byId.set(h.id, h);
    }
  }
  return Array.from(byId.values());
}

function unionProgressLog(books: Book[]): ProgressLogEntry[] | undefined {
  const byKey = new Map<string, ProgressLogEntry>();
  let hadAny = false;
  for (const b of books) {
    if (!Array.isArray(b.progressLog)) continue;
    hadAny = true;
    for (const entry of b.progressLog) {
      const key = `${entry.at}|${entry.from}|${entry.to}|${entry.status}`;
      if (!byKey.has(key)) byKey.set(key, entry);
    }
  }
  if (!hadAny) return undefined;
  return Array.from(byKey.values()).sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-30);
}

function pickEarliestDate(values: Array<string | undefined>): string | undefined {
  const valid = values
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => ({ raw: v.trim(), ms: Date.parse(v.trim()) }))
    .filter((x) => Number.isFinite(x.ms));
  if (valid.length === 0) {
    return values.find((v) => Boolean(v && v.trim()))?.trim();
  }
  valid.sort((a, b) => a.ms - b.ms);
  return valid[0].raw;
}

function pickLatestDate(values: Array<string | undefined>): string | undefined {
  const valid = values
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => ({ raw: v.trim(), ms: Date.parse(v.trim()) }))
    .filter((x) => Number.isFinite(x.ms));
  if (valid.length === 0) {
    return values.find((v) => Boolean(v && v.trim()))?.trim();
  }
  valid.sort((a, b) => b.ms - a.ms);
  return valid[0].raw;
}

export function repointShelfItemsForMergedBooks(
  shelves: Shelf[],
  keepId: string,
  mergeIds: ReadonlySet<string>,
  now: number
): { nextShelves: Shelf[]; repointedCount: number } {
  let repointedCount = 0;
  const nextShelves = shelves.map((shelf) => {
    if (!Array.isArray(shelf.items) || shelf.items.length === 0) return shelf;

    let changed = false;
    const hasActiveKeep = shelf.items.some(
      (it) => !it.deletedAt && !it.purgedAt && it.bookId === keepId
    );
    let keepAlreadyPresent = hasActiveKeep;

    const nextItems: ShelfListItem[] = shelf.items.map((item) => {
      if (!item.bookId || !mergeIds.has(item.bookId)) return item;
      changed = true;
      repointedCount += 1;
      if (!item.deletedAt && !item.purgedAt && keepAlreadyPresent) {
        return { ...item, bookId: keepId, deletedAt: now, updatedAt: now };
      }
      if (!item.deletedAt && !item.purgedAt) {
        keepAlreadyPresent = true;
      }
      return { ...item, bookId: keepId, updatedAt: now };
    });

    if (!changed) return shelf;
    return { ...shelf, items: nextItems, updatedAt: now };
  });
  return { nextShelves, repointedCount };
}

export function mergeDuplicateBooks(params: {
  books: Book[];
  shelves: Shelf[];
  keepId: string;
  mergeIds: string[];
  now?: number;
}): DuplicateMergeResult {
  const now = params.now ?? Date.now();
  const mergeIdSet = new Set(params.mergeIds.filter((id) => id !== params.keepId));
  const kept = params.books.find((b) => b.id === params.keepId);
  if (!kept) {
    throw new Error('Selected keep book not found');
  }
  const mergedAway = params.books.filter((b) => mergeIdSet.has(b.id));
  const ordered = [kept, ...mergedAway];

  const sources = unionSources(ordered, now);
  const shelvesUnion = unionStringsCaseInsensitive(ordered.map((b) => b.shelves));
  const tagsUnion = unionStringsCaseInsensitive(ordered.map((b) => b.tags));
  const { quotes, duplicateMarked: duplicateQuotesMarked } = unionQuotesKeepAllMarkIdentical(ordered, now);
  const { notes: noteItems, duplicateMarked: duplicateNotesMarked } = unionNotesKeepAllMarkIdentical(ordered, now);
  const legacyNotes = mergeLegacyNotesText(ordered);
  const highlights = unionHighlights(ordered);
  const progressLog = unionProgressLog(ordered);

  const furthestPagesRead = Math.max(...ordered.map((b) => b.pagesRead || 0));
  const maxTotalPages = Math.max(...ordered.map((b) => b.totalPages || 0));
  const mostAdvancedStatus = ordered.reduce<BookStatus>(
    (best, cur) => (STATUS_RANK[cur.status] > STATUS_RANK[best] ? cur.status : best),
    kept.status
  );

  const rating = kept.rating > 0
    ? kept.rating
    : ordered.find((b) => b.rating > 0)?.rating || 0;

  const startDate = pickEarliestDate(ordered.map((b) => b.startDate));
  const finishDate = pickLatestDate(ordered.map((b) => b.finishDate));

  const coverWinner = ordered.find((b) => Boolean(b.hasLocalCover || b.coverUrl?.trim())) || kept;
  const synopsis = ordered.find((b) => Boolean(b.synopsis?.trim()))?.synopsis;
  const isbn = ordered.find((b) => Boolean(b.isbn?.trim()))?.isbn;
  const publisher = ordered.find((b) => Boolean(b.publisher?.trim()))?.publisher;
  const publishedYear = ordered.find((b) => Boolean(b.publishedYear))?.publishedYear;
  const series = ordered.find((b) => Boolean(b.series?.trim()))?.series;
  const seriesIndex = ordered.find((b) => b.seriesIndex !== undefined)?.seriesIndex;
  const genre =
    kept.genre && kept.genre !== 'Others'
      ? kept.genre
      : ordered.find((b) => b.genre && b.genre !== 'Others')?.genre || kept.genre || 'Others';
  const format = kept.format || ordered.find((b) => Boolean(b.format))?.format;

  const nextKeptBook: Book = {
    ...kept,
    genre,
    format,
    isbn,
    publisher,
    publishedYear,
    series,
    seriesIndex,
    totalPages: maxTotalPages,
    pagesRead: furthestPagesRead,
    status: mostAdvancedStatus,
    rating,
    startDate,
    finishDate,
    synopsis,
    coverUrl: coverWinner.coverUrl ?? kept.coverUrl,
    hasLocalCover: coverWinner.hasLocalCover ?? kept.hasLocalCover,
    coverSource: coverWinner.coverSource ?? kept.coverSource,
    isFavorite: ordered.some((b) => Boolean(b.isFavorite)),
    sources: sources.length > 0 ? sources : kept.sources,
    shelves: shelvesUnion,
    tags: tagsUnion.length > 0 ? tagsUnion : kept.tags,
    quotes,
    noteItems: noteItems.length > 0 ? noteItems : kept.noteItems,
    notes: legacyNotes,
    highlights: highlights.length > 0 ? highlights : kept.highlights,
    ...(progressLog !== undefined ? { progressLog } : {}),
    updatedAt: now,
    deletedAt: null,
  };
  nextKeptBook.progressPercent = getBookProgressPercent(nextKeptBook);

  const nextBooks = params.books.map((b) => {
    if (b.id === kept.id) return nextKeptBook;
    if (mergeIdSet.has(b.id)) {
      return {
        ...b,
        deletedAt: now,
        updatedAt: now,
        mergedInto: kept.id,
      };
    }
    if (b.conflictOf && mergeIdSet.has(b.conflictOf)) {
      return {
        ...b,
        conflictOf: kept.id,
        updatedAt: now,
      };
    }
    return b;
  });

  const { nextShelves, repointedCount } = repointShelfItemsForMergedBooks(
    params.shelves,
    kept.id,
    mergeIdSet,
    now
  );

  return {
    nextBooks,
    nextShelves,
    keptBook: nextKeptBook,
    stats: {
      mergedBooksCount: mergedAway.length,
      keptQuotesCount: quotes.filter((q) => !q.deletedAt && !q.purgedAt).length,
      duplicateQuotesMarked,
      keptNotesCount: noteItems.filter((n) => !n.deletedAt && !n.purgedAt).length,
      duplicateNotesMarked,
      mergedLinksCount: sources.length,
      repointedListItems: repointedCount,
    },
  };
}
