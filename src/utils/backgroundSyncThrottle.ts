import { SyncStatusBannerState } from '../types/sync';

export const BACKGROUND_SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000;

export interface BackgroundSyncThrottleInput {
  isConnected: boolean;
  dataChangedSinceLastSync: boolean;
  lastSyncedAt?: string | number | null;
  nowMs: number;
  isSyncing?: boolean;
  isOnline?: boolean;
  needsReconnect?: boolean;
  minIntervalMs?: number;
}

export interface BackgroundSyncThrottleDecision {
  shouldSync: boolean;
  reason:
    | 'ok'
    | 'not_connected'
    | 'needs_reconnect'
    | 'already_syncing'
    | 'offline'
    | 'no_changes'
    | 'throttled';
  remainingMs: number;
}

export function parseLastSyncMs(lastSyncedAt?: string | number | null): number {
  if (typeof lastSyncedAt === 'number' && Number.isFinite(lastSyncedAt) && lastSyncedAt > 0) {
    return lastSyncedAt;
  }
  if (typeof lastSyncedAt === 'string' && lastSyncedAt.trim().length > 0) {
    const parsed = Date.parse(lastSyncedAt);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function evaluateBackgroundSyncThrottle(
  input: BackgroundSyncThrottleInput
): BackgroundSyncThrottleDecision {
  const minIntervalMs =
    typeof input.minIntervalMs === 'number' && input.minIntervalMs >= 0
      ? input.minIntervalMs
      : BACKGROUND_SYNC_MIN_INTERVAL_MS;

  if (!input.isConnected) {
    return { shouldSync: false, reason: 'not_connected', remainingMs: 0 };
  }
  if (input.needsReconnect) {
    return { shouldSync: false, reason: 'needs_reconnect', remainingMs: 0 };
  }
  if (input.isSyncing) {
    return { shouldSync: false, reason: 'already_syncing', remainingMs: 0 };
  }
  if (input.isOnline === false) {
    return { shouldSync: false, reason: 'offline', remainingMs: 0 };
  }
  if (!input.dataChangedSinceLastSync) {
    return { shouldSync: false, reason: 'no_changes', remainingMs: 0 };
  }

  const lastMs = parseLastSyncMs(input.lastSyncedAt);
  if (lastMs <= 0) {
    return { shouldSync: true, reason: 'ok', remainingMs: 0 };
  }

  const elapsedMs = Math.max(0, input.nowMs - lastMs);
  if (elapsedMs < minIntervalMs) {
    return {
      shouldSync: false,
      reason: 'throttled',
      remainingMs: minIntervalMs - elapsedMs,
    };
  }

  return { shouldSync: true, reason: 'ok', remainingMs: 0 };
}

export function shouldRunBackgroundSync(input: BackgroundSyncThrottleInput): boolean {
  return evaluateBackgroundSyncThrottle(input).shouldSync;
}

export function formatShortRelativeSyncTime(iso?: string | null, nowMs: number = Date.now()): string {
  const ms = parseLastSyncMs(iso);
  if (ms <= 0) return 'Never';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatSyncStatusSummary(
  banner: SyncStatusBannerState,
  lastSyncedAt?: string | null,
  needsReconnect = false,
  nowMs: number = Date.now()
): {
  label: string;
  tone: 'idle' | 'syncing' | 'ok' | 'error';
} {
  if (needsReconnect) {
    return { label: 'Reconnect Google', tone: 'error' };
  }
  if (banner.status === 'syncing') {
    return { label: 'Syncing…', tone: 'syncing' };
  }
  if (banner.status === 'backing_up') {
    return { label: 'Backing up…', tone: 'syncing' };
  }
  const effectiveTime = banner.lastSyncedAt || lastSyncedAt || null;
  if (banner.status === 'error') {
    const timePart = effectiveTime ? ` · ${formatShortRelativeSyncTime(effectiveTime, nowMs)}` : '';
    return { label: `Sync error${timePart}`, tone: 'error' };
  }
  if (effectiveTime) {
    return { label: `Synced ${formatShortRelativeSyncTime(effectiveTime, nowMs)}`, tone: 'ok' };
  }
  return { label: 'Not synced', tone: 'idle' };
}
