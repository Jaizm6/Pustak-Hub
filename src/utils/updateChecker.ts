import { Capacitor } from '@capacitor/core';
import { z } from 'zod';
import {
  getReleasesPageUrl,
  SELF_UPDATE_SOURCE,
  UPDATE_SOURCES,
  type UpdateSourceConfig,
} from '../config/updateSources';
import { logger } from './logger';

export const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const UPDATE_MANUAL_MIN_INTERVAL_MS = 60 * 1000; // 60 seconds
export const UPDATE_NOTES_MAX_CHARS = 600;
const MAX_RELEASE_JSON_BYTES = 64 * 1024;
const MAX_VERSION_JSON_BYTES = 16 * 1024;

export const UPDATE_CACHE_STORAGE_KEY = 'pustak_update_cache_v1';
export const UPDATE_DISMISSED_STORAGE_KEY = 'pustak_update_dismissed_build_v1';
export const UPDATES_ANDROID_ONLY_MESSAGE = 'Updates are available in the Android app';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export const VersionJsonSchema = z.object({
  appId: z.string().trim().min(1).max(160),
  versionName: z.string().trim().min(1).max(64),
  versionCode: z.number().int().positive().max(2_000_000_000),
  apkFile: z.string().trim().min(1).max(200),
  sha256: z.string().trim().regex(/^[a-fA-F0-9]{64}$/),
  builtAt: z.string().trim().min(1).max(64),
  notes: z.string().max(4000).optional().default(''),
});

export type ValidatedVersionJson = z.infer<typeof VersionJsonSchema>;

const GitHubAssetSchema = z.object({
  name: z.string().min(1).max(240),
  size: z.number().int().nonnegative().max(2_000_000_000).optional(),
  browser_download_url: z.string().min(1).max(1000),
});

const GitHubReleaseSchema = z.object({
  tag_name: z.string().min(1).max(120).optional(),
  name: z.string().max(200).optional().nullable(),
  body: z.string().max(20_000).optional().nullable(),
  published_at: z.string().max(64).optional().nullable(),
  html_url: z.string().max(1000).optional().nullable(),
  assets: z.array(GitHubAssetSchema).max(50).default([]),
});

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

export function sanitizePlainNotes(raw?: string | null, maxLen = UPDATE_NOTES_MAX_CHARS): string {
  if (!raw || typeof raw !== 'string') return '';
  const stripped = raw
    .replace(/<[^>]*>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (stripped.length <= maxLen) return stripped;
  return `${stripped.slice(0, maxLen - 1).trimEnd()}…`;
}

export function isAllowedUpdateDownloadUrl(rawUrl: string | undefined | null, repo: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) return false;

  if (host === 'github.com') {
    const expectedPrefix = `/${repo.toLowerCase()}/releases/download/`;
    return parsed.pathname.toLowerCase().startsWith(expectedPrefix);
  }
  return true;
}

export function isUpdateAvailable(installedBuild: number, latestVersionCode: number): boolean {
  if (!Number.isFinite(installedBuild) || !Number.isFinite(latestVersionCode)) return false;
  return Math.trunc(latestVersionCode) > Math.trunc(installedBuild);
}

export function formatApkSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return 'Unknown size';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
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

export function shouldRunUpdateCheck(params: {
  cache: UpdateCheckSnapshot | null;
  now: number;
  force: boolean;
  isNative: boolean;
  isOnline: boolean;
}): { run: boolean; reason: 'ok' | 'web_only' | 'offline' | 'fresh_cache' | 'manual_throttle' } {
  if (!params.isNative) return { run: false, reason: 'web_only' };
  if (!params.isOnline) return { run: false, reason: 'offline' };
  if (params.cache) {
    const elapsedSinceAttempt = params.now - (params.cache.lastAttemptAt || params.cache.checkedAt || 0);
    if (params.force) {
      if (elapsedSinceAttempt >= 0 && elapsedSinceAttempt < UPDATE_MANUAL_MIN_INTERVAL_MS) {
        return { run: false, reason: 'manual_throttle' };
      }
      return { run: true, reason: 'ok' };
    }
    const elapsedSinceCheck = params.now - (params.cache.checkedAt || 0);
    if (elapsedSinceCheck >= 0 && elapsedSinceCheck < UPDATE_CACHE_TTL_MS) {
      return { run: false, reason: 'fresh_cache' };
    }
  }
  return { run: true, reason: 'ok' };
}

