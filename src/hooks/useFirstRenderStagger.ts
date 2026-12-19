import { useRef } from 'react';
import { getFirstRenderStaggerDelayMs, resolveMotionConfig } from '../utils/motion';

/**
 * Computes a one-time first-render stagger animation style/class for list items.
 * - Max 12 items, 20 ms apart (strictly enforced by `getFirstRenderStaggerDelayMs`).
 * - NEVER re-animates on subsequent re-renders of the same mounted component.
 * - Disabled automatically under `prefers-reduced-motion: reduce` and Performance Lite.
 */
export function useFirstRenderStagger(
  index: number,
  options?: { reducedMotion?: boolean; perfLite?: boolean }
): { className: string; style?: Record<string, string> } {
  const initialRef = useRef<{ className: string; style?: Record<string, string> } | null>(null);

  if (initialRef.current === null) {
    const cfg = resolveMotionConfig(options);
    const delayMs = getFirstRenderStaggerDelayMs(index, cfg.allowStagger);
    if (delayMs === null) {
      initialRef.current = { className: '' };
    } else {
      initialRef.current = {
        className: 'm3-list-stagger-item',
        style: { '--stagger-delay': `${delayMs}ms` },
      };
    }
    return initialRef.current;
  }

  // Subsequent re-renders never trigger stagger animation again
  return { className: '' };
}
