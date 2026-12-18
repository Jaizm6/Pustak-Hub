import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BookOpen,
  Check,
  FileText,
  Link2,
  Sparkles,
  X,
} from 'lucide-react';
import type { Book, Shelf, ShelfColorToken, ShelfListItem } from '../types/book';
import {
  SHELF_COLOR_OPTIONS,
  CuratedImportPreviewRow,
  ResolvedCuratedEntry,
  buildShelfItemsFromPreviewRows,
  findBestBookMatch,
  generateShelfUuid,
  getShelfColorStyle,
  matchParsedLinesToBooks,
  parseCuratedTextLines,
  validateOptionalSourceUrl,
} from '../utils/curatedLists';

const SHELF_EMOJIS = ['📚', '⭐', '💡', '🧘', '🌿', '🎯', '📖', '🏛️', '🔥', '👑', '🚀', '🧠', '💼', '🏆', '🌟'];

export interface CuratedListFromTextSavePayload {
  mode: 'create' | 'append';
  targetShelfId?: string;
  newShelf?: Shelf;
  itemsToAppend?: ShelfListItem[];
  linkedBookIds: string[];
}

interface CuratedListFromTextModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  targetShelf?: Shelf | null;
  existingEntries?: ResolvedCuratedEntry[];
  onSave: (payload: CuratedListFromTextSavePayload) => void;
}

