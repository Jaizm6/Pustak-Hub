import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Link2, X } from 'lucide-react';
import type { Book } from '../types/book';
import {
  MAX_SOURCE_TITLE_LENGTH,
  MAX_SOURCE_URL_LENGTH,
  upsertBookSource,
} from '../utils/bookSources';
import type { EditingBookSource } from '../utils/linkSheetStore';
import type { ShowToastFn } from './UpdateProgressSheet';
import { BottomSheet } from './BottomSheet';

interface AddLinkSheetProps {
  book: Book | null;
  editingSource: EditingBookSource | null;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
}

export interface AddLinkSheetContentProps {
  book: Book;
  editingSource: EditingBookSource | null;
  onClose: () => void;
  onUpdateBook: (updated: Book) => void;
  showToast: ShowToastFn;
  initialTitle?: string;
  initialUrl?: string;
  initialError?: string | null;
}

export function submitLinkSheet(
  book: Book,
  input: { id?: string; title: string; url: string; legacyUrl?: string },
  onUpdateBook: (updated: Book) => void,
  showToast: ShowToastFn,
  onClose: () => void,
  now?: number
): { ok: true } | { ok: false; error: string } {
  const result = upsertBookSource(book, input, now);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  onUpdateBook(result.book);
  showToast(result.isEdit ? 'Link updated' : 'Link added');
  onClose();
  return { ok: true };
}

export const AddLinkSheetContent: React.FC<AddLinkSheetContentProps> = ({
  book,
  editingSource,
  onClose,
  onUpdateBook,
  showToast,
  initialTitle,
  initialUrl,
  initialError = null,
}) => {
  const isEditing = Boolean(editingSource);
  const [title, setTitle] = useState(() => initialTitle ?? editingSource?.title ?? '');
  const [url, setUrl] = useState(() => initialUrl ?? editingSource?.url ?? '');
  const [error, setError] = useState<string | null>(initialError);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitle(initialTitle ?? editingSource?.title ?? '');
    setUrl(initialUrl ?? editingSource?.url ?? '');
    setError(initialError);
  }, [book.id, editingSource?.id, editingSource?.title, editingSource?.url, initialTitle, initialUrl, initialError]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      urlInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [book.id, editingSource?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = submitLinkSheet(
      book,
      {
        id: editingSource?.id,
        title,
        url,
        legacyUrl: editingSource?.url,
      },
      onUpdateBook,
      showToast,
      onClose
    );
    if (!res.ok) {
      setError(res.error);
      urlInputRef.current?.focus();
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-link-sheet-title"
      className="bg-[var(--surface)] border border-[var(--border2)] rounded-t-[26px] sm:rounded-[26px] w-full max-w-md shadow-2xl overflow-hidden flex flex-col"
    >
      <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="add-link-sheet-title"
              className="font-serif-title text-base font-bold text-[var(--text)] leading-tight"
            >
              {isEditing ? 'Edit link' : 'Add a link'}
            </h2>
            <p className="text-[11px] text-[var(--text3)] truncate">{book.title}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-8 h-8 rounded-full hover:bg-[var(--surface2)] text-[var(--text3)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="p-5 space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="quick-link-url"
            className="text-xs font-semibold text-[var(--text2)] block"
          >
            URL
          </label>
          <input
            ref={urlInputRef}
            id="quick-link-url"
            type="url"
            inputMode="url"
            autoFocus
            autoComplete="url"
            maxLength={MAX_SOURCE_URL_LENGTH + 20}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (error) setError(null);
            }}
            placeholder="https://example.com/book"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'quick-link-error' : undefined}
            className={`w-full bg-[var(--bg)]/70 border rounded-xl px-3.5 py-2.5 text-sm text-[var(--text)] outline-none ${
              error
                ? 'border-rose-500 focus:border-rose-400'
                : 'border-[var(--border)] focus:border-[var(--amber)]'
            }`}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="quick-link-title"
            className="text-xs font-semibold text-[var(--text2)] block"
          >
            Title <span className="font-normal text-[var(--text3)]">(optional)</span>
          </label>
          <input
            id="quick-link-title"
            type="text"
            maxLength={MAX_SOURCE_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Telegram, Google Drive, Gutenberg"
            className="w-full bg-[var(--bg)]/70 border border-[var(--border)] focus:border-[var(--amber)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--text)] outline-none"
          />
        </div>

        {error && (
          <div
            id="quick-link-error"
            role="alert"
            data-testid="add-link-error"
            className="flex items-start gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-400"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="stitch-chip px-4 py-2 text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="stitch-btn-primary px-5 py-2 text-xs font-extrabold cursor-pointer"
          >
            Save
          </button>
        </div>
      </form>
    </div>
  );
};

export const AddLinkSheet: React.FC<AddLinkSheetProps> = ({
  book,
  editingSource,
  onClose,
  onUpdateBook,
  showToast,
}) => {
  if (!book || typeof document === 'undefined') return null;

  return createPortal(
    <BottomSheet
      onClose={onClose}
      ariaLabel="Add or edit link"
      zIndexClassName="z-[120]"
      maxWidthClassName="max-w-md"
      dataAttr={{ 'data-add-link-sheet': 'true' }}
    >
      <AddLinkSheetContent
        book={book}
        editingSource={editingSource}
        onClose={onClose}
        onUpdateBook={onUpdateBook}
        showToast={showToast}
      />
    </BottomSheet>,
    document.body
  );
};
