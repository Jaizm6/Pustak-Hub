/**
 * Dashboard user preferences (stored strictly in localStorage settings,
 * NEVER inside library data or sync payload).
 */

export type DashboardCardId =
  | 'currently_reading'
  | 'highlight_of_day'
  | 'pick_for_me'
  | 'your_series'
  | 'your_week'
  | 'yearly_goal'
  | 'streak_heatmap'
  | 'recently_completed'
  | 'recently_added'
  | 'discover_new'
  | 'year_analytics';

export type WeekStart = 0 | 1; // 0 = Sunday, 1 = Monday

export interface DashboardCardMeta {
  id: DashboardCardId;
  label: string;
  description: string;
}

export const DASHBOARD_CARDS: readonly DashboardCardMeta[] = [
  { id: 'currently_reading', label: 'Currently Reading', description: 'Swipe carousel with progress & ETA' },
  { id: 'highlight_of_day', label: 'Highlight of the Day', description: 'One saved quote, stable all day' },
  { id: 'pick_for_me', label: 'Pick for Me', description: 'Oldest unread book on your shelf' },
  { id: 'your_series', label: 'Your Series', description: 'Next-up volume per series' },
  { id: 'your_week', label: 'Calendar', description: 'Week & month reading calendar with day details' },
  { id: 'yearly_goal', label: 'Yearly Goal', description: 'Books & pages vs your target' },
  { id: 'streak_heatmap', label: 'Streak & Heatmap', description: '26-week activity grid & streaks' },
  { id: 'recently_completed', label: 'Recently Completed', description: 'Latest finished books by finish date' },
  { id: 'recently_added', label: 'Recently Added', description: 'Newest books in your library' },
  { id: 'discover_new', label: 'Discover Something New', description: 'Random unread pick with reroll' },
  { id: 'year_analytics', label: 'Year', description: '12-month heatmap & Year in Books' },
] as const;

export const DEFAULT_DASHBOARD_CARD_ORDER: DashboardCardId[] = DASHBOARD_CARDS.map((c) => c.id);

const VALID_CARD_IDS = new Set<DashboardCardId>(DEFAULT_DASHBOARD_CARD_ORDER);

const LEGACY_CARD_ID_MAP: Readonly<Record<string, DashboardCardId>> = {
  continue_reading: 'recently_completed',
};

function resolveCardId(rawId: unknown): DashboardCardId | null {
  if (typeof rawId !== 'string') return null;
  const mapped = LEGACY_CARD_ID_MAP[rawId] ?? rawId;
  return VALID_CARD_IDS.has(mapped as DashboardCardId) ? (mapped as DashboardCardId) : null;
}

export const DASHBOARD_SETTINGS_KEY = 'pustak_dashboard_settings_v1';

export type StartPage = 'dashboard' | 'library';

export interface DashboardSettings {
  startPage: StartPage;
  /** Kept in sync with startPage === 'dashboard' for backward compatibility. */
  openOnDashboard: boolean;
  /** Calendar week start: 1 = Monday (default), 0 = Sunday. */
  weekStart: WeekStart;
  cardOrder: DashboardCardId[];
  hiddenCards: DashboardCardId[];
}

export function resolveWeekStart(raw: unknown): WeekStart {
  if (raw === 0 || raw === '0' || raw === 'sun' || raw === 'sunday') return 0;
  return 1;
}

export function getDefaultDashboardSettings(): DashboardSettings {
  return {
    startPage: 'dashboard',
    openOnDashboard: true,
    weekStart: 1,
    cardOrder: [...DEFAULT_DASHBOARD_CARD_ORDER],
    hiddenCards: [],
  };
}

/**
 * Resolves the effective Start Page from raw saved settings:
 * - Explicit valid `startPage` ('dashboard' | 'library') wins.
 * - Legacy `openOnDashboard === false` migrates to 'library'.
 * - Legacy `openOnDashboard === true`, unset, or invalid values default to 'dashboard'.
 */
export function resolveStartPage(raw: unknown): StartPage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return 'dashboard';
  }
  const rec = raw as Record<string, unknown>;
  if (rec.startPage === 'dashboard' || rec.startPage === 'library') {
    return rec.startPage;
  }
  if (rec.openOnDashboard === false) {
    return 'library';
  }
  return 'dashboard';
}

export interface StartupTargetResult {
  startPage: StartPage;
  initialViewMode: 'dashboard' | 'shelves';
  overrideApplied: boolean;
  overrideReason?: 'share' | 'deep-link' | 'file';
}

