import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { triggerHaptic } from '../utils/haptics';
import { recordTouchPreventDefault } from '../utils/scrollDebug';
import { MOTION_DURATION, resolveMotionConfig } from '../utils/motion';
import {
  buildDeckSettleKeyframes,
  computeDeckListKey,
  createDeckSettleController,
  createInitialDeckState,
  deckTransition,
  formatDeckCounter,
  getDeckNeighbors,
  lockDeckAxis,
  type DeckAxis,
  type StackedDeckState,
} from '../utils/stackedDeck';

export type DeckVariant = 'reading' | 'favorites';

const MULTI_DRAG_FACTOR = 0.45;
const MULTI_DRAG_MAX_PX = 28;
const SINGLE_BOUNCE_FACTOR = 0.28;
const SINGLE_BOUNCE_MAX_PX = 14;
const SWIPE_SWAP_MIN_PX = 18;
const CLICK_SUPPRESS_MS = 350;

/** Computes damped GPU drag preview offset so swipes feel crisp without exposing empty space. */
export function computeDeckPreviewOffset(dy: number, count: number): number {
  if (!Number.isFinite(dy) || dy === 0) return 0;
  if (count <= 1) {
    return Math.max(-SINGLE_BOUNCE_MAX_PX, Math.min(SINGLE_BOUNCE_MAX_PX, dy * SINGLE_BOUNCE_FACTOR));
  }
  return Math.max(-MULTI_DRAG_MAX_PX, Math.min(MULTI_DRAG_MAX_PX, dy * MULTI_DRAG_FACTOR));
}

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

