import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Book } from '../types/book';
import { createBookCardTapHandlers } from './bookCardTap';
import { BookCardGrid } from '../components/BookCardGrid';
import { BookCardList } from '../components/BookCardList';

const sampleBook: Book = {
  id: 'tap-book-1',
  title: 'Hyperion',
  author: 'Dan Simmons',
  genre: 'Sci-Fi',
  totalPages: 482,
  pagesRead: 120,
  status: 'reading',
  notes: '',
  rating: 4.5,
  addedAt: 1_700_000_000_000,
};

describe('book card first-tap open behavior', () => {
  it('calls the open handler immediately on the first tap and deduplicates the trailing click', () => {
    const onOpen = vi.fn();
    const onPreload = vi.fn();
    let nowMs = 1000;
    const state = { pointerStart: null, suppressClickUntil: 0 };

    const handlers = createBookCardTapHandlers({
      state,
      onOpen,
      onPreload,
      now: () => nowMs,
    });

    // First tap: pointerdown followed immediately by pointerup
    handlers.onPointerDown({
      pointerId: 1,
      pointerType: 'touch',
      clientX: 120,
      clientY: 240,
      target: null,
    });
    expect(onPreload).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(0);

    handlers.onPointerUp({
      pointerId: 1,
      pointerType: 'touch',
      clientX: 122,
      clientY: 241,
      target: null,
    });
    expect(onOpen).toHaveBeenCalledTimes(1);

    // Trailing synthetic click from the same tap must NOT double-fire
    nowMs += 30;
    handlers.onClick();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('does not trigger open on a scroll drag (>10px) or nested button tap, and renders touch-manipulation on cards', () => {
    const onOpen = vi.fn();
    const state = { pointerStart: null, suppressClickUntil: 0 };
    const handlers = createBookCardTapHandlers({ state, onOpen });

    // Scroll drag should not open
    handlers.onPointerDown({ pointerId: 2, pointerType: 'touch', clientX: 50, clientY: 100 });
    handlers.onPointerUp({ pointerId: 2, pointerType: 'touch', clientX: 50, clientY: 145 });
    expect(onOpen).toHaveBeenCalledTimes(0);

    // Tap inside nested button should not open card
    handlers.onPointerDown({
      pointerId: 3,
      pointerType: 'touch',
      clientX: 50,
      clientY: 100,
      target: { closest: (sel: string) => (sel.includes('button') ? {} : null) } as unknown as EventTarget,
    });
    handlers.onPointerUp({ pointerId: 3, pointerType: 'touch', clientX: 50, clientY: 100 });
    expect(onOpen).toHaveBeenCalledTimes(0);

    // Both grid and list cards include touch-manipulation for zero touch delay
    const gridHtml = renderToStaticMarkup(
      <BookCardGrid book={sampleBook} index={0} onSelect={() => {}} />
    );
    const listHtml = renderToStaticMarkup(
      <BookCardList book={sampleBook} index={0} onSelect={() => {}} />
    );
    expect(gridHtml).toContain('touch-manipulation');
    expect(listHtml).toContain('touch-manipulation');
  });
});
