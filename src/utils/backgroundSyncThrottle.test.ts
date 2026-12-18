import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_SYNC_MIN_INTERVAL_MS,
  evaluateBackgroundSyncThrottle,
  formatSyncStatusSummary,
  shouldRunBackgroundSync,
} from './backgroundSyncThrottle';

describe('backgroundSyncThrottle', () => {
  const baseNow = Date.parse('2026-12-18T12:00:00.000Z');

  it('blocks background sync when disconnected, needing reconnect, syncing, offline, or unchanged', () => {
    expect(
      evaluateBackgroundSyncThrottle({
        isConnected: false,
        dataChangedSinceLastSync: true,
        lastSyncedAt: null,
        nowMs: baseNow,
      })
    ).toEqual({ shouldSync: false, reason: 'not_connected', remainingMs: 0 });

    expect(
      evaluateBackgroundSyncThrottle({
        isConnected: true,
        needsReconnect: true,
        dataChangedSinceLastSync: true,
        lastSyncedAt: null,
        nowMs: baseNow,
      })
    ).toEqual({ shouldSync: false, reason: 'needs_reconnect', remainingMs: 0 });

    expect(
      evaluateBackgroundSyncThrottle({
        isConnected: true,
        isSyncing: true,
        dataChangedSinceLastSync: true,
        lastSyncedAt: null,
        nowMs: baseNow,
      })
    ).toEqual({ shouldSync: false, reason: 'already_syncing', remainingMs: 0 });

    expect(
      evaluateBackgroundSyncThrottle({
        isConnected: true,
        isOnline: false,
        dataChangedSinceLastSync: true,
        lastSyncedAt: null,
        nowMs: baseNow,
      })
    ).toEqual({ shouldSync: false, reason: 'offline', remainingMs: 0 });

    expect(
      evaluateBackgroundSyncThrottle({
        isConnected: true,
        dataChangedSinceLastSync: false,
        lastSyncedAt: baseNow - 60 * 60_000,
        nowMs: baseNow,
      })
    ).toEqual({ shouldSync: false, reason: 'no_changes', remainingMs: 0 });
  });

  it('throttles background sync inside the 10-minute window and allows it at >= 10 minutes', () => {
    const nineMin59 = baseNow - (BACKGROUND_SYNC_MIN_INTERVAL_MS - 1_000);
    const blocked = evaluateBackgroundSyncThrottle({
      isConnected: true,
      dataChangedSinceLastSync: true,
      lastSyncedAt: new Date(nineMin59).toISOString(),
      nowMs: baseNow,
    });
    expect(blocked.shouldSync).toBe(false);
    expect(blocked.reason).toBe('throttled');
    expect(blocked.remainingMs).toBe(1_000);

    const exactlyTenMin = baseNow - BACKGROUND_SYNC_MIN_INTERVAL_MS;
    expect(
      shouldRunBackgroundSync({
        isConnected: true,
        dataChangedSinceLastSync: true,
        lastSyncedAt: new Date(exactlyTenMin).toISOString(),
        nowMs: baseNow,
      })
    ).toBe(true);
  });

  it('allows immediate background sync when connected with changes and never synced before', () => {
    expect(
      shouldRunBackgroundSync({
        isConnected: true,
        dataChangedSinceLastSync: true,
        lastSyncedAt: null,
        nowMs: baseNow,
      })
    ).toBe(true);
  });

  it('formats Home and Settings sync status summary clearly', () => {
    expect(formatSyncStatusSummary({ status: 'syncing' }, null, false, baseNow)).toEqual({
      label: 'Syncing…',
      tone: 'syncing',
    });
    expect(formatSyncStatusSummary({ status: 'error' }, null, true, baseNow)).toEqual({
      label: 'Reconnect Google',
      tone: 'error',
    });
    expect(
      formatSyncStatusSummary(
        { status: 'synced', lastSyncedAt: new Date(baseNow - 5 * 60_000).toISOString() },
        null,
        false,
        baseNow
      )
    ).toEqual({
      label: 'Synced 5m ago',
      tone: 'ok',
    });
    expect(
      formatSyncStatusSummary(
        { status: 'error', lastSyncedAt: new Date(baseNow - 2 * 60_000).toISOString() },
        null,
        false,
        baseNow
      )
    ).toEqual({
      label: 'Sync error · 2m ago',
      tone: 'error',
    });
  });
});
