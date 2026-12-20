import React, { useEffect, useRef, useCallback, useState } from 'react';
import { Book, ReadingGoal, Shelf, ThemeMode, VocabWord } from '../types/book';
import { ActiveProviderId, PustakSyncPayload, SyncStatusBannerState } from '../types/sync';
import {
  cleanupRemovedProviderConfig,
  computeNextScheduledBackupAt,
  dismissRemovedProviderNotice,
  getOrCreateDeviceId,
  hasPendingRemovedProviderNotice,
  loadBackupRules,
  loadProviderStatuses,
  loadSyncRules,
  saveBackupRules,
  updateProviderStatus,
} from '../utils/syncStorage';
import { computePayloadHash } from '../utils/cryptoBackup';
import { backupToProvider, syncWithProvider } from '../utils/syncProviders';
import { prepareBooksForJsonExport, stripHeavyAssetsForSync } from '../utils/storage';
import {
  ensureBookTimestamp,
  ensureShelfTimestamp,
  ensureVocabTimestamp,
} from '../utils/syncMerge';
import { getReadingActivityList } from '../utils/readingActivity';
import {
  BACKGROUND_SYNC_MIN_INTERVAL_MS,
  formatShortRelativeSyncTime,
  shouldRunBackgroundSync,
} from '../utils/backgroundSyncThrottle';
import {
  getGoogleNeedsReconnect,
  GOOGLE_RECONNECT_REQUIRED_ERROR,
  isNativeCapacitorAndroid,
  signInWithGoogleOAuth,
} from '../lib/googleOAuth';
import { logger } from '../utils/logger';

interface CoordinatorProps {
  books: Book[];
  shelves: Shelf[];
  vocabWords: VocabWord[];
  readingGoal: ReadingGoal;
  theme: ThemeMode;
  appLogoId?: string;
  onApplyMergedPayload: (merged: PustakSyncPayload) => void | Promise<void>;
  onStatusChange: (status: SyncStatusBannerState) => void;
  showToast: (msg: string) => void;
}

export { triggerUnifiedSyncNow, triggerUnifiedBackupNow } from '../utils/syncEvents';

async function isNetworkAllowed(rule: 'any' | 'wifi'): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (rule === 'any') return true;
  const conn = (navigator as any)?.connection;
  if (!conn || !conn.type) return true; // Browser doesn't expose connection.type -> allow
  return conn.type === 'wifi' || conn.type === 'ethernet';
}

async function isChargingAllowed(onlyWhileCharging: boolean): Promise<boolean> {
  if (!onlyWhileCharging) return true;
  try {
    const getBattery = (navigator as any)?.getBattery;
    if (typeof getBattery === 'function') {
      const battery = await getBattery.call(navigator);
      return Boolean(battery?.charging);
    }
  } catch {}
  return true;
}

