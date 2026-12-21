import { SELF_UPDATE_SOURCE } from '../config/updateSources';

export const UPDATE_CACHE_STORAGE_KEY = 'pustak_update_cache_v1';
export const UPDATE_DISMISSED_STORAGE_KEY = 'pustak_update_dismissed_build_v1';

export type AppUpdateStatus =
  | 'ok'
  | 'not_found'
  | 'rate_limited'
  | 'offline'
  | 'malformed'
  | 'error'
  | 'web_only';

export interface InstalledAppInfo {
  versionName: string;
  versionCode: number;
}

export interface CheckedAppUpdate {
  id: string;
  name: string;
  repo: string;
  tag: string;
  self: boolean;
  unverified: boolean;
  status: AppUpdateStatus;
  message?: string;
  releasesUrl: string;
  latestVersionName?: string;
  latestVersionCode?: number;
  apkFile?: string;
  apkSizeBytes?: number;
  sha256?: string;
  builtAt?: string;
  publishedAt?: string;
  notes?: string;
  downloadUrl?: string;
  updateAvailable: boolean;
  checkedAt: number;
}

export interface UpdateCheckSnapshot {
  checkedAt: number;
  lastAttemptAt: number;
  installed: InstalledAppInfo | null;
  apps: CheckedAppUpdate[];
}

export function loadUpdateCache(): UpdateCheckSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UpdateCheckSnapshot;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.apps)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveUpdateCache(snapshot: UpdateCheckSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(UPDATE_CACHE_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Cache is best-effort only
  }
}

export function loadDismissedUpdateBuild(): number | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(UPDATE_DISMISSED_STORAGE_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
  } catch {
    return null;
  }
}

export function dismissUpdateBuild(versionCode: number): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (Number.isFinite(versionCode) && versionCode > 0) {
      localStorage.setItem(UPDATE_DISMISSED_STORAGE_KEY, String(Math.trunc(versionCode)));
    }
  } catch {
    // Best-effort preference save
  }
}

export function getSelfUpdateEntry(snapshot: UpdateCheckSnapshot | null): CheckedAppUpdate | null {
  if (!snapshot) return null;
  return snapshot.apps.find((a) => a.self || a.id === SELF_UPDATE_SOURCE.id) ?? null;
}
