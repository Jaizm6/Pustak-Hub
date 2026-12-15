import { useSyncExternalStore } from 'react';
import type { Book } from '../types/book';

export interface ProgressSheetState {
  isOpen: boolean;
  bookId: string | null;
  book: Book | null;
}

let state: ProgressSheetState = {
  isOpen: false,
  bookId: null,
  book: null,
};

const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function openProgressSheet(book: Book | null | undefined): void {
  if (!book || typeof book !== 'object' || !book.id) return;
  state = {
    isOpen: true,
    bookId: book.id,
    book,
  };
  emit();
}

export function syncProgressSheetBook(book: Book): void {
  if (state.isOpen && state.bookId === book.id) {
    state = { ...state, book };
    emit();
  }
}

export function closeProgressSheet(): void {
  if (!state.isOpen && state.book === null && state.bookId === null) return;
  state = {
    isOpen: false,
    bookId: null,
    book: null,
  };
  emit();
}

export function getProgressSheetState(): ProgressSheetState {
  return state;
}

export function subscribeProgressSheet(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useProgressSheetState(): ProgressSheetState {
  return useSyncExternalStore(
    subscribeProgressSheet,
    getProgressSheetState,
    getProgressSheetState
  );
}
