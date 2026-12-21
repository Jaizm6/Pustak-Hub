import type { Book, BookNote, HighlightColor, Shelf } from '../types/book';

export const MAX_NOTE_TITLE_LENGTH = 160;
export const NOTE_CONFLICT_WINDOW_MS = 5 * 60 * 1000;

export type NoteTemplateId =
  | 'blank'
  | 'chapter-notes'
  | 'key-ideas'
  | 'action-items'
  | 'review'
  | 'quote-reflection'
  | 'one-page-summary'
  | 'questions';

export interface NoteTemplateDefinition {
  id: NoteTemplateId;
  label: string;
  description: string;
  defaultTitle: string;
  body: string;
}

export const NOTE_TEMPLATES: readonly NoteTemplateDefinition[] = [
  {
    id: 'chapter-notes',
    label: 'Chapter notes',
    description: 'Summary, key arguments, and personal takeaways for a chapter',
    defaultTitle: 'Chapter Notes',
    body: `## Summary

## Key Points
- 
- 

## Memorable Quote
> 

## Reflection & Connections
- Related: [[Book title]]

#chapter-notes`,
  },
  {
    id: 'key-ideas',
    label: 'Key ideas',
    description: 'Distill core principles, mental models, and supporting evidence',
    defaultTitle: 'Key Ideas',
    body: `## Core Ideas
1. **Idea 1:** 
2. **Idea 2:** 
3. **Idea 3:** 

## Supporting Evidence & Examples
- 

## How This Connects
- 

#key-ideas`,
  },
  {
    id: 'action-items',
    label: 'Action items',
    description: 'Concrete habits, experiments, and follow-ups to apply',
    defaultTitle: 'Action Items',
    body: `## Experiments to Try This Week
- [ ] Apply one principle from today's reading
- [ ] Adjust an existing routine or workflow
- [ ] Review progress in 7 days

## Friction Points to Watch
- 

#action-items`,
  },
  {
    id: 'review',
    label: 'Review',
    description: 'Structured review with rating, pros/cons, and who should read',
    defaultTitle: 'Book Review',
    body: `## Overall Rating
**Rating:** ★★★★☆ (4/5)

### Pros
- 
- 

### Cons
- 

### Who Should Read This
- 

### Final Verdict
 

#review`,
  },
  {
    id: 'quote-reflection',
    label: 'Quote + reflection',
    description: 'Capture a passage verbatim and unpack why it resonated',
    defaultTitle: 'Quote + Reflection',
    body: `## Passage
> "Paste quote or passage here"

## Why This Stood Out


## How It Applies to My Context
- 

#reflection`,
  },
  {
    id: 'one-page-summary',
    label: '1-page summary',
    description: 'Concise synthesis of the entire book in one scannable page',
    defaultTitle: '1-Page Summary',
    body: `## The Book in One Sentence


## Three Big Ideas
1. 
2. 
3. 

## What Changed My Mind
- 

## Bottom Line
 

#summary`,
  },
  {
    id: 'questions',
    label: 'Questions to explore',
    description: 'Open questions, counterarguments, and follow-up books to read',
    defaultTitle: 'Questions to Explore',
    body: `## Open Questions
- [ ] 
- [ ] 

## Counterarguments & Skepticism
- 

## Follow-up Reading
- [[Related book]]

#questions`,
  },
] as const;

export function getNoteTemplate(templateId: NoteTemplateId): NoteTemplateDefinition | null {
  if (templateId === 'blank') return null;
  return NOTE_TEMPLATES.find((t) => t.id === templateId) || null;
}

