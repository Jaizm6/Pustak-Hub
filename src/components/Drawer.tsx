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
import { recordTouchPreventDefault } from '../utils/scrollDebug';

const BACKDROP_MAX_OPACITY = 0.55;
const EDGE_AXIS_LOCK_PX = 6;
const INNER_AXIS_LOCK_PX = 10;
const EDGE_TOUCH_WIDTH_PX = 44;

/**
 * Maximum X coordinate where a rightward swipe can open the closed drawer.
 * Extends well past the phone OS Back gesture strip (~24–32 px) so users
 * never have to pinch the left edge or accidentally trigger system Back.
 */
export function getDrawerOpenSwipeMaxX(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 220;
  return Math.min(Math.max(220, Math.round(viewportWidth * 0.6)), 420);
}

/**
 * Pure gesture gate deciding whether Drawer should claim a move event.
 * Inside an open panel, horizontal close-swipes must be clearly horizontal (`maxSlope = 0.45`)
 * so normal vertical & diagonal scrolling of the sidebar is never intercepted.
 */
export function shouldDrawerCaptureMove(params: {
  dx: number;
  dy: number;
  startedFromEdge: boolean;
  startedFromClosed: boolean;
  onStackedDeck: boolean;
}): 'wait' | 'capture' | 'ignore' {
  const absDx = Math.abs(params.dx);
  const absDy = Math.abs(params.dy);
  // Inside an open panel, bail immediately on clear vertical drift so native scroll is never stalled
  if (!params.startedFromClosed && absDy >= 6 && absDy > absDx) return 'ignore';

  const axisLockPx = params.startedFromEdge ? EDGE_AXIS_LOCK_PX : INNER_AXIS_LOCK_PX;
  if (absDx < axisLockPx && absDy < axisLockPx) return 'wait';

  const maxSlope = params.startedFromEdge
    ? 1.35
    : params.startedFromClosed
      ? 0.72
      : params.onStackedDeck
        ? 0.45
        : 0.4;

  if (absDy > absDx * maxSlope) return 'ignore';
  if (params.startedFromClosed && params.dx <= -axisLockPx) return 'ignore';
  if (params.startedFromClosed && params.dx <= 0) return 'wait';
  if (!params.startedFromClosed && params.dx >= axisLockPx) return 'ignore';
  if (!params.startedFromClosed && params.dx >= 0) return 'wait';
  return 'capture';
}

