/**
 * Lightweight haptic feedback helper for touch interactions (e.g. stacked card deck swaps).
 * Uses `navigator.vibrate` safely inside user-gesture handlers with zero extra dependencies.
 */

export type HapticPreset = 'tick' | 'light' | 'medium';

const HAPTIC_PATTERNS: Record<HapticPreset, number> = {
  tick: 10,
  light: 12,
  medium: 22,
};

export function getHapticDurationMs(preset: HapticPreset = 'tick'): number {
  return HAPTIC_PATTERNS[preset];
}

export function triggerHaptic(preset: HapticPreset = 'tick'): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(getHapticDurationMs(preset)));
  } catch {
    return false;
  }
}

export const DECK_SWIPE_DISTANCE_PX = 28;
export const DECK_SWIPE_VELOCITY_PX_PER_MS = 0.35;

/**
 * Resolves whether a horizontal thumb swipe on a stacked card deck should advance (+1),
 * go back (-1), or snap back (0).
 * - Swiping left (negative dx) advances to the next card (+1).
 * - Swiping right (positive dx) returns to the previous card (-1).
 */
export function resolveDeckSwipeDirection(params: {
  dx: number;
  velocityPxPerMs: number;
  count: number;
}): -1 | 0 | 1 {
  if (params.count <= 1) return 0;
  const { dx, velocityPxPerMs } = params;
  if (velocityPxPerMs <= -DECK_SWIPE_VELOCITY_PX_PER_MS || dx <= -DECK_SWIPE_DISTANCE_PX) {
    return 1;
  }
  if (velocityPxPerMs >= DECK_SWIPE_VELOCITY_PX_PER_MS || dx >= DECK_SWIPE_DISTANCE_PX) {
    return -1;
  }
  return 0;
}
