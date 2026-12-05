import React, { useState, useRef, useEffect } from 'react';
import {
  Cloud,
  HardDrive,
  Send,
  Globe,
  FolderSync,
  Database,
  MoreHorizontal,
  Check,
  RefreshCw,
  Archive,
  DownloadCloud,
  Unplug,
  Sliders,
} from 'lucide-react';
import { ActiveProviderId, ProviderStatus } from '../types/sync';
import { formatRelativeTime } from '../utils/syncStorage';
import type { ProviderDescriptor } from '../utils/syncProviders';

interface SyncProviderRowProps {
  descriptor: ProviderDescriptor;
  status: ProviderStatus;
  isActiveAutoSync: boolean;
  onConnect: () => void;
  onSyncProvider: () => void;
  onBackupProvider: () => void;
  onOpenSyncRules: () => void;
  onOpenBackupRules: () => void;
  onRestoreFromCloud: () => void;
  onDisconnect: () => void;
}

function getProviderIcon(id: ActiveProviderId) {
  switch (id) {
    case 'gdrive':
      return { Icon: HardDrive, bg: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
    case 'dropbox':
      return { Icon: Cloud, bg: 'bg-blue-500/15 text-blue-400 border-blue-500/30' };
    case 'telegram':
      return { Icon: Send, bg: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30' };
    case 'webdav':
      return { Icon: Globe, bg: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30' };
    case 'local_folder':
      return { Icon: FolderSync, bg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
    case 'mega':
      return { Icon: Cloud, bg: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    case 's3':
      return { Icon: Database, bg: 'bg-purple-500/15 text-purple-400 border-purple-500/30' };
  }
}

export const SyncProviderRow: React.FC<SyncProviderRowProps> = ({
  descriptor,
  status,
  isActiveAutoSync,
  onConnect,
  onSyncProvider,
  onBackupProvider,
  onOpenSyncRules,
  onOpenBackupRules,
  onRestoreFromCloud,
  onDisconnect,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const { Icon, bg } = getProviderIcon(descriptor.id);

  // DISCONNECTED ROW
  if (!status.connected) {
    return (
      <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${bg}`}>
              <Icon className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-xs text-[var(--text)]">{descriptor.name}</div>
              <div className="text-[10px] text-[var(--text3)] truncate">{descriptor.subtitle}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onConnect}
            className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface3)] hover:bg-[var(--amber)] hover:text-[var(--amber-contrast)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold shrink-0 cursor-pointer transition-colors"
          >
            Connect
          </button>
        </div>
      </div>
    );
  }

  // CONNECTED ROW (360px safe — never truncates provider name)
  const syncLabel = status.lastSyncedAt ? `Synced ${formatRelativeTime(status.lastSyncedAt)}` : 'Ready';
  const accountText = status.accountLabel || descriptor.subtitle;

  return (
    <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl space-y-2 relative">
      {/* Top Line: Full width for [Logo] Full Name + Badge + Subtitle on left, ✓ Connected + [···] on right */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${bg}`}>
            <Icon className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-xs text-[var(--text)] whitespace-nowrap">
                {descriptor.name}
              </span>
              {isActiveAutoSync && (
                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-md bg-[var(--amber)]/15 text-[var(--amber)] border border-[var(--amber)]/30 whitespace-nowrap">
                  Auto-sync
                </span>
              )}
            </div>
            <div className="text-[10px] text-[var(--text3)] truncate mt-0.5">
              {accountText} · {syncLabel}
            </div>
            {status.lastError && (
              <div className="text-[10px] text-red-400 truncate mt-0.5">{status.lastError}</div>
            )}
          </div>
        </div>

        {/* Right: Connected badge + overflow menu (+ inline Sync/Backup on sm+) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 mr-1">
            <button
              type="button"
              onClick={onSyncProvider}
              className="m3-press h-7.5 px-3 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Sync</span>
            </button>
            <button
              type="button"
              onClick={onBackupProvider}
              className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Archive className="w-3 h-3 text-[var(--amber)]" />
              <span>Backup</span>
            </button>
          </div>

          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/12 border border-emerald-500/25 px-2 py-1 rounded-lg whitespace-nowrap">
            <Check className="w-3 h-3" />
            <span>Connected</span>
          </span>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={`More options for ${descriptor.name}`}
              className="m3-press w-7.5 h-7.5 rounded-lg bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] flex items-center justify-center cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div className="m3-animate-in absolute right-0 top-9 z-40 w-44 bg-[var(--surface)] border border-[var(--border2)] rounded-xl shadow-2xl p-1 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSyncRules();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Sync rules…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenBackupRules();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <span>Backup rules…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRestoreFromCloud();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--surface2)] text-[var(--text)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <DownloadCloud className="w-3.5 h-3.5 text-sky-400" />
                  <span>Restore from cloud</span>
                </button>
                {descriptor.id !== 'local_folder' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDisconnect();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-red-500/10 text-red-400 flex items-center gap-2 text-left cursor-pointer"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile (<640px): Compact [Sync] & [Backup] neatly aligned at pl-12 right below subtitle */}
      <div className="flex sm:hidden items-center gap-2 pl-12 pt-0.5">
        <button
          type="button"
          onClick={onSyncProvider}
          className="m3-press h-7.5 px-3 rounded-lg bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Sync</span>
        </button>
        <button
          type="button"
          onClick={onBackupProvider}
          className="m3-press h-7.5 px-3 rounded-lg bg-[var(--surface3)] hover:bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Archive className="w-3 h-3 text-[var(--amber)]" />
          <span>Backup</span>
        </button>
      </div>
    </div>
  );
};
