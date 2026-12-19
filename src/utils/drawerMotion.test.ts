import { describe, expect, it } from 'vitest';
import {
  DRAWER_DISTANCE_THRESHOLD,
  DRAWER_FLICK_VELOCITY_PX_PER_MS,
  createInitialDrawerState,
  drawerTransition,
  resolveDrawerReleaseTarget,
} from './drawerStateMachine';
import {
  MOTION_DURATION,
  buildDrawerBackdropKeyframes,
  buildDrawerPanelKeyframes,
  buildReducedMotionFadeKeyframes,
  evaluateCriticallyDampedSpring,
  resolvePanelSettleDurationMs,
  sampleCriticallyDampedSpring,
} from './motion';

describe('drawerStateMachine', () => {
  it('follows closed -> opening -> open -> closing -> closed via button events', () => {
    let s = createInitialDrawerState(false);
    expect(s.phase).toBe('closed');
    expect(s.progress).toBe(0);

    s = drawerTransition(s, { type: 'BUTTON_OPEN' });
    expect(s.phase).toBe('opening');
    expect(s.targetOpen).toBe(true);

    s = drawerTransition(s, { type: 'ANIMATION_COMPLETE', targetOpen: true });
    expect(s.phase).toBe('open');
    expect(s.progress).toBe(1);

    s = drawerTransition(s, { type: 'BUTTON_CLOSE' });
    expect(s.phase).toBe('closing');
    expect(s.targetOpen).toBe(false);

    s = drawerTransition(s, { type: 'ANIMATION_COMPLETE', targetOpen: false });
    expect(s.phase).toBe('closed');
    expect(s.progress).toBe(0);
  });

  it('tracks drag 1:1 clamped to [0, 1] and ignores unrelated pointer IDs', () => {
    let s = createInitialDrawerState(false);
    s = drawerTransition(s, { type: 'DRAG_START', pointerId: 7, clientX: 0, timeMs: 0 });
    expect(s.phase).toBe('dragging');

    // Wrong pointer ignored
    const ignored = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 99,
      clientX: 150,
      timeMs: 16,
      panelWidthPx: 300,
    });
    expect(ignored.progress).toBe(0);

    // 1:1 move halfway
    s = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 7,
      clientX: 150,
      timeMs: 100,
      panelWidthPx: 300,
    });
    expect(s.progress).toBeCloseTo(0.5, 4);

    // Over-drag past open edge clamps at 1
    s = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 7,
      clientX: 500,
      timeMs: 200,
      panelWidthPx: 300,
    });
    expect(s.progress).toBe(1);

    // Over-drag past closed edge clamps at 0
    s = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 7,
      clientX: -120,
      timeMs: 300,
      panelWidthPx: 300,
    });
    expect(s.progress).toBe(0);
  });

  it('resolves release by velocity (> 0.5 px/ms) or distance (> 40%)', () => {
    // Distance threshold from closed
    expect(
      resolveDrawerReleaseTarget({
        progress: DRAWER_DISTANCE_THRESHOLD - 0.01,
        velocityPxPerMs: 0,
        startedOpen: false,
      })
    ).toBe(false);
    expect(
      resolveDrawerReleaseTarget({
        progress: DRAWER_DISTANCE_THRESHOLD + 0.01,
        velocityPxPerMs: 0,
        startedOpen: false,
      })
    ).toBe(true);

    // Distance threshold from open (> 40% dragged closed => progress < 0.6 closes)
    expect(
      resolveDrawerReleaseTarget({
        progress: 0.61,
        velocityPxPerMs: 0,
        startedOpen: true,
      })
    ).toBe(true);
    expect(
      resolveDrawerReleaseTarget({
        progress: 0.59,
        velocityPxPerMs: 0,
        startedOpen: true,
      })
    ).toBe(false);

    // Flick overrides short distance
    expect(
      resolveDrawerReleaseTarget({
        progress: 0.1,
        velocityPxPerMs: DRAWER_FLICK_VELOCITY_PX_PER_MS + 0.1,
        startedOpen: false,
      })
    ).toBe(true);
    expect(
      resolveDrawerReleaseTarget({
        progress: 0.92,
        velocityPxPerMs: -(DRAWER_FLICK_VELOCITY_PX_PER_MS + 0.1),
        startedOpen: true,
      })
    ).toBe(false);
  });

  it('opens on fast rightward flick and closes on fast leftward flick', () => {
    let s = createInitialDrawerState(false);
    s = drawerTransition(s, { type: 'DRAG_START', pointerId: 1, clientX: 0, timeMs: 0 });
    s = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 1,
      clientX: 40,
      timeMs: 40,
      panelWidthPx: 300,
    });
    s = drawerTransition(s, {
      type: 'DRAG_END',
      pointerId: 1,
      clientX: 60,
      timeMs: 60,
      panelWidthPx: 300,
    });
    expect(s.phase).toBe('opening');
    expect(s.targetOpen).toBe(true);

    s = createInitialDrawerState(true);
    s = drawerTransition(s, { type: 'DRAG_START', pointerId: 2, clientX: 280, timeMs: 0 });
    s = drawerTransition(s, {
      type: 'DRAG_MOVE',
      pointerId: 2,
      clientX: 240,
      timeMs: 40,
      panelWidthPx: 300,
    });
    s = drawerTransition(s, {
      type: 'DRAG_END',
      pointerId: 2,
      clientX: 220,
      timeMs: 60,
      panelWidthPx: 300,
    });
    expect(s.phase).toBe('closing');
    expect(s.targetOpen).toBe(false);
  });

  it('supports smooth mid-animation interrupt and reverse without resetting progress', () => {
    let s = createInitialDrawerState(false);
    s = drawerTransition(s, { type: 'BUTTON_OPEN' });

    // User grabs panel mid-open at 42% progress
    s = drawerTransition(s, {
      type: 'DRAG_START',
      pointerId: 3,
      clientX: 126,
      timeMs: 100,
      currentProgress: 0.42,
    });
    expect(s.phase).toBe('dragging');
    expect(s.progress).toBeCloseTo(0.42, 4);

    // Drag cancels at 0.42 (1 - 0.42 = 0.58 > 0.40 from open) — settles closed from 0.42
    s = drawerTransition(s, { type: 'DRAG_CANCEL', pointerId: 3 });
    expect(s.phase).toBe('closing');
    expect(s.progress).toBeCloseTo(0.42, 4);

    // Button toggle reverses mid-animation from current progress (0.42) to opening
    s = drawerTransition(s, { type: 'BUTTON_TOGGLE' });
    expect(s.phase).toBe('opening');
    expect(s.targetOpen).toBe(true);
    expect(s.progress).toBeCloseTo(0.42, 4);

    // Button close mid-open reverses back to closing from 0.42
    s = drawerTransition(s, { type: 'BUTTON_CLOSE' });
    expect(s.phase).toBe('closing');
    expect(s.targetOpen).toBe(false);
    expect(s.progress).toBeCloseTo(0.42, 4);
  });
});

