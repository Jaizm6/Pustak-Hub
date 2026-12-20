/**
 * Pure state machine and motion helpers for vertical swipeable stacked deck cards.
 * - Vertical thumb swipe: up = next book, down = previous book.
 * - Axis lock after 8 px of movement: vertical belongs to the card, horizontal passes to the drawer.
 * - Release resolves by velocity (> 0.5 px/ms) or distance (> 30% of card height).
 * - First/last boundary uses gentle rubber-band clamped strictly to <= 24 px.
 * - Settle uses critically damped spring from src/utils/motion.ts with zero overshoot.
 */
import { MOTION_DURATION, sampleCriticallyDampedSpring } from './motion';

export const DECK_AXIS_LOCK_PX = 8;
export const DECK_DISTANCE_THRESHOLD = 0.3;
export const DECK_FLICK_VELOCITY_PX_PER_MS = 0.5;
export const DECK_RUBBER_BAND_MAX_PX = 24;

export type DeckAxis = 'none' | 'vertical' | 'horizontal';
export type DeckPhase = 'idle' | 'dragging' | 'settling';

export interface StackedDeckState {
  phase: DeckPhase;
  index: number;
  count: number;
  offsetY: number;
  settleTargetIndex: number | null;
  settleDirection: -1 | 0 | 1;
  isRubberBand: boolean;
}

export type StackedDeckEvent =
  | { type: 'DRAG_START'; currentOffsetY?: number }
  | { type: 'DRAG_MOVE'; deltaY: number; cardHeightPx: number }
  | { type: 'DRAG_END'; deltaY: number; velocityY: number; cardHeightPx: number }
  | { type: 'DRAG_CANCEL' }
  | { type: 'SETTLE_COMPLETE' }
  | { type: 'STEP'; delta: -1 | 1; wrap?: boolean }
  | { type: 'LIST_CHANGED'; count: number; resetIndex?: boolean };

export function computeDeckListKey(ids: readonly string[]): string {
  if (ids.length === 0) return '0:';
  return `${ids.length}:${ids.join('\u0001')}`;
}

export function createInitialDeckState(count: number, initialIndex = 0): StackedDeckState {
  const safeCount = Math.max(0, Math.trunc(count));
  const safeIndex = safeCount === 0 ? 0 : Math.max(0, Math.min(safeCount - 1, Math.trunc(initialIndex)));
  return {
    phase: 'idle',
    index: safeIndex,
    count: safeCount,
    offsetY: 0,
    settleTargetIndex: null,
    settleDirection: 0,
    isRubberBand: false,
  };
}

export function lockDeckAxis(
  dx: number,
  dy: number,
  thresholdPx = DECK_AXIS_LOCK_PX
): DeckAxis {
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  if (absDx < thresholdPx && absDy < thresholdPx) return 'none';
  return absDy >= absDx ? 'vertical' : 'horizontal';
}

/**
 * Smooth rubber-band damping strictly clamped to [-maxPx, +maxPx].
 */
export function computeRubberBandOffset(
  rawDeltaPx: number,
  maxPx = DECK_RUBBER_BAND_MAX_PX
): number {
  const safeMax = Math.max(1, maxPx);
  if (rawDeltaPx === 0) return 0;
  const sign = rawDeltaPx < 0 ? -1 : 1;
  const abs = Math.abs(rawDeltaPx);
  // Asymptotic curve approaching safeMax without ever exceeding it
  const damped = safeMax * (1 - Math.exp(-abs / (safeMax * 2.2)));
  return sign * Math.min(safeMax, damped);
}

/**
 * Clamps vertical drag offset, applying rubber-band resistance past first (drag down) or last (drag up).
 */
export function clampDeckDragOffset(
  rawDeltaY: number,
  index: number,
  count: number,
  cardHeightPx: number
): { offsetY: number; isRubberBand: boolean } {
  if (count <= 1) {
    return { offsetY: computeRubberBandOffset(rawDeltaY), isRubberBand: Math.abs(rawDeltaY) > 0 };
  }
  const height = Math.max(1, cardHeightPx);
  const atFirstDraggingDown = index <= 0 && rawDeltaY > 0;
  const atLastDraggingUp = index >= count - 1 && rawDeltaY < 0;

  if (atFirstDraggingDown || atLastDraggingUp) {
    return {
      offsetY: computeRubberBandOffset(rawDeltaY, DECK_RUBBER_BAND_MAX_PX),
      isRubberBand: true,
    };
  }
  return {
    offsetY: Math.max(-height, Math.min(height, rawDeltaY)),
    isRubberBand: false,
  };
}

