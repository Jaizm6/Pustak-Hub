import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Search,
  Quote as QuoteIcon,
  Copy,
  Download,
  Plus,
  Trash2,
  BookOpen,
  X,
  MoreVertical,
  ArrowUpRight,
} from 'lucide-react';
import { Book, HighlightColor } from '../types/book';
import { uid } from '../utils/storage';
import { useBookCover } from '../utils/fileStore';

interface QuotesHubPageProps {
  onBack: () => void;
  books: Book[];
  onUpdateBook: (updated: Book) => void;
  onSelectBook: (book: Book) => void;
  showToast: (msg: string) => void;
}

interface UnifiedCitationItem {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  bookCover?: string | null;
  bookHasLocalCover?: boolean;
  text: string;
  note?: string;
  page?: number | string;
  color: HighlightColor;
  createdAt: number;
  sourceType: 'highlight' | 'quote';
}

const QuoteBookThumb: React.FC<{
  bookId: string;
  coverUrl?: string | null;
  hasLocalCover?: boolean;
  title: string;
}> = ({ bookId, coverUrl, hasLocalCover, title }) => {
  const { src: coverSrc } = useBookCover({ id: bookId, coverUrl, hasLocalCover });
  return (
    <div className="w-6 h-9 rounded-md overflow-hidden bg-[var(--surface2)] border border-[var(--border)] shrink-0 flex items-center justify-center">
      {coverSrc ? (
        <img
          src={coverSrc}
          alt={title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      ) : (
        <BookOpen className="w-3 h-3 text-[var(--amber)]" />
      )}
    </div>
  );
};

const COLOR_CATEGORIES: Array<{
  id: HighlightColor | 'all';
  label: string;
  dot: string;
}> = [
  { id: 'all', label: 'All', dot: 'bg-[var(--amber)]' },
  { id: 'yellow', label: 'Key Idea', dot: 'bg-amber-400' },
  { id: 'green', label: 'Definition', dot: 'bg-emerald-400' },
  { id: 'pink', label: 'Favorite', dot: 'bg-rose-400' },
  { id: 'blue', label: 'Action', dot: 'bg-sky-400' },
  { id: 'purple', label: 'Reflection', dot: 'bg-purple-400' },
];

export const QuotesHubPage: React.FC<QuotesHubPageProps> = ({
  onBack,
  books,
  onUpdateBook,
  onSelectBook,
  showToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedColor, setSelectedColor] = useState<HighlightColor | 'all'>('all');
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Add Citation Form state
  const [targetBookId, setTargetBookId] = useState<string>(() => books[0]?.id || '');
  const [newText, setNewText] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newPage, setNewPage] = useState('');
  const [newColor, setNewColor] = useState<HighlightColor>('yellow');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (openMenuId) setOpenMenuId(null);
        else onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openMenuId, onBack]);

  const allItems = useMemo<UnifiedCitationItem[]>(() => {
    const items: UnifiedCitationItem[] = [];
    const seenIds = new Set<string>();

    books.forEach((b) => {
      if (b.deletedAt) return;
      (b.highlights || []).forEach((h) => {
        if (h.deletedAt) return;
        seenIds.add(h.id);
        items.push({
          id: h.id,
          bookId: b.id,
          bookTitle: b.title,
          bookAuthor: b.author || 'Unknown Author',
          bookCover: b.coverUrl,
          bookHasLocalCover: b.hasLocalCover,
          text: h.text,
          note: h.note,
          page: h.page,
          color: h.color || 'yellow',
          createdAt: h.createdAt || b.addedAt || Date.now(),
          sourceType: 'highlight',
        });
      });

      (b.quotes || []).forEach((q) => {
        if (q.deletedAt) return;
        if (seenIds.has(q.id)) return;
        items.push({
          id: q.id,
          bookId: b.id,
          bookTitle: b.title,
          bookAuthor: b.author || 'Unknown Author',
          bookCover: b.coverUrl,
          bookHasLocalCover: b.hasLocalCover,
          text: q.text,
          note: q.note,
          page: q.page,
          color: 'yellow',
          createdAt: q.createdAt || b.addedAt || Date.now(),
          sourceType: 'quote',
        });
      });
    });

    return items.sort((a, b) => b.createdAt - a.createdAt);
  }, [books]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return allItems.filter((item) => {
      if (selectedColor !== 'all' && item.color !== selectedColor) return false;
      if (selectedBookId !== 'all' && item.bookId !== selectedBookId) return false;
      if (
        q &&
        !item.text.toLowerCase().includes(q) &&
        !(item.note || '').toLowerCase().includes(q) &&
        !item.bookTitle.toLowerCase().includes(q) &&
        !item.bookAuthor.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allItems, searchQuery, selectedColor, selectedBookId]);

  const booksWithCitations = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    allItems.forEach((item) => {
      const existing = map.get(item.bookId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.bookId, { id: item.bookId, title: item.bookTitle, count: 1 });
      }
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allItems]);

  const handleCopyCitation = async (item: UnifiedCitationItem) => {
    setOpenMenuId(null);
    const pagePart = item.page ? ` (p. ${item.page})` : '';
    const formatted = `“${item.text}” — ${item.bookAuthor}, ${item.bookTitle}${pagePart}`;
    try {
      await navigator.clipboard.writeText(formatted);
      showToast('Formatted citation copied ✓');
    } catch {
      showToast('Could not copy citation');
    }
  };

  const handleExportMarkdown = () => {
    const dateStr = new Date().toISOString().split('T')[0];
    let md = `# Pushtak-Hub Quotes & Reflections Vault (${dateStr})\n\n`;
    md += `Total Citations: ${filteredItems.length}\n\n---\n\n`;
    filteredItems.forEach((item) => {
      const cat = COLOR_CATEGORIES.find((c) => c.id === item.color)?.label || 'Quote';
      const pagePart = item.page ? ` · Page ${item.page}` : '';
      md += `### ${item.bookTitle} — *${item.bookAuthor}*\n`;
      md += `> “${item.text}”\n\n`;
      if (item.note) {
        md += `- **Reflection & Summary:** ${item.note}\n`;
      }
      md += `- **Category:** ${cat}${pagePart}\n\n`;
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pushtak_hub_quotes_${dateStr}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported quotes & notes to Markdown ✓');
  };

  const handleAddCitation = (e: React.FormEvent) => {
    e.preventDefault();
    const book = books.find((b) => b.id === targetBookId) || books[0];
    if (!book || !newText.trim()) return;

    const id = uid();
    const now = Date.now();
    const nextHighlight = {
      id,
      text: newText.trim(),
      note: newNote.trim() || undefined,
      page: newPage.trim() || undefined,
      color: newColor,
      createdAt: now,
      updatedAt: now,
    };
    const nextQuote = {
      id,
      text: newText.trim(),
      note: newNote.trim() || undefined,
      page: newPage.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };

    onUpdateBook({
      ...book,
      highlights: [nextHighlight, ...(book.highlights || [])],
      quotes: [nextQuote, ...(book.quotes || [])],
    });

    setNewText('');
    setNewNote('');
    setNewPage('');
    setIsAddOpen(false);
    showToast(`Saved quote to "${book.title}" ✓`);
  };

  const handleDeleteCitation = (item: UnifiedCitationItem) => {
    setOpenMenuId(null);
    const book = books.find((b) => b.id === item.bookId);
    if (!book) return;
    const nowMs = Date.now();
    onUpdateBook({
      ...book,
      highlights: (book.highlights || []).map((h) =>
        h.id === item.id ? { ...h, deletedAt: nowMs, updatedAt: nowMs } : h
      ),
      quotes: (book.quotes || []).map((q) =>
        q.id === item.id ? { ...q, deletedAt: nowMs, updatedAt: nowMs } : q
      ),
    });
    showToast('Removed citation');
  };

  return (
    <div className="absolute inset-0 z-30 bg-[var(--bg)] flex flex-col overflow-hidden select-none m3-animate-in">
      {openMenuId && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setOpenMenuId(null)}
          aria-hidden="true"
        />
      )}

      {/* Minimal M3 Top App Bar */}
      <header className="h-14 px-3 sm:px-6 bg-[var(--surface)]/92 backdrop-blur-md border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Library"
            className="w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[var(--amber)]" />
          </button>
          <div className="min-w-0">
            <h1 className="font-serif-title font-semibold text-base sm:text-lg text-[var(--text)] truncate leading-tight">
              Quotes &amp; Reflections
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {allItems.length} citations across {booksWithCitations.length} books
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {filteredItems.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              title="Export quotes to Markdown"
              className="w-9 sm:w-auto sm:px-3 h-8 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span className="hidden sm:inline">Export</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsAddOpen(!isAddOpen)}
            className="px-3.5 h-8 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap"
          >
            {isAddOpen ? <X className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
            <span>{isAddOpen ? 'Close' : 'Add Quote'}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6 py-3.5 sm:py-5 pb-28 md:pb-10 space-y-3.5">
        <div className="max-w-6xl mx-auto space-y-3.5">
          {/* Unified Filter & Search Row */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search quotes, notes, books, or authors..."
                  className="w-full h-9 pl-8 pr-8 rounded-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={selectedBookId}
                onChange={(e) => setSelectedBookId(e.target.value)}
                className="h-9 bg-[var(--surface)] border border-[var(--border)] rounded-full px-3.5 text-xs text-[var(--text)] outline-none cursor-pointer sm:max-w-[220px]"
              >
                <option value="all">All Books ({allItems.length})</option>
                {booksWithCitations.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.count})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {COLOR_CATEGORIES.map((cat) => {
                const isActive = selectedColor === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedColor(cat.id)}
                    className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      isActive
                        ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-semibold'
                        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isActive ? 'bg-[var(--amber-contrast)]' : cat.dot
                      }`}
                    />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Inline Add Citation Drawer */}
          {isAddOpen && (
            <form
              onSubmit={handleAddCitation}
              className="m3-animate-in p-4 rounded-[20px] bg-[var(--surface)] border border-[var(--amber)]/40 shadow-sm space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="font-serif-title font-semibold text-sm text-[var(--amber)] flex items-center gap-1.5">
                  <QuoteIcon className="w-3.5 h-3.5" />
                  <span>New Quote &amp; Note</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={targetBookId}
                  onChange={(e) => setTargetBookId(e.target.value)}
                  className="sm:col-span-2 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                >
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} — {b.author || 'Unknown'}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newPage}
                  onChange={(e) => setNewPage(e.target.value)}
                  placeholder="Page / Chapter (optional)"
                  className="bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 py-2 text-xs text-[var(--text)] outline-none"
                />
              </div>

              <textarea
                rows={3}
                required
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="Quote or passage..."
                className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 text-xs text-[var(--text)] outline-none resize-none"
              />

              <textarea
                rows={2}
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Your summary, note, or reflection (optional)..."
                className="w-full bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] rounded-xl p-3 text-xs text-[var(--text)] outline-none resize-none"
              />

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {COLOR_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNewColor(c.id as HighlightColor)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium border flex items-center gap-1.5 cursor-pointer ${
                        newColor === c.id
                          ? 'bg-[var(--surface3)] border-[var(--amber)] text-[var(--text)] font-semibold'
                          : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text3)]'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                      <span>{c.label}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs cursor-pointer"
                >
                  Save Citation
                </button>
              </div>
            </form>
          )}

          {/* Citations Grid */}
          {filteredItems.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                <QuoteIcon className="w-5 h-5 text-[var(--amber)]" />
              </div>
              <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
                No quotes or reflections yet
              </h3>
              <p className="text-xs text-[var(--text3)] max-w-md">
                Save passages from your books or tap Add Quote to build your cross-book vault.
              </p>
              <button
                type="button"
                onClick={() => setIsAddOpen(true)}
                className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs cursor-pointer"
              >
                Add First Quote
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredItems.map((item) => {
                const cat =
                  COLOR_CATEGORIES.find((c) => c.id === item.color) || COLOR_CATEGORIES[1];
                const sourceBook = books.find((b) => b.id === item.bookId);
                const menuKey = `${item.bookId}_${item.id}`;
                const isMenuOpen = openMenuId === menuKey;

                return (
                  <div
                    key={menuKey}
                    className={`relative p-3.5 sm:p-4 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 flex flex-col justify-between gap-2.5 transition-colors ${
                      isMenuOpen ? 'z-30' : ''
                    }`}
                  >
                    <div className="space-y-2">
                      {/* Top Row: Unboxed Category + Page + 3-Dot Overflow */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums">
                          <span className={`w-2 h-2 rounded-full ${cat.dot}`} />
                          <span className="font-medium text-[var(--text2)]">{cat.label}</span>
                          {item.page && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">p. {item.page}</span>
                            </>
                          )}
                        </div>

                        <div className="relative shrink-0">
                          <button
                            type="button"
                            aria-label="Quote actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(isMenuOpen ? null : menuKey);
                            }}
                            className="w-7 h-7 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-8 z-30 min-w-[152px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
                            >
                              <button
                                type="button"
                                onClick={() => handleCopyCitation(item)}
                                className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                                <span>Copy citation</span>
                              </button>
                              {sourceBook && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onSelectBook(sourceBook);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5 text-[var(--amber)]" />
                                  <span>Open book</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteCitation(item)}
                                className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete quote</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Quote Passage */}
                      <p className="font-serif-title text-[15px] text-[var(--text)] leading-relaxed">
                        “{item.text}”
                      </p>

                      {/* Note / Reflection */}
                      {item.note && (
                        <div className="p-2.5 rounded-xl bg-[var(--surface2)]/80 text-xs text-[var(--text2)] leading-relaxed whitespace-pre-wrap">
                          <span className="font-semibold text-[var(--amber)] mr-1">Note:</span>
                          {item.note}
                        </div>
                      )}
                    </div>

                    {/* Source Book Footer */}
                    <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (sourceBook) onSelectBook(sourceBook);
                        }}
                        className="flex items-center gap-2 min-w-0 text-left group cursor-pointer"
                      >
                        <QuoteBookThumb
                          bookId={item.bookId}
                          coverUrl={item.bookCover}
                          hasLocalCover={item.bookHasLocalCover}
                          title={item.bookTitle}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-xs text-[var(--text)] group-hover:text-[var(--amber)] truncate">
                            {item.bookTitle}
                          </div>
                          <div className="text-[10px] text-[var(--text3)] truncate">
                            {item.bookAuthor}
                          </div>
                        </div>
                      </button>

                      <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums shrink-0">
                        {new Date(item.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
