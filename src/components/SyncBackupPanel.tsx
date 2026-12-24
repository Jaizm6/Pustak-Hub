import React, { useState, useEffect } from 'react';
import {
  RefreshCw,
  Sliders,
  Archive,
  ChevronDown,
  ChevronUp,
  Lock,
  X,
  User as UserIcon,
  Copy,
  Check,
  HelpCircle,
} from 'lucide-react';
import {
  ActiveProviderId,
  BackupRules,
  ProviderStatusMap,
  PustakSyncPayload,
  SyncRules,
  SyncStatusBannerState,
} from '../types/sync';
import { useAuth } from '../context/AuthContext';
import {
  getActiveGoogleClientId,
  getCurrentOrigin,
  getGoogleNeedsReconnect,
  mapGoogleAuthError,
  signInWithGoogleOAuth,
  signOutGoogleSession,
} from '../lib/googleOAuth';
import {
  formatRelativeTime,
  loadBackupRules,
  loadBackupSnapshots,
  loadProviderStatuses,
  loadSyncRules,
  saveBackupRules,
  saveSyncRules,
  updateProviderStatus,
} from '../utils/syncStorage';
import { PROVIDER_CATALOG, restoreFromProvider } from '../utils/syncProviders';
import {
  triggerUnifiedBackupNow,
  triggerUnifiedSyncNow,
} from '../utils/syncEvents';
import { SyncProviderRow } from './SyncProviderRow';
import { SyncRulesModal } from './SyncRulesModal';
import { BackupRulesModal } from './BackupRulesModal';
import { ProviderConnectModal } from './ProviderConnectModal';

interface SyncBackupPanelProps {
  syncBanner: SyncStatusBannerState;
  onOpenCloudSignIn: () => void;
  onApplyMergedPayload: (payload: PustakSyncPayload) => void | Promise<void>;
  showToast: (msg: string) => void;
}

