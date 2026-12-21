import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockUseRef } = vi.hoisted(() => ({
  mockUseRef: vi.fn(),
}));

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useRef: mockUseRef,
  };
});

import {
  MOTION_DURATION,
  MOTION_EASING,
  MOTION_STAGGER,
  MOTION_TRANSLATE,
  PRESS_SCALE,
  buildBottomSheetKeyframes,
  buildToastSlideKeyframes,
  getFirstRenderStaggerDelayMs,
  resolveMotionConfig,
  sampleCriticallyDampedSpring,
  shouldSwipeDismiss,
} from './motion';
import {
  CELEBRATION_DURATION_MS,
  MAX_CELEBRATION_PARTICLES,
  createParticlePool,
  seedCelebrationBurst,
  triggerCompletionCelebration,
} from './completionParticles';
import { useFirstRenderStagger } from '../hooks/useFirstRenderStagger';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('motion system tokens & spring bounds', () => {
  it('exposes consistent light-animation timing and press scale tokens', () => {
    expect(PRESS_SCALE).toBe(0.97);
    expect(MOTION_DURATION.tabFade).toBe(140);
    expect(MOTION_DURATION.bookTab).toBe(160);
    expect(MOTION_DURATION.perfLite).toBe(150);
    expect(MOTION_DURATION.reducedFade).toBe(100);
    expect(MOTION_DURATION.celebration).toBe(600);
    expect(MOTION_TRANSLATE.bottomTabPx).toBe(6);
    expect(MOTION_TRANSLATE.bookTabPx).toBe(8);
    expect(MOTION_STAGGER.maxItems).toBe(12);
    expect(MOTION_STAGGER.stepMs).toBe(20);
    expect(MOTION_EASING.liteEaseOut).toBe('ease-out');
  });

  it('keeps critically damped springs strictly within [0, 1] even with extreme flick velocities', () => {
    for (const v of [-20, -2, -0.5, 0, 0.5, 2, 20]) {
      const openSamples = sampleCriticallyDampedSpring({
        from: 0,
        to: 1,
        velocityPerMs: v,
        durationMs: MOTION_DURATION.sheetOpen,
        steps: 32,
      });
      const closeSamples = sampleCriticallyDampedSpring({
        from: 1,
        to: 0,
        velocityPerMs: v,
        durationMs: MOTION_DURATION.sheetClose,
        steps: 32,
      });
      expect(openSamples[0]).toBe(0);
      expect(openSamples[openSamples.length - 1]).toBe(1);
      expect(closeSamples[0]).toBe(1);
      expect(closeSamples[closeSamples.length - 1]).toBe(0);
      for (const s of [...openSamples, ...closeSamples]) {
        expect(Number.isFinite(s)).toBe(true);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
      }
    }
  });

  it('bottom sheet keyframes never cross the bottom edge (translateY >= 0px)', () => {
    const samples = sampleCriticallyDampedSpring({
      from: 0,
      to: 1,
      velocityPerMs: 25,
      durationMs: MOTION_DURATION.sheetOpen,
      steps: 28,
    });
    const frames = buildBottomSheetKeyframes(samples, 420);
    expect(frames.length).toBe(samples.length);
    for (const frame of frames) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'transform']);
      const match = String(frame.transform).match(/translate3d\(0,\s*(-?[\d.]+)px,\s*0\)/);
      expect(match).toBeTruthy();
      expect(Number(match![1])).toBeGreaterThanOrEqual(0);
    }
    expect(frames[frames.length - 1].transform).toBe('translate3d(0, 0.00px, 0)');
  });

  it('toast keyframes animate only transform and opacity', () => {
    const samples = sampleCriticallyDampedSpring({ from: 0, to: 1, steps: 16 });
    const frames = buildToastSlideKeyframes(samples, 28);
    expect(frames.length).toBe(samples.length);
    for (const frame of frames) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity', 'transform']);
    }
  });

  it('swipe-to-dismiss triggers on high velocity or sufficient distance', () => {
    expect(shouldSwipeDismiss(12, 400, 0.6)).toBe(true);
    expect(shouldSwipeDismiss(160, 400, 0.05)).toBe(true);
    expect(shouldSwipeDismiss(40, 400, 0.1)).toBe(false);
    expect(shouldSwipeDismiss(0, 0, 0)).toBe(false);
  });
});

describe('reduced-motion & performance mode switches', () => {
  it('prefers-reduced-motion disables springs, stagger, and particles with 100 ms fades', () => {
    const cfg = resolveMotionConfig({ reducedMotion: true, perfLite: false });
    expect(cfg).toEqual({
      profile: 'reduced',
      useSprings: false,
      allowStagger: false,
      allowParticles: false,
      durationMs: 100,
      easing: 'ease-out',
    });
  });

  it('Performance Lite mode uses plain 150 ms ease-out with no stagger or particles', () => {
    const cfg = resolveMotionConfig({ reducedMotion: false, perfLite: true });
    expect(cfg).toEqual({
      profile: 'lite',
      useSprings: false,
      allowStagger: false,
      allowParticles: false,
      durationMs: 150,
      easing: 'ease-out',
    });
  });

  it('prefers-reduced-motion takes precedence when both reduced and lite are active', () => {
    const cfg = resolveMotionConfig({ reducedMotion: true, perfLite: true });
    expect(cfg.profile).toBe('reduced');
    expect(cfg.durationMs).toBe(100);
  });

  it('reads data-perf="lite" from documentElement when overrides are omitted', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal('document', {
      documentElement: {
        getAttribute: (name: string) => (name === 'data-perf' ? 'lite' : null),
      },
    });
    const cfg = resolveMotionConfig();
    expect(cfg.profile).toBe('lite');
    expect(cfg.allowStagger).toBe(false);
    expect(cfg.allowParticles).toBe(false);
    expect(cfg.durationMs).toBe(150);
  });
});

