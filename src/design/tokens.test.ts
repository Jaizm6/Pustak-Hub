import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CONTENT_MAX_WIDTH_PX,
  DEFAULT_DENSITY_MODE,
  DENSITY_STORAGE_KEY,
  DENSITY_TOKENS,
  SMALL_PHONE_WIDTH_PX,
  SPACING_PX,
  TOUCH_TARGET_MIN_PX,
  TWO_PANE_BREAKPOINT_PX,
  TYPE_SCALE_PX,
  WCAG_CORE_THEMES,
  WIDE_RAIL_BREAKPOINT_PX,
  applyDensityAttribute,
  contrastRatio,
  loadDensityMode,
  normalizeDensityMode,
  saveDensityMode,
} from './tokens';
import { getDensityBookGridLayout } from '../components/VirtualizedCollection';

const readRepoFile = (relPath: string): string =>
  readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Design tokens & density scale', () => {
  it('defines exact spacing, type scale, content max width, and 44px touch target', () => {
    expect(Object.values(SPACING_PX)).toEqual([2, 4, 6, 8, 12, 16, 20, 24]);
    expect(Object.values(TYPE_SCALE_PX)).toEqual([11, 12, 13, 14, 16, 20, 24]);
    expect(CONTENT_MAX_WIDTH_PX).toBe(1280);
    expect(TOUCH_TARGET_MIN_PX).toBe(44);
    expect(WIDE_RAIL_BREAKPOINT_PX).toBe(1024);
    expect(TWO_PANE_BREAKPOINT_PX).toBe(1100);
    expect(SMALL_PHONE_WIDTH_PX).toBe(360);
  });

  it('defaults to compact density and cuts vertical padding/gaps by ~20-25% vs comfortable', () => {
    expect(DEFAULT_DENSITY_MODE).toBe('compact');
    const c = DENSITY_TOKENS.compact;
    const f = DENSITY_TOKENS.comfortable;

    // Every card keeps padding <= 16px
    expect(c.cardPad).toBeLessThanOrEqual(16);
    expect(f.cardPad).toBeLessThanOrEqual(16);

    // Compact reduces vertical metrics meaningfully (~20-33% tighter)
    const verticalChecks: Array<[number, number, string]> = [
      [c.rowPadY, f.rowPadY, 'rowPadY'],
      [c.rowGap, f.rowGap, 'rowGap'],
      [c.pagePadY, f.pagePadY, 'pagePadY'],
      [c.gridGapY, f.gridGapY, 'gridGapY'],
      [c.sectionGap, f.sectionGap, 'sectionGap'],
      [c.listRowEstimate, f.listRowEstimate, 'listRowEstimate'],
    ];
    for (const [compactVal, comfyVal] of verticalChecks) {
      expect(compactVal).toBeLessThan(comfyVal);
      const reduction = (comfyVal - compactVal) / comfyVal;
      expect(reduction).toBeGreaterThanOrEqual(0.2);
      expect(reduction).toBeLessThanOrEqual(0.4);
    }

    // Header height shrinks ~14%
    expect(c.headerHeight).toBeLessThan(f.headerHeight);
    expect(c.gridRowEstimate).toBeLessThan(f.gridRowEstimate);

    // Shows at least 20% more list rows per vertical screen height (e.g. 640px)
    const compactRowsPerScreen = 640 / (c.listRowEstimate + c.rowGap);
    const comfyRowsPerScreen = 640 / (f.listRowEstimate + f.rowGap);
    expect(compactRowsPerScreen / comfyRowsPerScreen).toBeGreaterThanOrEqual(1.25);
  });

  it('computes denser poster grids in compact mode across small phone (360px), landscape, and desktop', () => {
    for (const width of [360, 640, 844, 1024, 1280]) {
      const compact = getDensityBookGridLayout(width, 'compact');
      const comfy = getDensityBookGridLayout(width, 'comfortable');
      expect(compact.columns).toBeGreaterThanOrEqual(comfy.columns);
      expect(compact.gapY).toBeLessThan(comfy.gapY);
      expect(compact.gapX).toBeLessThan(comfy.gapX);
    }
  });

  describe('density switching & persistence', () => {
    const store = new Map<string, string>();
    const attrs = new Map<string, string>();

    beforeEach(() => {
      store.clear();
      attrs.clear();
      vi.stubGlobal('window', {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
      });
      vi.stubGlobal('document', {
        documentElement: {
          setAttribute: (k: string, v: string) => {
            attrs.set(k, v);
          },
          getAttribute: (k: string) => attrs.get(k) ?? null,
          removeAttribute: (k: string) => {
            attrs.delete(k);
          },
        },
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('normalizes invalid values to compact and persists switches', () => {
      expect(normalizeDensityMode(undefined)).toBe('compact');
      expect(normalizeDensityMode('dense')).toBe('compact');
      expect(normalizeDensityMode('comfortable')).toBe('comfortable');

      expect(loadDensityMode()).toBe('compact');
      saveDensityMode('comfortable');
      expect(loadDensityMode()).toBe('comfortable');
      applyDensityAttribute('comfortable');
      expect(document.documentElement.getAttribute('data-density')).toBe('comfortable');

      saveDensityMode('compact');
      applyDensityAttribute('compact');
      expect(loadDensityMode()).toBe('compact');
      expect(document.documentElement.getAttribute('data-density')).toBe('compact');
    });
  });

  it('keeps 44x44 minimum hit areas in BOTH compact and comfortable densities', () => {
    expect(DENSITY_TOKENS.compact.touchTargetMin).toBeGreaterThanOrEqual(44);
    expect(DENSITY_TOKENS.comfortable.touchTargetMin).toBeGreaterThanOrEqual(44);

    const topbarSrc = readRepoFile('src/components/Topbar.tsx');
    expect(topbarSrc).toContain('min-w-[44px] min-h-[44px]');

    const listRowSrc = readRepoFile('src/components/BookCardList.tsx');
    expect(listRowSrc).toContain('min-h-[44px]');
    expect(listRowSrc).toContain('min-w-[44px]');

    const settingsSrc = readRepoFile('src/components/SettingsModal.tsx');
    expect(settingsSrc).toContain('data-density-option');
    expect(settingsSrc).toContain('min-h-[44px]');

    const sidebarSrc = readRepoFile('src/components/Sidebar.tsx');
    expect(sidebarSrc).toContain('min-h-[48px] min-w-[48px]');

    const detailSrc = readRepoFile('src/components/BookDetailPage.tsx');
    expect(detailSrc).toContain('min-w-[44px] min-h-[44px]');

    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).toContain('data-status-view-row="true"');
    expect(appSrc).toContain('min-h-[44px]');
  });
});

describe('WCAG AA contrast verification (>= 4.5:1)', () => {
  const themeNames = Object.keys(WCAG_CORE_THEMES) as Array<keyof typeof WCAG_CORE_THEMES>;
  const surfaceKeys = ['bg', 'surface', 'surface2', 'surface3'] as const;
  const textKeys = ['text', 'text2', 'text3', 'amber', 'sage', 'red', 'blue'] as const;

  for (const name of themeNames) {
    it(`${name} theme meets >= 4.5:1 across all text/accent and surface pairs`, () => {
      const palette = WCAG_CORE_THEMES[name];
      for (const fgKey of textKeys) {
        for (const bgKey of surfaceKeys) {
          const ratio = contrastRatio(palette[fgKey], palette[bgKey]);
          expect(
            ratio,
            `${name}: ${fgKey} (${palette[fgKey]}) on ${bgKey} (${palette[bgKey]}) = ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
      // Button/chip label contrast on amber fill
      const onAmber = contrastRatio(palette.amberContrast, palette.amber);
      expect(
        onAmber,
        `${name}: amberContrast (${palette.amberContrast}) on amber (${palette.amber}) = ${onAmber.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('keeps CSS theme tokens in src/index.css synchronized with WCAG_CORE_THEMES', () => {
    const css = readRepoFile('src/index.css');
    for (const [name, palette] of Object.entries(WCAG_CORE_THEMES)) {
      const blockRe =
        name === 'dark'
          ? /:root,\s*\[data-theme="dark"\]\s*\{([\s\S]*?)\}/
          : new RegExp(`\\[data-theme="${name}"\\]\\s*\\{([\\s\\S]*?)\\}`);
      const match = css.match(blockRe);
      expect(match, `Missing CSS block for ${name}`).not.toBeNull();
      const body = match![1];
      expect(body.toLowerCase()).toContain(`--text: ${palette.text.toLowerCase()}`);
      expect(body.toLowerCase()).toContain(`--text2: ${palette.text2.toLowerCase()}`);
      expect(body.toLowerCase()).toContain(`--text3: ${palette.text3.toLowerCase()}`);
      expect(body.toLowerCase()).toContain(`--amber: ${palette.amber.toLowerCase()}`);
    }
  });
});

describe('Safe areas, 360px phones, landscape, and wide-screen layout invariants', () => {
  it('enables viewport-fit=cover and applies safe-area insets across shell chrome', () => {
    const html = readRepoFile('index.html');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('pustak_density_v1');
    expect(html).toContain('data-density');

    const css = readRepoFile('src/index.css');
    expect(css).toContain('env(safe-area-inset-top');
    expect(css).toContain('env(safe-area-inset-bottom');
    expect(css).toContain('.safe-top');
    expect(css).toContain('.safe-bottom');
    expect(css).toContain('.safe-x');

    expect(readRepoFile('src/components/Topbar.tsx')).toContain('env(safe-area-inset-top');
    expect(readRepoFile('src/components/Sidebar.tsx')).toContain('env(safe-area-inset-bottom');
    expect(readRepoFile('src/App.tsx')).toContain('env(safe-area-inset-left');
    expect(readRepoFile('src/App.tsx')).toContain('env(safe-area-inset-right');
  });

  it('keeps Topbar and single-row tabs/view bar safe on 360px phones (no duplicate mobile view button)', () => {
    const topbarSrc = readRepoFile('src/components/Topbar.tsx');
    expect(topbarSrc).toContain('overflow-hidden');
    // Cycle view button in Topbar is hidden on mobile (< md) so mobile has no double view toolbar
    expect(topbarSrc).toMatch(/aria-label="Cycle Library View Mode"[\s\S]{0,120}hidden md:flex/);

    const appSrc = readRepoFile('src/App.tsx');
    // Status tabs and view button share a single horizontal flex row (not stacked flex-col)
    expect(appSrc).toMatch(/data-status-view-row="true"\s+className="[^"]*flex items-center justify-between/);
    expect(appSrc).not.toMatch(/data-status-view-row="true"\s+className="[^"]*flex-col/);
    // Main container enforces max-width 1280px via CSS token
    expect(appSrc).toContain('max-w-[var(--content-max-w,1280px)]');
  });

  it('supports pinned rail and two-pane BookDetailPage on wide screens / landscape tablets', () => {
    const drawerSrc = readRepoFile('src/components/Drawer.tsx');
    expect(drawerSrc).toContain('pinned?: boolean');
    expect(drawerSrc).toContain('data-pinned="true"');

    const sidebarSrc = readRepoFile('src/components/Sidebar.tsx');
    expect(sidebarSrc).toContain('pinned={pinned}');
    expect(sidebarSrc).toContain("pinned ? 'left-[272px]' : 'left-0'");

    const detailSrc = readRepoFile('src/components/BookDetailPage.tsx');
    expect(detailSrc).toContain('embedded?: boolean');
    expect(detailSrc).toContain('data-book-detail-embedded');

    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).toContain('pinned={isWideRail}');
    expect(appSrc).toContain('embedded={isTwoPane}');
    expect(appSrc).toContain('data-book-detail-pane');
  });
});
