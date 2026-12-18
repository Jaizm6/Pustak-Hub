import type { BookNote, BookSource, ShelfListItem } from '../types/book';
import { mergeBookSources } from '../utils/bookSources';
import { mergeBookNoteItems } from '../utils/bookNotes';
import { mergeShelfListItems } from '../utils/curatedLists';

export const CLOCK_NOISE_MS = 2000;

export interface SyncableItem {
  id: string;
  updatedAt: number;
  deletedAt: number | null;
  title?: string;
  name?: string;
  [key: string]: unknown;
}

export interface MergeResult<T extends SyncableItem> {
  toSaveLocal: T[];
  toUploadRemote: T[];
  conflictCopies: T[];
}

function generateUuidV4(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function toTimestampMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function toNullableTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => deepClone(v)) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = deepClone(v);
    }
  }
  return out as T;
}

function normalizeItem<T extends SyncableItem>(
  raw: Partial<T>,
  generateId: () => string
): T {
  const cloned = deepClone(raw) as Record<string, unknown>;
  const id = typeof cloned.id === 'string' && cloned.id.trim().length > 0 ? cloned.id : generateId();
  const updatedAt = toTimestampMs(cloned.updatedAt);
  const deletedAt = toNullableTimestampMs(cloned.deletedAt);
  return {
    ...cloned,
    id,
    updatedAt,
    deletedAt,
  } as T;
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => canonicalize(v));
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) {
      sorted[key] = canonicalize(v);
    }
  }
  return sorted;
}

function itemsDiffer<T extends SyncableItem>(a: T, b: T): boolean {
  const stripMeta = (item: T) => {
    const { updatedAt: _u, ...rest } = item;
    return canonicalize(rest);
  };
  return JSON.stringify(stripMeta(a)) !== JSON.stringify(stripMeta(b));
}

function indexById<T extends SyncableItem>(
  items: ReadonlyArray<Partial<T>>,
  generateId: () => string
): Map<string, T> {
  const map = new Map<string, T>();
  if (!Array.isArray(items)) return map;
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = normalizeItem<T>(raw, generateId);
    const existing = map.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) {
      map.set(item.id, item);
    }
  }
  return map;
}

/**
 * Pure item-level merge function for sync-safe records.
 * Rules:
 * - Item-level newest updatedAt wins.
 * - If both sides changed since lastSyncTime and differ, newest stays as main item
 *   and older is saved as a conflict copy (new id, title + " (conflict)").
 * - Tombstone beats an older edit, loses to a newer edit.
 * - Differences under 2 seconds (CLOCK_NOISE_MS) are ignored as clock noise.
 */
