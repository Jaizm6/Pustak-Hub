import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Book, ReadingActivityEntry } from '../types/book';
import { buildWeekCalendar } from './calendarSelectors';
import { CalendarCard } from '../components/CalendarCard';
import {
  GOOGLE_DRIVE_APPDATA_SCOPE,
  GOOGLE_OAUTH_SCOPES,
  mapGoogleAuthError,
} from '../lib/googleOAuth';

const ALL_THEMES = [
  'dark',
  'amoled',
  'parchment',
  'sage',
  'espresso',
  'light',
  'white',
] as const;

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  const expanded =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  return [
    parseInt(expanded.slice(0, 2), 16),
    parseInt(expanded.slice(2, 4), 16),
    parseInt(expanded.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function extractThemeVars(css: string, theme: (typeof ALL_THEMES)[number]): Record<string, string> {
  const header =
    theme === 'dark'
      ? /:root,\s*\[data-theme="dark"\]\s*\{([\s\S]*?)\}/
      : new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([\\s\\S]*?)\\}`);
  const match = css.match(header);
  if (!match) {
    throw new Error(`Could not find theme block for "${theme}" in src/index.css`);
  }
  const out: Record<string, string> = {};
  const varRe = /(--cal-[a-z-]+)\s*:\s*([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = varRe.exec(match[1])) !== null) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

function makeBook(overrides: Partial<Book> & { id: string }): Book {
  return {
    title: `Book ${overrides.id}`,
    author: 'Author Name',
    genre: 'Fiction',
    totalPages: 300,
    pagesRead: 0,
    status: 'planned',
    rating: 0,
    notes: '',
    addedAt: new Date(2026, 0, 1, 12).getTime(),
    ...overrides,
  };
}

function makeActivity(
  date: string,
  pages: number,
  bookIds: string[] = [],
  finishedIds: string[] = []
): ReadingActivityEntry {
  return {
    date,
    pages,
    bookIds,
    finishedIds,
    updatedAt: new Date(2026, 11, 20, 12).getTime(),
  };
}

describe('Task A: --cal-* WCAG contrast across ALL 7 themes', () => {
  const css = readFileSync(resolve('src/index.css'), 'utf8');

  for (const theme of ALL_THEMES) {
    it(`meets AA contrast (>=4.5:1 selected text, >=3:1 all 4 dots) for theme "${theme}"`, () => {
      const vars = extractThemeVars(css, theme);
      const required = [
        '--cal-card-bg',
        '--cal-card-border',
        '--cal-selected-bg',
        '--cal-selected-fg',
        '--cal-today-ring',
        '--cal-muted-fg',
        '--cal-dot-pages',
        '--cal-dot-finished',
        '--cal-dot-note',
        '--cal-dot-started',
      ];
      for (const key of required) {
        expect(vars[key], `${theme} missing ${key}`).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }

      const selRatio = contrastRatio(vars['--cal-selected-bg'], vars['--cal-selected-fg']);
      expect(selRatio, `${theme} selected fg/bg ratio`).toBeGreaterThanOrEqual(4.5);

      for (const dotKey of [
        '--cal-dot-pages',
        '--cal-dot-finished',
        '--cal-dot-note',
        '--cal-dot-started',
      ]) {
        const dotRatio = contrastRatio(vars[dotKey], vars['--cal-card-bg']);
        expect(dotRatio, `${theme} ${dotKey} on card-bg ratio`).toBeGreaterThanOrEqual(3.0);
      }
    });
  }
});

describe('Task A: M3 8-petal flower badge, no hardcoded hex & gesture isolation', () => {
  const css = readFileSync(resolve('src/index.css'), 'utf8');
  const calendarSrc = readFileSync(resolve('src/components/CalendarCard.tsx'), 'utf8');
  const yearHeatmapSrc = readFileSync(resolve('src/components/YearHeatmapGrid.tsx'), 'utf8');
  const dashboardSrc = readFileSync(resolve('src/components/DashboardView.tsx'), 'utf8');

  it('uses ONE shared SVG path with zero filters/blur and falls back to rounded squares in perf-lite & reduced-motion', () => {
    const maskMatch = css.match(/\.cal-flower-badge\s*\{([\s\S]*?)\}/);
    expect(maskMatch).toBeTruthy();
    const maskBody = maskMatch![1];
    expect(maskBody).toContain('mask-image: url("data:image/svg+xml');
    expect(maskBody).not.toContain('filter');
    expect(maskBody).not.toContain('feGaussianBlur');
    expect(maskBody).not.toContain('blur(');
    expect(maskBody).toContain('transition: transform 150ms');

    // Only one unique path d="..." across the mask declaration
    const paths = Array.from(maskBody.matchAll(/path d='([^']+)'/g)).map((m) => m[1]);
    expect(new Set(paths).size).toBe(1);

    // Performance Lite rounded-square override with no animation
    expect(css).toMatch(/\[data-perf="lite"\]\s+\.cal-flower-badge\s*\{[\s\S]*?mask-image:\s*none;[\s\S]*?border-radius:\s*10px;[\s\S]*?animation:\s*none\s*!important;/);
    // prefers-reduced-motion rounded-square override with no animation
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.cal-flower-badge\s*\{[\s\S]*?mask-image:\s*none\s*!important;[\s\S]*?border-radius:\s*10px;[\s\S]*?animation:\s*none\s*!important;/);
  });

  it('never uses flower badges in YearHeatmapGrid or Dashboard Streak heatmap', () => {
    expect(yearHeatmapSrc).not.toContain('cal-flower');
    expect(dashboardSrc).not.toContain('cal-flower');
  });

  it('contains zero hardcoded hex colors in CalendarCard.tsx', () => {
    const hexMatches = calendarSrc.match(/#[0-9A-Fa-f]{3,8}\b/g);
    expect(hexMatches).toBeNull();
  });

  it('isolates week swipe gestures inside the strip with touch-action: pan-y, angle check, and stopPropagation', () => {
    expect(calendarSrc).toContain('data-calendar-swipe-strip="true"');
    expect(calendarSrc).toContain("touchAction: 'pan-y'");
    expect(calendarSrc).toContain('Math.abs(dx) > Math.abs(dy) * 1.3');
    // Touch start, move, end, cancel, and pointerDown must all stopPropagation
    const stopPropCount = (calendarSrc.match(/e\.stopPropagation\(\)/g) || []).length;
    expect(stopPropCount).toBeGreaterThanOrEqual(5);
  });

  it('renders month/year dropdown picker and 4 semantic dots in week view', () => {
    const dayNoon = new Date(2026, 11, 22, 12, 0, 0).getTime();
    const books = [
      makeBook({
        id: 'b1',
        status: 'completed',
        startDate: '2026-12-22',
        finishDate: '2026-12-22',
        quotes: [{ id: 'q1', text: 'Great line', createdAt: dayNoon }],
        progressLog: [{ at: dayNoon, from: 0, to: 150, status: 'completed' }],
      }),
    ];
    const activityMap = {
      '2026-12-22': makeActivity('2026-12-22', 150, ['b1'], ['b1']),
    };

    const week = buildWeekCalendar({
      books,
      activityMap,
      anchorDateKey: '2026-12-23',
      todayKey: '2026-12-23',
      weekStart: 1,
      locale: 'en',
    });
    const tue = week.days.find((d) => d.date === '2026-12-22')!;
    expect(tue.hasPagesRead).toBe(true);
    expect(tue.hasFinished).toBe(true);
    expect(tue.hasQuoteOrNote).toBe(true);
    expect(tue.hasStarted).toBe(true);

    const wed = week.days.find((d) => d.date === '2026-12-23')!;
    expect(wed.hasPagesRead).toBe(false);
    expect(wed.hasFinished).toBe(false);
    expect(wed.hasQuoteOrNote).toBe(false);
    expect(wed.hasStarted).toBe(false);

    const html = renderToStaticMarkup(
      <CalendarCard
        books={books}
        activityMap={activityMap}
        todayKey="2026-12-23"
        weekStart={1}
        onSelectBook={vi.fn()}
      />
    );
    expect(html).toContain('data-calendar-month-picker="true"');
    expect(html).toContain('data-cal-dot="pages"');
    expect(html).toContain('data-cal-dot="finished"');
    expect(html).toContain('data-cal-dot="note"');
    expect(html).toContain('data-cal-dot="started"');
    expect(html).toContain('cal-flower-badge');
    expect(html).toContain('data-cal-flower="selected"');
    // Month grid rule verified in source: flower badge only when selected || isToday || hasFinished
    expect(calendarSrc).toContain('const useFlower = isSelected || cell.isToday || hasFinished;');
  });
});

describe('Task B: Google Drive OAuth error mapping, scope lock & Sign-in help', () => {
  it('maps invalid_client, origin_mismatch, access_denied, and popup_closed to plain English', () => {
    expect(mapGoogleAuthError({ error: 'invalid_client' })).toMatch(/Invalid Google OAuth client/i);
    expect(mapGoogleAuthError(new Error('Error 400: origin_mismatch'))).toMatch(/Authorized JavaScript origins/i);
    expect(mapGoogleAuthError(new Error('no registered origin'))).toMatch(/Authorized JavaScript origins/i);
    expect(mapGoogleAuthError({ code: 'access_denied' })).toMatch(/test user|consent screen/i);
    expect(mapGoogleAuthError({ type: 'popup_closed' })).toMatch(/popup was closed|blocked/i);
    expect(mapGoogleAuthError(new Error('popup_closed_by_user'))).toMatch(/popup was closed|blocked/i);
    // Never echoes raw bearer tokens
    expect(mapGoogleAuthError(new Error('ya29.secret_token_value'))).not.toContain('ya29.');
  });

  it('keeps Google Drive scope strictly drive.appdata only with zero client secrets', () => {
    expect(GOOGLE_DRIVE_APPDATA_SCOPE).toBe('https://www.googleapis.com/auth/drive.appdata');
    const driveScopes = GOOGLE_OAUTH_SCOPES.filter((s) => s.includes('drive'));
    expect(driveScopes).toEqual(['https://www.googleapis.com/auth/drive.appdata']);

    const oauthSrc = readFileSync(resolve('src/lib/googleOAuth.ts'), 'utf8');
    expect(oauthSrc).not.toMatch(/CLIENT_SECRET|client_secret|GOCSPX-/);

    const envExample = readFileSync(resolve('.env.example'), 'utf8');
    expect(envExample).not.toMatch(/CLIENT_SECRET|client_secret|GOCSPX-/);
  });

  it('includes Sign-in help section with origin copy button, public client ID, and 3 setup steps in SyncBackupPanel', () => {
    const syncSrc = readFileSync(resolve('src/components/SyncBackupPanel.tsx'), 'utf8');
    expect(syncSrc).toContain('data-gdrive-signin-help="true"');
    expect(syncSrc).toContain('Sign-in help');
    expect(syncSrc).toContain('data-gdrive-current-origin="true"');
    expect(syncSrc).toContain('Copy current origin');
    expect(syncSrc).toContain('data-gdrive-client-id="true"');
    expect(syncSrc).toContain('Authorized JavaScript origins');
    expect(syncSrc).toContain('com.jaiz.pustakhub');
    expect(syncSrc).toContain('SHA-1');
    expect(syncSrc).toContain('test user');
    expect(syncSrc).toContain('mapGoogleAuthError');
  });
});
