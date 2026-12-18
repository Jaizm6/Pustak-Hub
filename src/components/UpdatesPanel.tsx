import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  getReleasesPageUrl,
  SIBLING_UPDATE_SOURCES,
} from '../config/updateSources';
import {
  formatApkSize,
  getSelfUpdateEntry,
  UPDATES_ANDROID_ONLY_MESSAGE,
  type UpdateCheckSnapshot,
} from '../utils/updateChecker';
import { openExternalUrl } from '../utils/externalOpener';

interface UpdatesPanelProps {
  snapshot: UpdateCheckSnapshot | null;
  isChecking: boolean;
  statusMessage?: string | null;
  onCheckNow: () => void;
  showToast: (msg: string) => void;
}

function formatDateLabel(ts?: number | string): string {
  if (!ts) return 'Never';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(Date.parse(ts));
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatReleaseDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(Date.parse(iso));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const UpdatesPanel: React.FC<UpdatesPanelProps> = ({
  snapshot,
  isChecking,
  statusMessage,
  onCheckNow,
  showToast,
}) => {
  const [copiedSha, setCopiedSha] = useState(false);
  const isNative = Capacitor.isNativePlatform();
  const selfUpdate = getSelfUpdateEntry(snapshot);

  const handleCopySha = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedSha(true);
      showToast('SHA-256 copied to clipboard');
      setTimeout(() => setCopiedSha(false), 1800);
    } catch {
      showToast('Could not copy SHA-256');
    }
  };

  const handleOpenUpdate = async (url?: string) => {
    if (!url) return;
    const ok = await openExternalUrl(url);
    if (!ok) {
      showToast('Could not open download link');
    }
  };

  if (!isNative) {
    return (
      <div className="space-y-4">
        <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-5 space-y-2.5 shadow-2xs">
          <div className="flex items-center gap-2.5 text-[var(--text)]">
            <span className="w-9 h-9 rounded-full bg-[var(--surface2)] text-[var(--amber)] flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold">App Updates</h3>
              <p className="text-xs text-[var(--text3)]">{UPDATES_ANDROID_ONLY_MESSAGE}</p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="px-2 text-[11.5px] font-semibold text-[var(--amber)] tracking-wide">
            Jivan apps
          </div>
          <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--border)]/75 overflow-hidden shadow-2xs">
            {SIBLING_UPDATE_SOURCES.map((app) => (
              <div
                key={app.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text)]">{app.name}</div>
                  <div className="text-[11px] text-[var(--text3)]">{UPDATES_ANDROID_ONLY_MESSAGE}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenUpdate(getReleasesPageUrl(app.repo))}
                  className="m3-press h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text)] flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span>Open releases page</span>
                  <ExternalLink className="w-3 h-3 opacity-75" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Main Pustak Hub Updates Card */}
      <div className="space-y-2">
        <div className="px-2 text-[11.5px] font-semibold text-[var(--amber)] tracking-wide">
          Pustak Hub
        </div>
        <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3.5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-bold text-[var(--text)]">
                {selfUpdate?.updateAvailable
                  ? `Update available: v${selfUpdate.latestVersionName}`
                  : selfUpdate?.status === 'ok'
                    ? 'You are up to date'
                    : selfUpdate?.status === 'not_found'
                      ? 'No release published yet'
                      : 'Check for updates'}
              </div>
              <div className="text-xs text-[var(--text3)] tabular-nums">
                Installed:{' '}
                {snapshot?.installed
                  ? `v${snapshot.installed.versionName} (Build ${snapshot.installed.versionCode})`
                  : 'Unknown'}
              </div>
              {selfUpdate?.latestVersionName && (
                <div className="text-xs text-[var(--text3)] tabular-nums">
                  Latest: v{selfUpdate.latestVersionName} (Build {selfUpdate.latestVersionCode})
                  {selfUpdate.apkSizeBytes ? ` · ${formatApkSize(selfUpdate.apkSizeBytes)}` : ''}
                </div>
              )}
              <div className="text-[11px] text-[var(--text3)]">
                Last checked: {formatDateLabel(snapshot?.checkedAt)}
              </div>
            </div>

            <button
              type="button"
              onClick={onCheckNow}
              disabled={isChecking}
              className="m3-press h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{isChecking ? 'Checking…' : 'Check now'}</span>
            </button>
          </div>

          {(statusMessage || selfUpdate?.message) && (
            <div className="text-xs text-[var(--text2)] bg-[var(--surface2)]/70 rounded-xl px-3 py-2 border border-[var(--border)]/60">
              {statusMessage || selfUpdate?.message}
            </div>
          )}

          {selfUpdate?.notes && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text3)]">Release notes</div>
              <pre className="text-xs text-[var(--text2)] bg-[var(--surface2)]/60 border border-[var(--border)]/60 rounded-xl p-3 whitespace-pre-wrap break-words font-sans leading-relaxed">
                {selfUpdate.notes}
              </pre>
            </div>
          )}

          {selfUpdate?.sha256 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-[var(--text3)] flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>SHA-256 checksum</span>
              </div>
              <div className="flex items-center gap-2 bg-[var(--surface2)]/60 border border-[var(--border)]/60 rounded-xl px-3 py-2">
                <code className="text-[10.5px] font-mono text-[var(--text2)] truncate flex-1">
                  {selfUpdate.sha256}
                </code>
                <button
                  type="button"
                  onClick={() => handleCopySha(selfUpdate.sha256!)}
                  className="m3-press px-2 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[10.5px] font-semibold text-[var(--text)] flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedSha ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSha ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          {selfUpdate?.updateAvailable && selfUpdate.downloadUrl && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => handleOpenUpdate(selfUpdate.downloadUrl)}
                className="m3-press w-full h-10 px-4 rounded-full bg-[var(--amber)] hover:bg-[var(--amber-light)] text-[var(--amber-contrast)] text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  Update to v{selfUpdate.latestVersionName}
                  {selfUpdate.apkSizeBytes ? ` (${formatApkSize(selfUpdate.apkSizeBytes)})` : ''}
                </span>
              </button>
              <p className="text-[11px] text-[var(--text3)] text-center">
                Android may ask to allow installing from this browser once.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Sibling Jivan Apps */}
      <div className="space-y-2">
        <div className="px-2 text-[11.5px] font-semibold text-[var(--amber)] tracking-wide">
          Jivan apps
        </div>
        <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] divide-y divide-[var(--border)]/75 overflow-hidden shadow-2xs">
          {SIBLING_UPDATE_SOURCES.map((source) => {
            const entry = snapshot?.apps.find((a) => a.id === source.id);
            const dateLabel = formatReleaseDate(entry?.publishedAt || entry?.builtAt);
            const subtitle =
              entry?.status === 'ok' && entry.latestVersionName
                ? `v${entry.latestVersionName}${dateLabel ? ` · ${dateLabel}` : ''}`
                : entry?.message || 'No release published yet';
            return (
              <div
                key={source.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text)]">{source.name}</div>
                  <div className="text-[11px] text-[var(--text3)] truncate tabular-nums">
                    {subtitle}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenUpdate(getReleasesPageUrl(source.repo))}
                  className="m3-press h-8 px-3 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[11px] font-semibold text-[var(--text)] flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <span>Open releases page</span>
                  <ExternalLink className="w-3 h-3 opacity-75" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
