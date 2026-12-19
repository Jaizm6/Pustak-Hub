import React, { useState } from 'react';
import { toProgressScale } from '../utils/uiAudit';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Trash2,
  AlertCircle,
  BookOpen,
  ListChecks,
} from 'lucide-react';
import { Book, BookStatus, Shelf } from '../types/book';
import { PreviewImportRow } from '../utils/bookImportSchema';
import { findExistingDuplicateMatch } from '../utils/duplicateBooks';
import { GLOBAL_GENRES } from '../utils/genres';
import { M3ExpressiveLoader } from './M3Shapes';

export interface CuratedListPreviewDraft {
  enabled: boolean;
  title: string;
  sourceNote: string;
}

interface ImportPreviewPanelProps {
  rows: PreviewImportRow[];
  onChangeRows: React.Dispatch<React.SetStateAction<PreviewImportRow[]>>;
  curatedListDraft: CuratedListPreviewDraft | null;
  onChangeCuratedListDraft: React.Dispatch<React.SetStateAction<CuratedListPreviewDraft | null>>;
  availableGenres: string[];
  customShelves: Shelf[];
  libraryBooks?: Book[];
  onOpenExistingBook?: (bookId: string) => void;
  onMergeRowIntoExisting?: (existingBookId: string, row: PreviewImportRow) => Promise<void> | void;
  isCommitting: boolean;
  commitProgress: { done: number; total: number; stage: string } | null;
  onBack: () => void;
  onCancel: () => void;
  onConfirmImport: () => void;
}