export function getDeckNeighbors(
  index: number,
  count: number
): { prevIndex: number | null; currentIndex: number; nextIndex: number | null } {
  if (count <= 0) {
    return { prevIndex: null, currentIndex: 0, nextIndex: null };
  }
  const safeIdx = Math.max(0, Math.min(count - 1, Math.trunc(index)));
  return {
    prevIndex: safeIdx > 0 ? safeIdx - 1 : null,
    currentIndex: safeIdx,
    nextIndex: safeIdx < count - 1 ? safeIdx + 1 : null,
  };
}

export function formatDeckCounter(index: number, count: number): string {
  if (count <= 0) return '0/0';
  const safeIdx = Math.max(0, Math.min(count - 1, Math.trunc(index)));
  return `${safeIdx + 1}/${count}`;
}

/**
 * Resolves vertical swipe release target by velocity (> 0.5 px/ms) or distance (> 30% of card height).
 * Swipe up (negative offsetY / velocityY) = next (+1).
 * Swipe down (positive offsetY / velocityY) = previous (-1).
 */
export function resolveDeckRelease(params: {
  offsetY: number;
  velocityY: number;
  cardHeightPx: number;
  index: number;
  count: number;
}): { nextIndex: number; direction: -1 | 0 | 1 } {
  const { offsetY, velocityY, cardHeightPx, index, count } = params;
  if (count <= 1) return { nextIndex: 0, direction: 0 };

  const height = Math.max(1, cardHeightPx);
  const ratio = Math.abs(offsetY) / height;

  const wantsNext =
    velocityY < -DECK_FLICK_VELOCITY_PX_PER_MS ||
    (offsetY < 0 && ratio > DECK_DISTANCE_THRESHOLD);
  const wantsPrev =
    velocityY > DECK_FLICK_VELOCITY_PX_PER_MS ||
    (offsetY > 0 && ratio > DECK_DISTANCE_THRESHOLD);

  if (wantsNext && index < count - 1) {
    return { nextIndex: index + 1, direction: 1 };
  }
  if (wantsPrev && index > 0) {
    return { nextIndex: index - 1, direction: -1 };
  }
  return { nextIndex: index, direction: 0 };
}

export function deckTransition(state: StackedDeckState, event: StackedDeckEvent): StackedDeckState {
  switch (event.type) {
    case 'LIST_CHANGED': {
      const nextCount = Math.max(0, Math.trunc(event.count));
      if (event.resetIndex || nextCount === 0) {
        return createInitialDeckState(nextCount, 0);
      }
      const clampedIdx = Math.max(0, Math.min(nextCount - 1, state.index));
      return {
        ...state,
        phase: 'idle',
        count: nextCount,
        index: clampedIdx,
        offsetY: 0,
        settleTargetIndex: null,
        settleDirection: 0,
        isRubberBand: false,
      };
    }

    case 'DRAG_START': {
      if (state.count <= 1) return state;
      return {
        ...state,
        phase: 'dragging',
        offsetY: event.currentOffsetY ?? state.offsetY,
        settleTargetIndex: null,
        settleDirection: 0,
        isRubberBand: false,
      };
    }

    case 'DRAG_MOVE': {
      if (state.phase !== 'dragging') return state;
      const { offsetY, isRubberBand } = clampDeckDragOffset(
        event.deltaY,
        state.index,
        state.count,
        event.cardHeightPx
      );
      return {
        ...state,
        offsetY,
        isRubberBand,
      };
    }

    case 'DRAG_END': {
      if (state.phase !== 'dragging') return state;
      const { offsetY, isRubberBand } = clampDeckDragOffset(
        event.deltaY,
        state.index,
        state.count,
        event.cardHeightPx
      );
      const release = resolveDeckRelease({
        offsetY,
        velocityY: event.velocityY,
        cardHeightPx: event.cardHeightPx,
        index: state.index,
        count: state.count,
      });
      return {
        ...state,
        phase: 'settling',
        index: release.nextIndex,
        offsetY,
        settleTargetIndex: release.nextIndex,
        settleDirection: release.direction,
        isRubberBand: release.direction === 0 && isRubberBand,
      };
    }

    case 'DRAG_CANCEL': {
      if (state.phase !== 'dragging') return state;
      return {
        ...state,
        phase: 'settling',
        settleTargetIndex: state.index,
        settleDirection: 0,
      };
    }

    case 'SETTLE_COMPLETE': {
      const nextIdx =
        state.settleTargetIndex !== null
          ? Math.max(0, Math.min(Math.max(0, state.count - 1), state.settleTargetIndex))
          : state.index;
      return {
        ...state,
        phase: 'idle',
        index: nextIdx,
        offsetY: 0,
        settleTargetIndex: null,
        settleDirection: 0,
        isRubberBand: false,
      };
    }

    case 'STEP': {
      if (state.count <= 1) return state;
      let nextIdx = state.index + event.delta;
      if (event.wrap) {
        nextIdx = (nextIdx + state.count) % state.count;
      } else {
        nextIdx = Math.max(0, Math.min(state.count - 1, nextIdx));
      }
      if (nextIdx === state.index) return state;
      return {
        ...state,
        phase: 'settling',
        index: nextIdx,
        offsetY: 0,
        settleTargetIndex: nextIdx,
        settleDirection: event.delta,
        isRubberBand: false,
      };
    }

    default:
      return state;
  }
}

