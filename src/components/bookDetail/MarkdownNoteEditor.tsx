import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  BookOpen,
  Check,
  CheckSquare,
  Code,
  Columns,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  Minus,
  PenLine,
  Pin,
  Quote,
  Redo2,
  Save,
  Table,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Book, BookNote } from '../../types/book';
import {
  countMarkdownWords,
  extractNoteTags,
  extractWikiLinks,
  MAX_NOTE_TITLE_LENGTH,
} from '../../utils/bookNotes';
import {
  clearBookNoteItemDraft,
  getRecoverableBookNoteItemDraft,
  saveBookNoteItemDraft,
} from '../../utils/noteDrafts';
import { logger } from '../../utils/logger';
import type { ShowToastFn } from '../UpdateProgressSheet';
import { MarkdownPreview } from './MarkdownPreview';

const AUTOSAVE_DELAY_MS = 800;
const DRAFT_SAVE_DELAY_MS = 250;
const MAX_UNDO_STEPS = 80;

interface HistorySnapshot {
  text: string;
  selStart: number;
  selEnd: number;
}

export interface MarkdownNoteEditorProps {
  book: Book;
  note: BookNote;
  allBooks?: readonly Book[];
  initialMode?: 'write' | 'preview' | 'split';
  onCommitNote: (updatedNote: BookNote) => void;
  onDeleteNote: (noteId: string) => void;
  onOpenWikiBook?: (book: Book, targetTitle: string) => void;
  onUnresolvedWikiLink?: (targetTitle: string) => void;
  onSelectTag?: (tag: string) => void;
  onClose?: () => void;
  showToast: ShowToastFn;
}

