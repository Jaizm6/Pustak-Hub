import React, { useCallback, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  clampProgress,
  createInitialDrawerState,
  drawerTransition,
  type DrawerMachineEvent,
  type DrawerMachineState,
} from '../utils/drawerStateMachine';
import {
  MOTION_DURATION,
  buildDrawerBackdropKeyframes,
  buildDrawerPanelKeyframes,
  buildReducedMotionFadeKeyframes,
  prefersReducedMotion,
  resolvePanelSettleDurationMs,
  sampleCriticallyDampedSpring,
} from '../utils/motion';

const BACKDROP_MAX_OPACITY = 0.55;
const AXIS_LOCK_PX = 8;
const EDGE_TOUCH_WIDTH_PX = 28;

export interface DrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  ariaLabel?: string;
  swipeEnabled?: boolean;
  disabled?: boolean;
  /** Optional background container ref to mark `inert` while the drawer is open. */
  backgroundRef?: React.RefObject<HTMLElement | null>;
  /** Extra classes for the fixed-width panel shell (keep width fixed!). */
  panelClassName?: string;
  children: React.ReactNode;
}

function hasHorizontalScrollableAncestor(target: EventTarget | null, dirX: number): boolean {
  let el: Element | null = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.hasAttribute('data-drawer-sidebar') || el.hasAttribute('data-drawer-edge-sensor')) {
      return false;
    }
    const style = window.getComputedStyle(el);
    const overflowX = style.overflowX;
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 4) {
      if (dirX > 0 && el.scrollLeft > 2) return true;
      if (dirX < 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) return true;
    }
    el = el.parentElement;
  }
  return false;
}

function isOptedOutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drawer-edge-sensor="true"]')) return false;
  if (target.closest('[data-no-drawer-swipe="true"]')) return true;
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return false;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  return Array.from(nodes).filter((el) => !el.hasAttribute('inert') && el.offsetParent !== null);
}

/**
 * Single unified side Drawer driven by one state machine (`closed | dragging | opening | open | closing`).
 * Both button toggles and edge pointer swipes share the exact same critically damped spring path.
 */