export function isBoilerplateBookNotes(raw?: string | null): boolean {
  if (typeof raw !== 'string') return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed === 'Imported from Notion Library' || trimmed === 'Imported from Notion') return true;
  if (trimmed.includes('Summary of Notion reading notes and highlights.')) return true;
  return false;
}

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function toHex8(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

export function generateNoteUuid(): string {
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

/**
 * Deterministic UUID v4-shaped identifier for legacy Book.notes migration so
 * repeated migrations and multi-device independent migrations never duplicate
 * "Imported notes" on the same book.
 */
export function getLegacyNoteIdForBook(bookId: string): string {
  const key = `pustak-legacy-notes:${bookId}`;
  const p1 = toHex8(fnv1a32(key, 0x811c9dc5));
  const p2 = toHex8(fnv1a32(key + '#2', 0x9e3779b1));
  const p3 = toHex8(fnv1a32(key + '#3', 0x85ebca6b));
  const p4 = toHex8(fnv1a32(key + '#4', 0xc2b2ae35));
  const versionMid = '4' + p2.slice(5, 8);
  const variantNibble = ((parseInt(p3[0], 16) & 0x3) | 0x8).toString(16);
  const variantClock = variantNibble + p3.slice(1, 4);
  return `${p1}-${p2.slice(0, 4)}-${versionMid}-${variantClock}-${p3.slice(4, 8)}${p4}`;
}

function toTimestampMs(value?: number | string | null): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function stripCodeBlocksAndUrls(markdown: string): string {
  if (!markdown) return '';
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/https?:\/\/[^\s)>\]]+/gi, ' ');
}

export function extractNoteTags(text: string, explicitTags?: string[]): string[] {
  const seen = new Map<string, string>();
  const addTag = (raw: string) => {
    const cleaned = raw.trim().replace(/^#+/, '').toLowerCase();
    if (!cleaned || !/^[a-z0-9][a-z0-9_-]{0,48}$/i.test(cleaned)) return;
    if (!seen.has(cleaned)) seen.set(cleaned, cleaned);
  };

  if (Array.isArray(explicitTags)) {
    for (const tag of explicitTags) {
      if (typeof tag === 'string') addTag(tag);
    }
  }

  const scrubbed = stripCodeBlocksAndUrls(text || '');
  // Match hashtags preceded by start-of-string/whitespace/punctuation, NOT markdown `# heading`
  const re = /(^|[\s(\[{,;:])#([a-zA-Z][a-zA-Z0-9_-]{0,48})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(scrubbed)) !== null) {
    addTag(match[2]);
  }
  return Array.from(seen.values());
}

export function getAllNoteTags(note: Pick<BookNote, 'text' | 'tags'>): string[] {
  return extractNoteTags(note.text || '', note.tags);
}

export interface ParsedWikiLink {
  raw: string;
  target: string;
  label: string;
}

export function extractWikiLinks(markdown: string): ParsedWikiLink[] {
  if (!markdown) return [];
  const scrubbed = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ');

  const links: ParsedWikiLink[] = [];
  const seenTargets = new Set<string>();
  const re = /\[\[([^[\]\n]{1,160})\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(scrubbed)) !== null) {
    const inner = match[1].trim();
    if (!inner) continue;
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const label = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : inner).trim() || target;
    if (!target) continue;
    const key = target.toLowerCase();
    if (seenTargets.has(key)) continue;
    seenTargets.add(key);
    links.push({ raw: match[0], target, label });
  }
  return links;
}

function normalizeBookTitleForLink(title: string): string {
  return title
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9\u0900-\u097f]+/gi, ' ')
    .trim();
}

export function resolveWikiLinkBook(target: string, books: readonly Book[]): Book | null {
  const trimmed = target.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const normalizedTarget = normalizeBookTitleForLink(trimmed);

  let normalizedMatch: Book | null = null;
  let prefixMatch: Book | null = null;

  for (const book of books) {
    if (!book || book.deletedAt || book.purgedAt) continue;
    const bookTitle = (book.title || '').trim();
    if (!bookTitle) continue;
    if (bookTitle.toLowerCase() === lower) {
      return book;
    }
    if (!normalizedMatch && normalizedTarget && normalizeBookTitleForLink(bookTitle) === normalizedTarget) {
      normalizedMatch = book;
    }
    // Also match main title before ":" subtitle when unambiguous
    const colonIdx = bookTitle.indexOf(':');
    if (
      !prefixMatch &&
      colonIdx > 0 &&
      bookTitle.slice(0, colonIdx).trim().toLowerCase() === lower
    ) {
      prefixMatch = book;
    }
  }

  return normalizedMatch || prefixMatch;
}

