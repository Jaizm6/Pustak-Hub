import { z } from 'zod';
import type { Book, BookStatus, Shelf, ShelfListItem } from '../types/book';
import { GLOBAL_GENRES, normalizeGenre } from './genres';
import { stripHtmlTags } from './googleBooks';
import { generateShelfUuid, normalizeTextForMatch } from './curatedLists';

export const MAX_BULK_IMPORT_BOOKS = 200;
export const MAX_PASTE_RAW_BYTES = 512 * 1024;
export const MAX_IMPORT_DESCRIPTION_CHARS = 600;

export const AI_BOOK_SCHEMA_PROMPT_CORE = `Return ONLY valid JSON (no markdown commentary or prose outside JSON).

Use one of these 3 JSON shapes:
1) Single book object: { ...book }
2) Book array (max 200): [ { ...book }, ... ]
3) Curated list: { "list_title": "string", "source": "string (optional)", "books": [ { ...book }, ... ] }

Each book object MUST use ONLY these keys:
{
  "title": "string (required)",
  "author": "string",
  "isbn": "string (10 or 13 digits, optional)",
  "year": 2020,
  "pages": 320,
  "genre": "string",
  "series": "string (optional)",
  "description": "string (plain text, max 600 chars)",
  "cover_url": "https://... (https only, omit if unsure)",
  "rating": 4.5,
  "suggested_shelf": "string (optional)"
}`;

export function buildAiBookPromptTemplate(
  existingGenres: readonly string[] = [],
  existingShelves: readonly Shelf[] = []
): string {
  const uniqueGenres = Array.from(
    new Set([...GLOBAL_GENRES, ...existingGenres.map((g) => g.trim()).filter(Boolean)])
  ).slice(0, 20);
  const activeShelfNames = existingShelves
    .filter((s) => !s.isSmart && !s.rule && !s.deletedAt && !s.purgedAt && s.name?.trim())
    .map((s) => s.name.trim())
    .slice(0, 20);

  const hints: string[] = [];
  if (uniqueGenres.length > 0) {
    hints.push(`Prefer these genres when fitting: ${uniqueGenres.join(', ')}.`);
  }
  if (activeShelfNames.length > 0) {
    hints.push(`Prefer these shelf names for suggested_shelf when fitting: ${activeShelfNames.join(', ')}.`);
  }

  return `${AI_BOOK_SCHEMA_PROMPT_CORE}${hints.length > 0 ? `\n\nLibrary context:\n- ${hints.join('\n- ')}` : ''}\n\nRequest: <Describe the book(s) or reading list you want here>`;
}

export const AI_BOOK_PROMPT_TEMPLATE = buildAiBookPromptTemplate();

export function cleanImportedPlainText(raw: string, preserveNewlines = false): string {
  const stripped = stripHtmlTags(raw).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (preserveNewlines) {
    return stripped
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return stripped.replace(/\s+/g, ' ').trim();
}

export function isStrictHttpsUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.length > 600) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function normalizeIsbn(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (cleaned.length === 10 || cleaned.length === 13) return cleaned;
  return '';
}

/**
 * Normalizes both ISBN-10 and ISBN-13 (978 prefix) to a shared 9-digit core key
 * so duplicate editions across ISBN-10 and ISBN-13 still match.
 */
export function getIsbnDedupeKey(raw?: string | null): string {
  const norm = normalizeIsbn(raw);
  if (!norm) return '';
  if (norm.length === 10) return `core:${norm.slice(0, 9)}`;
  if (norm.length === 13 && norm.startsWith('978')) return `core:${norm.slice(3, 12)}`;
  return `full:${norm}`;
}

function coerceOptionalText(maxRawLen: number, maxCleanLen: number, preserveNewlines = false) {
  return z.preprocess((val) => {
    if (val === undefined || val === null) return undefined;
    if (typeof val !== 'string') return val;
    if (val.length > maxRawLen) return val;
    const cleaned = cleanImportedPlainText(val, preserveNewlines);
    return cleaned === '' ? undefined : cleaned;
  }, z.string().max(maxCleanLen, `Text must be ${maxCleanLen} characters or less`).optional());
}

const optionalHttpsCoverSchema = z.preprocess((val) => {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== 'string') return val;
  const cleaned = cleanImportedPlainText(val);
  return cleaned === '' ? undefined : cleaned;
}, z.string().max(600, 'Cover URL is too long').refine((u) => isStrictHttpsUrl(u), {
  message: 'cover_url must be a valid https:// URL',
}).optional());

