import type {
  Book,
  BookHighlight,
  BookNote,
  BookStatus,
  HighlightColor,
  Quote,
  Shelf,
  ShelfListItem,
} from '../types/book';
import {
  deriveNoteTitle,
  extractNoteTags,
  generateNoteUuid,
  getAllNoteTags,
  getLiveBookNotes,
  isBoilerplateBookNotes,
  migrateBookLegacyNotes,
} from './bookNotes';
import { normalizeAndValidateSourceUrl } from './bookSources';
import {
  exportCuratedShelfToMarkdown,
  findBestBookMatch,
  generateShelfUuid,
  getLiveShelfItems,
  normalizeTextForMatch,
} from './curatedLists';

export const EXCHANGE_SCHEMA_VERSION = 1;
export const EXCHANGE_SOURCE_ID = 'pustak-hub';

export const MAX_EXCHANGE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_EXCHANGE_ITEMS_PER_TYPE = 10_000;
export const MAX_NOTE_BODY_LENGTH = 500_000;

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ExchangeEntryType = 'pustak-note' | 'pustak-quote';

export interface ExchangeFrontMatter {
  type: ExchangeEntryType;
  id: string;
  title: string;
  book_id: string;
  book_title: string;
  author: string;
  tags: string[];
  page: string | number | null;
  created: string;
  updated: string;
  source: string;
  chapter?: string;
  pinned?: boolean;
  color?: HighlightColor;
}

export interface ExchangeBookMetadata {
  id: string;
  title: string;
  author: string;
  genre: string;
  status: BookStatus;
  totalPages: number;
  pagesRead: number;
  rating: number;
  publishedYear?: number;
  publisher?: string;
  isbn?: string;
  series?: string;
  seriesIndex?: number;
  format?: Book['format'];
  tags?: string[];
  synopsis?: string;
  shelves?: string[];
  addedAt: number;
  updatedAt?: number | string;
}

export interface ExchangeListRecord {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  description?: string;
  sourceNote?: string;
  sourceUrl?: string;
  order?: number;
  items?: ShelfListItem[];
  createdAt?: number;
  updatedAt?: number | string;
}

export interface ExchangeNoteRecord {
  id: string;
  book_id: string;
  book_title: string;
  author: string;
  title: string;
  text: string;
  tags: string[];
  page: string | number | null;
  chapter?: string;
  pinned?: boolean;
  created: string;
  updated: string;
  source: string;
}

export interface ExchangeQuoteRecord {
  id: string;
  book_id: string;
  book_title: string;
  author: string;
  title: string;
  text: string;
  note?: string;
  color?: HighlightColor;
  tags: string[];
  page: string | number | null;
  created: string;
  updated: string;
  source: string;
}

export interface ExchangeJsonBundle {
  schemaVersion: 1;
  exportedAt: string;
  source: string;
  books: ExchangeBookMetadata[];
  lists: ExchangeListRecord[];
  notes: ExchangeNoteRecord[];
  quotes: ExchangeQuoteRecord[];
}

export type ExchangeExportScope =
  | { kind: 'all' }
  | { kind: 'book'; bookId: string }
  | { kind: 'shelf'; shelfId: string }
  | { kind: 'note'; bookId: string; noteId: string }
  | { kind: 'quote'; bookId: string; quoteId: string };

// ==================== SANITIZATION & TIME HELPERS ====================

function isDangerousKey(key: string): boolean {
  return DANGEROUS_OBJECT_KEYS.has(key);
}

/**
 * Strips disallowed ASCII control characters while preserving tabs and newlines,
 * and removes active script/style/event-handler tags in short metadata strings.
 */
export function sanitizePlainMetadataText(raw: unknown, maxLen = 400): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const str = String(raw)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?[^>]+>/g, '')
    .trim();
  return str.length > maxLen ? str.slice(0, maxLen).trimEnd() : str;
}

export function sanitizeMarkdownBodyText(raw: unknown, maxLen = MAX_NOTE_BODY_LENGTH): string {
  if (typeof raw !== 'string') return '';
  const str = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

export function toIsoUtcTimestamp(value?: number | string | null, fallbackMs: number = Date.now()): string {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value).toISOString();
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date(fallbackMs > 0 ? fallbackMs : Date.now()).toISOString();
}

export function parseTimestampMs(value?: number | string | null, fallbackMs = 0): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallbackMs;
}

