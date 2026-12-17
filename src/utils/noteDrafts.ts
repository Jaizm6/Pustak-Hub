const NOTE_DRAFTS_STORAGE_KEY = 'pustak_note_drafts_v1';
const MAX_STORED_DRAFTS = 25;

export interface NoteDraftRecord {
  text: string;
  updatedAt: number;
}

type DraftMap = Record<string, NoteDraftRecord>;

function readDraftMap(): DraftMap {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(NOTE_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as DraftMap;
  } catch {
    return {};
  }
}

function writeDraftMap(map: DraftMap): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length === 0) {
      localStorage.removeItem(NOTE_DRAFTS_STORAGE_KEY);
      return;
    }
    if (entries.length > MAX_STORED_DRAFTS) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      map = Object.fromEntries(entries.slice(0, MAX_STORED_DRAFTS));
    }
    localStorage.setItem(NOTE_DRAFTS_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export function saveNoteDraft(bookId: string, text: string, updatedAt = Date.now()): void {
  if (!bookId) return;
  if (!text.trim()) {
    clearNoteDraft(bookId);
    return;
  }
  const map = readDraftMap();
  map[bookId] = { text, updatedAt };
  writeDraftMap(map);
}

export function loadNoteDraft(bookId: string): NoteDraftRecord | null {
  if (!bookId) return null;
  const map = readDraftMap();
  const entry = map[bookId];
  if (!entry || typeof entry.text !== 'string' || typeof entry.updatedAt !== 'number') {
    return null;
  }
  return entry;
}

export function clearNoteDraft(bookId: string): void {
  if (!bookId) return;
  const map = readDraftMap();
  if (!(bookId in map)) return;
  delete map[bookId];
  writeDraftMap(map);
}

export function getRecoverableNoteDraft(
  bookId: string,
  savedNotes?: string | null
): NoteDraftRecord | null {
  const draft = loadNoteDraft(bookId);
  if (!draft) return null;
  if (!draft.text.trim()) return null;
  if (draft.text.trim() === (savedNotes || '').trim()) return null;
  return draft;
}

export interface BookNoteItemDraftRecord {
  title: string;
  text: string;
  chapter?: string;
  page?: string;
  pinned?: boolean;
  updatedAt: number;
}

function noteItemDraftKey(bookId: string, noteId: string): string {
  return `${bookId}::note::${noteId}`;
}

export function saveBookNoteItemDraft(
  bookId: string,
  noteId: string,
  payload: Omit<BookNoteItemDraftRecord, 'updatedAt'>,
  updatedAt = Date.now()
): void {
  if (!bookId || !noteId) return;
  const key = noteItemDraftKey(bookId, noteId);
  if (!payload.text.trim() && !payload.title.trim()) {
    clearNoteDraft(key);
    return;
  }
  const serialized = JSON.stringify({
    title: payload.title,
    text: payload.text,
    chapter: payload.chapter || '',
    page: payload.page || '',
    pinned: Boolean(payload.pinned),
  });
  const map = readDraftMap();
  map[key] = { text: serialized, updatedAt };
  writeDraftMap(map);
}

export function loadBookNoteItemDraft(
  bookId: string,
  noteId: string
): BookNoteItemDraftRecord | null {
  if (!bookId || !noteId) return null;
  const entry = loadNoteDraft(noteItemDraftKey(bookId, noteId));
  if (!entry) return null;
  try {
    const parsed = JSON.parse(entry.text) as Partial<BookNoteItemDraftRecord>;
    if (!parsed || typeof parsed.text !== 'string') return null;
    return {
      title: typeof parsed.title === 'string' ? parsed.title : '',
      text: parsed.text,
      chapter: typeof parsed.chapter === 'string' ? parsed.chapter : '',
      page: typeof parsed.page === 'string' ? parsed.page : '',
      pinned: Boolean(parsed.pinned),
      updatedAt: entry.updatedAt,
    };
  } catch {
    return null;
  }
}

export function clearBookNoteItemDraft(bookId: string, noteId: string): void {
  if (!bookId || !noteId) return;
  clearNoteDraft(noteItemDraftKey(bookId, noteId));
}

export function getRecoverableBookNoteItemDraft(
  bookId: string,
  noteId: string,
  saved?: { title?: string; text?: string; chapter?: string; page?: string | number; pinned?: boolean } | null
): BookNoteItemDraftRecord | null {
  const draft = loadBookNoteItemDraft(bookId, noteId);
  if (!draft) return null;
  if (!draft.text.trim() && !draft.title.trim()) return null;
  const sameText = draft.text.trim() === (saved?.text || '').trim();
  const sameTitle = draft.title.trim() === (saved?.title || '').trim();
  const sameChapter = (draft.chapter || '').trim() === (saved?.chapter || '').trim();
  const samePage = (draft.page || '').trim() === String(saved?.page ?? '').trim();
  if (sameText && sameTitle && sameChapter && samePage) return null;
  return draft;
}
