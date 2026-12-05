import { useEffect, useRef } from 'react';

interface UseDrawerSwipeOptions {
  isOpen: boolean;
  setIsOpen: (next: boolean) => void;
  disabled?: boolean;
}

interface DragState {
  active: boolean;
  mode: 'touch' | 'mouse';
  pointerId: number | null;
  startOpen: boolean;
  startX: number;
  startY: number;
  lastX: number;
  lastTime: number;
  velocityX: number;
  startOffsetPx: number;
  drawerWidth: number;
  axis: 'none' | 'x' | 'y';
  hasMoved: boolean;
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

function isOptedOutTarget(target: EventTarget | null, isOpen: boolean): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drawer-edge-sensor="true"]')) return false;
  if (target.closest('[data-no-drawer-swipe="true"]')) return true;
  if (!isOpen && target.closest('[role="dialog"], [aria-modal="true"]')) return true;
  if (
    !isOpen &&
    target.closest(
      '[data-block-gutter="true"], [data-block-drag-handle="true"], [data-slash-menu="true"], [data-block-menu-root="true"], [data-selection-bar="true"], button'
    )
  ) {
    return true;
  }
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return true;
  return false;
}

function getCurrentDrawerOffsetPx(
  sidebarEl: HTMLElement,
  drawerWidth: number,
  fallbackOpen: boolean
): number {
  try {
    const tf = window.getComputedStyle(sidebarEl).transform;
    if (tf && tf !== 'none') {
      const matrix = new DOMMatrixReadOnly(tf);
      const offset = drawerWidth + matrix.m41;
      if (Number.isFinite(offset)) {
        return Math.max(0, Math.min(drawerWidth, offset));
      }
    }
  } catch {
    // Fallback below
  }
  return fallbackOpen ? drawerWidth : 0;
}

