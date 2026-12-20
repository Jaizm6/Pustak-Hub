import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { triggerHaptic } from '../utils/haptics';
import { MOTION_DURATION, resolveMotionConfig } from '../utils/motion';
import {
  buildDeckSettleKeyframes,
  clampDeckDragOffset,
  computeDeckListKey,
  createDeckSettleController,
  createInitialDeckState,
  deckTransition,
  formatDeckCounter,
  getDeckNeighbors,
  getUnderCardVisuals,
  lockDeckAxis,
  type DeckAxis,
  type StackedDeckState,
} from '../utils/stackedDeck';

export type DeckVariant = 'reading' | 'favorites';

interface StackedDeckCardProps {
  books: Book[];
  variant: DeckVariant;
  title: string;
  emptyTitle?: string;
  emptySubtitle?: string;
  fallbackIcon: React.ReactNode;
  onSelectBook: (book: Book) => void;
  onEmptyClick?: () => void;
}

interface DeckCoverThumbProps {
  book: Book;
  lazy: boolean;
  fallbackIcon: React.ReactNode;
  badgeClassName: string;
}

const DeckCoverThumb: React.FC<DeckCoverThumbProps> = ({
  book,
  lazy,
  fallbackIcon,
  badgeClassName,
}) => {
  const { src } = useBookCover(book);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={34}
        height={46}
        loading={lazy ? 'lazy' : 'eager'}
        decoding="async"
        referrerPolicy="no-referrer"
        className="w-[34px] h-[46px] rounded-[7px] object-cover shrink-0 border border-white/15 bg-[var(--surface2)]"
      />
    );
  }
  return (
    <span
      className={`w-[34px] h-[46px] rounded-[7px] shrink-0 flex items-center justify-center border ${badgeClassName}`}
    >
      {fallbackIcon}
    </span>
  );
};

interface CardFaceProps {
  book: Book;
  variant: DeckVariant;
  title: string;
  count: number;
  lazyCover: boolean;
  fallbackIcon: React.ReactNode;
  onTap: () => void;
}

const CardFace: React.FC<CardFaceProps> = ({
  book,
  variant,
  title,
  count,
  lazyCover,
  fallbackIcon,
  onTap,
}) => {
  const isReading = variant === 'reading';
  const accentLabel = isReading
    ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-amber-700 dark:text-amber-400';
  const hoverTitle = isReading ? 'group-hover:text-emerald-500' : 'group-hover:text-amber-500';
  const badgeClass = isReading
    ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
    : 'bg-amber-400/18 border-amber-400/35 text-amber-500';

  const progressText =
    isReading && book.totalPages > 0
      ? ` · ${Math.min(100, Math.round(((book.pagesRead || 0) / book.totalPages) * 100))}%`
      : !isReading && book.rating > 0
        ? ` · ★ ${book.rating}`
        : '';

  return (
    <button
      type="button"
      onClick={onTap}
      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group py-0.5"
    >
      <DeckCoverThumb
        book={book}
        lazy={lazyCover}
        fallbackIcon={fallbackIcon}
        badgeClassName={badgeClass}
      />
      <div className="min-w-0 flex-1">
        <div className={`text-[10.5px] font-extrabold uppercase tracking-wider leading-none ${accentLabel}`}>
          {title} ({count})
        </div>
        <div
          className={`text-[12px] font-extrabold uppercase tracking-tight text-[var(--text)] ${hoverTitle} truncate mt-1 leading-tight transition-colors`}
        >
          {book.title}
        </div>
        <div className="text-[11px] text-[var(--text3)] truncate mt-0.5 leading-tight">
          {book.author || 'Unknown Author'}
          {progressText}
        </div>
      </div>
    </button>
  );
};

/**
 * Vertically swipeable stacked card deck (Reading Now / Favorites):
 * - Renders ONLY 3 card slots (prev, current, next); lazy-loads the next cover.
 * - 8 px axis lock: vertical (`touch-pan-x`) belongs to the card; horizontal passes straight to Drawer.
 * - Release by velocity (> 0.5 px/ms) or distance (> 30% of card height); clamped critically damped spring settle.
 * - Gentle <= 24 px rubber-band at first/last boundary.
 * - Preserves index while drawer is closed; resets index to 0 when the list changes.
 */
