/**
 * Single pure state machine for edge-anchored side drawers.
 * Both menu button toggles and edge pointer swipes drive the exact same states:
 *   closed | dragging | opening | open | closing
 */

export type DrawerPhase = 'closed' | 'dragging' | 'opening' | 'open' | 'closing';

export const DRAWER_FLICK_VELOCITY_PX_PER_MS = 0.5;
export const DRAWER_DISTANCE_THRESHOLD = 0.4;

export interface DrawerMachineState {
  phase: DrawerPhase;
  /** Normalized progress in [0, 1] (0 = fully closed, 1 = fully open). */
  progress: number;
  /** True when the last/target settle intent is open. */
  targetOpen: boolean;
  /** Velocity at last drag sample in px/ms (positive = rightward / opening). */
  velocityPxPerMs: number;
  /** Progress at the moment the current drag began. */
  dragStartProgress: number;
  /** Whether the drawer started open when the current drag began. */
  dragStartedOpen: boolean;
  /** Pointer ID currently captured for dragging. */
  activePointerId: number | null;
  startX: number;
  lastX: number;
  lastTimeMs: number;
}

export type DrawerMachineEvent =
  | { type: 'BUTTON_OPEN' }
  | { type: 'BUTTON_CLOSE' }
  | { type: 'BUTTON_TOGGLE' }
  | {
      type: 'DRAG_START';
      pointerId: number;
      clientX: number;
      timeMs: number;
      currentProgress?: number;
    }
  | {
      type: 'DRAG_MOVE';
      pointerId: number;
      clientX: number;
      timeMs: number;
      panelWidthPx: number;
    }
  | {
      type: 'DRAG_END';
      pointerId: number;
      clientX: number;
      timeMs: number;
      panelWidthPx: number;
    }
  | { type: 'DRAG_CANCEL'; pointerId?: number }
  | { type: 'ANIMATION_COMPLETE'; targetOpen: boolean }
  | { type: 'SYNC_EXTERNAL'; isOpen: boolean; currentProgress?: number };

export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function createInitialDrawerState(isOpen = false): DrawerMachineState {
  return {
    phase: isOpen ? 'open' : 'closed',
    progress: isOpen ? 1 : 0,
    targetOpen: isOpen,
    velocityPxPerMs: 0,
    dragStartProgress: isOpen ? 1 : 0,
    dragStartedOpen: isOpen,
    activePointerId: null,
    startX: 0,
    lastX: 0,
    lastTimeMs: 0,
  };
}

/**
 * Decides whether a released drag should settle open or closed.
 * Priority:
 * 1. Flick velocity > 0.5 px/ms (opening) or < -0.5 px/ms (closing).
 * 2. Distance dragged > 40% from the starting edge.
 */
export function resolveDrawerReleaseTarget(params: {
  progress: number;
  velocityPxPerMs: number;
  startedOpen: boolean;
}): boolean {
  const progress = clampProgress(params.progress);
  const v = Number.isFinite(params.velocityPxPerMs) ? params.velocityPxPerMs : 0;

  if (v > DRAWER_FLICK_VELOCITY_PX_PER_MS) return true;
  if (v < -DRAWER_FLICK_VELOCITY_PX_PER_MS) return false;

  if (params.startedOpen) {
    // Must drag closed by more than 40% (remaining progress < 0.6) to close
    return 1 - progress <= DRAWER_DISTANCE_THRESHOLD;
  }
  // Must drag open by more than 40% (progress > 0.4) to open
  return progress > DRAWER_DISTANCE_THRESHOLD;
}

