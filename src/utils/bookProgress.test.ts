import { describe, expect, it } from 'vitest';
import type { Book } from '../types/book';
import {
  applyProgressUndo,
  getBookProgressPercent,
  MAX_PROGRESS_LOG_ENTRIES,
  updateBookProgress,
} from './bookProgress';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Dune',
    author: 'Frank Herbert',
    genre: 'Sci-Fi',
    totalPages: 400,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    addedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('updateBookProgress', () => {
  it('leaves progress, status, dates, and log unchanged when changing rating', () => {
    const book = makeBook({
      pagesRead: 160,
      totalPages: 400,
      status: 'reading',
      startDate: '2026-01-10',
      rating: 3,
      progressLog: [{ at: 1000, from: 0, to: 160, status: 'reading' }],
    });

    const res = updateBookProgress(book, { rating: 4.5, now: 2000 });
    expect(res.changed).toBe(true);
    expect(res.needsConfirm).toBe(false);
    expect(res.book.rating).toBe(4.5);
    expect(res.book.pagesRead).toBe(160);
    expect(res.book.totalPages).toBe(400);
    expect(res.book.status).toBe('reading');
    expect(res.book.startDate).toBe('2026-01-10');
    expect(res.book.finishDate).toBeUndefined();
    expect(res.book.progressLog).toEqual(book.progressLog);
    expect(res.book.updatedAt).toBe(2000);
  });

  it('stores previousPagesRead and previousStatus on Finished and restores previousPagesRead when un-finishing', () => {
    const reading = makeBook({
      pagesRead: 240,
      totalPages: 400,
      status: 'reading',
      startDate: '2026-01-01',
    });

    const finished = updateBookProgress(reading, {
      status: 'completed',
      now: Date.UTC(2026, 2, 15),
    });
    expect(finished.needsConfirm).toBe(false);
    expect(finished.book.status).toBe('completed');
    expect(finished.book.pagesRead).toBe(400);
    expect(finished.book.previousPagesRead).toBe(240);
    expect(finished.book.previousStatus).toBe('reading');
    expect(finished.book.finishDate).toBe('2026-03-15');

    const backToReading = updateBookProgress(finished.book, {
      status: 'reading',
      now: Date.UTC(2026, 2, 16),
    });
    expect(backToReading.book.status).toBe('reading');
    expect(backToReading.book.pagesRead).toBe(240);
    expect(backToReading.book.finishDate).toBeUndefined();

    const finishedAgain = updateBookProgress(backToReading.book, {
      status: 'completed',
      now: Date.UTC(2026, 2, 17),
    });
    const backToPlanned = updateBookProgress(finishedAgain.book, {
      status: 'planned',
      now: Date.UTC(2026, 2, 18),
    });
    expect(backToPlanned.book.status).toBe('planned');
    expect(backToPlanned.book.pagesRead).toBe(240);
  });

  it('clamps pagesRead to 0..totalPages and stores percent 0..100 when totalPages is unknown', () => {
    const known = makeBook({ totalPages: 300, pagesRead: 50, status: 'reading' });

    const overMax = updateBookProgress(known, { pagesRead: 999, now: 1000 });
    expect(overMax.book.pagesRead).toBe(300);
    expect(overMax.book.status).toBe('completed');

    const belowZero = updateBookProgress(known, { pagesRead: -25, confirmed: true, now: 2000 });
    expect(belowZero.book.pagesRead).toBe(0);

    const unknownTotal = makeBook({ totalPages: 0, pagesRead: 0, status: 'planned' });
    const pctOver = updateBookProgress(unknownTotal, { percent: 145, now: 3000 });
    expect(pctOver.book.totalPages).toBe(0);
    expect(pctOver.book.pagesRead).toBe(0);
    expect(pctOver.book.progressPercent).toBe(100);
    expect(getBookProgressPercent(pctOver.book)).toBe(100);

    const pctMid = updateBookProgress(unknownTotal, { percent: 42, now: 4000 });
    expect(pctMid.book.progressPercent).toBe(42);
    expect(pctMid.book.status).toBe('reading');
  });

  it('requires confirmation on drops >20 percentage points or to 0, and allows save when confirmed', () => {
    const book = makeBook({ totalPages: 200, pagesRead: 120, status: 'reading' }); // 60%

    // Drop by 25 percentage points (60% -> 35%) requires confirm
    const bigDrop = updateBookProgress(book, { pagesRead: 70, now: 1000 });
    expect(bigDrop.needsConfirm).toBe(true);
    expect(bigDrop.confirmReason).toBe('drop_over_20');
    expect(bigDrop.oldPercent).toBe(60);
    expect(bigDrop.newPercent).toBe(35);
    expect(bigDrop.book).toBe(book);

    // Same drop with confirmed: true succeeds
    const confirmedDrop = updateBookProgress(book, { pagesRead: 70, confirmed: true, now: 2000 });
    expect(confirmedDrop.needsConfirm).toBe(false);
    expect(confirmedDrop.changed).toBe(true);
    expect(confirmedDrop.book.pagesRead).toBe(70);

    // Small drop to 0 (e.g. 5% -> 0%) still requires confirm
    const smallProgress = makeBook({ totalPages: 200, pagesRead: 10, status: 'reading' });
    const toZero = updateBookProgress(smallProgress, { pagesRead: 0, now: 3000 });
    expect(toZero.needsConfirm).toBe(true);
    expect(toZero.confirmReason).toBe('drop_to_zero');
    expect(toZero.book).toBe(smallProgress);
  });

  it('sets startDate on first progress only, finishDate on Finished only, and undo restores exact fields', () => {
    const fresh = makeBook({ totalPages: 200, pagesRead: 0, status: 'planned' });

    const first = updateBookProgress(fresh, {
      pagesRead: 30,
      now: Date.UTC(2026, 4, 1),
    });
    expect(first.book.startDate).toBe('2026-05-01');
    expect(first.book.finishDate).toBeUndefined();

    // Subsequent progress does not overwrite startDate
    const second = updateBookProgress(first.book, {
      pagesRead: 80,
      now: Date.UTC(2026, 4, 10),
    });
    expect(second.book.startDate).toBe('2026-05-01');

    // Undo first progress reverts startDate, status, pagesRead, and progressLog
    const undoneFirst = applyProgressUndo(first.book, first.undoSnapshot, 9999);
    expect(undoneFirst.pagesRead).toBe(0);
    expect(undoneFirst.status).toBe('planned');
    expect(undoneFirst.startDate).toBeUndefined();
    expect(undoneFirst.finishDate).toBeUndefined();
    expect(undoneFirst.progressLog).toBeUndefined();
    expect(undoneFirst.updatedAt).toBe(9999);

    // Finish then undo reverts finishDate and previousPagesRead
    const done = updateBookProgress(second.book, {
      status: 'completed',
      now: Date.UTC(2026, 4, 20),
    });
    expect(done.book.finishDate).toBe('2026-05-20');
    const undoneFinish = applyProgressUndo(done.book, done.undoSnapshot, 10000);
    expect(undoneFinish.status).toBe('reading');
    expect(undoneFinish.pagesRead).toBe(80);
    expect(undoneFinish.finishDate).toBeUndefined();
    expect(undoneFinish.previousPagesRead).toBeUndefined();
  });

  it('caps progressLog at 30 entries and preserves newest entries', () => {
    let current = makeBook({ totalPages: 500, pagesRead: 0, status: 'planned' });

    for (let i = 1; i <= 40; i++) {
      const res = updateBookProgress(current, { pagesRead: i * 10, now: 1000 + i });
      current = res.book;
    }

    expect(current.progressLog).toBeDefined();
    expect(current.progressLog!.length).toBe(MAX_PROGRESS_LOG_ENTRIES);
    expect(current.progressLog!.length).toBe(30);
    expect(current.progressLog![0]).toEqual({
      at: 1011,
      from: 100,
      to: 110,
      status: 'reading',
    });
    expect(current.progressLog![29]).toEqual({
      at: 1040,
      from: 390,
      to: 400,
      status: 'reading',
    });
  });

  it('requires confirm and clamps pagesRead when lowering totalPages below pagesRead', () => {
    const book = makeBook({ totalPages: 400, pagesRead: 300, status: 'reading' });

    const unconfirmed = updateBookProgress(book, { totalPages: 200, now: 5000 });
    expect(unconfirmed.needsConfirm).toBe(true);
    expect(unconfirmed.confirmReason).toBe('total_below_pages');
    expect(unconfirmed.newPages).toBe(200);
    expect(unconfirmed.book).toBe(book);

    const confirmed = updateBookProgress(book, { totalPages: 200, confirmed: true, now: 5100 });
    expect(confirmed.needsConfirm).toBe(false);
    expect(confirmed.book.totalPages).toBe(200);
    expect(confirmed.book.pagesRead).toBe(200);
    expect(confirmed.book.updatedAt).toBe(5100);
  });

  it('stamps fresh updatedAt on Undo so undone state beats remote pre-undo state in sync merge', async () => {
    const { mergeItems } = await import('../sync/merge');
    const { mergeBooksSilent } = await import('./syncMerge');

    const initial = makeBook({
      totalPages: 300,
      pagesRead: 90,
      status: 'reading',
      updatedAt: 10_000,
      deletedAt: null,
    });

    const edited = updateBookProgress(initial, { pagesRead: 180, now: 20_000 });
    const remotePreUndo = { ...edited.book, deletedAt: null };
    const undone = applyProgressUndo(edited.book, edited.undoSnapshot, 30_000);

    expect(undone.updatedAt).toBe(30_000);
    expect(undone.pagesRead).toBe(90);

    const itemMerge = mergeItems([undone as any], [remotePreUndo as any], 20_000);
    expect(itemMerge.toSaveLocal).toHaveLength(0);
    expect(itemMerge.toUploadRemote).toHaveLength(1);
    expect((itemMerge.toUploadRemote[0] as any).pagesRead).toBe(90);

    const { merged } = mergeBooksSilent([undone], [remotePreUndo]);
    expect(merged[0].pagesRead).toBe(90);
    expect(merged[0].updatedAt).toBe(30_000);
  });
});

