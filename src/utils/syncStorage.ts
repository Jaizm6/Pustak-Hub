import {
  ActiveProviderId,
  BackupRules,
  BackupSchedule,
  BackupSnapshotRecord,
  ProviderStatus,
  ProviderStatusMap,
  SyncRules,
} from '../types/sync';

const KEYS = {
  SYNC_RULES: 'pustak_sync_rules_v1',
  BACKUP_RULES: 'pustak_backup_rules_v1',
  PROVIDERS: 'pustak_provider_status_v1',
  SNAPSHOTS: 'pustak_backup_snapshots_v1',
  DEVICE_ID: 'pustak_device_id_v1',
  REMOVED_PROVIDER_NOTICE: 'pustak_removed_provider_notice_v1',
};

const DB_NAME = 'pustak_sync_handles_v1';
const HANDLE_STORE = 'dir_handles';

export const DEFAULT_SYNC_RULES: SyncRules = {
  activeProvider: 'none',
  autoSyncOnEdit: true,
  checkIntervalMinutes: 2,
  network: 'any',
  syncPassphrase: '',
};

export const DEFAULT_BACKUP_RULES: BackupRules = {
  destinations: ['local_folder'],
  schedule: '24h',
  dailyTime: '02:00',
  localFolderPath: 'Documents/PustakHub/Backups',
  onlyIfChanged: true,
  encryptWithPassword: false,
  encryptionPassword: '',
  network: 'any',
  onlyWhileCharging: false,
  lastBackupHash: undefined,
  lastBackupAt: undefined,
  nextScheduledBackupAt: null,
};

const ALL_PROVIDER_IDS: ActiveProviderId[] = [
  'gdrive',
  'dropbox',
  'webdav',
  'local_folder',
  'mega',
  's3',
];

export function cleanupRemovedProviderConfig(): boolean {
  let wasConfigured = false;
  try {
    const rawProviders = localStorage.getItem(KEYS.PROVIDERS);
    if (rawProviders) {
      const parsed = JSON.parse(rawProviders) as Record<string, any>;
      if (parsed && typeof parsed === 'object' && 'telegram' in parsed) {
        const removed = parsed.telegram;
        if (
          removed?.connected ||
          (removed?.credentials && Object.values(removed.credentials).some(Boolean))
        ) {
          wasConfigured = true;
        }
        delete parsed.telegram;
        localStorage.setItem(KEYS.PROVIDERS, JSON.stringify(parsed));
      }
    }

    const rawSyncRules = localStorage.getItem(KEYS.SYNC_RULES);
    if (rawSyncRules) {
      const parsed = JSON.parse(rawSyncRules) as Record<string, any>;
      if (parsed && typeof parsed === 'object' && parsed.activeProvider === 'telegram') {
        wasConfigured = true;
        parsed.activeProvider = 'none';
        localStorage.setItem(KEYS.SYNC_RULES, JSON.stringify(parsed));
      }
    }

    const rawBackupRules = localStorage.getItem(KEYS.BACKUP_RULES);
    if (rawBackupRules) {
      const parsed = JSON.parse(rawBackupRules) as Record<string, any>;
      if (parsed && Array.isArray(parsed.destinations) && parsed.destinations.includes('telegram')) {
        wasConfigured = true;
        parsed.destinations = parsed.destinations.filter((id: string) => id !== 'telegram');
        localStorage.setItem(KEYS.BACKUP_RULES, JSON.stringify(parsed));
      }
    }

    const rawSnapshots = localStorage.getItem(KEYS.SNAPSHOTS);
    if (rawSnapshots) {
      const parsed = JSON.parse(rawSnapshots) as Record<string, any>;
      if (parsed && typeof parsed === 'object' && 'telegram' in parsed) {
        delete parsed.telegram;
        localStorage.setItem(KEYS.SNAPSHOTS, JSON.stringify(parsed));
      }
    }

    if (wasConfigured && localStorage.getItem(KEYS.REMOVED_PROVIDER_NOTICE) !== 'dismissed') {
      localStorage.setItem(KEYS.REMOVED_PROVIDER_NOTICE, 'pending');
    }
  } catch {}
  return wasConfigured;
}