function normalizeTagList(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw.map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item) : ''))
    : typeof raw === 'string'
      ? raw.split(/[\s,]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const cleaned = item.trim().replace(/^#+/, '').toLowerCase();
    if (!cleaned || !/^[a-z0-9][a-z0-9_-]{0,48}$/i.test(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

function normalizePageValue(raw: unknown): string | number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.trunc(raw) === raw ? raw : String(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = sanitizePlainMetadataText(raw, 40);
    if (!cleaned || cleaned.toLowerCase() === 'null') return null;
    if (/^\d{1,6}$/.test(cleaned)) {
      return parseInt(cleaned, 10);
    }
    return cleaned;
  }
  return null;
}

function normalizeHighlightColor(raw: unknown): HighlightColor | undefined {
  if (raw === 'yellow' || raw === 'green' || raw === 'blue' || raw === 'pink' || raw === 'purple') {
    return raw;
  }
  return undefined;
}

function makeSlug(raw: string, fallback = 'item'): string {
  const slug = (raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

// ==================== YAML FRONT MATTER SERIALIZER & PARSER ====================

export function formatYamlString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

export function serializeYamlFrontMatter(fields: ExchangeFrontMatter): string {
  const lines: string[] = ['---'];
  lines.push(`type: ${fields.type}`);
  lines.push(`id: ${formatYamlString(fields.id)}`);
  lines.push(`title: ${formatYamlString(fields.title)}`);
  lines.push(`book_id: ${formatYamlString(fields.book_id)}`);
  lines.push(`book_title: ${formatYamlString(fields.book_title)}`);
  lines.push(`author: ${formatYamlString(fields.author)}`);
  const serializedTags = fields.tags.map((t) => formatYamlString(t)).join(', ');
  lines.push(`tags: [${serializedTags}]`);
  if (fields.page === null || fields.page === undefined || fields.page === '') {
    lines.push('page: null');
  } else if (typeof fields.page === 'number' && Number.isFinite(fields.page)) {
    lines.push(`page: ${fields.page}`);
  } else {
    lines.push(`page: ${formatYamlString(String(fields.page))}`);
  }
  lines.push(`created: ${formatYamlString(fields.created)}`);
  lines.push(`updated: ${formatYamlString(fields.updated)}`);
  lines.push(`source: ${formatYamlString(fields.source)}`);
  if (fields.chapter && fields.chapter.trim()) {
    lines.push(`chapter: ${formatYamlString(fields.chapter.trim())}`);
  }
  if (fields.pinned === true) {
    lines.push('pinned: true');
  }
  if (fields.color) {
    lines.push(`color: ${fields.color}`);
  }
  lines.push('---');
  return lines.join('\n');
}

function unescapeDoubleQuotedYaml(rawInner: string): string {
  let out = '';
  for (let i = 0; i < rawInner.length; i += 1) {
    const ch = rawInner[i];
    if (ch !== '\\' || i === rawInner.length - 1) {
      out += ch;
      continue;
    }
    const next = rawInner[i + 1];
    i += 1;
    switch (next) {
      case 'n':
        out += '\n';
        break;
      case 'r':
        out += '\r';
        break;
      case 't':
        out += '\t';
        break;
      case '"':
        out += '"';
        break;
      case '\\':
        out += '\\';
        break;
      case '/':
        out += '/';
        break;
      case 'u': {
        const hex = rawInner.slice(i + 1, i + 5);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        } else {
          out += '\\u';
        }
        break;
      }
      default:
        out += next;
        break;
    }
  }
  return out;
}

function unescapeSingleQuotedYaml(rawInner: string): string {
  return rawInner.replace(/''/g, "'");
}

function parseYamlInlineArray(rawValue: string): unknown[] {
  const inner = rawValue.slice(1, -1).trim();
  if (!inner) return [];
  const items: string[] = [];
  let cur = '';
  let inDouble = false;
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inDouble) {
      cur += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      cur += ch;
      if (ch === "'") {
        if (inner[i + 1] === "'") {
          cur += "'";
          i += 1;
        } else {
          inSingle = false;
        }
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
    } else if (ch === "'") {
      inSingle = true;
      cur += ch;
    } else if (ch === ',') {
      items.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) {
    items.push(cur.trim());
  }
  return items.map((token) => parseYamlScalarValue(token));
}

function stripInlineYamlComment(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') || trimmed.startsWith("'") || trimmed.startsWith('[')) {
    return trimmed;
  }
  const commentIdx = trimmed.indexOf(' #');
  return commentIdx >= 0 ? trimmed.slice(0, commentIdx).trim() : trimmed;
}

export function parseYamlScalarValue(rawToken: string): string | number | boolean | null | unknown[] {
  const val = rawToken.trim();
  if (!val) return '';

  if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
    return unescapeDoubleQuotedYaml(val.slice(1, -1));
  }
  if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
    return unescapeSingleQuotedYaml(val.slice(1, -1));
  }
  if (val.startsWith('[') && val.endsWith(']')) {
    return parseYamlInlineArray(val);
  }

  const withoutComment = stripInlineYamlComment(val);
  if (withoutComment === 'null' || withoutComment === '~') return null;
  if (withoutComment === 'true') return true;
  if (withoutComment === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(withoutComment)) {
    const num = Number(withoutComment);
    if (Number.isFinite(num)) return num;
  }
  return withoutComment;
}

export function parseYamlFrontMatterBlock(
  yamlLines: readonly string[]
): Record<string, unknown> {
  const result: Record<string, unknown> = Object.create(null);

  for (let i = 0; i < yamlLines.length; i += 1) {
    const line = yamlLines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim();
    if (!key || !/^[a-zA-Z_][a-zA-Z0-9_-]{0,64}$/.test(key) || isDangerousKey(key)) {
      continue;
    }

    const rawAfterColon = line.slice(colonIdx + 1).trim();

    // Multiline YAML list ("tags:\n  - a\n  - b")
    if (rawAfterColon === '') {
      const listItems: unknown[] = [];
      let j = i + 1;
      while (j < yamlLines.length) {
        const nextTrimmed = yamlLines[j].trim();
        if (!nextTrimmed || nextTrimmed.startsWith('#')) {
          j += 1;
          continue;
        }
        const bulletMatch = /^-\s+(.*)$/.exec(nextTrimmed);
        if (bulletMatch) {
          listItems.push(parseYamlScalarValue(bulletMatch[1]));
          j += 1;
          continue;
        }
        break;
      }
      if (listItems.length > 0) {
        result[key] = listItems;
        i = j - 1;
        continue;
      }
      result[key] = '';
      continue;
    }

    // YAML block scalar ("title: |" or "title: >")
    if (rawAfterColon === '|' || rawAfterColon === '|-' || rawAfterColon === '>' || rawAfterColon === '>-') {
      const blockLines: string[] = [];
      let indentWidth: number | null = null;
      let j = i + 1;
      while (j < yamlLines.length) {
        const candidate = yamlLines[j];
        if (!candidate.trim()) {
          blockLines.push('');
          j += 1;
          continue;
        }
        const leadingSpaces = candidate.length - candidate.trimStart().length;
        if (leadingSpaces === 0) break;
        if (indentWidth === null) indentWidth = leadingSpaces;
        blockLines.push(candidate.slice(Math.min(indentWidth, leadingSpaces)));
        j += 1;
      }
      const joined = rawAfterColon.startsWith('>')
        ? blockLines.join(' ').replace(/\s+/g, ' ').trim()
        : blockLines.join('\n').replace(/\n+$/g, '');
      result[key] = joined;
      i = j - 1;
      continue;
    }

    result[key] = parseYamlScalarValue(rawAfterColon);
  }

  return result;
}

export interface ParsedFrontMatterSplit {
  frontMatter: Record<string, unknown> | null;
  body: string;
}

function findFrontMatterBlockEnd(lines: readonly string[], startIdx: number): number {
  if (lines[startIdx]?.trim() !== '---') return -1;
  const maxScan = Math.min(lines.length, startIdx + 120);
  let hasKeyValue = false;
  for (let i = startIdx + 1; i < maxScan; i += 1) {
    const t = lines[i].trim();
    if (t === '---' || t === '...') {
      return hasKeyValue ? i : -1;
    }
    if (/^[a-zA-Z_][a-zA-Z0-9_-]*\s*:/.test(t)) {
      hasKeyValue = true;
    }
  }
  return -1;
}

/**
 * Splits a Markdown document (or combined multi-document Markdown export)
 * into front-matter + body sections without breaking on horizontal rules inside note bodies.
 */
export function splitMarkdownExchangeDocuments(markdownText: string): ParsedFrontMatterSplit[] {
  const normalized = sanitizeMarkdownBodyText(markdownText).replace(/^\uFEFF/, '');
  const lines = normalized.split('\n');
  if (lines.length === 0) return [];

  let cursor = 0;
  while (cursor < lines.length && lines[cursor].trim() === '') cursor += 1;
  if (cursor >= lines.length) return [];

  const firstEnd = findFrontMatterBlockEnd(lines, cursor);
  if (firstEnd < 0) {
    return [{ frontMatter: null, body: normalized.trim() }];
  }

  const docs: ParsedFrontMatterSplit[] = [];
  let fmStart = cursor;
  let fmEnd = firstEnd;

  while (fmStart >= 0 && fmEnd > fmStart) {
    const frontMatter = parseYamlFrontMatterBlock(lines.slice(fmStart + 1, fmEnd));
    let nextDocStart = -1;
    let nextDocEnd = -1;

    for (let i = fmEnd + 1; i < lines.length; i += 1) {
      if (lines[i].trim() !== '---') continue;
      // Only treat as a new concatenated document if preceded by an empty line AND
      // the YAML block includes an explicit `type: pustak-note` or `type: pustak-quote`.
      const prevEmpty = i === fmEnd + 1 || lines[i - 1].trim() === '';
      if (!prevEmpty) continue;
      const candidateEnd = findFrontMatterBlockEnd(lines, i);
      if (candidateEnd > i) {
        const candidateFm = parseYamlFrontMatterBlock(lines.slice(i + 1, candidateEnd));
        if (candidateFm.type === 'pustak-note' || candidateFm.type === 'pustak-quote') {
          nextDocStart = i;
          nextDocEnd = candidateEnd;
          break;
        }
      }
    }

    const bodyLines =
      nextDocStart >= 0 ? lines.slice(fmEnd + 1, nextDocStart) : lines.slice(fmEnd + 1);
    const body = bodyLines.join('\n').replace(/^\n+/, '').replace(/\n+$/, '');
    docs.push({ frontMatter, body });

    fmStart = nextDocStart;
    fmEnd = nextDocEnd;
  }

  return docs;
}

// ==================== SERIALIZATION: NOTES, QUOTES, BUNDLES ====================

export interface UnifiedBookQuoteEntry {
  id: string;
  text: string;
  note?: string;
  page?: number | string;
  chapterTitle?: string;
  color?: HighlightColor;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export function getLiveUnifiedBookQuotes(book: Book): UnifiedBookQuoteEntry[] {
  const byId = new Map<string, UnifiedBookQuoteEntry>();
  const quoteFallbackNote = new Map<string, string>();
  const quoteFallbackUpdated = new Map<string, number>();

  for (const q of book.quotes || []) {
    if (!q || !q.id || q.deletedAt || q.purgedAt) continue;
    if (q.note) quoteFallbackNote.set(q.id, q.note);
    quoteFallbackUpdated.set(q.id, Math.max(parseTimestampMs(q.updatedAt), q.createdAt || 0));
  }

  for (const h of book.highlights || []) {
    if (!h || !h.id || h.deletedAt || h.purgedAt || !h.text?.trim()) continue;
    const updatedAt = Math.max(
      parseTimestampMs(h.updatedAt),
      quoteFallbackUpdated.get(h.id) || 0,
      h.createdAt || 0
    );
    byId.set(h.id, {
      id: h.id,
      text: h.text,
      note: h.note || quoteFallbackNote.get(h.id),
      page: h.page,
      chapterTitle: h.chapterTitle,
      color: h.color,
      createdAt: h.createdAt || book.addedAt || Date.now(),
      updatedAt: updatedAt || book.addedAt || Date.now(),
    });
  }

  for (const q of book.quotes || []) {
    if (!q || !q.id || q.deletedAt || q.purgedAt || !q.text?.trim()) continue;
    if (byId.has(q.id)) continue;
    const updatedAt = Math.max(parseTimestampMs(q.updatedAt), q.createdAt || 0);
    byId.set(q.id, {
      id: q.id,
      text: q.text,
      note: q.note,
      page: q.page,
      color: 'yellow',
      createdAt: q.createdAt || book.addedAt || Date.now(),
      updatedAt: updatedAt || book.addedAt || Date.now(),
    });
  }

  return Array.from(byId.values()).sort((a, b) => parseTimestampMs(b.createdAt) - parseTimestampMs(a.createdAt));
}

export function getBookLiveNotesForExchange(book: Book): BookNote[] {
  const { book: migrated } = migrateBookLegacyNotes(book);
  return getLiveBookNotes(migrated.noteItems);
}

export function noteToExchangeRecord(
  note: BookNote,
  book: Pick<Book, 'id' | 'title' | 'author' | 'tags' | 'addedAt'>,
  source: string = EXCHANGE_SOURCE_ID
): ExchangeNoteRecord {
  const title = deriveNoteTitle(note);
  const bookTags = Array.isArray(book.tags) ? book.tags : [];
  const tags = extractNoteTags(note.text || '', [...getAllNoteTags(note), ...bookTags]);
  const createdMs = note.createdAt || book.addedAt || Date.now();
  const created = toIsoUtcTimestamp(createdMs);
  const updated = toIsoUtcTimestamp(note.updatedAt, createdMs);

  return {
    id: note.id || generateNoteUuid(),
    book_id: book.id,
    book_title: book.title || 'Untitled Book',
    author: book.author || '',
    title,
    text: note.text || '',
    tags,
    page: normalizePageValue(note.page),
    ...(note.chapter ? { chapter: note.chapter } : {}),
    ...(note.pinned ? { pinned: true } : {}),
    created,
    updated,
    source,
  };
}

export function serializeNoteToMarkdown(
  note: BookNote,
  book: Pick<Book, 'id' | 'title' | 'author' | 'tags' | 'addedAt'>,
  source: string = EXCHANGE_SOURCE_ID
): string {
  const rec = noteToExchangeRecord(note, book, source);
  const fm = serializeYamlFrontMatter({
    type: 'pustak-note',
    id: rec.id,
    title: rec.title,
    book_id: rec.book_id,
    book_title: rec.book_title,
    author: rec.author,
    tags: rec.tags,
    page: rec.page,
    created: rec.created,
    updated: rec.updated,
    source: rec.source,
    chapter: rec.chapter,
    pinned: rec.pinned,
  });
  const cleanBody = (rec.text || '').replace(/\n+$/, '');
  return cleanBody ? `${fm}\n\n${cleanBody}\n` : `${fm}\n`;
}

export function quoteToExchangeRecord(
  quote: UnifiedBookQuoteEntry,
  book: Pick<Book, 'id' | 'title' | 'author' | 'tags' | 'addedAt'>,
  source: string = EXCHANGE_SOURCE_ID
): ExchangeQuoteRecord {
  const bookTags = Array.isArray(book.tags) ? book.tags : [];
  const tags = extractNoteTags(`${quote.text || ''}\n${quote.note || ''}`, bookTags);
  const createdMs = parseTimestampMs(quote.createdAt, book.addedAt || Date.now());
  const created = toIsoUtcTimestamp(createdMs);
  const updated = toIsoUtcTimestamp(quote.updatedAt, createdMs);

  return {
    id: quote.id || generateNoteUuid(),
    book_id: book.id,
    book_title: book.title || 'Untitled Book',
    author: book.author || '',
    title: quote.chapterTitle?.trim() || 'Quote',
    text: quote.text || '',
    ...(quote.note?.trim() ? { note: quote.note.trim() } : {}),
    ...(quote.color ? { color: quote.color } : {}),
    tags,
    page: normalizePageValue(quote.page),
    created,
    updated,
    source,
  };
}

export function serializeQuoteToMarkdown(
  quote: UnifiedBookQuoteEntry,
  book: Pick<Book, 'id' | 'title' | 'author' | 'tags' | 'addedAt'>,
  source: string = EXCHANGE_SOURCE_ID
): string {
  const rec = quoteToExchangeRecord(quote, book, source);
  const fm = serializeYamlFrontMatter({
    type: 'pustak-quote',
    id: rec.id,
    title: rec.title,
    book_id: rec.book_id,
    book_title: rec.book_title,
    author: rec.author,
    tags: rec.tags,
    page: rec.page,
    created: rec.created,
    updated: rec.updated,
    source: rec.source,
    color: rec.color,
  });

  const quotedPassage = (rec.text || '')
    .split('\n')
    .map((line) => (line.length > 0 ? `> ${line}` : '>'))
    .join('\n');

  const reflectionPart = rec.note ? `\n\n## Reflection\n\n${rec.note}` : '';
  return `${fm}\n\n${quotedPassage}${reflectionPart}\n`;
}

/**
 * Strips covers, base64 assets, and book file contents so JSON bundles contain
 * clean bibliographic metadata only.
 */
export function sanitizeBookToExchangeMetadata(book: Book): ExchangeBookMetadata {
  return {
    id: book.id,
    title: book.title,
    author: book.author || '',
    genre: book.genre || 'Others',
    status: book.status,
    totalPages: Number(book.totalPages) || 0,
    pagesRead: Number(book.pagesRead) || 0,
    rating: Number(book.rating) || 0,
    ...(book.publishedYear ? { publishedYear: book.publishedYear } : {}),
    ...(book.publisher ? { publisher: book.publisher } : {}),
    ...(book.isbn ? { isbn: book.isbn } : {}),
    ...(book.series ? { series: book.series } : {}),
    ...(book.seriesIndex !== undefined ? { seriesIndex: book.seriesIndex } : {}),
    ...(book.format ? { format: book.format } : {}),
    ...(Array.isArray(book.tags) && book.tags.length > 0 ? { tags: [...book.tags] } : {}),
    ...(book.synopsis && !isBoilerplateBookNotes(book.synopsis) ? { synopsis: book.synopsis } : {}),
    ...(Array.isArray(book.shelves) && book.shelves.length > 0 ? { shelves: [...book.shelves] } : {}),
    addedAt: book.addedAt || Date.now(),
    ...(book.updatedAt !== undefined ? { updatedAt: book.updatedAt } : {}),
  };
}

function sanitizeShelfToExchangeRecord(shelf: Shelf): ExchangeListRecord {
  const liveItems = getLiveShelfItems(shelf).map((it) => ({
    id: it.id,
    order: it.order,
    ...(it.bookId ? { bookId: it.bookId } : {}),
    ...(it.placeholderTitle ? { placeholderTitle: it.placeholderTitle } : {}),
    ...(it.placeholderAuthor ? { placeholderAuthor: it.placeholderAuthor } : {}),
    ...(it.note ? { note: it.note } : {}),
    createdAt: it.createdAt,
    updatedAt: it.updatedAt,
  }));

  return {
    id: shelf.id,
    name: shelf.name,
    ...(shelf.icon ? { icon: shelf.icon } : {}),
    ...(shelf.color ? { color: shelf.color } : {}),
    ...(shelf.description ? { description: shelf.description } : {}),
    ...(shelf.sourceNote ? { sourceNote: shelf.sourceNote } : {}),
    ...(shelf.sourceUrl ? { sourceUrl: shelf.sourceUrl } : {}),
    ...(shelf.order !== undefined ? { order: shelf.order } : {}),
    items: liveItems,
    ...(shelf.createdAt !== undefined ? { createdAt: shelf.createdAt } : {}),
    ...(shelf.updatedAt !== undefined ? { updatedAt: shelf.updatedAt } : {}),
  };
}

function resolveScopeData(
  books: readonly Book[],
  shelves: readonly Shelf[],
  scope: ExchangeExportScope
): {
  scopedBooks: Book[];
  scopedShelves: Shelf[];
  noteRecords: ExchangeNoteRecord[];
  quoteRecords: ExchangeQuoteRecord[];
  noteFiles: Array<{ filename: string; content: string }>;
  quoteFiles: Array<{ filename: string; content: string }>;
} {
  const liveBooks = books.filter((b) => b && !b.deletedAt && !b.purgedAt);
  const liveShelves = shelves.filter((s) => s && !s.deletedAt && !s.purgedAt);

  let targetBooks: Book[] = [];
  let targetShelves: Shelf[] = [];

  if (scope.kind === 'all') {
    targetBooks = liveBooks;
    targetShelves = liveShelves.filter((s) => !s.isSmart && !s.rule);
  } else if (scope.kind === 'book' || scope.kind === 'note' || scope.kind === 'quote') {
    const found = liveBooks.find((b) => b.id === scope.bookId);
    if (found) targetBooks = [found];
  } else if (scope.kind === 'shelf') {
    const foundShelf = liveShelves.find((s) => s.id === scope.shelfId);
    if (foundShelf) {
      targetShelves = [foundShelf];
      const linkedIds = new Set<string>();
      for (const item of getLiveShelfItems(foundShelf)) {
        if (item.bookId) linkedIds.add(item.bookId);
      }
      targetBooks = liveBooks.filter(
        (b) => linkedIds.has(b.id) || (Array.isArray(b.shelves) && b.shelves.includes(foundShelf.id))
      );
    }
  }

  const noteRecords: ExchangeNoteRecord[] = [];
  const quoteRecords: ExchangeQuoteRecord[] = [];
  const noteFiles: Array<{ filename: string; content: string }> = [];
  const quoteFiles: Array<{ filename: string; content: string }> = [];
  const usedNoteNames = new Set<string>();
  const usedQuoteNames = new Set<string>();

  for (const book of targetBooks) {
    const liveNotes = getBookLiveNotesForExchange(book);
    for (const note of liveNotes) {
      if (scope.kind === 'note' && note.id !== scope.noteId) continue;
      if (scope.kind === 'quote') continue;
      const rec = noteToExchangeRecord(note, book);
      noteRecords.push(rec);
      let fileBase = `notes/${makeSlug(book.title, 'book')}-${makeSlug(rec.title, 'note')}--${rec.id.slice(0, 8)}`;
      while (usedNoteNames.has(fileBase)) fileBase += 'x';
      usedNoteNames.add(fileBase);
      noteFiles.push({
        filename: `${fileBase}.md`,
        content: serializeNoteToMarkdown(note, book),
      });
    }

    const liveQuotes = getLiveUnifiedBookQuotes(book);
    for (const quote of liveQuotes) {
      if (scope.kind === 'quote' && quote.id !== scope.quoteId) continue;
      if (scope.kind === 'note') continue;
      const rec = quoteToExchangeRecord(quote, book);
      quoteRecords.push(rec);
      let fileBase = `quotes/${makeSlug(book.title, 'book')}-${makeSlug(rec.text.slice(0, 32), 'quote')}--${rec.id.slice(0, 8)}`;
      while (usedQuoteNames.has(fileBase)) fileBase += 'x';
      usedQuoteNames.add(fileBase);
      quoteFiles.push({
        filename: `${fileBase}.md`,
        content: serializeQuoteToMarkdown(quote, book),
      });
    }
  }

  return {
    scopedBooks: targetBooks,
    scopedShelves: targetShelves,
    noteRecords,
    quoteRecords,
    noteFiles,
    quoteFiles,
  };
}

export function buildExchangeJsonBundle(params: {
  books: readonly Book[];
  shelves?: readonly Shelf[];
  scope?: ExchangeExportScope;
  exportedAt?: string;
}): ExchangeJsonBundle {
  const { books, shelves = [], scope = { kind: 'all' }, exportedAt = new Date().toISOString() } = params;
  const resolved = resolveScopeData(books, shelves, scope);

  return {
    schemaVersion: EXCHANGE_SCHEMA_VERSION,
    exportedAt,
    source: EXCHANGE_SOURCE_ID,
    books: resolved.scopedBooks.map(sanitizeBookToExchangeMetadata),
    lists: resolved.scopedShelves.map(sanitizeShelfToExchangeRecord),
    notes: resolved.noteRecords,
    quotes: resolved.quoteRecords,
  };
}

export function serializeScopeToMarkdownDocument(params: {
  books: readonly Book[];
  shelves?: readonly Shelf[];
  scope?: ExchangeExportScope;
}): { filename: string; content: string; noteCount: number; quoteCount: number } {
  const { books, shelves = [], scope = { kind: 'all' } } = params;
  const resolved = resolveScopeData(books, shelves, scope);
  const docs = [
    ...resolved.noteFiles.map((f) => f.content.trimEnd()),
    ...resolved.quoteFiles.map((f) => f.content.trimEnd()),
  ];

  const dateStamp = new Date().toISOString().split('T')[0];
  let filename = `pushtak-notes-${dateStamp}.md`;
  if (scope.kind === 'note' && resolved.noteFiles.length === 1) {
    filename = resolved.noteFiles[0].filename.split('/').pop() || filename;
  } else if (scope.kind === 'quote' && resolved.quoteFiles.length === 1) {
    filename = resolved.quoteFiles[0].filename.split('/').pop() || filename;
  } else if (scope.kind === 'book' && resolved.scopedBooks[0]) {
    filename = `${makeSlug(resolved.scopedBooks[0].title, 'book')}-notes.md`;
  } else if (scope.kind === 'shelf' && resolved.scopedShelves[0]) {
    filename = `${makeSlug(resolved.scopedShelves[0].name, 'list')}-notes.md`;
  }

  let content = docs.length > 0 ? `${docs.join('\n\n')}\n` : '';
  if (!content && scope.kind === 'shelf' && resolved.scopedShelves[0]) {
    content = `${exportCuratedShelfToMarkdown(resolved.scopedShelves[0], books)}\n`;
  }

  return {
    filename,
    content,
    noteCount: resolved.noteRecords.length,
    quoteCount: resolved.quoteRecords.length,
  };
}

export function buildExchangeArchiveFileMap(params: {
  books: readonly Book[];
  shelves?: readonly Shelf[];
  scope?: ExchangeExportScope;
  exportedAt?: string;
}): Record<string, string> {
  const { books, shelves = [], scope = { kind: 'all' }, exportedAt = new Date().toISOString() } = params;
  const resolved = resolveScopeData(books, shelves, scope);
  const bundle: ExchangeJsonBundle = {
    schemaVersion: EXCHANGE_SCHEMA_VERSION,
    exportedAt,
    source: EXCHANGE_SOURCE_ID,
    books: resolved.scopedBooks.map(sanitizeBookToExchangeMetadata),
    lists: resolved.scopedShelves.map(sanitizeShelfToExchangeRecord),
    notes: resolved.noteRecords,
    quotes: resolved.quoteRecords,
  };

  const files: Record<string, string> = {};
  files['manifest.json'] = JSON.stringify(
    {
      schemaVersion: EXCHANGE_SCHEMA_VERSION,
      exportedAt,
      source: EXCHANGE_SOURCE_ID,
      counts: {
        books: bundle.books.length,
        lists: bundle.lists.length,
        notes: bundle.notes.length,
        quotes: bundle.quotes.length,
      },
    },
    null,
    2
  );
  files['bundle.json'] = JSON.stringify(bundle, null, 2);

  for (const nf of resolved.noteFiles) {
    files[nf.filename] = nf.content;
  }
  for (const qf of resolved.quoteFiles) {
    files[qf.filename] = qf.content;
  }

  for (const shelf of resolved.scopedShelves) {
    const entries = getLiveShelfItems(shelf);
    const mdLines = [
      `# ${shelf.icon ? `${shelf.icon} ` : ''}${shelf.name}`,
      ...(shelf.description ? ['', `> ${shelf.description}`] : []),
      ...(shelf.sourceNote || shelf.sourceUrl
        ? ['', `- **Source:** ${[shelf.sourceNote, shelf.sourceUrl].filter(Boolean).join(' · ')}`]
        : []),
      '',
      ...entries.map((entry, idx) => {
        const linkedBook = entry.bookId
          ? resolved.scopedBooks.find((b) => b.id === entry.bookId)
          : undefined;
        const title = linkedBook?.title || entry.placeholderTitle || 'Untitled Book';
        const author = linkedBook?.author || entry.placeholderAuthor || '';
        return `${idx + 1}. **${title}**${author ? ` — ${author}` : ''}`;
      }),
    ];
    files[`lists/${makeSlug(shelf.name, 'list')}--${shelf.id.slice(-8)}.md`] = `${mdLines.join('\n')}\n`;
  }

  return files;
}

// ==================== PARSING & IMPORT PREVIEW ====================

function parseQuoteMarkdownBody(body: string): { text: string; note?: string } {
  const normalized = sanitizeMarkdownBodyText(body).trim();
  if (!normalized) return { text: '' };

  const reflectionRegex = /^#{1,3}\s+Reflection\s*$/im;
  const match = reflectionRegex.exec(normalized);

  let quoteSection = normalized;
  let reflectionSection = '';
  if (match && match.index !== undefined) {
    quoteSection = normalized.slice(0, match.index).trim();
    reflectionSection = normalized.slice(match.index + match[0].length).trim();
  }

  const lines = quoteSection.split('\n');
  const hasBlockquote = lines.some((l) => l.trimStart().startsWith('>'));
  const extractedText = hasBlockquote
    ? lines
        .map((l) => l.replace(/^\s*>\s?/, ''))
        .join('\n')
        .trim()
    : quoteSection;

  return {
    text: extractedText,
    ...(reflectionSection ? { note: reflectionSection } : {}),
  };
}

export type ExchangeImportRowStatus = 'new' | 'duplicate_id' | 'duplicate_match' | 'invalid';

export interface ExchangeImportPreviewItem {
  rowId: string;
  kind: 'note' | 'quote';
  status: ExchangeImportRowStatus;
  included: boolean;
  reason?: string;
  record: ExchangeNoteRecord | ExchangeQuoteRecord;
  targetBook: Book | null;
  willCreateBook: boolean;
  sourceFileName?: string;
}

export interface ExchangeImportPreviewList {
  rowId: string;
  list: ExchangeListRecord;
  status: 'new' | 'duplicate';
  included: boolean;
}

export interface ExchangeImportPreviewResult {
  items: ExchangeImportPreviewItem[];
  lists: ExchangeImportPreviewList[];
  bundleBooks: ExchangeBookMetadata[];
  errors: string[];
  counts: {
    newNotes: number;
    newQuotes: number;
    duplicates: number;
    invalid: number;
    newLists: number;
  };
}

function buildDedupeSignature(params: {
  bookKey: string;
  title: string;
  text: string;
  createdIso: string;
  kind: 'note' | 'quote';
}): string {
  const createdSec = Math.floor(parseTimestampMs(params.createdIso, 0) / 1000);
  const normTitle = normalizeTextForMatch(params.title);
  if (params.kind === 'quote') {
    const quoteSubject =
      !normTitle || normTitle === 'quote'
        ? normalizeTextForMatch(params.text)
        : `${normTitle}::${normalizeTextForMatch(params.text)}`;
    return `q|${params.bookKey}|${quoteSubject}|${createdSec}`;
  }
  return `n|${params.bookKey}|${normTitle}|${createdSec}`;
}

function resolveTargetBookForRecord(
  bookId: string,
  bookTitle: string,
  author: string,
  existingBooks: readonly Book[]
): Book | null {
  const liveBooks = existingBooks.filter((b) => b && !b.deletedAt && !b.purgedAt);
  if (bookId) {
    const byId = liveBooks.find((b) => b.id === bookId);
    if (byId) return byId;
  }
  if (bookTitle.trim()) {
    const best = findBestBookMatch(bookTitle, author, liveBooks);
    if (best && best.score >= 0.85) return best.book;
    const normTitle = normalizeTextForMatch(bookTitle);
    const exactTitleMatch = liveBooks.find(
      (b) => normalizeTextForMatch(b.title) === normTitle
    );
    if (exactTitleMatch) return exactTitleMatch;
  }
  return null;
}

function stripJsonDangerousKeysDeep(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripJsonDangerousKeysDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isDangerousKey(k)) continue;
      out[k] = stripJsonDangerousKeysDeep(v, depth + 1);
    }
    return out;
  }
  return value;
}

