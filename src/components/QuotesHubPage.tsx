import React, { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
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
  FileText,
  Pin,
  SlidersHorizontal,
  Hash,
} from 'lucide-react';
import { Book, HighlightColor, Shelf } from '../types/book';
import { uid } from '../utils/storage';
import { useBookCover } from '../utils/fileStore';
import {
  buildUnifiedVaultItems,
  countMarkdownWords,
  filterUnifiedVaultItems,
  migrateBookLegacyNotes,
  sanitizeMarkdownExcerpt,
  UnifiedVaultItem,
  VaultDateRange,
} from '../utils/bookNotes';
import { VirtualizedCollection, getTwoColCardLayout } from './VirtualizedCollection';

export type QuotesHubViewMode = 'all_notes' | 'quotes';

interface QuotesHubPageProps {
  onBack: () => void;
  books: Book[];
  shelves?: Shelf[];
  onUpdateBook: (updated: Book) => void;
  onSelectBook: (
    book: Book,
    options?: { initialTab?: 'track' | 'notes' | 'quotes' | 'about'; initialNoteId?: string }
  ) => void;
  showToast: (msg: string) => void;
  isActive?: boolean;
  initialView?: QuotesHubViewMode;
  initialEntryTypeFilter?: 'all' | 'note' | 'quote';
  filterRequestKey?: number;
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
          width={24}
          height={36}
          loading="lazy"
          decoding="async"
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

const DATE_RANGE_OPTIONS: Array<{ id: VaultDateRange; label: string }> = [
  { id: 'all', label: 'Any date' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'year', label: 'This year' },
];

const VaultEntryCard: React.FC<{
  item: UnifiedVaultItem;
  sourceBook?: Book;
  isMenuOpen: boolean;
  onToggleMenu: (menuKey: string) => void;
  onCloseMenu: () => void;
  onCopyItem: (item: UnifiedVaultItem) => void;
  onSelectBook: QuotesHubPageProps['onSelectBook'];
  onDeleteItem: (item: UnifiedVaultItem) => void;
  onSelectTag: (tag: string) => void;
}> = memo(({
  item,
  sourceBook,
  isMenuOpen,
  onToggleMenu,
  onCloseMenu,
  onCopyItem,
  onSelectBook,
  onDeleteItem,
  onSelectTag,
}) => {
  const isNote = item.entryType === 'note';
  const cat = COLOR_CATEGORIES.find((c) => c.id === item.color) || COLOR_CATEGORIES[1];
  const menuKey = `${item.entryType}_${item.bookId}_${item.id}`;
  const noteExcerpt = useMemo(
    () => (isNote ? sanitizeMarkdownExcerpt(item.text, 220) : ''),
    [isNote, item.text]
  );
  const noteWords = useMemo(
    () => (isNote ? countMarkdownWords(item.text) : 0),
    [isNote, item.text]
  );

  const handleOpenTarget = () => {
    if (!sourceBook) return;
    if (isNote) {
      onSelectBook(sourceBook, { initialTab: 'notes', initialNoteId: item.id });
    } else {
      onSelectBook(sourceBook, { initialTab: 'quotes' });
    }
  };

  return (
    <div
      className={`m3-list-item-enter relative p-3.5 sm:p-4 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 flex flex-col justify-between gap-2.5 transition-colors h-full ${
        isMenuOpen ? 'z-30' : ''
      }`}
    >
      <div className="space-y-2">
        {/* Top Row: Unboxed Metadata + Overflow Menu */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] tabular-nums min-w-0 truncate">
            {isNote ? (
              <>
                <FileText className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                <span className="font-semibold text-[var(--text2)]">Markdown Note</span>
                {item.pinned && <Pin className="w-3 h-3 text-[var(--amber)] shrink-0" />}
                {item.chapter && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.chapter}</span>
                  </>
                )}
                {item.page && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">p. {item.page}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono">{noteWords}w</span>
              </>
            ) : (
              <>
                <span className={`w-2 h-2 rounded-full ${cat.dot} shrink-0`} />
                <span className="font-medium text-[var(--text2)]">{cat.label}</span>
                {item.page && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">p. {item.page}</span>
                  </>
                )}
              </>
            )}
          </div>

          <div className="relative shrink-0">
            <button
              type="button"
              aria-label="Entry actions"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMenu(menuKey);
              }}
              className="w-7 h-7 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>

            {isMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-8 z-30 min-w-[160px] rounded-2xl bg-[var(--surface)] border border-[var(--border2)] shadow-xl p-1 text-xs m3-animate-in"
              >
                <button
                  type="button"
                  onClick={() => onCopyItem(item)}
                  className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>{isNote ? 'Copy markdown' : 'Copy citation'}</span>
                </button>
                {sourceBook && (
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMenu();
                      handleOpenTarget();
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-[var(--text)] hover:bg-[var(--surface2)] flex items-center gap-2 font-medium cursor-pointer"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--amber)]" />
                    <span>{isNote ? 'Open note' : 'Open book'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteItem(item)}
                  className="w-full px-3 py-2 rounded-xl text-left text-red-500 hover:bg-red-500/10 flex items-center gap-2 font-medium cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isNote ? 'Delete note' : 'Delete quote'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Body */}
        {isNote ? (
          <button
            type="button"
            onClick={handleOpenTarget}
            className="block w-full text-left space-y-1 cursor-pointer group"
          >
            <h3 className="font-serif-title font-bold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] line-clamp-1">
              {item.title}
            </h3>
            <p className="text-xs text-[var(--text2)] leading-relaxed line-clamp-3">
              {noteExcerpt || 'Empty markdown note'}
            </p>
          </button>
        ) : (
          <>
            <p className="font-serif-title text-[15px] text-[var(--text)] leading-relaxed">
              “{item.text}”
            </p>
            {item.reflection && (
              <div className="p-2.5 rounded-xl bg-[var(--surface2)]/80 text-xs text-[var(--text2)] leading-relaxed whitespace-pre-wrap">
                <span className="font-semibold text-[var(--amber)] mr-1">Note:</span>
                {item.reflection}
              </div>
            )}
          </>
        )}

        {/* Interactive #tags */}
        {item.tags.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[11px]">
            {item.tags.slice(0, 5).map((tag) => (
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
      </div>

      {/* Source Book Footer */}
      <div className="pt-2 border-t border-[var(--border)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleOpenTarget}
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
            <div className="text-[10px] text-[var(--text3)] truncate">{item.bookAuthor}</div>
          </div>
        </button>

        <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums shrink-0">
          {new Date(item.updatedAt).toLocaleDateString()}
        </span>
      </div>
    </div>
  );
});

VaultEntryCard.displayName = 'VaultEntryCard';

export const QuotesHubPage: React.FC<QuotesHubPageProps> = ({
  onBack,
  books,
  shelves = [],
  onUpdateBook,
  onSelectBook,
  showToast,
  isActive = true,
  initialView = 'all_notes',
  initialEntryTypeFilter = 'all',
  filterRequestKey = 0,
}) => {
  const [viewMode, setViewMode] = useState<QuotesHubViewMode>(initialView);
  const [entryTypeFilter, setEntryTypeFilter] = useState<'all' | 'note' | 'quote'>(initialEntryTypeFilter);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setViewMode(initialView);
    setEntryTypeFilter(initialEntryTypeFilter);
  }, [initialView, initialEntryTypeFilter, filterRequestKey]);
  const [selectedColor, setSelectedColor] = useState<HighlightColor | 'all'>('all');
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [selectedAuthor, setSelectedAuthor] = useState<string>('all');
  const [selectedShelfId, setSelectedShelfId] = useState<string>('all');
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [selectedDateRange, setSelectedDateRange] = useState<VaultDateRange>('all');
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Add Citation Form state
  const [targetBookId, setTargetBookId] = useState<string>(() => books[0]?.id || '');
  const [newText, setNewText] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newPage, setNewPage] = useState('');
  const [newColor, setNewColor] = useState<HighlightColor>('yellow');

  const bookById = useMemo(() => {
    const map = new Map<string, Book>();
    for (const b of books) map.set(b.id, b);
    return map;
  }, [books]);

  useEffect(() => {
    if (!targetBookId && books[0]?.id) {
      setTargetBookId(books[0].id);
    }
  }, [books, targetBookId]);

  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        if (openMenuId) setOpenMenuId(null);
        else onBack();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, openMenuId, onBack]);

  // Single source of truth: build unified notes & quotes directly from books
  const allVaultItems = useMemo(() => buildUnifiedVaultItems(books), [books]);

  const quoteOnlyCount = useMemo(
    () => allVaultItems.filter((i) => i.entryType === 'quote').length,
    [allVaultItems]
  );

  const noteOnlyCount = useMemo(
    () => allVaultItems.filter((i) => i.entryType === 'note').length,
    [allVaultItems]
  );

  const customShelves = useMemo(
    () => shelves.filter((s) => !s.deletedAt && !s.isSmart),
    [shelves]
  );

  const smartShelves = useMemo(
    () => shelves.filter((s) => !s.deletedAt && Boolean(s.isSmart)),
    [shelves]
  );

  const booksInVault = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const item of allVaultItems) {
      if (viewMode === 'quotes' && item.entryType !== 'quote') continue;
      const existing = map.get(item.bookId);
      if (existing) existing.count += 1;
      else map.set(item.bookId, { id: item.bookId, title: item.bookTitle, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allVaultItems, viewMode]);

  const authorsInVault = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of allVaultItems) {
      if (viewMode === 'quotes' && item.entryType !== 'quote') continue;
      map.set(item.bookAuthor, (map.get(item.bookAuthor) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [allVaultItems, viewMode]);

  const tagsInVault = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of allVaultItems) {
      for (const tag of item.tags) {
        map.set(tag, (map.get(tag) || 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [allVaultItems]);

  const filteredItems = useMemo(() => {
    return filterUnifiedVaultItems(
      allVaultItems,
      {
        searchQuery,
        entryType: viewMode === 'quotes' ? 'quote' : entryTypeFilter,
        bookId: selectedBookId,
        author: selectedAuthor,
        shelfId: selectedShelfId,
        listId: selectedListId,
        tag: selectedTag,
        dateRange: selectedDateRange,
        color: viewMode === 'quotes' ? selectedColor : 'all',
      },
      shelves
    );
  }, [
    allVaultItems,
    searchQuery,
    viewMode,
    entryTypeFilter,
    selectedBookId,
    selectedAuthor,
    selectedShelfId,
    selectedListId,
    selectedTag,
    selectedDateRange,
    selectedColor,
    shelves,
  ]);

  const activeAdvancedFilterCount = [
    selectedBookId !== 'all',
    selectedAuthor !== 'all',
    selectedShelfId !== 'all',
    selectedListId !== 'all',
    selectedTag !== 'all',
    selectedDateRange !== 'all',
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSearchQuery('');
    setEntryTypeFilter('all');
    setSelectedColor('all');
    setSelectedBookId('all');
    setSelectedAuthor('all');
    setSelectedShelfId('all');
    setSelectedListId('all');
    setSelectedTag('all');
    setSelectedDateRange('all');
  };

  const handleCopyItem = useCallback(async (item: UnifiedVaultItem) => {
    setOpenMenuId(null);
    const formatted =
      item.entryType === 'note'
        ? `# ${item.title}\n*${item.bookTitle} — ${item.bookAuthor}*\n\n${item.text}`
        : `“${item.text}” — ${item.bookAuthor}, ${item.bookTitle}${
            item.page ? ` (p. ${item.page})` : ''
          }`;
    try {
      await navigator.clipboard.writeText(formatted);
      showToast(item.entryType === 'note' ? 'Markdown note copied' : 'Formatted citation copied');
    } catch {
      showToast('Could not copy');
    }
  }, [showToast]);

  const handleExportMarkdown = () => {
    const dateStr = new Date().toISOString().split('T')[0];
    let md = `# Pustak Hub Notes & Quotes Vault (${dateStr})\n\n`;
    md += `Total Entries: ${filteredItems.length}\n\n---\n\n`;
    filteredItems.forEach((item) => {
      if (item.entryType === 'note') {
        const meta = [item.chapter, item.page ? `p. ${item.page}` : ''].filter(Boolean).join(' · ');
        md += `## ${item.title} — *${item.bookTitle}*\n`;
        if (meta) md += `*${meta}*\n\n`;
        md += `${item.text}\n\n---\n\n`;
      } else {
        const cat = COLOR_CATEGORIES.find((c) => c.id === item.color)?.label || 'Quote';
        const pagePart = item.page ? ` · Page ${item.page}` : '';
        md += `### ${item.bookTitle} — *${item.bookAuthor}*\n`;
        md += `> “${item.text}”\n\n`;
        if (item.reflection) {
          md += `- **Reflection:** ${item.reflection}\n`;
        }
        md += `- **Category:** ${cat}${pagePart}\n\n`;
      }
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pushtak_hub_notes_${dateStr}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported notes & quotes to Markdown');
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
    showToast(`Saved quote to "${book.title}"`);
  };

  const handleDeleteItem = useCallback((item: UnifiedVaultItem) => {
    setOpenMenuId(null);
    const book = bookById.get(item.bookId);
    if (!book) return;
    const nowMs = Date.now();

    if (item.entryType === 'note') {
      const migratedBook = migrateBookLegacyNotes(book, nowMs).book;
      onUpdateBook({
        ...migratedBook,
        noteItems: (migratedBook.noteItems || []).map((n) =>
          n.id === item.id ? { ...n, deletedAt: nowMs, updatedAt: nowMs } : n
        ),
        updatedAt: nowMs,
      });
      showToast('Note deleted');
      return;
    }

    onUpdateBook({
      ...book,
      highlights: (book.highlights || []).map((h) =>
        h.id === item.id ? { ...h, deletedAt: nowMs, updatedAt: nowMs } : h
      ),
      quotes: (book.quotes || []).map((q) =>
        q.id === item.id ? { ...q, deletedAt: nowMs, updatedAt: nowMs } : q
      ),
    });
    showToast('Removed quote');
  }, [bookById, onUpdateBook, showToast]);

  const handleToggleMenu = useCallback((menuKey: string) => {
    setOpenMenuId((prev) => (prev === menuKey ? null : menuKey));
  }, []);

  const handleCloseMenu = useCallback(() => {
    setOpenMenuId(null);
  }, []);

  const handleSelectTag = useCallback((tag: string) => {
    setViewMode('all_notes');
    setSelectedTag((prev) => (prev === tag ? 'all' : tag));
  }, []);

  return (
    <div className="absolute inset-0 z-30 bg-[var(--bg)] flex flex-col overflow-hidden select-none m3-animate-in">
      {openMenuId && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setOpenMenuId(null)}
          aria-hidden="true"
        />
      )}

      {/* Top App Bar */}
      <header className="h-14 px-3 sm:px-6 bg-[var(--surface)] border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0 z-30">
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
              {viewMode === 'all_notes' ? 'All Notes & Quotes' : 'Quotes & Reflections'}
            </h1>
            <p className="text-[11px] text-[var(--text3)] tabular-nums truncate">
              {noteOnlyCount} notes · {quoteOnlyCount} quotes across {booksInVault.length} books
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {filteredItems.length > 0 && (
            <button
              type="button"
              onClick={handleExportMarkdown}
              title="Export visible entries to Markdown"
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
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6 py-3.5 sm:py-5 pb-28 md:pb-10 space-y-3.5"
      >
        <div className="max-w-6xl mx-auto space-y-3.5">
          {/* Mode Tabs: All Notes vs Quotes */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
              <button
                type="button"
                onClick={() => setViewMode('all_notes')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  viewMode === 'all_notes'
                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                    : 'text-[var(--text2)] hover:text-[var(--text)]'
                }`}
              >
                All Notes ({allVaultItems.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('quotes')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  viewMode === 'quotes'
                    ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                    : 'text-[var(--text2)] hover:text-[var(--text)]'
                }`}
              >
                Quotes ({quoteOnlyCount})
              </button>
            </div>

            {viewMode === 'all_notes' && (
              <div className="flex items-center gap-1.5">
                {(['all', 'note', 'quote'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setEntryTypeFilter(kind)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      entryTypeFilter === kind
                        ? 'bg-[var(--surface3)] text-[var(--text)] border border-[var(--amber)]/50'
                        : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text3)] hover:text-[var(--text)]'
                    }`}
                  >
                    {kind === 'all' ? 'Notes & Quotes' : kind === 'note' ? `Notes (${noteOnlyCount})` : `Quotes (${quoteOnlyCount})`}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search & Filter Trigger */}
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text3)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search notes, quotes, #tags, books, chapters, or authors..."
                  className="w-full h-9 pl-8 pr-8 rounded-xl bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-xs text-[var(--text)] placeholder-[var(--text3)] outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter by book"
                  value={selectedBookId}
                  onChange={(e) => setSelectedBookId(e.target.value)}
                  className="h-9 bg-[var(--surface)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer sm:max-w-[200px] flex-1 sm:flex-initial"
                >
                  <option value="all">All Books</option>
                  {booksInVault.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.count})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setShowFiltersPanel((v) => !v)}
                  className={`h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    showFiltersPanel || activeAdvancedFilterCount > 0
                      ? 'bg-[var(--amber)]/15 border-[var(--amber)]/50 text-[var(--amber)]'
                      : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Filters</span>
                  {activeAdvancedFilterCount > 0 && (
                    <span className="font-mono text-[11px]">{activeAdvancedFilterCount}</span>
                  )}
                </button>
              </div>
            </div>

            {/* Extended Filters Grid: Author · Shelf · List · Tag · Date */}
            {(showFiltersPanel || activeAdvancedFilterCount > 0) && (
              <div className="p-3 rounded-2xl bg-[var(--surface)] border border-[var(--border)] space-y-2.5 m3-animate-in">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  <select
                    aria-label="Filter by author"
                    value={selectedAuthor}
                    onChange={(e) => setSelectedAuthor(e.target.value)}
                    className="h-9 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer"
                  >
                    <option value="all">All Authors</option>
                    {authorsInVault.map(([author, count]) => (
                      <option key={author} value={author}>
                        {author} ({count})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by shelf"
                    value={selectedShelfId}
                    onChange={(e) => setSelectedShelfId(e.target.value)}
                    className="h-9 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer"
                  >
                    <option value="all">All Shelves</option>
                    {customShelves.map((shelf) => (
                      <option key={shelf.id} value={shelf.id}>
                        {shelf.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by list"
                    value={selectedListId}
                    onChange={(e) => setSelectedListId(e.target.value)}
                    className="h-9 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer"
                  >
                    <option value="all">All Lists</option>
                    <option value="favorites">Favorites</option>
                    <option value="status:reading">Reading Now</option>
                    <option value="status:completed">Have Read</option>
                    <option value="status:planned">To Read</option>
                    <option value="status:paused">On Hold</option>
                    {smartShelves.map((smart) => (
                      <option key={smart.id} value={`smart:${smart.id}`}>
                        {smart.name}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by tag"
                    value={selectedTag}
                    onChange={(e) => setSelectedTag(e.target.value)}
                    className="h-9 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer"
                  >
                    <option value="all">All #tags</option>
                    {tagsInVault.map(([tag, count]) => (
                      <option key={tag} value={tag}>
                        #{tag} ({count})
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by date"
                    value={selectedDateRange}
                    onChange={(e) => setSelectedDateRange(e.target.value as VaultDateRange)}
                    className="h-9 bg-[var(--surface2)] border border-[var(--border)] rounded-xl px-3 text-xs text-[var(--text)] outline-none cursor-pointer"
                  >
                    {DATE_RANGE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {activeAdvancedFilterCount > 0 && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[var(--text3)] tabular-nums">
                      Showing {filteredItems.length} matching {filteredItems.length === 1 ? 'entry' : 'entries'}
                    </span>
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="text-[var(--amber)] font-semibold hover:underline cursor-pointer"
                    >
                      Clear all filters
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Quick Tag Chips in All Notes mode */}
            {viewMode === 'all_notes' && tagsInVault.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {tagsInVault.slice(0, 12).map(([tag, count]) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag((prev) => (prev === tag ? 'all' : tag))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                          : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Hash className="w-3 h-3" />
                      <span>{tag}</span>
                      <span className="opacity-70 font-mono">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Color Categories Row in Quotes mode */}
            {viewMode === 'quotes' && (
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {COLOR_CATEGORIES.map((cat) => {
                  const active = selectedColor === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedColor(cat.id)}
                      className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)] font-semibold'
                          : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          active ? 'bg-[var(--amber-contrast)]' : cat.dot
                        }`}
                      />
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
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

          {/* Unified Virtualized Vault Feed */}
          {filteredItems.length === 0 ? (
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[22px] py-14 px-6 text-center flex flex-col items-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center">
                {viewMode === 'all_notes' ? (
                  <FileText className="w-5 h-5 text-[var(--amber)]" />
                ) : (
                  <QuoteIcon className="w-5 h-5 text-[var(--amber)]" />
                )}
              </div>
              <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
                {allVaultItems.length === 0
                  ? 'No notes or quotes yet'
                  : 'No entries match these filters'}
              </h3>
              <p className="text-xs text-[var(--text3)] max-w-md">
                {allVaultItems.length === 0
                  ? 'Write Markdown notes inside any book or save passages to build your cross-book vault.'
                  : 'Try clearing a tag, author, shelf, date, or search filter.'}
              </p>
              {activeAdvancedFilterCount > 0 || searchQuery ? (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-4 py-2 rounded-full bg-[var(--surface2)] text-[var(--text)] font-semibold text-xs cursor-pointer"
                >
                  Reset Filters
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddOpen(true)}
                  className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-xs cursor-pointer"
                >
                  Add First Quote
                </button>
              )}
            </div>
          ) : (
            <VirtualizedCollection
              items={filteredItems}
              scrollElementRef={scrollContainerRef}
              mode="grid"
              estimateRowHeight={196}
              getLayout={getTwoColCardLayout}
              unvirtualizedClassName="grid grid-cols-1 md:grid-cols-2 gap-3"
              getItemKey={(item) => `${item.entryType}_${item.bookId}_${item.id}`}
              isItemElevated={(item) => openMenuId === `${item.entryType}_${item.bookId}_${item.id}`}
              renderItem={(item) => {
                const menuKey = `${item.entryType}_${item.bookId}_${item.id}`;
                return (
                  <VaultEntryCard
                    item={item}
                    sourceBook={bookById.get(item.bookId)}
                    isMenuOpen={openMenuId === menuKey}
                    onToggleMenu={handleToggleMenu}
                    onCloseMenu={handleCloseMenu}
                    onCopyItem={handleCopyItem}
                    onSelectBook={onSelectBook}
                    onDeleteItem={handleDeleteItem}
                    onSelectTag={handleSelectTag}
                  />
                );
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