export async function getInstalledAppInfo(): Promise<InstalledAppInfo | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { App } = await import('@capacitor/app');
    const info = await App.getInfo();
    const buildNum = Number.parseInt(String(info.build || '0'), 10);
    return {
      versionName: info.version || '1.0.0',
      versionCode: Number.isFinite(buildNum) ? buildNum : 0,
    };
  } catch {
    logger.warn('ui', 'UPDATE_APP_INFO_ERR', 'Could not read installed app build info');
    return null;
  }
}

async function readTextWithLimit(response: Response, maxBytes: number): Promise<string | null> {
  const lenHeader = response.headers.get('content-length');
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) return null;
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).length > maxBytes) return null;
  return text;
}

export async function fetchSingleAppUpdate(
  source: UpdateSourceConfig,
  installed: InstalledAppInfo | null,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<CheckedAppUpdate> {
  const releasesUrl = getReleasesPageUrl(source.repo);
  const baseResult: CheckedAppUpdate = {
    id: source.id,
    name: source.name,
    repo: source.repo,
    tag: source.tag,
    self: Boolean(source.self),
    unverified: Boolean(source.unverified),
    status: 'error',
    releasesUrl,
    updateAvailable: false,
    checkedAt: now,
  };

  const apiUrl = `https://api.github.com/repos/${source.repo}/releases/tags/${encodeURIComponent(source.tag)}`;
  let releaseRes: Response;
  try {
    releaseRes = await fetchImpl(apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
    });
  } catch {
    logger.info('network', 'UPDATE_NET_OFFLINE', `Update check offline (${source.id})`, {
      appId: source.id,
    });
    return { ...baseResult, status: 'offline', message: 'Offline — try again later.' };
  }

  if (releaseRes.status === 404) {
    logger.info('network', 'UPDATE_NOT_FOUND', `Release not found (${source.id})`, {
      appId: source.id,
      status: 404,
    });
    return { ...baseResult, status: 'not_found', message: 'No release published yet' };
  }
  if (releaseRes.status === 403 || releaseRes.status === 429) {
    logger.warn('network', 'UPDATE_RATE_LIMIT', `Update check rate-limited (${source.id})`, {
      appId: source.id,
      status: releaseRes.status,
    });
    return {
      ...baseResult,
      status: 'rate_limited',
      message: 'GitHub rate limit reached. Try again later.',
    };
  }
  if (!releaseRes.ok) {
    logger.warn('network', 'UPDATE_HTTP_ERR', `Update check HTTP error (${source.id})`, {
      appId: source.id,
      status: releaseRes.status,
    });
    return { ...baseResult, status: 'error', message: 'Could not check releases right now.' };
  }

  let releaseData: z.infer<typeof GitHubReleaseSchema>;
  try {
    const rawText = await readTextWithLimit(releaseRes, MAX_RELEASE_JSON_BYTES);
    if (!rawText) throw new Error('RELEASE_TOO_LARGE');
    releaseData = GitHubReleaseSchema.parse(JSON.parse(rawText));
  } catch {
    logger.warn('network', 'UPDATE_BAD_RELEASE', `Malformed release payload (${source.id})`, {
      appId: source.id,
    });
    return { ...baseResult, status: 'malformed', message: 'Release metadata could not be verified.' };
  }

  const versionAsset = releaseData.assets.find((a) => a.name === 'version.json');
  const apkAsset = releaseData.assets.find((a) => a.name.toLowerCase().endsWith('.apk'));

  if (!versionAsset || !isAllowedUpdateDownloadUrl(versionAsset.browser_download_url, source.repo)) {
    return {
      ...baseResult,
      status: source.unverified ? 'not_found' : 'malformed',
      message: source.unverified ? 'No release published yet' : 'No valid version metadata attached.',
      publishedAt: releaseData.published_at || undefined,
    };
  }

  let versionInfo: ValidatedVersionJson;
  try {
    const verRes = await fetchImpl(versionAsset.browser_download_url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (verRes.status === 404) {
      return { ...baseResult, status: 'not_found', message: 'No release published yet' };
    }
    if (verRes.status === 403 || verRes.status === 429) {
      return {
        ...baseResult,
        status: 'rate_limited',
        message: 'GitHub rate limit reached. Try again later.',
      };
    }
    if (!verRes.ok) {
      return { ...baseResult, status: 'error', message: 'Could not download release details.' };
    }
    const verText = await readTextWithLimit(verRes, MAX_VERSION_JSON_BYTES);
    if (!verText) throw new Error('VERSION_TOO_LARGE');
    versionInfo = VersionJsonSchema.parse(JSON.parse(verText));
  } catch {
    logger.warn('network', 'UPDATE_BAD_VERSION', `Malformed version.json (${source.id})`, {
      appId: source.id,
    });
    return { ...baseResult, status: 'malformed', message: 'Invalid version metadata.' };
  }

  const downloadUrl =
    apkAsset && isAllowedUpdateDownloadUrl(apkAsset.browser_download_url, source.repo)
      ? apkAsset.browser_download_url
      : undefined;

  if (apkAsset && !downloadUrl) {
    logger.warn('network', 'UPDATE_BLOCKED_URL', `Blocked untrusted APK download URL (${source.id})`, {
      appId: source.id,
    });
  }

  const updateAvailable =
    Boolean(source.self) &&
    installed !== null &&
    Boolean(downloadUrl) &&
    isUpdateAvailable(installed.versionCode, versionInfo.versionCode);

  return {
    ...baseResult,
    status: 'ok',
    latestVersionName: versionInfo.versionName,
    latestVersionCode: versionInfo.versionCode,
    apkFile: versionInfo.apkFile,
    apkSizeBytes: apkAsset?.size,
    sha256: versionInfo.sha256.toLowerCase(),
    builtAt: versionInfo.builtAt,
    publishedAt: releaseData.published_at || versionInfo.builtAt,
    notes: sanitizePlainNotes(versionInfo.notes || releaseData.body || ''),
    downloadUrl,
    updateAvailable,
  };
}

export async function runUpdateCheck(options?: {
  force?: boolean;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<{ snapshot: UpdateCheckSnapshot | null; skippedReason?: string }> {
  const isNative = Capacitor.isNativePlatform();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const now = options?.now ?? Date.now();
  const existing = loadUpdateCache();

  const gate = shouldRunUpdateCheck({
    cache: existing,
    now,
    force: Boolean(options?.force),
    isNative,
    isOnline,
  });

  if (!gate.run) {
    return { snapshot: existing, skippedReason: gate.reason };
  }

  const installed = await getInstalledAppInfo();
  const fetchImpl = options?.fetchImpl ?? fetch;

  const apps = await Promise.all(
    UPDATE_SOURCES.map((source) => fetchSingleAppUpdate(source, installed, fetchImpl, now))
  );

  const snapshot: UpdateCheckSnapshot = {
    checkedAt: now,
    lastAttemptAt: now,
    installed,
    apps,
  };
  saveUpdateCache(snapshot);

  const selfUpdate = apps.find((a) => a.id === SELF_UPDATE_SOURCE.id);
  logger.info('network', 'UPDATE_CHECK_DONE', 'Completed Android update check', {
    status: selfUpdate?.status || 'unknown',
    available: selfUpdate?.updateAvailable ? 1 : 0,
  });

  return { snapshot };
}

export function getSelfUpdateEntry(snapshot: UpdateCheckSnapshot | null): CheckedAppUpdate | null {
  if (!snapshot) return null;
  return snapshot.apps.find((a) => a.self || a.id === SELF_UPDATE_SOURCE.id) ?? null;
}
