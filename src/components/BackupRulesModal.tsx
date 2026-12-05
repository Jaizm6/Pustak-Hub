import React, { useState, useEffect } from 'react';
import {
  X,
  Archive,
  FolderOpen,
  Lock,
  Wifi,
  BatteryCharging,
  Check,
  Clock,
} from 'lucide-react';
import {
  ActiveProviderId,
  BackupRules,
  BackupSchedule,
  ProviderStatusMap,
} from '../types/sync';
import { PROVIDER_CATALOG } from '../utils/syncProviders';
import {
  computeNextScheduledBackupAt,
  saveDirectoryHandle,
} from '../utils/syncStorage';
import { M3ShapeBadge } from './M3Shapes';

interface BackupRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: BackupRules;
  providerStatuses: ProviderStatusMap;
  onSaveRules: (next: BackupRules) => void;
  showToast: (msg: string) => void;
}

const SCHEDULE_OPTIONS: { id: BackupSchedule; label: string }[] = [
  { id: '6h', label: 'Every 6h' },
  { id: '12h', label: 'Every 12h' },
  { id: '24h', label: 'Every 24h' },
  { id: '48h', label: 'Every 48h' },
  { id: '7d', label: 'Every 7 days' },
  { id: 'manual', label: 'Manual' },
];

