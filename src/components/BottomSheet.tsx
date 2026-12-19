import React, { useCallback, useEffect, useRef } from 'react';
import {
  MOTION_DURATION,
  buildBottomSheetKeyframes,
  buildDrawerBackdropKeyframes,
  buildReducedMotionFadeKeyframes,
  resolveMotionConfig,
  sampleCriticallyDampedSpring,
  shouldSwipeDismiss,
} from '../utils/motion';

const SHEET_BACKDROP_MAX_OPACITY = 0.72;

export interface BottomSheetProps {
  onClose: () => void;
  ariaLabel?: string;
  zIndexClassName?: string;
  maxWidthClassName?: string;
  panelClassName?: string;
  showHandle?: boolean;
  /** Test/data identifier attribute on the overlay root. */
  dataAttr?: Record<string, string>;
  children: React.ReactNode;
}

/**
 * Unified bottom sheet driven strictly by `src/utils/motion.ts` tokens:
 * - Critically damped spring slide-up clamped so it NEVER crosses the bottom edge.
 * - Drag-to-dismiss via pointer/touch tracking with velocity + distance threshold.
 * - Opacity-only backdrop (zero backdrop-blur).
 * - Reduced motion = 100 ms fade; Performance Lite = 150 ms plain ease-out.
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
  onClose,
  ariaLabel = 'Bottom sheet',
  zIndexClassName = 'z-[200]',
  maxWidthClassName = 'max-w-md',
  panelClassName = '',
  showHandle = true,
  dataAttr,
  children,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const isClosingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const activeAnimRef = useRef<Animation[]>([]);

  const dragRef = useRef<{
    active: boolean;
    id: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    height: number;
  } | null>(null);

  const cancelAnims = useCallback(() => {
    for (const anim of activeAnimRef.current) {
      try {
        anim.cancel();
      } catch {}
    }
    activeAnimRef.current = [];
  }, []);

  const animateTo = useCallback(
    (open: boolean, fromProgress: number, velocityPerMs: number, done?: () => void) => {
      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      if (!sheet || !backdrop) {
        done?.();
        return;
      }

      cancelAnims();
      const cfg = resolveMotionConfig();
      const height = Math.max(120, sheet.getBoundingClientRect().height || 360);
      const start = Math.max(0, Math.min(1, fromProgress));
      const end = open ? 1 : 0;

      if (typeof sheet.animate !== 'function' || typeof backdrop.animate !== 'function') {
        sheet.style.transform = open ? 'translate3d(0, 0, 0)' : `translate3d(0, ${height}px, 0)`;
        backdrop.style.opacity = String(end * SHEET_BACKDROP_MAX_OPACITY);
        done?.();
        return;
      }

      let sheetKeyframes: Keyframe[];
      let backdropKeyframes: Keyframe[];
      let durationMs: number;
      let easing: string;

      if (cfg.profile === 'reduced') {
        durationMs = MOTION_DURATION.reducedFade;
        easing = cfg.easing;
        sheetKeyframes = buildReducedMotionFadeKeyframes(start, end);
        backdropKeyframes = buildDrawerBackdropKeyframes([start, end], SHEET_BACKDROP_MAX_OPACITY);
      } else if (cfg.profile === 'lite') {
        durationMs = MOTION_DURATION.perfLite;
        easing = cfg.easing;
        sheetKeyframes = buildBottomSheetKeyframes([start, end], height);
        backdropKeyframes = buildDrawerBackdropKeyframes([start, end], SHEET_BACKDROP_MAX_OPACITY);
      } else {
        durationMs = open ? MOTION_DURATION.sheetOpen : MOTION_DURATION.sheetClose;
        easing = 'linear';
        const samples = sampleCriticallyDampedSpring({
          from: start,
          to: end,
          velocityPerMs,
          durationMs,
          steps: 24,
          minBound: 0,
          maxBound: 1,
        });
        sheetKeyframes = buildBottomSheetKeyframes(samples, height);
        backdropKeyframes = buildDrawerBackdropKeyframes(samples, SHEET_BACKDROP_MAX_OPACITY);
      }

      const sheetAnim = sheet.animate(sheetKeyframes, { duration: durationMs, easing, fill: 'forwards' });
      const backdropAnim = backdrop.animate(backdropKeyframes, { duration: durationMs, easing, fill: 'forwards' });
      activeAnimRef.current = [sheetAnim, backdropAnim];

      sheetAnim.onfinish = () => {
        if (open) {
          sheet.style.transform = 'translate3d(0, 0, 0)';
          sheet.style.opacity = '1';
          backdrop.style.opacity = String(SHEET_BACKDROP_MAX_OPACITY);
          cancelAnims();
        }
        done?.();
      };
    },
    [cancelAnims]
  );

  const requestClose = useCallback(
    (fromProgress = 1, velocityPerMs = 0) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      animateTo(false, fromProgress, velocityPerMs, () => {
        onCloseRef.current();
      });
    },
    [animateTo]
  );

  // Mount enter animation
  useEffect(() => {
    isClosingRef.current = false;
    animateTo(true, 0, 0);
    return () => {
      cancelAnims();
    };
  }, [animateTo, cancelAnims]);

  // Escape closes with the same spring settle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose(1, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestClose]);

  const handleDragStart = (clientY: number, id: number) => {
    if (isClosingRef.current || !sheetRef.current) return;
    cancelAnims();
    dragRef.current = {
      active: true,
      id,
      startY: clientY,
      lastY: clientY,
      lastTime: performance.now(),
      velocityY: 0,
      height: Math.max(120, sheetRef.current.getBoundingClientRect().height || 360),
    };
  };

  const handleDragMove = (clientY: number, id: number) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.id !== id || !sheetRef.current || !backdropRef.current) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    const dySinceLast = clientY - drag.lastY;
    drag.velocityY = dySinceLast / dt;
    drag.lastY = clientY;
    drag.lastTime = now;

    // Only allow downward drag (clamp >= 0 so sheet never lifts off bottom edge)
    const offset = Math.max(0, clientY - drag.startY);
    const progress = Math.max(0, Math.min(1, 1 - offset / drag.height));
    sheetRef.current.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
    backdropRef.current.style.opacity = String(progress * SHEET_BACKDROP_MAX_OPACITY);
  };

  const handleDragEnd = (clientY: number, id: number) => {
    const drag = dragRef.current;
    if (!drag || !drag.active || drag.id !== id) return;
    dragRef.current = null;
    const offset = Math.max(0, clientY - drag.startY);
    const progress = Math.max(0, Math.min(1, 1 - offset / drag.height));

    if (shouldSwipeDismiss(offset, drag.height, drag.velocityY)) {
      requestClose(progress, -Math.abs(drag.velocityY) / drag.height);
    } else {
      animateTo(true, progress, 0);
    }
  };

  return (
    <div
      {...dataAttr}
      aria-label={ariaLabel}
      className={`fixed inset-0 ${zIndexClassName} flex items-end sm:items-center justify-center p-0 sm:p-4 select-none`}
    >
      {/* Opacity-only backdrop scrim (zero backdrop-blur) */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        onClick={(e) => {
          e.stopPropagation();
          requestClose(1, 0);
        }}
        className="absolute inset-0 bg-black will-change-[opacity]"
        style={{ opacity: SHEET_BACKDROP_MAX_OPACITY }}
      />

      {/* Bottom Sheet Panel (transform-only spring slide-up + drag-to-dismiss) */}
      <div
        ref={sheetRef}
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 w-full ${maxWidthClassName} flex flex-col will-change-transform pb-[env(safe-area-inset-bottom,0px)] ${panelClassName}`}
      >
        {showHandle && (
          <div
            data-sheet-handle="true"
            onPointerDown={(e) => {
              if (e.pointerType === 'touch') return;
              handleDragStart(e.clientY, e.pointerId);
              e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (e.pointerType === 'touch') return;
              handleDragMove(e.clientY, e.pointerId);
            }}
            onPointerUp={(e) => {
              if (e.pointerType === 'touch') return;
              handleDragEnd(e.clientY, e.pointerId);
            }}
            onPointerCancel={(e) => {
              if (e.pointerType === 'touch') return;
              handleDragEnd(e.clientY, e.pointerId);
            }}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              handleDragStart(e.touches[0].clientY, e.touches[0].identifier);
            }}
            onTouchMove={(e) => {
              if (!dragRef.current || e.touches.length !== 1) return;
              handleDragMove(e.touches[0].clientY, e.touches[0].identifier);
            }}
            onTouchEnd={(e) => {
              const t = e.changedTouches[0];
              if (t) handleDragEnd(t.clientY, t.identifier);
            }}
            onTouchCancel={(e) => {
              const t = e.changedTouches[0];
              if (t) handleDragEnd(t.clientY, t.identifier);
            }}
            className="sm:hidden w-full pt-2.5 pb-1.5 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing shrink-0"
            aria-hidden="true"
          >
            <span className="w-10 h-1 rounded-full bg-[var(--border2)]" />
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