function parseJsonBookMetadata(raw: unknown): ExchangeBookMetadata | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const title = sanitizePlainMetadataText(obj.title, 260);
  if (!title) return null;
  const id = sanitizePlainMetadataText(obj.id, 120) || generateShelfUuid();
  const author = sanitizePlainMetadataText(obj.author, 200) || 'Unknown Author';
  const genre = sanitizePlainMetadataText(obj.genre, 100) || 'Others';
  const validStatuses: BookStatus[] = ['reading', 'completed', 'planned', 'paused', 'abandoned'];
  const status: BookStatus = validStatuses.includes(obj.status as BookStatus)
    ? (obj.status as BookStatus)
    : 'planned';
  const totalPages =
    typeof obj.totalPages === 'number' && Number.isFinite(obj.totalPages) && obj.totalPages >= 0
      ? Math.min(50_000, Math.round(obj.totalPages))
      : 0;
  const pagesRead =
    typeof obj.pagesRead === 'number' && Number.isFinite(obj.pagesRead) && obj.pagesRead >= 0
      ? Math.min(50_000, Math.round(obj.pagesRead))
      : 0;
  const rating =
    typeof obj.rating === 'number' && Number.isFinite(obj.rating) && obj.rating >= 0 && obj.rating <= 5
      ? obj.rating
      : 0;

  return {
    id,
    title,
    author,
    genre,
    status,
    totalPages,
    pagesRead,
    rating,
    ...(typeof obj.publishedYear === 'number' && Number.isFinite(obj.publishedYear)
      ? { publishedYear: obj.publishedYear }
      : {}),
    ...(typeof obj.publisher === 'string' && obj.publisher.trim()
      ? { publisher: sanitizePlainMetadataText(obj.publisher, 160) }
      : {}),
    ...(typeof obj.isbn === 'string' && obj.isbn.trim()
      ? { isbn: sanitizePlainMetadataText(obj.isbn, 32) }
      : {}),
    ...(typeof obj.series === 'string' && obj.series.trim()
      ? { series: sanitizePlainMetadataText(obj.series, 160) }
      : {}),
    ...(typeof obj.seriesIndex === 'number' && Number.isFinite(obj.seriesIndex)
      ? { seriesIndex: obj.seriesIndex }
      : {}),
    ...(typeof obj.synopsis === 'string' && obj.synopsis.trim()
      ? { synopsis: sanitizePlainMetadataText(obj.synopsis, 2000) }
      : {}),
    ...(Array.isArray(obj.tags) ? { tags: normalizeTagList(obj.tags) } : {}),
    addedAt: parseTimestampMs(obj.addedAt as number | string | undefined, Date.now()),
  };
}

