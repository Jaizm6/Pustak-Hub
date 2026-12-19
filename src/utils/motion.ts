/**
 * Shared Motion System for Pustak Hub (Web Animations API, zero dependencies).
 *
 * Rules:
 * - Animate only compositor properties: `transform` and `opacity`.
 * - Overshoot easing (`floatingSpring`) is ONLY for floating elements
 *   (buttons, chips, cards) — NEVER for edge-anchored panels or sheets.
 * - Edge-anchored panels settle with a critically damped spring clamped to
 *   strict [0, 1] bounds so they never detach from the viewport edge.
 */

export const MOTION_DURATION = {
  micro: 140,
  press: 160,
  panelOpen: 260,
  panelClose: 230,
  panelMin: 220,
  panelMax: 300,
  reducedFade: 120,
} as const;

export const MOTION_EASING = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  decelerate: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  accelerate: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  /** Floating elements ONLY (buttons, chips, cards). Never edge-anchored panels. */
  floatingSpring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export interface CriticallyDampedSpringParams {
  /** Starting normalized progress (0..1). */
  from: number;
  /** Target normalized progress (0..1). */
  to: number;
  /** Optional starting velocity in progress units per ms. */
  velocityPerMs?: number;
  /** Settle duration in ms (clamped to [220, 300] by default). */
  durationMs?: number;
  /** Number of keyframes to sample (default 24). */
  steps?: number;
  /** Absolute lower/upper clamp bounds (default [0, 1]). */
  minBound?: number;
  maxBound?: number;
}

/**
 * Computes a single sample of an analytic critically damped spring (zeta = 1),
 * strictly clamped to both the travel interval [min(from,to), max(from,to)]
 * and [minBound, maxBound] so no overshoot can ever occur.
 */
export function evaluateCriticallyDampedSpring(
  tNorm: number,
  from: number,
  to: number,
  velocityPerMs = 0,
  durationMs: number = MOTION_DURATION.panelOpen,
  minBound = 0,
  maxBound = 1
): number {
  const safeFrom = Math.max(minBound, Math.min(maxBound, from));
  const safeTo = Math.max(minBound, Math.min(maxBound, to));
  if (tNorm <= 0) return safeFrom;
  if (tNorm >= 1) return safeTo;

  const displacement = safeFrom - safeTo;
  if (Math.abs(displacement) < 1e-6) return safeTo;

  // Choose omega0 so the critically damped curve reaches ~99.5% of target at tNorm = 1
  const omega0 = 7.4;
  // Convert velocity (progress/ms) into dimensionless unit-time velocity
  const v0Unit = velocityPerMs * Math.max(1, durationMs);
  // Clamp v0 contribution so even an extreme flick cannot flip or overshoot the bound
  const maxAllowedV0 = Math.abs(displacement) * omega0;
  const clampedV0 = Math.max(-maxAllowedV0, Math.min(maxAllowedV0, v0Unit));

  const exp = Math.exp(-omega0 * tNorm);
  const raw = safeTo + (displacement + (omega0 * displacement + clampedV0) * tNorm) * exp;

  const lo = Math.max(minBound, Math.min(safeFrom, safeTo));
  const hi = Math.min(maxBound, Math.max(safeFrom, safeTo));
  return Math.max(lo, Math.min(hi, raw));
}

export function resolvePanelSettleDurationMs(targetOpen: boolean, distanceRatio = 1): number {
  const base = targetOpen ? MOTION_DURATION.panelOpen : MOTION_DURATION.panelClose;
  const clampedRatio = Math.max(0.15, Math.min(1, distanceRatio));
  const scaled = Math.round(MOTION_DURATION.panelMin + (base - MOTION_DURATION.panelMin) * clampedRatio);
  return Math.max(MOTION_DURATION.panelMin, Math.min(MOTION_DURATION.panelMax, scaled));
}

export function sampleCriticallyDampedSpring({
  from,
  to,
  velocityPerMs = 0,
  durationMs,
  steps = 24,
  minBound = 0,
  maxBound = 1,
}: CriticallyDampedSpringParams): number[] {
  const dist = Math.abs(to - from);
  const resolvedDuration = durationMs ?? resolvePanelSettleDurationMs(to >= from, dist);
  const count = Math.max(2, Math.trunc(steps));
  const samples: number[] = [];

  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    samples.push(
      evaluateCriticallyDampedSpring(t, from, to, velocityPerMs, resolvedDuration, minBound, maxBound)
    );
  }
  return samples;
}

export function buildDrawerPanelKeyframes(
  samples: number[],
  panelWidthPx: number
): Keyframe[] {
  const width = Math.max(1, panelWidthPx);
  return samples.map((progress, idx) => {
    const offset = samples.length > 1 ? idx / (samples.length - 1) : 1;
    const tx = (progress - 1) * width;
    return {
      offset,
      transform: `translate3d(${tx.toFixed(2)}px, 0, 0)`,
    };
  });
}

export function buildDrawerBackdropKeyframes(
  samples: number[],
  maxOpacity = 0.55
): Keyframe[] {
  return samples.map((progress, idx) => {
    const offset = samples.length > 1 ? idx / (samples.length - 1) : 1;
    return {
      offset,
      opacity: Number((Math.max(0, Math.min(1, progress)) * maxOpacity).toFixed(4)),
    };
  });
}

export function buildReducedMotionFadeKeyframes(fromOpacity: number, toOpacity: number): Keyframe[] {
  const clampedFrom = Math.max(0, Math.min(1, fromOpacity));
  const clampedTo = Math.max(0, Math.min(1, toOpacity));
  return [{ opacity: clampedFrom }, { opacity: clampedTo }];
}