export const CuratedListFromTextModal: React.FC<CuratedListFromTextModalProps> = ({
  isOpen,
  onClose,
  books,
  targetShelf = null,
  existingEntries = [],
  onSave,
}) => {
  const isAppendMode = Boolean(targetShelf);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [sourceNote, setSourceNote] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [icon, setIcon] = useState('📚');
  const [color, setColor] = useState<ShelfColorToken>('amber');
  const [rawText, setRawText] = useState('');
  const [rows, setRows] = useState<CuratedImportPreviewRow[]>([]);
  const [linkingRowId, setLinkingRowId] = useState<string | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const liveBooks = useMemo(
    () => books.filter((b) => b && !b.deletedAt && !b.purgedAt),
    [books]
  );

  // Reset form when opened
  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setDescription('');
    setSourceNote('');
    setSourceUrl('');
    setIcon(targetShelf?.icon || '📚');
    setColor(getShelfColorStyle(targetShelf?.color).id);
    setRawText('');
    setRows([]);
    setLinkingRowId(null);
    setBookSearch('');
    setFormError(null);
  }, [isOpen, targetShelf]);

  // Escape closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (linkingRowId) {
          setLinkingRowId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, linkingRowId, onClose]);

  const handleParseText = (nextText: string) => {
    setRawText(nextText);
    setFormError(null);
    const parsed = parseCuratedTextLines(nextText);
    const matchedRows = matchParsedLinesToBooks(parsed, liveBooks, existingEntries);
    setRows(matchedRows);
    setLinkingRowId(null);
  };

  const recomputeDuplicateFlags = (candidateRows: CuratedImportPreviewRow[]): CuratedImportPreviewRow[] => {
    const existingBookIds = new Set(
      existingEntries.map((e) => e.book?.id).filter((id): id is string => Boolean(id))
    );
    const seenBookIds = new Set<string>();
    const seenTextKeys = new Set<string>();

    return candidateRows.map((row) => {
      let duplicateReason: 'in_paste' | 'in_list' | undefined;
      if (row.matchedBook) {
        if (existingBookIds.has(row.matchedBook.id)) duplicateReason = 'in_list';
        else if (seenBookIds.has(row.matchedBook.id)) duplicateReason = 'in_paste';
        if (row.included) seenBookIds.add(row.matchedBook.id);
      } else {
        const key = `${row.title.trim().toLowerCase()}::${row.author.trim().toLowerCase()}`;
        if (seenTextKeys.has(key)) duplicateReason = 'in_paste';
        if (row.included) seenTextKeys.add(key);
      }

      const status = duplicateReason
        ? 'duplicate'
        : row.matchedBook
          ? 'matched'
          : 'placeholder';

      return {
        ...row,
        status,
        duplicateReason,
      };
    });
  };

  const handleUpdateRowText = (rowId: string, field: 'title' | 'author', value: string) => {
    setRows((prev) => {
      const updated = prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const nextTitle = field === 'title' ? value : row.title;
        const nextAuthor = field === 'author' ? value : row.author;
        const rematched = findBestBookMatch(nextTitle, nextAuthor, liveBooks);
        return {
          ...row,
          title: nextTitle,
          author: nextAuthor,
          matchedBook: rematched?.book ?? null,
          matchScore: rematched?.score ?? 0,
        };
      });
      return recomputeDuplicateFlags(updated);
    });
  };

  const handleToggleInclude = (rowId: string) => {
    setRows((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, included: !row.included } : row))
    );
  };

  const handleAssignBookToRow = (rowId: string, book: Book | null) => {
    setRows((prev) => {
      const updated = prev.map((row) => {
        if (row.rowId !== rowId) return row;
        if (!book) {
          return {
            ...row,
            matchedBook: null,
            matchScore: 0,
            status: 'placeholder' as const,
            duplicateReason: undefined,
          };
        }
        return {
          ...row,
          title: book.title,
          author: book.author || row.author,
          matchedBook: book,
          matchScore: 1,
          included: true,
        };
      });
      return recomputeDuplicateFlags(updated);
    });
    setLinkingRowId(null);
    setBookSearch('');
  };

  const summaryCounts = useMemo(() => {
    let matched = 0;
    let placeholder = 0;
    let duplicate = 0;
    let selected = 0;
    for (const r of rows) {
      if (r.status === 'matched') matched += 1;
      else if (r.status === 'placeholder') placeholder += 1;
      else duplicate += 1;
      if (r.included) selected += 1;
    }
    return { matched, placeholder, duplicate, selected };
  }, [rows]);

  const pickerBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return liveBooks
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          (b.author || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [liveBooks, bookSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isAppendMode) {
      if (!title.trim()) {
        setFormError('Please enter a list title.');
        return;
      }
      const urlCheck = validateOptionalSourceUrl(sourceUrl);
      if (!urlCheck.ok) {
        setFormError(urlCheck.error || 'Enter a valid http:// or https:// source link.');
        return;
      }

      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const { items, linkedBookIds } = buildShelfItemsFromPreviewRows(rows, 0, now);

      const newShelf: Shelf = {
        id: `shelf:custom_${generateShelfUuid()}`,
        name: title.trim(),
        icon,
        color,
        description: description.trim() || undefined,
        sourceNote: sourceNote.trim() || undefined,
        sourceUrl: urlCheck.url,
        items,
        createdAt: now,
        updatedAt: nowIso,
        deletedAt: null,
        purgedAt: null,
      };

      onSave({
        mode: 'create',
        newShelf,
        linkedBookIds,
      });
      onClose();
      return;
    }

    if (!targetShelf) return;
    const startOrder = (targetShelf.items?.length ?? existingEntries.length) || 0;
    const { items, linkedBookIds } = buildShelfItemsFromPreviewRows(rows, startOrder, Date.now());
    if (items.length === 0) {
      setFormError('Paste at least one book line and select rows to add.');
      return;
    }

    onSave({
      mode: 'append',
      targetShelfId: targetShelf.id,
      itemsToAppend: items,
      linkedBookIds,
    });
    onClose();
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="curated-from-text-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="m3-sheet-enter w-full sm:max-w-2xl max-h-[92vh] rounded-t-[26px] sm:rounded-[26px] bg-[var(--surface)] border border-[var(--border2)] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="curated-from-text-title"
                className="font-serif-title font-bold text-base text-[var(--text)] truncate"
              >
                {isAppendMode
                  ? `Add Books from Text · ${targetShelf?.name}`
                  : 'Create List from Text'}
              </h2>
              <p className="text-[11px] text-[var(--text3)] truncate">
                Works 100% offline · Matches library books automatically
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {formError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-rose-400 text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {!isAppendMode && (
              <div className="space-y-3 bg-[var(--surface2)]/45 border border-[var(--border)] rounded-2xl p-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      List Title *
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Books Mentioned by Naval"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Short note about this collection"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      Where you found it (Source note)
                    </label>
                    <input
                      type="text"
                      value={sourceNote}
                      onChange={(e) => setSourceNote(e.target.value)}
                      placeholder="e.g. Seen on Instagram @reads · May 2026"
                      className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                      Optional Source Link
                    </label>
                    <input
                      type="url"
                      inputMode="url"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://instagram.com/..."
                      className="w-full h-9 px-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                    />
                  </div>
                </div>

                {/* Emoji + Color swatch selectors */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-0.5">
                  <div className="flex items-center gap-1 overflow-x-auto py-0.5">
                    {SHELF_EMOJIS.map((em) => (
                      <button
                        type="button"
                        key={em}
                        onClick={() => setIcon(em)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-sm shrink-0 cursor-pointer ${
                          icon === em
                            ? 'bg-[var(--amber)]/25 ring-1 ring-[var(--amber)]'
                            : 'bg-[var(--surface)] hover:bg-[var(--surface3)]'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-[var(--text3)] mr-0.5">Color:</span>
                    {SHELF_COLOR_OPTIONS.map((opt) => (
                      <button
                        type="button"
                        key={opt.id}
                        aria-label={`Color ${opt.label}`}
                        title={opt.label}
                        onClick={() => setColor(opt.id)}
                        className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-transform ${
                          color === opt.id ? 'scale-110 ring-2 ring-white/80 ring-offset-1 ring-offset-[var(--surface)]' : ''
                        }`}
                        style={{ backgroundColor: opt.swatchHex }}
                      >
                        {color === opt.id && <Check className="w-3 h-3 text-white stroke-[3]" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Paste Box */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[var(--text)]">
                  Paste Book Lines
                </label>
                <span className="text-[11px] text-[var(--text3)]">
                  Supports “Title - Author”, “Title by Author”, numbered or bulleted
                </span>
              </div>
              <textarea
                rows={5}
                autoFocus={isAppendMode}
                value={rawText}
                onChange={(e) => handleParseText(e.target.value)}
                placeholder={'1. Atomic Habits - James Clear\n2. Deep Work by Cal Newport\n- Meditations — Marcus Aurelius\n• The Almanack of Naval Ravikant'}
                className="w-full p-3 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none font-mono leading-relaxed resize-y"
              />
            </div>

            {/* Preview Table */}
            {rows.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span className="font-semibold text-[var(--text)]">
                      Preview ({rows.length} {rows.length === 1 ? 'line' : 'lines'})
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text3)] tabular-nums">
                    <span className="text-emerald-400 font-semibold">{summaryCounts.matched} matched</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--amber)] font-semibold">{summaryCounts.placeholder} placeholder</span>
                    {summaryCounts.duplicate > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-rose-400 font-semibold">{summaryCounts.duplicate} duplicate</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {rows.map((row) => {
                    const isLinking = linkingRowId === row.rowId;
                    return (
                      <div
                        key={row.rowId}
                        className={`rounded-2xl border p-3 space-y-2 text-xs transition-opacity ${
                          row.included
                            ? 'bg-[var(--surface2)]/70 border-[var(--border)]'
                            : 'bg-[var(--surface2)]/30 border-[var(--border)]/50 opacity-65'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleToggleInclude(row.rowId)}
                            aria-label={row.included ? 'Exclude row' : 'Include row'}
                            className={`mt-1 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                              row.included
                                ? 'bg-[var(--amber)] border-[var(--amber)] text-[var(--amber-contrast)]'
                                : 'bg-[var(--surface)] border-[var(--border2)] text-transparent'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </button>

                          <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={row.title}
                              onChange={(e) => handleUpdateRowText(row.rowId, 'title', e.target.value)}
                              placeholder="Book title"
                              aria-label="Parsed title"
                              className="w-full h-8 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-medium outline-none"
                            />
                            <input
                              type="text"
                              value={row.author}
                              onChange={(e) => handleUpdateRowText(row.rowId, 'author', e.target.value)}
                              placeholder="Author (optional)"
                              aria-label="Parsed author"
                              className="w-full h-8 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text2)] outline-none"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setLinkingRowId(isLinking ? null : row.rowId);
                              setBookSearch(row.title);
                            }}
                            title={row.matchedBook ? 'Change linked library book' : 'Match to library book'}
                            className="h-8 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)] text-[var(--text2)] hover:text-[var(--amber)] text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{row.matchedBook ? 'Linked' : 'Match'}</span>
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-2 pl-7 text-[11px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {row.status === 'matched' && row.matchedBook && (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                                <BookOpen className="w-3 h-3" />
                                <span>Matched library book: “{row.matchedBook.title}”</span>
                              </span>
                            )}
                            {row.status === 'placeholder' && (
                              <span className="font-semibold text-[var(--amber)]">
                                Placeholder · Will be added without creating a full book yet
                              </span>
                            )}
                            {row.status === 'duplicate' && (
                              <span className="font-semibold text-rose-400">
                                Duplicate ({row.duplicateReason === 'in_list' ? 'already in list' : 'repeated in text'})
                              </span>
                            )}
                          </div>
                          {row.matchedBook && (
                            <button
                              type="button"
                              onClick={() => handleAssignBookToRow(row.rowId, null)}
                              className="text-[11px] text-[var(--text3)] hover:text-[var(--text)] underline cursor-pointer shrink-0"
                            >
                              Keep as placeholder
                            </button>
                          )}
                        </div>

                        {isLinking && (
                          <div className="ml-7 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border2)] space-y-2">
                            <input
                              type="text"
                              value={bookSearch}
                              onChange={(e) => setBookSearch(e.target.value)}
                              placeholder="Search your library to link..."
                              className="w-full h-8 px-2.5 rounded-lg bg-[var(--surface2)] border border-[var(--border)] text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                            />
                            <div className="max-h-36 overflow-y-auto space-y-1">
                              {pickerBooks.map((b) => (
                                <button
                                  type="button"
                                  key={b.id}
                                  onClick={() => handleAssignBookToRow(row.rowId, b)}
                                  className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[var(--surface2)] text-left flex items-center justify-between gap-2 cursor-pointer"
                                >
                                  <span className="font-medium text-[var(--text)] truncate">{b.title}</span>
                                  <span className="text-[10px] text-[var(--text3)] truncate shrink-0 max-w-[40%]">
                                    {b.author || 'Unknown'}
                                  </span>
                                </button>
                              ))}
                              {pickerBooks.length === 0 && (
                                <p className="text-[11px] text-[var(--text3)] px-2 py-1">
                                  No matching books in library
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-[var(--text3)] tabular-nums">
              {summaryCounts.selected > 0
                ? `${summaryCounts.selected} ${summaryCounts.selected === 1 ? 'item' : 'items'} ready to save`
                : isAppendMode
                  ? 'Paste text to add items'
                  : 'Create empty list or paste books'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-full bg-[var(--surface2)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-10 px-5 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                {isAppendMode ? 'Add Selected' : 'Save List'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default CuratedListFromTextModal;
