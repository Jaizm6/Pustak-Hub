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

export function triggerUnifiedSyncNow(providerOverride?: ActiveProviderId, manual = false): void {
  window.dispatchEvent(
    new CustomEvent('pustak-trigger-sync', {
      detail: { providerOverride, manual },
    })
  );
}

export function triggerUnifiedBackupNow(providerOverride?: ActiveProviderId, manual = false): void {
  window.dispatchEvent(
    new CustomEvent('pustak-trigger-backup', {
      detail: { providerOverride, manual },
    })
  );
}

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
  const debounceTimerRef = useRef<number | null>(null);
  const suppressNextDebounceRef = useRef(false);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'drop_guard'; provider: ActiveProviderId }
    | { kind: 'missing_remote'; provider: ActiveProviderId }
    | null
  >(null);
  const [showRemovedNotice, setShowRemovedNotice] = useState<boolean>(() => {
    cleanupRemovedProviderConfig();
    return hasPendingRemovedProviderNotice();
  });

  const buildPayload = useCallback((): PustakSyncPayload => {
    const s = latestStateRef.current;
    return {
      version: 1,
      updatedAt: new Date().toISOString(),
      deviceId: getOrCreateDeviceId(),
      books: s.books.map(stripHeavyAssetsForSync),
      shelves: s.shelves,
      vocabWords: s.vocabWords,
      readingGoal: s.readingGoal,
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
      onStatusChange({ status: 'syncing', lastMessage: `Syncing · ${targetProvider}` });

      try {
        const localPayload = buildPayload();
        const { mergedPayload } = await syncWithProvider(targetProvider, localPayload, {
          syncPassphrase: syncRules.syncPassphrase,
          bypassDropGuard: Boolean(oneShot?.bypassDropGuard),
          confirmMissingRemote: Boolean(oneShot?.confirmMissingRemote),
        });
        setPendingAction(null);
        suppressNextDebounceRef.current = true;
        await onApplyMergedPayload(mergedPayload);
        const nowIso = new Date().toISOString();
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
        if (rawMsg === 'SYNC_PASSPHRASE_REQUIRED' || rawMsg === 'SYNC_PASSPHRASE_INVALID') {
          const friendly =
            rawMsg === 'SYNC_PASSPHRASE_INVALID'
              ? 'Incorrect Sync Passphrase for Google Drive pushtakhub-sync.enc.'
              : 'Enter your Sync Passphrase to encrypt/decrypt Google Drive sync.';
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: friendly }));
          onStatusChange({ status: 'error', lastMessage: friendly });
          window.dispatchEvent(
            new CustomEvent('pustak-sync-passphrase-needed', {
              detail: { invalid: rawMsg === 'SYNC_PASSPHRASE_INVALID' },
            })
          );
          showToast(friendly);
        } else if (rawMsg === 'Sync stopped to protect your library') {
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: rawMsg }));
          onStatusChange({ status: 'error', lastMessage: rawMsg });
          setPendingAction({ kind: 'drop_guard', provider: targetProvider });
          showToast(rawMsg);
        } else if (rawMsg === 'SYNC_REMOTE_MISSING_CONFIRM') {
          const msg = 'Remote file is missing, upload your local library?';
          updateProviderStatus(targetProvider, (prev) => ({ ...prev, lastError: msg }));
          onStatusChange({ status: 'error', lastMessage: msg });
          setPendingAction({ kind: 'missing_remote', provider: targetProvider });
          showToast(msg);
        } else {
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
            updateProviderStatus(dest, (prev) => ({
              ...prev,
              lastError: err?.message || 'Backup failed',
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

  // Debounced Push-on-Edit (~3s)
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    if (suppressNextDebounceRef.current) {
      suppressNextDebounceRef.current = false;
      return;
    }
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

  // Pull on Startup, Window Focus, Visibility Change & Configurable Background Interval
  useEffect(() => {
    const startupTimer = window.setTimeout(() => {
      void executeSync(undefined, false);
    }, 1200);

    const handleFocus = () => {
      void executeSync(undefined, false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void executeSync(undefined, false);
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    let intervalId: number | null = null;
    const setupInterval = () => {
      if (intervalId) window.clearInterval(intervalId);
      const rules = loadSyncRules();
      const ms = Math.max(1, rules.checkIntervalMinutes || 2) * 60_000;
      intervalId = window.setInterval(() => {
        void executeSync(undefined, false);
      }, ms);
    };
    setupInterval();

    const handleConfigChange = () => setupInterval();
    window.addEventListener('pustak-sync-config-updated', handleConfigChange);

    return () => {
      window.clearTimeout(startupTimer);
      if (intervalId) window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pustak-sync-config-updated', handleConfigChange);
    };
  }, [executeSync]);

  // 60-Second Scheduled Multi-Destination Backup Watcher
  useEffect(() => {
    const checkBackupSchedule = () => {
      const rules = loadBackupRules();
      if (rules.schedule === 'manual') return;
      if (rules.nextScheduledBackupAt && Date.now() >= rules.nextScheduledBackupAt) {
        void executeBackup(undefined, false);
      }
    };

    const backupTimer = window.setInterval(checkBackupSchedule, 60_000);
    return () => window.clearInterval(backupTimer);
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

  if (!pendingAction && !showRemovedNotice) return null;

  const isDropGuard = pendingAction?.kind === 'drop_guard';
  return (
    <>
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