export function hasPendingRemovedProviderNotice(): boolean {
  try {
    return localStorage.getItem(KEYS.REMOVED_PROVIDER_NOTICE) === 'pending';
  } catch {
    return false;
  }
}

export function dismissRemovedProviderNotice(): void {
  try {
    localStorage.setItem(KEYS.REMOVED_PROVIDER_NOTICE, 'dismissed');
  } catch {}
}

export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(KEYS.DEVICE_ID);
    if (existing) return existing;
    const generated = `dev_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
    localStorage.setItem(KEYS.DEVICE_ID, generated);
    return generated;
  } catch {
    return 'dev_browser';
  }
}

export function loadSyncRules(): SyncRules {
  try {
    const raw = localStorage.getItem(KEYS.SYNC_RULES);
    if (raw) {
      const parsed = JSON.parse(raw);
      const merged = { ...DEFAULT_SYNC_RULES, ...parsed } as SyncRules;
      if (
        merged.activeProvider !== 'none' &&
        !ALL_PROVIDER_IDS.includes(merged.activeProvider as ActiveProviderId)
      ) {
        merged.activeProvider = 'none';
      }
      return merged;
    }
  } catch {}
  return DEFAULT_SYNC_RULES;
}

export function saveSyncRules(rules: SyncRules): void {
  try {
    localStorage.setItem(KEYS.SYNC_RULES, JSON.stringify(rules));
    window.dispatchEvent(new CustomEvent('pustak-sync-config-updated'));
  } catch {}
}

export function computeNextScheduledBackupAt(
  schedule: BackupSchedule,
  dailyTime = '02:00',
  fromMs = Date.now()
): number | null {
  if (schedule === 'manual') return null;
  if (schedule === '6h') return fromMs + 6 * 60 * 60 * 1000;
  if (schedule === '12h') return fromMs + 12 * 60 * 60 * 1000;
  if (schedule === '48h') return fromMs + 48 * 60 * 60 * 1000;
  if (schedule === '7d') return fromMs + 7 * 24 * 60 * 60 * 1000;

  // '24h' at chosen dailyTime (HH:mm)
  const [hhStr, mmStr] = (dailyTime || '02:00').split(':');
  const targetH = Math.max(0, Math.min(23, Number(hhStr) || 2));
  const targetM = Math.max(0, Math.min(59, Number(mmStr) || 0));
  const target = new Date(fromMs);
  target.setHours(targetH, targetM, 0, 0);
  if (target.getTime() <= fromMs) {
    target.setDate(target.getDate() + 1);
  }
  return target.getTime();
}

export function loadBackupRules(): BackupRules {
  try {
    const raw = localStorage.getItem(KEYS.BACKUP_RULES);
    if (raw) {
      const merged = { ...DEFAULT_BACKUP_RULES, ...JSON.parse(raw) } as BackupRules;
      merged.destinations = (merged.destinations || []).filter((id) =>
        ALL_PROVIDER_IDS.includes(id)
      );
      if (merged.schedule !== 'manual' && !merged.nextScheduledBackupAt) {
        merged.nextScheduledBackupAt = computeNextScheduledBackupAt(merged.schedule, merged.dailyTime);
      }
      return merged;
    }
  } catch {}
  return {
    ...DEFAULT_BACKUP_RULES,
    nextScheduledBackupAt: computeNextScheduledBackupAt(DEFAULT_BACKUP_RULES.schedule, DEFAULT_BACKUP_RULES.dailyTime),
  };
}

export function saveBackupRules(rules: BackupRules): void {
  try {
    localStorage.setItem(KEYS.BACKUP_RULES, JSON.stringify(rules));
    window.dispatchEvent(new CustomEvent('pustak-sync-config-updated'));
  } catch {}
}

export function getDefaultProviderStatusMap(): ProviderStatusMap {
  const map = {} as ProviderStatusMap;
  ALL_PROVIDER_IDS.forEach((id) => {
    map[id] = {
      connected: id === 'local_folder',
      accountLabel: id === 'local_folder' ? 'Documents/PustakHub/Backups' : undefined,
      credentials: id === 'local_folder' ? { localFolderName: 'Documents/PustakHub/Backups', localMode: 'download_fallback' } : {},
    };
  });
  return map;
}

export function loadProviderStatuses(): ProviderStatusMap {
  const defaults = getDefaultProviderStatusMap();
  let scrubbedLegacyToken = false;
  try {
    const raw = localStorage.getItem(KEYS.PROVIDERS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ProviderStatusMap>;
      ALL_PROVIDER_IDS.forEach((id) => {
        if (parsed[id]) {
          const creds = {
            ...defaults[id].credentials,
            ...(parsed[id]?.credentials || {}),
          };
          if (id === 'gdrive' && 'gdriveAccessToken' in creds) {
            if (creds.gdriveAccessToken) scrubbedLegacyToken = true;
            delete creds.gdriveAccessToken;
          }
          defaults[id] = {
            ...defaults[id],
            ...parsed[id],
            credentials: creds,
          };
        }
      });
      if (scrubbedLegacyToken) {
        localStorage.setItem(KEYS.PROVIDERS, JSON.stringify(defaults));
      }
    }
  } catch {}
  return defaults;
}

export function saveProviderStatuses(map: ProviderStatusMap): void {
  try {
    const sanitized: ProviderStatusMap = { ...map };
    if (sanitized.gdrive) {
      const safeCreds = { ...(sanitized.gdrive.credentials || {}) };
      delete safeCreds.gdriveAccessToken;
      sanitized.gdrive = { ...sanitized.gdrive, credentials: safeCreds };
    }
    localStorage.setItem(KEYS.PROVIDERS, JSON.stringify(sanitized));
    window.dispatchEvent(new CustomEvent('pustak-sync-config-updated'));
  } catch {}
}

export function updateProviderStatus(
  id: ActiveProviderId,
  updater: (prev: ProviderStatus) => ProviderStatus
): ProviderStatusMap {
  const current = loadProviderStatuses();
  const next: ProviderStatusMap = {
    ...current,
    [id]: updater(current[id]),
  };
  saveProviderStatuses(next);
  return next;
}

export function loadBackupSnapshots(): Record<ActiveProviderId, BackupSnapshotRecord[]> {
  const empty = {} as Record<ActiveProviderId, BackupSnapshotRecord[]>;
  ALL_PROVIDER_IDS.forEach((id) => {
    empty[id] = [];
  });
  try {
    const raw = localStorage.getItem(KEYS.SNAPSHOTS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<ActiveProviderId, BackupSnapshotRecord[]>>;
      ALL_PROVIDER_IDS.forEach((id) => {
        if (Array.isArray(parsed[id])) {
          empty[id] = parsed[id]!;
        }
      });
    }
  } catch {}
  return empty;
}

export function saveBackupSnapshotsForProvider(
  provider: ActiveProviderId,
  snapshots: BackupSnapshotRecord[]
): void {
  const current = loadBackupSnapshots();
  const maxKeep = provider === 'gdrive' ? 5 : 4;
  // Keep latest rolling snapshots; trim inline JSON body on older local snapshots if localStorage gets tight
  const trimmed = snapshots.slice(0, maxKeep);
  current[provider] = trimmed;
  try {
    localStorage.setItem(KEYS.SNAPSHOTS, JSON.stringify(current));
    window.dispatchEvent(new CustomEvent('pustak-sync-config-updated'));
  } catch {
    // Strip heavy inline payloads except latest snapshot to prevent QuotaExceededError
    const compact = trimmed.map((snap, idx) => (idx === 0 ? snap : { ...snap, data: undefined }));
    current[provider] = compact;
    try {
      localStorage.setItem(KEYS.SNAPSHOTS, JSON.stringify(current));
    } catch {}
  }
}

// IndexedDB persistence for File System Access API DirectoryHandle
function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandle(
  slot: 'sync_folder' | 'backup_folder',
  handle: unknown
): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

export async function getDirectoryHandle(
  slot: 'sync_folder' | 'backup_folder'
): Promise<any | null> {
  try {
    const db = await openHandlesDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(slot);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearDirectoryHandle(slot: 'sync_folder' | 'backup_folder'): Promise<void> {
  try {
    const db = await openHandlesDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete(slot);
      tx.oncomplete = () => resolve();
    });
  } catch {}
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Never';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}
