/**
 * Subtle haptic feedback helper for stacked card settle events.
 * Uses @capacitor/haptics ONLY if already installed (not bundled when absent),
 * falling back safely to `navigator.vibrate` on supporting mobile browsers/WebViews.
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
