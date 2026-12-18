import React, { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Edit3,
  Eye,
  FileText,
  Hash,
  LayoutTemplate,
  Link as LinkIcon,
  Pin,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Book, BookNote } from '../../types/book';
import {
  computeBookBacklinks,
  countMarkdownWords,
  deriveNoteTitle,
  generateNoteUuid,
  getAllNoteTags,
  getLiveBookNotes,
  getNoteTemplate,
  migrateBookLegacyNotes,
  NOTE_TEMPLATES,
  noteMatchesSearch,
  NoteTemplateId,
  sanitizeMarkdownExcerpt,
} from '../../utils/bookNotes';
import { AI_SERVER_REQUIRED_MESSAGE, apiHeaders, apiUrl, isAiServerUnavailable } from '../../utils/apiBase';
import type { ShowToastFn } from '../UpdateProgressSheet';
import { VirtualizedCollection, getSingleColListLayout } from '../VirtualizedCollection';

const MarkdownNoteEditor = lazy(() =>
  import('./MarkdownNoteEditor').then((m) => ({ default: m.MarkdownNoteEditor }))
);

const MarkdownPreview = lazy(() =>
  import('./MarkdownPreview').then((m) => ({ default: m.MarkdownPreview }))
);

const ExchangeModal = lazy(() =>
  import('../ExchangeModal').then((m) => ({ default: m.ExchangeModal }))
);

export interface NotesTabPanelProps {
  book: Book;
  allBooks?: readonly Book[];
  initialNoteId?: string | null;
  onUpdateBook: (updated: Book) => void;
  onSelectBook?: (book: Book, options?: { initialTab?: 'track' | 'notes' | 'quotes' | 'about'; initialNoteId?: string }) => void;
  showToast: ShowToastFn;
}

interface BookNoteRowCardProps {
  note: BookNote;
  onOpenNote: (noteId: string, mode: 'write' | 'preview') => void;
  onTogglePin: (noteId: string) => void;
  onExportNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
  onSelectTag: (tag: string) => void;
}