export function mergeItems<T extends SyncableItem>(
  local: ReadonlyArray<Partial<T>>,
  remote: ReadonlyArray<Partial<T>>,
  lastSyncTime: number,
  generateId: () => string = generateUuidV4
): MergeResult<T> {
  const safeLastSync = Number.isFinite(lastSyncTime) ? lastSyncTime : 0;
  const localMap = indexById(local, generateId);
  const remoteMap = indexById(remote, generateId);

  const toSaveLocal: T[] = [];
  const toUploadRemote: T[] = [];
  const conflictCopies: T[] = [];

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);

  for (const id of allIds) {
    const localItem = localMap.get(id);
    const remoteItem = remoteMap.get(id);

    if (!localItem && remoteItem) {
      toSaveLocal.push(deepClone(remoteItem));
      continue;
    }

    if (localItem && !remoteItem) {
      toUploadRemote.push(deepClone(localItem));
      continue;
    }

    if (!localItem || !remoteItem) continue;

    const localDeleted = localItem.deletedAt !== null;
    const remoteDeleted = remoteItem.deletedAt !== null;

    if (localDeleted && remoteDeleted) {
      continue;
    }

    if (localDeleted !== remoteDeleted) {
      const tombstone = localDeleted ? localItem : remoteItem;
      const active = localDeleted ? remoteItem : localItem;
      const tombstoneTime = Math.max(tombstone.updatedAt, tombstone.deletedAt ?? 0);
      const editTime = active.updatedAt;
      const editBeatsTombstone = editTime > tombstoneTime && editTime - tombstoneTime >= CLOCK_NOISE_MS;

      if (localDeleted) {
        if (editBeatsTombstone) {
          toSaveLocal.push(deepClone(remoteItem));
        } else {
          toUploadRemote.push(deepClone(localItem));
        }
      } else {
        if (editBeatsTombstone) {
          toUploadRemote.push(deepClone(localItem));
        } else {
          toSaveLocal.push(deepClone(remoteItem));
        }
      }
      continue;
    }

    if (!itemsDiffer(localItem, remoteItem)) {
      continue;
    }

    const hasNestedSources =
      Array.isArray((localItem as { sources?: unknown }).sources) ||
      Array.isArray((remoteItem as { sources?: unknown }).sources);
    const mergedSources = hasNestedSources
      ? mergeBookSources(
          (localItem as { sources?: BookSource[] }).sources,
          (remoteItem as { sources?: BookSource[] }).sources
        )
      : undefined;

    const hasNestedNotes =
      Array.isArray((localItem as { noteItems?: unknown }).noteItems) ||
      Array.isArray((remoteItem as { noteItems?: unknown }).noteItems);
    const mergedNotes = hasNestedNotes
      ? mergeBookNoteItems(
          (localItem as { noteItems?: BookNote[] }).noteItems,
          (remoteItem as { noteItems?: BookNote[] }).noteItems,
          safeLastSync
        )
      : undefined;

    const hasNestedShelfItems =
      Array.isArray((localItem as { items?: unknown }).items) ||
      Array.isArray((remoteItem as { items?: unknown }).items);
    const mergedShelfItems = hasNestedShelfItems
      ? mergeShelfListItems(
          (localItem as { items?: ShelfListItem[] }).items,
          (remoteItem as { items?: ShelfListItem[] }).items
        )
      : undefined;

    const withMergedNested = (item: T): T => {
      if (mergedSources === undefined && mergedNotes === undefined && mergedShelfItems === undefined) {
        return deepClone(item);
      }
      return {
        ...deepClone(item),
        ...(mergedSources !== undefined ? { sources: deepClone(mergedSources) } : {}),
        ...(mergedNotes !== undefined ? { noteItems: deepClone(mergedNotes) } : {}),
        ...(mergedShelfItems !== undefined ? { items: deepClone(mergedShelfItems) } : {}),
      } as T;
    };

    const hasMergedNested =
      mergedSources !== undefined || mergedNotes !== undefined || mergedShelfItems !== undefined;
    const nestedLocalNorm = () =>
      JSON.stringify(
        canonicalize({
          ...(mergedSources !== undefined ? { sources: (localItem as { sources?: unknown }).sources ?? [] } : {}),
          ...(mergedNotes !== undefined ? { noteItems: (localItem as { noteItems?: unknown }).noteItems ?? [] } : {}),
          ...(mergedShelfItems !== undefined ? { items: (localItem as { items?: unknown }).items ?? [] } : {}),
        })
      );
    const nestedRemoteNorm = () =>
      JSON.stringify(
        canonicalize({
          ...(mergedSources !== undefined ? { sources: (remoteItem as { sources?: unknown }).sources ?? [] } : {}),
          ...(mergedNotes !== undefined ? { noteItems: (remoteItem as { noteItems?: unknown }).noteItems ?? [] } : {}),
          ...(mergedShelfItems !== undefined ? { items: (remoteItem as { items?: unknown }).items ?? [] } : {}),
        })
      );
    const nestedMergedNorm = () =>
      JSON.stringify(
        canonicalize({
          ...(mergedSources !== undefined ? { sources: mergedSources } : {}),
          ...(mergedNotes !== undefined ? { noteItems: mergedNotes } : {}),
          ...(mergedShelfItems !== undefined ? { items: mergedShelfItems } : {}),
        })
      );

    const localChanged = localItem.updatedAt - safeLastSync >= CLOCK_NOISE_MS;
    const remoteChanged = remoteItem.updatedAt - safeLastSync >= CLOCK_NOISE_MS;

    if (localChanged && remoteChanged) {
      const remoteWins = remoteItem.updatedAt > localItem.updatedAt;
      const winner = withMergedNested(remoteWins ? remoteItem : localItem);
      const older = remoteWins ? localItem : remoteItem;

      if (hasMergedNested) {
        const lNorm = nestedLocalNorm();
        const rNorm = nestedRemoteNorm();
        const mNorm = nestedMergedNorm();
        if (mNorm !== lNorm) {
          toSaveLocal.push(deepClone(winner));
        }
        if (mNorm !== rNorm) {
          toUploadRemote.push(deepClone(winner));
        }
        if (mNorm === lNorm && mNorm === rNorm) {
          if (remoteWins) toSaveLocal.push(deepClone(winner));
          else toUploadRemote.push(deepClone(winner));
        }
      } else if (remoteWins) {
        toSaveLocal.push(winner);
      } else {
        toUploadRemote.push(winner);
      }

      // Check if non-source/non-noteItem/non-items fields also conflicted
      const stripNestedAndMeta = (item: T) => {
        const { updatedAt: _u, sources: _s, noteItems: _n, items: _i, ...rest } = item as T & {
          sources?: unknown;
          noteItems?: unknown;
          items?: unknown;
        };
        return canonicalize(rest);
      };
      if (JSON.stringify(stripNestedAndMeta(localItem)) !== JSON.stringify(stripNestedAndMeta(remoteItem))) {
        const baseTitle =
          typeof older.title === 'string' && older.title.length > 0
            ? older.title
            : typeof older.name === 'string' && older.name.length > 0
            ? older.name
            : 'Untitled';
        const conflictCopy: T = { ...deepClone(older), id: generateId(), title: `${baseTitle} (conflict)`, deletedAt: null };
        conflictCopies.push(conflictCopy);
      }
      continue;
    }

    if (Math.abs(localItem.updatedAt - remoteItem.updatedAt) < CLOCK_NOISE_MS) {
      if (hasMergedNested) {
        const mergedItem = withMergedNested(
          remoteItem.updatedAt > localItem.updatedAt ? remoteItem : localItem
        );
        const lNorm = nestedLocalNorm();
        const rNorm = nestedRemoteNorm();
        const mNorm = nestedMergedNorm();
        if (mNorm !== lNorm) toSaveLocal.push(deepClone(mergedItem));
        if (mNorm !== rNorm) toUploadRemote.push(deepClone(mergedItem));
      }
      continue;
    }

    if (remoteItem.updatedAt > localItem.updatedAt) {
      const mergedItem = withMergedNested(remoteItem);
      toSaveLocal.push(mergedItem);
      if (hasMergedNested) {
        if (nestedMergedNorm() !== nestedRemoteNorm()) {
          toUploadRemote.push(deepClone(mergedItem));
        }
      }
    } else {
      const mergedItem = withMergedNested(localItem);
      toUploadRemote.push(mergedItem);
      if (hasMergedNested) {
        if (nestedMergedNorm() !== nestedLocalNorm()) {
          toSaveLocal.push(deepClone(mergedItem));
        }
      }
    }
  }

  return { toSaveLocal, toUploadRemote, conflictCopies };
}
