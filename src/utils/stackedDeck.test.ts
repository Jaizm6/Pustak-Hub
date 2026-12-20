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
    expect(sidebar).toContain('aria-label={`${chip.fullLabel}: ${chip.count}`}');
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