export function drawerTransition(
  state: DrawerMachineState,
  event: DrawerMachineEvent
): DrawerMachineState {
  switch (event.type) {
    case 'BUTTON_OPEN': {
      if (state.phase === 'open' && state.progress >= 1) return state;
      return {
        ...state,
        phase: 'opening',
        targetOpen: true,
        velocityPxPerMs: 0,
        activePointerId: null,
      };
    }

    case 'BUTTON_CLOSE': {
      if (state.phase === 'closed' && state.progress <= 0) return state;
      return {
        ...state,
        phase: 'closing',
        targetOpen: false,
        velocityPxPerMs: 0,
        activePointerId: null,
      };
    }

    case 'BUTTON_TOGGLE': {
      const wantsOpen =
        state.phase === 'closed' ||
        state.phase === 'closing' ||
        (state.phase === 'dragging' && !state.targetOpen);
      return drawerTransition(state, { type: wantsOpen ? 'BUTTON_OPEN' : 'BUTTON_CLOSE' });
    }

    case 'DRAG_START': {
      const startProgress = clampProgress(
        event.currentProgress !== undefined ? event.currentProgress : state.progress
      );
      const startedOpen =
        state.phase === 'open' || state.phase === 'opening' || startProgress >= 0.5;
      return {
        phase: 'dragging',
        progress: startProgress,
        targetOpen: startedOpen,
        velocityPxPerMs: 0,
        dragStartProgress: startProgress,
        dragStartedOpen: startedOpen,
        activePointerId: event.pointerId,
        startX: event.clientX,
        lastX: event.clientX,
        lastTimeMs: event.timeMs,
      };
    }

    case 'DRAG_MOVE': {
      if (state.phase !== 'dragging' || state.activePointerId !== event.pointerId) {
        return state;
      }
      const width = Math.max(1, event.panelWidthPx);
      const dxTotal = event.clientX - state.startX;
      const nextProgress = clampProgress(state.dragStartProgress + dxTotal / width);
      const dt = Math.max(1, event.timeMs - state.lastTimeMs);
      const instantVelocity = (event.clientX - state.lastX) / dt;
      // Light exponential smoothing prevents single-frame jitter from noisy touch hardware
      const smoothedVelocity =
        Math.abs(state.velocityPxPerMs) < 1e-6
          ? instantVelocity
          : state.velocityPxPerMs * 0.35 + instantVelocity * 0.65;

      return {
        ...state,
        progress: nextProgress,
        velocityPxPerMs: smoothedVelocity,
        lastX: event.clientX,
        lastTimeMs: event.timeMs,
      };
    }

    case 'DRAG_END': {
      if (state.phase !== 'dragging' || state.activePointerId !== event.pointerId) {
        return state;
      }
      const width = Math.max(1, event.panelWidthPx);
      const dxTotal = event.clientX - state.startX;
      const finalProgress = clampProgress(state.dragStartProgress + dxTotal / width);
      const dt = Math.max(1, event.timeMs - state.lastTimeMs);
      const finalVelocity =
        event.timeMs > state.lastTimeMs && Math.abs(event.clientX - state.lastX) > 0
          ? state.velocityPxPerMs * 0.4 + ((event.clientX - state.lastX) / dt) * 0.6
          : state.velocityPxPerMs;

      const targetOpen = resolveDrawerReleaseTarget({
        progress: finalProgress,
        velocityPxPerMs: finalVelocity,
        startedOpen: state.dragStartedOpen,
      });

      return {
        ...state,
        phase: targetOpen ? 'opening' : 'closing',
        progress: finalProgress,
        targetOpen,
        velocityPxPerMs: finalVelocity,
        activePointerId: null,
        lastX: event.clientX,
        lastTimeMs: event.timeMs,
      };
    }

    case 'DRAG_CANCEL': {
      if (state.phase !== 'dragging') return state;
      if (event.pointerId !== undefined && state.activePointerId !== event.pointerId) {
        return state;
      }
      const targetOpen = resolveDrawerReleaseTarget({
        progress: state.progress,
        velocityPxPerMs: 0,
        startedOpen: state.dragStartedOpen,
      });
      return {
        ...state,
        phase: targetOpen ? 'opening' : 'closing',
        targetOpen,
        velocityPxPerMs: 0,
        activePointerId: null,
      };
    }

    case 'ANIMATION_COMPLETE': {
      if (event.targetOpen && state.phase === 'opening') {
        return {
          ...state,
          phase: 'open',
          progress: 1,
          targetOpen: true,
          velocityPxPerMs: 0,
          activePointerId: null,
        };
      }
      if (!event.targetOpen && state.phase === 'closing') {
        return {
          ...state,
          phase: 'closed',
          progress: 0,
          targetOpen: false,
          velocityPxPerMs: 0,
          activePointerId: null,
        };
      }
      return state;
    }

    case 'SYNC_EXTERNAL': {
      if (state.phase === 'dragging') return state;
      const liveProgress =
        event.currentProgress !== undefined ? clampProgress(event.currentProgress) : state.progress;
      if (event.isOpen) {
        if (state.phase === 'open' || state.phase === 'opening') return state;
        return {
          ...state,
          phase: 'opening',
          progress: liveProgress,
          targetOpen: true,
          velocityPxPerMs: 0,
        };
      }
      if (state.phase === 'closed' || state.phase === 'closing') return state;
      return {
        ...state,
        phase: 'closing',
        progress: liveProgress,
        targetOpen: false,
        velocityPxPerMs: 0,
      };
    }
  }
}
