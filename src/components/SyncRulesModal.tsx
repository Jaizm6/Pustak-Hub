import React, { useState, useEffect } from 'react';
import { X, RefreshCw, Wifi, Clock, Sparkles, Lock } from 'lucide-react';
import {
  ProviderStatusMap,
  SyncIntervalMinutes,
  SyncProviderId,
  SyncRules,
} from '../types/sync';
import { PROVIDER_CATALOG } from '../utils/syncProviders';
import { M3ShapeBadge } from './M3Shapes';

interface SyncRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: SyncRules;
  providerStatuses: ProviderStatusMap;
  onSaveRules: (next: SyncRules) => void;
}

const INTERVAL_OPTIONS: SyncIntervalMinutes[] = [1, 2, 5, 15, 30, 60];

export const SyncRulesModal: React.FC<SyncRulesModalProps> = ({
  isOpen,
  onClose,
  rules,
  providerStatuses,
  onSaveRules,
}) => {
  const [draft, setDraft] = useState<SyncRules>(rules);

  useEffect(() => {
    if (isOpen) setDraft(rules);
  }, [isOpen, rules]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveRules(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-sm select-none">
      <form
        onSubmit={handleSave}
        className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <M3ShapeBadge shape="clover4" className="w-8 h-8">
              <RefreshCw className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div>
              <h3 className="font-bold text-sm text-[var(--text)]">Auto-Sync Rules</h3>
              <p className="text-[10px] text-[var(--text3)]">
                Silent Last-Write-Wins merge · Only 1 active provider
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
          {/* Active Auto-Sync Provider */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
              Active Auto-Sync Provider
            </label>
            <select
              value={draft.activeProvider}
              onChange={(e) =>
                setDraft({ ...draft, activeProvider: e.target.value as SyncProviderId })
              }
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-medium outline-none"
            >
              <option value="none">Off (Manual Sync Only)</option>
              {PROVIDER_CATALOG.map((p) => {
                const connected = providerStatuses[p.id]?.connected;
                return (
                  <option key={p.id} value={p.id} disabled={!connected}>
                    {p.name} {connected ? '· Connected' : '· Not connected'}
                  </option>
                );
              })}
            </select>
            <p className="text-[10px] text-[var(--text3)]">
              Only one provider runs live auto-sync at a time to eliminate split-brain conflicts.
            </p>
          </div>

          {/* Push on Edit Toggle */}
          <button
            type="button"
            onClick={() => setDraft({ ...draft, autoSyncOnEdit: !draft.autoSyncOnEdit })}
            className="w-full p-3 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <div className="font-semibold text-xs text-[var(--text)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--amber)]" />
                <span>Auto-sync on every edit</span>
              </div>
              <div className="text-[10px] text-[var(--text3)] mt-0.5">
                Debounces ~3s after creating, editing, or deleting books & shelves
              </div>
            </div>
            <div
              className={`w-10 h-5.5 rounded-full p-0.5 flex items-center transition-colors shrink-0 ${
                draft.autoSyncOnEdit ? 'bg-[var(--amber)] justify-end' : 'bg-[var(--surface3)] justify-start'
              }`}
            >
              <span
                className={`w-4.5 h-4.5 rounded-full ${
                  draft.autoSyncOnEdit ? 'bg-[var(--amber-contrast)]' : 'bg-[var(--text3)]'
                }`}
              />
            </div>
          </button>

          {/* Check Interval */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text2)]">
              <Clock className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Background Check Interval</span>
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {INTERVAL_OPTIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDraft({ ...draft, checkIntervalMinutes: mins })}
                  className={`m3-press py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    draft.checkIntervalMinutes === mins
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] border-[var(--amber)]'
                      : 'bg-[var(--surface2)] text-[var(--text2)] border-[var(--border)] hover:bg-[var(--surface3)]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Sync Passphrase (E2EE for pushtakhub-sync.enc) */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text2)]">
              <Lock className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Sync Passphrase (AES-256-GCM E2EE)</span>
            </label>
            <input
              type="password"
              value={draft.syncPassphrase || ''}
              onChange={(e) => setDraft({ ...draft, syncPassphrase: e.target.value })}
              placeholder="Passphrase to encrypt pushtakhub-sync.enc (min 4 chars)"
              className="w-full px-3 py-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] font-medium outline-none"
            />
            <p className="text-[10px] text-[var(--text3)]">
              Required for Google Drive AppData sync. Payloads are encrypted locally with PBKDF2 + AES-GCM 256-bit before upload.
            </p>
          </div>

          {/* Sync Network */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text2)]">
              <Wifi className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Sync Network</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['any', 'wifi'] as const).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => setDraft({ ...draft, network: net })}
                  className={`m3-press py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    draft.network === net
                      ? 'bg-[var(--amber)]/15 text-[var(--amber)] border-[var(--amber)]'
                      : 'bg-[var(--surface2)] text-[var(--text2)] border-[var(--border)]'
                  }`}
                >
                  {net === 'any' ? 'Any network (Wi-Fi / Mobile)' : 'Wi-Fi only'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-3.5 bg-[var(--surface2)] border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="m3-press px-4 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="m3-press px-5 py-2 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer"
          >
            Save Sync Rules
          </button>
        </div>
      </form>
    </div>
  );
};