export const SyncBackupPanel: React.FC<SyncBackupPanelProps> = ({
  syncBanner,
  onOpenCloudSignIn,
  onApplyMergedPayload,
  showToast,
}) => {
  const { user } = useAuth();

  const [syncRules, setSyncRules] = useState<SyncRules>(() => loadSyncRules());
  const [backupRules, setBackupRules] = useState<BackupRules>(() => loadBackupRules());
  const [providerStatuses, setProviderStatuses] = useState<ProviderStatusMap>(() =>
    loadProviderStatuses()
  );
  const [snapshotsByProvider, setSnapshotsByProvider] = useState(() => loadBackupSnapshots());

  const [isSyncRulesOpen, setIsSyncRulesOpen] = useState(false);
  const [isBackupRulesOpen, setIsBackupRulesOpen] = useState(false);
  const [connectingProvider, setConnectingProvider] = useState<ActiveProviderId | null>(null);
  const [showAdvancedS3, setShowAdvancedS3] = useState(false);
  const [showGdriveHelp, setShowGdriveHelp] = useState(false);
  const [copiedOrigin, setCopiedOrigin] = useState(false);
  const [reconnectState, setReconnectState] = useState(() => getGoogleNeedsReconnect());
  const [gdriveError, setGdriveError] = useState<string | null>(null);

  // Sync Passphrase prompt for E2EE pushtakhub-sync.enc on Google Drive
  const [passphrasePrompt, setPassphrasePrompt] = useState<{
    value: string;
    error?: string;
    triggerSyncAfter?: boolean;
  } | null>(null);

  // Decrypt prompt when restoring an encrypted snapshot
  const [restorePasswordPrompt, setRestorePasswordPrompt] = useState<{
    providerId: ActiveProviderId;
    password: string;
    error?: string;
  } | null>(null);

  // Sync Google Drive provider profile metadata (never accessToken) when AuthContext session updates
  useEffect(() => {
    if (user?.email) {
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        connected: true,
        accountLabel: user.email,
        credentials: {
          ...prev.credentials,
          gdriveEmail: user.email,
          gdriveName: user.displayName,
          gdriveExpiresAt: user.expiresAt,
        },
      }));
    }
    setReconnectState(getGoogleNeedsReconnect());
  }, [user]);

  useEffect(() => {
    const refresh = () => {
      setSyncRules(loadSyncRules());
      setBackupRules(loadBackupRules());
      setProviderStatuses(loadProviderStatuses());
      setSnapshotsByProvider(loadBackupSnapshots());
      setReconnectState(getGoogleNeedsReconnect());
    };
    const onPassphraseNeeded = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setPassphrasePrompt({
        value: loadSyncRules().syncPassphrase || '',
        error: detail.invalid
          ? 'Incorrect Sync Passphrase. Enter the passphrase used to encrypt pushtakhub-sync.enc.'
          : undefined,
        triggerSyncAfter: true,
      });
    };

    window.addEventListener('pustak-sync-config-updated', refresh);
    window.addEventListener('pustak-google-session-updated', refresh);
    window.addEventListener('pustak-google-reconnect-needed', refresh);
    window.addEventListener('pustak-sync-passphrase-needed', onPassphraseNeeded);
    return () => {
      window.removeEventListener('pustak-sync-config-updated', refresh);
      window.removeEventListener('pustak-google-session-updated', refresh);
      window.removeEventListener('pustak-google-reconnect-needed', refresh);
      window.removeEventListener('pustak-sync-passphrase-needed', onPassphraseNeeded);
    };
  }, []);

  const activeDescriptor =
    syncRules.activeProvider !== 'none'
      ? PROVIDER_CATALOG.find((p) => p.id === syncRules.activeProvider)
      : null;

  const activeLastSync =
    syncRules.activeProvider !== 'none'
      ? providerStatuses[syncRules.activeProvider]?.lastSyncedAt
      : syncBanner.lastSyncedAt;

  const topStatusTitle = activeDescriptor
    ? `Auto-sync · ${activeDescriptor.name}`
    : 'Auto-sync · Off';

  const topStatusSubtitle =
    syncBanner.status === 'syncing'
      ? 'Syncing silently…'
      : syncBanner.status === 'backing_up'
        ? 'Writing rotating snapshot…'
        : activeLastSync
          ? `Synced ${formatRelativeTime(activeLastSync)} · Silent merge`
          : activeDescriptor
            ? 'Ready · Silent LWW merge'
            : 'Choose a provider in Sync Rules';

  const handleConnectProvider = async (id: ActiveProviderId) => {
    if (id === 'gdrive') {
      try {
        setGdriveError(null);
        showToast('Opening Google OAuth…');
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
        const currentRules = loadSyncRules();
        if (currentRules.activeProvider === 'none') {
          const nextRules: SyncRules = { ...currentRules, activeProvider: 'gdrive' };
          saveSyncRules(nextRules);
          setSyncRules(nextRules);
        }
        setProviderStatuses(loadProviderStatuses());
        setReconnectState({ needed: false, reason: null });
        showToast(`Google Drive connected (${session.email}) ✓`);

        // Prompt for Sync Passphrase if not yet configured for pushtakhub-sync.enc E2EE
        if (!currentRules.syncPassphrase || currentRules.syncPassphrase.length < 4) {
          setPassphrasePrompt({ value: '', triggerSyncAfter: false });
        }
      } catch (err: unknown) {
        const friendly = mapGoogleAuthError(err);
        setGdriveError(friendly);
        setShowGdriveHelp(true);
        showToast(friendly);
      }
      return;
    }

    setConnectingProvider(id);
  };

  const handleDisconnectProvider = async (id: ActiveProviderId) => {
    if (id === 'gdrive') {
      await signOutGoogleSession();
    }

    updateProviderStatus(id, (prev) => ({
      ...prev,
      connected: false,
      lastError: null,
      credentials: {},
    }));

    if (syncRules.activeProvider === id) {
      const nextRules: SyncRules = { ...syncRules, activeProvider: 'none' };
      saveSyncRules(nextRules);
      setSyncRules(nextRules);
    }

    setProviderStatuses(loadProviderStatuses());
    showToast('Provider disconnected');
  };

  const handleRestoreFromCloud = async (id: ActiveProviderId, password?: string) => {
    try {
      const payload = await restoreFromProvider(id, password);
      await onApplyMergedPayload(payload);
      setRestorePasswordPrompt(null);
      showToast(`Restored ${payload.books.length} books cleanly from cloud ✓`);
    } catch (err: any) {
      const msg = err?.message || 'Restore failed';
      if (msg.toLowerCase().includes('aes-256-gcm') || msg.toLowerCase().includes('decrypt') || msg.toLowerCase().includes('passphrase')) {
        setRestorePasswordPrompt({
          providerId: id,
          password: password || '',
          error: password ? 'Incorrect encryption passphrase.' : undefined,
        });
      } else {
        showToast(msg);
      }
    }
  };

  const handleSavePassphrase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrasePrompt) return;
    const clean = passphrasePrompt.value.trim();
    if (clean.length < 4) {
      setPassphrasePrompt({
        ...passphrasePrompt,
        error: 'Sync Passphrase must be at least 4 characters.',
      });
      return;
    }
    const next: SyncRules = { ...loadSyncRules(), syncPassphrase: clean };
    saveSyncRules(next);
    setSyncRules(next);
    const shouldSync = passphrasePrompt.triggerSyncAfter;
    setPassphrasePrompt(null);
    showToast('E2EE Sync Passphrase saved ✓');
    if (shouldSync) {
      triggerUnifiedSyncNow('gdrive', true);
    }
  };

  const primaryProviders = PROVIDER_CATALOG.filter((p) => !p.isAdvanced);
  const advancedProviders = PROVIDER_CATALOG.filter((p) => p.isAdvanced);

  const totalSnapshotsSaved = Object.values(snapshotsByProvider).reduce(
    (sum, list) => sum + (list?.length || 0),
    0
  );

  return (
    <div className="space-y-3">
      {/* GOOGLE ACCOUNT PROFILE STRIP */}
      <div className="px-3.5 py-2.5 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt="Google Avatar"
              className="w-7 h-7 rounded-full border border-[var(--amber)] shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
              <UserIcon className="w-3.5 h-3.5" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--text)] truncate">
              {user ? user.displayName || user.email : 'Google Account'}
            </div>
            <div className="text-[10px] text-[var(--text3)] truncate">
              {user ? user.email : 'Sign in with Google for AppData E2EE sync'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenCloudSignIn}
          className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--amber)] text-xs font-semibold shrink-0 cursor-pointer"
        >
          {user ? 'Profile' : 'Sign In'}
        </button>
      </div>

      {/* Explicit Reconnect Google prompt (never silent failure) */}
      {reconnectState.needed && providerStatuses.gdrive?.connected && (
        <div
          role="alert"
          className="px-3.5 py-2.5 bg-amber-500/10 border border-amber-500/35 rounded-2xl flex items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <div className="text-xs font-bold text-[var(--text)]">Reconnect Google</div>
            <div className="text-[10.5px] text-[var(--text2)] leading-snug">
              Google Drive session expired. Automatic backup is paused until you reconnect.
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleConnectProvider('gdrive')}
            className="m3-press h-8 px-3 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold shrink-0 cursor-pointer"
          >
            Reconnect
          </button>
        </div>
      )}

      {/* TOP AUTO-SYNC & RULES CARD (360px Safe Mobile-First Alignment) */}
      <div className="p-3.5 bg-gradient-to-br from-[var(--surface2)] to-[var(--surface3)] border border-[var(--border)] rounded-2xl space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--amber)]/15 text-[var(--amber)] flex items-center justify-center shrink-0">
              <RefreshCw
                className={`w-4 h-4 ${
                  syncBanner.status === 'syncing' ? 'animate-spin' : ''
                }`}
              />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs text-[var(--text)] truncate">
                {topStatusTitle}
              </div>
              <div className="text-[10px] text-[var(--text2)] truncate">
                {topStatusSubtitle}
              </div>
            </div>
          </div>

          {/* Right controls: Desktop shows all 3 inline; Mobile (<640px) shows only [Sync now] on Row 1 */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsSyncRulesOpen(true)}
              className="hidden sm:inline-flex m3-press h-7.5 px-2.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold items-center gap-1 cursor-pointer"
            >
              <Sliders className="w-3 h-3 text-[var(--amber)]" />
              <span>Sync Rules</span>
            </button>
            <button
              type="button"
              onClick={() => setIsBackupRulesOpen(true)}
              className="hidden sm:inline-flex m3-press h-7.5 px-2.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold items-center gap-1 cursor-pointer"
            >
              <Archive className="w-3 h-3 text-[var(--amber)]" />
              <span>Backup Rules</span>
            </button>
            <button
              type="button"
              onClick={() => triggerUnifiedSyncNow(undefined, true)}
              disabled={syncBanner.status === 'syncing'}
              className="m3-press h-7.5 px-3 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync now</span>
            </button>
          </div>
        </div>

        {/* Mobile (<640px) Row 2: [Sync Rules] and [Backup Rules] aligned at pl-10 */}
        <div className="flex sm:hidden items-center gap-2 pl-10">
          <button
            type="button"
            onClick={() => setIsSyncRulesOpen(true)}
            className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3 h-3 text-[var(--amber)]" />
            <span>Sync Rules</span>
          </button>
          <button
            type="button"
            onClick={() => setIsBackupRulesOpen(true)}
            className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Archive className="w-3 h-3 text-[var(--amber)]" />
            <span>Backup Rules</span>
          </button>
        </div>

        <div className="flex items-center justify-between text-[10px] text-[var(--text3)] pt-1 border-t border-[var(--border)]/60">
          <span>
            Backups: <strong className="text-[var(--text2)]">{backupRules.destinations.length}</strong>{' '}
            target{backupRules.destinations.length !== 1 ? 's' : ''} ·{' '}
            {backupRules.schedule === 'manual' ? 'Manual' : `Every ${backupRules.schedule}`}
          </span>
          <span className="font-mono">{totalSnapshotsSaved} rotating snapshots</span>
        </div>
      </div>

      {/* UNIFIED 7-PROVIDER LIST */}
      <div className="space-y-2">
        {primaryProviders.map((descriptor) => {
          const status = providerStatuses[descriptor.id];
          const currentOrigin = descriptor.id === 'gdrive' ? getCurrentOrigin() : '';
          const publicClientId = descriptor.id === 'gdrive' ? getActiveGoogleClientId() : '';
          return (
            <React.Fragment key={descriptor.id}>
              <SyncProviderRow
                descriptor={descriptor}
                status={status}
                isActiveAutoSync={syncRules.activeProvider === descriptor.id}
                onConnect={() => void handleConnectProvider(descriptor.id)}
                onSyncProvider={() => triggerUnifiedSyncNow(descriptor.id, true)}
                onBackupProvider={() => triggerUnifiedBackupNow(descriptor.id, true)}
                onOpenSyncRules={() => setIsSyncRulesOpen(true)}
                onOpenBackupRules={() => setIsBackupRulesOpen(true)}
                onRestoreFromCloud={() => void handleRestoreFromCloud(descriptor.id)}
                onDisconnect={() => void handleDisconnectProvider(descriptor.id)}
              />

              {descriptor.id === 'gdrive' && (
                <div
                  data-gdrive-signin-help="true"
                  className="rounded-xl bg-[var(--surface2)]/65 border border-[var(--border)] overflow-hidden text-[11px]"
                >
                  <button
                    type="button"
                    aria-expanded={showGdriveHelp}
                    onClick={() => setShowGdriveHelp((v) => !v)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left font-semibold text-[var(--text2)] hover:bg-[var(--surface2)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
                      <span>Sign-in help</span>
                    </span>
                    {showGdriveHelp ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>

                  {showGdriveHelp && (
                    <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-[var(--border)]/60 text-[var(--text2)]">
                      {gdriveError && (
                        <div
                          role="alert"
                          className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-[10.5px] leading-snug"
                        >
                          {gdriveError}
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold text-[var(--text3)]">
                          Current origin
                        </div>
                        <div className="flex items-center gap-1.5">
                          <code
                            data-gdrive-current-origin="true"
                            className="flex-1 min-w-0 truncate px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px] text-[var(--text)]"
                          >
                            {currentOrigin || 'Unavailable'}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentOrigin) return;
                              void navigator.clipboard?.writeText(currentOrigin);
                              setCopiedOrigin(true);
                              showToast('Origin copied');
                              setTimeout(() => setCopiedOrigin(false), 1800);
                            }}
                            aria-label="Copy current origin"
                            className="m3-press min-h-[30px] px-2.5 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--amber)] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {copiedOrigin ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedOrigin ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold text-[var(--text3)]">
                          Public OAuth client ID
                        </div>
                        <code
                          data-gdrive-client-id="true"
                          className="block truncate px-2 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px] text-[var(--text)]"
                        >
                          {publicClientId}
                        </code>
                      </div>

                      <ol className="list-decimal pl-4 space-y-1 text-[10.5px] leading-relaxed text-[var(--text2)]">
                        <li>
                          Add this origin to <strong>Authorized JavaScript origins</strong> on your
                          Web OAuth client in Google Cloud Console.
                        </li>
                        <li>
                          For the Android APK, create an Android OAuth client with package{' '}
                          <code className="font-mono text-[var(--text)]">com.jaiz.pustakhub</code>{' '}
                          and your signing SHA-1 in the same project.
                        </li>
                        <li>
                          Add your Google account as a test user (or publish the OAuth consent
                          screen).
                        </li>
                      </ol>

                      <div className="text-[10px] text-[var(--text3)]">
                        Scope requested: <code className="font-mono">drive.appdata</code> only (hidden app folder).
                      </div>
                    </div>
                  )}
                </div>
              )}
            </React.Fragment>
          );
        })}

        {/* Collapsible Advanced S3 / MinIO */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowAdvancedS3((v) => !v)}
            className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)]/60 hover:bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-between text-[11px] font-semibold text-[var(--text2)] cursor-pointer"
          >
            <span>Advanced Storage (S3 / MinIO / R2)</span>
            {showAdvancedS3 ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showAdvancedS3 && (
            <div className="mt-2 space-y-2 m3-animate-in">
              {advancedProviders.map((descriptor) => {
                const status = providerStatuses[descriptor.id];
                return (
                  <SyncProviderRow
                    key={descriptor.id}
                    descriptor={descriptor}
                    status={status}
                    isActiveAutoSync={syncRules.activeProvider === descriptor.id}
                    onConnect={() => void handleConnectProvider(descriptor.id)}
                    onSyncProvider={() => triggerUnifiedSyncNow(descriptor.id, true)}
                    onBackupProvider={() => triggerUnifiedBackupNow(descriptor.id, true)}
                    onOpenSyncRules={() => setIsSyncRulesOpen(true)}
                    onOpenBackupRules={() => setIsBackupRulesOpen(true)}
                    onRestoreFromCloud={() => void handleRestoreFromCloud(descriptor.id)}
                    onDisconnect={() => void handleDisconnectProvider(descriptor.id)}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Sync Passphrase Prompt Modal (for E2EE pushtakhub-sync.enc) */}
      {passphrasePrompt && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm">
          <form
            onSubmit={handleSavePassphrase}
            className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[24px] w-full max-w-sm p-4 space-y-3 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-[var(--text)]">
                <Lock className="w-4 h-4 text-[var(--amber)]" />
                <span>Set E2EE Sync Passphrase</span>
              </div>
              <button
                type="button"
                onClick={() => setPassphrasePrompt(null)}
                className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-[var(--text2)] leading-relaxed">
              Your library is encrypted locally (PBKDF2 + AES-GCM 256-bit) before syncing to{' '}
              <code className="text-[var(--amber)]">pushtakhub-sync.enc</code> in Drive App Data.
            </p>
            {passphrasePrompt.error && (
              <div className="p-2 rounded-lg bg-red-500/10 text-red-400 text-[11px]">
                {passphrasePrompt.error}
              </div>
            )}
            <input
              type="password"
              autoFocus
              required
              value={passphrasePrompt.value}
              onChange={(e) =>
                setPassphrasePrompt({ ...passphrasePrompt, value: e.target.value })
              }
              placeholder="Enter Sync Passphrase (min 4 characters)"
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPassphrasePrompt(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--surface2)] text-[var(--text2)] cursor-pointer"
              >
                Later
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
              >
                Save & Encrypt
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Encrypted Restore Password Modal */}
      {restorePasswordPrompt && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRestoreFromCloud(
                restorePasswordPrompt.providerId,
                restorePasswordPrompt.password
              );
            }}
            className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[24px] w-full max-w-sm p-4 space-y-3 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm text-[var(--text)]">
                <Lock className="w-4 h-4 text-[var(--amber)]" />
                <span>Decrypt Cloud Snapshot</span>
              </div>
              <button
                type="button"
                onClick={() => setRestorePasswordPrompt(null)}
                className="p-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {restorePasswordPrompt.error && (
              <div className="p-2 rounded-lg bg-red-500/10 text-red-400 text-[11px]">
                {restorePasswordPrompt.error}
              </div>
            )}
            <input
              type="password"
              autoFocus
              required
              value={restorePasswordPrompt.password}
              onChange={(e) =>
                setRestorePasswordPrompt({ ...restorePasswordPrompt, password: e.target.value })
              }
              placeholder="Enter AES-256-GCM passphrase"
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestorePasswordPrompt(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[var(--surface2)] text-[var(--text2)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[var(--amber)] text-[var(--amber-contrast)] font-bold cursor-pointer"
              >
                Decrypt & Restore
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rules Modals */}
      <SyncRulesModal
        isOpen={isSyncRulesOpen}
        onClose={() => setIsSyncRulesOpen(false)}
        rules={syncRules}
        providerStatuses={providerStatuses}
        onSaveRules={(next) => {
          saveSyncRules(next);
          setSyncRules(next);
          showToast(
            next.activeProvider === 'none'
              ? 'Auto-sync paused'
              : `Active auto-sync set to ${
                  PROVIDER_CATALOG.find((p) => p.id === next.activeProvider)?.name || next.activeProvider
                }`
          );
        }}
      />

      <BackupRulesModal
        isOpen={isBackupRulesOpen}
        onClose={() => setIsBackupRulesOpen(false)}
        rules={backupRules}
        providerStatuses={providerStatuses}
        onSaveRules={(next) => {
          saveBackupRules(next);
          setBackupRules(next);
          showToast('Backup schedule & rules saved');
        }}
        showToast={showToast}
      />

      <ProviderConnectModal
        providerId={connectingProvider}
        initialCredentials={
          connectingProvider ? providerStatuses[connectingProvider]?.credentials || {} : {}
        }
        onClose={() => setConnectingProvider(null)}
        onSaveConnection={(providerId, accountLabel, credentials) => {
          const updated = updateProviderStatus(providerId, (prev) => ({
            ...prev,
            connected: true,
            accountLabel,
            lastError: null,
            credentials,
          }));
          setProviderStatuses(updated);
          showToast(`Connected ${PROVIDER_CATALOG.find((p) => p.id === providerId)?.name || providerId} ✓`);
        }}
        showToast={showToast}
      />
    </div>
  );
};