export interface BookBacklinkItem {
  sourceBookId: string;
  sourceBookTitle: string;
  sourceBookAuthor: string;
  noteId: string;
  noteTitle: string;
  snippet: string;
  updatedAt: number;
}

function buildBacklinkSnippet(text: string, targetTitle: string): string {
  const lines = text.split('\n');
  const lowerTarget = targetTitle.toLowerCase();
  const matchingLine = lines.find((line) => line.toLowerCase().includes(`[[${lowerTarget}`))
    || lines.find((line) => line.toLowerCase().includes(lowerTarget))
    || lines.find((line) => line.trim().length > 0)
    || '';
  const cleaned = matchingLine.replace(/^#{1,6}\s+/, '').trim();
  return cleaned.length > 140 ? `${cleaned.slice(0, 137).trimEnd()}...` : cleaned;
}

export function computeBookBacklinks(
  targetBook: Book,
  allBooks: readonly Book[]
): BookBacklinkItem[] {
  if (!targetBook?.id || !targetBook?.title) return [];
  const liveBooks = allBooks.filter((b) => !b.deletedAt && !b.purgedAt);
  const backlinks: BookBacklinkItem[] = [];
  const seen = new Set<string>();

  for (const other of liveBooks) {
    if (other.id === targetBook.id) continue;
    const liveNotes = getLiveBookNotes(other.noteItems);
    for (const note of liveNotes) {
      const links = extractWikiLinks(note.text || '');
      const pointsHere = links.some((l) => resolveWikiLinkBook(l.target, liveBooks)?.id === targetBook.id);
      if (!pointsHere) continue;
      const key = `${other.id}:${note.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      backlinks.push({
        sourceBookId: other.id,
        sourceBookTitle: other.title,
        sourceBookAuthor: other.author || 'Unknown Author',
        noteId: note.id,
        noteTitle: deriveNoteTitle(note),
        snippet: buildBacklinkSnippet(note.text || '', targetBook.title),
        updatedAt: Math.max(toTimestampMs(note.updatedAt), note.createdAt || 0),
      });
    }

    // Fallback: include unmigrated legacy Book.notes if it hasn't been migrated yet
    if (liveNotes.length === 0 && !isBoilerplateBookNotes(other.notes)) {
      const links = extractWikiLinks(other.notes);
      const pointsHere = links.some((l) => resolveWikiLinkBook(l.target, liveBooks)?.id === targetBook.id);
      if (pointsHere) {
        backlinks.push({
          sourceBookId: other.id,
          sourceBookTitle: other.title,
          sourceBookAuthor: other.author || 'Unknown Author',
          noteId: getLegacyNoteIdForBook(other.id),
          noteTitle: 'Imported notes',
          snippet: buildBacklinkSnippet(other.notes, targetBook.title),
          updatedAt: Math.max(toTimestampMs(other.updatedAt), other.addedAt || 0),
        });
      }
    }
  }

  return backlinks.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * One-time idempotent migration of non-empty Book.notes -> book.noteItems entry
 * titled "Imported notes". Leaves Book.notes untouched as a safety backup.
 */
export function migrateBookLegacyNotes(
  book: Book,
  now: number = Date.now()
): { book: Book; migrated: boolean } {
  if (!book || typeof book !== 'object' || !book.id) {
    return { book, migrated: false };
  }
  if (isBoilerplateBookNotes(book.notes)) {
    return { book, migrated: false };
  }

  const trimmedNotes = book.notes.trim();
  const legacyId = getLegacyNoteIdForBook(book.id);
  const existing = Array.isArray(book.noteItems) ? book.noteItems : [];

  const alreadyImported = existing.some(
    (n) =>
      n &&
      (n.id === legacyId ||
        ((n.title || '').trim() === 'Imported notes' &&
          (n.text || '').trim() === trimmedNotes))
  );
  if (alreadyImported) {
    return { book, migrated: false };
  }

  const tags = extractNoteTags(trimmedNotes);
  const importedNote: BookNote = {
    id: legacyId,
    title: 'Imported notes',
    text: trimmedNotes,
    tags: tags.length > 0 ? tags : undefined,
    createdAt: book.addedAt && book.addedAt > 0 ? book.addedAt : now,
    updatedAt: now,
    deletedAt: null,
    purgedAt: null,
  };

  return {
    book: {
      ...book,
      noteItems: [...existing, importedNote],
    },
    migrated: true,
  };
}

export function migrateBooksNotesOnce(
  books: Book[],
  now: number = Date.now()
): { books: Book[]; migratedCount: number } {
  let migratedCount = 0;
  const next = books.map((book) => {
    const res = migrateBookLegacyNotes(book, now);
    if (res.migrated) {
      migratedCount += 1;
      return res.book;
    }
    return book;
  });
  return { books: migratedCount > 0 ? next : books, migratedCount };
}

export function countMarkdownWords(text: string): number {
  const cleaned = (text || '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```/g, ' '))
    .replace(/[#>*`~\-|[\]()]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function deriveNoteTitle(note: Pick<BookNote, 'title' | 'text'>): string {
  const explicit = typeof note.title === 'string' ? note.title.trim() : '';
  if (explicit) return explicit.slice(0, MAX_NOTE_TITLE_LENGTH);
  const lines = (note.text || '').split('\n');
  for (const line of lines) {
    const stripped = line
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^>\s+/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    if (stripped) {
      return stripped.length > 72 ? `${stripped.slice(0, 69).trimEnd()}...` : stripped;
    }
  }
  return 'Untitled note';
}

export function sanitizeMarkdownExcerpt(text: string, maxLen = 180): string {
  const plain = (text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_m, target: string, label?: string) => label || target)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^[-*+]\s+\[[ xX]\]\s+/gm, '☐ ')
    .replace(/^[-*+]\s+/gm, '• ')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen - 3).trimEnd()}...`;
}

export function getLiveBookNotes(noteItems?: BookNote[] | null): BookNote[] {
  if (!Array.isArray(noteItems)) return [];
  return noteItems
    .filter((n) => Boolean(n && n.id && !n.deletedAt && !n.purgedAt))
    .slice()
    .sort((a, b) => {
      const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const aTime = Math.max(toTimestampMs(a.updatedAt), a.createdAt || 0);
      const bTime = Math.max(toTimestampMs(b.updatedAt), b.createdAt || 0);
      return bTime - aTime;
    });
}

export function noteMatchesSearch(note: BookNote, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  if ((note.title || '').toLowerCase().includes(q)) return true;
  if ((note.text || '').toLowerCase().includes(q)) return true;
  if ((note.chapter || '').toLowerCase().includes(q)) return true;
  if (note.page !== undefined && String(note.page).toLowerCase().includes(q)) return true;
  const tags = getAllNoteTags(note);
  if (tags.some((t) => `#${t}`.includes(q) || t.includes(q))) return true;
  return false;
}