export interface DrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  ariaLabel?: string;
  swipeEnabled?: boolean;
  disabled?: boolean;
  /** Optional background container ref to mark `inert` while the drawer is open. */
  backgroundRef?: React.RefObject<HTMLElement | null>;
  /** When true, render as a static pinned side rail (wide screens) instead of an overlay drawer. */
  pinned?: boolean;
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
  pinned = false,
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
  const disabledRef = useRef(disabled || pinned);
  disabledRef.current = disabled || pinned;
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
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
        const keepActiveForDrag = stateRef.current.phase === 'dragging';
        edgeSensor.style.pointerEvents =
          (keepActiveForDrag || p < 0.02) && swipeEnabledRef.current && !disabledRef.current
            ? 'auto'
            : 'none';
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
    if (pinned) {
      cancelActiveAnimations();
      syncDomInertAndScrollLock(false);
      return;
    }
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
  }, [applyStaticProgress, cancelActiveAnimations, pinned, syncDomInertAndScrollLock]);

  // React prop -> state machine synchronization (button open/close/toggle)
  useEffect(() => {
    if (pinned) return;
    const liveProgress = readLiveProgress();
    const cur = stateRef.current;
    if (cur.phase === 'dragging') return;
    if (isOpen && (cur.phase === 'open' || cur.phase === 'opening')) return;
    if (!isOpen && (cur.phase === 'closed' || cur.phase === 'closing')) return;

    dispatch(
      { type: 'SYNC_EXTERNAL', isOpen, currentProgress: liveProgress },
      { notifyParent: false }
    );
  }, [dispatch, isOpen, pinned, readLiveProgress]);

  // Update edge sensor pointer-events when swipeEnabled/disabled changes
  useEffect(() => {
    if (pinned || !edgeSensorRef.current) return;
    const closed = stateRef.current.phase === 'closed' && stateRef.current.progress < 0.02;
    edgeSensorRef.current.style.pointerEvents = closed && swipeEnabled && !disabled ? 'auto' : 'none';
  }, [swipeEnabled, disabled, pinned]);

  // Keyboard shortcuts: Escape closes, Ctrl+B / Cmd+B toggles (same state machine)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current || pinnedRef.current) return;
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
    if (pinned || !isOpen || !Capacitor.isNativePlatform()) return;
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

  // Unified 1:1 edge swipe + panel swipe-to-close:
  // - Touch uses touchstart/touchmove (non-passive) so Android WebView/mobile browsers do not cancel
  //   horizontal edge drags before JS locks the gesture.
  // - Mouse & pen use Pointer Events with setPointerCapture on the active non-inert surface.
  // Both feed the exact same Drawer state machine and spring settle path.
  useEffect(() => {
    let candidate: {
      source: 'touch' | 'pointer';
      id: number;
      startX: number;
      startY: number;
      timeMs: number;
      captureEl: HTMLElement | null;
      startedFromEdge: boolean;
      startedFromClosed: boolean;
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

    const tryStartCandidate = (params: {
      source: 'touch' | 'pointer';
      id: number;
      clientX: number;
      clientY: number;
      target: EventTarget | null;
    }) => {
      if (disabledRef.current || !swipeEnabledRef.current) return;
      if (isOptedOutTarget(params.target)) return;

      const elTarget = params.target instanceof Element ? params.target : null;
      const onEdgeSensor = Boolean(elTarget?.closest('[data-drawer-edge-sensor="true"]'));
      const onPanel = Boolean(elTarget?.closest('[data-drawer-sidebar="true"]'));
      const onBackdrop = Boolean(elTarget?.closest('[data-drawer-backdrop="true"]'));
      const curPhase = stateRef.current.phase;
      const isVisiblyOpen = curPhase === 'open' || curPhase === 'opening' || curPhase === 'closing';
      const maxOpenX = getDrawerOpenSwipeMaxX(window.innerWidth);
      const withinTouchEdge = params.clientX <= EDGE_TOUCH_WIDTH_PX;
      const withinInnerZone = !isVisiblyOpen && params.clientX <= maxOpenX;

      if (!isVisiblyOpen) {
        if (!onEdgeSensor && !withinTouchEdge && !withinInnerZone) return;
      } else if (!onPanel && !onBackdrop) {
        return;
      }

      // Never attempt pointer capture on the offscreen inert panel when starting from the page edge.
      const captureEl =
        params.source === 'pointer'
          ? onEdgeSensor
            ? edgeSensorRef.current
            : onBackdrop
              ? backdropRef.current
              : onPanel
                ? panelRef.current
                : null
          : null;

      candidate = {
        source: params.source,
        id: params.id,
        startX: params.clientX,
        startY: params.clientY,
        timeMs: performance.now(),
        captureEl,
        startedFromEdge: onEdgeSensor || (!isVisiblyOpen && withinTouchEdge),
        startedFromClosed: !isVisiblyOpen,
        locked: false,
        hasMoved: false,
      };
    };

    const processMove = (params: {
      source: 'touch' | 'pointer';
      id: number;
      clientX: number;
      clientY: number;
      target: EventTarget | null;
      cancelEvent: () => void;
    }) => {
      if (!candidate || candidate.source !== params.source || candidate.id !== params.id) return;
      const dx = params.clientX - candidate.startX;
      const dy = params.clientY - candidate.startY;
      const now = performance.now();

      if (!candidate.locked) {
        const onStackedDeck =
          params.target instanceof Element &&
          Boolean(params.target.closest('[data-stacked-deck="true"]'));
        const decision = shouldDrawerCaptureMove({
          dx,
          dy,
          startedFromEdge: candidate.startedFromEdge,
          startedFromClosed: candidate.startedFromClosed,
          onStackedDeck,
        });
        if (decision === 'wait') return;
        if (decision === 'ignore') {
          candidate = null;
          return;
        }
        if (hasHorizontalScrollableAncestor(params.target, dx)) {
          candidate = null;
          return;
        }

        // Interrupt any active settle animation smoothly from exact live transform position.
        const liveProgress = readLiveProgress();
        cancelActiveAnimations();
        candidate.locked = true;
        candidate.hasMoved = true;

        if (candidate.captureEl && candidate.captureEl.isConnected && !candidate.captureEl.hasAttribute('inert')) {
          try {
            candidate.captureEl.setPointerCapture(params.id);
          } catch {}
        }
        document.body.style.userSelect = 'none';

        dispatch(
          {
            type: 'DRAG_START',
            pointerId: params.id,
            clientX: candidate.startX,
            timeMs: candidate.timeMs,
            currentProgress: liveProgress,
          },
          { notifyParent: false }
        );
      }

      if (candidate.locked) {
        params.cancelEvent();
        dispatch(
          {
            type: 'DRAG_MOVE',
            pointerId: params.id,
            clientX: params.clientX,
            timeMs: now,
            panelWidthPx: getPanelWidth(),
          },
          { notifyParent: false }
        );
      }
    };

    const finishCandidate = (params: {
      source: 'touch' | 'pointer';
      id: number;
      clientX: number;
      cancelled: boolean;
    }) => {
      if (!candidate || candidate.source !== params.source || candidate.id !== params.id) return;
      const finished = candidate;
      candidate = null;
      document.body.style.userSelect = '';
      if (finished.source === 'pointer') {
        releaseCapture(finished.captureEl, finished.id);
      }

      if (!finished.locked) return;
      suppressClickUntilRef.current = performance.now() + 260;

      if (params.cancelled) {
        dispatch({ type: 'DRAG_CANCEL', pointerId: finished.id });
      } else {
        dispatch({
          type: 'DRAG_END',
          pointerId: finished.id,
          clientX: params.clientX,
          timeMs: performance.now(),
          panelWidthPx: getPanelWidth(),
        });
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      // Touch input is driven by the touch* listeners below so mobile scrolling never cancels the drag.
      if (e.pointerType === 'touch') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      tryStartCandidate({
        source: 'pointer',
        id: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        target: e.target,
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      processMove({
        source: 'pointer',
        id: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        target: e.target,
        cancelEvent: () => {
          if (e.cancelable) e.preventDefault();
        },
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      finishCandidate({ source: 'pointer', id: e.pointerId, clientX: e.clientX, cancelled: false });
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      finishCandidate({ source: 'pointer', id: e.pointerId, clientX: e.clientX, cancelled: true });
    };

    const findTouchById = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i += 1) {
        const t = list.item(i);
        if (t && t.identifier === id) return t;
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (candidate?.source === 'touch') {
          finishCandidate({
            source: 'touch',
            id: candidate.id,
            clientX: candidate.startX,
            cancelled: true,
          });
        }
        return;
      }
      const touch = e.touches[0];
      tryStartCandidate({
        source: 'touch',
        id: touch.identifier,
        clientX: touch.clientX,
        clientY: touch.clientY,
        target: e.target,
      });
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!candidate || candidate.source !== 'touch') return;
      const touch = findTouchById(e.touches, candidate.id);
      if (!touch) return;
      processMove({
        source: 'touch',
        id: touch.identifier,
        clientX: touch.clientX,
        clientY: touch.clientY,
        target: e.target,
        cancelEvent: () => {
          if (e.cancelable) {
            recordTouchPreventDefault('Drawer.onTouchMove', 'touchmove');
            e.preventDefault();
          }
        },
      });
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!candidate || candidate.source !== 'touch') return;
      const touch = findTouchById(e.changedTouches, candidate.id);
      if (!touch) return;
      finishCandidate({
        source: 'touch',
        id: touch.identifier,
        clientX: touch.clientX,
        cancelled: false,
      });
    };

    const onTouchCancel = (e: TouchEvent) => {
      if (!candidate || candidate.source !== 'touch') return;
      const touch = findTouchById(e.changedTouches, candidate.id);
      finishCandidate({
        source: 'touch',
        id: candidate.id,
        clientX: touch ? touch.clientX : candidate.startX,
        cancelled: true,
      });
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onBlur = () => {
      if (candidate) {
        const prev = candidate;
        candidate = null;
        document.body.style.userSelect = '';
        if (prev.source === 'pointer') {
          releaseCapture(prev.captureEl, prev.id);
        }
        if (prev.locked) dispatch({ type: 'DRAG_CANCEL', pointerId: prev.id });
      }
    };

    window.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
    window.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    window.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
    window.addEventListener('click', onClickCapture, { capture: true });
    window.addEventListener('blur', onBlur);

    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('pointerup', onPointerUp, { capture: true });
      window.removeEventListener('pointercancel', onPointerCancel, { capture: true });
      window.removeEventListener('touchstart', onTouchStart, { capture: true });
      window.removeEventListener('touchmove', onTouchMove, { capture: true });
      window.removeEventListener('touchend', onTouchEnd, { capture: true });
      window.removeEventListener('touchcancel', onTouchCancel, { capture: true });
      window.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('blur', onBlur);
    };
  }, [cancelActiveAnimations, dispatch, getPanelWidth, readLiveProgress]);

  const handleBackdropClick = useCallback(() => {
    if (performance.now() < suppressClickUntilRef.current) return;
    dispatch({ type: 'BUTTON_CLOSE' });
  }, [dispatch]);

  if (pinned) {
    return (
      <aside
        data-drawer-sidebar="true"
        data-pinned="true"
        aria-label={ariaLabel}
        className={`w-[272px] shrink-0 h-full min-h-0 overflow-hidden bg-[var(--bg)] border-r border-[var(--border)] flex flex-col select-none overscroll-contain outline-none pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] ${panelClassName}`}
      >
        {children}
      </aside>
    );
  }

  return (
    <>
      {/* Subtle left-edge capture strip (mouse/pointer fallback; touch works across left 60% of screen) */}
      <div
        ref={edgeSensorRef}
        data-drawer-edge-sensor="true"
        aria-hidden="true"
        title="Swipe right to open Left Panel (Ctrl+B)"
        className="fixed top-14 bottom-0 left-0 z-[25] w-4 touch-none select-none"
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
        className={`fixed inset-y-0 left-0 z-[80] h-full max-h-[100dvh] w-[294px] sm:w-[310px] min-h-0 overflow-hidden bg-[var(--bg)] border-r border-[var(--border)] flex flex-col select-none touch-pan-y overscroll-contain outline-none will-change-transform ${panelClassName}`}
      >
        {children}
      </aside>
    </>
  );
};
