/**
 * Single source of truth for Pustak Hub design tokens:
 * spacing, radii, type scale, content max width, density modes,
 * touch hit areas, wide-screen breakpoints, and WCAG AA verified palettes.
 */

export const SPACING_PX = {
  2: 2,
  4: 4,
  6: 6,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
  24: 24,
} as const;

export const RADII_PX = {
  xs: 8,
  sm: 10,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 9999,
} as const;

export const TYPE_SCALE_PX = {
  11: 11,
  12: 12,
  13: 13,
  14: 14,
  16: 16,
  20: 20,
  24: 24,
} as const;

export const CONTENT_MAX_WIDTH_PX = 1280;
export const TOUCH_TARGET_MIN_PX = 44;
export const WIDE_RAIL_BREAKPOINT_PX = 1024;
export const TWO_PANE_BREAKPOINT_PX = 1100;
export const SMALL_PHONE_WIDTH_PX = 360;

export type DensityMode = 'compact' | 'comfortable';
export const DEFAULT_DENSITY_MODE: DensityMode = 'compact';
export const DENSITY_STORAGE_KEY = 'pustak_density_v1';

export interface DensityTokenSet {
  mode: DensityMode;
  label: string;
  description: string;
  /** Vertical section/banner gap in px (must be in SPACING_PX). */
  sectionGap: number;
  /** Card inner padding in px (never > 16px). */
  cardPad: number;
  /** List row horizontal padding in px. */
  rowPadX: number;
  /** List row vertical padding in px. */
  rowPadY: number;
  /** Vertical gap between list rows in px. */
  rowGap: number;
  /** Sticky header height in px. */
  headerHeight: number;
  /** Main content padding in px. */
  pagePadX: number;
  pagePadY: number;
  /** Poster grid spacing in px. */
  gridGapX: number;
  gridGapY: number;
  /** Virtualizer row height estimates in px. */
  listRowEstimate: number;
  gridRowEstimate: number;
  /** Minimum interactive hit area (never smaller than 44px in either density). */
  touchTargetMin: typeof TOUCH_TARGET_MIN_PX;
}

export const DENSITY_TOKENS: Record<DensityMode, DensityTokenSet> = {
  compact: {
    mode: 'compact',
    label: 'Compact',
    description: 'More books on screen with ~25% tighter spacing. Keeps 44px touch targets.',
    sectionGap: 8,
    cardPad: 12,
    rowPadX: 8,
    rowPadY: 6,
    rowGap: 6,
    headerHeight: 48,
    pagePadX: 12,
    pagePadY: 8,
    gridGapX: 8,
    gridGapY: 12,
    listRowEstimate: 64,
    gridRowEstimate: 174,
    touchTargetMin: TOUCH_TARGET_MIN_PX,
  },
  comfortable: {
    mode: 'comfortable',
    label: 'Comfortable',
    description: 'Roomier spacing for relaxed browsing. Keeps 44px touch targets.',
    sectionGap: 12,
    cardPad: 16,
    rowPadX: 12,
    rowPadY: 8,
    rowGap: 8,
    headerHeight: 56,
    pagePadX: 16,
    pagePadY: 12,
    gridGapX: 12,
    gridGapY: 16,
    listRowEstimate: 84,
    gridRowEstimate: 210,
    touchTargetMin: TOUCH_TARGET_MIN_PX,
  },
};

export function normalizeDensityMode(raw: unknown): DensityMode {
  return raw === 'comfortable' ? 'comfortable' : 'compact';
}

export function loadDensityMode(): DensityMode {
  if (typeof window === 'undefined') return DEFAULT_DENSITY_MODE;
  try {
    return normalizeDensityMode(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    return DEFAULT_DENSITY_MODE;
  }
}

export function saveDensityMode(mode: DensityMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, mode);
  } catch {
    // ignore quota/privacy errors
  }
}

export function applyDensityAttribute(mode: DensityMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-density', mode);
}

/**
 * Single text-colour set per core theme (WCAG AA >= 4.5:1 verified by unit test).
 */
export interface ThemePaletteTokens {
  bg: string;
  surface: string;
  surface2: string;
  surface3: string;
  text: string;
  text2: string;
  text3: string;
  amber: string;
  amberContrast: string;
  sage: string;
  red: string;
  blue: string;
}

export const WCAG_CORE_THEMES: Record<'dark' | 'amoled' | 'light' | 'white', ThemePaletteTokens> = {
  dark: {
    bg: '#090A0F',
    surface: '#11131B',
    surface2: '#181B25',
    surface3: '#222634',
    text: '#F7F7FA',
    text2: '#C2C5D0',
    text3: '#949AAA',
    amber: '#E8A63E',
    amberContrast: '#090A0F',
    sage: '#58B884',
    red: '#F07A74',
    blue: '#6EA3EE',
  },
  amoled: {
    bg: '#000000',
    surface: '#0A0A0A',
    surface2: '#141414',
    surface3: '#202020',
    text: '#FFFFFF',
    text2: '#D0D0D0',
    text3: '#A3A3A3',
    amber: '#E5A83B',
    amberContrast: '#000000',
    sage: '#6BC08E',
    red: '#EC7A6A',
    blue: '#6BA0EC',
  },
  light: {
    bg: '#F5EFE4',
    surface: '#FDFAF4',
    surface2: '#F0E8D8',
    surface3: '#E8DCC8',
    text: '#1E1610',
    text2: '#4E443B',
    text3: '#60554B',
    amber: '#8A530B',
    amberContrast: '#FFFFFF',
    sage: '#2B6342',
    red: '#993326',
    blue: '#214E8A',
  },
  white: {
    bg: '#FFFFFF',
    surface: '#F8F9FA',
    surface2: '#F1F3F5',
    surface3: '#E9ECEF',
    text: '#111827',
    text2: '#434C59',
    text3: '#525A66',
    amber: '#9A5305',
    amberContrast: '#FFFFFF',
    sage: '#046C4E',
    red: '#B91C1C',
    blue: '#1D4ED8',
  },
};

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  if (full.length !== 6) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

export function relativeLuminance(hex: string): number {
  const channels = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
