import React, { memo, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import type { Book } from '../../types/book';
import { AI_SERVER_REQUIRED_MESSAGE, apiHeaders, apiUrl, isAiServerUnavailable } from '../../utils/apiBase';
import { fetchVerifiedBookMetadata, isGenericSynopsis } from '../../utils/googleBooks';
import { GLOBAL_GENRES } from '../../utils/genres';
import {
  MAX_SOURCES_PER_BOOK,
  migrateBookLegacyLinks,
  normalizeAndValidateSourceUrl,
  sanitizeSourceTitle,
} from '../../utils/bookSources';
import { BookCardGrid } from '../BookCardGrid';
import {
  BookSourcesEditor,
  buildEditableSourceRows,
  EditableBookSourceRow,
} from '../BookSourcesEditor';
import { M3ExpressiveLoader } from '../M3Shapes';
import type { ShowToastFn } from '../UpdateProgressSheet';

export interface InfoRowItem {
  label: string;
  value: string;
  onClick?: () => void;
}

export interface AboutTabPanelProps {
  book: Book;
  infoRows: InfoRowItem[];
  relatedBooks: { label: string; items: Book[] };
  isDetailsExpanded: boolean;
  onToggleDetailsExpanded: () => void;
  onUpdateBook: (updated: Book) => void;
  onSelectRelatedBook?: (book: Book) => void;
  showToast: ShowToastFn;
}

export const AboutTabPanel: React.FC<AboutTabPanelProps> = memo(({
  book,
  infoRows,
  relatedBooks,
  isDetailsExpanded,
  onToggleDetailsExpanded,
  onUpdateBook,
  onSelectRelatedBook,
  showToast,
}) => {
  const [isSynopsisExpanded, setIsSynopsisExpanded] = useState(false);
  const [isEditingSynopsis, setIsEditingSynopsis] = useState(false);
  const [synopsisDraft, setSynopsisDraft] = useState(book.synopsis || '');
  const [isFetchingSynopsis, setIsFetchingSynopsis] = useState(false);

  const [inlineSourceRows, setInlineSourceRows] = useState<EditableBookSourceRow[]>(() =>
    buildEditableSourceRows(migrateBookLegacyLinks(book).book.sources)
  );
  const [inlineSourcesDirty, setInlineSourcesDirty] = useState(false);

  // AI companion — strictly collapsed by default
  const [isAiCompanionOpen, setIsAiCompanionOpen] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiHistory, setAiHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);
  const [isAiLoading, setIsAiLoading] = useState(false);

  useEffect(() => {
    setSynopsisDraft(book.synopsis || '');
    setIsSynopsisExpanded(false);
    setIsEditingSynopsis(false);
    setIsAiCompanionOpen(false);
    setAiHistory([]);
    setAiQuestion('');
  }, [book.id]);

  useEffect(() => {
    setInlineSourceRows(buildEditableSourceRows(migrateBookLegacyLinks(book).book.sources));
    setInlineSourcesDirty(false);
  }, [book.id, book.sources]);

  const rawSynopsis = (book.synopsis || '').trim();
  const hasRealSynopsis = rawSynopsis.length > 0 && !isGenericSynopsis(rawSynopsis);
  const displaySynopsis = rawSynopsis;
  const canToggleSynopsis = displaySynopsis.length > 150 || displaySynopsis.includes('\n');
  const aiUnavailable = isAiServerUnavailable();

  const handleFieldChange = (field: keyof Book, value: unknown) => {
    onUpdateBook({ ...book, [field]: value });
  };

  const handleSaveSynopsis = () => {
    onUpdateBook({ ...book, synopsis: synopsisDraft.trim() || undefined });
    setIsEditingSynopsis(false);
    showToast('Description saved');
  };

  const handleFetchSynopsis = async () => {
    if (isFetchingSynopsis) return;
    setIsFetchingSynopsis(true);
    try {
      const meta = await fetchVerifiedBookMetadata(book.title, book.author || '', book.isbn);
      if (meta.synopsis && meta.synopsis.length > 30) {
        onUpdateBook({
          ...book,
          synopsis: meta.synopsis,
          publishedYear: book.publishedYear || meta.publishedYear || undefined,
          isbn: book.isbn || meta.isbn || undefined,
        });
        setSynopsisDraft(meta.synopsis);
        showToast(`Description updated from ${meta.source || 'online catalog'}`);
      } else {
        showToast('No verified description found online');
      }
    } catch {
      showToast('Could not fetch description right now');
    } finally {
      setIsFetchingSynopsis(false);
    }
  };

  const handleSaveInlineSources = () => {
    const now = Date.now();
    const liveDraft = inlineSourceRows.filter((r) => !r.deletedAt && (r.url.trim() || r.title.trim()));
    if (liveDraft.length > MAX_SOURCES_PER_BOOK) {
      showToast(`Maximum ${MAX_SOURCES_PER_BOOK} links per book allowed`);
      return;
    }
    const nextSources = [];
    for (const row of inlineSourceRows) {
      if (row.deletedAt) {
        if (!row.isNew) {
          nextSources.push({
            id: row.id,
            title: sanitizeSourceTitle(row.title, row.url),
            url: row.url.trim(),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt || now,
            deletedAt: row.deletedAt,
          });
        }
        continue;
      }
      const trimmedUrl = row.url.trim();
      const trimmedTitle = row.title.trim();
      if (!trimmedUrl && !trimmedTitle) continue;
      const checked = normalizeAndValidateSourceUrl(trimmedUrl);
      if (!checked.ok) {
        showToast(checked.error || 'Please enter a valid http:// or https:// link');
        return;
      }
      nextSources.push({
        id: row.id,
        title: sanitizeSourceTitle(trimmedTitle, checked.url),
        url: checked.url,
        createdAt: row.createdAt || now,
        updatedAt: row.updatedAt || now,
        deletedAt: null,
      });
    }
    onUpdateBook({ ...book, sources: nextSources, updatedAt: now });
    setInlineSourcesDirty(false);
    showToast('Links saved');
  };

  const handleAiAction = async (type: string) => {
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }
    setIsAiLoading(true);
    try {
      const res = await fetch(apiUrl('/api/gemini/action'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          actionType: type,
          title: book.title,
          author: book.author,
          genre: book.genre,
          notes: book.notes,
        }),
      });
      if (!res.ok) throw new Error('AI action failed');
      const data = await res.json();
      setAiHistory((prev) => [
        ...prev,
        { role: 'user', content: type },
        { role: 'assistant', content: data.text },
      ]);
    } catch {
      showToast('Request failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  const handleAiChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQuestion.trim() || isAiLoading) return;
    if (isAiServerUnavailable()) {
      showToast(AI_SERVER_REQUIRED_MESSAGE);
      return;
    }

    const q = aiQuestion.trim();
    setAiQuestion('');
    const newHistory = [...aiHistory, { role: 'user' as const, content: q }];
    setAiHistory(newHistory);
    setIsAiLoading(true);

    try {
      const res = await fetch(apiUrl('/api/gemini/chat'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ book, messages: newHistory }),
      });
      if (!res.ok) throw new Error('Chat failed');
      const data = await res.json();
      setAiHistory([...newHistory, { role: 'assistant', content: data.text }]);
    } catch {
      showToast('Request failed');
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Plain Synopsis (clamped to 3 lines with Read more toggle, no heavy border) */}
      <section aria-label="Book synopsis" className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">Synopsis</h2>

          {!isEditingSynopsis && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleFetchSynopsis}
                disabled={isFetchingSynopsis}
                className="text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isFetchingSynopsis ? 'animate-spin text-[var(--amber)]' : ''}`}
                />
                <span>{isFetchingSynopsis ? 'Fetching…' : 'Fetch'}</span>
              </button>
              <span aria-hidden="true" className="text-[var(--border2)]">·</span>
              <button
                type="button"
                onClick={() => {
                  setSynopsisDraft(hasRealSynopsis ? book.synopsis || '' : '');
                  setIsEditingSynopsis(true);
                }}
                className="text-xs font-semibold text-[var(--text3)] hover:text-[var(--amber)] cursor-pointer"
              >
                {displaySynopsis ? 'Edit' : '+ Write'}
              </button>
            </div>
          )}
        </div>

        {isEditingSynopsis ? (
          <div className="space-y-3">
            <textarea
              rows={5}
              autoFocus
              value={synopsisDraft}
              onChange={(e) => setSynopsisDraft(e.target.value)}
              placeholder="Write a summary, publisher blurb, or your overview of this book..."
              className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3.5 text-[15px] leading-relaxed text-[var(--text)] outline-none resize-y"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveSynopsis}
                className="stitch-btn-primary px-4 py-1.5 text-xs font-extrabold cursor-pointer"
              >
                Save Description
              </button>
              <button
                type="button"
                onClick={() => setIsEditingSynopsis(false)}
                className="px-3 py-1.5 text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : displaySynopsis ? (
          <div className="max-w-[66ch] space-y-2">
            <p
              className={`text-[15px] leading-[1.8] text-[var(--text2)] whitespace-pre-line ${
                isSynopsisExpanded ? '' : 'line-clamp-3'
              }`}
            >
              {displaySynopsis}
            </p>
            {canToggleSynopsis && (
              <button
                type="button"
                onClick={() => setIsSynopsisExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--amber)] hover:underline cursor-pointer"
              >
                <span>{isSynopsisExpanded ? 'Show less' : 'Read more'}</span>
                {isSynopsisExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-4 flex-wrap py-1">
            <p className="text-sm text-[var(--text3)] leading-relaxed">
              No synopsis saved yet. Fetch the official description or write your own.
            </p>
            <button
              type="button"
              onClick={handleFetchSynopsis}
              disabled={isFetchingSynopsis}
              className="stitch-chip px-3.5 py-1.5 text-xs font-semibold text-[var(--amber)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Fetch Synopsis</span>
            </button>
          </div>
        )}
      </section>

      {/* 2. Edition Metadata */}
      {infoRows.length > 0 && (
        <section aria-label="Book metadata" className="pt-4 border-t border-[var(--border)]/70 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text3)]">
            Details
          </h2>
          <dl className="divide-y divide-[var(--border)]/50">
            {infoRows.map((row) => (
              <div
                key={row.label}
                className="py-2 first:pt-0 last:pb-0 flex items-baseline justify-between gap-3 text-xs"
              >
                <dt className="text-[var(--text3)] shrink-0">{row.label}</dt>
                <dd className="text-[var(--text)] font-medium text-right truncate">
                  {row.onClick ? (
                    <button
                      type="button"
                      onClick={row.onClick}
                      className="text-[var(--amber)] hover:underline cursor-pointer"
                    >
                      {row.value}
                    </button>
                  ) : (
                    row.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* 3. Edit Metadata, Series & Links */}
      <section aria-label="Edit metadata" className="pt-4 border-t border-[var(--border)]/70">
        <button
          type="button"
          onClick={onToggleDetailsExpanded}
          aria-expanded={isDetailsExpanded}
          className="w-full flex items-center justify-between text-left cursor-pointer group py-1"
        >
          <div>
            <h2 className="text-xs font-bold text-[var(--text2)] group-hover:text-[var(--text)]">
              Edit Metadata, Series &amp; Links
            </h2>
            <p className="text-[11px] text-[var(--text3)] mt-0.5">
              Title, author, genre, series, ISBN &amp; external catalogs
            </p>
          </div>
          {isDetailsExpanded ? (
            <ChevronUp className="w-4 h-4 text-[var(--text3)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--text3)]" />
          )}
        </button>

        <div
          className="motion-collapse"
          data-open={isDetailsExpanded ? 'true' : 'false'}
          aria-hidden={!isDetailsExpanded}
        >
          <div className="motion-collapse-inner">
          <div className="pt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text3)]">Title</label>
                <input
                  type="text"
                  value={book.title}
                  onChange={(e) => handleFieldChange('title', e.target.value)}
                  className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text3)]">Author</label>
                <input
                  type="text"
                  value={book.author || ''}
                  onChange={(e) => handleFieldChange('author', e.target.value)}
                  className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text3)]">Genre</label>
                <select
                  value={book.genre || 'Others'}
                  onChange={(e) => handleFieldChange('genre', e.target.value)}
                  className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)] cursor-pointer"
                >
                  {GLOBAL_GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text3)]">Series Name</label>
                <input
                  type="text"
                  value={book.series || ''}
                  onChange={(e) =>
                    handleFieldChange('series', e.target.value.trim() || undefined)
                  }
                  placeholder="Optional"
                  className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--amber)]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text3)]">ISBN</label>
                <input
                  type="text"
                  value={book.isbn || ''}
                  onChange={(e) => handleFieldChange('isbn', e.target.value.trim() || undefined)}
                  placeholder="Optional"
                  className="w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs font-mono text-[var(--text)] outline-none focus:border-[var(--amber)]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <BookSourcesEditor
                rows={inlineSourceRows}
                onChange={(next) => {
                  setInlineSourceRows(next);
                  setInlineSourcesDirty(true);
                }}
              />
              {inlineSourcesDirty && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveInlineSources}
                    className="stitch-btn-primary px-4 py-1.5 text-xs font-extrabold cursor-pointer"
                  >
                    Save links
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-medium text-[var(--text3)]">
                External Catalog Lookups
              </div>
              <div className="flex flex-wrap gap-4 text-xs">
                {[
                  {
                    label: 'OpenLibrary',
                    url: `https://openlibrary.org/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                  },
                  {
                    label: 'Internet Archive',
                    url: `https://archive.org/search.php?query=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                  },
                  {
                    label: 'Goodreads',
                    url: `https://www.goodreads.com/search?q=${encodeURIComponent(book.title + ' ' + (book.author || ''))}`,
                  },
                ].map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--text2)] hover:text-[var(--amber)]"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="w-3 h-3 opacity-60" />
                  </a>
                ))}
              </div>
            </div>
          </div>
          </div>
        </div>
      </section>

      {/* 4. Related Books */}
      {relatedBooks.items.length > 0 && onSelectRelatedBook && (
        <section aria-label="Related books" className="pt-4 border-t border-[var(--border)]/70 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {book.series ? (
                <Layers className="w-4 h-4 text-[var(--amber)]" />
              ) : (
                <User className="w-4 h-4 text-[var(--amber)]" />
              )}
              <h2 className="font-serif-title text-base font-bold text-[var(--text)]">
                {relatedBooks.label}
              </h2>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-[var(--text3)]">
              {relatedBooks.items.length}
            </span>
          </div>

          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2 -mx-1 px-1">
            {relatedBooks.items.map((rel, idx) => (
              <div key={rel.id} className="w-[116px] sm:w-[132px] shrink-0">
                <BookCardGrid book={rel} index={idx} onClick={() => onSelectRelatedBook(rel)} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. AI Companion (collapsed by default; shows plain server-URL message & no action buttons when unavailable) */}
      <section
        aria-label="AI reading companion"
        data-testid="book-ai-companion-card"
        className="pt-4 border-t border-[var(--border)]/70 space-y-3"
      >
        {aiUnavailable ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--amber)]" />
              <h2 className="font-serif-title text-base font-bold text-[var(--text)]">
                Reading Companion
              </h2>
            </div>
            <p className="text-xs text-[var(--text3)]">{AI_SERVER_REQUIRED_MESSAGE}</p>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setIsAiCompanionOpen((v) => !v)}
              aria-expanded={isAiCompanionOpen}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer py-1"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--amber)]" />
                <div>
                  <h2 className="font-serif-title text-base font-bold text-[var(--text)]">
                    Reading Companion
                  </h2>
                  <p className="text-[11px] text-[var(--text3)]">
                    Ask about chapters, themes, or generate study notes
                  </p>
                </div>
              </div>
              {isAiCompanionOpen ? (
                <ChevronUp className="w-4 h-4 text-[var(--text3)] shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[var(--text3)] shrink-0" />
              )}
            </button>

            {isAiCompanionOpen && (
              <div className="space-y-3.5 pt-1">
                <div className="flex flex-wrap gap-2">
                  {[
                    'Summarize Key Takeaways',
                    'Explain Core Themes',
                    'Actionable Lessons',
                    'Quiz Me on This Book',
                  ].map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => handleAiAction(action)}
                      disabled={isAiLoading}
                      className="stitch-chip px-3 py-1.5 text-xs font-semibold text-[var(--text2)] hover:text-[var(--amber)] cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                      <span>{action}</span>
                    </button>
                  ))}
                </div>

                {aiHistory.length > 0 && (
                  <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                    {aiHistory.map((msg, i) => (
                      <div
                        key={i}
                        className={`p-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed space-y-2 ${
                          msg.role === 'user'
                            ? 'bg-[var(--surface2)] text-[var(--text)] ml-8'
                            : 'bg-[var(--surface)] text-[var(--text2)] mr-4'
                        }`}
                      >
                        <div className="whitespace-pre-wrap">{msg.content}</div>
                        {msg.role === 'assistant' && (
                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                const base = (book.notes || '').trim();
                                const next = base
                                  ? `${base}\n\n${msg.content.trim()}`
                                  : msg.content.trim();
                                onUpdateBook({ ...book, notes: next });
                                showToast('Saved response to Reading Notes');
                              }}
                              className="text-xs font-bold text-[var(--amber)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Append to Reading Notes</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {isAiLoading && (
                      <div className="flex items-center gap-2 text-xs text-[var(--text3)] py-2">
                        <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                        <span>Thinking...</span>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleAiChatSend} className="flex gap-2">
                  <input
                    type="text"
                    placeholder={`Ask about ${book.title}...`}
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    className="flex-1 bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3.5 py-2 text-xs sm:text-sm text-[var(--text)] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isAiLoading}
                    className="stitch-btn-primary px-4 py-2 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Ask</span>
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
});

AboutTabPanel.displayName = 'AboutTabPanel';