export function normalizeBookNoteItem(
  raw: BookNote,
  fallbackMs: number = Date.now()
): BookNote {
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : generateNoteUuid();
  const createdAt = toTimestampMs(raw.createdAt) || fallbackMs;
  const purgedMs = toTimestampMs(raw.purgedAt);
  const deletedMs = toTimestampMs(raw.deletedAt) || purgedMs;
  const updatedAt = Math.max(toTimestampMs(raw.updatedAt) || createdAt, deletedMs, purgedMs);
  const nextDeletedAt = deletedMs > 0 ? deletedMs : null;
  const nextPurgedAt = purgedMs > 0 ? purgedMs : null;

  if (
    raw.id === id &&
    raw.createdAt === createdAt &&
    raw.updatedAt === updatedAt &&
    (raw.deletedAt ?? null) === nextDeletedAt &&
    (raw.purgedAt ?? null) === nextPurgedAt
  ) {
    return raw;
  }

  return {
    ...raw,
    id,
    text: typeof raw.text === 'string' ? raw.text : '',
    createdAt,
    updatedAt,
    deletedAt: nextDeletedAt,
    purgedAt: nextPurgedAt,
  };
}

function areNotesEquivalent(a: BookNote, b: BookNote): boolean {
  if ((a.title || '').trim() !== (b.title || '').trim()) return false;
  if ((a.text || '').trim() !== (b.text || '').trim()) return false;
  if (Boolean(a.pinned) !== Boolean(b.pinned)) return false;
  if (String(a.page ?? '').trim() !== String(b.page ?? '').trim()) return false;
  if ((a.chapter || '').trim() !== (b.chapter || '').trim()) return false;
  const tagsA = getAllNoteTags(a).join(',');
  const tagsB = getAllNoteTags(b).join(',');
  return tagsA === tagsB;
}

