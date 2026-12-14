import { Book } from '../types/book';
import { stripHeavyAssetsForSync } from './storage';
import { apiUrl } from './apiBase';

const SYNC_KEY_STORAGE = 'pustak_sync_key_v1';
const AUTO_SYNC_STORAGE = 'pustak_auto_sync_enabled_v1';

export function getSavedSyncKey(): string {
  try {
    return localStorage.getItem(SYNC_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveSyncKey(key: string): void {
  try {
    localStorage.setItem(SYNC_KEY_STORAGE, key.trim().toUpperCase());
  } catch {}
}

export function generateSyncKey(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = 'PUSTAK-';
  for (let i = 0; i < 5; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function isAutoSyncEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_SYNC_STORAGE) === 'true';
  } catch {
    return false;
  }
}

export function setAutoSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_SYNC_STORAGE, enabled ? 'true' : 'false');
  } catch {}
}

export async function pushToSyncServer(syncKey: string, books: Book[]): Promise<{ count: number; updatedAt: number }> {
  if (!syncKey) throw new Error('Sync Key is missing.');
  const res = await fetch(apiUrl('/api/sync/push'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      syncKey: syncKey.trim().toUpperCase(),
      books: books.map(stripHeavyAssetsForSync),
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to push sync data.');
  }
  return res.json();
}

export async function pullFromSyncServer(syncKey: string): Promise<{ books: Book[]; updatedAt: number }> {
  if (!syncKey) throw new Error('Sync Key is missing.');
  const res = await fetch(apiUrl(`/api/sync/pull?syncKey=${encodeURIComponent(syncKey.trim().toUpperCase())}`));
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'No sync data found for this key.');
  }
  return res.json();
}
