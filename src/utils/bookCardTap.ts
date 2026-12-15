export interface CardTapPointerEventLike {
  button?: number;
  pointerType?: string;
  pointerId: number;
  clientX: number;
  clientY: number;
  target?: EventTarget | null;
}

export interface BookCardTapState {
  pointerStart: { x: number; y: number; pointerId: number } | null;
  suppressClickUntil: number;
}

const MAX_TAP_MOVE_PX = 10;
const CLICK_DEDUPE_MS = 400;

function isInteractiveTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { closest?: (selector: string) => unknown };
  if (typeof el.closest !== 'function') return false;
  return Boolean(el.closest('button, a, input, select, textarea'));
}

export function createBookCardTapHandlers(options: {
  state: BookCardTapState;
  onOpen: () => void;
  onPreload?: () => void;
  now?: () => number;
}) {
  const getNow = options.now ?? (() => Date.now());

  return {
    onPointerDown(e: CardTapPointerEventLike) {
      options.onPreload?.();
      if (e.pointerType === 'mouse' && typeof e.button === 'number' && e.button !== 0) return;
      if (isInteractiveTarget(e.target)) return;
      options.state.pointerStart = {
        x: e.clientX,
        y: e.clientY,
        pointerId: e.pointerId,
      };
    },
    onPointerUp(e: CardTapPointerEventLike) {
      const start = options.state.pointerStart;
      options.state.pointerStart = null;
      if (!start || start.pointerId !== e.pointerId) return;
      const dx = Math.abs(e.clientX - start.x);
      const dy = Math.abs(e.clientY - start.y);
      if (dx <= MAX_TAP_MOVE_PX && dy <= MAX_TAP_MOVE_PX) {
        options.state.suppressClickUntil = getNow() + CLICK_DEDUPE_MS;
        options.onOpen();
      }
    },
    onPointerCancel() {
      options.state.pointerStart = null;
    },
    onTouchStart() {
      options.onPreload?.();
    },
    onClick() {
      if (getNow() < options.state.suppressClickUntil) return;
      options.onOpen();
    },
  };
}
