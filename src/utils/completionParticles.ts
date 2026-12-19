/**
 * Lightweight pooled-canvas completion celebration.
 * - Max 20 particles
 * - 600 ms total duration
 * - Zero DOM allocations per particle; reuses one pooled particle array and one canvas
 * - Disabled automatically under `prefers-reduced-motion: reduce` and Performance mode (`lite`)
 */
import { MOTION_DURATION, resolveMotionConfig } from './motion';

export const MAX_CELEBRATION_PARTICLES = 20;
export const CELEBRATION_DURATION_MS = MOTION_DURATION.celebration;

const PALETTE = ['#E8A63E', '#58B884', '#6EA3EE', '#F07A74', '#F6BE5E'] as const;

export interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  vRot: number;
  color: string;
  alpha: number;
}

export function createParticlePool(capacity = MAX_CELEBRATION_PARTICLES): PooledParticle[] {
  const safeCap = Math.max(0, Math.min(MAX_CELEBRATION_PARTICLES, Math.trunc(capacity)));
  return Array.from({ length: safeCap }, (_, idx) => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 4 + (idx % 3),
    rotation: 0,
    vRot: 0,
    color: PALETTE[idx % PALETTE.length],
    alpha: 0,
  }));
}

export function seedCelebrationBurst(
  pool: PooledParticle[],
  originX: number,
  originY: number,
  count = MAX_CELEBRATION_PARTICLES
): number {
  const limit = Math.min(pool.length, MAX_CELEBRATION_PARTICLES, Math.max(0, Math.trunc(count)));
  for (let i = 0; i < pool.length; i += 1) {
    const p = pool[i];
    if (i >= limit) {
      p.active = false;
      p.alpha = 0;
      continue;
    }
    const angle = (-Math.PI * 0.85) + (i / Math.max(1, limit - 1)) * (Math.PI * 0.7);
    const speed = 135 + ((i * 53) % 110);
    p.active = true;
    p.x = originX;
    p.y = originY;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed - 40;
    p.rotation = (i * 0.7) % (Math.PI * 2);
    p.vRot = ((i % 2 === 0 ? 1 : -1) * (4 + (i % 4)));
    p.color = PALETTE[i % PALETTE.length];
    p.alpha = 1;
  }
  return limit;
}

let sharedCanvas: HTMLCanvasElement | null = null;
let sharedPool: PooledParticle[] | null = null;
let activeRafId: number | null = null;

function ensureSharedCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (sharedCanvas && sharedCanvas.isConnected) return sharedCanvas;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-completion-canvas', 'true');
  canvas.style.position = 'fixed';
  canvas.style.inset = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '250';
  document.body.appendChild(canvas);
  sharedCanvas = canvas;
  return canvas;
}

/**
 * Fires a lightweight 600 ms pooled-canvas particle burst when a book is completed.
 * Returns `false` if skipped (reduced motion, Performance Lite, or unsupported env).
 */
export function triggerCompletionCelebration(opts?: {
  originX?: number;
  originY?: number;
  reducedMotion?: boolean;
  perfLite?: boolean;
}): boolean {
  const cfg = resolveMotionConfig({
    reducedMotion: opts?.reducedMotion,
    perfLite: opts?.perfLite,
  });
  if (!cfg.allowParticles) return false;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  const canvas = ensureSharedCanvas();
  if (!canvas) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  if (canvas.width !== Math.round(vw * dpr) || canvas.height !== Math.round(vh * dpr)) {
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
  }

  if (!sharedPool) {
    sharedPool = createParticlePool(MAX_CELEBRATION_PARTICLES);
  }

  const ox = opts?.originX ?? vw * 0.5;
  const oy = opts?.originY ?? vh * 0.45;
  seedCelebrationBurst(sharedPool, ox, oy, MAX_CELEBRATION_PARTICLES);

  if (activeRafId !== null) {
    window.cancelAnimationFrame(activeRafId);
    activeRafId = null;
  }

  const start = performance.now();
  let prev = start;

  const tick = (now: number) => {
    const elapsed = now - start;
    const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
    prev = now;
    const t = Math.min(1, elapsed / CELEBRATION_DURATION_MS);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const pool = sharedPool!;
    for (let i = 0; i < pool.length; i += 1) {
      const p = pool[i];
      if (!p.active) continue;
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
      p.alpha = Math.max(0, 1 - t * t);

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
      ctx.restore();
    }

    if (elapsed < CELEBRATION_DURATION_MS) {
      activeRafId = window.requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, vw, vh);
      activeRafId = null;
      for (let i = 0; i < pool.length; i += 1) {
        pool[i].active = false;
      }
    }
  };

  activeRafId = window.requestAnimationFrame(tick);
  return true;
}