export const BackupRulesModal: React.FC<BackupRulesModalProps> = ({
  isOpen,
  onClose,
  rules,
  providerStatuses,
  onSaveRules,
  showToast,
}) => {
  const [draft, setDraft] = useState<BackupRules>(rules);

  useEffect(() => {
    if (isOpen) setDraft(rules);
  }, [isOpen, rules]);

  if (!isOpen) return null;

  const connectedProviders = PROVIDER_CATALOG.filter(
    (p) => providerStatuses[p.id]?.connected
  );

  const toggleDestination = (id: ActiveProviderId) => {
    const exists = draft.destinations.includes(id);
    const next = exists
      ? draft.destinations.filter((d) => d !== id)
      : [...draft.destinations, id];
    setDraft({ ...draft, destinations: next });
  };

  const handlePickLocalFolder = async () => {
    const picker = (window as any).showDirectoryPicker;
    if (typeof picker === 'function') {
      try {
        const handle = await picker({ mode: 'readwrite' });
        await saveDirectoryHandle('backup_folder', handle);
        setDraft({ ...draft, localFolderPath: handle.name || 'Documents/PustakHub/Backups' });
        showToast(`Linked local backup folder "${handle.name}"`);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    showToast('Folder picker restricted in this browser frame — browser download backups ready.');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: BackupRules = {
      ...draft,
      nextScheduledBackupAt: computeNextScheduledBackupAt(
        draft.schedule,
        draft.dailyTime
      ),
    };
    onSaveRules(updated);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-sm select-none">
      <form
        onSubmit={handleSave}
        className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <M3ShapeBadge shape="gem" className="w-8 h-8">
              <Archive className="w-4 h-4 text-[var(--amber)]" />
            </M3ShapeBadge>
            <div>
              <h3 className="font-bold text-sm text-[var(--text)]">History Backup Rules</h3>
              <p className="text-[10px] text-[var(--text3)]">
                Rotating snapshots (5 on Drive AppData · 4 on other providers)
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
          {/* Multi-Destination Checkboxes */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--amber)]">
              Backup Destinations (Simultaneous Multi-Target)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {connectedProviders.map((p) => {
                const checked = draft.destinations.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleDestination(p.id)}
                    className={`m3-press p-2.5 rounded-xl border flex items-center justify-between gap-2 text-left cursor-pointer ${
                      checked
                        ? 'bg-[var(--amber)]/12 border-[var(--amber)] text-[var(--text)] font-semibold'
                        : 'bg-[var(--surface2)] border-[var(--border)] text-[var(--text2)]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span
                      className={`w-4.5 h-4.5 rounded-md flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-[var(--amber)] text-[var(--amber-contrast)]'
                          : 'border border-[var(--border2)]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Local Backup Folder */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text2)]">
              <FolderOpen className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Local Backup Folder</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft.localFolderPath}
                onChange={(e) => setDraft({ ...draft, localFolderPath: e.target.value })}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono text-[11px] outline-none"
              />
              <button
                type="button"
                onClick={handlePickLocalFolder}
                className="m3-press px-3 py-2 rounded-xl bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--amber)] font-bold shrink-0 cursor-pointer"
              >
                Choose
              </button>
            </div>
          </div>

          {/* Schedule Interval & Chosen Time */}
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text2)]">
              <Clock className="w-3.5 h-3.5 text-[var(--amber)]" />
              <span>Backup Schedule</span>
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {SCHEDULE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, schedule: opt.id })}
                  className={`m3-press py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                    draft.schedule === opt.id
                      ? 'bg-[var(--amber)] text-[var(--amber-contrast)] border-[var(--amber)]'
                      : 'bg-[var(--surface2)] text-[var(--text2)] border-[var(--border)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {draft.schedule === '24h' && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)]">
                <span className="text-[11px] text-[var(--text2)] font-medium">Daily backup time</span>
                <input
                  type="time"
                  value={draft.dailyTime}
                  onChange={(e) => setDraft({ ...draft, dailyTime: e.target.value })}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
              </div>
            )}
          </div>

          {/* Toggles: Only if changed + AES-256 Encryption + Charging */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, onlyIfChanged: !draft.onlyIfChanged })}
              className="w-full p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-between cursor-pointer text-left"
            >
              <div>
                <div className="font-semibold text-[var(--text)]">Only if something changed</div>
                <div className="text-[10px] text-[var(--text3)]">Compare SHA-256 hash before writing snapshot</div>
              </div>
              <input type="checkbox" readOnly checked={draft.onlyIfChanged} className="accent-[var(--amber)]" />
            </button>

            <div className="p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] space-y-2">
              <button
                type="button"
                onClick={() =>
                  setDraft({ ...draft, encryptWithPassword: !draft.encryptWithPassword })
                }
                className="w-full flex items-center justify-between cursor-pointer text-left"
              >
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-[var(--amber)]" />
                  <div>
                    <div className="font-semibold text-[var(--text)]">Encrypt backups (AES-256-GCM)</div>
                    <div className="text-[10px] text-[var(--text3)]">Optional password lock for JSON snapshots</div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  readOnly
                  checked={draft.encryptWithPassword}
                  className="accent-[var(--amber)]"
                />
              </button>
              {draft.encryptWithPassword && (
                <input
                  type="password"
                  value={draft.encryptionPassword || ''}
                  onChange={(e) => setDraft({ ...draft, encryptionPassword: e.target.value })}
                  placeholder="Enter AES-256 backup password (min 4 chars)"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] focus:border-[var(--amber)] text-[var(--text)] outline-none"
                />
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setDraft({ ...draft, network: draft.network === 'any' ? 'wifi' : 'any' })
                }
                className="p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-between cursor-pointer text-left"
              >
                <span className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <Wifi className="w-3.5 h-3.5 text-[var(--amber)]" />
                  {draft.network === 'wifi' ? 'Wi-Fi only' : 'Any network'}
                </span>
                <span className="text-[10px] text-[var(--amber)] font-bold">Switch</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setDraft({ ...draft, onlyWhileCharging: !draft.onlyWhileCharging })
                }
                className="p-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-between cursor-pointer text-left"
              >
                <span className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                  <BatteryCharging className="w-3.5 h-3.5 text-[var(--amber)]" />
                  Only while charging
                </span>
                <input
                  type="checkbox"
                  readOnly
                  checked={draft.onlyWhileCharging}
                  className="accent-[var(--amber)]"
                />
              </button>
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
            Save Backup Rules
          </button>
        </div>
      </form>
    </div>
  );
};
