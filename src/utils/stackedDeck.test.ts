import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DECK_AXIS_LOCK_PX,
  DECK_RUBBER_BAND_MAX_PX,
  buildDeckSettleKeyframes,
  clampDeckDragOffset,
  computeDeckListKey,
  computeRubberBandOffset,
  createInitialDeckState,
  deckTransition,
  formatDeckCounter,
  getDeckNeighbors,
  getUnderCardVisuals,
  lockDeckAxis,
} from './stackedDeck';
import { buildQuickStatusChips } from './quickStatus';

describe('stackedDeck vertical state machine & axis lock', () => {
  it('locks axis strictly after 8 px: vertical -> card, horizontal -> drawer', () => {
    expect(DECK_AXIS_LOCK_PX).toBe(8);
    expect(lockDeckAxis(3, 7)).toBe('none');
    expect(lockDeckAxis(7, 3)).toBe('none');
    expect(lockDeckAxis(0, 8)).toBe('vertical');
    expect(lockDeckAxis(8, -8)).toBe('vertical');
    expect(lockDeckAxis(9, 8)).toBe('horizontal');
    expect(lockDeckAxis(-12, 4)).toBe('horizontal');
  });

  it('handles vertical drag, distance release (>30%), flick (>0.5 px/ms), interrupt and reverse', () => {
    // Swipe up past 30% advances to next card
    let s = createInitialDeckState(5, 1);
    s = deckTransition(s, { type: 'DRAG_START' });
    expect(s.phase).toBe('dragging');

    s = deckTransition(s, { type: 'DRAG_MOVE', deltaY: -25, cardHeightPx: 66 });
    expect(s.offsetY).toBe(-25);

    s = deckTransition(s, { type: 'DRAG_END', deltaY: -25, velocityY: -0.1, cardHeightPx: 66 });
    expect(s.phase).toBe('settling');
    expect(s.index).toBe(2);
    expect(s.settleDirection).toBe(1);

    // Interrupt mid-settle and reverse down with fast flick (>0.5 px/ms)
    s = deckTransition(s, { type: 'DRAG_START', currentOffsetY: -10 });
    expect(s.phase).toBe('dragging');
    expect(s.offsetY).toBe(-10);

    s = deckTransition(s, { type: 'DRAG_END', deltaY: 8, velocityY: 0.75, cardHeightPx: 66 });
    expect(s.phase).toBe('settling');
    expect(s.index).toBe(1);
    expect(s.settleDirection).toBe(-1);

    s = deckTransition(s, { type: 'SETTLE_COMPLETE' });
    expect(s.phase).toBe('idle');
    expect(s.offsetY).toBe(0);
    expect(s.index).toBe(1);

    // Short slow drag snaps back without changing index
    s = deckTransition(s, { type: 'DRAG_START' });
    s = deckTransition(s, { type: 'DRAG_END', deltaY: -10, velocityY: -0.1, cardHeightPx: 66 });
    expect(s.index).toBe(1);
    expect(s.settleDirection).toBe(0);
  });

  it('applies <= 24 px rubber-band at first and last boundaries and snaps back', () => {
    expect(DECK_RUBBER_BAND_MAX_PX).toBe(24);

    for (const raw of [10, 40, 120, 500, -10, -40, -120, -500]) {
      const damped = computeRubberBandOffset(raw);
      expect(Math.abs(damped)).toBeLessThanOrEqual(DECK_RUBBER_BAND_MAX_PX);
      expect(Math.sign(damped)).toBe(Math.sign(raw));
    }

    // At first item (0), dragging down rubber-bands and snaps back
    const firstDown = clampDeckDragOffset(200, 0, 10, 66);
    expect(firstDown.isRubberBand).toBe(true);
    expect(firstDown.offsetY).toBeGreaterThan(0);
    expect(firstDown.offsetY).toBeLessThanOrEqual(24);

    let s = createInitialDeckState(10, 0);
    s = deckTransition(s, { type: 'DRAG_START' });
    s = deckTransition(s, { type: 'DRAG_END', deltaY: 100, velocityY: 2.0, cardHeightPx: 66 });
    expect(s.index).toBe(0);
    expect(s.settleDirection).toBe(0);

    // At last item (9), dragging up rubber-bands and snaps back
    const lastUp = clampDeckDragOffset(-200, 9, 10, 66);
    expect(lastUp.isRubberBand).toBe(true);
    expect(lastUp.offsetY).toBeLessThan(0);
    expect(lastUp.offsetY).toBeGreaterThanOrEqual(-24);

    s = createInitialDeckState(10, 9);
    s = deckTransition(s, { type: 'DRAG_START' });
    s = deckTransition(s, { type: 'DRAG_END', deltaY: -100, velocityY: -2.0, cardHeightPx: 66 });
    expect(s.index).toBe(9);
    expect(s.settleDirection).toBe(0);
  });

  it('tracks counters and neighbor slots correctly for 1, 2, and 100 items', () => {
    // 1 item
    expect(formatDeckCounter(0, 1)).toBe('1/1');
    expect(getDeckNeighbors(0, 1)).toEqual({ prevIndex: null, currentIndex: 0, nextIndex: null });

    // 2 items
    expect(formatDeckCounter(0, 2)).toBe('1/2');
    expect(getDeckNeighbors(0, 2)).toEqual({ prevIndex: null, currentIndex: 0, nextIndex: 1 });
    expect(formatDeckCounter(1, 2)).toBe('2/2');
    expect(getDeckNeighbors(1, 2)).toEqual({ prevIndex: 0, currentIndex: 1, nextIndex: null });

    // 100 items (e.g. "72/100")
    expect(formatDeckCounter(71, 100)).toBe('72/100');
    expect(getDeckNeighbors(71, 100)).toEqual({ prevIndex: 70, currentIndex: 71, nextIndex: 72 });
    expect(getDeckNeighbors(0, 100)).toEqual({ prevIndex: null, currentIndex: 0, nextIndex: 1 });
    expect(getDeckNeighbors(99, 100)).toEqual({ prevIndex: 98, currentIndex: 99, nextIndex: null });

    // List key changes when IDs change
    expect(computeDeckListKey(['a', 'b'])).not.toBe(computeDeckListKey(['a', 'c']));
    const reset = deckTransition(createInitialDeckState(100, 71), {
      type: 'LIST_CHANGED',
      count: 100,
      resetIndex: true,
    });
    expect(reset.index).toBe(0);
    expect(formatDeckCounter(reset.index, reset.count)).toBe('1/100');
  });

  it('spring settle keyframes never overshoot bounds and under-card visuals stay clamped', () => {
    for (const [fromY, toY] of [
      [-42, 0],
      [42, 0],
      [24, 0],
      [-24, 0],
    ]) {
      const frames = buildDeckSettleKeyframes(fromY, toY, 20);
      const lo = Math.min(fromY, toY);
      const hi = Math.max(fromY, toY);
      for (const frame of frames) {
        expect(Object.keys(frame).sort()).toEqual(['offset', 'transform']);
        const m = String(frame.transform).match(/translate3d\(0,\s*(-?[\d.]+)px,\s*0\)/);
        expect(m).toBeTruthy();
        const y = Number(m![1]);
        expect(y).toBeGreaterThanOrEqual(lo - 0.01);
        expect(y).toBeLessThanOrEqual(hi + 0.01);
      }
    }

    expect(getUnderCardVisuals(0)).toEqual({ scale: 0.92, opacity: 0.35 });
    expect(getUnderCardVisuals(1)).toEqual({ scale: 1, opacity: 1 });
    expect(getUnderCardVisuals(2)).toEqual({ scale: 1, opacity: 1 });
    expect(getUnderCardVisuals(-1)).toEqual({ scale: 0.92, opacity: 0.35 });
  });
});

