import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AlphaBucket,
  type AlphaIndexResult,
  getBucketFromPointerY,
  resolveAlphaJump,
} from '../utils/alphaIndex';
import { triggerHaptic } from '../utils/haptics';
import { resolveMotionConfig } from '../utils/motion';

export interface AlphaIndexScrollerProps {
  index: AlphaIndexResult;
  scrollElementRef: React.RefObject<HTMLElement | null>;
  onJumpToIndex: (itemIndex: number, bucket: AlphaBucket) => void;
  /** Optional key that wakes the strip when sort or filters change. */
  wakeKey?: string;
}

const IDLE_FADE_MS = 1600;
const BUBBLE_SIZE_PX = 40;

/**
 * Narrow right-edge A-Z (#) index scroller for Library Title/Author sorts.
 * - Uses only compositor properties (`transform`, `opacity`) — zero `backdrop-filter`.
 * - Respects `prefers-reduced-motion` and Performance mode (`data-perf="lite"`).
 * - Fades out when idle and wakes on scroll or interaction.
 * - Marks `data-no-drawer-swipe="true"` so horizontal edge swipes never trigger the drawer.
 */
export const AlphaIndexScroller: React.FC<AlphaIndexScrollerProps> = React.memo(({
  index,
  scrollElementRef,
  onJumpToIndex,
  wakeKey,
}) => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastBucketRef = useRef<AlphaBucket | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [isVisible, setIsVisible] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [activeBucket, setActiveBucket] = useState<AlphaBucket | null>(null);
  const [bubbleOffsetY, setBubbleOffsetY] = useState(0);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleIdleFade = useCallback(() => {
    clearIdleTimer();
    idleTimerRef.current = window.setTimeout(() => {
      if (activePointerIdRef.current === null) {
        setIsVisible(false);
      }
    }, IDLE_FADE_MS);
  }, [clearIdleTimer]);

  const wakeStrip = useCallback(() => {
    setIsVisible(true);
    scheduleIdleFade();
  }, [scheduleIdleFade]);

  // Wake briefly when mounted or when sort/filter changes
  useEffect(() => {
    wakeStrip();
    return clearIdleTimer;
  }, [wakeKey, wakeStrip, clearIdleTimer]);

  // Bring the strip back when the user scrolls the library container
  useEffect(() => {
    const scrollEl = scrollElementRef.current;
    if (!scrollEl) return;

    const handleScroll = () => {
      wakeStrip();
    };

    scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', handleScroll);
    };
  }, [scrollElementRef, wakeStrip]);

  const applyPointerAtY = useCallback(
    (clientY: number) => {
      const stripEl = stripRef.current;
      if (!stripEl) return;

      const rect = stripEl.getBoundingClientRect();
      if (rect.height <= 0) return;

      const rawBucket = getBucketFromPointerY(clientY, rect.top, rect.height, index.buckets);
      const target = resolveAlphaJump(index, rawBucket);
      if (!target) return;

      const clampedY = Math.max(
        0,
        Math.min(Math.max(0, rect.height - BUBBLE_SIZE_PX), clientY - rect.top - BUBBLE_SIZE_PX / 2)
      );
      setBubbleOffsetY(Math.round(clampedY));

      if (lastBucketRef.current !== target.bucket) {
        lastBucketRef.current = target.bucket;
        setActiveBucket(target.bucket);
        triggerHaptic('tick');
        onJumpToIndex(target.itemIndex, target.bucket);
      }
    },
    [index, onJumpToIndex]
  );

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      activePointerIdRef.current = e.pointerId;
      clearIdleTimer();
      setIsVisible(true);
      setIsDragging(true);
      lastBucketRef.current = null;

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }

      applyPointerAtY(e.clientY);
    },
    [applyPointerAtY, clearIdleTimer]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      applyPointerAtY(e.clientY);
    },
    [applyPointerAtY]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      activePointerIdRef.current = null;
      lastBucketRef.current = null;
      setIsDragging(false);
      setActiveBucket(null);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
      scheduleIdleFade();
    },
    [scheduleIdleFade]
  );

  if (index.total === 0 || index.availableBuckets.length === 0) {
    return null;
  }

  const motion = resolveMotionConfig();
  const fadeDurationMs =
    motion.profile === 'reduced'
      ? motion.durationMs
      : motion.profile === 'lite'
        ? motion.durationMs
        : 180;
  const bubbleDurationMs = motion.profile === 'reduced' ? motion.durationMs : 120;

  return (
    <div
      data-alpha-scroller="true"
      data-no-drawer-swipe="true"
      data-visible={isVisible || isDragging ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      aria-label="A to Z index scroller"
      role="navigation"
      className="absolute z-20 right-[max(2px,env(safe-area-inset-right,0px))] top-2 bottom-[max(6.25rem,calc(env(safe-area-inset-bottom,0px)+5.5rem))] flex items-center pointer-events-none select-none"
    >
      {/* Floating letter bubble (transform/opacity only, no backdrop-filter) */}
      <div
        aria-hidden="true"
        data-alpha-bubble="true"
        className="absolute right-7 top-0 w-10 h-10 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] shadow-lg flex items-center justify-center font-serif-title font-bold text-lg pointer-events-none will-change-transform"
        style={{
          transform: `translate3d(0, ${bubbleOffsetY}px, 0) scale(${isDragging && activeBucket ? 1 : 0.85})`,
          opacity: isDragging && activeBucket ? 1 : 0,
          transition: `opacity ${bubbleDurationMs}ms ease-out`,
        }}
      >
        {activeBucket ?? ''}
      </div>

      {/* Narrow touch strip (~20px visual width, full-height vertical drag zone) */}
      <div
        ref={stripRef}
        data-alpha-strip="true"
        data-no-drawer-swipe="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="pointer-events-auto w-5 h-full max-h-full py-1 rounded-full bg-[var(--surface)]/90 border border-[var(--border)]/70 shadow-sm flex flex-col items-center justify-between touch-none cursor-pointer overflow-hidden"
        style={{
          opacity: isVisible || isDragging ? 1 : 0,
          transition: `opacity ${fadeDurationMs}ms ease-out`,
        }}
      >
        {index.buckets.map((letter) => {
          const isPopulated = index.firstIndexByBucket.has(letter);
          const isActive = isDragging && activeBucket === letter;
          return (
            <span
              key={letter}
              data-alpha-letter={letter}
              data-empty={isPopulated ? 'false' : 'true'}
              className={`flex-1 min-h-0 w-full flex items-center justify-center font-mono text-[8.5px] sm:text-[9px] font-bold leading-none pointer-events-none will-change-transform ${
                isActive
                  ? 'text-[var(--amber)]'
                  : isPopulated
                    ? 'text-[var(--text2)]'
                    : 'text-[var(--text3)] opacity-35'
              }`}
              style={{
                transform: isActive ? 'scale(1.28)' : 'scale(1)',
                transition: `transform ${motion.profile === 'reduced' ? 0 : 100}ms ease-out`,
              }}
            >
              {letter}
            </span>
          );
        })}
      </div>
    </div>
  );
});

AlphaIndexScroller.displayName = 'AlphaIndexScroller';
