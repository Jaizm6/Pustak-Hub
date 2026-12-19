import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  GitMerge,
  Link2,
  ListChecks,
  Quote as QuoteIcon,
  RefreshCw,
  SkipForward,
  Star,
  StickyNote,
} from 'lucide-react';
import type { Book, BookStatus, Shelf } from '../types/book';
import { detectDuplicateGroups, type DuplicateConfidence, type DuplicateGroup } from '../utils/duplicateBooks';
import { logger } from '../utils/logger';

interface DuplicateBooksPanelProps {
  books: Book[];
  shelves: Shelf[];
  onMergeDuplicates?: (keepId: string, mergeIds: string[]) => Promise<void> | void;
  showToast?: (message: string) => void;
}

const STATUS_LABELS: Record<BookStatus, string> = {
  planned: 'To Read',
  reading: 'Reading',
  paused: 'On Hold',
  completed: 'Finished',
  abandoned: 'Abandoned',
};

const CONFIDENCE_STYLES: Record<DuplicateConfidence, string> = {
  'exact-isbn': 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  'exact-title-author': 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  'fuzzy-title-author': 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
};

function countActiveLinks(book: Book): number {
  const urls = new Set<string>();
  const addUrl = (raw?: string | null) => {
    const clean = raw?.trim().replace(/\/+$/, '').toLowerCase();
    if (clean) urls.add(clean);
  };
  for (const s of book.sources || []) {
    if (!s.deletedAt) addUrl(s.url);
  }
  addUrl(book.tgLink);
  addUrl(book.gdriveUrl);
  addUrl(book.pdfDriveUrl);
  return urls.size;
}

function countActiveNotes(book: Book): number {
  const items = (book.noteItems || []).filter((n) => !n.deletedAt && !n.purgedAt).length;
  const legacy = book.notes?.trim() ? 1 : 0;
  return items + legacy;
}

function countActiveQuotes(book: Book): number {
  return (book.quotes || []).filter((q) => !q.deletedAt && !q.purgedAt).length;
}

function getBookListNames(book: Book, shelves: Shelf[]): string[] {
  const names = new Set<string>();
  for (const s of book.shelves || []) {
    const trimmed = s?.trim();
    if (trimmed) names.add(trimmed);
  }
  for (const shelf of shelves) {
    if (shelf.deletedAt || shelf.purgedAt) continue;
    if (Array.isArray(shelf.items) && shelf.items.some((it) => !it.deletedAt && !it.purgedAt && it.bookId === book.id)) {
      names.add(shelf.name);
    }
  }
  return Array.from(names);
}

