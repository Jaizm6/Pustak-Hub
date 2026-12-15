import React, { useEffect, useRef } from 'react';
import { Link2, Plus, Trash2 } from 'lucide-react';
import type { BookSource } from '../types/book';
import {
  generateSourceUuid,
  MAX_SOURCE_TITLE_LENGTH,
  MAX_SOURCE_URL_LENGTH,
  MAX_SOURCES_PER_BOOK,
  normalizeAndValidateSourceUrl,
} from '../utils/bookSources';

export interface EditableBookSourceRow {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  isNew?: boolean;
}

interface BookSourcesEditorProps {
  rows: EditableBookSourceRow[];
  onChange: (nextRows: EditableBookSourceRow[]) => void;
  autoFocusEmpty?: boolean;
  compact?: boolean;
}

export function buildEditableSourceRows(sources?: BookSource[] | null): EditableBookSourceRow[] {
  if (!Array.isArray(sources)) return [];
  return sources.map((s) => ({
    id: s.id,
    title: s.title || '',
    url: s.url || '',
    createdAt: s.createdAt || Date.now(),
    updatedAt: s.updatedAt || s.createdAt || Date.now(),
    deletedAt: s.deletedAt ?? null,
    isNew: false,
  }));
}

export function createEmptySourceRow(now: number = Date.now()): EditableBookSourceRow {
  return {
    id: generateSourceUuid(),
    title: '',
    url: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    isNew: true,
  };
}

export const BookSourcesEditor: React.FC<BookSourcesEditorProps> = ({
  rows,
  onChange,
  autoFocusEmpty = false,
  compact = false,
}) => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const firstEmptyInputRef = useRef<HTMLInputElement>(null);
  const liveRows = rows.filter((r) => !r.deletedAt);
  const firstEmptyRowId = liveRows.find((r) => !r.url.trim())?.id ?? null;

  useEffect(() => {
    if (!autoFocusEmpty) return;
    const frame = requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstEmptyInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocusEmpty, firstEmptyRowId]);

  const handleAddRow = () => {
    if (liveRows.length >= MAX_SOURCES_PER_BOOK) return;
    onChange([...rows, createEmptySourceRow()]);
  };

  const handleUpdateField = (id: string, field: 'title' | 'url', value: string) => {
    const now = Date.now();
    const clamped =
      field === 'title'
        ? value.slice(0, MAX_SOURCE_TITLE_LENGTH)
        : value.slice(0, MAX_SOURCE_URL_LENGTH);
    onChange(
      rows.map((r) =>
        r.id === id
          ? {
              ...r,
              [field]: clamped,
              updatedAt: now,
            }
          : r
      )
    );
  };

  const handleDeleteRow = (row: EditableBookSourceRow) => {
    const now = Date.now();
    if (row.isNew) {
      onChange(rows.filter((r) => r.id !== row.id));
    } else {
      onChange(
        rows.map((r) =>
          r.id === row.id
            ? {
                ...r,
                deletedAt: now,
                updatedAt: now,
              }
            : r
        )
      );
    }
  };

  return (
    <div ref={sectionRef} data-links-section="true" className="space-y-2.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <label className="font-semibold text-[var(--text2)] flex items-center gap-1.5 text-xs">
          <Link2 className="w-3.5 h-3.5 text-[var(--amber)]" />
          <span>Links</span>
          <span className="text-[10px] font-mono text-[var(--text3)] font-normal">
            ({liveRows.length}/{MAX_SOURCES_PER_BOOK})
          </span>
        </label>
        <button
          type="button"
          onClick={handleAddRow}
          disabled={liveRows.length >= MAX_SOURCES_PER_BOOK}
          className="m3-press px-2.5 py-1 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] hover:border-[var(--amber)] text-[11px] font-semibold text-[var(--amber)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Plus className="w-3 h-3" />
          <span>Add link</span>
        </button>
      </div>

      {liveRows.length === 0 ? (
        <div className="p-3 rounded-xl bg-[var(--surface2)]/70 border border-dashed border-[var(--border)] text-[11px] text-[var(--text3)] flex items-center justify-between gap-2">
          <span>No links added yet. Add Telegram, Drive, or any http(s) link.</span>
        </div>
      ) : (
        <div className="space-y-2">
          {liveRows.map((row) => {
            const trimmedUrl = row.url.trim();
            const validation = trimmedUrl ? normalizeAndValidateSourceUrl(trimmedUrl) : null;
            const isFirstEmpty = row.id === firstEmptyRowId;

            return (
              <div
                key={row.id}
                className="p-2 rounded-xl bg-[var(--surface2)]/75 border border-[var(--border)] space-y-1.5"
              >
                <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-12'} gap-2 items-center`}>
                  <input
                    type="text"
                    placeholder="Title (e.g. Telegram, Drive)"
                    maxLength={MAX_SOURCE_TITLE_LENGTH}
                    value={row.title}
                    onChange={(e) => handleUpdateField(row.id, 'title', e.target.value)}
                    className={`${compact ? '' : 'sm:col-span-4'} w-full bg-[var(--bg)]/70 border border-[var(--border)] focus:border-[var(--amber)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)] outline-none`}
                  />
                  <div className={`${compact ? '' : 'sm:col-span-8'} flex items-center gap-1.5`}>
                    <input
                      ref={isFirstEmpty ? firstEmptyInputRef : undefined}
                      type="text"
                      inputMode="url"
                      placeholder="https://... or example.com/book"
                      maxLength={MAX_SOURCE_URL_LENGTH}
                      value={row.url}
                      onChange={(e) => handleUpdateField(row.id, 'url', e.target.value)}
                      data-empty-link-field={isFirstEmpty ? 'true' : undefined}
                      className={`flex-1 min-w-0 bg-[var(--bg)]/70 border ${
                        validation && !validation.ok
                          ? 'border-rose-500/70 focus:border-rose-400'
                          : 'border-[var(--border)] focus:border-[var(--amber)]'
                      } rounded-lg px-2.5 py-2 text-xs text-[var(--text)] outline-none`}
                    />
                    <button
                      type="button"
                      onClick={() => handleDeleteRow(row)}
                      aria-label="Delete link"
                      title="Delete link"
                      className="m3-press w-8 h-8 rounded-lg bg-[var(--surface)] hover:bg-rose-500/15 border border-[var(--border)] text-[var(--text3)] hover:text-rose-400 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {validation && !validation.ok && (
                  <p className="text-[10px] text-rose-400 pl-1">{validation.error}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