export const UnifiedSyncBackupCoordinator: React.FC<CoordinatorProps> = ({
  books,
  shelves,
  vocabWords,
  readingGoal,
  theme,
  appLogoId,
  onApplyMergedPayload,
  onStatusChange,
  showToast,
}) => {
  const latestStateRef = useRef({ books, shelves, vocabWords, readingGoal, theme, appLogoId });
  latestStateRef.current = { books, shelves, vocabWords, readingGoal, theme, appLogoId };

  const isFirstMountRef = useRef(true);
  const isSyncingRef = useRef(false);
  const isBackingUpRef = useRef(false);
  const dataChangedSinceLastSyncRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const suppressNextDebounceRef = useRef(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'drop_guard'; provider: ActiveProviderId }
    | { kind: 'missing_remote'; provider: ActiveProviderId }
    | null
  >(null);
  const [reconnectNeeded, setReconnectNeeded] = useState<boolean>(
    () => getGoogleNeedsReconnect().needed
  );
  const [reconnecting, setReconnecting] = useState(false);
  const [showRemovedNotice, setShowRemovedNotice] = useState<boolean>(() => {
    cleanupRemovedProviderConfig();
    return hasPendingRemovedProviderNotice();
  });

  // Seed Home/Settings sync status from last saved provider timestamp on mount
  useEffect(() => {
    const rules = loadSyncRules();
    const statuses = loadProviderStatuses();
    const active = rules.activeProvider !== 'none' ? rules.activeProvider : statuses.gdrive?.connected ? 'gdrive' : null;
    if (!active) return;
    const st = statuses[active];
    if (active === 'gdrive' && getGoogleNeedsReconnect().needed) {
      onStatusChange({
        status: 'error',
        lastSyncedAt: st?.lastSyncedAt,
        lastMessage: 'Reconnect Google',
      });
      return;
    }
    if (st?.lastError) {
      onStatusChange({
        status: 'error',
        lastSyncedAt: st.lastSyncedAt,
        lastMessage: st.lastError,
      });
    } else if (st?.lastSyncedAt) {
      onStatusChange({
        status: 'synced',
        lastSyncedAt: st.lastSyncedAt,
        lastMessage: `Synced ${formatShortRelativeSyncTime(st.lastSyncedAt)}`,
      });
    }
  }, [onStatusChange]);

  const buildPayload = useCallback((): PustakSyncPayload => {
    const s = latestStateRef.current;
    return {
      version: 2,
      updatedAt: new Date().toISOString(),
      deviceId: getOrCreateDeviceId(),
      books: s.books.map((b) => stripHeavyAssetsForSync(ensureBookTimestamp(b))),
      shelves: s.shelves.map((shelf) => ensureShelfTimestamp(shelf)),
      vocabWords: s.vocabWords.map((v) => ensureVocabTimestamp(v)),
      readingGoal: s.readingGoal,
      readingActivity: getReadingActivityList(),
      theme: s.theme,
      appLogoId: s.appLogoId,
    };
  }, []);

  const executeSync = useCallback(
    async (
      providerOverride?: ActiveProviderId,
      manual = false,
      oneShot?: { bypassDropGuard?: boolean; confirmMissingRemote?: boolean }
    ) => {
      if (isSyncingRef.current) return;
      const syncRules = loadSyncRules();
      const targetProvider = providerOverride || (syncRules.activeProvider !== 'none' ? syncRules.activeProvider : null);
      if (!targetProvider) {
        if (manual) showToast('Select an Active Auto-Sync Provider in Sync Rules first.');
        return;
      }

      const statuses = loadProviderStatuses();
      if (!statuses[targetProvider]?.connected) {
        if (manual) showToast(`Connect ${targetProvider} before syncing.`);
        return;
      }

      if (!manual && !(await isNetworkAllowed(syncRules.network))) {
        return;
      }

      isSyncingRef.current = true;
      const syncStart = Date.now();
      onStatusChange({ status: 'syncing', lastMessage: `Syncing · ${targetProvider}` });

      try {
        const localPayload = buildPayload();
        const { mergedPayload } = await syncWithProvider(targetProvider, localPayload, {
          syncPassphrase: syncRules.syncPassphrase,
          bypassDropGuard: Boolean(oneShot?.bypassDropGuard),
          confirmMissingRemote: Boolean(oneShot?.confirmMissingRemote),
        });
        setPendingAction(null);
        setReconnectNeeded(false);
        dataChangedSinceLastSyncRef.current = false;
        suppressNextDebounceRef.current = true;
        await onApplyMergedPayload(mergedPayload);
        const nowIso = new Date().toISOString();
        logger.info('sync', 'SYNC_OK', `Sync completed with ${targetProvider}`, {
          provider: targetProvider,
          booksCount: mergedPayload.books.length,
          shelvesCount: mergedPayload.shelves.length,
          vocabCount: mergedPayload.vocabWords.length,
          durationMs: Math.max(0, Date.now() - syncStart),
        });
        onStatusChange({
          status: 'synced',
          lastSyncedAt: nowIso,
          lastMessage: 'Synced just now · Silent merge',
        });
        if (manual) {
          showToast('Synced cleanly with silent merge ✓');
        }
      } catch (err: any) {
        const rawMsg = err?.message || 'Sync error';
        const durationMs = Math.max(0, Date.now() - syncStart);
        if (rawMsg === GOOGLE_RECONNECT_REQUIRED_ERROR) {
          const msg = 'Reconnect Google to resume Drive backup.';
          setReconnectNeeded(true);
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: msg }));
          onStatusChange({
            status: 'error',
            lastSyncedAt: loadProviderStatuses()[targetProvider]?.lastSyncedAt,
            lastMessage: 'Reconnect Google',
          });
          showToast(msg);
        } else if (rawMsg === 'SYNC_PASSPHRASE_REQUIRED' || rawMsg === 'SYNC_PASSPHRASE_INVALID') {
          const friendly =
            rawMsg === 'SYNC_PASSPHRASE_INVALID'
              ? 'Incorrect Sync Passphrase for Google Drive pushtakhub-sync.enc.'
              : 'Enter your Sync Passphrase to encrypt/decrypt Google Drive sync.';
          logger.warn('sync', rawMsg, `Sync paused: ${rawMsg}`, { provider: targetProvider, durationMs });
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: friendly }));
          onStatusChange({ status: 'error', lastMessage: friendly });
          window.dispatchEvent(
            new CustomEvent('pustak-sync-passphrase-needed', {
              detail: { invalid: rawMsg === 'SYNC_PASSPHRASE_INVALID' },
            })
          );
          showToast(friendly);
        } else if (rawMsg === 'Sync stopped to protect your library') {
          logger.warn('sync', 'SYNC_DROP_GUARD', rawMsg, { provider: targetProvider, durationMs });
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: rawMsg }));
          onStatusChange({ status: 'error', lastMessage: rawMsg });
          setPendingAction({ kind: 'drop_guard', provider: targetProvider });
          showToast(rawMsg);
        } else if (rawMsg === 'SYNC_REMOTE_MISSING_CONFIRM') {
          const msg = 'Remote file is missing, upload your local library?';
          logger.warn('sync', 'SYNC_REMOTE_MISSING', msg, { provider: targetProvider, durationMs });
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: msg }));
          onStatusChange({ status: 'error', lastMessage: msg });
          setPendingAction({ kind: 'missing_remote', provider: targetProvider });
          showToast(msg);
        } else {
          const isAuth = /auth|token|unauthorized|401|sign\s*in/i.test(rawMsg);
          logger.error('sync', isAuth ? 'SYNC_AUTH_EXPIRED' : 'SYNC_FAIL', rawMsg, {
            provider: targetProvider,
            durationMs,
          });
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: rawMsg }));
          onStatusChange({ status: 'error', lastMessage: rawMsg });
          showToast(rawMsg);
        }
      } finally {
        isSyncingRef.current = false;
      }
    },
    [buildPayload, onApplyMergedPayload, onStatusChange, showToast]
  );

  const executeBackup = useCallback(
    async (providerOverride?: ActiveProviderId, manual = false) => {
      if (isBackingUpRef.current) return;
      const backupRules = loadBackupRules();
      const statuses = loadProviderStatuses();

      if (!manual) {
        if (!(await isNetworkAllowed(backupRules.network))) return;
        if (!(await isChargingAllowed(backupRules.onlyWhileCharging))) return;
      }

      const targets: ActiveProviderId[] = providerOverride
        ? [providerOverride]
        : backupRules.destinations.filter((id) => statuses[id]?.connected);

      if (targets.length === 0) {
        if (manual) showToast('No connected backup destinations selected.');
        return;
      }

      isBackingUpRef.current = true;
      const backupStart = Date.now();
      onStatusChange({ status: 'backing_up', lastMessage: 'Creating snapshot backup...' });

      try {
        const basePayload = buildPayload();
        const backupBooks = await prepareBooksForJsonExport(latestStateRef.current.books);
        const payload: PustakSyncPayload = { ...basePayload, books: backupBooks };
        const currentHash = await computePayloadHash(payload);

        let createdCount = 0;
        let skippedCount = 0;

        for (const dest of targets) {
          try {
            const res = await backupToProvider(dest, payload, backupRules, {
              force: manual,
              triggerDownloadIfNoHandle: manual && dest === 'local_folder',
            });
            if (res.skippedUnchanged) skippedCount++;
            else if (res.snapshot) createdCount++;
          } catch (err: any) {
            const errMsg = err?.message || 'Backup failed';
            logger.error('sync', 'BACKUP_FAIL', errMsg, { provider: dest });
            updateProviderStatus(dest, (prev) => ({
              ...prev,
              lastError: errMsg,
            }));
          }
        }

        const nextRules = {
          ...backupRules,
          lastBackupHash: createdCount > 0 ? currentHash : backupRules.lastBackupHash,
          lastBackupAt: createdCount > 0 ? new Date().toISOString() : backupRules.lastBackupAt,
          nextScheduledBackupAt: computeNextScheduledBackupAt(
            backupRules.schedule,
            backupRules.dailyTime
          ),
        };
        saveBackupRules(nextRules);

        logger.info('sync', 'BACKUP_OK', `Backup run finished (${createdCount} created, ${skippedCount} unchanged)`, {
          count: createdCount,
          durationMs: Math.max(0, Date.now() - backupStart),
        });
        onStatusChange({ status: 'synced', lastMessage: 'Backup check complete' });
        if (manual) {
          if (createdCount > 0) {
            showToast(`Saved rotating backup snapshot to ${createdCount} destination${createdCount > 1 ? 's' : ''} ✓`);
          } else if (skippedCount > 0) {
            showToast('No changes since last backup snapshot.');
          }
        }
      } finally {
        isBackingUpRef.current = false;
      }
    },
    [buildPayload, onStatusChange, showToast]
  );

  // Track local changes & debounced push-on-edit
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    if (suppressNextDebounceRef.current) {
      suppressNextDebounceRef.current = false;
      return;
    }
    dataChangedSinceLastSyncRef.current = true;
    const rules = loadSyncRules();
    if (!rules.autoSyncOnEdit || rules.activeProvider === 'none') return;

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void executeSync(undefined, false);
    }, 3000);

    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    };
  }, [books, shelves, vocabWords, readingGoal, theme, appLogoId, executeSync]);

  // Trigger throttled safe sync when app goes to background (data changed + >10 min since last sync)
  const maybeRunBackgroundSync = useCallback(() => {
    const syncRules = loadSyncRules();
    const statuses = loadProviderStatuses();
    const targetProvider: ActiveProviderId | null =
      syncRules.activeProvider !== 'none'
        ? syncRules.activeProvider
        : statuses.gdrive?.connected && syncRules.syncPassphrase && syncRules.syncPassphrase.length >= 4
          ? 'gdrive'
          : null;
    if (!targetProvider) return;

    const status = statuses[targetProvider];
    const allowed = shouldRunBackgroundSync({
      isConnected: Boolean(status?.connected),
      dataChangedSinceLastSync: dataChangedSinceLastSyncRef.current,
      lastSyncedAt: status?.lastSyncedAt,
      nowMs: Date.now(),
      isSyncing: isSyncingRef.current,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      needsReconnect: targetProvider === 'gdrive' && getGoogleNeedsReconnect().needed,
      minIntervalMs: BACKGROUND_SYNC_MIN_INTERVAL_MS,
    });
    if (allowed) {
      void executeSync(targetProvider, false);
    }
  }, [executeSync]);

  // Pull on Startup, Window Focus, Visibility Change, Capacitor App State & Configurable Interval
  useEffect(() => {
    const startupTimer = window.setTimeout(() => {
      if (document.visibilityState !== 'hidden') {
        void executeSync(undefined, false);
      }
    }, 1200);

    let intervalId: number | null = null;
    const clearSyncInterval = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };
    const setupInterval = () => {
      clearSyncInterval();
      if (document.visibilityState === 'hidden') return;
      const rules = loadSyncRules();
      const ms = Math.max(1, rules.checkIntervalMinutes || 2) * 60_000;
      intervalId = window.setInterval(() => {
        if (document.visibilityState !== 'hidden') {
          void executeSync(undefined, false);
        }
      }, ms);
    };
    setupInterval();

    const handleFocus = () => {
      if (document.visibilityState !== 'hidden') {
        void executeSync(undefined, false);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clearSyncInterval();
        maybeRunBackgroundSync();
      } else {
        setupInterval();
        void executeSync(undefined, false);
      }
    };
    const handleConfigChange = () => setupInterval();

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pustak-sync-config-updated', handleConfigChange);

    // Native Android appStateChange listener (@capacitor/app, dynamically imported)
    let appListenerHandle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;
    if (isNativeCapacitorAndroid()) {
      void import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('appStateChange', ({ isActive }) => {
            if (!isActive) {
              clearSyncInterval();
              maybeRunBackgroundSync();
            } else {
              setupInterval();
              void executeSync(undefined, false);
            }
          })
        )
        .then((handle) => {
          if (cancelled) {
            void handle.remove();
          } else {
            appListenerHandle = handle;
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.clearTimeout(startupTimer);
      clearSyncInterval();
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pustak-sync-config-updated', handleConfigChange);
      if (appListenerHandle) {
        void appListenerHandle.remove();
      }
    };
  }, [executeSync, maybeRunBackgroundSync]);

  // 60-Second Scheduled Multi-Destination Backup Watcher (paused when hidden)
  useEffect(() => {
    const checkBackupSchedule = () => {
      if (document.visibilityState === 'hidden') return;
      const rules = loadBackupRules();
      if (rules.schedule === 'manual') return;
      if (rules.nextScheduledBackupAt && Date.now() >= rules.nextScheduledBackupAt) {
        void executeBackup(undefined, false);
      }
    };

    let backupTimer: number | null = null;
    const armTimer = () => {
      if (backupTimer !== null) {
        window.clearInterval(backupTimer);
        backupTimer = null;
      }
      if (document.visibilityState !== 'hidden') {
        backupTimer = window.setInterval(checkBackupSchedule, 60_000);
      }
    };
    const onVisibilityChange = () => {
      armTimer();
      if (document.visibilityState === 'visible') {
        checkBackupSchedule();
      }
    };
    armTimer();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (backupTimer !== null) window.clearInterval(backupTimer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [executeBackup]);

  // Imperative UI Event Listeners
  useEffect(() => {
    const onSyncEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      void executeSync(detail.providerOverride, Boolean(detail.manual));
    };
    const onBackupEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      void executeBackup(detail.providerOverride, Boolean(detail.manual));
    };
    window.addEventListener('pustak-trigger-sync', onSyncEvent);
    window.addEventListener('pustak-trigger-backup', onBackupEvent);
    return () => {
      window.removeEventListener('pustak-trigger-sync', onSyncEvent);
      window.removeEventListener('pustak-trigger-backup', onBackupEvent);
    };
  }, [executeSync, executeBackup]);

  // Listen for Google token refresh failure events so Reconnect prompt is never silent
  useEffect(() => {
    const onReconnectNeeded = () => {
      setReconnectNeeded(true);
      onStatusChange({
        status: 'error',
        lastSyncedAt: loadProviderStatuses().gdrive?.lastSyncedAt,
        lastMessage: 'Reconnect Google',
      });
    };
    const onSessionUpdated = () => {
      setReconnectNeeded(getGoogleNeedsReconnect().needed);
    };
    window.addEventListener('pustak-google-reconnect-needed', onReconnectNeeded);
    window.addEventListener('pustak-google-session-updated', onSessionUpdated);
    return () => {
      window.removeEventListener('pustak-google-reconnect-needed', onReconnectNeeded);
      window.removeEventListener('pustak-google-session-updated', onSessionUpdated);
    };
  }, [onStatusChange]);

  const handleReconnectGoogle = async () => {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      const session = await signInWithGoogleOAuth({
        includeDriveAppData: true,
        prompt: 'select_account',
      });
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        connected: true,
        accountLabel: session.email,
        lastError: null,
        credentials: {
          ...prev.credentials,
          gdriveEmail: session.email,
          gdriveName: session.displayName,
          gdriveExpiresAt: session.expiresAt,
        },
      }));
      setReconnectNeeded(false);
      showToast(`Reconnected Google Drive (${session.email}) ✓`);
      void executeSync('gdrive', true);
    } catch (err: any) {
      showToast(err?.message || 'Google reconnection cancelled or failed.');
    } finally {
      setReconnecting(false);
    }
  };

  if (!pendingAction && !showRemovedNotice && !reconnectNeeded) return null;

  const isDropGuard = pendingAction?.kind === 'drop_guard';
  return (
    <>
      {reconnectNeeded && loadProviderStatuses().gdrive?.connected && (
        <div
          role="alert"
          className="fixed bottom-20 sm:bottom-4 left-4 right-4 sm:right-auto z-[120] max-w-sm rounded-2xl border border-amber-500/40 bg-[var(--surface)] p-4 shadow-2xl text-[var(--text)]"
        >
          <p className="text-sm font-semibold">Reconnect Google</p>
          <p className="mt-1 text-xs text-[var(--text2)]">
            Your Google Drive session expired and automatic backup is paused. Reconnect to keep syncing safely.
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setReconnectNeeded(false)}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
            >
              Later
            </button>
            <button
              type="button"
              disabled={reconnecting}
              onClick={() => void handleReconnectGoogle()}
              className="px-3 py-1.5 rounded-lg bg-[var(--amber)] text-xs font-bold text-[var(--amber-contrast)] cursor-pointer disabled:opacity-60"
            >
              {reconnecting ? 'Connecting…' : 'Reconnect Google'}
            </button>
          </div>
        </div>
      )}
      {showRemovedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-[120] max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl text-[var(--text)]"
        >
          <p className="text-xs leading-relaxed text-[var(--text)]">
            Telegram sync was removed. Your library on this device is unchanged. Choose another sync provider in Settings.
          </p>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => {
                dismissRemovedProviderNotice();
                setShowRemovedNotice(false);
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--amber)] text-xs font-bold text-[var(--amber-contrast)] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {pendingAction && (
        <div
          role="alertdialog"
          aria-live="assertive"
          className="fixed bottom-4 right-4 z-[120] max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-2xl text-[var(--text)]"
        >
          <p className="text-sm font-semibold">
            {isDropGuard
              ? 'Sync stopped to protect your library'
              : 'Remote file is missing, upload your local library?'}
          </p>
          <p className="mt-1 text-xs text-[var(--text2)]">
            {isDropGuard
              ? 'This sync would reduce your live book count by more than 30%. Your local library was left untouched.'
              : 'This provider was synced before, but its remote sync file was not found.'}
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingAction(null)}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface2)] text-xs font-semibold text-[var(--text2)] hover:text-[var(--text)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                const { provider, kind } = pendingAction;
                setPendingAction(null);
                void executeSync(
                  provider,
                  true,
                  kind === 'drop_guard' ? { bypassDropGuard: true } : { confirmMissingRemote: true }
                );
              }}
              className="px-3 py-1.5 rounded-lg bg-[var(--amber)] text-xs font-bold text-[var(--amber-contrast)] cursor-pointer"
            >
              {isDropGuard ? 'Sync anyway' : 'Upload local library'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
