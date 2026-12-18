import React, { lazy, memo, Suspense, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquarePlus,
  Plus,
  Quote as QuoteIcon,
  Share2,
  Trash2,
} from 'lucide-react';
import type { Book, HighlightColor, Quote } from '../../types/book';
import { uid } from '../../utils/storage';
import type { ShowToastFn } from '../UpdateProgressSheet';

const ExchangeModal = lazy(() =>
  import('../ExchangeModal').then((m) => ({ default: m.ExchangeModal }))
);

const HIGHLIGHT_DOTS: Record<HighlightColor, { label: string; dot: string }> = {
  yellow: { label: 'Key Idea', dot: 'bg-amber-400' },
  green: { label: 'Definition', dot: 'bg-emerald-400' },
  pink: { label: 'Favorite', dot: 'bg-rose-400' },
  blue: { label: 'Action', dot: 'bg-sky-400' },
  purple: { label: 'Reflection', dot: 'bg-purple-400' },
};

export interface QuotesTabPanelProps {
  book: Book;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
}

export const QuotesTabPanel: React.FC<QuotesTabPanelProps> = memo(({
  book,
  onUpdateBook,
  showToast,
}) => {
  const [isAddingQuote, setIsAddingQuote] = useState(false);
  const [newQuoteText, setNewQuoteText] = useState('');
  const [newQuoteNote, setNewQuoteNote] = useState('');
  const [newQuotePage, setNewQuotePage] = useState<string>(book.pagesRead ? String(book.pagesRead) : '');
  const [newQuoteColor, setNewQuoteColor] = useState<HighlightColor>('yellow');
  const [quoteFilterColor, setQuoteFilterColor] = useState<HighlightColor | 'all'>('all');
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [editingQuoteTextDraft, setEditingQuoteTextDraft] = useState('');
  const [editingQuoteNoteDraft, setEditingQuoteNoteDraft] = useState('');
  const [editingQuotePageDraft, setEditingQuotePageDraft] = useState('');
  const [expandedQuoteIds, setExpandedQuoteIds] = useState<Set<string>>(new Set());
  const [exportQuoteId, setExportQuoteId] = useState<string | null>(null);

  useEffect(() => {
    setIsAddingQuote(false);
    setEditingQuoteId(null);
    setQuoteFilterColor('all');
    setNewQuotePage(book.pagesRead ? String(book.pagesRead) : '');
  }, [book.id]);

  const combinedEntries = useMemo(() => {
    const seen = new Set<string>();
    const quoteNoteMap = new Map<string, string>();
    (book.quotes || []).forEach((q) => {
      if (!q.deletedAt && q.note) quoteNoteMap.set(q.id, q.note);
    });

    const list: Array<{
      id: string;
      text: string;
      note?: string;
      page?: number | string;
      color?: HighlightColor;
      createdAt: number;
    }> = [];
    (book.highlights || []).forEach((h) => {
      if (h.deletedAt) return;
      seen.add(h.id);
      list.push({
        id: h.id,
        text: h.text,
        note: h.note || quoteNoteMap.get(h.id),
        page: h.page,
        color: h.color,
        createdAt: h.createdAt,
      });
    });
    (book.quotes || []).forEach((q) => {
      if (q.deletedAt) return;
      if (!seen.has(q.id)) {
        list.push({
          id: q.id,
          text: q.text,
          note: q.note,
          page: q.page,
          color: 'yellow',
          createdAt: q.createdAt,
        });
      }
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [book.highlights, book.quotes]);

  const filteredQuoteEntries = useMemo(() => {
    if (quoteFilterColor === 'all') return combinedEntries;
    return combinedEntries.filter((e) => (e.color || 'yellow') === quoteFilterColor);
  }, [combinedEntries, quoteFilterColor]);

  const handleAddQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuoteText.trim()) return;
    const id = uid();
    const nowMs = Date.now();
    const trimmedPage = newQuotePage.trim() || undefined;
    const trimmedNote = newQuoteNote.trim() || undefined;
    const newHighlight = {
      id,
      text: newQuoteText.trim(),
      note: trimmedNote,
      color: newQuoteColor,
      page: trimmedPage,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    const newQuote: Quote = {
      id,
      text: newQuoteText.trim(),
      note: trimmedNote,
      page: trimmedPage ? parseInt(trimmedPage, 10) || trimmedPage : undefined,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    onUpdateBook({
      ...book,
      highlights: [newHighlight, ...(book.highlights || [])],
      quotes: [newQuote, ...(book.quotes || [])],
    });
    setNewQuoteText('');
    setNewQuoteNote('');
    setIsAddingQuote(false);
    showToast('Saved quote & reflection');
  };

  const handleStartEditQuote = (entry: {
    id: string;
    text: string;
    note?: string;
    page?: number | string;
  }) => {
    setEditingQuoteId(entry.id);
    setEditingQuoteTextDraft(entry.text);
    setEditingQuoteNoteDraft(entry.note || '');
    setEditingQuotePageDraft(entry.page !== undefined ? String(entry.page) : '');
  };

  const handleSaveEditedQuote = (entryId: string) => {
    if (!editingQuoteTextDraft.trim()) return;
    const nextText = editingQuoteTextDraft.trim();
    const nextNote = editingQuoteNoteDraft.trim() || undefined;
    const nextPage = editingQuotePageDraft.trim() || undefined;

    const nowMs = Date.now();
    const updatedHighlights = (book.highlights || []).map((h) =>
      h.id === entryId ? { ...h, text: nextText, note: nextNote, page: nextPage, updatedAt: nowMs } : h
    );
    const updatedQuotes = (book.quotes || []).map((q) =>
      q.id === entryId
        ? {
            ...q,
            text: nextText,
            note: nextNote,
            page: nextPage ? parseInt(nextPage, 10) || nextPage : undefined,
            updatedAt: nowMs,
          }
        : q
    );

    onUpdateBook({
      ...book,
      highlights: updatedHighlights,
      quotes: updatedQuotes,
    });
    setEditingQuoteId(null);
    showToast('Updated quote & summary');
  };

  const handleDeleteQuote = (entryId: string) => {
    const nowMs = Date.now();
    onUpdateBook({
      ...book,
      highlights: (book.highlights || []).map((h) =>
        h.id === entryId ? { ...h, deletedAt: nowMs, updatedAt: nowMs } : h
      ),
      quotes: (book.quotes || []).map((q) =>
        q.id === entryId ? { ...q, deletedAt: nowMs, updatedAt: nowMs } : q
      ),
    });
    showToast('Removed quote');
  };

  const handleCopyQuote = async (entry: {
    text: string;
    note?: string;
    page?: number | string;
  }) => {
    const pagePart = entry.page ? ` (p. ${entry.page})` : '';
    const notePart = entry.note ? `\n\nNote & Summary:\n${entry.note}` : '';
    const formatted = `“${entry.text}” — ${book.author || 'Unknown Author'}, ${book.title}${pagePart}${notePart}`;
    try {
      await navigator.clipboard.writeText(formatted);
      showToast('Quote & note copied to clipboard');
    } catch {
      showToast('Could not copy quote');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <QuoteIcon className="w-4 h-4 text-[var(--amber)] shrink-0" />
            <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
              Quotes &amp; Reflections
            </h2>
            {combinedEntries.length > 0 && (
              <span className="font-mono text-xs font-semibold text-[var(--amber)] tabular-nums">
                · {combinedEntries.length}
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text3)]">
            Save memorable passages and attach reflections or interpretations
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsAddingQuote((v) => !v)}
          className={
            isAddingQuote
              ? 'px-3.5 py-1.5 rounded-xl bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] inline-flex items-center gap-1.5 cursor-pointer'
              : 'stitch-btn-primary px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer'
          }
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{isAddingQuote ? 'Cancel' : 'Add Quote'}</span>
        </button>
      </div>

      {/* Category Filter Bar */}
      {combinedEntries.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setQuoteFilterColor('all')}
            className={`px-3 py-1 rounded-xl text-[11px] font-semibold cursor-pointer ${
              quoteFilterColor === 'all'
                ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                : 'bg-[var(--surface)] text-[var(--text3)] hover:text-[var(--text)]'
            }`}
          >
            All ({combinedEntries.length})
          </button>
          {(Object.keys(HIGHLIGHT_DOTS) as HighlightColor[]).map((c) => {
            const count = combinedEntries.filter((e) => (e.color || 'yellow') === c).length;
            if (count === 0) return null;
            const active = quoteFilterColor === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setQuoteFilterColor(c)}
                className={`px-3 py-1 rounded-xl text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-[var(--surface3)] text-[var(--text)] font-semibold'
                    : 'bg-[var(--surface)] text-[var(--text3)] hover:text-[var(--text)]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${HIGHLIGHT_DOTS[c].dot}`} />
                <span>
                  {HIGHLIGHT_DOTS[c].label} ({count})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Quote Composer */}
      {isAddingQuote && (
        <form onSubmit={handleAddQuote} className="p-4 rounded-2xl bg-[var(--surface)] space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[var(--text2)]">Quoted Passage</label>
            <textarea
              required
              rows={3}
              autoFocus
              value={newQuoteText}
              onChange={(e) => setNewQuoteText(e.target.value)}
              placeholder="Paste or type the exact quote or excerpt from the book..."
              className="w-full bg-[var(--bg)]/60 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 font-serif-title italic text-[15px] text-[var(--text)] outline-none resize-y leading-relaxed"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-[var(--text2)]">
              Reflection or Summary{' '}
              <span className="text-[var(--text3)] font-normal">(optional)</span>
            </label>
            <textarea
              rows={3}
              value={newQuoteNote}
              onChange={(e) => setNewQuoteNote(e.target.value)}
              placeholder="Write what this passage means or how you want to apply it..."
              className="w-full bg-[var(--bg)]/60 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 text-sm text-[var(--text)] outline-none resize-y leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(Object.keys(HIGHLIGHT_DOTS) as HighlightColor[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewQuoteColor(c)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    newQuoteColor === c
                      ? 'bg-[var(--surface3)] text-[var(--text)] font-semibold'
                      : 'bg-[var(--bg)]/40 text-[var(--text3)]'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${HIGHLIGHT_DOTS[c].dot}`} />
                  <span>{HIGHLIGHT_DOTS[c].label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newQuotePage}
                onChange={(e) => setNewQuotePage(e.target.value)}
                placeholder="Page / Ch."
                className="w-24 bg-[var(--bg)]/60 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-2.5 py-1.5 text-xs font-mono text-[var(--text)] outline-none"
              />
              <button
                type="submit"
                className="stitch-btn-primary px-4 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                Save Quote
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Plain Quotes List (no heavy borders) */}
      {filteredQuoteEntries.length === 0 ? (
        <div className="py-8 text-center space-y-2">
          <QuoteIcon className="w-6 h-6 text-[var(--amber)] mx-auto opacity-75" />
          <p className="text-sm font-semibold text-[var(--text)]">No saved quotes yet</p>
          <p className="text-xs text-[var(--text3)] max-w-md mx-auto leading-relaxed">
            Save memorable lines or passages and add your own commentary whenever you like.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]/70">
          {filteredQuoteEntries.map((entry) => {
            const colorInfo = entry.color ? HIGHLIGHT_DOTS[entry.color] : HIGHLIGHT_DOTS.yellow;
            const isEditingThis = editingQuoteId === entry.id;
            const noteText = (entry.note || '').trim();
            const isLongNote = noteText.length > 480;
            const isExpanded = expandedQuoteIds.has(entry.id);

            return (
              <article key={entry.id} className="py-5 first:pt-1 space-y-3">
                {isEditingThis ? (
                  <div className="space-y-3">
                    <textarea
                      rows={3}
                      value={editingQuoteTextDraft}
                      onChange={(e) => setEditingQuoteTextDraft(e.target.value)}
                      className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 font-serif-title italic text-[15px] text-[var(--text)] outline-none resize-y"
                    />
                    <textarea
                      rows={4}
                      autoFocus
                      value={editingQuoteNoteDraft}
                      onChange={(e) => setEditingQuoteNoteDraft(e.target.value)}
                      placeholder="Add a summary, interpretation, or personal note..."
                      className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 text-sm leading-relaxed text-[var(--text)] outline-none resize-y"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <input
                        type="text"
                        value={editingQuotePageDraft}
                        onChange={(e) => setEditingQuotePageDraft(e.target.value)}
                        placeholder="Page / Chapter"
                        className="w-28 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-2.5 py-1.5 text-xs font-mono text-[var(--text)] outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingQuoteId(null)}
                          className="px-3 py-1.5 text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEditedQuote(entry.id)}
                          className="stitch-btn-primary px-4 py-1.5 text-xs font-extrabold cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <blockquote className="pl-3.5 border-l-2 border-[var(--amber)]/55 font-serif-title italic text-[16px] leading-[1.78] text-[var(--text)] whitespace-pre-line">
                      “{entry.text}”
                    </blockquote>

                    {noteText && (
                      <div className="pl-3.5 space-y-1.5">
                        <div className="text-[11px] font-bold text-[var(--amber)]">Reflection</div>
                        <p className="text-sm leading-[1.8] text-[var(--text2)] whitespace-pre-line">
                          {isLongNote && !isExpanded
                            ? `${noteText.slice(0, 480).trimEnd()}…`
                            : noteText}
                        </p>
                        {isLongNote && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedQuoteIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(entry.id)) next.delete(entry.id);
                                else next.add(entry.id);
                                return next;
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--amber)] hover:underline cursor-pointer"
                          >
                            <span>{isExpanded ? 'Show less' : 'Read full reflection'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-[var(--text3)]">
                      <div className="flex items-center gap-2.5">
                        {colorInfo && (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text2)]">
                            <span className={`w-2 h-2 rounded-full ${colorInfo.dot}`} />
                            <span>{colorInfo.label}</span>
                          </span>
                        )}
                        {entry.page && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">Page {entry.page}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleStartEditQuote(entry)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] cursor-pointer"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" />
                          <span>{noteText ? 'Edit Note' : '+ Note'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyQuote(entry)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setExportQuoteId(entry.id)}
                          aria-label="Export or share quote"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text3)] hover:text-[var(--amber)] cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteQuote(entry.id)}
                          aria-label="Delete quote"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text3)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {exportQuoteId && (
        <Suspense fallback={null}>
          <ExchangeModal
            isOpen={Boolean(exportQuoteId)}
            onClose={() => setExportQuoteId(null)}
            title="Export & Share Quote"
            books={[book]}
            scope={{ kind: 'quote', bookId: book.id, quoteId: exportQuoteId }}
            allowImport={false}
            showToast={showToast}
          />
        </Suspense>
      )}
    </div>
  );
});

QuotesTabPanel.displayName = 'QuotesTabPanel';