export const StackedDeckCard: React.FC<StackedDeckCardProps> = ({
  books,
  variant,
  title,
  emptyTitle = 'Nil',
  emptySubtitle = 'No books yet',
  fallbackIcon,
  onSelectBook,
  onEmptyClick,
}) => {
  const isReading = variant === 'reading';
  const count = books.length;
  const listKey = useMemo(() => computeDeckListKey(books.map((b) => b.id)), [books]);
  const prevListKeyRef = useRef(listKey);

  const [deckState, setDeckState] = useState<StackedDeckState>(() => createInitialDeckState(count, 0));
  const stateRef = useRef<StackedDeckState>(deckState);
  stateRef.current = deckState;

  const viewportRef = useRef<HTMLDivElement>(null);
  const currentCardRef = useRef<HTMLDivElement>(null);
  const prevCardRef = useRef<HTMLDivElement>(null);
  const nextCardRef = useRef<HTMLDivElement>(null);
  const settleControllerRef = useRef<ReturnType<typeof createDeckSettleController> | null>(null);
  if (!settleControllerRef.current) {
    settleControllerRef.current = createDeckSettleController();
  }
  const suppressClickUntilRef = useRef(0);
  const liveOffsetYRef = useRef(0);

  const gestureRef = useRef<{
    source: 'touch' | 'pointer' | null;
    id: number;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    axis: DeckAxis;
    cardHeight: number;
  } | null>(null);

  const cancelSettle = useCallback(() => {
    settleControllerRef.current?.cancel();
  }, []);

  // Reset position to 0 when the list changes; keep position while panel simply closes/reopens
  useEffect(() => {
    if (prevListKeyRef.current !== listKey) {
      prevListKeyRef.current = listKey;
      cancelSettle();
      liveOffsetYRef.current = 0;
      const reset = deckTransition(stateRef.current, {
        type: 'LIST_CHANGED',
        count,
        resetIndex: true,
      });
      stateRef.current = reset;
      setDeckState(reset);
    }
  }, [cancelSettle, count, listKey]);

  useEffect(() => () => cancelSettle(), [cancelSettle]);

  const applyDragTransforms = useCallback((offsetY: number, cardHeight: number) => {
    liveOffsetYRef.current = offsetY;
    const h = Math.max(1, cardHeight);
    const progress = Math.min(1, Math.abs(offsetY) / h);
    const under = getUnderCardVisuals(progress);

    if (currentCardRef.current) {
      currentCardRef.current.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
      currentCardRef.current.style.opacity = '1';
    }
    if (nextCardRef.current) {
      const active = offsetY < -0.5;
      nextCardRef.current.style.transform = active
        ? `scale(${under.scale.toFixed(4)})`
        : 'scale(0.92)';
      nextCardRef.current.style.opacity = active ? String(under.opacity) : '0';
    }
    if (prevCardRef.current) {
      const active = offsetY > 0.5;
      prevCardRef.current.style.transform = active
        ? `scale(${under.scale.toFixed(4)})`
        : 'scale(0.92)';
      prevCardRef.current.style.opacity = active ? String(under.opacity) : '0';
    }
  }, []);

  const resetTransforms = useCallback(() => {
    liveOffsetYRef.current = 0;
    if (currentCardRef.current) {
      currentCardRef.current.style.transform = 'translate3d(0, 0px, 0)';
      currentCardRef.current.style.opacity = '1';
    }
    if (nextCardRef.current) {
      nextCardRef.current.style.transform = 'scale(0.92)';
      nextCardRef.current.style.opacity = '0';
    }
    if (prevCardRef.current) {
      prevCardRef.current.style.transform = 'scale(0.92)';
      prevCardRef.current.style.opacity = '0';
    }
  }, []);

  const runSettle = useCallback(
    (fromOffsetY: number, targetOffsetY: number, onDone: () => void, emitHaptic: boolean) => {
      const cfg = resolveMotionConfig();
      const durationMs =
        cfg.profile === 'reduced'
          ? MOTION_DURATION.reducedFade
          : cfg.profile === 'lite'
            ? MOTION_DURATION.perfLite
            : MOTION_DURATION.panelClose;

      const keyframes =
        cfg.profile === 'reduced'
          ? [{ opacity: 0.45 }, { opacity: 1 }]
          : cfg.profile === 'lite'
            ? [
                { transform: `translate3d(0, ${fromOffsetY.toFixed(2)}px, 0)`, opacity: 0.85 },
                { transform: `translate3d(0, ${targetOffsetY.toFixed(2)}px, 0)`, opacity: 1 },
              ]
            : buildDeckSettleKeyframes(fromOffsetY, targetOffsetY, 18, durationMs);

      settleControllerRef.current?.settle({
        el: currentCardRef.current,
        fromOffsetY,
        targetOffsetY,
        keyframes,
        durationMs,
        easing: cfg.profile === 'full' ? 'linear' : 'ease-out',
        resetTransforms,
        onDone,
        emitHaptic,
        onHaptic: () => {
          triggerHaptic('tick');
        },
      });
    },
    [resetTransforms]
  );

  const stepDeck = useCallback(
    (delta: -1 | 1, wrap: boolean) => {
      const cur = stateRef.current;
      const next = deckTransition(cur, { type: 'STEP', delta, wrap });
      if (next.index === cur.index) return;

      cancelSettle();
      // Update index and counter immediately
      stateRef.current = next;
      setDeckState(next);

      const height = viewportRef.current?.getBoundingClientRect().height || 66;
      const incomingFromY = delta > 0 ? Math.min(28, height * 0.4) : -Math.min(28, height * 0.4);
      applyDragTransforms(incomingFromY, height);
      runSettle(
        incomingFromY,
        0,
        () => {
          const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
          stateRef.current = settled;
          setDeckState(settled);
        },
        true
      );
    },
    [applyDragTransforms, cancelSettle, runSettle]
  );

  const startGesture = (source: 'touch' | 'pointer', id: number, x: number, y: number) => {
    if (count <= 1) return;
    const rectHeight = viewportRef.current?.getBoundingClientRect().height || 66;
    gestureRef.current = {
      source,
      id,
      startX: x,
      startY: y,
      lastY: y,
      lastTime: performance.now(),
      velocityY: 0,
      axis: 'none',
      cardHeight: Math.max(48, rectHeight),
    };
  };

  const moveGesture = (
    source: 'touch' | 'pointer',
    id: number,
    x: number,
    y: number,
    cancelNative: () => void
  ) => {
    const g = gestureRef.current;
    if (!g || g.source !== source || g.id !== id) return;

    const dx = x - g.startX;
    const dy = y - g.startY;
    const now = performance.now();
    const dt = Math.max(1, now - g.lastTime);
    g.velocityY = (y - g.lastY) / dt;
    g.lastY = y;
    g.lastTime = now;

    if (g.axis === 'none') {
      const locked = lockDeckAxis(dx, dy);
      if (locked === 'none') return;
      if (locked === 'horizontal') {
        // Horizontal movement passes cleanly to Drawer close swipe
        gestureRef.current = null;
        return;
      }
      g.axis = 'vertical';
      // Interrupt any mid-flight settle seamlessly from its live vertical offset
      const liveY = liveOffsetYRef.current;
      cancelSettle();
      const dragState = deckTransition(stateRef.current, {
        type: 'DRAG_START',
        currentOffsetY: liveY,
      });
      stateRef.current = dragState;
    }

    if (g.axis === 'vertical') {
      cancelNative();
      const cur = stateRef.current;
      const clamped = clampDeckDragOffset(dy, cur.index, cur.count, g.cardHeight);
      const next = deckTransition(cur, {
        type: 'DRAG_MOVE',
        deltaY: dy,
        cardHeightPx: g.cardHeight,
      });
      stateRef.current = next;
      applyDragTransforms(clamped.offsetY, g.cardHeight);
    }
  };

  const endGesture = (source: 'touch' | 'pointer', id: number, y: number, cancelled: boolean) => {
    const g = gestureRef.current;
    if (!g || g.source !== source || g.id !== id) return;
    gestureRef.current = null;

    if (g.axis !== 'vertical') return;
    suppressClickUntilRef.current = performance.now() + 260;

    if (cancelled) {
      const next = deckTransition(stateRef.current, { type: 'DRAG_CANCEL' });
      stateRef.current = next;
      runSettle(
        liveOffsetYRef.current,
        0,
        () => {
          const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
          stateRef.current = settled;
          setDeckState(settled);
        },
        false
      );
      return;
    }

    const deltaY = y - g.startY;
    const prevIdx = stateRef.current.index;
    const next = deckTransition(stateRef.current, {
      type: 'DRAG_END',
      deltaY,
      velocityY: g.velocityY,
      cardHeightPx: g.cardHeight,
    });
    const didSwap = next.index !== prevIdx;

    // Update index and counter immediately
    stateRef.current = next;
    setDeckState(next);

    const incomingFromY = didSwap
      ? next.settleDirection > 0
        ? Math.min(28, g.cardHeight * 0.42)
        : -Math.min(28, g.cardHeight * 0.42)
      : liveOffsetYRef.current;

    if (didSwap) {
      applyDragTransforms(incomingFromY, g.cardHeight);
    }

    runSettle(
      incomingFromY,
      0,
      () => {
        const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
        stateRef.current = settled;
        setDeckState(settled);
      },
      didSwap
    );
  };

  const borderClass = isReading ? 'border-emerald-500/35' : 'border-amber-400/40';
  const tintBgClass = isReading ? 'bg-emerald-500/[0.04]' : 'bg-amber-400/[0.04]';
  const dividerClass = isReading ? 'border-emerald-500/20' : 'border-amber-400/25';
  const peekClass = isReading
    ? 'border-emerald-500/30 bg-emerald-500/[0.07]'
    : 'border-amber-400/30 bg-amber-400/[0.07]';
  const chevronHover = isReading
    ? 'hover:text-emerald-500 hover:bg-emerald-500/10'
    : 'hover:text-amber-500 hover:bg-amber-500/10';
  const labelClass = isReading
    ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-amber-700 dark:text-amber-400';

  if (count === 0) {
    return (
      <button
        type="button"
        onClick={onEmptyClick}
        className={`w-full rounded-[16px] bg-[var(--surface)] border ${borderClass} px-2.5 py-2 flex items-center gap-2 text-left cursor-pointer hover:bg-[var(--surface2)]/40 transition-colors`}
      >
        <span className="shrink-0">{fallbackIcon}</span>
        <div className="min-w-0 flex-1">
          <div className={`text-[10.5px] font-extrabold uppercase tracking-wider leading-none ${labelClass}`}>
            {title} (0)
          </div>
          <div className="text-[11px] text-[var(--text3)] truncate mt-0.5 leading-tight">
            {emptyTitle} · {emptySubtitle}
          </div>
        </div>
      </button>
    );
  }

  const { prevIndex, currentIndex, nextIndex } = getDeckNeighbors(deckState.index, count);
  const currentBook = books[currentIndex];
  const prevBook = prevIndex !== null ? books[prevIndex] : null;
  const nextBook = nextIndex !== null ? books[nextIndex] : null;

  return (
    <div
      className="relative"
      data-stacked-deck="true"
      data-deck-variant={variant}
    >
      <div
        ref={viewportRef}
        tabIndex={count > 1 ? 0 : undefined}
        role={count > 1 ? 'region' : undefined}
        aria-label={`${title} deck, ${formatDeckCounter(currentIndex, count)}. Swipe up or down or use arrow keys to switch books.`}
        onKeyDown={(e) => {
          if (count <= 1) return;
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            stepDeck(-1, true);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            stepDeck(1, true);
          }
        }}
        onClickCapture={(e) => {
          if (performance.now() < suppressClickUntilRef.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          if ((e.target as Element | null)?.closest('[data-deck-controls="true"]')) return;
          const t = e.touches[0];
          startGesture('touch', t.identifier, t.clientX, t.clientY);
        }}
        onTouchMove={(e) => {
          const g = gestureRef.current;
          if (!g || g.source !== 'touch') return;
          const t = Array.from(e.touches).find((item) => item.identifier === g.id);
          if (!t) return;
          moveGesture('touch', t.identifier, t.clientX, t.clientY, () => {
            if (e.cancelable) e.preventDefault();
          });
        }}
        onTouchEnd={(e) => {
          const g = gestureRef.current;
          if (!g || g.source !== 'touch') return;
          const t = Array.from(e.changedTouches).find((item) => item.identifier === g.id);
          endGesture('touch', g.id, t ? t.clientY : g.lastY, false);
        }}
        onTouchCancel={() => {
          const g = gestureRef.current;
          if (!g || g.source !== 'touch') return;
          endGesture('touch', g.id, g.lastY, true);
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch' || (e.pointerType === 'mouse' && e.button !== 0)) return;
          if ((e.target as Element | null)?.closest('[data-deck-controls="true"]')) return;
          startGesture('pointer', e.pointerId, e.clientX, e.clientY);
          try {
            e.currentTarget.setPointerCapture?.(e.pointerId);
          } catch {}
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'touch') return;
          moveGesture('pointer', e.pointerId, e.clientX, e.clientY, () => {
            if (e.cancelable) e.preventDefault();
          });
        }}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') return;
          try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
          } catch {}
          endGesture('pointer', e.pointerId, e.clientY, false);
        }}
        onPointerCancel={(e) => {
          if (e.pointerType === 'touch') return;
          try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }
          } catch {}
          endGesture('pointer', e.pointerId, e.clientY, true);
        }}
        className={`relative z-10 h-[66px] rounded-[18px] bg-[var(--surface)] border ${borderClass} overflow-hidden touch-pan-x outline-none focus-visible:ring-2 focus-visible:ring-[var(--amber)]`}
      >
        {/* Previous card underneath (only rendered when available; max 3 DOM cards total) */}
        {prevBook && (
          <div
            ref={prevCardRef}
            aria-hidden="true"
            data-deck-slot="prev"
            style={{ opacity: 0, transform: 'scale(0.92)' }}
            className={`absolute inset-0 flex items-center pl-2.5 pr-12 ${tintBgClass} pointer-events-none will-change-[transform,opacity]`}
          >
            <CardFace
              book={prevBook}
              variant={variant}
              title={title}
              count={count}
              lazyCover={true}
              fallbackIcon={fallbackIcon}
              onTap={() => {}}
            />
          </div>
        )}

        {/* Next card underneath (lazy-loaded cover) */}
        {nextBook && (
          <div
            ref={nextCardRef}
            aria-hidden="true"
            data-deck-slot="next"
            style={{ opacity: 0, transform: 'scale(0.92)' }}
            className={`absolute inset-0 flex items-center pl-2.5 pr-12 ${tintBgClass} pointer-events-none will-change-[transform,opacity]`}
          >
            <CardFace
              book={nextBook}
              variant={variant}
              title={title}
              count={count}
              lazyCover={true}
              fallbackIcon={fallbackIcon}
              onTap={() => {}}
            />
          </div>
        )}

        {/* Active front card (moves 1:1 with thumb translateY) */}
        <div
          ref={currentCardRef}
          data-deck-slot="current"
          className={`absolute inset-0 flex items-center px-2.5 ${count > 1 ? 'pr-12' : ''} ${tintBgClass} will-change-[transform,opacity]`}
        >
          <CardFace
            book={currentBook}
            variant={variant}
            title={title}
            count={count}
            lazyCover={false}
            fallbackIcon={fallbackIcon}
            onTap={() => onSelectBook(currentBook)}
          />
        </div>

        {/* Fixed right-edge chevron controls & instant counter */}
        {count > 1 && (
          <div
            data-deck-controls="true"
            className={`absolute right-0 inset-y-0 w-11 flex flex-col items-center justify-center border-l ${dividerClass} bg-[var(--surface)]/95 z-20`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                stepDeck(-1, true);
              }}
              aria-label={isReading ? 'Previous reading book' : 'Previous favorite book'}
              className={`p-0.5 rounded-md text-[var(--text3)] ${chevronHover} transition-colors cursor-pointer`}
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <span
              data-deck-counter="true"
              className="text-[10px] font-bold font-mono tabular-nums text-[var(--text2)] leading-none my-0.5"
            >
              {formatDeckCounter(currentIndex, count)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                stepDeck(1, true);
              }}
              aria-label={isReading ? 'Next reading book' : 'Next favorite book'}
              className={`p-0.5 rounded-md text-[var(--text3)] ${chevronHover} transition-colors cursor-pointer`}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {count > 1 && (
        <div
          aria-hidden="true"
          className={`mx-3 h-1 -mt-px rounded-b-lg border-x border-b ${peekClass}`}
        />
      )}
    </div>
  );
};