function makeConflictCopyTitle(note: BookNote): string {
  const base = deriveNoteTitle(note);
  return base.endsWith('(conflict)') ? base : `${base} (conflict)`;
}

/**
 * Per-id sync merge for Book.noteItems:
 * - Distinct note ids from both sides are preserved.
 * - Sticky purgedAt wipes content and propagates deletion.
 * - Tombstone (deletedAt) beats older or equal-timestamp edits, loses to newer edits.
 * - If both sides edited the same active note with different content:
 *   keeps the newer edit as the main note id and preserves the older edit as a "(conflict)" copy.
 * - Unknown fields are preserved on all merged records.
 */
export function mergeBookNoteItems(
  localNotes?: BookNote[] | null,
  remoteNotes?: BookNote[] | null,
  lastSyncTimeMs: number = 0
): BookNote[] | undefined {
  const hasLocal = Array.isArray(localNotes);
  const hasRemote = Array.isArray(remoteNotes);
  if (!hasLocal && !hasRemote) return undefined;

  const map = new Map<string, BookNote>();
  const conflictCopies: BookNote[] = [];

  if (hasLocal) {
    for (const raw of localNotes!) {
      if (!raw || typeof raw !== 'object') continue;
      const item = normalizeBookNoteItem(raw);
      const prev = map.get(item.id);
      const prevTime = prev ? Math.max(toTimestampMs(prev.updatedAt), prev.createdAt || 0) : -1;
      const itemTime = Math.max(toTimestampMs(item.updatedAt), item.createdAt || 0);
      if (!prev || itemTime > prevTime) {
        map.set(item.id, item);
      }
    }
  }

  if (hasRemote) {
    for (const raw of remoteNotes!) {
      if (!raw || typeof raw !== 'object') continue;
      const incoming = normalizeBookNoteItem(raw);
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
        const deletedAt = toTimestampMs(winner.deletedAt) || purgedAt;
        const updatedAt = Math.max(
          toTimestampMs(existing.updatedAt),
          toTimestampMs(incoming.updatedAt),
          purgedAt
        );
        map.set(incoming.id, {
          ...winner,
          text: '',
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
        const tombstoneTime = Math.max(
          toTimestampMs(tombstone.updatedAt),
          toTimestampMs(tombstone.deletedAt)
        );
        const activeTime = Math.max(toTimestampMs(active.updatedAt), active.createdAt || 0);
        map.set(incoming.id, tombstoneTime >= activeTime ? tombstone : active);
        continue;
      }

      if (existingDeleted > 0 && incomingDeleted > 0) {
        const existingTime = Math.max(toTimestampMs(existing.updatedAt), existingDeleted);
        const incomingTime = Math.max(toTimestampMs(incoming.updatedAt), incomingDeleted);
        map.set(incoming.id, incomingTime > existingTime ? incoming : existing);
        continue;
      }

      // Both active
      const localTime = Math.max(toTimestampMs(existing.updatedAt), existing.createdAt || 0);
      const remoteTime = Math.max(toTimestampMs(incoming.updatedAt), incoming.createdAt || 0);

      if (areNotesEquivalent(existing, incoming)) {
        map.set(incoming.id, remoteTime > localTime ? incoming : existing);
        continue;
      }

      const isAlreadyConflict =
        Boolean(existing.conflictOf) ||
        Boolean(incoming.conflictOf) ||
        (existing.title || '').includes('(conflict)') ||
        (incoming.title || '').includes('(conflict)');

      const bothEditedSinceSync =
        lastSyncTimeMs > 0
          ? localTime > lastSyncTimeMs && remoteTime > lastSyncTimeMs
          : Math.abs(remoteTime - localTime) <= NOTE_CONFLICT_WINDOW_MS;

      const remoteWins = remoteTime > localTime;
      const winner = remoteWins ? incoming : existing;
      const loser = remoteWins ? existing : incoming;

      map.set(incoming.id, winner);

      if (!isAlreadyConflict && bothEditedSinceSync) {
        const conflictId = generateNoteUuid();
        conflictCopies.push({
          ...loser,
          id: conflictId,
          title: makeConflictCopyTitle(loser),
          conflictOf: winner.id,
          updatedAt: Math.max(localTime, remoteTime, Date.now()),
          deletedAt: null,
          purgedAt: null,
        });
      }
    }
  }

  for (const copy of conflictCopies) {
    map.set(copy.id, copy);
  }

  return Array.from(map.values());
}

export type VaultEntryType = 'note' | 'quote';

export interface UnifiedVaultItem {
  id: string;
  entryType: VaultEntryType;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookCover?: string | null;
  bookHasLocalCover?: boolean;
  bookStatus: Book['status'];
  bookFavorite: boolean;
  bookShelves: string[];
  bookPages: number;
  bookRating: number;
  bookGlobalRating?: number;
  bookPagesRead: number;
  // Note or Quote fields
  title: string;
  text: string;
  reflection?: string;
  pinned?: boolean;
  page?: number | string;
  chapter?: string;
  tags: string[];
  color?: HighlightColor;
  sourceType?: 'highlight' | 'quote';
  createdAt: number;
  updatedAt: number;
}

/**
 * Counts live Markdown notes across all non-deleted books using the exact same rules
 * as buildUnifiedVaultItems (single source of truth for Sidebar Notes button & Notebook page).
 */
export function countTotalBookNotes(books: readonly Book[]): number {
  let total = 0;
  for (const b of books) {
    if (!b || b.deletedAt || b.purgedAt) continue;
    const liveNotes = getLiveBookNotes(b.noteItems);
    if (liveNotes.length > 0) {
      total += liveNotes.length;
    } else if (!isBoilerplateBookNotes(b.notes)) {
      total += 1;
    }
  }
  return total;
}

export function buildUnifiedVaultItems(books: readonly Book[]): UnifiedVaultItem[] {
  const items: UnifiedVaultItem[] = [];

  for (const b of books) {
    if (!b || b.deletedAt || b.purgedAt) continue;

    const bookShelves = Array.isArray(b.shelves) ? b.shelves : [];
    const bookTags = Array.isArray(b.tags)
      ? b.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)
      : [];

    // 1. Live Markdown noteItems (fallback to unmigrated legacy Book.notes if present)
    const liveNotes = getLiveBookNotes(b.noteItems);
    const notesSource =
      liveNotes.length > 0
        ? liveNotes
        : !isBoilerplateBookNotes(b.notes)
          ? [
              {
                id: getLegacyNoteIdForBook(b.id),
                title: 'Imported notes',
                text: b.notes.trim(),
                createdAt: b.addedAt || Date.now(),
                updatedAt: toTimestampMs(b.updatedAt) || b.addedAt || Date.now(),
              } satisfies BookNote,
            ]
          : [];

    for (const n of notesSource) {
      const noteTags = Array.from(new Set([...getAllNoteTags(n), ...bookTags]));
      const updatedAt = Math.max(toTimestampMs(n.updatedAt), n.createdAt || b.addedAt || 0);
      items.push({
        id: n.id,
        entryType: 'note',
        bookId: b.id,
        bookTitle: b.title,
        bookAuthor: b.author || 'Unknown Author',
        bookCover: b.coverUrl,
        bookHasLocalCover: b.hasLocalCover,
        bookStatus: b.status,
        bookFavorite: Boolean(b.isFavorite),
        bookShelves,
        bookPages: b.totalPages || 0,
        bookRating: b.rating || 0,
        bookGlobalRating: b.globalRating,
        bookPagesRead: b.pagesRead || 0,
        title: deriveNoteTitle(n),
        text: n.text || '',
        pinned: Boolean(n.pinned),
        page: n.page,
        chapter: n.chapter,
        tags: noteTags,
        createdAt: n.createdAt || b.addedAt || Date.now(),
        updatedAt: updatedAt || Date.now(),
      });
    }

    // 2. Live Quotes & Highlights (deduped by id per book, reading the exact same source)
    const seenQuoteIds = new Set<string>();
    for (const h of b.highlights || []) {
      if (!h || h.deletedAt || h.purgedAt) continue;
      seenQuoteIds.add(h.id);
      const quoteTags = extractNoteTags(`${h.text || ''}\n${h.note || ''}`, bookTags);
      const updatedAt = Math.max(toTimestampMs(h.updatedAt), h.createdAt || b.addedAt || 0);
      items.push({
        id: h.id,
        entryType: 'quote',
        bookId: b.id,
        bookTitle: b.title,
        bookAuthor: b.author || 'Unknown Author',
        bookCover: b.coverUrl,
        bookHasLocalCover: b.hasLocalCover,
        bookStatus: b.status,
        bookFavorite: Boolean(b.isFavorite),
        bookShelves,
        bookPages: b.totalPages || 0,
        bookRating: b.rating || 0,
        bookGlobalRating: b.globalRating,
        bookPagesRead: b.pagesRead || 0,
        title: h.chapterTitle || 'Quote',
        text: h.text || '',
        reflection: h.note,
        page: h.page,
        chapter: h.chapterTitle,
        tags: quoteTags,
        color: h.color || 'yellow',
        sourceType: 'highlight',
        createdAt: h.createdAt || b.addedAt || Date.now(),
        updatedAt: updatedAt || Date.now(),
      });
    }

    for (const q of b.quotes || []) {
      if (!q || q.deletedAt || q.purgedAt) continue;
      if (seenQuoteIds.has(q.id)) continue;
      const quoteTags = extractNoteTags(`${q.text || ''}\n${q.note || ''}`, bookTags);
      const updatedAt = Math.max(toTimestampMs(q.updatedAt), q.createdAt || b.addedAt || 0);
      items.push({
        id: q.id,
        entryType: 'quote',
        bookId: b.id,
        bookTitle: b.title,
        bookAuthor: b.author || 'Unknown Author',
        bookCover: b.coverUrl,
        bookHasLocalCover: b.hasLocalCover,
        bookStatus: b.status,
        bookFavorite: Boolean(b.isFavorite),
        bookShelves,
        bookPages: b.totalPages || 0,
        bookRating: b.rating || 0,
        bookGlobalRating: b.globalRating,
        bookPagesRead: b.pagesRead || 0,
        title: 'Quote',
        text: q.text || '',
        reflection: q.note,
        page: q.page,
        tags: quoteTags,
        color: 'yellow',
        sourceType: 'quote',
        createdAt: q.createdAt || b.addedAt || Date.now(),
        updatedAt: updatedAt || Date.now(),
      });
    }
  }

  return items.sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return b.updatedAt - a.updatedAt;
  });
}