/**
 * Scales and fades the peeking card underneath as drag progress moves 0 -> 1.
 */
export function getUnderCardVisuals(progress01: number): { scale: number; opacity: number } {
  const p = Math.max(0, Math.min(1, progress01));
  return {
    scale: Number((0.92 + 0.08 * p).toFixed(4)),
    opacity: Number((0.35 + 0.65 * p).toFixed(4)),
  };
}

/**
 * Builds critically damped, strictly clamped vertical settle keyframes using motion.ts tokens.
 * Guaranteed never to overshoot past [min(fromOffsetY, targetOffsetY), max(fromOffsetY, targetOffsetY)].
 */
export function buildDeckSettleKeyframes(
  fromOffsetY: number,
  targetOffsetY: number,
  steps = 20,
  durationMs: number = MOTION_DURATION.panelClose
): Keyframe[] {
  const samples = sampleCriticallyDampedSpring({
    from: 0,
    to: 1,
    durationMs,
    steps,
    minBound: 0,
    maxBound: 1,
  });
  const lo = Math.min(fromOffsetY, targetOffsetY);
  const hi = Math.max(fromOffsetY, targetOffsetY);

  return samples.map((progress, idx) => {
    const offset = samples.length > 1 ? idx / (samples.length - 1) : 1;
    const rawY = fromOffsetY + (targetOffsetY - fromOffsetY) * progress;
    const clampedY = Math.max(lo, Math.min(hi, rawY));
    return {
      offset,
      transform: `translate3d(0, ${clampedY.toFixed(2)}px, 0)`,
    };
  });
}

export interface DeckAnimatableElement {
  animate?: (keyframes: Keyframe[], options?: KeyframeAnimationOptions) => Animation;
}

export interface DeckSettleRequest {
  el: DeckAnimatableElement | null;
  fromOffsetY: number;
  targetOffsetY: number;
  keyframes: Keyframe[];
  durationMs: number;
  easing: string;
  resetTransforms: () => void;
  onDone: () => void;
  emitHaptic: boolean;
  onHaptic: () => void;
}

/**
 * Cancellation-token-guarded WAAPI settle controller:
 * - Suppresses AbortError rejections via `.finished?.catch(() => {})`.
 * - Ignores stale `onfinish` callbacks after interruption/unmount/list change.
 * - Falls back cleanly to immediate settle if `el.animate` is unavailable or throws.
 */
export function createDeckSettleController() {
  let token = 0;
  let activeAnim: Animation | null = null;

  const cancel = () => {
    token += 1;
    const anim = activeAnim;
    activeAnim = null;
    if (anim) {
      try {
        void (anim as { finished?: Promise<unknown> }).finished?.catch(() => {});
      } catch {}
      try {
        anim.cancel();
      } catch {}
    }
  };

  const settle = (req: DeckSettleRequest) => {
    cancel();
    const myToken = token;

    const finishImmediate = () => {
      req.resetTransforms();
      if (req.emitHaptic) req.onHaptic();
      req.onDone();
    };

    if (
      !req.el ||
      typeof req.el.animate !== 'function' ||
      Math.abs(req.targetOffsetY - req.fromOffsetY) < 0.5
    ) {
      finishImmediate();
      return;
    }

    try {
      const anim = req.el.animate(req.keyframes, {
        duration: req.durationMs,
        easing: req.easing,
        fill: 'none',
      });
      try {
        void (anim as { finished?: Promise<unknown> }).finished?.catch(() => {});
      } catch {}
      activeAnim = anim;

      anim.onfinish = () => {
        if (token !== myToken) return;
        if (activeAnim === anim) activeAnim = null;
        req.resetTransforms();
        if (req.emitHaptic) req.onHaptic();
        req.onDone();
      };

      anim.oncancel = () => {
        if (activeAnim === anim) activeAnim = null;
      };
    } catch {
      finishImmediate();
    }
  };

  return {
    cancel,
    settle,
    getToken: () => token,
    hasActiveAnimation: () => activeAnim !== null,
  };
}