/** Silently warms the next book cover without rendering any visible text layer behind the active card. */
const SilentCoverPreload: React.FC<{ book: Book; fallbackIcon: React.ReactNode }> = ({
  book,
  fallbackIcon,
}) => (
  <div aria-hidden="true" className="hidden">
    <DeckCoverThumb book={book} lazy={true} fallbackIcon={fallbackIcon} badgeClassName="" />
  </div>
);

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
 * - Single opaque foreground card with clean decorative deck-edge peek underneath (zero ghost/residual text bleed).
 * - Native non-passive `touchmove` listener cancels outer sidebar vertical scroll after 8 px vertical axis lock,
 *   while keeping `touch-pan-x` so horizontal drawer close-swipes always pass straight to Drawer.
 * - Damped drag preview (`[-28, 28]` px multi-card, `[-14, 14]` px single-card bounce) with GPU `translate3d` settle.
 * - Swaps cleanly on `>= 18 px` swipe, flick velocity (`> 0.5 px/ms`), chevrons, or ArrowUp/ArrowDown.
 * - Emits subtle haptic tick strictly on settle finish when the active card index actually changes.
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

  const applyDragTransform = useCallback((rawDeltaY: number, itemCount: number) => {
    const clamped = computeDeckPreviewOffset(rawDeltaY, itemCount);
    liveOffsetYRef.current = clamped;
    const el = currentCardRef.current;
    if (el) {
      el.style.transition = 'none';
      el.style.transform = `translate3d(0, ${clamped.toFixed(2)}px, 0)`;
    }
  }, []);

  const resetTransforms = useCallback(() => {
    liveOffsetYRef.current = 0;
    const el = currentCardRef.current;
    if (el) {
      el.style.transition = '';
      el.style.transform = '';
    }
  }, []);

  const runSettle = useCallback(
    (fromOffsetY: number, onDone: () => void, emitHaptic: boolean) => {
      const cfg = resolveMotionConfig();
      const durationMs =
        cfg.profile === 'reduced'
          ? MOTION_DURATION.reducedFade
          : cfg.profile === 'lite'
            ? MOTION_DURATION.perfLite
            : 180;

      const el = currentCardRef.current;
      if (el) {
        el.style.transition = 'none';
        el.style.transform = 'translate3d(0, 0, 0)';
      }

      const keyframes =
        cfg.profile === 'reduced'
          ? [{ opacity: 0.65 }, { opacity: 1 }]
          : cfg.profile === 'lite'
            ? [
                { transform: `translate3d(0, ${fromOffsetY.toFixed(2)}px, 0)` },
                { transform: 'translate3d(0, 0px, 0)' },
              ]
            : buildDeckSettleKeyframes(fromOffsetY, 0, 16, durationMs);

      settleControllerRef.current?.settle({
        el,
        fromOffsetY,
        targetOffsetY: 0,
        keyframes,
        durationMs,
        easing: cfg.profile === 'full' ? 'linear' : 'cubic-bezier(0.22, 1, 0.36, 1)',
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

      const nudgeFromY = delta > 0 ? 18 : -18;
      liveOffsetYRef.current = nudgeFromY;
      runSettle(
        nudgeFromY,
        () => {
          const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
          stateRef.current = settled;
          setDeckState(settled);
        },
        true
      );
    },
    [cancelSettle, runSettle]
  );

  const startGesture = useCallback(
    (source: 'touch' | 'pointer', id: number, x: number, y: number) => {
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
    },
    []
  );

  const moveGesture = useCallback(
    (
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
        cancelSettle();
        const cur = stateRef.current;
        if (cur.count > 1) {
          stateRef.current = deckTransition(cur, {
            type: 'DRAG_START',
            currentOffsetY: liveOffsetYRef.current,
          });
        }
      }

      if (g.axis === 'vertical') {
        cancelNative();
        const cur = stateRef.current;
        if (cur.count > 1) {
          stateRef.current = deckTransition(cur, {
            type: 'DRAG_MOVE',
            deltaY: dy,
            cardHeightPx: g.cardHeight,
          });
        }
        applyDragTransform(dy, cur.count);
      }
    },
    [applyDragTransform, cancelSettle]
  );

  const endGesture = useCallback(
    (source: 'touch' | 'pointer', id: number, y: number, cancelled: boolean) => {
      const g = gestureRef.current;
      if (!g || g.source !== source || g.id !== id) return;
      gestureRef.current = null;

      if (g.axis !== 'vertical') return;
      const deltaY = y - g.startY;
      if (Math.abs(deltaY) >= 12) {
        suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESS_MS;
      }

      if (cancelled) {
        const cur = stateRef.current;
        if (cur.count > 1) {
          stateRef.current = deckTransition(cur, { type: 'DRAG_CANCEL' });
        }
        runSettle(
          liveOffsetYRef.current,
          () => {
            const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
            stateRef.current = settled;
            setDeckState(settled);
          },
          false
        );
        return;
      }

      const cur = stateRef.current;
      if (cur.count <= 1) {
        runSettle(
          liveOffsetYRef.current,
          () => {
            const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
            stateRef.current = settled;
            setDeckState(settled);
          },
          false
        );
        return;
      }

      const prevIdx = cur.index;
      // Ensure >= 18 px vertical drags always swap responsively (matching the deck feel)
      const effectiveDeltaY =
        Math.abs(deltaY) >= SWIPE_SWAP_MIN_PX
          ? Math.sign(deltaY) * Math.max(Math.abs(deltaY), g.cardHeight * 0.35)
          : deltaY;
      const next = deckTransition(cur, {
        type: 'DRAG_END',
        deltaY: effectiveDeltaY,
        velocityY: g.velocityY,
        cardHeightPx: g.cardHeight,
      });
      const didSwap = next.index !== prevIdx;

      stateRef.current = next;
      setDeckState(next);

      const fromOffsetY = didSwap
        ? next.settleDirection > 0
          ? 18
          : -18
        : liveOffsetYRef.current;

      runSettle(
        fromOffsetY,
        () => {
          const settled = deckTransition(stateRef.current, { type: 'SETTLE_COMPLETE' });
          stateRef.current = settled;
          setDeckState(settled);
        },
        didSwap
      );
    },
    [runSettle]
  );

  // Attach native non-passive touch listeners only when count > 1 so multi-card vertical drags
  // swap inside the deck while single-card decks pass vertical scrolling straight through to the sidebar.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || count <= 1) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if ((e.target as Element | null)?.closest('[data-deck-controls="true"]')) return;
      const t = e.touches[0];
      startGesture('touch', t.identifier, t.clientX, t.clientY);
    };

    const handleTouchMove = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g || g.source !== 'touch') return;
      const t = Array.from(e.touches).find((item) => item.identifier === g.id);
      if (!t) return;
      moveGesture('touch', t.identifier, t.clientX, t.clientY, () => {
        if (e.cancelable) {
          recordTouchPreventDefault('StackedDeckCard.onTouchMove', 'touchmove');
          e.preventDefault();
        }
        e.stopPropagation();
      });
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const g = gestureRef.current;
      if (!g || g.source !== 'touch') return;
      const t = Array.from(e.changedTouches).find((item) => item.identifier === g.id);
      endGesture('touch', g.id, t ? t.clientY : g.lastY, false);
    };

    const handleTouchCancel = () => {
      const g = gestureRef.current;
      if (!g || g.source !== 'touch') return;
      endGesture('touch', g.id, g.lastY, true);
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [count, startGesture, moveGesture, endGesture]);

  const borderClass = isReading ? 'border-emerald-500/40' : 'border-amber-400/45';
  const tintOverlayClass = isReading ? 'bg-emerald-500/[0.06]' : 'bg-amber-400/[0.06]';
  const dividerClass = isReading ? 'border-emerald-500/20' : 'border-amber-400/25';
  const peekClass = isReading
    ? 'border-emerald-500/30 bg-emerald-500/[0.08]'
    : 'border-amber-400/30 bg-amber-400/[0.08]';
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

  const { currentIndex, nextIndex } = getDeckNeighbors(deckState.index, count);
  const currentBook = books[currentIndex];
  const nextBook = nextIndex !== null ? books[nextIndex] : null;

  return (
    <div
      className={`relative ${count > 1 ? 'pb-1' : ''}`}
      data-stacked-deck="true"
      data-deck-variant={variant}
    >
      {/* Hidden preload for next cover so swaps feel instant with zero ghosted text bleed */}
      {nextBook && <SilentCoverPreload book={nextBook} fallbackIcon={fallbackIcon} />}

      {/* Clean decorative back-deck peek edge (no overlapping text!) */}
      {count > 1 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-2.5 bottom-0 h-3 rounded-b-[16px] border ${peekClass} z-0`}
        />
      )}

      {/* Opaque foreground swipeable card */}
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
        className={`relative z-10 h-[66px] ${count > 1 ? 'touch-pan-x' : 'touch-pan-y'} outline-none focus-visible:ring-2 focus-visible:ring-[var(--amber)] rounded-[18px]`}
      >
        <div
          ref={currentCardRef}
          data-deck-slot="current"
          className={`relative h-full w-full rounded-[18px] bg-[var(--surface)] border ${borderClass} overflow-hidden flex items-center will-change-transform shadow-2xs`}
        >
          {/* Subtle tonal surface tint over opaque var(--surface) */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${tintOverlayClass}`}
          />

          <div className={`relative z-10 flex items-center flex-1 min-w-0 px-2.5 ${count > 1 ? 'pr-1' : ''}`}>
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
              className={`relative z-20 shrink-0 w-11 h-full flex flex-col items-center justify-center border-l ${dividerClass} bg-[var(--surface)]`}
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
      </div>
    </div>
  );
};