export const DuplicateBooksPanel: React.FC<DuplicateBooksPanelProps> = ({
  books,
  shelves,
  onMergeDuplicates,
  showToast,
}) => {
  const [scanNonce, setScanNonce] = useState(0);
  const [selectedKeepByGroup, setSelectedKeepByGroup] = useState<Record<string, string>>({});
  const [skippedGroupIds, setSkippedGroupIds] = useState<Record<string, true>>({});
  const [showSkipped, setShowSkipped] = useState(false);
  const [mergingGroupId, setMergingGroupId] = useState<string | null>(null);
  const lastLoggedKeyRef = useRef<string>('');

  const groups = useMemo<DuplicateGroup[]>(() => {
    void scanNonce;
    return detectDuplicateGroups(books);
  }, [books, scanNonce]);

  const skippedCount = useMemo(
    () => groups.filter((g) => skippedGroupIds[g.id]).length,
    [groups, skippedGroupIds]
  );

  const visibleGroups = useMemo(
    () => (showSkipped ? groups : groups.filter((g) => !skippedGroupIds[g.id])),
    [groups, skippedGroupIds, showSkipped]
  );

  useEffect(() => {
    const duplicateCopiesCount = groups.reduce((acc, g) => acc + Math.max(0, g.books.length - 1), 0);
    const key = `${scanNonce}:${groups.length}:${duplicateCopiesCount}`;
    if (lastLoggedKeyRef.current === key) return;
    lastLoggedKeyRef.current = key;
    logger.info('ui', 'DUPLICATE_SCAN_DONE', 'Duplicate books scan completed', {
      groupsCount: groups.length,
      duplicateCopiesCount,
    });
  }, [groups, scanNonce]);

  const handleRescan = () => {
    setScanNonce((n) => n + 1);
    showToast?.('Library rescanned for duplicate books.');
  };

  const handleSelectKeep = (groupId: string, bookId: string) => {
    setSelectedKeepByGroup((prev) => ({ ...prev, [groupId]: bookId }));
  };

  const handleSkipGroup = (groupId: string) => {
    setSkippedGroupIds((prev) => ({ ...prev, [groupId]: true }));
  };

  const handleRestoreSkipped = () => {
    setSkippedGroupIds({});
    setShowSkipped(false);
  };

  const handleMergeGroup = async (group: DuplicateGroup) => {
    if (!onMergeDuplicates || mergingGroupId) return;
    const keepId = selectedKeepByGroup[group.id] || group.defaultKeepId;
    const mergeIds = group.books.map((b) => b.id).filter((id) => id !== keepId);
    if (mergeIds.length === 0) return;

    setMergingGroupId(group.id);
    try {
      await onMergeDuplicates(keepId, mergeIds);
      setSkippedGroupIds((prev) => {
        if (!prev[group.id]) return prev;
        const next = { ...prev };
        delete next[group.id];
        return next;
      });
    } finally {
      setMergingGroupId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[var(--surface2)] border border-[var(--border)] p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
              <Copy className="w-4 h-4 text-[var(--amber)] shrink-0" />
              <span>Duplicate book review</span>
            </div>
            <p className="text-xs text-[var(--text3)] leading-relaxed">
              Groups books with matching ISBN or similar title and first author. Nothing merges automatically — choose which copy to keep, skip a group, or undo right after merging.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRescan}
            className="m3-press shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Rescan
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text2)]">
          <span className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] font-semibold tabular-nums">
            {groups.length} {groups.length === 1 ? 'group' : 'groups'} found
          </span>
          {skippedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowSkipped((v) => !v)}
              className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] font-semibold text-[var(--amber)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              {showSkipped ? 'Hide skipped' : `Show skipped (${skippedCount})`}
            </button>
          )}
          {skippedCount > 0 && showSkipped && (
            <button
              type="button"
              onClick={handleRestoreSkipped}
              className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] font-semibold text-[var(--text2)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              Clear skipped
            </button>
          )}
        </div>
      </div>

      {visibleGroups.length === 0 ? (
        <div className="rounded-2xl bg-[var(--surface2)]/60 border border-[var(--border)] p-8 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
          <div className="text-sm font-bold text-[var(--text)]">
            {groups.length === 0 ? 'No duplicate books found' : 'All duplicate groups skipped'}
          </div>
          <p className="text-xs text-[var(--text3)] max-w-xs mx-auto">
            {groups.length === 0
              ? 'Your library has no matching ISBNs or close title/author copies right now.'
              : 'Use "Show skipped" above whenever you want to review skipped groups again.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleGroups.map((group) => {
            const keepId = selectedKeepByGroup[group.id] || group.defaultKeepId;
            const isMerging = mergingGroupId === group.id;
            const isSkipped = Boolean(skippedGroupIds[group.id]);

            return (
              <section
                key={group.id}
                className="rounded-2xl bg-[var(--surface2)] border border-[var(--border)] p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${CONFIDENCE_STYLES[group.confidence]}`}
                    >
                      {group.confidenceLabel} · {group.confidenceScore}%
                    </span>
                    <span className="text-xs text-[var(--text3)] truncate">{group.reason}</span>
                    {isSkipped && (
                      <span className="text-[11px] font-semibold text-[var(--text3)]">(Skipped)</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--text3)]">
                    {group.books.length} copies
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {group.books.map((book) => {
                    const isSelectedKeep = book.id === keepId;
                    const linksCount = countActiveLinks(book);
                    const notesCount = countActiveNotes(book);
                    const quotesCount = countActiveQuotes(book);
                    const listNames = getBookListNames(book, shelves);
                    const progressText =
                      book.totalPages > 0
                        ? `${book.pagesRead || 0}/${book.totalPages} pp`
                        : `${book.pagesRead || 0} pp`;

                    return (
                      <button
                        key={book.id}
                        type="button"
                        onClick={() => handleSelectKeep(group.id, book.id)}
                        className={`text-left rounded-xl p-3 border transition-colors cursor-pointer space-y-2 ${
                          isSelectedKeep
                            ? 'bg-[var(--surface)] border-[var(--amber)] ring-1 ring-[var(--amber)]/40'
                            : 'bg-[var(--surface)]/70 border-[var(--border)] hover:border-[var(--border2)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[var(--text)] leading-snug line-clamp-2">
                              {book.title}
                            </div>
                            <div className="text-xs text-[var(--text3)] truncate mt-0.5">
                              {book.author || 'Unknown author'}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                              isSelectedKeep
                                ? 'bg-[var(--amber)] text-[var(--amber-contrast)] border-transparent'
                                : 'bg-[var(--surface2)] text-[var(--text3)] border-[var(--border)]'
                            }`}
                          >
                            {isSelectedKeep ? 'Keep' : 'Select'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text2)]">
                          <span className="font-semibold">{STATUS_LABELS[book.status]}</span>
                          <span className="font-mono tabular-nums">{progressText}</span>
                          {book.rating > 0 && (
                            <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                              <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                              {book.rating}
                            </span>
                          )}
                          {book.isbn && (
                            <span className="font-mono text-[10.5px] text-[var(--text3)]">
                              ISBN {book.isbn}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--text3)] pt-1 border-t border-[var(--border)]/70">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Link2 className="w-3 h-3 shrink-0" />
                            {linksCount} {linksCount === 1 ? 'link' : 'links'}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <StickyNote className="w-3 h-3 shrink-0" />
                            {notesCount} {notesCount === 1 ? 'note' : 'notes'}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <QuoteIcon className="w-3 h-3 shrink-0" />
                            {quotesCount} {quotesCount === 1 ? 'quote' : 'quotes'}
                          </span>
                          <span className="inline-flex items-center gap-1 tabular-nums truncate">
                            <ListChecks className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {listNames.length > 0 ? listNames.join(', ') : 'No lists'}
                            </span>
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSkipGroup(group.id)}
                    disabled={isMerging || isSkipped}
                    className="m3-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    Skip
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleMergeGroup(group)}
                    disabled={!onMergeDuplicates || isMerging}
                    className="m3-press inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer"
                  >
                    <GitMerge className="w-3.5 h-3.5" />
                    {isMerging ? 'Merging...' : 'Merge selected'}
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