const optionalIntInRange = (min: number, max: number, label: string) =>
  z.preprocess((val) => {
    if (val === undefined || val === null || val === '') return undefined;
    if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) return Number(val.trim());
    return val;
  }, z.number({ error: `${label} must be a number` }).int().min(min).max(max).optional());

const optionalRatingSchema = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'string' && /^\d+(?:\.\d+)?$/.test(val.trim())) return Number(val.trim());
  return val;
}, z.number({ error: 'rating must be a number' }).min(0).max(5).optional());

const optionalIsbnSchema = z.preprocess((val) => {
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'number' && Number.isFinite(val)) return String(Math.trunc(val));
  if (typeof val !== 'string') return val;
  const cleaned = cleanImportedPlainText(val);
  return cleaned === '' ? undefined : cleaned;
}, z.string().max(32, 'ISBN is too long').optional());

export const aiBookInputSchema = z
  .object({
    title: z.preprocess((val) => {
      if (typeof val !== 'string') return val;
      if (val.length > 600) return val;
      return cleanImportedPlainText(val);
    }, z.string().min(1, 'Book title is required').max(240, 'Title must be 240 characters or less')),
    author: coerceOptionalText(500, 200),
    isbn: optionalIsbnSchema,
    year: optionalIntInRange(1, 2100, 'year'),
    pages: optionalIntInRange(0, 50000, 'pages'),
    genre: coerceOptionalText(200, 80),
    series: coerceOptionalText(300, 160),
    description: coerceOptionalText(2400, MAX_IMPORT_DESCRIPTION_CHARS, true),
    cover_url: optionalHttpsCoverSchema,
    rating: optionalRatingSchema,
    suggested_shelf: coerceOptionalText(200, 100),
  })
  .strict();

export const aiCuratedListSchema = z
  .object({
    list_title: z.preprocess((val) => {
      if (typeof val !== 'string') return val;
      return cleanImportedPlainText(val);
    }, z.string().min(1, 'list_title is required').max(160, 'list_title is too long')),
    source: coerceOptionalText(500, 240),
    books: z
      .array(aiBookInputSchema)
      .min(1, 'books list cannot be empty')
      .max(MAX_BULK_IMPORT_BOOKS, `Maximum ${MAX_BULK_IMPORT_BOOKS} books allowed per paste`),
  })
  .strict();

export const aiPastePayloadSchema = z.union([
  aiCuratedListSchema,
  z
    .array(aiBookInputSchema)
    .min(1, 'Book list cannot be empty')
    .max(MAX_BULK_IMPORT_BOOKS, `Maximum ${MAX_BULK_IMPORT_BOOKS} books allowed per paste`),
  aiBookInputSchema,
]);

export type ValidatedAiBookInput = z.infer<typeof aiBookInputSchema>;

export interface NormalizedImportBookDraft {
  title: string;
  author: string;
  isbn: string;
  publishedYear?: number;
  totalPages: number;
  genre: string;
  series?: string;
  synopsis?: string;
  coverUrl?: string;
  rating: number;
  suggestedShelfName?: string;
  suggestedShelfId?: string;
  sourceLabel?: string;
}

export type DuplicateMatchKind =
  | 'none'
  | 'library_isbn'
  | 'library_title_author'
  | 'batch_isbn'
  | 'batch_title_author';

export interface PreviewImportRow {
  rowId: string;
  include: boolean;
  title: string;
  author: string;
  isbn: string;
  publishedYear?: number;
  totalPages: number;
  genre: string;
  series?: string;
  synopsis?: string;
  coverUrl?: string;
  rating: number;
  format: 'epub' | 'pdf' | 'cbz' | 'txt' | 'audio' | 'paperback';
  status: BookStatus;
  suggestedShelfName?: string;
  selectedShelfId: string;
  sourceLabel?: string;
  duplicateKind: DuplicateMatchKind;
  duplicateReason?: string;
  duplicateBookId?: string;
  error?: string;
}

export interface ParsedAiPasteResult {
  ok: true;
  kind: 'single' | 'array' | 'curated_list';
  items: NormalizedImportBookDraft[];
  curatedList?: {
    title: string;
    sourceNote?: string;
  };
}