export function prepareExchangeImport(params: {
  jsonText?: string;
  markdownFiles?: Array<{ name: string; content: string }>;
  existingBooks: readonly Book[];
  existingShelves?: readonly Shelf[];
  fallbackBook?: Book | null;
}): ExchangeImportPreviewResult {
  const {
    jsonText,
    markdownFiles = [],
    existingBooks,
    existingShelves = [],
    fallbackBook = null,
  } = params;

  const existingIds = new Set<string>();
  const existingSignatures = new Set<string>();

  for (const book of existingBooks) {
    if (!book || book.deletedAt || book.purgedAt) continue;
    const bookKey = normalizeTextForMatch(book.title) || book.id;

    for (const note of getBookLiveNotesForExchange(book)) {
      existingIds.add(note.id);
      const createdIso = toIsoUtcTimestamp(note.createdAt, book.addedAt || Date.now());
      existingSignatures.add(
        buildDedupeSignature({
          bookKey,
          title: deriveNoteTitle(note),
          text: note.text || '',
          createdIso,
          kind: 'note',
        })
      );
      if (book.id) {
        existingSignatures.add(
          buildDedupeSignature({
            bookKey: book.id,
            title: deriveNoteTitle(note),
            text: note.text || '',
            createdIso,
            kind: 'note',
          })
        );
      }
    }

    for (const q of getLiveUnifiedBookQuotes(book)) {
      existingIds.add(q.id);
      const createdIso = toIsoUtcTimestamp(q.createdAt, book.addedAt || Date.now());
      const qTitle = q.chapterTitle?.trim() || 'Quote';
      existingSignatures.add(
        buildDedupeSignature({
          bookKey,
          title: qTitle,
          text: q.text || '',
          createdIso,
          kind: 'quote',
        })
      );
      if (book.id) {
        existingSignatures.add(
          buildDedupeSignature({
            bookKey: book.id,
            title: qTitle,
            text: q.text || '',
            createdIso,
            kind: 'quote',
          })
        );
      }
    }
  }

  const parsedBundleBooks: ExchangeBookMetadata[] = [];
  const rawIncomingNotes: Array<{
    record: ExchangeNoteRecord;
    sourceFileName?: string;
    invalidReason?: string;
  }> = [];
  const rawIncomingQuotes: Array<{
    record: ExchangeQuoteRecord;
    sourceFileName?: string;
    invalidReason?: string;
  }> = [];
  const rawIncomingLists: ExchangeListRecord[] = [];
  const errors: string[] = [];

  if (jsonText && jsonText.trim().length > 0) {
    if (jsonText.length > MAX_EXCHANGE_FILE_BYTES) {
      errors.push('JSON bundle exceeds the 15 MB safety size limit.');
    } else {
      try {
        const rawParsed = stripJsonDangerousKeysDeep(JSON.parse(jsonText));
        if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
          errors.push('Invalid JSON exchange bundle format.');
        } else {
          const bundle = rawParsed as Record<string, unknown>;
          if (bundle.schemaVersion !== EXCHANGE_SCHEMA_VERSION) {
            errors.push(
              `Unsupported exchange schemaVersion "${String(bundle.schemaVersion ?? 'missing')}". Expected ${EXCHANGE_SCHEMA_VERSION}.`
            );
          } else {
            const rawBooks = Array.isArray(bundle.books) ? bundle.books.slice(0, MAX_EXCHANGE_ITEMS_PER_TYPE) : [];
            for (const b of rawBooks) {
              const meta = parseJsonBookMetadata(b);
              if (meta) parsedBundleBooks.push(meta);
            }

            const rawNotes = Array.isArray(bundle.notes) ? bundle.notes.slice(0, MAX_EXCHANGE_ITEMS_PER_TYPE) : [];
            for (const rawN of rawNotes) {
              if (!rawN || typeof rawN !== 'object' || Array.isArray(rawN)) continue;
              const n = rawN as Record<string, unknown>;
              const id = sanitizePlainMetadataText(n.id, 120) || generateNoteUuid();
              const text = sanitizeMarkdownBodyText(n.text);
              const title = sanitizePlainMetadataText(n.title, 180) || deriveNoteTitle({ text });
              const bookTitle = sanitizePlainMetadataText(n.book_title, 260) || fallbackBook?.title || '';
              const bookId = sanitizePlainMetadataText(n.book_id, 120) || fallbackBook?.id || '';
              const author = sanitizePlainMetadataText(n.author, 200) || fallbackBook?.author || '';
              const created = toIsoUtcTimestamp(n.created as string | number | undefined);
              const updated = toIsoUtcTimestamp(n.updated as string | number | undefined, parseTimestampMs(created, Date.now()));
              const source = sanitizePlainMetadataText(n.source, 64) || 'external';
              const tags = extractNoteTags(text, normalizeTagList(n.tags));
              const page = normalizePageValue(n.page);
              const chapter = typeof n.chapter === 'string' && n.chapter.trim()
                ? sanitizePlainMetadataText(n.chapter, 140)
                : undefined;
              const pinned = n.pinned === true ? true : undefined;

              const invalidReason = !bookTitle && !bookId
                ? 'Missing book title or book_id'
                : !text.trim() && !title.trim()
                  ? 'Empty note content'
                  : undefined;

              rawIncomingNotes.push({
                record: {
                  id,
                  book_id: bookId,
                  book_title: bookTitle,
                  author,
                  title,
                  text,
                  tags,
                  page,
                  ...(chapter ? { chapter } : {}),
                  ...(pinned ? { pinned } : {}),
                  created,
                  updated,
                  source,
                },
                invalidReason,
              });
            }

            const rawQuotes = Array.isArray(bundle.quotes) ? bundle.quotes.slice(0, MAX_EXCHANGE_ITEMS_PER_TYPE) : [];
            for (const rawQ of rawQuotes) {
              if (!rawQ || typeof rawQ !== 'object' || Array.isArray(rawQ)) continue;
              const q = rawQ as Record<string, unknown>;
              const id = sanitizePlainMetadataText(q.id, 120) || generateNoteUuid();
              const text = sanitizeMarkdownBodyText(q.text, 20_000).trim();
              const note = typeof q.note === 'string' && q.note.trim()
                ? sanitizeMarkdownBodyText(q.note, 20_000).trim()
                : undefined;
              const title = sanitizePlainMetadataText(q.title, 180) || 'Quote';
              const bookTitle = sanitizePlainMetadataText(q.book_title, 260) || fallbackBook?.title || '';
              const bookId = sanitizePlainMetadataText(q.book_id, 120) || fallbackBook?.id || '';
              const author = sanitizePlainMetadataText(q.author, 200) || fallbackBook?.author || '';
              const created = toIsoUtcTimestamp(q.created as string | number | undefined);
              const updated = toIsoUtcTimestamp(q.updated as string | number | undefined, parseTimestampMs(created, Date.now()));
              const source = sanitizePlainMetadataText(q.source, 64) || 'external';
              const tags = normalizeTagList(q.tags);
              const page = normalizePageValue(q.page);
              const color = normalizeHighlightColor(q.color);

              const invalidReason = !bookTitle && !bookId
                ? 'Missing book title or book_id'
                : !text
                  ? 'Empty quote passage'
                  : undefined;

              rawIncomingQuotes.push({
                record: {
                  id,
                  book_id: bookId,
                  book_title: bookTitle,
                  author,
                  title,
                  text,
                  ...(note ? { note } : {}),
                  ...(color ? { color } : {}),
                  tags,
                  page,
                  created,
                  updated,
                  source,
                },
                invalidReason,
              });
            }

            const rawLists = Array.isArray(bundle.lists) ? bundle.lists.slice(0, 500) : [];
            for (const rawL of rawLists) {
              if (!rawL || typeof rawL !== 'object' || Array.isArray(rawL)) continue;
              const l = rawL as Record<string, unknown>;
              const name = sanitizePlainMetadataText(l.name, 140);
              if (!name) continue;
              const sourceUrlCheck =
                typeof l.sourceUrl === 'string' && l.sourceUrl.trim()
                  ? normalizeAndValidateSourceUrl(l.sourceUrl.trim())
                  : { ok: false, url: undefined };
              const rawItems = Array.isArray(l.items) ? l.items.slice(0, 500) : [];
              const cleanItems: ShelfListItem[] = [];
              for (let idx = 0; idx < rawItems.length; idx += 1) {
                const it = rawItems[idx];
                if (!it || typeof it !== 'object' || Array.isArray(it)) continue;
                const itemObj = it as Record<string, unknown>;
                const itemId = sanitizePlainMetadataText(itemObj.id, 120) || generateShelfUuid();
                const bookIdVal = typeof itemObj.bookId === 'string' ? sanitizePlainMetadataText(itemObj.bookId, 120) : undefined;
                const placeholderTitle = typeof itemObj.placeholderTitle === 'string'
                  ? sanitizePlainMetadataText(itemObj.placeholderTitle, 240)
                  : undefined;
                const placeholderAuthor = typeof itemObj.placeholderAuthor === 'string'
                  ? sanitizePlainMetadataText(itemObj.placeholderAuthor, 180)
                  : undefined;
                if (!bookIdVal && !placeholderTitle) continue;
                cleanItems.push({
                  id: itemId,
                  order: typeof itemObj.order === 'number' && Number.isFinite(itemObj.order) ? itemObj.order : idx,
                  ...(bookIdVal ? { bookId: bookIdVal } : {}),
                  ...(placeholderTitle ? { placeholderTitle } : {}),
                  ...(placeholderAuthor ? { placeholderAuthor } : {}),
                  createdAt: parseTimestampMs(itemObj.createdAt as number | string | undefined, Date.now()),
                  updatedAt: parseTimestampMs(itemObj.updatedAt as number | string | undefined, Date.now()),
                });
              }
              rawIncomingLists.push({
                id: sanitizePlainMetadataText(l.id, 120) || `shelf:custom_${generateShelfUuid()}`,
                name,
                ...(typeof l.icon === 'string' ? { icon: sanitizePlainMetadataText(l.icon, 16) } : {}),
                ...(typeof l.color === 'string' ? { color: sanitizePlainMetadataText(l.color, 32) } : {}),
                ...(typeof l.description === 'string'
                  ? { description: sanitizePlainMetadataText(l.description, 400) }
                  : {}),
                ...(typeof l.sourceNote === 'string'
                  ? { sourceNote: sanitizePlainMetadataText(l.sourceNote, 240) }
                  : {}),
                ...(sourceUrlCheck.ok && sourceUrlCheck.url ? { sourceUrl: sourceUrlCheck.url } : {}),
                ...(typeof l.order === 'number' && Number.isFinite(l.order) ? { order: l.order } : {}),
                items: cleanItems,
                createdAt: parseTimestampMs(l.createdAt as number | string | undefined, Date.now()),
                updatedAt: toIsoUtcTimestamp(l.updatedAt as string | number | undefined),
              });
            }
          }
        }
      } catch {
        errors.push('Could not parse JSON exchange bundle.');
      }
    }
  }

  for (const mdFile of markdownFiles) {
    if (!mdFile || typeof mdFile.content !== 'string') continue;
    if (mdFile.content.length > MAX_EXCHANGE_FILE_BYTES) {
      errors.push(`"${mdFile.name}" exceeds the 15 MB safety size limit.`);
      continue;
    }

    const docs = splitMarkdownExchangeDocuments(mdFile.content);
    for (const doc of docs) {
      const fm = doc.frontMatter;
      const fallbackTitle = mdFile.name.replace(/\.md$/i, '').replace(/--[a-f0-9]{6,12}$/i, '');
      const rawType = fm?.type;

      if (rawType === 'pustak-quote') {
        const parsedQuote = parseQuoteMarkdownBody(doc.body);
        const id = sanitizePlainMetadataText(fm?.id, 120) || generateNoteUuid();
        const title = sanitizePlainMetadataText(fm?.title, 180) || 'Quote';
        const bookId = sanitizePlainMetadataText(fm?.book_id, 120) || fallbackBook?.id || '';
        const bookTitle = sanitizePlainMetadataText(fm?.book_title ?? fm?.book, 260) || fallbackBook?.title || '';
        const author = sanitizePlainMetadataText(fm?.author, 200) || fallbackBook?.author || '';
        const created = toIsoUtcTimestamp(fm?.created as string | number | undefined);
        const updated = toIsoUtcTimestamp(
          fm?.updated as string | number | undefined,
          parseTimestampMs(created, Date.now())
        );
        const source = sanitizePlainMetadataText(fm?.source, 64) || 'markdown';
        const tags = normalizeTagList(fm?.tags);
        const page = normalizePageValue(fm?.page);
        const color = normalizeHighlightColor(fm?.color);

        const invalidReason = !bookTitle && !bookId
          ? 'Missing book_title / book_id'
          : !parsedQuote.text
            ? 'Empty quote passage'
            : undefined;

        rawIncomingQuotes.push({
          sourceFileName: mdFile.name,
          invalidReason,
          record: {
            id,
            book_id: bookId,
            book_title: bookTitle,
            author,
            title,
            text: parsedQuote.text,
            ...(parsedQuote.note ? { note: parsedQuote.note } : {}),
            ...(color ? { color } : {}),
            tags,
            page,
            created,
            updated,
            source,
          },
        });
      } else {
        // Default: pustak-note (also gracefully handles plain Markdown from external apps)
        const body = sanitizeMarkdownBodyText(doc.body);
        const id = sanitizePlainMetadataText(fm?.id, 120) || generateNoteUuid();
        const title =
          sanitizePlainMetadataText(fm?.title, 180) ||
          (body ? deriveNoteTitle({ text: body }) : fallbackTitle || 'Imported Note');
        const bookId = sanitizePlainMetadataText(fm?.book_id, 120) || fallbackBook?.id || '';
        const bookTitle =
          sanitizePlainMetadataText(fm?.book_title ?? fm?.book, 260) || fallbackBook?.title || '';
        const author = sanitizePlainMetadataText(fm?.author, 200) || fallbackBook?.author || '';
        const created = toIsoUtcTimestamp(fm?.created as string | number | undefined);
        const updated = toIsoUtcTimestamp(
          fm?.updated as string | number | undefined,
          parseTimestampMs(created, Date.now())
        );
        const source = sanitizePlainMetadataText(fm?.source, 64) || 'markdown';
        const tags = extractNoteTags(body, normalizeTagList(fm?.tags));
        const page = normalizePageValue(fm?.page);
        const chapter =
          typeof fm?.chapter === 'string' && fm.chapter.trim()
            ? sanitizePlainMetadataText(fm.chapter, 140)
            : undefined;
        const pinned = fm?.pinned === true ? true : undefined;

        const invalidReason =
          !bookTitle && !bookId
            ? 'Missing book_title / book_id'
            : !body.trim() && !title.trim()
              ? 'Empty Markdown note'
              : undefined;

        rawIncomingNotes.push({
          sourceFileName: mdFile.name,
          invalidReason,
          record: {
            id,
            book_id: bookId,
            book_title: bookTitle,
            author,
            title,
            text: body,
            tags,
            page,
            ...(chapter ? { chapter } : {}),
            ...(pinned ? { pinned } : {}),
            created,
            updated,
            source,
          },
        });
      }
    }
  }

  // Dedupe incoming notes & quotes: first by id, then by (book, title, created)
  const batchSeenIds = new Set<string>();
  const batchSeenSignatures = new Set<string>();
  const previewItems: ExchangeImportPreviewItem[] = [];

  const classifyItem = (
    kind: 'note' | 'quote',
    record: ExchangeNoteRecord | ExchangeQuoteRecord,
    idx: number,
    sourceFileName?: string,
    invalidReason?: string
  ) => {
    const matchedBook = resolveTargetBookForRecord(
      record.book_id,
      record.book_title,
      record.author,
      existingBooks
    );
    const bookKey = matchedBook
      ? normalizeTextForMatch(matchedBook.title) || matchedBook.id
      : normalizeTextForMatch(record.book_title) || record.book_id;
    const sig = buildDedupeSignature({
      bookKey,
      title: record.title,
      text: record.text,
      createdIso: record.created,
      kind,
    });
    const altIdSig = matchedBook?.id
      ? buildDedupeSignature({
          bookKey: matchedBook.id,
          title: record.title,
          text: record.text,
          createdIso: record.created,
          kind,
        })
      : '';

    let status: ExchangeImportRowStatus = 'new';
    let reason: string | undefined;

    if (invalidReason) {
      status = 'invalid';
      reason = invalidReason;
    } else if (existingIds.has(record.id) || batchSeenIds.has(record.id)) {
      status = 'duplicate_id';
      reason = 'Already exists (matching id)';
    } else if (
      existingSignatures.has(sig) ||
      (altIdSig && existingSignatures.has(altIdSig)) ||
      batchSeenSignatures.has(sig)
    ) {
      status = 'duplicate_match';
      reason = 'Duplicate (matching book, title & created date)';
    }

    if (status === 'new') {
      batchSeenIds.add(record.id);
      batchSeenSignatures.add(sig);
    }

    previewItems.push({
      rowId: `${kind}-${idx}-${record.id.slice(0, 8)}`,
      kind,
      status,
      included: status === 'new',
      reason,
      record,
      targetBook: matchedBook,
      willCreateBook: status !== 'invalid' && !matchedBook,
      sourceFileName,
    });
  };

  rawIncomingNotes.forEach((entry, i) =>
    classifyItem('note', entry.record, i, entry.sourceFileName, entry.invalidReason)
  );
  rawIncomingQuotes.forEach((entry, i) =>
    classifyItem('quote', entry.record, i, entry.sourceFileName, entry.invalidReason)
  );

  // Dedupe lists
  const existingShelfIds = new Set(existingShelves.filter((s) => !s.deletedAt).map((s) => s.id));
  const existingShelfNames = new Set(
    existingShelves.filter((s) => !s.deletedAt).map((s) => normalizeTextForMatch(s.name))
  );
  const previewLists: ExchangeImportPreviewList[] = rawIncomingLists.map((list, idx) => {
    const isDup =
      existingShelfIds.has(list.id) || existingShelfNames.has(normalizeTextForMatch(list.name));
    return {
      rowId: `list-${idx}-${list.id.slice(0, 8)}`,
      list,
      status: isDup ? 'duplicate' : 'new',
      included: !isDup,
    };
  });

  const counts = {
    newNotes: previewItems.filter((i) => i.kind === 'note' && i.status === 'new').length,
    newQuotes: previewItems.filter((i) => i.kind === 'quote' && i.status === 'new').length,
    duplicates: previewItems.filter(
      (i) => i.status === 'duplicate_id' || i.status === 'duplicate_match'
    ).length,
    invalid: previewItems.filter((i) => i.status === 'invalid').length,
    newLists: previewLists.filter((l) => l.status === 'new').length,
  };

  return {
    items: previewItems,
    lists: previewLists,
    bundleBooks: parsedBundleBooks,
    errors,
    counts,
  };
}