function detectUrlOverride(search?: string, hash?: string): 'share' | 'deep-link' | 'file' | null {
  const s = (search ?? '').trim();
  const h = (hash ?? '').trim();
  if (s) {
    const params = new URLSearchParams(s.startsWith('?') ? s.slice(1) : s);
    if (params.has('share') || params.has('shared') || params.has('text') || params.has('title')) {
      return 'share';
    }
    if (params.has('file') || params.has('openFile') || params.has('import')) {
      return 'file';
    }
    if (params.has('book') || params.has('view') || params.has('tab') || params.has('shelf') || params.has('genre')) {
      return 'deep-link';
    }
  }
  if (h && /^#\/?(book|view|tab|share|file|shelf|genre|vocab|quotes|curated|hubs|shelves|library)/i.test(h)) {
    if (/^#\/?share/i.test(h)) return 'share';
    if (/^#\/?file/i.test(h)) return 'file';
    return 'deep-link';
  }
  return null;
}

/**
 * Resolves the initial cold-start view ONCE before the first render.
 * Share intents, deep links, and opened files override the saved Start page.
 */
export function resolveStartupTarget(params: {
  settings: DashboardSettings;
  hasShareIntent?: boolean;
  hasDeepLink?: boolean;
  hasOpenedFile?: boolean;
  search?: string;
  hash?: string;
}): StartupTargetResult {
  const startPage = resolveStartPage(params.settings);
  const urlOverride = detectUrlOverride(params.search, params.hash);
  const overrideReason = params.hasShareIntent
    ? 'share'
    : params.hasOpenedFile
      ? 'file'
      : params.hasDeepLink
        ? 'deep-link'
        : urlOverride ?? undefined;

  if (overrideReason) {
    return {
      startPage,
      initialViewMode: startPage === 'dashboard' ? 'dashboard' : 'shelves',
      overrideApplied: true,
      overrideReason,
    };
  }

  return {
    startPage,
    initialViewMode: startPage === 'dashboard' ? 'dashboard' : 'shelves',
    overrideApplied: false,
  };
}

export function normalizeDashboardSettings(raw: unknown): DashboardSettings {
  const defaults = getDefaultDashboardSettings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const rec = raw as Record<string, unknown>;
  const startPage = resolveStartPage(rec);
  const openOnDashboard = startPage === 'dashboard';
  const weekStart = resolveWeekStart(rec.weekStart);

  const seen = new Set<DashboardCardId>();
  const cardOrder: DashboardCardId[] = [];
  if (Array.isArray(rec.cardOrder)) {
    for (const rawId of rec.cardOrder) {
      const id = resolveCardId(rawId);
      if (id && !seen.has(id)) {
        seen.add(id);
        cardOrder.push(id);
      }
    }
  }
  for (const id of DEFAULT_DASHBOARD_CARD_ORDER) {
    if (!seen.has(id)) cardOrder.push(id);
  }

  const hiddenSet = new Set<DashboardCardId>();
  if (Array.isArray(rec.hiddenCards)) {
    for (const rawId of rec.hiddenCards) {
      const id = resolveCardId(rawId);
      if (id) hiddenSet.add(id);
    }
  }

  return {
    startPage,
    openOnDashboard,
    weekStart,
    cardOrder,
    hiddenCards: Array.from(hiddenSet),
  };
}

export function loadDashboardSettings(): DashboardSettings {
  try {
    if (typeof localStorage === 'undefined') return getDefaultDashboardSettings();
    const raw = localStorage.getItem(DASHBOARD_SETTINGS_KEY);
    if (!raw) return getDefaultDashboardSettings();
    return normalizeDashboardSettings(JSON.parse(raw));
  } catch {
    return getDefaultDashboardSettings();
  }
}

export function saveDashboardSettings(settings: DashboardSettings): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      DASHBOARD_SETTINGS_KEY,
      JSON.stringify(normalizeDashboardSettings(settings))
    );
  } catch {}
}

export function toggleDashboardCard(
  settings: DashboardSettings,
  cardId: DashboardCardId
): DashboardSettings {
  const hidden = new Set(settings.hiddenCards);
  if (hidden.has(cardId)) hidden.delete(cardId);
  else hidden.add(cardId);
  return { ...settings, hiddenCards: Array.from(hidden) };
}

export function moveDashboardCard(
  settings: DashboardSettings,
  cardId: DashboardCardId,
  direction: -1 | 1
): DashboardSettings {
  const order = [...settings.cardOrder];
  const idx = order.indexOf(cardId);
  const nextIdx = idx + direction;
  if (idx === -1 || nextIdx < 0 || nextIdx >= order.length) return settings;
  [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
  return { ...settings, cardOrder: order };
}