export interface ParsedAiPasteError {
  ok: false;
  error: string;
}

export function stripOptionalJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i.exec(trimmed);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }
  return trimmed;
}

function formatZodError(err: z.ZodError): string {
  const first = err.issues[0];
  if (!first) return 'Invalid JSON payload.';
  const path = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
  if (first.code === 'unrecognized_keys') {
    return `Unknown field(s): ${first.keys.join(', ')}. Use only the allowed schema keys.`;
  }
  return `${path}${first.message}`;
}

export function suggestCategoryGenre(
  rawGenre?: string | null,
  existingGenres: readonly string[] = [],
  contextText?: string | null
): string {
  const customGenres = Array.from(
    new Set(existingGenres.map((g) => g.trim()).filter(Boolean))
  );
  const allGenres = Array.from(new Set([...GLOBAL_GENRES, ...customGenres]));

  const clean = (rawGenre || '').trim();
  if (clean) {
    const cleanNorm = normalizeTextForMatch(clean);
    const exact = allGenres.find((g) => normalizeTextForMatch(g) === cleanNorm);
    if (exact) return exact;

    const partial = allGenres.find((g) => {
      const gn = normalizeTextForMatch(g);
      return gn.length >= 4 && (cleanNorm.includes(gn) || gn.includes(cleanNorm));
    });
    if (partial) return partial;

    const mapped = normalizeGenre(clean);
    if (mapped !== 'Others' || cleanNorm === 'others' || cleanNorm === 'other') {
      return mapped;
    }
    return clean;
  }

  const hint = normalizeTextForMatch(contextText || '');
  if (hint) {
    for (const g of allGenres) {
      const gn = normalizeTextForMatch(g);
      if (gn.length >= 4 && hint.includes(gn)) return g;
    }
    if (/\b(finance|money|invest|wealth|economics)\b/.test(hint)) return 'Finance Brain';
    if (/\b(business|startup|management|leadership|marketing|career)\b/.test(hint)) {
      return 'Business & Career';
    }
    if (/\b(habit|mindset|psychology|stoic|productivity|self help)\b/.test(hint)) {
      return 'Self-Improvement';
    }
    if (/\b(parent|child|family|mentor)\b/.test(hint)) return 'Parenting & Mentoring';
    if (/\b(novel|classic|fiction|literary)\b/.test(hint)) return 'Classics';
  }

  return 'Others';
}

export function suggestShelfForBook(
  suggestedShelf: string | undefined,
  genre: string,
  activeShelves: readonly Shelf[]
): Shelf | null {
  const customShelves = activeShelves.filter(
    (s) => s && !s.isSmart && !s.rule && !s.deletedAt && !s.purgedAt && s.name?.trim()
  );
  if (customShelves.length === 0) return null;

  const targetNorm = normalizeTextForMatch(suggestedShelf || '');
  if (targetNorm) {
    const exact = customShelves.find((s) => normalizeTextForMatch(s.name) === targetNorm);
    if (exact) return exact;

    const targetTokens = new Set(targetNorm.split(' ').filter((w) => w.length >= 3));
    let bestShelf: Shelf | null = null;
    let bestOverlap = 0;

    for (const shelf of customShelves) {
      const sNorm = normalizeTextForMatch(shelf.name);
      if (sNorm.includes(targetNorm) || targetNorm.includes(sNorm)) {
        return shelf;
      }
      const sTokens = sNorm.split(' ').filter((w) => w.length >= 3);
      const overlap = sTokens.filter((t) => targetTokens.has(t)).length;
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestShelf = shelf;
      }
    }
    if (bestShelf && bestOverlap > 0) return bestShelf;
  }

  const genreNorm = normalizeTextForMatch(genre);
  if (genreNorm && genreNorm !== 'others') {
    const genreMatch = customShelves.find((s) => {
      const sNorm = normalizeTextForMatch(s.name);
      return sNorm.includes(genreNorm) || genreNorm.includes(sNorm);
    });
    if (genreMatch) return genreMatch;
  }

  return null;
}