export type VaultDateRange = 'all' | '7d' | '30d' | '90d' | 'year';

export interface VaultFilterOptions {
  searchQuery?: string;
  entryType?: 'all' | 'note' | 'quote';
  bookId?: string;
  author?: string;
  shelfId?: string;
  listId?: string;
  tag?: string;
  dateRange?: VaultDateRange;
  color?: HighlightColor | 'all';
  nowMs?: number;
}

export function bookMatchesVaultList(
  item: Pick<
    UnifiedVaultItem,
    'bookStatus' | 'bookFavorite' | 'bookShelves' | 'bookPages' | 'bookRating' | 'bookGlobalRating' | 'bookPagesRead'
  >,
  listId: string,
  shelves: readonly Shelf[] = []
): boolean {
  if (!listId || listId === 'all') return true;
  if (listId === 'favorites') return item.bookFavorite;
  if (listId === 'status:reading') return item.bookStatus === 'reading';
  if (listId === 'status:completed') return item.bookStatus === 'completed';
  if (listId === 'status:planned') return item.bookStatus === 'planned';
  if (listId === 'status:paused') return item.bookStatus === 'paused';
  if (listId.startsWith('smart:')) {
    const shelfId = listId.slice('smart:'.length);
    const shelf = shelves.find((s) => s.id === shelfId);
    if (!shelf) return false;
    if (shelf.rule === 'quick') return item.bookPages > 0 && item.bookPages < 250;
    if (shelf.rule === 'top') return item.bookRating === 5 || (item.bookGlobalRating ?? 0) >= 4.5;
    if (shelf.rule === 'tomes') return item.bookPages >= 500;
    if (shelf.rule === 'backlog') {
      return item.bookPagesRead === 0 && (item.bookStatus === 'planned' || item.bookStatus === 'paused');
    }
    return item.bookShelves.includes(shelf.id);
  }
  return item.bookShelves.includes(listId);
}