export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onOpenChange,
  ariaLabel = 'Navigation drawer',
  swipeEnabled = true,
  disabled = false,
  backgroundRef,
  panelClassName = '',
  children,
}) => {
  const panelRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const edgeSensorRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef<DrawerMachineState>(createInitialDrawerState(isOpen));
  const panelAnimRef = useRef<Animation | null>(null);
  const backdropAnimRef = useRef<Animation | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const swipeEnabledRef = useRef(swipeEnabled);
  swipeEnabledRef.current = swipeEnabled;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const backgroundRefLatest = useRef(backgroundRef);
  backgroundRefLatest.current = backgroundRef;

  const suppressClickUntilRef = useRef(0);
  const prevBodyOverflowRef = useRef<string | null>(null);
  const focusReturnPendingRef = useRef(false);
  const animTokenRef = useRef(0);

  const getPanelWidth = useCallback((): number => {
    const el = panelRef.current;
    if (!el) return 300;
    const w = el.getBoundingClientRect().width;
    return w > 100 ? w : 300;
  }, []);

  /** Reads the exact current rendered progress [0, 1] directly from computed transform/opacity. */
  const readLiveProgress = useCallback((): number => {
    const panel = panelRef.current;
    if (!panel) return stateRef.current.progress;
    if (prefersReducedMotion()) {
      const op = Number.parseFloat(window.getComputedStyle(panel).opacity);
      if (Number.isFinite(op)) return clampProgress(op);
      return stateRef.current.progress;
    }
    const width = getPanelWidth();
    try {
      const tf = window.getComputedStyle(panel).transform;
      if (tf && tf !== 'none') {
        const m = new DOMMatrixReadOnly(tf);
        if (Number.isFinite(m.m41)) {
          return clampProgress(1 + m.m41 / width);
        }
      }
    } catch {
      // Fallback to stateRef
    }
    return stateRef.current.progress;
  }, [getPanelWidth]);

  const cancelActiveAnimations = useCallback(() => {
    animTokenRef.current += 1;
    if (panelAnimRef.current) {
      try {
        panelAnimRef.current.cancel();
      } catch {}
      panelAnimRef.current = null;
    }
    if (backdropAnimRef.current) {
      try {
        backdropAnimRef.current.cancel();
      } catch {}
      backdropAnimRef.current = null;
    }
  }, []);

  const syncDomInertAndScrollLock = useCallback((interactive: boolean) => {
    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    const bgEl = backgroundRefLatest.current?.current ?? null;

    if (panel) {
      panel.setAttribute('aria-hidden', interactive ? 'false' : 'true');
      if (interactive) {
        panel.removeAttribute('inert');
      } else {
        panel.setAttribute('inert', '');
      }
    }
    if (backdrop) {
      backdrop.style.pointerEvents = interactive ? 'auto' : 'none';
    }
    if (bgEl) {
      if (interactive) {
        bgEl.setAttribute('inert', '');
      } else {
        bgEl.removeAttribute('inert');
      }
    }

    if (interactive) {
      if (prevBodyOverflowRef.current === null) {
        prevBodyOverflowRef.current = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
      }
    } else if (prevBodyOverflowRef.current !== null) {
      document.body.style.overflow = prevBodyOverflowRef.current;
      prevBodyOverflowRef.current = null;
    }
  }, []);

  const applyStaticProgress = useCallback(
    (progress: number, widthPx?: number) => {
      const p = clampProgress(progress);
      const panel = panelRef.current;
      const backdrop = backdropRef.current;
      const edgeSensor = edgeSensorRef.current;
      const width = widthPx ?? getPanelWidth();
      const reduced = prefersReducedMotion();

      if (panel) {
        if (reduced) {
          panel.style.transform = 'translate3d(0px, 0, 0)';
          panel.style.opacity = String(p);
          panel.style.visibility = p > 0.001 ? 'visible' : 'hidden';
        } else {
          panel.style.opacity = '1';
          panel.style.visibility = 'visible';
          panel.style.transform = `translate3d(${((p - 1) * width).toFixed(2)}px, 0, 0)`;
        }
        panel.style.pointerEvents = p > 0.01 ? 'auto' : 'none';
      }
      if (backdrop) {
        backdrop.style.opacity = String(p * BACKDROP_MAX_OPACITY);
        backdrop.style.visibility = p > 0.002 ? 'visible' : 'hidden';
        backdrop.style.pointerEvents = p > 0.02 ? 'auto' : 'none';
      }
      if (edgeSensor) {
        edgeSensor.style.pointerEvents =
          p < 0.02 && swipeEnabledRef.current && !disabledRef.current ? 'auto' : 'none';
      }
    },
    [getPanelWidth]
  );

  const runSettleAnimation = useCallback(
    (targetOpen: boolean, fromProgress: number, velocityPxPerMs: number) => {
      const panel = panelRef.current;
      const backdrop = backdropRef.current;
      const width = getPanelWidth();
      const start = clampProgress(fromProgress);
      const end = targetOpen ? 1 : 0;
      const reduced = prefersReducedMotion();

      cancelActiveAnimations();
      const token = animTokenRef.current;

      // Apply exact starting frame before animating so there is never an initial jump
      applyStaticProgress(start, width);
      syncDomInertAndScrollLock(targetOpen);

      if (!panel || !backdrop || Math.abs(end - start) < 0.001) {
        applyStaticProgress(end, width);
        stateRef.current = drawerTransition(stateRef.current, {
          type: 'ANIMATION_COMPLETE',
          targetOpen,
        });
        if (targetOpen && panel) {
          const focusables = getFocusableElements(panel);
          (focusables[0] ?? panel).focus({ preventScroll: true });
        } else if (!targetOpen && focusReturnPendingRef.current) {
          focusReturnPendingRef.current = false;
          lastFocusedRef.current?.focus({ preventScroll: true });
          lastFocusedRef.current = null;
        }
        return;
      }

      if (typeof panel.animate !== 'function' || typeof backdrop.animate !== 'function') {
        applyStaticProgress(end, width);
        stateRef.current = drawerTransition(stateRef.current, {
          type: 'ANIMATION_COMPLETE',
          targetOpen,
        });
        return;
      }

      const distanceRatio = Math.abs(end - start);
      const durationMs = reduced
        ? MOTION_DURATION.reducedFade
        : resolvePanelSettleDurationMs(targetOpen, distanceRatio);

      const samples = reduced
        ? [start, end]
        : sampleCriticallyDampedSpring({
            from: start,
            to: end,
            velocityPerMs: velocityPxPerMs / Math.max(1, width),
            durationMs,
            steps: 24,
            minBound: 0,
            maxBound: 1,
          });

      if (reduced) {
        panel.style.transform = 'translate3d(0px, 0, 0)';
        panel.style.visibility = 'visible';
      } else {
        panel.style.opacity = '1';
        panel.style.visibility = 'visible';
      }
      backdrop.style.visibility = 'visible';

      const panelKeyframes = reduced
        ? buildReducedMotionFadeKeyframes(start, end)
        : buildDrawerPanelKeyframes(samples, width);
      const backdropKeyframes = buildDrawerBackdropKeyframes(samples, BACKDROP_MAX_OPACITY);

      const panelAnim = panel.animate(panelKeyframes, {
        duration: durationMs,
        easing: 'linear',
        fill: 'forwards',
      });
      const backdropAnim = backdrop.animate(backdropKeyframes, {
        duration: durationMs,
        easing: 'linear',
        fill: 'forwards',
      });

      panelAnimRef.current = panelAnim;
      backdropAnimRef.current = backdropAnim;

      panelAnim.onfinish = () => {
        if (animTokenRef.current !== token) return;
        // Commit final resting inline style before cancelling WAAPI fill
        applyStaticProgress(end, width);
        cancelActiveAnimations();
        stateRef.current = drawerTransition(stateRef.current, {
          type: 'ANIMATION_COMPLETE',
          targetOpen,
        });
        if (targetOpen && panel) {
          panel.dataset.open = 'true';
          backdrop.dataset.open = 'true';
          const focusables = getFocusableElements(panel);
          if (!panel.contains(document.activeElement)) {
            (focusables[0] ?? panel).focus({ preventScroll: true });
          }
        } else {
          panel.dataset.open = 'false';
          backdrop.dataset.open = 'false';
          if (focusReturnPendingRef.current) {
            focusReturnPendingRef.current = false;
            lastFocusedRef.current?.focus({ preventScroll: true });
            lastFocusedRef.current = null;
          }
        }
      };
    },
    [applyStaticProgress, cancelActiveAnimations, getPanelWidth, syncDomInertAndScrollLock]
  );

  const dispatch = useCallback(
    (event: DrawerMachineEvent, opts?: { notifyParent?: boolean }) => {
      const prev = stateRef.current;
      const next = drawerTransition(prev, event);
      stateRef.current = next;

      if (next.phase === 'opening' || next.phase === 'closing') {
        const wantsOpen = next.phase === 'opening';
        if (wantsOpen && prev.phase === 'closed' && document.activeElement instanceof HTMLElement) {
          lastFocusedRef.current = document.activeElement;
        }
        if (!wantsOpen) {
          focusReturnPendingRef.current = true;
        }
        runSettleAnimation(wantsOpen, next.progress, next.velocityPxPerMs);
        if (opts?.notifyParent !== false && wantsOpen !== isOpenRef.current) {
          onOpenChangeRef.current(wantsOpen);
        }
      } else if (next.phase === 'dragging') {
        applyStaticProgress(next.progress);
      }
    },
    [applyStaticProgress, runSettleAnimation]
  );

  // Initial mount positioning (no animation flash)
  useEffect(() => {
    const startOpen = isOpenRef.current;
    stateRef.current = createInitialDrawerState(startOpen);
    applyStaticProgress(startOpen ? 1 : 0);
    syncDomInertAndScrollLock(startOpen);
    if (panelRef.current) panelRef.current.dataset.open = startOpen ? 'true' : 'false';
    if (backdropRef.current) backdropRef.current.dataset.open = startOpen ? 'true' : 'false';

    return () => {
      cancelActiveAnimations();
      syncDomInertAndScrollLock(false);
    };
  }, [applyStaticProgress, cancelActiveAnimations, syncDomInertAndScrollLock]);

  // React prop -> state machine synchronization (button open/close/toggle)
  useEffect(() => {
    const liveProgress = readLiveProgress();
    const cur = stateRef.current;
    if (cur.phase === 'dragging') return;
    if (isOpen && (cur.phase === 'open' || cur.phase === 'opening')) return;
    if (!isOpen && (cur.phase === 'closed' || cur.phase === 'closing')) return;

    dispatch(
      { type: 'SYNC_EXTERNAL', isOpen, currentProgress: liveProgress },
      { notifyParent: false }
    );
  }, [dispatch, isOpen, readLiveProgress]);

  // Update edge sensor pointer-events when swipeEnabled/disabled changes
  useEffect(() => {
    if (!edgeSensorRef.current) return;
    const closed = stateRef.current.phase === 'closed' && stateRef.current.progress < 0.02;
    edgeSensorRef.current.style.pointerEvents = closed && swipeEnabled && !disabled ? 'auto' : 'none';
  }, [swipeEnabled, disabled]);

  // Keyboard shortcuts: Escape closes, Ctrl+B / Cmd+B toggles (same state machine)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current) return;
      if (e.key === 'Escape') {
        if (stateRef.current.phase === 'open' || stateRef.current.phase === 'opening') {
          e.preventDefault();
          dispatch({ type: 'BUTTON_CLOSE' });
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const active = document.activeElement as HTMLElement | null;
        if (
          active &&
          (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        const liveProgress = readLiveProgress();
        stateRef.current = { ...stateRef.current, progress: liveProgress };
        dispatch({ type: 'BUTTON_TOGGLE' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatch, readLiveProgress]);

  // Android hardware back button closes open drawer via the same state machine
  useEffect(() => {
    if (!isOpen || !Capacitor.isNativePlatform()) return;
    let disposed = false;
    let removeHandle: (() => void) | null = null;

    void import('@capacitor/app')
      .then(({ App }) => App.addListener('backButton', () => {
        if (!disposed && (stateRef.current.phase === 'open' || stateRef.current.phase === 'opening')) {
          dispatch({ type: 'BUTTON_CLOSE' });
        }
      }))
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeHandle = () => {
            void handle.remove();
          };
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      removeHandle?.();
    };
  }, [dispatch, isOpen]);

  // Pointer-capture 1:1 edge swipe + panel swipe-to-close
  useEffect(() => {
    let candidate: {
      pointerId: number;
      startX: number;
      startY: number;
      timeMs: number;
      captureEl: HTMLElement;
      startedFromEdge: boolean;
      locked: boolean;
      hasMoved: boolean;
    } | null = null;

    const releaseCapture = (el: HTMLElement | null, pointerId: number) => {
      if (!el) return;
      try {
        if (el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {}
    };

    const onPointerDown = (e: PointerEvent) => {
      if (disabledRef.current || !swipeEnabledRef.current) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (isOptedOutTarget(e.target)) return;

      const elTarget = e.target instanceof Element ? e.target : null;
      const onEdgeSensor = Boolean(elTarget?.closest('[data-drawer-edge-sensor="true"]'));
      const onPanel = Boolean(elTarget?.closest('[data-drawer-sidebar="true"]'));
      const onBackdrop = Boolean(elTarget?.closest('[data-drawer-backdrop="true"]'));
      const curPhase = stateRef.current.phase;
      const isVisiblyOpen = curPhase === 'open' || curPhase === 'opening' || curPhase === 'closing';

      if (!isVisiblyOpen) {
        const withinTouchEdge = e.clientX <= EDGE_TOUCH_WIDTH_PX;
        if (!onEdgeSensor && !withinTouchEdge) return;
      } else if (!onPanel && !onBackdrop) {
        return;
      }

      const captureEl = onEdgeSensor
        ? edgeSensorRef.current
        : onBackdrop
          ? backdropRef.current
          : panelRef.current;
      if (!captureEl) return;

      candidate = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        timeMs: performance.now(),
        captureEl,
        startedFromEdge: onEdgeSensor || !isVisiblyOpen,
        locked: false,
        hasMoved: false,
      };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!candidate || e.pointerId !== candidate.pointerId) return;
      const dx = e.clientX - candidate.startX;
      const dy = e.clientY - candidate.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const now = performance.now();

      if (!candidate.locked) {
        if (absDx < AXIS_LOCK_PX && absDy < AXIS_LOCK_PX) return;
        if (absDy > absDx * 0.9) {
          candidate = null;
          return;
        }
        const curOpen =
          stateRef.current.phase === 'open' || stateRef.current.phase === 'opening';
        if (candidate.startedFromEdge && dx <= 0) {
          candidate = null;
          return;
        }
        if (curOpen && !candidate.startedFromEdge && dx >= 0) {
          candidate = null;
          return;
        }
        if (hasHorizontalScrollableAncestor(e.target, dx)) {
          candidate = null;
          return;
        }

        // Interrupt any active settle animation smoothly from exact live transform position
        const liveProgress = readLiveProgress();
        cancelActiveAnimations();
        candidate.locked = true;
        candidate.hasMoved = true;

        try {
          candidate.captureEl.setPointerCapture(e.pointerId);
        } catch {}
        document.body.style.userSelect = 'none';

        dispatch(
          {
            type: 'DRAG_START',
            pointerId: e.pointerId,
            clientX: candidate.startX,
            timeMs: candidate.timeMs,
            currentProgress: liveProgress,
          },
          { notifyParent: false }
        );
      }

      if (candidate.locked) {
        if (e.cancelable) e.preventDefault();
        dispatch(
          {
            type: 'DRAG_MOVE',
            pointerId: e.pointerId,
            clientX: e.clientX,
            timeMs: now,
            panelWidthPx: getPanelWidth(),
          },
          { notifyParent: false }
        );
      }
    };

    const finishPointer = (e: PointerEvent, cancelled: boolean) => {
      if (!candidate || e.pointerId !== candidate.pointerId) return;
      const finished = candidate;
      candidate = null;
      document.body.style.userSelect = '';
      releaseCapture(finished.captureEl, e.pointerId);

      if (!finished.locked) return;
      suppressClickUntilRef.current = performance.now() + 260;

      if (cancelled) {
        dispatch({ type: 'DRAG_CANCEL', pointerId: e.pointerId });
      } else {
        dispatch({
          type: 'DRAG_END',
          pointerId: e.pointerId,
          clientX: e.clientX,
          timeMs: performance.now(),
          panelWidthPx: getPanelWidth(),
        });
      }
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, false);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, true);

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onBlur = () => {
      if (candidate) {
        const el = candidate.captureEl;
        const pid = candidate.pointerId;
        const wasLocked = candidate.locked;
        candidate = null;
        document.body.style.userSelect = '';
        releaseCapture(el, pid);
        if (wasLocked) dispatch({ type: 'DRAG_CANCEL', pointerId: pid });
      }
    };

    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
    window.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
    window.addEventListener('click', onClickCapture, { capture: true });
    window.addEventListener('blur', onBlur);

    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onPointerCancel, { capture: true });
      window.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [cancelActiveAnimations, dispatch, getPanelWidth, readLiveProgress]);

  const handleBackdropClick = useCallback(() => {
    if (performance.now() < suppressClickUntilRef.current) return;
    dispatch({ type: 'BUTTON_CLOSE' });
  }, [dispatch]);

  return (
    <>
      {/* Left-edge pointer capture strip (active only while drawer is closed) */}
      <div
        ref={edgeSensorRef}
        data-drawer-edge-sensor="true"
        aria-hidden="true"
        title="Swipe right to open Left Panel (Ctrl+B)"
        className="fixed top-12 bottom-0 left-0 z-[35] w-4 sm:w-3 touch-pan-y select-none"
      />

      {/* Opacity-only backdrop scrim (no blur, follows progress 1:1) */}
      <div
        ref={backdropRef}
        data-drawer-backdrop="true"
        data-open={isOpen ? 'true' : 'false'}
        aria-hidden="true"
        onClick={handleBackdropClick}
        className="fixed inset-0 z-[70] bg-black will-change-[opacity]"
      />

      {/* Fixed-width edge-anchored panel (moves strictly via translateX) */}
      <aside
        ref={panelRef}
        data-drawer-sidebar="true"
        data-open={isOpen ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-hidden={!isOpen}
        tabIndex={-1}
        className={`fixed inset-y-0 left-0 z-[80] w-[294px] sm:w-[310px] bg-[var(--bg)] border-r border-[var(--border)] flex flex-col select-none touch-pan-y overscroll-contain outline-none will-change-transform ${panelClassName}`}
      >
        {children}
      </aside>
    </>
  );
};
