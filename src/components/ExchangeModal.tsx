import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  Download,
  FileArchive,
  FileCode2,
  FileText,
  FolderOutput,
  Quote as QuoteIcon,
  Share2,
  Upload,
  X,
} from 'lucide-react';
import type { Book, Shelf } from '../types/book';
import {
  EXCHANGE_SCHEMA_VERSION,
  MAX_EXCHANGE_FILE_BYTES,
  applyExchangeImportToLibrary,
  buildExchangeJsonBundle,
  prepareExchangeImport,
  type ExchangeExportScope,
  type ExchangeImportCommitResult,
  type ExchangeImportPreviewResult,
} from '../utils/exchangeFormat';
import {
  deliverExchangePayload,
  extractExchangeFilesFromZip,
  generateExchangeExportPayload,
  type ExchangeExportFormat,
} from '../utils/exchangeZipAndShare';
import { logger } from '../utils/logger';
import type { ShowToastFn } from './UpdateProgressSheet';

export interface ExchangeCommitMeta {
  durationMs: number;
  addedNotes: number;
  addedQuotes: number;
  createdBooks: number;
  addedLists: number;
  skippedCount: number;
}

export interface ExchangePanelProps {
  books: readonly Book[];
  shelves?: readonly Shelf[];
  initialTab?: 'export' | 'import';
  scope?: ExchangeExportScope;
  allowImport?: boolean;
  onCommitImport?: (result: ExchangeImportCommitResult, meta: ExchangeCommitMeta) => Promise<void> | void;
  onDone?: () => void;
  showToast: ShowToastFn;
}

function formatByteLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function getScopeSummaryLabel(
  scope: ExchangeExportScope,
  books: readonly Book[],
  shelves: readonly Shelf[]
): string {
  if (scope.kind === 'note') {
    const book = books.find((b) => b.id === scope.bookId);
    const note = book?.noteItems?.find((n) => n.id === scope.noteId);
    return note?.title?.trim() || book?.title || 'Selected Note';
  }
  if (scope.kind === 'quote') {
    const book = books.find((b) => b.id === scope.bookId);
    return book ? `Quote from ${book.title}` : 'Selected Quote';
  }
  if (scope.kind === 'book') {
    const book = books.find((b) => b.id === scope.bookId);
    return book ? book.title : 'Selected Book';
  }
  if (scope.kind === 'shelf') {
    const shelf = shelves.find((s) => s.id === scope.shelfId);
    return shelf ? shelf.name : 'Selected Curated List';
  }
  return 'Entire Library';
}