describe('motion critically damped spring', () => {
  it('never overshoots [0, 1] or travel bounds across extreme flick velocities', () => {
    const cases: Array<{ from: number; to: number; velocityPerMs: number }> = [
      { from: 0, to: 1, velocityPerMs: 0 },
      { from: 1, to: 0, velocityPerMs: 0 },
      { from: 0, to: 1, velocityPerMs: 0.01 },
      { from: 0, to: 1, velocityPerMs: 10 },
      { from: 1, to: 0, velocityPerMs: -10 },
      { from: 0.35, to: 1, velocityPerMs: -5 },
      { from: 0.72, to: 0, velocityPerMs: 5 },
    ];

    for (const c of cases) {
      const samples = sampleCriticallyDampedSpring({
        from: c.from,
        to: c.to,
        velocityPerMs: c.velocityPerMs,
        steps: 64,
      });
      const lo = Math.min(c.from, c.to);
      const hi = Math.max(c.from, c.to);

      expect(samples[0]).toBeCloseTo(c.from, 6);
      expect(samples[samples.length - 1]).toBeCloseTo(c.to, 6);
      for (const val of samples) {
        expect(val).toBeGreaterThanOrEqual(0);
        expect(val).toBeLessThanOrEqual(1);
        expect(val).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(val).toBeLessThanOrEqual(hi + 1e-9);
      }
    }
  });

  it('clamps settle durations into 220-300 ms and exposes transform/opacity-only keyframes', () => {
    expect(resolvePanelSettleDurationMs(true, 1)).toBeGreaterThanOrEqual(220);
    expect(resolvePanelSettleDurationMs(true, 1)).toBeLessThanOrEqual(300);
    expect(resolvePanelSettleDurationMs(false, 1)).toBeGreaterThanOrEqual(220);
    expect(resolvePanelSettleDurationMs(false, 1)).toBeLessThanOrEqual(300);
    expect(resolvePanelSettleDurationMs(true, 0.1)).toBeGreaterThanOrEqual(220);

    const samples = sampleCriticallyDampedSpring({ from: 0, to: 1, steps: 8 });
    const panelFrames = buildDrawerPanelKeyframes(samples, 300);
    expect(panelFrames[0].transform).toBe('translate3d(-300.00px, 0, 0)');
    expect(panelFrames[panelFrames.length - 1].transform).toBe('translate3d(0.00px, 0, 0)');
    for (const frame of panelFrames) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'transform']);
    }

    const backdropFrames = buildDrawerBackdropKeyframes(samples, 0.55);
    expect(backdropFrames[0].opacity).toBe(0);
    expect(backdropFrames[backdropFrames.length - 1].opacity).toBe(0.55);
    for (const frame of backdropFrames) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity']);
    }

    const reducedFrames = buildReducedMotionFadeKeyframes(0, 1);
    expect(reducedFrames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(MOTION_DURATION.reducedFade).toBe(100);
  });

  it('evaluates midpoint cleanly without NaN and stays well under the 50 ms long-task budget', () => {
    expect(evaluateCriticallyDampedSpring(0.5, 0, 1)).toBeGreaterThan(0.5);
    expect(evaluateCriticallyDampedSpring(0.5, 0, 1)).toBeLessThan(1);

    const t0 = performance.now();
    for (let i = 0; i < 100; i += 1) {
      let s = createInitialDrawerState(false);
      s = drawerTransition(s, { type: 'BUTTON_OPEN' });
      const samples = sampleCriticallyDampedSpring({ from: s.progress, to: 1, steps: 24 });
      buildDrawerPanelKeyframes(samples, 300);
      buildDrawerBackdropKeyframes(samples, 0.55);
      s = drawerTransition(s, { type: 'ANIMATION_COMPLETE', targetOpen: true });
      s = drawerTransition(s, { type: 'BUTTON_CLOSE' });
      s = drawerTransition(s, { type: 'ANIMATION_COMPLETE', targetOpen: false });
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(50);
  });
});

