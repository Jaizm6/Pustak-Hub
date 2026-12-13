import { beforeEach, describe, expect, it } from 'vitest';
import {
  cleanupRemovedProviderConfig,
  dismissRemovedProviderNotice,
  hasPendingRemovedProviderNotice,
  loadBackupRules,
  loadBackupSnapshots,
  loadProviderStatuses,
  loadSyncRules,
} from './syncStorage';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

describe('syncStorage legacy telegram config handling', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('ignores stored telegram provider config gracefully and clears only telegram on cleanup', () => {
    localStorage.setItem(
      'pustak_provider_status_v1',
      JSON.stringify({
        telegram: {
          connected: true,
          accountLabel: '@bot · -100123',
          credentials: { token: '123:abc', chatId: '-100123', lastFileId: 'file_99' },
        },
        gdrive: {
          connected: true,
          accountLabel: 'reader@example.com',
          credentials: { gdriveEmail: 'reader@example.com' },
        },
      })
    );
    localStorage.setItem(
      'pustak_sync_rules_v1',
      JSON.stringify({ activeProvider: 'telegram', autoSyncOnEdit: true })
    );
    localStorage.setItem(
      'pustak_backup_rules_v1',
      JSON.stringify({ destinations: ['telegram', 'local_folder'], schedule: '24h' })
    );
    localStorage.setItem(
      'pustak_backup_snapshots_v1',
      JSON.stringify({
        telegram: [{ id: 'snap-1', createdAt: '2026-01-01T00:00:00Z' }],
        gdrive: [{ id: 'snap-g', createdAt: '2026-01-02T00:00:00Z' }],
      })
    );
    localStorage.setItem('pustak_books_v7', JSON.stringify([{ id: 'b1', title: 'Keep Me' }]));

    // Loading with telegram present must ignore it gracefully without throwing
    const rules = loadSyncRules();
    expect(rules.activeProvider).toBe('none');

    const backupRules = loadBackupRules();
    expect(backupRules.destinations).toEqual(['local_folder']);

    const statuses = loadProviderStatuses() as Record<string, unknown>;
    expect('telegram' in statuses).toBe(false);
    expect((statuses.gdrive as any).connected).toBe(true);

    const snapshots = loadBackupSnapshots() as Record<string, unknown[]>;
    expect('telegram' in snapshots).toBe(false);
    expect(snapshots.gdrive).toHaveLength(1);

    // Cleanup removes ONLY telegram config and triggers the one-time notice
    expect(cleanupRemovedProviderConfig()).toBe(true);
    expect(hasPendingRemovedProviderNotice()).toBe(true);

    const storedProviders = JSON.parse(localStorage.getItem('pustak_provider_status_v1')!);
    expect('telegram' in storedProviders).toBe(false);
    expect(storedProviders.gdrive.connected).toBe(true);

    const storedSyncRules = JSON.parse(localStorage.getItem('pustak_sync_rules_v1')!);
    expect(storedSyncRules.activeProvider).toBe('none');

    const storedBackupRules = JSON.parse(localStorage.getItem('pustak_backup_rules_v1')!);
    expect(storedBackupRules.destinations).toEqual(['local_folder']);

    const storedSnapshots = JSON.parse(localStorage.getItem('pustak_backup_snapshots_v1')!);
    expect('telegram' in storedSnapshots).toBe(false);
    expect(storedSnapshots.gdrive).toHaveLength(1);

    // Local library data is untouched
    expect(JSON.parse(localStorage.getItem('pustak_books_v7')!)).toEqual([
      { id: 'b1', title: 'Keep Me' },
    ]);

    // Dismissing prevents the notice from re-triggering
    dismissRemovedProviderNotice();
    expect(hasPendingRemovedProviderNotice()).toBe(false);
    expect(cleanupRemovedProviderConfig()).toBe(false);
    expect(hasPendingRemovedProviderNotice()).toBe(false);
  });
});