export const ExchangePanel: React.FC<ExchangePanelProps> = ({
  books,
  shelves = [],
  initialTab = 'export',
  scope = { kind: 'all' },
  allowImport = true,
  onCommitImport,
  onDone,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>(initialTab);
  const [selectedFormat, setSelectedFormat] = useState<ExchangeExportFormat>(
    scope.kind === 'note' || scope.kind === 'quote' ? 'md' : 'zip'
  );
  const [isExporting, setIsExporting] = useState(false);

  // Import state
  const [isReadingImport, setIsReadingImport] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ExchangeImportPreviewResult | null>(null);
  const [selectedItemRowIds, setSelectedItemRowIds] = useState<Set<string>>(new Set());
  const [selectedListRowIds, setSelectedListRowIds] = useState<Set<string>>(new Set());
  const [isCommitting, setIsCommitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setSelectedFormat(scope.kind === 'note' || scope.kind === 'quote' ? 'md' : 'zip');
  }, [initialTab, scope]);

  const exportCounts = useMemo(() => {
    const bundle = buildExchangeJsonBundle({ books, shelves, scope });
    return {
      books: bundle.books.length,
      lists: bundle.lists.length,
      notes: bundle.notes.length,
      quotes: bundle.quotes.length,
    };
  }, [books, shelves, scope]);

  const scopeLabel = useMemo(
    () => getScopeSummaryLabel(scope, books, shelves),
    [scope, books, shelves]
  );

  const isSingleEntryScope = scope.kind === 'note' || scope.kind === 'quote';
  const hasAnyExportableContent =
    exportCounts.notes > 0 ||
    exportCounts.quotes > 0 ||
    exportCounts.lists > 0 ||
    (scope.kind !== 'note' && scope.kind !== 'quote' && exportCounts.books > 0);

  const handleRunExport = useCallback(
    async (mode: 'share' | 'save') => {
      if (isExporting) return;
      if (!hasAnyExportableContent) {
        showToast('Nothing to export in this selection yet.');
        return;
      }
      setIsExporting(true);
      const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
      try {
        const payload = await generateExchangeExportPayload({
          books,
          shelves,
          scope,
          format: selectedFormat,
        });
        if (
          typeof payload.data === 'string' &&
          !payload.data.trim() &&
          selectedFormat === 'md'
        ) {
          showToast('No notes or quotes to export as Markdown yet.');
          return;
        }
        const outcome = await deliverExchangePayload({
          payload,
          mode,
          shareTitle: `Pushtak-Hub · ${scopeLabel}`,
        });
        const durationMs = Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start
        );
        if (outcome === 'shared') {
          showToast(`Shared ${selectedFormat.toUpperCase()} (${formatByteLabel(payload.byteLength)})`);
          onDone?.();
        } else if (outcome === 'saved') {
          showToast(`Saved ${selectedFormat.toUpperCase()} (${formatByteLabel(payload.byteLength)})`);
          onDone?.();
        }
        logger.info('ui', 'EXCHANGE_EXPORT_DONE', 'Completed exchange export', {
          format: selectedFormat,
          mode,
          notesCount: exportCounts.notes,
          quotesCount: exportCounts.quotes,
          listsCount: exportCounts.lists,
          sizeBytes: payload.byteLength,
          durationMs,
        });
      } catch (err) {
        logger.error('ui', 'EXCHANGE_EXPORT_FAIL', 'Exchange export failed', {
          format: selectedFormat,
          mode,
          reason: err instanceof Error ? err.message : 'Export error',
        });
        showToast('Could not complete export on this device.');
      } finally {
        setIsExporting(false);
      }
    },
    [
      isExporting,
      hasAnyExportableContent,
      books,
      shelves,
      scope,
      selectedFormat,
      scopeLabel,
      exportCounts,
      showToast,
      onDone,
    ]
  );

  const handleImportFilesSelected = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      setImportError(null);
      setIsReadingImport(true);
      const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

      try {
        const files = Array.from(fileList).slice(0, 200);
        let jsonText: string | undefined;
        const markdownFiles: Array<{ name: string; content: string }> = [];

        for (const file of files) {
          if (file.size > MAX_EXCHANGE_FILE_BYTES) {
            throw new Error(`"${file.name}" exceeds the 15 MB safety limit.`);
          }
          const lower = file.name.toLowerCase();
          if (lower.endsWith('.zip')) {
            const buf = new Uint8Array(await file.arrayBuffer());
            const extracted = await extractExchangeFilesFromZip(buf);
            if (!jsonText && extracted.jsonText) {
              jsonText = extracted.jsonText;
            }
            markdownFiles.push(...extracted.markdownFiles);
          } else if (lower.endsWith('.json')) {
            jsonText = await file.text();
          } else {
            markdownFiles.push({
              name: file.name,
              content: await file.text(),
            });
          }
        }

        const result = prepareExchangeImport({
          jsonText,
          markdownFiles,
          existingBooks: books,
          existingShelves: shelves,
        });

        if (result.items.length === 0 && result.lists.length === 0 && result.errors.length === 0) {
          setImportError('No Pushtak-Hub notes, quotes, or exchange bundles were found in the selected file(s).');
          setPreview(null);
          return;
        }

        setPreview(result);
        setSelectedItemRowIds(
          new Set(result.items.filter((it) => it.included).map((it) => it.rowId))
        );
        setSelectedListRowIds(
          new Set(result.lists.filter((l) => l.included).map((l) => l.rowId))
        );

        logger.info('ui', 'EXCHANGE_IMPORT_PREVIEW', 'Prepared exchange import preview', {
          fileCount: files.length,
          newNotes: result.counts.newNotes,
          newQuotes: result.counts.newQuotes,
          duplicates: result.counts.duplicates,
          invalid: result.counts.invalid,
          durationMs: Math.round(
            (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start
          ),
        });
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Failed to read selected file(s).');
        setPreview(null);
      } finally {
        setIsReadingImport(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [books, shelves]
  );

  const selectedTotalCount = selectedItemRowIds.size + selectedListRowIds.size;

  const handleConfirmImport = useCallback(async () => {
    if (!preview || !onCommitImport || selectedTotalCount === 0 || isCommitting) return;
    setIsCommitting(true);
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const committed = applyExchangeImportToLibrary({
        existingBooks: books,
        existingShelves: shelves,
        preview,
        selectedItemRowIds,
        selectedListRowIds,
      });
      const durationMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start
      );
      await onCommitImport(committed, {
        durationMs,
        addedNotes: committed.addedNotes,
        addedQuotes: committed.addedQuotes,
        createdBooks: committed.createdBooks,
        addedLists: committed.addedLists,
        skippedCount: committed.skippedCount,
      });
      setPreview(null);
      setSelectedItemRowIds(new Set());
      setSelectedListRowIds(new Set());
      onDone?.();
    } catch {
      setImportError('Could not save imported items. Your existing library was not changed.');
    } finally {
      setIsCommitting(false);
    }
  }, [
    preview,
    onCommitImport,
    selectedTotalCount,
    isCommitting,
    books,
    shelves,
    selectedItemRowIds,
    selectedListRowIds,
    onDone,
  ]);

  const formatOptions: Array<{
    id: ExchangeExportFormat;
    label: string;
    subtitle: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    {
      id: 'md',
      label: 'Markdown (.md)',
      subtitle: isSingleEntryScope
        ? 'Single .md file with YAML front matter for JivanLekh & Obsidian'
        : 'Clean Markdown document(s) with YAML front matter',
      icon: FileText,
    },
    ...(!isSingleEntryScope
      ? [
          {
            id: 'zip' as const,
            label: 'Folder ZIP (.zip)',
            subtitle: 'notes/*.md, quotes/*.md, lists/*.md + schemaVersion 1 bundle.json',
            icon: FileArchive,
          },
          {
            id: 'json' as const,
            label: 'JSON Bundle (.json)',
            subtitle: `Portable schemaVersion ${EXCHANGE_SCHEMA_VERSION} bundle (book metadata only, no covers/text)`,
            icon: FileCode2,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {allowImport && (
        <div
          role="tablist"
          aria-label="Export or Import"
          className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-[var(--surface2)] border border-[var(--border)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            onClick={() => setActiveTab('export')}
            className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'export'
                ? 'bg-[var(--surface)] text-[var(--amber)] shadow-2xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <FolderOutput className="w-3.5 h-3.5" />
            <span>Export &amp; Share</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'import'}
            onClick={() => setActiveTab('import')}
            className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              activeTab === 'import'
                ? 'bg-[var(--surface)] text-[var(--amber)] shadow-2xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import Notes</span>
          </button>
        </div>
      )}

      {activeTab === 'export' ? (
        <div className="space-y-4">
          {/* Scope Summary */}
          <div className="rounded-2xl bg-[var(--surface2)]/70 border border-[var(--border)] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text)] truncate">
                {scopeLabel}
              </span>
              <span className="text-[11px] font-mono text-[var(--text3)] shrink-0">
                schema v{EXCHANGE_SCHEMA_VERSION}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="rounded-xl bg-[var(--surface)] py-2 px-2">
                <div className="text-sm font-bold text-[var(--amber)]">{exportCounts.notes}</div>
                <div className="text-[10.5px] text-[var(--text3)]">Notes</div>
              </div>
              <div className="rounded-xl bg-[var(--surface)] py-2 px-2">
                <div className="text-sm font-bold text-[var(--sage)]">{exportCounts.quotes}</div>
                <div className="text-[10.5px] text-[var(--text3)]">Quotes</div>
              </div>
              <div className="rounded-xl bg-[var(--surface)] py-2 px-2">
                <div className="text-sm font-bold text-sky-500">
                  {scope.kind === 'shelf' || scope.kind === 'all' ? exportCounts.lists : exportCounts.books}
                </div>
                <div className="text-[10.5px] text-[var(--text3)]">
                  {scope.kind === 'shelf' || scope.kind === 'all' ? 'Lists' : 'Books'}
                </div>
              </div>
            </div>
          </div>

          {/* Format Selection */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text2)] px-0.5">Choose Format</div>
            <div className="space-y-2">
              {formatOptions.map((opt) => {
                const Icon = opt.icon;
                const selected = selectedFormat === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedFormat(opt.id)}
                    className={`m3-press w-full min-h-[56px] p-3 rounded-2xl border text-left flex items-center gap-3 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--amber)]/12 border-[var(--amber)]'
                        : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--amber)]/45'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                          : 'bg-[var(--surface2)] text-[var(--text2)]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[var(--text)]">{opt.label}</div>
                      <div className="text-[11px] text-[var(--text3)] leading-snug mt-0.5">
                        {opt.subtitle}
                      </div>
                    </div>
                    {selected && <Check className="w-4 h-4 text-[var(--amber)] shrink-0 stroke-[2.5]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Buttons (44px touch targets) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={isExporting || !hasAnyExportableContent}
              onClick={() => void handleRunExport('share')}
              className="m3-press min-h-[44px] px-4 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Share2 className="w-4 h-4" />
              <span>{isExporting ? 'Preparing…' : 'Share to App'}</span>
            </button>

            <button
              type="button"
              disabled={isExporting || !hasAnyExportableContent}
              onClick={() => void handleRunExport('save')}
              className="m3-press min-h-[44px] px-4 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-[var(--amber)]" />
              <span>Save File</span>
            </button>
          </div>
        </div>
      ) : (
        /* ==================== IMPORT & PREVIEW TAB ==================== */
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--surface2)]/70 border border-dashed border-[var(--border2)] p-4 text-center space-y-3">
            <div className="space-y-1">
              <div className="text-xs font-bold text-[var(--text)]">
                Import Markdown Notes, Quotes, ZIP, or JSON Bundle
              </div>
              <p className="text-[11px] text-[var(--text3)] leading-relaxed max-w-md mx-auto">
                Accepts <span className="font-mono">.md</span> files from JivanLekh or Pushtak-Hub,
                folder <span className="font-mono">.zip</span> archives, or{' '}
                <span className="font-mono">schemaVersion {EXCHANGE_SCHEMA_VERSION}</span>{' '}
                <span className="font-mono">.json</span> bundles. Deduplicates automatically and creates a safety snapshot first.
              </p>
            </div>

            <label className="m3-press inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{isReadingImport ? 'Reading files…' : 'Choose .md, .zip, or .json'}</span>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.markdown,.json,.zip,text/markdown,application/json,application/zip"
                onChange={(e) => void handleImportFilesSelected(e.target.files)}
                className="hidden"
              />
            </label>
          </div>

          {importError && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 flex items-start gap-2 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}

          {preview && (
            <div className="space-y-3 m3-animate-in">
              {preview.errors.length > 0 && (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs space-y-1">
                  {preview.errors.map((err, idx) => (
                    <div key={idx}>{err}</div>
                  ))}
                </div>
              )}

              {/* Preview Counts Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center tabular-nums">
                <div className="rounded-xl bg-[var(--surface2)] p-2">
                  <div className="text-sm font-bold text-emerald-500">{preview.counts.newNotes}</div>
                  <div className="text-[10.5px] text-[var(--text3)]">New Notes</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-2">
                  <div className="text-sm font-bold text-sky-500">{preview.counts.newQuotes}</div>
                  <div className="text-[10.5px] text-[var(--text3)]">New Quotes</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-2">
                  <div className="text-sm font-bold text-[var(--text2)]">{preview.counts.duplicates}</div>
                  <div className="text-[10.5px] text-[var(--text3)]">Duplicates</div>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-2">
                  <div className="text-sm font-bold text-amber-500">{preview.counts.newLists}</div>
                  <div className="text-[10.5px] text-[var(--text3)]">New Lists</div>
                </div>
              </div>

              {/* Preview Rows (no backdrop-filter on list!) */}
              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {preview.items.map((row) => {
                  const checked = selectedItemRowIds.has(row.rowId);
                  const isDup =
                    row.status === 'duplicate_id' || row.status === 'duplicate_match';
                  const isInvalid = row.status === 'invalid';

                  return (
                    <label
                      key={row.rowId}
                      className={`flex items-start gap-2.5 p-3 rounded-2xl border text-left ${
                        isInvalid
                          ? 'bg-rose-500/5 border-rose-500/25 opacity-60 cursor-not-allowed'
                          : isDup
                            ? 'bg-[var(--surface)] border-[var(--border)] opacity-75 cursor-pointer'
                            : checked
                              ? 'bg-[var(--surface)] border-[var(--amber)]/55 cursor-pointer'
                              : 'bg-[var(--surface)] border-[var(--border)] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isInvalid}
                        checked={checked}
                        onChange={(e) => {
                          setSelectedItemRowIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(row.rowId);
                            else next.delete(row.rowId);
                            return next;
                          });
                        }}
                        className="mt-1 w-4 h-4 accent-[var(--amber)] shrink-0"
                      />

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--text)] truncate flex items-center gap-1.5">
                            {row.kind === 'quote' ? (
                              <QuoteIcon className="w-3.5 h-3.5 text-[var(--sage)] shrink-0" />
                            ) : (
                              <FileText className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                            )}
                            <span className="truncate">
                              {row.kind === 'quote'
                                ? row.record.text.slice(0, 72)
                                : row.record.title}
                            </span>
                          </span>

                          <span
                            className={`text-[10.5px] font-bold shrink-0 ${
                              isInvalid
                                ? 'text-rose-400'
                                : isDup
                                  ? 'text-[var(--text3)]'
                                  : 'text-emerald-500'
                            }`}
                          >
                            {isInvalid
                              ? 'Invalid'
                              : isDup
                                ? 'Duplicate'
                                : row.kind === 'quote'
                                  ? 'Quote'
                                  : 'Note'}
                          </span>
                        </div>

                        <div className="text-[11px] text-[var(--text3)] truncate flex items-center gap-1.5">
                          <BookOpen className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {row.targetBook
                              ? `Matches "${row.targetBook.title}"`
                              : row.record.book_title
                                ? `Creates book "${row.record.book_title}" (To Read)`
                                : 'Unlinked'}
                          </span>
                        </div>

                        {row.reason && (
                          <div className="text-[10.5px] text-[var(--text3)]">{row.reason}</div>
                        )}
                      </div>
                    </label>
                  );
                })}

                {preview.lists.map((listRow) => {
                  const checked = selectedListRowIds.has(listRow.rowId);
                  return (
                    <label
                      key={listRow.rowId}
                      className="flex items-start gap-2.5 p-3 rounded-2xl border bg-[var(--surface)] border-[var(--border)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedListRowIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(listRow.rowId);
                            else next.delete(listRow.rowId);
                            return next;
                          });
                        }}
                        className="mt-1 w-4 h-4 accent-[var(--amber)] shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--text)]">
                          <span className="truncate">
                            {listRow.list.icon || '📚'} {listRow.list.name}
                          </span>
                          <span className="text-[10.5px] text-[var(--text3)] shrink-0">
                            {listRow.status === 'duplicate' ? 'Duplicate List' : 'Curated List'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--text3)]">
                          {listRow.list.items?.length || 0} items
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setImportError(null);
                  }}
                  className="m3-press min-h-[44px] px-4 rounded-xl bg-[var(--surface2)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!onCommitImport || selectedTotalCount === 0 || isCommitting}
                  onClick={() => void handleConfirmImport()}
                  className="m3-press min-h-[44px] flex-1 px-4 rounded-xl bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {isCommitting
                    ? 'Saving safely…'
                    : `Import ${selectedTotalCount} Selected Item${selectedTotalCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface ExchangeModalProps extends ExchangePanelProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
}

export const ExchangeModal: React.FC<ExchangeModalProps> = ({
  isOpen,
  onClose,
  title = 'Export & Share',
  ...panelProps
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="m3-animate-in w-full sm:max-w-lg max-h-[88vh] rounded-t-3xl sm:rounded-3xl bg-[var(--surface)] border border-[var(--border2)] shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <h2 className="font-serif-title text-base font-bold text-[var(--text)] truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="m3-press min-w-[44px] min-h-[44px] -mr-2 rounded-full hover:bg-[var(--surface2)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <ExchangePanel {...panelProps} onDone={onClose} />
        </div>
      </div>
    </div>
  );
};