function toNormalizedDraft(
  item: ValidatedAiBookInput,
  existingGenres: readonly string[],
  activeShelves: readonly Shelf[]
): NormalizedImportBookDraft {
  const genre = suggestCategoryGenre(
    item.genre,
    existingGenres,
    `${item.title} ${item.description || ''}`
  );
  const matchedShelf = suggestShelfForBook(item.suggested_shelf, genre, activeShelves);
  const normIsbn = normalizeIsbn(item.isbn);

  return {
    title: item.title,
    author: item.author || '',
    isbn: normIsbn,
    publishedYear: item.year,
    totalPages: item.pages ?? 0,
    genre,
    series: item.series,
    synopsis: item.description,
    coverUrl: item.cover_url,
    rating: item.rating ?? 0,
    suggestedShelfName: item.suggested_shelf,
    suggestedShelfId: matchedShelf?.id,
    sourceLabel: 'AI JSON',
  };
}

export function parseAndValidateAiPasteJson(
  rawText: string,
  options?: {
    existingGenres?: readonly string[];
    activeShelves?: readonly Shelf[];
  }
): ParsedAiPasteResult | ParsedAiPasteError {
  if (!rawText || typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Paste JSON from your AI tool first.' };
  }
  const byteLength =
    typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(rawText).length : rawText.length * 2;
  if (byteLength > MAX_PASTE_RAW_BYTES) {
    return { ok: false, error: 'Pasted JSON exceeds the 512 KB input size limit.' };
  }

  const stripped = stripOptionalJsonCodeFence(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Paste only the JSON object or array.' };
  }

  if (parsed === null || typeof parsed !== 'object') {
    return { ok: false, error: 'Expected a JSON book object, array of books, or curated list object.' };
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return { ok: false, error: 'The pasted JSON array has no books.' };
    }
    if (parsed.length > MAX_BULK_IMPORT_BOOKS) {
      return {
        ok: false,
        error: `Too many books (${parsed.length}). Maximum ${MAX_BULK_IMPORT_BOOKS} books per paste.`,
      };
    }
  } else {
    const obj = parsed as Record<string, unknown>;
    if ('books' in obj && Array.isArray(obj.books) && obj.books.length > MAX_BULK_IMPORT_BOOKS) {
      return {
        ok: false,
        error: `Too many books (${obj.books.length}). Maximum ${MAX_BULK_IMPORT_BOOKS} books per paste.`,
      };
    }
  }

  const validation = aiPastePayloadSchema.safeParse(parsed);
  if (!validation.success) {
    return { ok: false, error: formatZodError(validation.error) };
  }

  const existingGenres = options?.existingGenres ?? [];
  const activeShelves = options?.activeShelves ?? [];
  const data = validation.data;

  if (Array.isArray(data)) {
    return {
      ok: true,
      kind: 'array',
      items: data.map((item) => toNormalizedDraft(item, existingGenres, activeShelves)),
    };
  }

  if ('books' in data) {
    return {
      ok: true,
      kind: 'curated_list',
      items: data.books.map((item) => toNormalizedDraft(item, existingGenres, activeShelves)),
      curatedList: {
        title: data.list_title,
        sourceNote: data.source,
      },
    };
  }

  return {
    ok: true,
    kind: 'single',
    items: [toNormalizedDraft(data, existingGenres, activeShelves)],
  };
}

function stripLeadingArticleForKey(normTitle: string): string {
  return normTitle.replace(/^(the|a|an)\s+/i, '').trim();
}