describe('drawer wide open zone & stacked deck haptics', () => {
  it('allows opening the drawer comfortably away from the phone system Back edge', async () => {
    const { getDrawerOpenSwipeMaxX } = await import('../components/Drawer');
    expect(getDrawerOpenSwipeMaxX(360)).toBe(220);
    expect(getDrawerOpenSwipeMaxX(412)).toBe(247);
    expect(getDrawerOpenSwipeMaxX(1024)).toBe(420);
    expect(getDrawerOpenSwipeMaxX(0)).toBe(220);
  });

  it('triggers navigator.vibrate safely for stacked card haptic feedback', async () => {
    const { vi } = await import('vitest');
    const { getHapticDurationMs, triggerHaptic } = await import('./haptics');

    expect(getHapticDurationMs('tick')).toBe(10);
    expect(getHapticDurationMs('light')).toBe(12);
    expect(getHapticDurationMs('medium')).toBe(22);

    const vibrateMock = vi.fn().mockReturnValue(true);
    vi.stubGlobal('navigator', { vibrate: vibrateMock });
    expect(triggerHaptic('tick')).toBe(true);
    expect(vibrateMock).toHaveBeenCalledWith(10);

    vi.stubGlobal('navigator', {});
    expect(triggerHaptic('tick')).toBe(false);
    vi.unstubAllGlobals();
  });

  it('resolves horizontal thumb swipe direction on stacked decks accurately', async () => {
    const { resolveDeckSwipeDirection } = await import('./haptics');

    // Single card never swaps
    expect(resolveDeckSwipeDirection({ dx: -80, velocityPxPerMs: -1, count: 1 })).toBe(0);
    // Swipe left -> next (+1), swipe right -> prev (-1)
    expect(resolveDeckSwipeDirection({ dx: -32, velocityPxPerMs: 0, count: 3 })).toBe(1);
    expect(resolveDeckSwipeDirection({ dx: 32, velocityPxPerMs: 0, count: 3 })).toBe(-1);
    // Fast flick overrides short drag
    expect(resolveDeckSwipeDirection({ dx: -10, velocityPxPerMs: -0.5, count: 3 })).toBe(1);
    expect(resolveDeckSwipeDirection({ dx: 10, velocityPxPerMs: 0.5, count: 3 })).toBe(-1);
    // Short slow drag snaps back
    expect(resolveDeckSwipeDirection({ dx: -12, velocityPxPerMs: -0.1, count: 3 })).toBe(0);
  });
});