export function useDrawerSwipe({ isOpen, setIsOpen, disabled = false }: UseDrawerSwipeOptions) {
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const setIsOpenRef = useRef(setIsOpen);
  setIsOpenRef.current = setIsOpen;

  const settleTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  // Keyboard shortcuts: Ctrl+B / Cmd+B toggle, Escape close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const active = document.activeElement as HTMLElement | null;
        const isTyping = Boolean(
          active &&
            (active.tagName === 'INPUT' ||
              active.tagName === 'TEXTAREA' ||
              active.isContentEditable)
        );
        if (isTyping) return;
        e.preventDefault();
        setIsOpenRef.current(!isOpenRef.current);
      } else if (e.key === 'Escape' && isOpenRef.current) {
        setIsOpenRef.current(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Touch + Mouse real-time drag physics
  useEffect(() => {
    const drag: DragState = {
      active: false,
      mode: 'touch',
      pointerId: null,
      startOpen: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastTime: 0,
      velocityX: 0,
      startOffsetPx: 0,
      drawerWidth: 296,
      axis: 'none',
      hasMoved: false,
    };

    const getElements = () => {
      const sidebar = document.querySelector<HTMLElement>('[data-drawer-sidebar="true"]');
      const backdrop = document.querySelector<HTMLElement>('[data-drawer-backdrop="true"]');
      return { sidebar, backdrop };
    };

    const clearInlineStyles = () => {
      document.body.style.userSelect = '';
      const { sidebar, backdrop } = getElements();
      if (sidebar) {
        sidebar.style.transition = '';
        sidebar.style.transform = '';
        sidebar.style.pointerEvents = '';
      }
      if (backdrop) {
        backdrop.style.transition = '';
        backdrop.style.opacity = '';
        backdrop.style.visibility = '';
        backdrop.style.pointerEvents = '';
      }
    };

    const applyDragFrame = (offsetPx: number, drawerWidth: number) => {
      const { sidebar, backdrop } = getElements();
      const clamped = Math.max(0, Math.min(drawerWidth, offsetPx));
      const progress = clamped / drawerWidth;

      if (sidebar) {
        sidebar.style.transition = 'none';
        sidebar.style.transform = `translate3d(${clamped - drawerWidth}px, 0, 0)`;
        sidebar.style.pointerEvents = 'auto';
      }
      if (backdrop) {
        backdrop.style.transition = 'none';
        backdrop.style.visibility = progress > 0.005 ? 'visible' : 'hidden';
        backdrop.style.opacity = String(progress);
        backdrop.style.pointerEvents = progress > 0.05 ? 'auto' : 'none';
      }
    };

    const settleDrawer = (targetOpen: boolean) => {
      document.body.style.userSelect = '';
      const { sidebar, backdrop } = getElements();
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      const durationMs = targetOpen ? 240 : 190;
      const easing = targetOpen
        ? 'cubic-bezier(0.05, 0.7, 0.1, 1)'
        : 'cubic-bezier(0.2, 0, 0, 1)';

      if (sidebar) {
        sidebar.style.transition = `transform ${durationMs}ms ${easing}`;
        sidebar.style.transform = targetOpen
          ? 'translate3d(0, 0, 0)'
          : 'translate3d(-100%, 0, 0)';
      }
      if (backdrop) {
        backdrop.style.transition = `opacity ${durationMs}ms ${easing}`;
        backdrop.style.opacity = targetOpen ? '1' : '0';
        backdrop.style.visibility = 'visible';
      }

      if (targetOpen !== isOpenRef.current) {
        setIsOpenRef.current(targetOpen);
      }

      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        clearInlineStyles();
      }, durationMs + 30);
    };

    const abortDrag = () => {
      if (!drag.active) return;
      drag.active = false;
      drag.axis = 'none';
      drag.pointerId = null;
      detachActiveListeners();
      clearInlineStyles();
    };

    const startTracking = (
      mode: 'touch' | 'mouse',
      clientX: number,
      clientY: number,
      target: EventTarget | null,
      pointerId: number | null
    ): boolean => {
      if (disabledRef.current) return false;
      const { sidebar } = getElements();
      if (!sidebar) return false;

      const currentlyOpen = isOpenRef.current;
      if (isOptedOutTarget(target, currentlyOpen)) return false;

      const elTarget = target instanceof Element ? target : null;
      const onEdgeSensor = Boolean(elTarget?.closest('[data-drawer-edge-sensor="true"]'));
      const onSidebarOrBackdrop = Boolean(
        elTarget?.closest('[data-drawer-sidebar="true"], [data-drawer-backdrop="true"]')
      );

      if (!currentlyOpen) {
        const insideEditor = Boolean(elTarget?.closest('[data-block-editor="true"]'));
        const touchThumbZone = insideEditor
          ? 20
          : Math.max(96, Math.min(132, Math.round(window.innerWidth * 0.3)));
        const mouseEdgeZone = insideEditor ? 20 : 96;
        const allowedZone = mode === 'touch' ? touchThumbZone : mouseEdgeZone;
        if (!onEdgeSensor && clientX > allowedZone) return false;
      } else {
        if (!onSidebarOrBackdrop) return false;
      }

      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      const drawerWidth = Math.max(240, sidebar.getBoundingClientRect().width || 296);
      const startOffsetPx = getCurrentDrawerOffsetPx(sidebar, drawerWidth, currentlyOpen);

      drag.active = true;
      drag.mode = mode;
      drag.pointerId = pointerId;
      drag.startOpen = currentlyOpen;
      drag.startX = clientX;
      drag.startY = clientY;
      drag.lastX = clientX;
      drag.lastTime = performance.now();
      drag.velocityX = 0;
      drag.startOffsetPx = startOffsetPx;
      drag.drawerWidth = drawerWidth;
      drag.axis = 'none';
      drag.hasMoved = false;

      return true;
    };

    const handleMove = (
      clientX: number,
      clientY: number,
      target: EventTarget | null,
      preventDefault: () => void
    ) => {
      if (!drag.active) return;

      const dx = clientX - drag.startX;
      const dy = clientY - drag.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (drag.axis === 'none') {
        if (absDx < 8 && absDy < 8) return;

        // Vertical scroll wins immediately
        if (absDy > absDx * 0.9) {
          drag.axis = 'y';
          drag.active = false;
          detachActiveListeners();
          return;
        }

        // Direction sanity check
        if ((!drag.startOpen && dx <= 0) || (drag.startOpen && dx >= 0)) {
          drag.active = false;
          detachActiveListeners();
          return;
        }

        // Respect inner horizontal scrollers
        if (hasHorizontalScrollableAncestor(target, dx)) {
          drag.active = false;
          detachActiveListeners();
          return;
        }

        drag.axis = 'x';
        drag.hasMoved = true;
        if (drag.mode === 'mouse') {
          document.body.style.userSelect = 'none';
          try {
            window.getSelection()?.removeAllRanges();
          } catch {
            // ignore
          }
        }
      }

      if (drag.axis === 'x') {
        preventDefault();
        const now = performance.now();
        const dt = Math.max(1, now - drag.lastTime);
        drag.velocityX = (clientX - drag.lastX) / dt; // px/ms
        drag.lastX = clientX;
        drag.lastTime = now;

        applyDragFrame(drag.startOffsetPx + dx, drag.drawerWidth);
      }
    };

    const handleEnd = (clientX: number) => {
      if (!drag.active) return;
      const wasHorizontal = drag.axis === 'x';
      const dx = clientX - drag.startX;
      const vx = drag.velocityX;
      const { startOpen, startOffsetPx, drawerWidth } = drag;

      drag.active = false;
      drag.axis = 'none';
      drag.pointerId = null;
      detachActiveListeners();

      if (wasHorizontal) {
        suppressClickUntilRef.current = performance.now() + 260;
        const offsetPx = Math.max(0, Math.min(drawerWidth, startOffsetPx + dx));
        const progress = offsetPx / drawerWidth;

        if (!startOpen) {
          const shouldOpen =
            (dx >= 32 || (vx >= 0.2 && dx >= 12) || progress >= 0.22) && vx > -0.2;
          settleDrawer(shouldOpen);
        } else {
          const shouldClose =
            (dx <= -32 || (vx <= -0.2 && dx <= -12) || progress <= 0.78) && vx < 0.2;
          settleDrawer(!shouldClose);
        }
      } else {
        clearInlineStyles();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!drag.active || drag.mode !== 'touch' || e.touches.length !== 1) return;
      const t = e.touches[0];
      handleMove(t.clientX, t.clientY, e.target, () => {
        if (e.cancelable) e.preventDefault();
      });
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      if (!drag.active || drag.mode !== 'touch') return;
      const t = e.changedTouches[0];
      handleEnd(t ? t.clientX : drag.lastX);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!drag.active || drag.mode !== 'mouse') return;
      if ((e.buttons & 1) === 0) {
        handleEnd(e.clientX);
        return;
      }
      handleMove(e.clientX, e.clientY, e.target, () => e.preventDefault());
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!drag.active || drag.mode !== 'mouse') return;
      handleEnd(e.clientX);
    };

    const detachActiveListeners = () => {
      window.removeEventListener('touchmove', onTouchMove, { capture: true });
      window.removeEventListener('touchend', onTouchEndOrCancel, { capture: true });
      window.removeEventListener('touchcancel', onTouchEndOrCancel, { capture: true });
      window.removeEventListener('mousemove', onMouseMove, { capture: true });
      window.removeEventListener('mouseup', onMouseUp, { capture: true });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (startTracking('touch', t.clientX, t.clientY, e.target, t.identifier)) {
        window.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
        window.addEventListener('touchend', onTouchEndOrCancel, { passive: true, capture: true });
        window.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true, capture: true });
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (startTracking('mouse', e.clientX, e.clientY, e.target, null)) {
        window.addEventListener('mousemove', onMouseMove, { capture: true });
        window.addEventListener('mouseup', onMouseUp, { capture: true });
      }
    };

    const onClickCapture = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) abortDrag();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('mousedown', onMouseDown, { capture: true });
    window.addEventListener('click', onClickCapture, { capture: true });
    window.addEventListener('blur', abortDrag);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      detachActiveListeners();
      clearInlineStyles();
      window.removeEventListener('touchstart', onTouchStart, { capture: true });
      window.removeEventListener('mousedown', onMouseDown, { capture: true });
      window.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('blur', abortDrag);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
}