describe('Quick Status chips & compact Sidebar wiring', () => {
  it('Quick Status counts match real counts and reflect the active filter state', () => {
    const chips = buildQuickStatusChips({
      counts: { all: 834, reading: 100, planned: 42, completed: 650, paused: 42 },
      quotesCount: 19,
      genreCount: 14,
      activePage: 'library',
      currentFilter: 'reading',
    });

    expect(chips).toHaveLength(7);
    expect(chips.find((c) => c.id === 'all')).toMatchObject({
      shortLabel: 'All',
      fullLabel: 'All Books',
      count: 834,
      isActive: false,
    });
    expect(chips.find((c) => c.id === 'reading')).toMatchObject({
      shortLabel: 'Reading',
      count: 100,
      isActive: true,
    });
    expect(chips.find((c) => c.id === 'planned')?.count).toBe(42);
    expect(chips.find((c) => c.id === 'completed')?.count).toBe(650);
    expect(chips.find((c) => c.id === 'paused')?.count).toBe(42);
    expect(chips.find((c) => c.id === 'quotes')?.count).toBe(19);
    expect(chips.find((c) => c.id === 'genres')?.count).toBe(14);
  });

  it('enforces compact Sidebar rules: one-line empty Favorites, max 4 Curated Lists + See all, no nested scroll, touch-pan-x deck', () => {
    const sidebar = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Sidebar.tsx'), 'utf8');
    const deck = fs.readFileSync(path.resolve(process.cwd(), 'src/components/StackedDeckCard.tsx'), 'utf8');

    expect(sidebar).toContain('Favorites · none yet');
    expect(sidebar).toContain('allShelves.slice(0, 4)');
    expect(sidebar).toContain('See all {allShelves.length}');
    expect(sidebar).not.toContain('max-h-[162px] overflow-y-auto');
    expect(sidebar).not.toContain('Quick Status');
    expect(sidebar).toContain('data-sidebar-notes-btn="true"');
    expect(sidebar).toContain('min-h-[44px]');
    expect(sidebar).toContain('Open Settings');
    expect(deck).toContain('touch-pan-x');
    expect(deck).not.toContain('data-no-drawer-swipe');
    expect(deck).toContain('ArrowUp');
    expect(deck).toContain('ArrowDown');
    expect(deck).toContain("loading={lazy ? 'lazy' : 'eager'}");
  });

  it('stays well under 50 ms long-task budget across 100 stack swipes in a 900-book library', () => {
    const books900 = Array.from({ length: 900 }, (_, i) => ({ id: `bk_${i}` }));
    const t0 = performance.now();

    let s = createInitialDeckState(books900.length, 0);
    for (let i = 0; i < 100; i += 1) {
      s = deckTransition(s, { type: 'DRAG_START' });
      s = deckTransition(s, { type: 'DRAG_MOVE', deltaY: -30, cardHeightPx: 66 });
      s = deckTransition(s, { type: 'DRAG_END', deltaY: -30, velocityY: -0.6, cardHeightPx: 66 });
      buildDeckSettleKeyframes(-30, 0, 18);
      getUnderCardVisuals(0.45);
      getDeckNeighbors(s.index, s.count);
      s = deckTransition(s, { type: 'SETTLE_COMPLETE' });
    }
    const elapsedMs = performance.now() - t0;
    expect(s.index).toBe(100);
    expect(elapsedMs).toBeLessThan(50);
  });
});