export interface ExchangeImportCommitResult {
  nextBooks: Book[];
  nextShelves: Shelf[];
  addedNotes: number;
  addedQuotes: number;
  createdBooks: number;
  addedLists: number;
  skippedCount: number;
}

/**
 * Applies selected validated preview rows onto the library immutably, preserving all
 * existing book fields (including unknown fields, covers, and stored files).
 */
export function applyExchangeImportToLibrary(params: {
  existingBooks: readonly Book[];
  existingShelves: readonly Shelf[];
  preview: ExchangeImportPreviewResult;
  selectedItemRowIds?: ReadonlySet<string>;
  selectedListRowIds?: ReadonlySet<string>;
  nowMs?: number;
}): ExchangeImportCommitResult {
  const {
    existingBooks,
    existingShelves,
    preview,
    selectedItemRowIds,
    selectedListRowIds,
    nowMs = Date.now(),
  } = params;

  const workingBooks: Book[] = existingBooks.map((b) => ({
    ...b,
    ...(b.noteItems ? { noteItems: [...b.noteItems] } : {}),
    ...(b.quotes ? { quotes: [...b.quotes] } : {}),
    ...(b.highlights ? { highlights: [...b.highlights] } : {}),
  }));

  let addedNotes = 0;
  let addedQuotes = 0;
  let createdBooks = 0;
  let skippedCount = 0;

  const findOrCreateBookForImport = (
    item: ExchangeImportPreviewItem
  ): Book => {
    if (item.targetBook) {
      const existing = workingBooks.find((b) => b.id === item.targetBook!.id);
      if (existing) return existing;
    }

    // Re-check newly created books in this batch
    const alreadyCreated = resolveTargetBookForRecord(
      item.record.book_id,
      item.record.book_title,
      item.record.author,
      workingBooks
    );
    if (alreadyCreated) return alreadyCreated;

    // Look up metadata in bundleBooks if available
    const meta =
      preview.bundleBooks.find((b) => b.id === item.record.book_id) ||
      preview.bundleBooks.find(
        (b) => normalizeTextForMatch(b.title) === normalizeTextForMatch(item.record.book_title)
      );

    const newBookId =
      item.record.book_id && !workingBooks.some((b) => b.id === item.record.book_id)
        ? item.record.book_id
        : generateShelfUuid();

    const newBook: Book = {
      id: newBookId,
      title: meta?.title || item.record.book_title || 'Imported Book',
      author: meta?.author || item.record.author || 'Unknown Author',
      genre: meta?.genre || 'Others',
      totalPages: meta?.totalPages || 0,
      pagesRead: meta?.pagesRead || 0,
      status: meta?.status || 'planned',
      notes: '',
      noteItems: [],
      quotes: [],
      highlights: [],
      rating: meta?.rating || 0,
      ...(meta?.publishedYear ? { publishedYear: meta.publishedYear } : {}),
      ...(meta?.publisher ? { publisher: meta.publisher } : {}),
      ...(meta?.isbn ? { isbn: meta.isbn } : {}),
      ...(meta?.series ? { series: meta.series } : {}),
      ...(meta?.seriesIndex !== undefined ? { seriesIndex: meta.seriesIndex } : {}),
      ...(meta?.format ? { format: meta.format } : {}),
      ...(meta?.tags ? { tags: meta.tags } : {}),
      ...(meta?.synopsis ? { synopsis: meta.synopsis } : {}),
      addedAt: meta?.addedAt || nowMs,
      updatedAt: new Date(nowMs).toISOString(),
      deletedAt: null,
      purgedAt: null,
    };

    workingBooks.unshift(newBook);
    createdBooks += 1;
    return newBook;
  };

  for (const item of preview.items) {
    const isIncluded = selectedItemRowIds
      ? selectedItemRowIds.has(item.rowId)
      : item.included;
    if (!isIncluded || item.status === 'invalid') {
      skippedCount += 1;
      continue;
    }

    const targetBook = findOrCreateBookForImport(item);
    const createdMs = parseTimestampMs(item.record.created, nowMs);
    const updatedMs = parseTimestampMs(item.record.updated, createdMs || nowMs);

    if (item.kind === 'note') {
      const noteRec = item.record as ExchangeNoteRecord;
      const migratedTarget = migrateBookLegacyNotes(targetBook, nowMs).book;
      const existingNoteItems = Array.isArray(migratedTarget.noteItems)
        ? [...migratedTarget.noteItems]
        : [];
      const newNote: BookNote = {
        id: noteRec.id,
        title: noteRec.title,
        text: noteRec.text,
        tags: noteRec.tags.length > 0 ? noteRec.tags : undefined,
        ...(noteRec.page !== null && noteRec.page !== undefined ? { page: noteRec.page } : {}),
        ...(noteRec.chapter ? { chapter: noteRec.chapter } : {}),
        ...(noteRec.pinned ? { pinned: true } : {}),
        createdAt: createdMs,
        updatedAt: updatedMs,
        deletedAt: null,
        purgedAt: null,
      };
      targetBook.noteItems = [newNote, ...existingNoteItems];
      targetBook.updatedAt = new Date(nowMs).toISOString();
      addedNotes += 1;
    } else {
      const quoteRec = item.record as ExchangeQuoteRecord;
      const existingQuotes = Array.isArray(targetBook.quotes) ? [...targetBook.quotes] : [];
      const existingHighlights = Array.isArray(targetBook.highlights)
        ? [...targetBook.highlights]
        : [];

      const pageVal =
        quoteRec.page !== null && quoteRec.page !== undefined ? quoteRec.page : undefined;
      const newQuote: Quote = {
        id: quoteRec.id,
        text: quoteRec.text,
        ...(quoteRec.note ? { note: quoteRec.note } : {}),
        ...(pageVal !== undefined ? { page: pageVal } : {}),
        createdAt: createdMs,
        updatedAt: updatedMs,
        deletedAt: null,
        purgedAt: null,
      };
      const newHighlight: BookHighlight = {
        id: quoteRec.id,
        text: quoteRec.text,
        color: quoteRec.color || 'yellow',
        ...(quoteRec.note ? { note: quoteRec.note } : {}),
        ...(pageVal !== undefined ? { page: pageVal } : {}),
        ...(quoteRec.title && quoteRec.title !== 'Quote' ? { chapterTitle: quoteRec.title } : {}),
        createdAt: createdMs,
        updatedAt: updatedMs,
        deletedAt: null,
        purgedAt: null,
      };
      targetBook.quotes = [newQuote, ...existingQuotes];
      targetBook.highlights = [newHighlight, ...existingHighlights];
      targetBook.updatedAt = new Date(nowMs).toISOString();
      addedQuotes += 1;
    }
  }

  // Optional curated lists from JSON bundle
  const nextShelves = [...existingShelves];
  let addedLists = 0;

  for (const listRow of preview.lists) {
    const isIncluded = selectedListRowIds
      ? selectedListRowIds.has(listRow.rowId)
      : listRow.included;
    if (!isIncluded) continue;
    const rawList = listRow.list;
    const newShelf: Shelf = {
      id: nextShelves.some((s) => s.id === rawList.id)
        ? `shelf:custom_${generateShelfUuid()}`
        : rawList.id,
      name: rawList.name,
      icon: rawList.icon || '📚',
      color: rawList.color || 'amber',
      description: rawList.description,
      sourceNote: rawList.sourceNote,
      sourceUrl: rawList.sourceUrl,
      order: rawList.order ?? nextShelves.filter((s) => !s.isSmart && !s.rule).length,
      items: (rawList.items || []).map((it, idx) => {
        const matched = it.bookId
          ? workingBooks.find((b) => b.id === it.bookId)
          : it.placeholderTitle
            ? resolveTargetBookForRecord('', it.placeholderTitle, it.placeholderAuthor || '', workingBooks)
            : undefined;
        return {
          ...it,
          order: idx,
          ...(matched ? { bookId: matched.id } : {}),
        };
      }),
      createdAt: rawList.createdAt || nowMs,
      updatedAt: new Date(nowMs).toISOString(),
      deletedAt: null,
      purgedAt: null,
    };
    nextShelves.push(newShelf);
    addedLists += 1;
  }

  return {
    nextBooks: workingBooks,
    nextShelves,
    addedNotes,
    addedQuotes,
    createdBooks,
    addedLists,
    skippedCount,
  };
}