export function buildTitleAuthorKey(title?: string | null, author?: string | null): string {
  const cleanTitle = (title || '').split(/\s*[:(\[]\s*/)[0] || title || '';
  const tNorm = stripLeadingArticleForKey(normalizeTextForMatch(cleanTitle));
  const aNorm = normalizeTextForMatch(author || '');
  if (!tNorm) return '';
  return `${tNorm}::${aNorm}`;
}

function checkPairMatches(
  candTitle: string,
  candAuthor: string,
  otherTitle: string,
  otherAuthor: string
): boolean {
  const ct = stripLeadingArticleForKey(normalizeTextForMatch((candTitle || '').split(/\s*[:(\[]\s*/)[0] || candTitle));
  const ot = stripLeadingArticleForKey(normalizeTextForMatch((otherTitle || '').split(/\s*[:(\[]\s*/)[0] || otherTitle));
  if (!ct || !ot || ct !== ot) return false;

  const ca = normalizeTextForMatch(candAuthor);
  const oa = normalizeTextForMatch(otherAuthor);
  if (!ca || !oa) {
    return ca === oa;
  }
  return ca === oa || ca.includes(oa) || oa.includes(ca);
}

export function detectBatchDuplicates(
  drafts: readonly NormalizedImportBookDraft[],
  libraryBooks: readonly Book[],
  defaultShelfId = ''
): PreviewImportRow[] {
  const activeLibrary = libraryBooks.filter((b) => b && !b.deletedAt && !b.purgedAt);

  const libByIsbn = new Map<string, Book>();
  for (const book of activeLibrary) {
    const key = getIsbnDedupeKey(book.isbn);
    if (key && !libByIsbn.has(key)) {
      libByIsbn.set(key, book);
    }
  }

  const seenBatchIsbns = new Set<string>();
  const seenBatchEntries: Array<{ title: string; author: string }> = [];

  return drafts.map((draft, idx) => {
    const isbnKey = getIsbnDedupeKey(draft.isbn);
    let duplicateKind: DuplicateMatchKind = 'none';
    let duplicateReason: string | undefined;
    let duplicateBookId: string | undefined;

    if (isbnKey && libByIsbn.has(isbnKey)) {
      const matched = libByIsbn.get(isbnKey)!;
      duplicateKind = 'library_isbn';
      duplicateReason = 'Already in library (ISBN match)';
      duplicateBookId = matched.id;
    } else {
      const matchedLib = activeLibrary.find((b) =>
        checkPairMatches(draft.title, draft.author, b.title, b.author)
      );
      if (matchedLib) {
        duplicateKind = 'library_title_author';
        duplicateReason = 'Already in library (Title & Author)';
        duplicateBookId = matchedLib.id;
      } else if (isbnKey && seenBatchIsbns.has(isbnKey)) {
        duplicateKind = 'batch_isbn';
        duplicateReason = 'Duplicate ISBN in this list';
      } else if (
        seenBatchEntries.some((prev) =>
          checkPairMatches(draft.title, draft.author, prev.title, prev.author)
        )
      ) {
        duplicateKind = 'batch_title_author';
        duplicateReason = 'Duplicate title in this list';
      }
    }

    if (isbnKey) seenBatchIsbns.add(isbnKey);
    seenBatchEntries.push({ title: draft.title, author: draft.author });

    return {
      rowId: `preview-${idx}-${generateShelfUuid().slice(0, 8)}`,
      include: duplicateKind === 'none',
      title: draft.title,
      author: draft.author,
      isbn: draft.isbn,
      publishedYear: draft.publishedYear,
      totalPages: draft.totalPages,
      genre: draft.genre || 'Others',
      series: draft.series,
      synopsis: draft.synopsis,
      coverUrl: draft.coverUrl && isStrictHttpsUrl(draft.coverUrl) ? draft.coverUrl : undefined,
      rating: draft.rating,
      format: 'paperback',
      status: 'planned',
      suggestedShelfName: draft.suggestedShelfName,
      selectedShelfId: draft.suggestedShelfId || defaultShelfId,
      sourceLabel: draft.sourceLabel,
      duplicateKind,
      duplicateReason,
      duplicateBookId,
    };
  });
}

export function buildCuratedShelfFromImportedBooks(params: {
  shelfId: string;
  listTitle: string;
  sourceNote?: string;
  importedBooks: readonly Book[];
  duplicateBookIds?: readonly string[];
  now?: number;
}): { shelf: Shelf; linkedBookIds: string[] } {
  const now = params.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const seenIds = new Set<string>();
  const items: ShelfListItem[] = [];
  const linkedBookIds: string[] = [];

  const appendBookId = (bookId: string) => {
    if (!bookId || seenIds.has(bookId)) return;
    seenIds.add(bookId);
    linkedBookIds.push(bookId);
    items.push({
      id: generateShelfUuid(),
      order: items.length,
      bookId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      purgedAt: null,
    });
  };

  for (const book of params.importedBooks) {
    appendBookId(book.id);
  }
  for (const existingId of params.duplicateBookIds ?? []) {
    appendBookId(existingId);
  }

  return {
    shelf: {
      id: params.shelfId,
      name: cleanImportedPlainText(params.listTitle) || 'Curated List',
      icon: '✨',
      color: 'amber',
      sourceNote: params.sourceNote ? cleanImportedPlainText(params.sourceNote) : undefined,
      items,
      createdAt: now,
      updatedAt: nowIso,
      deletedAt: null,
      purgedAt: null,
    },
    linkedBookIds,
  };
}