const BookNoteRowCard: React.FC<BookNoteRowCardProps> = memo(({
  note,
  onOpenNote,
  onTogglePin,
  onExportNote,
  onDeleteNote,
  onSelectTag,
}) => {
  const title = deriveNoteTitle(note);
  const excerpt = sanitizeMarkdownExcerpt(note.text || '', 210);
  const words = countMarkdownWords(note.text || '');
  const tags = getAllNoteTags(note);
  const updatedMs =
    typeof note.updatedAt === 'number'
      ? note.updatedAt
      : typeof note.updatedAt === 'string'
        ? Date.parse(note.updatedAt) || note.createdAt
        : note.createdAt;

  return (
    <article className="m3-list-item-enter rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 p-3.5 sm:p-4 space-y-2 transition-colors">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenNote(note.id, 'preview')}
          className="min-w-0 flex-1 text-left cursor-pointer group"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {note.pinned && (
              <Pin className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" aria-label="Pinned" />
            )}
            <h3 className="font-serif-title font-bold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] truncate">
              {title}
            </h3>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[var(--text3)] tabular-nums mt-0.5">
            {note.chapter && <span>{note.chapter}</span>}
            {note.chapter && note.page !== undefined && <span aria-hidden="true">·</span>}
            {note.page !== undefined && String(note.page).trim() !== '' && (
              <span className="font-mono">p. {note.page}</span>
            )}
            {(note.chapter || (note.page !== undefined && String(note.page).trim() !== '')) && (
              <span aria-hidden="true">·</span>
            )}
            <span className="font-mono">{words} {words === 1 ? 'word' : 'words'}</span>
            <span aria-hidden="true">·</span>
            <span>{new Date(updatedMs || Date.now()).toLocaleDateString()}</span>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onTogglePin(note.id)}
            title={note.pinned ? 'Unpin note' : 'Pin note'}
            aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
              note.pinned
                ? 'bg-[var(--amber)]/15 text-[var(--amber)]'
                : 'text-[var(--text3)] hover:bg-[var(--surface2)] hover:text-[var(--text)]'
            }`}
          >
            <Pin className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenNote(note.id, 'preview')}
            title="Read Markdown preview"
            aria-label="Preview note"
            className="w-8 h-8 rounded-lg text-[var(--text3)] hover:bg-[var(--surface2)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenNote(note.id, 'write')}
            title="Edit note"
            aria-label="Edit note"
            className="w-8 h-8 rounded-lg text-[var(--text3)] hover:bg-[var(--surface2)] hover:text-[var(--amber)] flex items-center justify-center cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onExportNote(note.id)}
            title="Export or share note"
            aria-label="Export or share note"
            className="w-8 h-8 rounded-lg text-[var(--text3)] hover:bg-[var(--surface2)] hover:text-[var(--amber)] flex items-center justify-center cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteNote(note.id)}
            title="Delete note"
            aria-label="Delete note"
            className="w-8 h-8 rounded-lg text-[var(--text3)] hover:bg-red-500/10 hover:text-red-400 flex items-center justify-center cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {excerpt ? (
        <p
          onClick={() => onOpenNote(note.id, 'preview')}
          className="text-xs text-[var(--text2)] leading-relaxed line-clamp-3 cursor-pointer"
        >
          {excerpt}
        </p>
      ) : (
        <p
          onClick={() => onOpenNote(note.id, 'write')}
          className="text-xs italic text-[var(--text3)] cursor-pointer"
        >
          Empty note — tap to write
        </p>
      )}

      {tags.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[11px]">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onSelectTag(tag)}
              className="text-[var(--amber)] hover:underline font-medium cursor-pointer"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}
    </article>
  );
});

BookNoteRowCard.displayName = 'BookNoteRowCard';

export const NotesTabPanel: React.FC<NotesTabPanelProps> = memo(({
  book,
  allBooks = [],
  initialNoteId = null,
  onUpdateBook,
  onSelectBook,
  showToast,
}) => {
  const [activeNoteId, setActiveNoteId] = useState<string | null>(initialNoteId);
  const [editorInitialMode, setEditorInitialMode] = useState<'write' | 'preview'>('write');
  const [isTemplatePickerOpen, setIsTemplatePickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [isDraftingNotesAi, setIsDraftingNotesAi] = useState(false);
  const [exportNoteId, setExportNoteId] = useState<string | null>(null);
  const scrollListRef = useRef<HTMLDivElement | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const bookRef = useRef(book);
  bookRef.current = book;

  // Ensure unmigrated Book.notes appears seamlessly without touching Book.notes
  const normalizedBook = useMemo(() => migrateBookLegacyNotes(book).book, [book]);
  const liveNotes = useMemo(
    () => getLiveBookNotes(normalizedBook.noteItems),
    [normalizedBook.noteItems]
  );

  useEffect(() => {
    setIsTemplatePickerOpen(false);
    setSearchQuery('');
    setSelectedTag('all');
    if (initialNoteId) {
      setActiveNoteId(initialNoteId);
      setEditorInitialMode('preview');
    } else {
      setActiveNoteId(null);
    }
  }, [book.id, initialNoteId]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const allBookTags = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of liveNotes) {
      for (const tag of getAllNoteTags(n)) {
        map.set(tag, (map.get(tag) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [liveNotes]);

  const filteredNotes = useMemo(() => {
    return liveNotes.filter((n) => {
      if (selectedTag !== 'all' && !getAllNoteTags(n).includes(selectedTag)) return false;
      if (searchQuery && !noteMatchesSearch(n, searchQuery)) return false;
      return true;
    });
  }, [liveNotes, selectedTag, searchQuery]);

  const activeNote = useMemo(
    () => (activeNoteId ? liveNotes.find((n) => n.id === activeNoteId) || null : null),
    [activeNoteId, liveNotes]
  );

  const totalWords = useMemo(
    () => liveNotes.reduce((sum, n) => sum + countMarkdownWords(n.text || ''), 0),
    [liveNotes]
  );

  const effectiveAllBooks = useMemo(
    () => (allBooks.length > 0 ? allBooks : [book]),
    [allBooks, book]
  );

  const backlinks = useMemo(
    () => computeBookBacklinks(book, effectiveAllBooks),
    [book, effectiveAllBooks]
  );

  const handleCommitNote = useCallback(
    (updatedNote: BookNote) => {
      const current = migrateBookLegacyNotes(bookRef.current).book;
      const existing = Array.isArray(current.noteItems) ? current.noteItems : [];
      const idx = existing.findIndex((n) => n.id === updatedNote.id);
      const nextItems =
        idx >= 0
          ? existing.map((n, i) => (i === idx ? updatedNote : n))
          : [updatedNote, ...existing];
      onUpdateBook({
        ...current,
        noteItems: nextItems,
        updatedAt: Date.now(),
      });
    },
    [onUpdateBook]
  );

  const handleCreateNoteFromTemplate = useCallback(
    (templateId: NoteTemplateId) => {
      const tpl = getNoteTemplate(templateId);
      const now = Date.now();
      const newNote: BookNote = {
        id: generateNoteUuid(),
        title: tpl ? tpl.defaultTitle : 'New Note',
        text: tpl ? tpl.body : '',
        templateId: tpl ? tpl.id : 'blank',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgedAt: null,
      };
      const current = migrateBookLegacyNotes(bookRef.current).book;
      const existing = Array.isArray(current.noteItems) ? current.noteItems : [];
      onUpdateBook({
        ...current,
        noteItems: [newNote, ...existing],
        updatedAt: now,
      });
      setIsTemplatePickerOpen(false);
      setEditorInitialMode('write');
      setActiveNoteId(newNote.id);
    },
    [onUpdateBook]
  );

  const handleTogglePin = useCallback(
    (noteId: string) => {
      const now = Date.now();
      const current = migrateBookLegacyNotes(bookRef.current).book;
      const nextItems = (current.noteItems || []).map((n) =>
        n.id === noteId ? { ...n, pinned: !n.pinned, updatedAt: now } : n
      );
      onUpdateBook({ ...current, noteItems: nextItems, updatedAt: now });
    },
    [onUpdateBook]
  );

  const handleDeleteNote = useCallback(
    (noteId: string) => {
      const now = Date.now();
      const current = migrateBookLegacyNotes(bookRef.current).book;
      const target = (current.noteItems || []).find((n) => n.id === noteId);
      if (!target) return;

      const nextItems = (current.noteItems || []).map((n) =>
        n.id === noteId ? { ...n, deletedAt: now, updatedAt: now } : n
      );
      if (activeNoteId === noteId) {
        setActiveNoteId(null);
      }
      onUpdateBook({ ...current, noteItems: nextItems, updatedAt: now });

      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      showToast('Note deleted', {
        durationMs: 6000,
        actionLabel: 'Undo',
        onAction: () => {
          const restoreNow = Date.now();
          const latest = migrateBookLegacyNotes(bookRef.current).book;
          onUpdateBook({
            ...latest,
            noteItems: (latest.noteItems || []).map((n) =>
              n.id === noteId ? { ...n, deletedAt: null, updatedAt: restoreNow } : n
            ),
            updatedAt: restoreNow,
          });
          showToast('Note restored');
        },
      });
    },
    [activeNoteId, onUpdateBook, showToast]
  );

  const handleOpenNote = useCallback((noteId: string, mode: 'write' | 'preview') => {
    setEditorInitialMode(mode);
    setActiveNoteId(noteId);
  }, []);

  const handleDraftNotesWithAi = async () => {
    if (isDraftingNotesAi) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsDraftingNotesAi(true);
    showToast('Drafting structured summary note...');
    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          actionType: 'Comprehensive Summary, Core Themes & Actionable Takeaways',
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: liveNotes.map((n) => n.text).join('\n\n').slice(0, 3000),
        }),
      });
      if (!res.ok) throw new Error('Draft failed');
      const data = await res.json();
      if (data.text) {
        const now = Date.now();
        const aiNote: BookNote = {
          id: generateNoteUuid(),
          title: 'Book Summary & Takeaways',
          text: String(data.text).trim(),
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          purgedAt: null,
        };
        const current = migrateBookLegacyNotes(bookRef.current).book;
        onUpdateBook({
          ...current,
          noteItems: [aiNote, ...(current.noteItems || [])],
          updatedAt: now,
        });
        setEditorInitialMode('preview');
        setActiveNoteId(aiNote.id);
        showToast('AI summary saved as a Markdown note');
      }
    } catch {
      handleCreateNoteFromTemplate('one-page-summary');
      showToast('Opened 1-page summary template');
    } finally {
      setIsDraftingNotesAi(false);
    }
  };

  const handleUnresolvedWikiLink = useCallback(
    (targetTitle: string) => {
      showToast(`"${targetTitle}" is not in your library yet`);
    },
    [showToast]
  );

  const handleOpenWikiBook = useCallback(
    (linkedBook: Book) => {
      if (onSelectBook) {
        onSelectBook(linkedBook, { initialTab: 'notes' });
      } else {
        showToast(`Linked book: ${linkedBook.title}`);
      }
    },
    [onSelectBook, showToast]
  );

  const aiUnavailable = isAiServerUnavailable();
  const singleColLayout = useMemo(() => getSingleColListLayout(10), []);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[var(--amber)] shrink-0" />
            <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
              Markdown Reading Notes
            </h2>
          </div>
          <p className="text-xs text-[var(--text3)] tabular-nums">
            {liveNotes.length > 0 ? (
              <>
                {liveNotes.length} {liveNotes.length === 1 ? 'note' : 'notes'}
                <span aria-hidden="true"> · </span>
                <span className="font-mono">{totalWords.toLocaleString()} words</span>
                {backlinks.length > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{backlinks.length} {backlinks.length === 1 ? 'backlink' : 'backlinks'}</span>
                  </>
                )}
              </>
            ) : (
              'Structured markdown notes, #tags, checklists, templates & [[book links]]'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!aiUnavailable && (
            <button
              type="button"
              onClick={handleDraftNotesWithAi}
              disabled={isDraftingNotesAi}
              className="stitch-chip px-3 py-1.5 text-xs font-semibold text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isDraftingNotesAi ? 'animate-spin' : ''}`} />
              <span>{isDraftingNotesAi ? 'Drafting…' : 'Draft Summary'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsTemplatePickerOpen((v) => !v)}
            className="stitch-btn-primary px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isTemplatePickerOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{isTemplatePickerOpen ? 'Cancel' : 'New Note'}</span>
          </button>
        </div>
      </div>

      {/* Template Picker Drawer */}
      {isTemplatePickerOpen && (
        <section
          aria-label="Reading note templates"
          className="rounded-2xl bg-[var(--surface)] border border-[var(--amber)]/40 p-3.5 sm:p-4 space-y-3 m3-animate-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--amber)]">
              <LayoutTemplate className="w-3.5 h-3.5" />
              <span>Choose a reading note template</span>
            </div>
            <button
              type="button"
              onClick={() => handleCreateNoteFromTemplate('blank')}
              className="text-xs font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer"
            >
              Start blank →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => handleCreateNoteFromTemplate('blank')}
              className="text-left p-2.5 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)]/50 cursor-pointer transition-colors"
            >
              <div className="text-xs font-bold text-[var(--text)]">Blank note</div>
              <div className="text-[11px] text-[var(--text3)] mt-0.5 line-clamp-2">
                Freeform markdown note with headings, checklists &amp; links
              </div>
            </button>
            {NOTE_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleCreateNoteFromTemplate(tpl.id)}
                className="text-left p-2.5 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)]/50 cursor-pointer transition-colors"
              >
                <div className="text-xs font-bold text-[var(--text)]">{tpl.label}</div>
                <div className="text-[11px] text-[var(--text3)] mt-0.5 line-clamp-2">
                  {tpl.description}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Active Note Editor / Reader (lazy-loaded) */}
      {activeNote && (
        <Suspense
          fallback={
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 text-xs text-[var(--text3)]">
              Loading Markdown editor…
            </div>
          }
        >
          <MarkdownNoteEditor
            book={book}
            note={activeNote}
            allBooks={effectiveAllBooks}
            initialMode={editorInitialMode}
            onCommitNote={handleCommitNote}
            onDeleteNote={handleDeleteNote}
            onOpenWikiBook={handleOpenWikiBook}
            onUnresolvedWikiLink={handleUnresolvedWikiLink}
            onSelectTag={(tag) => {
              setSelectedTag(tag);
              setActiveNoteId(null);
            }}
            onClose={() => setActiveNoteId(null)}
            showToast={showToast}
          />
        </Suspense>
      )}

      {/* Search + Tag Filters inside Book */}
      {(liveNotes.length > 1 || searchQuery || selectedTag !== 'all') && (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes, #tags, chapters, or pages..."
              className="w-full h-9 pl-8 pr-8 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear note search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {allBookTags.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedTag('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedTag === 'all'
                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                    : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
                }`}
              >
                All notes
              </button>
              {allBookTags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag((prev) => (prev === tag ? 'all' : tag))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedTag === tag
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                      : 'bg-[var(--surface2)] text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Hash className="w-3 h-3" />
                  <span>{tag}</span>
                  <span className="opacity-70 font-mono">{count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Virtualized Note List */}
      <div ref={scrollListRef}>
        {liveNotes.length === 0 ? (
          <div className="py-8 px-4 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-center space-y-3">
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-bold text-[var(--text)]">
                No Markdown notes yet for “{book.title}”
              </h3>
              <p className="text-xs text-[var(--text3)] leading-relaxed">
                Create structured notes with reading templates, checklists, tables, #tags, and [[book links]].
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleCreateNoteFromTemplate('blank')}
                className="stitch-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                + Write Blank Note
              </button>
              <button
                type="button"
                onClick={() => setIsTemplatePickerOpen(true)}
                className="px-4 py-2 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] text-xs font-semibold text-[var(--text)] cursor-pointer"
              >
                Browse 7 Templates
              </button>
            </div>
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text3)]">
            No notes match the active search or #tag filter.
          </div>
        ) : (
          <VirtualizedCollection
            items={filteredNotes}
            scrollElementRef={scrollListRef}
            mode="list"
            estimateRowHeight={128}
            getLayout={singleColLayout}
            unvirtualizedClassName="space-y-2.5"
            getItemKey={(item) => item.id}
            renderItem={(item) => (
              <BookNoteRowCard
                note={item}
                onOpenNote={handleOpenNote}
                onTogglePin={handleTogglePin}
                onExportNote={(id) => setExportNoteId(id)}
                onDeleteNote={handleDeleteNote}
                onSelectTag={(tag) => setSelectedTag(tag)}
              />
            )}
          />
        )}
      </div>

      {/* Rendered Markdown Quick View when 1 note is selected? No — activeNoteEditor already handles Preview mode cleanly */}
      {!activeNote && liveNotes.length === 1 && liveNotes[0].text.trim().length > 0 && (
        <div className="rounded-2xl bg-[var(--surface)]/65 border border-[var(--border)] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text3)]">
            <span className="font-semibold text-[var(--text2)]">Quick Reader View</span>
            <button
              type="button"
              onClick={() => handleOpenNote(liveNotes[0].id, 'write')}
              className="text-[var(--amber)] font-semibold hover:underline cursor-pointer"
            >
              Edit in Markdown
            </button>
          </div>
          <Suspense fallback={<p className="text-xs text-[var(--text3)]">Rendering preview…</p>}>
            <MarkdownPreview
              markdown={liveNotes[0].text}
              allBooks={effectiveAllBooks}
              onOpenWikiBook={handleOpenWikiBook}
              onUnresolvedWikiLink={handleUnresolvedWikiLink}
              onSelectTag={(tag) => setSelectedTag(tag)}
            />
          </Suspense>
        </div>
      )}

      {/* Linked From (Backlinks across library) */}
      <section aria-label="Linked from" className="pt-2 space-y-2.5 border-t border-[var(--border)]">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text2)]">
          <LinkIcon className="w-3.5 h-3.5 text-[var(--amber)]" />
          <span>Linked from</span>
          <span className="font-mono text-[var(--text3)] tabular-nums">({backlinks.length})</span>
        </div>

        {backlinks.length === 0 ? (
          <p className="text-xs text-[var(--text3)]">
            No other books link to [[{book.title}]] yet.
          </p>
        ) : (
          <div className="space-y-2">
            {backlinks.map((bl) => {
              const sourceBook = effectiveAllBooks.find((b) => b.id === bl.sourceBookId);
              return (
                <button
                  key={`${bl.sourceBookId}:${bl.noteId}`}
                  type="button"
                  onClick={() => {
                    if (sourceBook && onSelectBook) {
                      onSelectBook(sourceBook, { initialTab: 'notes', initialNoteId: bl.noteId });
                    }
                  }}
                  className="w-full text-left p-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/50 transition-colors cursor-pointer space-y-1 group"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <BookOpen className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                      <span className="text-xs font-bold text-[var(--text)] group-hover:text-[var(--amber)] truncate">
                        {bl.sourceBookTitle}
                      </span>
                      <span className="text-[11px] text-[var(--text3)] truncate">
                        · {bl.noteTitle}
                      </span>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text3)] group-hover:text-[var(--amber)] shrink-0" />
                  </div>
                  {bl.snippet && (
                    <p className="text-xs text-[var(--text2)] line-clamp-2">{bl.snippet}</p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {exportNoteId && (
        <Suspense fallback={null}>
          <ExchangeModal
            isOpen={Boolean(exportNoteId)}
            onClose={() => setExportNoteId(null)}
            title="Export & Share Note"
            books={effectiveAllBooks}
            scope={{ kind: 'note', bookId: book.id, noteId: exportNoteId }}
            allowImport={false}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
});

NotesTabPanel.displayName = 'NotesTabPanel';