describe('first-render stagger limit & no re-render replay', () => {
  it('caps stagger at 12 items spaced 20 ms apart', () => {
    for (let i = 0; i < 12; i += 1) {
      expect(getFirstRenderStaggerDelayMs(i, true)).toBe(i * 20);
    }
    expect(getFirstRenderStaggerDelayMs(11, true)).toBe(220);
    expect(getFirstRenderStaggerDelayMs(12, true)).toBeNull();
    expect(getFirstRenderStaggerDelayMs(900, true)).toBeNull();
    expect(getFirstRenderStaggerDelayMs(-1, true)).toBeNull();
    expect(getFirstRenderStaggerDelayMs(0, false)).toBeNull();
  });

  it('applies stagger on first render only and never on subsequent re-renders', () => {
    const refCell: { current: { className: string; style?: Record<string, string> } | null } = {
      current: null,
    };
    mockUseRef.mockImplementation(() => refCell);

    const first = useFirstRenderStagger(3, { reducedMotion: false, perfLite: false });
    expect(first.className).toBe('m3-list-stagger-item');
    expect(first.style?.['--stagger-delay']).toBe('60ms');

    const second = useFirstRenderStagger(3, { reducedMotion: false, perfLite: false });
    expect(second.className).toBe('');
    expect(second.style).toBeUndefined();

    const third = useFirstRenderStagger(0, { reducedMotion: false, perfLite: false });
    expect(third.className).toBe('');
  });

  it('skips stagger on first render when reduced-motion or Performance Lite is enabled', () => {
    const reducedRef: { current: unknown } = { current: null };
    mockUseRef.mockImplementation(() => reducedRef);
    expect(useFirstRenderStagger(1, { reducedMotion: true }).className).toBe('');

    const liteRef: { current: unknown } = { current: null };
    mockUseRef.mockImplementation(() => liteRef);
    expect(useFirstRenderStagger(1, { perfLite: true }).className).toBe('');
  });
});

describe('pooled completion particles', () => {
  it('enforces max 20 pooled particles and 600 ms duration', () => {
    expect(MAX_CELEBRATION_PARTICLES).toBe(20);
    expect(CELEBRATION_DURATION_MS).toBe(600);

    const pool = createParticlePool(100);
    expect(pool.length).toBe(20);

    const activeCount = seedCelebrationBurst(pool, 180, 320, 50);
    expect(activeCount).toBe(20);
    expect(pool.filter((p) => p.active).length).toBe(20);
  });

  it('skips celebration burst under reduced-motion and Performance Lite', () => {
    expect(triggerCompletionCelebration({ reducedMotion: true })).toBe(false);
    expect(triggerCompletionCelebration({ perfLite: true })).toBe(false);
  });
});

describe('CSS motion contract & 900-book animation budget', () => {
  it('defines press scale 0.97, 100 ms reduced fade, 150 ms lite ease-out, collapse grid, star pop, and tab translates', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('scale(0.97)');
    expect(css).toContain('--motion-duration-reduced-fade: 100ms');
    expect(css).toContain('--motion-duration-perf-lite: 150ms');
    expect(css).toContain('grid-template-rows: 0fr');
    expect(css).toContain('grid-template-rows: 1fr');
    expect(css).toContain('@keyframes m3TabEnter');
    expect(css).toContain('translate3d(0, 6px, 0)');
    expect(css).toContain('translate3d(8px, 0, 0)');
    expect(css).toContain('@keyframes m3StarPop');
    expect(css).toContain('@keyframes m3ReducedFade');
    expect(css).toContain('150ms ease-out');
    expect(css).toMatch(/(--motion-duration-reduced-fade,\s*100ms\)\s*ease-out|100ms ease-out)/);
  });

  it('stays well under the 50 ms long-task budget for a seeded 900-book library', () => {
    const seededBooks = Array.from({ length: 900 }, (_, i) => ({
      id: `bk_${i}`,
      title: `Seeded Book ${i}`,
      progress: i % 100,
    }));

    const t0 = performance.now();
    let staggeredCount = 0;
    for (let i = 0; i < seededBooks.length; i += 1) {
      const delay = getFirstRenderStaggerDelayMs(i, true);
      if (delay !== null) staggeredCount += 1;
    }
    expect(staggeredCount).toBe(12);

    const sheetSamples = sampleCriticallyDampedSpring({
      from: 0,
      to: 1,
      durationMs: MOTION_DURATION.sheetOpen,
      steps: 24,
    });
    buildBottomSheetKeyframes(sheetSamples, 460);
    buildToastSlideKeyframes(sheetSamples, 28);
    const pool = createParticlePool(20);
    seedCelebrationBurst(pool, 180, 320, 20);

    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(50);
  });
});