export const MarkdownNoteEditor: React.FC<MarkdownNoteEditorProps> = memo(({
  book,
  note,
  allBooks = [],
  initialMode = 'write',
  onCommitNote,
  onDeleteNote,
  onOpenWikiBook,
  onUnresolvedWikiLink,
  onSelectTag,
  onClose,
  showToast,
}) => {
  const [title, setTitle] = useState(note.title || '');
  const [text, setText] = useState(note.text || '');
  const [chapter, setChapter] = useState(note.chapter || '');
  const [page, setPage] = useState(note.page !== undefined && note.page !== null ? String(note.page) : '');
  const [pinned, setPinned] = useState(Boolean(note.pinned));
  const [viewMode, setViewMode] = useState<'write' | 'preview' | 'split'>(initialMode);
  const [isExpanded, setIsExpanded] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [recoveredDraftAt, setRecoveredDraftAt] = useState<number | null>(null);
  const [isWikiPickerOpen, setIsWikiPickerOpen] = useState(false);
  const [wikiSearch, setWikiSearch] = useState('');
  const [inlineWikiMatch, setInlineWikiMatch] = useState<{
    startIdx: number;
    query: string;
  } | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const historyDebounceRef = useRef<number | null>(null);
  const isDeletingRef = useRef(false);

  const historyRef = useRef<HistorySnapshot[]>([{ text: note.text || '', selStart: 0, selEnd: 0 }]);
  const historyIdxRef = useRef<number>(0);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  // Latest values ref for safe timer/unmount flushes without stale closures
  const latestRef = useRef({
    bookId: book.id,
    note,
    title,
    text,
    chapter,
    page,
    pinned,
    dirty: false,
  });
  latestRef.current.bookId = book.id;
  latestRef.current.note = note;
  latestRef.current.title = title;
  latestRef.current.text = text;
  latestRef.current.chapter = chapter;
  latestRef.current.page = page;
  latestRef.current.pinned = pinned;

  const onCommitNoteRef = useRef(onCommitNote);
  onCommitNoteRef.current = onCommitNote;

  const syncHistoryFlags = useCallback(() => {
    setHistoryMeta({
      canUndo: historyIdxRef.current > 0,
      canRedo: historyIdxRef.current < historyRef.current.length - 1,
    });
  }, []);

  const pushHistorySnapshot = useCallback(
    (snap: HistorySnapshot) => {
      const current = historyRef.current[historyIdxRef.current];
      if (current && current.text === snap.text) return;
      const sliced = historyRef.current.slice(0, historyIdxRef.current + 1);
      sliced.push(snap);
      if (sliced.length > MAX_UNDO_STEPS) {
        sliced.shift();
      }
      historyRef.current = sliced;
      historyIdxRef.current = sliced.length - 1;
      syncHistoryFlags();
    },
    [syncHistoryFlags]
  );

  // Sync state & check draft recovery when switching notes
  useEffect(() => {
    isDeletingRef.current = false;
    setIsConfirmingDelete(false);
    setIsWikiPickerOpen(false);
    setInlineWikiMatch(null);

    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (draftTimerRef.current !== null) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }

    const recovered = getRecoverableBookNoteItemDraft(book.id, note.id, note);
    if (recovered) {
      setTitle(recovered.title);
      setText(recovered.text);
      setChapter(recovered.chapter || '');
      setPage(recovered.page || '');
      setPinned(Boolean(recovered.pinned));
      setRecoveredDraftAt(recovered.updatedAt);
      setSaveState('dirty');
      latestRef.current.dirty = true;
      historyRef.current = [{ text: recovered.text, selStart: 0, selEnd: 0 }];
      historyIdxRef.current = 0;
      syncHistoryFlags();
      logger.info('ui', 'NOTE_DRAFT_RECOVERED', 'Recovered unsaved markdown note draft', {
        bookId: book.id,
        chars: recovered.text.length,
      });
    } else {
      setTitle(note.title || '');
      setText(note.text || '');
      setChapter(note.chapter || '');
      setPage(note.page !== undefined && note.page !== null ? String(note.page) : '');
      setPinned(Boolean(note.pinned));
      setRecoveredDraftAt(null);
      setSaveState('saved');
      latestRef.current.dirty = false;
      historyRef.current = [{ text: note.text || '', selStart: 0, selEnd: 0 }];
      historyIdxRef.current = 0;
      syncHistoryFlags();
    }
    setViewMode(initialMode);
  }, [book.id, note.id, initialMode, syncHistoryFlags]);

  const buildUpdatedNote = useCallback((): BookNote => {
    const cur = latestRef.current;
    const now = Date.now();
    const cleanTitle = cur.title.trim().slice(0, MAX_NOTE_TITLE_LENGTH) || undefined;
    const cleanChapter = cur.chapter.trim() || undefined;
    const cleanPage = cur.page.trim() || undefined;
    const extractedTags = extractNoteTags(cur.text);

    return {
      ...cur.note,
      title: cleanTitle,
      text: cur.text,
      chapter: cleanChapter,
      page: cleanPage,
      pinned: cur.pinned,
      tags: extractedTags.length > 0 ? extractedTags : undefined,
      updatedAt: now,
      deletedAt: null,
      purgedAt: null,
    };
  }, []);

  const flushCommitNow = useCallback(
    (showSavedToast = false) => {
      if (isDeletingRef.current) return;
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      const nextNote = buildUpdatedNote();
      latestRef.current.dirty = false;
      setSaveState('saving');
      onCommitNoteRef.current(nextNote);
      clearBookNoteItemDraft(latestRef.current.bookId, latestRef.current.note.id);
      setRecoveredDraftAt(null);
      setSaveState('saved');
      if (showSavedToast) {
        showToast('Markdown note saved');
      }
    },
    [buildUpdatedNote, showToast]
  );

  // Flush pending dirty changes cleanly on unmount
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
      if (historyDebounceRef.current !== null) {
        window.clearTimeout(historyDebounceRef.current);
        historyDebounceRef.current = null;
      }
      if (latestRef.current.dirty && !isDeletingRef.current) {
        const nextNote = buildUpdatedNote();
        onCommitNoteRef.current(nextNote);
        clearBookNoteItemDraft(latestRef.current.bookId, latestRef.current.note.id);
      }
    };
  }, [buildUpdatedNote]);

  const scheduleDraftAndAutosave = useCallback(
    (nextFields: {
      title?: string;
      text?: string;
      chapter?: string;
      page?: string;
      pinned?: boolean;
    }) => {
      latestRef.current.dirty = true;
      setSaveState('dirty');

      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
      }
      draftTimerRef.current = window.setTimeout(() => {
        const cur = latestRef.current;
        saveBookNoteItemDraft(cur.bookId, cur.note.id, {
          title: nextFields.title ?? cur.title,
          text: nextFields.text ?? cur.text,
          chapter: nextFields.chapter ?? cur.chapter,
          page: nextFields.page ?? cur.page,
          pinned: nextFields.pinned ?? cur.pinned,
        });
      }, DRAFT_SAVE_DELAY_MS);

      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null;
        flushCommitNow(false);
      }, AUTOSAVE_DELAY_MS);
    },
    [flushCommitNow]
  );

  const detectInlineWikiTrigger = useCallback((value: string, cursorPos: number) => {
    const before = value.slice(0, cursorPos);
    const openIdx = before.lastIndexOf('[[');
    if (openIdx < 0) {
      setInlineWikiMatch(null);
      return;
    }
    const between = before.slice(openIdx + 2);
    if (between.includes(']]') || between.includes('\n')) {
      setInlineWikiMatch(null);
      return;
    }
    setInlineWikiMatch({ startIdx: openIdx, query: between });
  }, []);

  const updateTextWithEdit = useCallback(
    (
      nextText: string,
      selStart?: number,
      selEnd?: number,
      recordImmediateHistory = false
    ) => {
      setText(nextText);
      latestRef.current.text = nextText;
      scheduleDraftAndAutosave({ text: nextText });

      const sStart = selStart ?? nextText.length;
      const sEnd = selEnd ?? sStart;
      detectInlineWikiTrigger(nextText, sStart);

      if (recordImmediateHistory) {
        if (historyDebounceRef.current !== null) {
          window.clearTimeout(historyDebounceRef.current);
          historyDebounceRef.current = null;
        }
        pushHistorySnapshot({ text: nextText, selStart: sStart, selEnd: sEnd });
      } else {
        if (historyDebounceRef.current !== null) {
          window.clearTimeout(historyDebounceRef.current);
        }
        historyDebounceRef.current = window.setTimeout(() => {
          pushHistorySnapshot({ text: nextText, selStart: sStart, selEnd: sEnd });
        }, 450);
      }
    },
    [detectInlineWikiTrigger, pushHistorySnapshot, scheduleDraftAndAutosave]
  );

  const applySelectionRestore = useCallback((start: number, end: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    const snap = historyRef.current[historyIdxRef.current];
    syncHistoryFlags();
    setText(snap.text);
    latestRef.current.text = snap.text;
    scheduleDraftAndAutosave({ text: snap.text });
    applySelectionRestore(snap.selStart, snap.selEnd);
  }, [applySelectionRestore, scheduleDraftAndAutosave, syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    const snap = historyRef.current[historyIdxRef.current];
    syncHistoryFlags();
    setText(snap.text);
    latestRef.current.text = snap.text;
    scheduleDraftAndAutosave({ text: snap.text });
    applySelectionRestore(snap.selStart, snap.selEnd);
  }, [applySelectionRestore, scheduleDraftAndAutosave, syncHistoryFlags]);

  // Ensure current text snapshot is saved before toolbar transformation
  const commitCurrentToHistoryBeforeTransform = useCallback(() => {
    const el = textareaRef.current;
    pushHistorySnapshot({
      text: latestRef.current.text,
      selStart: el?.selectionStart ?? 0,
      selEnd: el?.selectionEnd ?? 0,
    });
  }, [pushHistorySnapshot]);

  const wrapSelection = useCallback(
    (prefix: string, suffix: string, placeholder: string) => {
      commitCurrentToHistoryBeforeTransform();
      const el = textareaRef.current;
      const value = latestRef.current.text;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const selected = value.slice(start, end);
      const inner = selected || placeholder;
      const next = `${value.slice(0, start)}${prefix}${inner}${suffix}${value.slice(end)}`;
      const nextSelStart = start + prefix.length;
      const nextSelEnd = nextSelStart + inner.length;
      updateTextWithEdit(next, nextSelStart, nextSelEnd, true);
      applySelectionRestore(nextSelStart, nextSelEnd);
    },
    [applySelectionRestore, commitCurrentToHistoryBeforeTransform, updateTextWithEdit]
  );

  const prefixSelectedLines = useCallback(
    (linePrefix: string, numbered = false) => {
      commitCurrentToHistoryBeforeTransform();
      const el = textareaRef.current;
      const value = latestRef.current.text;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;

      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const lineEndIdx = value.indexOf('\n', end);
      const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;

      const block = value.slice(lineStart, lineEnd);
      const lines = block.split('\n');
      const transformed = lines
        .map((line, idx) => {
          const prefix = numbered ? `${idx + 1}. ` : linePrefix;
          if (!numbered && line.startsWith(linePrefix)) {
            return line.slice(linePrefix.length);
          }
          const strippedHeading = linePrefix.startsWith('#')
            ? line.replace(/^#{1,6}\s+/, '')
            : line;
          return `${prefix}${strippedHeading}`;
        })
        .join('\n');

      const next = `${value.slice(0, lineStart)}${transformed}${value.slice(lineEnd)}`;
      const cursor = lineStart + transformed.length;
      updateTextWithEdit(next, cursor, cursor, true);
      applySelectionRestore(cursor, cursor);
    },
    [applySelectionRestore, commitCurrentToHistoryBeforeTransform, updateTextWithEdit]
  );

  const insertBlockSnippet = useCallback(
    (snippet: string) => {
      commitCurrentToHistoryBeforeTransform();
      const el = textareaRef.current;
      const value = latestRef.current.text;
      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const needLeadingBreak = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
      const inserted = `${needLeadingBreak}${snippet}`;
      const next = `${value.slice(0, start)}${inserted}${value.slice(end)}`;
      const cursor = start + inserted.length;
      updateTextWithEdit(next, cursor, cursor, true);
      applySelectionRestore(cursor, cursor);
    },
    [applySelectionRestore, commitCurrentToHistoryBeforeTransform, updateTextWithEdit]
  );

  const insertWikiLinkForBook = useCallback(
    (targetBook: Book) => {
      commitCurrentToHistoryBeforeTransform();
      const el = textareaRef.current;
      const value = latestRef.current.text;

      if (inlineWikiMatch) {
        const cursor = el ? el.selectionStart : value.length;
        const replacement = `[[${targetBook.title}]]`;
        const next = `${value.slice(0, inlineWikiMatch.startIdx)}${replacement}${value.slice(cursor)}`;
        const nextPos = inlineWikiMatch.startIdx + replacement.length;
        setInlineWikiMatch(null);
        updateTextWithEdit(next, nextPos, nextPos, true);
        applySelectionRestore(nextPos, nextPos);
        return;
      }

      const start = el ? el.selectionStart : value.length;
      const end = el ? el.selectionEnd : value.length;
      const token = `[[${targetBook.title}]]`;
      const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
      const nextPos = start + token.length;
      setIsWikiPickerOpen(false);
      setWikiSearch('');
      updateTextWithEdit(next, nextPos, nextPos, true);
      applySelectionRestore(nextPos, nextPos);
    },
    [applySelectionRestore, commitCurrentToHistoryBeforeTransform, inlineWikiMatch, updateTextWithEdit]
  );

  const wikiBookCandidates = useMemo(() => {
    const query = (inlineWikiMatch ? inlineWikiMatch.query : wikiSearch).trim().toLowerCase();
    return allBooks
      .filter((b) => !b.deletedAt && !b.purgedAt && b.id !== book.id)
      .filter((b) => {
        if (!query) return true;
        return (
          b.title.toLowerCase().includes(query) ||
          (b.author || '').toLowerCase().includes(query)
        );
      })
      .slice(0, 8);
  }, [allBooks, book.id, inlineWikiMatch, wikiSearch]);

  const wordCount = useMemo(() => countMarkdownWords(text), [text]);
  const detectedTags = useMemo(() => extractNoteTags(text), [text]);
  const detectedLinks = useMemo(() => extractWikiLinks(text), [text]);

  return (
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 sm:p-4 space-y-3">
      {/* Top Meta Bar: Title + Pin + Save/Close/Delete */}
      <div className="flex items-start sm:items-center justify-between gap-2 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            value={title}
            maxLength={MAX_NOTE_TITLE_LENGTH}
            onChange={(e) => {
              const v = e.target.value;
              setTitle(v);
              latestRef.current.title = v;
              scheduleDraftAndAutosave({ title: v });
            }}
            placeholder="Note title (optional)"
            aria-label="Note title"
            className="w-full bg-transparent text-base font-serif-title font-bold text-[var(--text)] placeholder-[var(--text3)] outline-none border-b border-transparent focus:border-[var(--amber)] pb-0.5"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const nextPinned = !pinned;
              setPinned(nextPinned);
              latestRef.current.pinned = nextPinned;
              scheduleDraftAndAutosave({ pinned: nextPinned });
            }}
            aria-pressed={pinned}
            title={pinned ? 'Unpin note' : 'Pin note to top'}
            className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
              pinned
                ? 'bg-[var(--amber)]/15 text-[var(--amber)] border border-[var(--amber)]/40'
                : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] border border-transparent'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{pinned ? 'Pinned' : 'Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => flushCommitNow(true)}
            className="min-h-[36px] px-3 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>

          {!isConfirmingDelete ? (
            <button
              type="button"
              onClick={() => setIsConfirmingDelete(true)}
              title="Delete note"
              aria-label="Delete note"
              className="min-h-[36px] min-w-[36px] rounded-xl bg-[var(--surface2)] hover:bg-red-500/15 text-[var(--text3)] hover:text-red-400 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          ) : (
            <div className="inline-flex items-center gap-1 bg-red-500/10 border border-red-500/35 rounded-xl px-2 py-1">
              <button
                type="button"
                onClick={() => {
                  isDeletingRef.current = true;
                  if (autosaveTimerRef.current !== null) {
                    window.clearTimeout(autosaveTimerRef.current);
                    autosaveTimerRef.current = null;
                  }
                  if (draftTimerRef.current !== null) {
                    window.clearTimeout(draftTimerRef.current);
                    draftTimerRef.current = null;
                  }
                  clearBookNoteItemDraft(book.id, note.id);
                  onDeleteNote(note.id);
                }}
                className="text-[11px] font-bold text-red-400 hover:underline px-1 cursor-pointer"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setIsConfirmingDelete(false)}
                className="text-[11px] text-[var(--text3)] hover:text-[var(--text)] px-1 cursor-pointer"
              >
                Keep
              </button>
            </div>
          )}

          {onClose && (
            <button
              type="button"
              onClick={() => {
                if (latestRef.current.dirty) flushCommitNow(false);
                onClose();
              }}
              aria-label="Back to notes list"
              className="min-h-[36px] min-w-[36px] rounded-xl bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Optional Chapter + Page fields + Mode Switcher */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={chapter}
            maxLength={80}
            onChange={(e) => {
              const v = e.target.value;
              setChapter(v);
              latestRef.current.chapter = v;
              scheduleDraftAndAutosave({ chapter: v });
            }}
            placeholder="Chapter (optional)"
            aria-label="Chapter"
            className="w-32 sm:w-40 h-8 px-2.5 rounded-lg bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none"
          />
          <input
            type="text"
            value={page}
            maxLength={24}
            onChange={(e) => {
              const v = e.target.value;
              setPage(v);
              latestRef.current.page = v;
              scheduleDraftAndAutosave({ page: v });
            }}
            placeholder="Page (opt.)"
            aria-label="Page number"
            className="w-24 sm:w-28 h-8 px-2.5 rounded-lg bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none tabular-nums"
          />
        </div>

        {/* Write / Split / Preview Switcher */}
        <div className="inline-flex items-center p-0.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setViewMode('write')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
              viewMode === 'write'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-2xs'
                : 'text-[var(--text3)] hover:text-[var(--text)]'
            }`}
          >
            <PenLine className="w-3 h-3" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('split')}
            className={`hidden md:inline-flex px-2.5 py-1 rounded-lg text-xs font-semibold items-center gap-1 cursor-pointer ${
              viewMode === 'split'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-2xs'
                : 'text-[var(--text3)] hover:text-[var(--text)]'
            }`}
          >
            <Columns className="w-3 h-3" />
            <span>Split</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
              viewMode === 'preview'
                ? 'bg-[var(--surface)] text-[var(--text)] shadow-2xs'
                : 'text-[var(--text3)] hover:text-[var(--text)]'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>Preview</span>
          </button>
        </div>
      </div>

      {/* Draft Recovery Banner */}
      {recoveredDraftAt !== null && (
        <div className="px-3 py-2 rounded-xl bg-[var(--amber)]/12 border border-[var(--amber)]/35 flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text)]">
            Recovered unsaved draft ({new Date(recoveredDraftAt).toLocaleTimeString()}).
          </span>
          <button
            type="button"
            onClick={() => {
              clearBookNoteItemDraft(book.id, note.id);
              setRecoveredDraftAt(null);
              setTitle(note.title || '');
              setText(note.text || '');
              setChapter(note.chapter || '');
              setPage(note.page !== undefined && note.page !== null ? String(note.page) : '');
              setPinned(Boolean(note.pinned));
              latestRef.current.dirty = false;
              setSaveState('saved');
            }}
            className="font-bold text-[var(--amber)] hover:underline cursor-pointer shrink-0"
          >
            Discard draft
          </button>
        </div>
      )}

      {/* Markdown Formatting Toolbar (visible when writing or split) */}
      {viewMode !== 'preview' && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[var(--border)]">
            <ToolbarBtn label="Undo" onClick={handleUndo} disabled={!historyMeta.canUndo}>
              <Undo2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Redo" onClick={handleRedo} disabled={!historyMeta.canRedo}>
              <Redo2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <span className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
            <ToolbarBtn label="Heading 1" onClick={() => prefixSelectedLines('# ')}>
              <Heading1 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Heading 2" onClick={() => prefixSelectedLines('## ')}>
              <Heading2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Heading 3" onClick={() => prefixSelectedLines('### ')}>
              <Heading3 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <span className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
            <ToolbarBtn label="Bold" onClick={() => wrapSelection('**', '**', 'bold text')}>
              <Bold className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Italic" onClick={() => wrapSelection('*', '*', 'italic text')}>
              <Italic className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Bullet list" onClick={() => prefixSelectedLines('- ')}>
              <List className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Numbered list" onClick={() => prefixSelectedLines('1. ', true)}>
              <ListOrdered className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Checklist" onClick={() => prefixSelectedLines('- [ ] ')}>
              <CheckSquare className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Quote" onClick={() => prefixSelectedLines('> ')}>
              <Quote className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <span className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
            <ToolbarBtn label="Link" onClick={() => wrapSelection('[', '](https://)', 'link text')}>
              <Link2 className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn
              label="Code"
              onClick={() => {
                const el = textareaRef.current;
                const sel = el ? latestRef.current.text.slice(el.selectionStart, el.selectionEnd) : '';
                if (sel.includes('\n')) {
                  wrapSelection('\n```\n', '\n```\n', 'code');
                } else {
                  wrapSelection('`', '`', 'code');
                }
              }}
            >
              <Code className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn label="Divider" onClick={() => insertBlockSnippet('---')}>
              <Minus className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <ToolbarBtn
              label="Table"
              onClick={() =>
                insertBlockSnippet('| Column 1 | Column 2 |\n| --- | --- |\n| Item | Note |')
              }
            >
              <Table className="w-3.5 h-3.5" />
            </ToolbarBtn>
            <span className="w-px h-4 bg-[var(--border)] mx-0.5 shrink-0" />
            <button
              type="button"
              onClick={() => {
                setIsWikiPickerOpen((v) => !v);
                setWikiSearch('');
              }}
              title="Link another book with [[Book title]]"
              className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap ${
                isWikiPickerOpen
                  ? 'bg-[var(--amber)]/15 text-[var(--amber)]'
                  : 'text-[var(--text2)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>[[Book]]</span>
            </button>
            <ToolbarBtn
              label={isExpanded ? 'Standard height' : 'Expand canvas'}
              onClick={() => setIsExpanded((v) => !v)}
            >
              {isExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </ToolbarBtn>
          </div>

          {/* Wikilink Picker / Inline [[ Autocomplete */}
          {(isWikiPickerOpen || inlineWikiMatch) && (
            <div className="p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--amber)]">
                  {inlineWikiMatch
                    ? `Link book matching "${inlineWikiMatch.query || '…'}"`
                    : 'Insert [[Book title]] link'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsWikiPickerOpen(false);
                    setInlineWikiMatch(null);
                  }}
                  className="text-xs text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                >
                  Close
                </button>
              </div>
              {!inlineWikiMatch && (
                <input
                  type="text"
                  value={wikiSearch}
                  onChange={(e) => setWikiSearch(e.target.value)}
                  placeholder="Type book title or author..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--text)] outline-none"
                />
              )}
              {wikiBookCandidates.length === 0 ? (
                <p className="text-[11px] text-[var(--text3)]">
                  No matching books in your library. Typing [[Title]] manually still works and shows as an unresolved link until added.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-40 overflow-y-auto">
                  {wikiBookCandidates.map((candidate) => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => insertWikiLinkForBook(candidate)}
                      className="text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--surface)] text-xs text-[var(--text)] truncate cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium">{candidate.title}</span>
                      <span className="text-[10px] text-[var(--text3)] shrink-0 truncate max-w-[110px]">
                        {candidate.author}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Editor + Live Preview Surface */}
      <div
        className={
          viewMode === 'split'
            ? 'grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch'
            : ''
        }
      >
        {viewMode !== 'preview' && (
          <textarea
            ref={textareaRef}
            rows={isExpanded ? 18 : 11}
            value={text}
            onChange={(e) =>
              updateTextWithEdit(
                e.target.value,
                e.target.selectionStart,
                e.target.selectionEnd,
                false
              )
            }
            onClick={(e) => {
              const target = e.currentTarget;
              detectInlineWikiTrigger(target.value, target.selectionStart);
            }}
            onKeyUp={(e) => {
              detectInlineWikiTrigger(e.currentTarget.value, e.currentTarget.selectionStart);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
              } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                handleRedo();
              } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                flushCommitNow(true);
              }
            }}
            placeholder="Write markdown notes... Use #tags, [[Book title]] to link books, - [ ] for checklists, or > for quotes."
            aria-label="Markdown note content"
            className="w-full bg-[var(--surface2)]/45 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3.5 text-[14.5px] leading-[1.75] text-[var(--text)] outline-none resize-y font-mono"
          />
        )}

        {(viewMode === 'preview' || viewMode === 'split') && (
          <div
            onClick={() => {
              if (viewMode === 'preview') setViewMode('write');
            }}
            className={`rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 overflow-y-auto ${
              isExpanded ? 'min-h-[380px]' : 'min-h-[240px]'
            } ${viewMode === 'preview' ? 'cursor-text' : ''}`}
          >
            <MarkdownPreview
              markdown={text}
              allBooks={allBooks}
              onOpenWikiBook={onOpenWikiBook}
              onUnresolvedWikiLink={onUnresolvedWikiLink}
              onSelectTag={onSelectTag}
            />
          </div>
        )}
      </div>

      {/* Footer Metadata: Word count · Tags · Links · Autosave status */}
      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-[11px] text-[var(--text3)]">
        <div className="flex items-center gap-2 flex-wrap tabular-nums">
          <span className="font-mono">
            {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}
          </span>
          <span aria-hidden="true">·</span>
          <span>~{Math.max(1, Math.ceil(wordCount / 200))} min read</span>
          {detectedTags.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--amber)]">
                {detectedTags.slice(0, 4).map((t) => `#${t}`).join(' ')}
                {detectedTags.length > 4 ? ` +${detectedTags.length - 4}` : ''}
              </span>
            </>
          )}
          {detectedLinks.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{detectedLinks.length} {detectedLinks.length === 1 ? 'link' : 'links'}</span>
            </>
          )}
        </div>

        <span className="inline-flex items-center gap-1 font-medium text-[var(--text3)]">
          {saveState === 'saved' && <Check className="w-3 h-3 text-emerald-400" />}
          <span>
            {saveState === 'saving'
              ? 'Saving…'
              : saveState === 'dirty'
                ? 'Autosave queued…'
                : 'Saved'}
          </span>
        </span>
      </div>
    </div>
  );
});

MarkdownNoteEditor.displayName = 'MarkdownNoteEditor';

const ToolbarBtn: React.FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ label, onClick, disabled, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={label}
    aria-label={label}
    className="min-h-[34px] min-w-[34px] rounded-lg text-[var(--text2)] hover:text-[var(--text)] hover:bg-[var(--surface2)] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center cursor-pointer shrink-0 transition-colors"
  >
    {children}
  </button>
);
