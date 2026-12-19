import React, { useCallback, useEffect, useRef } from 'react';
import {
  MOTION_DURATION,
  buildReducedMotionFadeKeyframes,
  buildToastSlideKeyframes,
  resolveMotionConfig,
  sampleCriticallyDampedSpring,
  shouldSwipeDismiss,
} from '../utils/motion';

interface ToastProps {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
}

/**
 * Spring-animated Toast / Undo bar with swipe-to-dismiss (horizontal or downward).
 * Respects `prefers-reduced-motion: reduce` (100 ms fade) and Performance Lite (150 ms ease-out).
 */
export const Toast: React.FC<ToastProps> = ({ message, actionLabel, onAction, onDismiss }) => {
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    lastTime: number;
    vx: number;
    vy: number;
  } | null>(null);
  const animRef = useRef<Animation | null>(null);

  const dismissWithAnim = useCallback(
    (dirX = 0, dirY = 1) => {
      const el = ref.current;
      if (!el || !onDismiss) {
        onDismiss?.();
        return;
      }
      animRef.current?.cancel();
      const cfg = resolveMotionConfig();
      const durationMs =
        cfg.profile === 'reduced'
          ? MOTION_DURATION.reducedFade
          : cfg.profile === 'lite'
            ? MOTION_DURATION.perfLite
            : MOTION_DURATION.toastClose;

      if (typeof el.animate !== 'function') {
        onDismiss();
        return;
      }

      const endTransform =
        cfg.profile === 'reduced'
          ? undefined
          : dirX !== 0
            ? `translate3d(calc(-50% + ${dirX > 0 ? 140 : -140}px), 0, 0)`
            : `translate3d(-50%, ${dirY >= 0 ? 28 : -28}px, 0)`;

      const frames: Keyframe[] =
        cfg.profile === 'reduced'
          ? buildReducedMotionFadeKeyframes(1, 0)
          : [
              { opacity: 1, transform: el.style.transform || 'translate3d(-50%, 0, 0)' },
              { opacity: 0, transform: endTransform },
            ];

      const anim = el.animate(frames, {
        duration: durationMs,
        easing: 'ease-out',
        fill: 'forwards',
      });
      animRef.current = anim;
      anim.onfinish = () => {
        onDismiss();
      };
    },
    [onDismiss]
  );

  useEffect(() => {
    if (!message || !ref.current) return;
    const el = ref.current;
    animRef.current?.cancel();
    const cfg = resolveMotionConfig();

    if (typeof el.animate !== 'function') {
      el.style.opacity = '1';
      el.style.transform = 'translate3d(-50%, 0, 0)';
      return;
    }

    let frames: Keyframe[];
    let durationMs: number;
    let easing: string;

    if (cfg.profile === 'reduced') {
      durationMs = MOTION_DURATION.reducedFade;
      easing = cfg.easing;
      frames = buildReducedMotionFadeKeyframes(0, 1);
    } else if (cfg.profile === 'lite') {
      durationMs = MOTION_DURATION.perfLite;
      easing = cfg.easing;
      frames = buildToastSlideKeyframes([0, 1], 18);
    } else {
      durationMs = MOTION_DURATION.toastOpen;
      easing = 'linear';
      const samples = sampleCriticallyDampedSpring({
        from: 0,
        to: 1,
        durationMs,
        steps: 18,
        minBound: 0,
        maxBound: 1,
      });
      frames = buildToastSlideKeyframes(samples, 28);
    }

    const anim = el.animate(frames, { duration: durationMs, easing, fill: 'forwards' });
    animRef.current = anim;
    anim.onfinish = () => {
      el.style.opacity = '1';
      el.style.transform = 'translate3d(-50%, 0, 0)';
      animRef.current = null;
    };

    return () => {
      anim.cancel();
    };
  }, [message]);

  if (!message) return null;

  const startDrag = (id: number, x: number, y: number) => {
    animRef.current?.cancel();
    dragRef.current = {
      id,
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      lastTime: performance.now(),
      vx: 0,
      vy: 0,
    };
  };

  const moveDrag = (id: number, x: number, y: number) => {
    const d = dragRef.current;
    const el = ref.current;
    if (!d || d.id !== id || !el) return;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastTime);
    d.vx = (x - d.lastX) / dt;
    d.vy = (y - d.lastY) / dt;
    d.lastX = x;
    d.lastY = y;
    d.lastTime = now;

    const dx = x - d.startX;
    const dy = Math.max(0, y - d.startY);
    const dist = Math.hypot(dx, dy);
    const opacity = Math.max(0.25, 1 - dist / 160);
    el.style.transform = `translate3d(calc(-50% + ${dx.toFixed(1)}px), ${dy.toFixed(1)}px, 0)`;
    el.style.opacity = String(opacity);
  };

  const endDrag = (id: number, x: number, y: number) => {
    const d = dragRef.current;
    const el = ref.current;
    if (!d || d.id !== id || !el) return;
    dragRef.current = null;

    const dx = x - d.startX;
    const dy = Math.max(0, y - d.startY);
    const dismissX = shouldSwipeDismiss(Math.abs(dx), Math.max(120, el.offsetWidth), Math.abs(d.vx));
    const dismissY = shouldSwipeDismiss(dy, 64, d.vy);

    if (onDismiss && (dismissX || dismissY)) {
      dismissWithAnim(dismissX ? dx : 0, dismissY ? dy : 0);
    } else {
      const cfg = resolveMotionConfig();
      if (typeof el.animate === 'function') {
        el.animate(
          [
            { opacity: Number(el.style.opacity || 1), transform: el.style.transform || 'translate3d(-50%, 0, 0)' },
            { opacity: 1, transform: 'translate3d(-50%, 0, 0)' },
          ],
          {
            duration: cfg.profile === 'reduced' ? MOTION_DURATION.reducedFade : MOTION_DURATION.perfLite,
            easing: 'ease-out',
            fill: 'forwards',
          }
        );
      }
      el.style.transform = 'translate3d(-50%, 0, 0)';
      el.style.opacity = '1';
    }
  };

  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      data-toast-bar="true"
      onPointerDown={(e) => {
        if (e.pointerType === 'touch' || (e.target as HTMLElement).closest('button')) return;
        startDrag(e.pointerId, e.clientX, e.clientY);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'touch') return;
        moveDrag(e.pointerId, e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') return;
        endDrag(e.pointerId, e.clientX, e.clientY);
      }}
      onPointerCancel={(e) => {
        if (e.pointerType === 'touch') return;
        endDrag(e.pointerId, e.clientX, e.clientY);
      }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1 || (e.target as HTMLElement).closest('button')) return;
        startDrag(e.touches[0].identifier, e.touches[0].clientX, e.touches[0].clientY);
      }}
      onTouchMove={(e) => {
        if (!dragRef.current || e.touches.length !== 1) return;
        moveDrag(e.touches[0].identifier, e.touches[0].clientX, e.touches[0].clientY);
      }}
      onTouchEnd={(e) => {
        const t = e.changedTouches[0];
        if (t) endDrag(t.identifier, t.clientX, t.clientY);
      }}
      onTouchCancel={(e) => {
        const t = e.changedTouches[0];
        if (t) endDrag(t.identifier, t.clientX, t.clientY);
      }}
      style={{ transform: 'translate3d(-50%, 0, 0)' }}
      className="fixed bottom-24 sm:bottom-6 left-1/2 z-[210] bg-[var(--surface3)] border border-[var(--border2)] text-[var(--text)] px-4 py-2 rounded-full shadow-2xl text-[12px] font-semibold flex items-center gap-2.5 max-w-[92vw] min-h-[44px] touch-none will-change-[transform,opacity]"
    >
      <span className="w-2 h-2 rounded-full bg-[var(--amber)] shrink-0" />
      <span className="truncate">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="m3-press min-h-[32px] ml-1 px-2.5 py-1 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-[11px] font-extrabold cursor-pointer shrink-0"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};