export const ImportPreviewPanel: React.FC<ImportPreviewPanelProps> = ({
  rows,
  onChangeRows,
  curatedListDraft,
  onChangeCuratedListDraft,
  availableGenres,
  customShelves,
  libraryBooks = [],
  onOpenExistingBook,
  onMergeRowIntoExisting,
  isCommitting,
  commitProgress,
  onBack,
  onCancel,
  onConfirmImport,
}) => {
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  const selectedCount = rows.filter((r) => r.include && r.title.trim().length > 0 && !r.error).length;
  const duplicateCount = rows.filter((r) => r.duplicateKind !== 'none').length;
  const skippedCount = rows.length - selectedCount;

  const updateRow = (rowId: string, patch: Partial<PreviewImportRow>) => {
    onChangeRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    onChangeRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const toggleExpand = (rowId: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [rowId]: !prev[rowId] }));
  };

  const selectAllNonDuplicates = () => {
    onChangeRows((prev) =>
      prev.map((r) => ({ ...r, include: r.duplicateKind === 'none' && !r.error }))
    );
  };

  const genreOptions = Array.from(new Set([...GLOBAL_GENRES, ...availableGenres])).filter(Boolean);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      {/* Sub-header */}
      <div className="px-4 sm:px-5 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            disabled={isCommitting}
            className="m3-press min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Add More</span>
          </button>
          <div className="min-w-0">
            <div className="font-bold text-[var(--text)] truncate">
              Preview & Edit ({rows.length} {rows.length === 1 ? 'book' : 'books'})
            </div>
            <div className="text-[11px] text-[var(--text3)] tabular-nums">
              {selectedCount} to add · {skippedCount} skipped
              {duplicateCount > 0 ? ` · ${duplicateCount} duplicate${duplicateCount > 1 ? 's' : ''}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {duplicateCount > 0 && selectedCount < rows.length - duplicateCount && (
            <button
              type="button"
              onClick={selectAllNonDuplicates}
              disabled={isCommitting}
              className="text-[11px] font-semibold text-[var(--amber)] hover:underline cursor-pointer whitespace-nowrap"
            >
              Select all new
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
        {/* Curated List Metadata Banner */}
        {curatedListDraft && (
          <div className="p-3.5 rounded-2xl bg-[var(--surface2)] border border-[var(--amber)]/35 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 font-bold text-[var(--amber)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={curatedListDraft.enabled}
                  disabled={isCommitting}
                  onChange={(e) =>
                    onChangeCuratedListDraft((prev) =>
                      prev ? { ...prev, enabled: e.target.checked } : prev
                    )
                  }
                  className="w-4 h-4 accent-[var(--amber)] rounded cursor-pointer"
                />
                <ListChecks className="w-4 h-4" />
                <span>Create Curated List from this import</span>
              </label>
            </div>
            {curatedListDraft.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                    List Title
                  </label>
                  <input
                    type="text"
                    value={curatedListDraft.title}
                    disabled={isCommitting}
                    onChange={(e) =>
                      onChangeCuratedListDraft((prev) =>
                        prev ? { ...prev, title: e.target.value } : prev
                      )
                    }
                    placeholder="Curated list name"
                    className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text2)] mb-1">
                    Source Note (optional)
                  </label>
                  <input
                    type="text"
                    value={curatedListDraft.sourceNote}
                    disabled={isCommitting}
                    onChange={(e) =>
                      onChangeCuratedListDraft((prev) =>
                        prev ? { ...prev, sourceNote: e.target.value } : prev
                      )
                    }
                    placeholder="e.g. AI prompt, blog, video"
                    className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {rows.length === 0 ? (
          <div className="py-12 text-center space-y-2 text-[var(--text3)]">
            <BookOpen className="w-8 h-8 mx-auto opacity-50" />
            <p className="font-semibold text-[var(--text2)]">No books staged yet</p>
            <p className="text-[11px]">
              Search Open Library / Google Books, paste AI JSON, or add manually.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {rows.map((row) => {
              const isExpanded = Boolean(expandedRowIds[row.rowId]);
              const isDup = row.duplicateKind !== 'none';
              return (
                <div
                  key={row.rowId}
                  className={`p-3 rounded-2xl border transition-colors ${
                    row.include
                      ? 'bg-[var(--surface2)] border-[var(--border)]'
                      : 'bg-[var(--surface2)]/45 border-[var(--border)]/60 opacity-75'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {/* Include toggle */}
                    <button
                      type="button"
                      disabled={isCommitting}
                      onClick={() => updateRow(row.rowId, { include: !row.include })}
                      aria-label={row.include ? `Skip ${row.title}` : `Include ${row.title}`}
                      className={`mt-0.5 w-6 h-6 min-w-[24px] rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                        row.include
                          ? 'bg-[var(--amber)] border-[var(--amber)] text-[var(--amber-contrast)]'
                          : 'bg-[var(--surface)] border-[var(--border)] text-transparent hover:border-[var(--amber)]'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </button>

                    {/* Cover preview */}
                    <div className="w-10 h-14 rounded-md overflow-hidden bg-[var(--surface3)] border border-[var(--border)] shrink-0 flex items-center justify-center text-[10px] text-[var(--text3)]">
                      {row.coverUrl ? (
                        <img
                          src={row.coverUrl}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <BookOpen className="w-4 h-4 opacity-50" />
                      )}
                    </div>

                    {/* Editable Primary Row Fields */}
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${
                            isDup
                              ? 'text-amber-300 border-amber-500/40 bg-amber-500/10'
                              : 'text-emerald-400 border-emerald-500/35 bg-emerald-500/10'
                          }`}
                        >
                          {isDup ? 'Already in your library' : 'New Book'}
                        </span>
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--text3)]">
                          {row.sourceLabel && <span>{row.sourceLabel}</span>}
                          <button
                            type="button"
                            disabled={isCommitting}
                            onClick={() => toggleExpand(row.rowId)}
                            className="px-2 py-1 rounded hover:bg-[var(--surface3)] text-[var(--text2)] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <span>{isExpanded ? 'Less' : 'More'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isCommitting}
                            onClick={() => removeRow(row.rowId)}
                            aria-label={`Remove ${row.title}`}
                            className="p-1 rounded hover:bg-[var(--surface3)] text-[var(--text3)] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const match =
                          isDup && libraryBooks.length > 0
                            ? findExistingDuplicateMatch(
                                { title: row.title, author: row.author, isbn: row.isbn },
                                libraryBooks
                              )
                            : null;
                        if (!isDup && !match) return null;
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px]">
                            <span className="text-[var(--text2)] truncate">
                              Already in your library
                              {match ? ` · ${match.confidenceLabel}` : row.duplicateReason ? ` · ${row.duplicateReason}` : ''}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {match && onOpenExistingBook && (
                                <button
                                  type="button"
                                  disabled={isCommitting}
                                  onClick={() => onOpenExistingBook(match.book.id)}
                                  className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-semibold cursor-pointer"
                                >
                                  Open
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isCommitting}
                                onClick={() => updateRow(row.rowId, { include: true })}
                                className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] font-semibold cursor-pointer"
                              >
                                Add anyway
                              </button>
                              {match && onMergeRowIntoExisting && (
                                <button
                                  type="button"
                                  disabled={isCommitting}
                                  onClick={() => {
                                    void Promise.resolve(onMergeRowIntoExisting(match.book.id, row)).then(() => {
                                      removeRow(row.rowId);
                                    });
                                  }}
                                  className="px-2 py-0.5 rounded bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
                                >
                                  Merge
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={row.title}
                          disabled={isCommitting}
                          onChange={(e) => updateRow(row.rowId, { title: e.target.value })}
                          placeholder="Title *"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] outline-none"
                        />
                        <input
                          type="text"
                          value={row.author}
                          disabled={isCommitting}
                          onChange={(e) => updateRow(row.rowId, { author: e.target.value })}
                          placeholder="Author (optional)"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <select
                          value={row.genre}
                          disabled={isCommitting}
                          onChange={(e) => updateRow(row.rowId, { genre: e.target.value })}
                          aria-label="Category"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none cursor-pointer"
                        >
                          {genreOptions.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                          {row.genre && !genreOptions.includes(row.genre) && (
                            <option value={row.genre}>{row.genre}</option>
                          )}
                        </select>

                        <select
                          value={row.selectedShelfId}
                          disabled={isCommitting}
                          onChange={(e) => updateRow(row.rowId, { selectedShelfId: e.target.value })}
                          aria-label="Suggested shelf"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none cursor-pointer"
                        >
                          <option value="">No shelf</option>
                          {customShelves.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.icon || '📚'} {s.name}
                            </option>
                          ))}
                        </select>

                        <input
                          type="number"
                          min="0"
                          value={row.totalPages || ''}
                          disabled={isCommitting}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              totalPages: e.target.value ? Math.max(0, Number(e.target.value) || 0) : 0,
                            })
                          }
                          placeholder="Pages"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none tabular-nums"
                        />

                        <input
                          type="number"
                          min="1"
                          max="2100"
                          value={row.publishedYear ?? ''}
                          disabled={isCommitting}
                          onChange={(e) =>
                            updateRow(row.rowId, {
                              publishedYear: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                          placeholder="Year"
                          className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none tabular-nums"
                        />
                      </div>

                      {!row.title.trim() && (
                        <div className="flex items-center gap-1.5 text-[11px] text-red-400">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>Title is required to import this row.</span>
                        </div>
                      )}

                      {isExpanded && (
                        <div className="pt-2 border-t border-[var(--border)] space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={row.isbn}
                              disabled={isCommitting}
                              onChange={(e) => updateRow(row.rowId, { isbn: e.target.value })}
                              placeholder="ISBN"
                              className="bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none font-mono"
                            />
                            <input
                              type="text"
                              value={row.series || ''}
                              disabled={isCommitting}
                              onChange={(e) =>
                                updateRow(row.rowId, { series: e.target.value || undefined })
                              }
                              placeholder="Series (optional)"
                              className="bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none"
                            />
                            <select
                              value={row.format}
                              disabled={isCommitting}
                              onChange={(e) =>
                                updateRow(row.rowId, {
                                  format: e.target.value as PreviewImportRow['format'],
                                })
                              }
                              className="bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none cursor-pointer"
                            >
                              <option value="paperback">Paperback</option>
                              <option value="epub">EPUB</option>
                              <option value="pdf">PDF</option>
                              <option value="cbz">CBZ</option>
                              <option value="txt">TXT</option>
                              <option value="audio">Audio</option>
                            </select>
                            <select
                              value={row.status}
                              disabled={isCommitting}
                              onChange={(e) =>
                                updateRow(row.rowId, { status: e.target.value as BookStatus })
                              }
                              className="bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text)] outline-none cursor-pointer"
                            >
                              <option value="planned">Want to Read</option>
                              <option value="reading">Reading</option>
                              <option value="completed">Completed</option>
                              <option value="paused">On Hold</option>
                            </select>
                          </div>

                          <textarea
                            rows={2}
                            maxLength={600}
                            value={row.synopsis || ''}
                            disabled={isCommitting}
                            onChange={(e) =>
                              updateRow(row.rowId, {
                                synopsis: e.target.value.slice(0, 600) || undefined,
                              })
                            }
                            placeholder="Description / synopsis (max 600 chars)"
                            className="w-full bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] rounded-lg p-2 text-[11px] text-[var(--text)] outline-none resize-y"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Progress & Footer */}
      <div className="px-4 sm:px-5 py-3 border-t border-[var(--border)] bg-[var(--surface2)] space-y-2.5">
        {isCommitting && commitProgress && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--amber)]">
              <span className="flex items-center gap-1.5">
                <M3ExpressiveLoader size="sm" className="text-[var(--amber)]" />
                <span>{commitProgress.stage}</span>
              </span>
              <span className="tabular-nums">
                {commitProgress.done} / {commitProgress.total}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--surface)] overflow-hidden">
              <div
                className="h-full w-full origin-left bg-[var(--amber)] transition-transform duration-200"
                style={{
                  transform: `scaleX(${toProgressScale(
                    commitProgress.total > 0
                      ? Math.min(100, Math.round((commitProgress.done / commitProgress.total) * 100))
                      : 100
                  )})`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isCommitting}
            className="m3-press min-h-[44px] px-4 py-2 bg-[var(--surface)] hover:bg-[var(--surface3)] text-[var(--text2)] rounded-full font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onConfirmImport}
            disabled={isCommitting || selectedCount === 0}
            className="m3-press min-h-[44px] px-5 py-2 bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] font-extrabold rounded-full shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isCommitting ? (
              <M3ExpressiveLoader size="sm" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {isCommitting
                ? 'Saving...'
                : `Import ${selectedCount} ${selectedCount === 1 ? 'Book' : 'Books'}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