describe('createDeckSettleController WAAPI cancellation & strict haptic gating', () => {
  it('defers haptic until anim.onfinish and blocks stale onfinish haptics after cancel()', async () => {
    const { vi } = await import('vitest');
    const { createDeckSettleController } = await import('./stackedDeck');
    const { triggerHaptic } = await import('./haptics');

    const vibrateMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { vibrate: vibrateMock });

    const createdAnims: Array<{
      onfinish: (() => void) | null;
      oncancel: (() => void) | null;
      cancel: () => void;
      finished: Promise<void>;
      rejectFinished: (err: Error) => void;
    }> = [];

    const fakeEl = {
      animate: vi.fn(() => {
        let rejectFinished!: (err: Error) => void;
        const finished = new Promise<void>((_, reject) => {
          rejectFinished = reject;
        });
        const anim = {
          onfinish: null as (() => void) | null,
          oncancel: null as (() => void) | null,
          finished,
          rejectFinished,
          cancel() {
            rejectFinished(new Error('AbortError'));
            this.oncancel?.();
          },
        };
        createdAnims.push(anim);
        return anim as unknown as Animation;
      }),
    };

    const controller = createDeckSettleController();
    const resetTransforms = vi.fn();
    const onDone = vi.fn();

    // Normal swap: haptic MUST NOT fire before anim.onfinish()
    controller.settle({
      el: fakeEl,
      fromOffsetY: -28,
      targetOffsetY: 0,
      keyframes: [{ transform: 'translate3d(0, -28px, 0)' }, { transform: 'translate3d(0, 0, 0)' }],
      durationMs: 180,
      easing: 'linear',
      resetTransforms,
      onDone,
      emitHaptic: true,
      onHaptic: () => {
        triggerHaptic('tick');
      },
    });
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(controller.hasActiveAnimation()).toBe(true);

    // Finish first settle -> fires navigator.vibrate(10) exactly once
    createdAnims[0].onfinish?.();
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith(10);
    expect(resetTransforms).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(controller.hasActiveAnimation()).toBe(false);

    // Start second settle, interrupt via cancel() (simulating new gesture / unmount / list change)
    controller.settle({
      el: fakeEl,
      fromOffsetY: 28,
      targetOffsetY: 0,
      keyframes: [{ transform: 'translate3d(0, 28px, 0)' }, { transform: 'translate3d(0, 0, 0)' }],
      durationMs: 180,
      easing: 'linear',
      resetTransforms,
      onDone,
      emitHaptic: true,
      onHaptic: () => {
        triggerHaptic('tick');
      },
    });
    controller.cancel();
    // Stale onfinish must NOT trigger haptic or onDone
    createdAnims[1].onfinish?.();
    await Promise.resolve();
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(controller.hasActiveAnimation()).toBe(false);

    // Snap-back / cancel / 1-card bounce (emitHaptic: false) -> zero haptics
    controller.settle({
      el: fakeEl,
      fromOffsetY: -12,
      targetOffsetY: 0,
      keyframes: [{ transform: 'translate3d(0, -12px, 0)' }, { transform: 'translate3d(0, 0, 0)' }],
      durationMs: 180,
      easing: 'linear',
      resetTransforms,
      onDone,
      emitHaptic: false,
      onHaptic: () => {
        triggerHaptic('tick');
      },
    });
    createdAnims[2].onfinish?.();
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(2);

    // el.animate throwing falls back safely to immediate settle + haptic
    const throwingEl = {
      animate: vi.fn(() => {
        throw new Error('WAAPI unsupported');
      }),
    };
    controller.settle({
      el: throwingEl,
      fromOffsetY: -20,
      targetOffsetY: 0,
      keyframes: [],
      durationMs: 180,
      easing: 'linear',
      resetTransforms,
      onDone,
      emitHaptic: true,
      onHaptic: () => {
        triggerHaptic('tick');
      },
    });
    expect(vibrateMock).toHaveBeenCalledTimes(2);
    expect(vibrateMock).toHaveBeenLastCalledWith(10);
    expect(onDone).toHaveBeenCalledTimes(3);

    vi.unstubAllGlobals();
  });

  it('uses an opaque single foreground card without overlapping ghost text and attaches non-passive touchmove', async () => {
    const deckSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/StackedDeckCard.tsx'),
      'utf8'
    );
    expect(deckSrc).not.toContain('data-deck-slot="prev"');
    expect(deckSrc).not.toContain('data-deck-slot="next"');
    expect(deckSrc).toContain("addEventListener('touchmove', handleTouchMove, { passive: false })");
    expect(deckSrc).toContain('bg-[var(--surface)]');
    expect(deckSrc).toContain('touch-pan-x');
    expect(deckSrc).not.toContain('data-no-drawer-swipe');

    const { computeDeckPreviewOffset } = await import('../components/StackedDeckCard');
    expect(computeDeckPreviewOffset(0, 5)).toBe(0);
    expect(computeDeckPreviewOffset(200, 5)).toBe(28);
    expect(computeDeckPreviewOffset(-200, 5)).toBe(-28);
    expect(computeDeckPreviewOffset(20, 5)).toBeCloseTo(9);
    // Single-card elastic bounce clamped strictly to [-14, 14]
    expect(computeDeckPreviewOffset(200, 1)).toBe(14);
    expect(computeDeckPreviewOffset(-200, 1)).toBe(-14);
    expect(computeDeckPreviewOffset(10, 1)).toBeCloseTo(2.8);
  });

  it('keeps Sidebar as one vertical scroll container with 25 lists, 2x2 quick actions, and no duplicate view switcher', async () => {
    const React = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { Sidebar } = await import('../components/Sidebar');
    const { shouldDrawerCaptureMove } = await import('../components/Drawer');

    // Vertical and slightly diagonal scrolls inside an open drawer MUST never close it
    expect(shouldDrawerCaptureMove({ dx: 0, dy: -40, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })).toBe('ignore');
    expect(shouldDrawerCaptureMove({ dx: -12, dy: -20, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })).toBe('ignore');
    expect(shouldDrawerCaptureMove({ dx: -15, dy: 12, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })).toBe('ignore');
    // Clearly horizontal left swipe closes the open drawer
    expect(shouldDrawerCaptureMove({ dx: -40, dy: 6, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })).toBe('capture');
    // Right swipe inside an open drawer is ignored
    expect(shouldDrawerCaptureMove({ dx: 30, dy: 0, startedFromEdge: false, startedFromClosed: false, onStackedDeck: false })).toBe('ignore');

    const shelves25 = Array.from({ length: 25 }, (_, i) => ({
      id: `shelf_${i + 1}`,
      name: `List ${i + 1}`,
      icon: '📚',
      createdAt: 1000,
    }));

    const renderSidebar = (favorites: Array<{ id: string; title: string; author: string; genre: string; totalPages: number; pagesRead: number; status: 'completed'; rating: number; notes: string; addedAt: number; isFavorite: boolean }>) =>
      renderToStaticMarkup(
        React.createElement(Sidebar, {
          currentFilter: 'all',
          onFilterChange: () => {},
          counts: { all: 834, reading: 100, planned: 312, completed: 319, paused: 103, favorites: favorites.length },
          genres: { Fiction: 10 },
          readingGoal: { year: 2026, targetBooks: 50, targetPages: 15000 },
          shelves: shelves25,
          readingBooks: [],
          favoriteBooks: favorites,
          onOpenAddModal: () => {},
          onOpenGoalModal: () => {},
          onOpenQuotesHub: () => {},
          onOpenVocab: () => {},
          quotesCount: 12,
          isOpen: true,
          onToggleSidebar: () => {},
          pinned: true,
        })
      );

    // 0 favorites -> compact empty row
    const html0 = renderSidebar([]);
    expect(html0).toContain('data-sidebar-scroll="true"');
    expect(html0).toContain('overflow-y-auto overscroll-contain touch-pan-y');
    expect(html0).toContain('data-sidebar-quick-actions="true"');
    expect(html0).toContain('Quotes');
    expect(html0).toContain('Vocab');
    expect(html0).toContain('Goal 2026');
    expect(html0).toContain('data-sidebar-genre-btn="true"');
    expect(html0).toContain('See all 25');
    expect(html0).toContain('Favorites · none yet');
    expect(html0).not.toContain('data-deck-variant="favorites"');
    // New icon-only bottom bar order: Dashboard, Library, Shelves, Hubs, Cards
    const idxDash = html0.indexOf('aria-label="Dashboard"');
    const idxLib = html0.indexOf('aria-label="Library"');
    const idxShelves = html0.indexOf('aria-label="Shelves"');
    const idxHubs = html0.indexOf('aria-label="Hubs"');
    const idxCards = html0.indexOf('aria-label="Cards"');
    expect(idxDash).toBeGreaterThan(-1);
    expect(idxLib).toBeGreaterThan(idxDash);
    expect(idxShelves).toBeGreaterThan(idxLib);
    expect(idxHubs).toBeGreaterThan(idxShelves);
    expect(idxCards).toBeGreaterThan(idxHubs);
    expect(html0).toContain('data-bottom-nav-pill="true"');
    expect(html0).toContain('min-h-[48px] min-w-[48px]');
    expect(html0).not.toContain('Quick Status');
    expect(html0).toContain('data-sidebar-notes-btn="true"');
    expect(html0.indexOf('data-sidebar-notes-btn="true"')).toBeLessThan(
      html0.indexOf('data-curated-lists-card="true"')
    );

    // 1 favorite -> stacked card without counter/chevrons
    const fav1 = [
      { id: 'f1', title: 'Fav One', author: 'A', genre: 'Fiction', totalPages: 200, pagesRead: 200, status: 'completed' as const, rating: 5, notes: '', addedAt: 1, isFavorite: true },
    ];
    const html1 = renderSidebar(fav1);
    expect(html1).toContain('data-deck-variant="favorites"');
    expect(html1).not.toContain('data-deck-counter="true"');

    // Many favorites -> stacked card with 1/3 counter and chevrons
    const fav3 = [
      ...fav1,
      { id: 'f2', title: 'Fav Two', author: 'B', genre: 'Fiction', totalPages: 200, pagesRead: 200, status: 'completed' as const, rating: 5, notes: '', addedAt: 2, isFavorite: true },
      { id: 'f3', title: 'Fav Three', author: 'C', genre: 'Fiction', totalPages: 200, pagesRead: 200, status: 'completed' as const, rating: 4, notes: '', addedAt: 3, isFavorite: true },
    ];
    const html3 = renderSidebar(fav3);
    expect(html3).toContain('data-deck-variant="favorites"');
    expect(html3).toContain('1/3');
    expect(html3).toContain('Previous favorite book');
    expect(html3).toContain('Next favorite book');
  });
});

