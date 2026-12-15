import { useSyncExternalStore } from 'react';
import type { Book } from '../types/book';

export interface EditingBookSource {
  id: string;
  title: string;
  url: string;
}

export interface LinkSheetState {
  isOpen: boolean;
  bookId: string | null;
  book: Book | null;
  editingSource: EditingBookSource | null;
}

let state: LinkSheetState = {
  isOpen: false,
  bookId: null,
  book: null,
  editingSource: null,
};

const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function openAddLinkSheet(book: Book | null | undefined): void {
  if (!book || typeof book !== 'object' || !book.id) return;
  state = {
    isOpen: true,
    bookId: book.id,
    book,
    editingSource: null,
  };
  emit();
}

export function openEditLinkSheet(
  book: Book | null | undefined,
  source: EditingBookSource
): void {
  if (!book || typeof book !== 'object' || !book.id || !source?.id) return;
  state = {
    isOpen: true,
    bookId: book.id,
    book,
    editingSource: {
      id: source.id,
      title: source.title || '',
      url: source.url || '',
    },
  };
  emit();
}

export function syncLinkSheetBook(book: Book): void {
  if (state.isOpen && state.bookId === book.id) {
    state = { ...state, book };
    emit();
  }
}

export function closeLinkSheet(): void {
  if (!state.isOpen && state.book === null && state.bookId === null && state.editingSource === null) {
    return;
  }
  state = {
    isOpen: false,
    bookId: null,
    book: null,
    editingSource: null,
  };
  emit();
}

export function getLinkSheetState(): LinkSheetState {
  return state;
}

export function subscribeLinkSheet(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLinkSheetState(): LinkSheetState {
  return useSyncExternalStore(
    subscribeLinkSheet,
    getLinkSheetState,
    getLinkSheetState
  );
}