export function filterUnifiedVaultItems(
  items: readonly UnifiedVaultItem[],
  filters: VaultFilterOptions,
  shelves: readonly Shelf[] = []
): UnifiedVaultItem[] {
  const q = (filters.searchQuery || '').trim().toLowerCase();
  const entryType = filters.entryType || 'all';
  const bookId = filters.bookId || 'all';
  const author = filters.author || 'all';
  const shelfId = filters.shelfId || 'all';
  const listId = filters.listId || 'all';
  const tag = (filters.tag || 'all').replace(/^#+/, '').toLowerCase();
  const dateRange = filters.dateRange || 'all';
  const color = filters.color || 'all';
  const now = filters.nowMs ?? Date.now();

  let cutoffMs = 0;
  if (dateRange === '7d') cutoffMs = now - 7 * 24 * 60 * 60 * 1000;
  else if (dateRange === '30d') cutoffMs = now - 30 * 24 * 60 * 60 * 1000;
  else if (dateRange === '90d') cutoffMs = now - 90 * 24 * 60 * 60 * 1000;
  else if (dateRange === 'year') {
    const startOfYear = new Date(now);
    startOfYear.setMonth(0, 1);
    startOfYear.setHours(0, 0, 0, 0);
    cutoffMs = startOfYear.getTime();
  }

  return items.filter((item) => {
    if (entryType !== 'all' && item.entryType !== entryType) return false;
    if (bookId !== 'all' && item.bookId !== bookId) return false;
    if (author !== 'all' && item.bookAuthor !== author) return false;
    if (shelfId !== 'all' && !item.bookShelves.includes(shelfId)) return false;
    if (listId !== 'all' && !bookMatchesVaultList(item, listId, shelves)) return false;
    if (tag !== 'all' && !item.tags.includes(tag)) return false;
    if (cutoffMs > 0 && item.updatedAt < cutoffMs) return false;
    if (color !== 'all') {
      if (item.entryType !== 'quote' || item.color !== color) return false;
    }
    if (q) {
      const hay = [
        item.title,
        item.text,
        item.reflection || '',
        item.bookTitle,
        item.bookAuthor,
        item.chapter || '',
        item.page !== undefined ? String(item.page) : '',
        item.tags.map((t) => `#${t}`).join(' '),
      ]
        .join('\n')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
