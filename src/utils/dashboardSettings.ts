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
  | 'discover_new';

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
  { id: 'your_week', label: 'Your Week', description: '7-day strip with updated covers' },
  { id: 'yearly_goal', label: 'Yearly Goal', description: 'Books & pages vs your target' },
  { id: 'streak_heatmap', label: 'Streak & Heatmap', description: '26-week activity grid & streaks' },
  { id: 'recently_completed', label: 'Recently Completed', description: 'Latest finished books by finish date' },
  { id: 'recently_added', label: 'Recently Added', description: 'Newest books in your library' },
  { id: 'discover_new', label: 'Discover Something New', description: 'Random unread pick with reroll' },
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

export interface DashboardSettings {
  openOnDashboard: boolean;
  cardOrder: DashboardCardId[];
  hiddenCards: DashboardCardId[];
}

export function getDefaultDashboardSettings(): DashboardSettings {
  return {
    openOnDashboard: false,
    cardOrder: [...DEFAULT_DASHBOARD_CARD_ORDER],
    hiddenCards: [],
  };
}

export function normalizeDashboardSettings(raw: unknown): DashboardSettings {
  const defaults = getDefaultDashboardSettings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaults;
  }
  const rec = raw as Record<string, unknown>;
  const openOnDashboard = rec.openOnDashboard === true;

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
    openOnDashboard,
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
