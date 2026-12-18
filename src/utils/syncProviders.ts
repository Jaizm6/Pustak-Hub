import {
  ActiveProviderId,
  BackupRules,
  BackupSnapshotRecord,
  PustakSyncPayload,
  ProviderStatus,
} from '../types/sync';
import { mergePustakData } from './syncMerge';
import { apiHeaders, apiUrl } from './apiBase';
import { parseJsonOffThread, stringifyJsonOffThread } from './jsonWorker';
import {
  computePayloadHash,
  decryptBackupString,
  encryptBackupString,
  formatBackupFilename,
  isEncryptedEnvelope,
  rotateSnapshots,
} from './cryptoBackup';
import {
  getDirectoryHandle,
  loadBackupSnapshots,
  loadProviderStatuses,
  loadSyncRules,
  saveBackupSnapshotsForProvider,
  updateProviderStatus,
} from './syncStorage';
import {
  executeWithGoogleAuthRetry,
  GOOGLE_RECONNECT_REQUIRED_ERROR,
} from '../lib/googleOAuth';

function makeHttpStatusError(message: string, status: number): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

export interface ProviderDescriptor {
  id: ActiveProviderId;
  name: string;
  subtitle: string;
  badgeText?: string;
  isAdvanced?: boolean;
}

export const PROVIDER_CATALOG: ProviderDescriptor[] = [
  {
    id: 'gdrive',
    name: 'Google Drive',
    subtitle: 'Direct OAuth · AppData E2EE (pushtakhub-sync.enc)',
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    subtitle: 'Sync & snapshots via /Apps/PustakHub',
  },
  {
    id: 'webdav',
    name: 'WebDAV / Nextcloud',
    subtitle: 'Self-hosted Nextcloud, OwnCloud & Koofr',
  },
  {
    id: 'local_folder',
    name: 'Local / Syncthing folder',
    subtitle: 'Documents/PustakHub/Backups · Offline-first',
  },
  {
    id: 'mega',
    name: 'MEGA',
    subtitle: 'Zero-knowledge MEGA WebDAV / CMD bridge',
  },
  {
    id: 's3',
    name: 'S3 / MinIO',
    subtitle: 'AWS S3, Cloudflare R2, Backblaze B2 & MinIO',
    isAdvanced: true,
  },
];

const REMOTE_FETCH_TIMEOUT_MS = 20_000;
const SAFETY_COPY_DB_NAME = 'pustak_sync_safety_db_v1';
const SAFETY_COPY_STORE_NAME = 'remote_safety_copies';

export type RemoteFetchOutcome =
  | { status: 'FOUND'; payload: PustakSyncPayload; rawText: string }
  | { status: 'NOT_FOUND' }
  | { status: 'ERROR'; reason: string };

function getProviderDisplayName(providerId: ActiveProviderId): string {
  return PROVIDER_CATALOG.find((p) => p.id === providerId)?.name || providerId;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  return fallback;
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = REMOTE_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function isValidSyncPayload(value: unknown): value is PustakSyncPayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.version === 'number' &&
    typeof v.updatedAt === 'string' &&
    Array.isArray(v.books) &&
    v.books.every((b) => b !== null && typeof b === 'object') &&
    Array.isArray(v.shelves) &&
    Array.isArray(v.vocabWords) &&
    v.readingGoal !== null &&
    typeof v.readingGoal === 'object'
  );
}

function countLiveBooks(books: unknown[]): number {
  return books.filter((b) => b && typeof b === 'object' && !(b as { deletedAt?: unknown }).deletedAt).length;
}

async function parseRemotePayloadAsync(
  rawText: string,
  providerName: string
): Promise<RemoteFetchOutcome> {
  if (!rawText || !rawText.trim()) {
    return { status: 'ERROR', reason: `${providerName}: remote sync file is empty or unreadable.` };
  }
  let parsed: unknown;
  try {
    parsed = await parseJsonOffThread<unknown>(rawText);
  } catch {
    return { status: 'ERROR', reason: `${providerName}: remote sync file contains invalid JSON.` };
  }
  if (!isValidSyncPayload(parsed)) {
    return { status: 'ERROR', reason: `${providerName}: remote sync file has an invalid schema.` };
  }
  return { status: 'FOUND', payload: parsed, rawText };
}

function openSafetyCopyDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable.'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SAFETY_COPY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SAFETY_COPY_STORE_NAME)) {
        db.createObjectStore(SAFETY_COPY_STORE_NAME, { keyPath: 'providerId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open safety copy database.'));
  });
}

async function saveRemoteSafetyCopy(
  providerId: ActiveProviderId,
  rawText: string,
  providerName: string
): Promise<void> {
  try {
    const db = await openSafetyCopyDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SAFETY_COPY_STORE_NAME, 'readwrite');
      tx.objectStore(SAFETY_COPY_STORE_NAME).put({ providerId, rawText, savedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    db.close();
  } catch (err: unknown) {
    throw new Error(
      `${providerName}: failed to save local IndexedDB safety copy before overwrite (${getErrorMessage(err, 'storage error')}); upload aborted.`
    );
  }
}

export async function loadRemoteSafetyCopy(providerId: ActiveProviderId): Promise<string | null> {
  try {
    const db = await openSafetyCopyDb();
    const record = await new Promise<{ rawText?: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(SAFETY_COPY_STORE_NAME, 'readonly');
      const req = tx.objectStore(SAFETY_COPY_STORE_NAME).get(providerId);
      req.onsuccess = () => resolve(req.result as { rawText?: string } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return typeof record?.rawText === 'string' ? record.rawText : null;
  } catch {
    return null;
  }
}

// ==========================================
// GOOGLE DRIVE HELPERS (ISOLATED TOKEN)
// ==========================================
async function gdriveFindFile(
  accessToken: string,
  name: string,
  exact = true
): Promise<Array<{ id: string; name: string; modifiedTime?: string }>> {
  const q = exact
    ? `name='${name.replace(/'/g, "\\'")}' and 'appDataFolder' in parents and trashed=false`
    : `name contains '${name.replace(/'/g, "\\'")}' and 'appDataFolder' in parents and trashed=false`;
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${encodeURIComponent(
    q
  )}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc`;
  const res = await fetchWithTimeout(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    throw makeHttpStatusError('Google Drive OAuth session expired (401).', 401);
  }
  if (!res.ok) {
    throw makeHttpStatusError(`Google Drive list error (${res.status})`, res.status);
  }
  const json = await res.json();
  return json.files || [];
}

async function gdriveDownloadFileWithStatus(
  accessToken: string,
  fileId: string
): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetchWithTimeout(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function gdriveDownloadFile(accessToken: string, fileId: string): Promise<string> {
  const res = await gdriveDownloadFileWithStatus(accessToken, fileId);
  if (!res.ok) throw makeHttpStatusError(`Google Drive download error (${res.status})`, res.status);
  return res.text;
}

async function gdriveUploadFile(
  accessToken: string,
  filename: string,
  content: string,
  existingFileId?: string
): Promise<string> {
  const boundary = `pustak_boundary_${Date.now()}`;
  const metadata = existingFileId
    ? { name: filename, mimeType: 'application/json' }
    : { name: filename, parents: ['appDataFolder'], mimeType: 'application/json' };

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingFileId
      )}?uploadType=multipart`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw makeHttpStatusError(`Google Drive upload error (${res.status}): ${errText.slice(0, 120)}`, res.status);
  }
  const data = await res.json();
  return data.id;
}

async function gdriveDeleteFile(accessToken: string, fileId: string): Promise<void> {
  await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => {});
}

// ==========================================
// DROPBOX HELPERS
// ==========================================
async function dropboxDownloadWithStatus(
  token: string,
  path: string
): Promise<{ status: 'OK'; text: string } | { status: 'NOT_FOUND' } | { status: 'ERROR'; reason: string }> {
  const res = await fetchWithTimeout('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Dropbox-API-Arg': JSON.stringify({ path }),
    },
  });
  if (res.ok) {
    return { status: 'OK', text: await res.text() };
  }
  const errText = await res.text().catch(() => '');
  if (res.status === 409) {
    try {
      const parsed = JSON.parse(errText);
      const tag = parsed?.error?.path?.['.tag'] || parsed?.error?.['.tag'];
      if (tag === 'not_found') {
        return { status: 'NOT_FOUND' };
      }
    } catch {
      if (errText.includes('path/not_found')) {
        return { status: 'NOT_FOUND' };
      }
    }
  }
  return { status: 'ERROR', reason: `Dropbox: download failed (HTTP ${res.status}).` };
}

async function dropboxDownload(token: string, path: string): Promise<string | null> {
  const res = await dropboxDownloadWithStatus(token, path);
  if (res.status === 'NOT_FOUND') return null;
  if (res.status === 'ERROR') throw new Error(res.reason);
  return res.text;
}

async function dropboxUpload(token: string, path: string, content: string): Promise<void> {
  const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({
        path,
        mode: 'overwrite',
        autorename: false,
        mute: true,
      }),
    },
    body: content,
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(`Dropbox upload failed (${res.status}): ${msg.slice(0, 120)}`);
  }
}

async function dropboxDelete(token: string, path: string): Promise<void> {
  await fetch('https://api.dropboxapi.com/2/files/delete_v2', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ path }),
  }).catch(() => {});
}

// ==========================================
// WEBDAV / MEGA BRIDGE HELPERS
// ==========================================
function encodeBasicAuth(user: string, pass: string): string {
  const raw = `${user}:${pass}`;
  const bytes = new TextEncoder().encode(raw);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return `Basic ${btoa(bin)}`;
}

async function remoteStorageRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetchWithTimeout(apiUrl('/api/proxy/remote-storage'), {
    method: 'POST',
    headers: apiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ url, method, headers, body }),
  });
  const data = await res.json();
  if (!res.ok && !data.status) {
    throw new Error(data.error || 'Remote storage request failed.');
  }
  return { ok: Boolean(data.ok), status: data.status || res.status, text: data.text || '' };
}

// ==========================================
// AWS SIGV4 S3 / MINIO HELPERS
// ==========================================
async function sha256Hex(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacSha256(key: BufferSource, msg: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(msg));
}

async function signS3Request(
  method: string,
  endpointUrl: string,
  bucket: string,
  keyPath: string,
  region: string,
  accessKey: string,
  secretKey: string,
  body = ''
): Promise<{ url: string; headers: Record<string, string> }> {
  const base = endpointUrl.replace(/\/+$/, '');
  const cleanKey = keyPath.replace(/^\/+/, '');
  const fullUrl = `${base}/${bucket}/${cleanKey}`;
  const parsed = new URL(fullUrl);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = await sha256Hex(body);

  const canonicalHeaders = `host:${parsed.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = `${method}\n${parsed.pathname}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonicalRequest)}`;

  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${secretKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, 's3');
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const sigBuf = await hmacSha256(kSigning, stringToSign);
  const signature = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    url: fullUrl,
    headers: {
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
}

// ==========================================
// LOCAL / SYNCTHING FOLDER HELPERS
// ==========================================
async function writeFileToDirectoryHandle(
  handle: any,
  filename: string,
  content: string
): Promise<boolean> {
  if (!handle) return false;
  try {
    if (typeof handle.queryPermission === 'function') {
      const perm = await handle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted' && typeof handle.requestPermission === 'function') {
        const req = await handle.requestPermission({ mode: 'readwrite' });
        if (req !== 'granted') return false;
      }
    }
    const fileHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

async function readFileFromDirectoryHandle(handle: any, filename: string): Promise<string | null> {
  if (!handle) return null;
  try {
    if (typeof handle.queryPermission === 'function') {
      const perm = await handle.queryPermission({ mode: 'read' });
      if (perm !== 'granted') return null;
    }
    const fileHandle = await handle.getFileHandle(filename);
    const file = await fileHandle.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

async function deleteFileFromDirectoryHandle(handle: any, filename: string): Promise<void> {
  if (!handle) return;
  try {
    await handle.removeEntry(filename);
  } catch {}
}

export function triggerBrowserDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ==========================================
// UNIFIED LIVE SYNC EXECUTION (SILENT LWW)
// ==========================================
export async function syncWithProvider(
  providerId: ActiveProviderId,
  localPayload: PustakSyncPayload,
  options?: {
    pullOnly?: boolean;
    syncPassphrase?: string;
    bypassDropGuard?: boolean;
    confirmMissingRemote?: boolean;
  }
): Promise<{
  mergedPayload: PustakSyncPayload;
  providerStatus: ProviderStatus;
}> {
  const providerName = getProviderDisplayName(providerId);
  const statuses = loadProviderStatuses();
  const status = statuses[providerId];
  if (!status?.connected) {
    throw new Error(`${providerName} is not connected.`);
  }

  let remoteOutcome: RemoteFetchOutcome | null = null;

  // Provider-specific context retained between verified fetch and gated upload
  let gdrivePassphrase = '';
  let gdriveSyncFileId: string | undefined;
  let gdriveIsLegacyJsonFile = false;
  let dropboxToken = '';
  let dropboxSyncPath = '';
  let webdavBase = '';
  let webdavFolderPrefix = '';
  let webdavTargetUrl = '';
  let webdavAuthHeader: Record<string, string> = {};
  let localDirHandle: any = null;
  let s3Endpoint = '';
  let s3Bucket = '';
  let s3Region = 'us-east-1';
  let s3AccessKey = '';
  let s3SecretKey = '';
  let s3KeyPath = '';

  // ==========================================
  // PHASE 1: FETCH REMOTE (FOUND | NOT_FOUND | ERROR)
  // ==========================================
  if (providerId === 'gdrive') {
    gdrivePassphrase = (options?.syncPassphrase ?? loadSyncRules().syncPassphrase ?? '').trim();
    gdriveSyncFileId = status.credentials.gdriveSyncFileId;

    try {
      const fetchResult = await executeWithGoogleAuthRetry(async (gdriveToken) => {
        let downloadedText: string | null = null;
        let currentFileId = gdriveSyncFileId;
        let isLegacy = false;

        if (currentFileId) {
          const dl = await gdriveDownloadFileWithStatus(gdriveToken, currentFileId);
          if (dl.ok) {
            downloadedText = dl.text;
          } else if (dl.status === 401) {
            throw makeHttpStatusError('Google Drive OAuth session expired (401).', 401);
          } else if (dl.status === 404) {
            currentFileId = undefined;
          } else {
            return {
              downloadedText: null,
              currentFileId,
              isLegacy,
              outcome: {
                status: 'ERROR' as const,
                reason: `${providerName}: download failed (HTTP ${dl.status}).`,
              },
            };
          }
        }

        if (downloadedText === null && !currentFileId) {
          const encFiles = await gdriveFindFile(gdriveToken, 'pushtakhub-sync.enc', true);
          if (encFiles.length > 0) {
            currentFileId = encFiles[0].id;
          } else {
            const legacyFiles = await gdriveFindFile(gdriveToken, 'pustak-sync-state.json', true);
            if (legacyFiles.length > 0) {
              currentFileId = legacyFiles[0].id;
              isLegacy = true;
            }
          }

          if (!currentFileId) {
            return {
              downloadedText: null,
              currentFileId: undefined,
              isLegacy,
              outcome: { status: 'NOT_FOUND' as const },
            };
          }

          const dl = await gdriveDownloadFileWithStatus(gdriveToken, currentFileId);
          if (dl.ok) {
            downloadedText = dl.text;
          } else if (dl.status === 401) {
            throw makeHttpStatusError('Google Drive OAuth session expired (401).', 401);
          } else {
            return {
              downloadedText: null,
              currentFileId,
              isLegacy,
              outcome: {
                status: 'ERROR' as const,
                reason: `${providerName}: download failed (HTTP ${dl.status}).`,
              },
            };
          }
        }

        return { downloadedText, currentFileId, isLegacy, outcome: null };
      });

      gdriveSyncFileId = fetchResult.currentFileId;
      gdriveIsLegacyJsonFile = fetchResult.isLegacy;
      if (fetchResult.outcome) {
        remoteOutcome = fetchResult.outcome;
      }

      if (fetchResult.downloadedText !== null && remoteOutcome === null) {
        if (isEncryptedEnvelope(fetchResult.downloadedText)) {
          if (!gdrivePassphrase || gdrivePassphrase.length < 4) {
            remoteOutcome = { status: 'ERROR', reason: 'SYNC_PASSPHRASE_REQUIRED' };
          } else {
            try {
              const plainText = await decryptBackupString(fetchResult.downloadedText, gdrivePassphrase);
              const parsed = await parseRemotePayloadAsync(plainText, providerName);
              remoteOutcome =
                parsed.status === 'FOUND'
                  ? { status: 'FOUND', payload: parsed.payload, rawText: fetchResult.downloadedText }
                  : parsed;
            } catch {
              remoteOutcome = { status: 'ERROR', reason: 'SYNC_PASSPHRASE_INVALID' };
            }
          }
        } else {
          remoteOutcome = await parseRemotePayloadAsync(fetchResult.downloadedText, providerName);
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message === GOOGLE_RECONNECT_REQUIRED_ERROR) {
        throw err;
      }
      remoteOutcome = {
        status: 'ERROR',
        reason: `${providerName}: ${getErrorMessage(err, 'failed to reach Google Drive.')}`,
      };
    }
  } else if (providerId === 'dropbox') {
    dropboxToken = status.credentials.dropboxToken || '';
    if (!dropboxToken) throw new Error('Dropbox token is missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub').replace(/\/+$/, '');
    dropboxSyncPath = `${folder}/pustak-sync-state.json`;

    try {
      const dl = await dropboxDownloadWithStatus(dropboxToken, dropboxSyncPath);
      if (dl.status === 'NOT_FOUND') {
        remoteOutcome = { status: 'NOT_FOUND' };
      } else if (dl.status === 'ERROR') {
        remoteOutcome = { status: 'ERROR', reason: dl.reason };
      } else {
        remoteOutcome = await parseRemotePayloadAsync(dl.text, providerName);
      }
    } catch (err: unknown) {
      remoteOutcome = {
        status: 'ERROR',
        reason: `${providerName}: ${getErrorMessage(err, 'failed to download sync file.')}`,
      };
    }
  } else if (providerId === 'webdav' || providerId === 'mega') {
    const baseUrl =
      providerId === 'mega'
        ? status.credentials.megaBridgeUrl
        : status.credentials.webdavUrl;
    const username =
      providerId === 'mega'
        ? status.credentials.megaEmail || ''
        : status.credentials.webdavUsername || '';
    const password =
      providerId === 'mega'
        ? status.credentials.megaPasswordHint || ''
        : status.credentials.webdavPassword || '';

    if (!baseUrl) {
      throw new Error(`${providerName} URL is not configured.`);
    }

    webdavFolderPrefix = (status.credentials.webdavFolder || 'PustakHub').replace(/^\/+|\/+$/g, '');
    webdavBase = baseUrl.replace(/\/+$/, '');
    webdavTargetUrl = `${webdavBase}/${webdavFolderPrefix}/pustak-sync-state.json`;
    webdavAuthHeader = username ? { Authorization: encodeBasicAuth(username, password) } : {};

    try {
      const getRes = await remoteStorageRequest(webdavTargetUrl, 'GET', webdavAuthHeader);
      if (getRes.status === 404) {
        remoteOutcome = { status: 'NOT_FOUND' };
      } else if (!getRes.ok) {
        remoteOutcome = {
          status: 'ERROR',
          reason: `${providerName}: download failed (HTTP ${getRes.status}).`,
        };
      } else {
        remoteOutcome = await parseRemotePayloadAsync(getRes.text, providerName);
      }
    } catch (err: unknown) {
      remoteOutcome = {
        status: 'ERROR',
        reason: `${providerName}: ${getErrorMessage(err, 'failed to reach remote storage.')}`,
      };
    }
  } else if (providerId === 'local_folder') {
    try {
      localDirHandle = await getDirectoryHandle('sync_folder');
      if (localDirHandle) {
        if (typeof localDirHandle.queryPermission === 'function') {
          let perm = await localDirHandle.queryPermission({ mode: 'read' });
          if (perm !== 'granted' && typeof localDirHandle.requestPermission === 'function') {
            perm = await localDirHandle.requestPermission({ mode: 'read' });
          }
          if (perm !== 'granted') {
            remoteOutcome = {
              status: 'ERROR',
              reason: `${providerName}: read permission denied for sync folder.`,
            };
          }
        }
        if (remoteOutcome === null) {
          const fileHandle = await localDirHandle.getFileHandle('pustak-sync-state.json');
          const file = await fileHandle.getFile();
          const text = await file.text();
          remoteOutcome = await parseRemotePayloadAsync(text, providerName);
        }
      } else {
        const mirrorStr = localStorage.getItem('pustak_local_sync_mirror_v1');
        remoteOutcome =
          mirrorStr === null
            ? { status: 'NOT_FOUND' }
            : await parseRemotePayloadAsync(mirrorStr, providerName);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'NotFoundError') {
        remoteOutcome = { status: 'NOT_FOUND' };
      } else {
        remoteOutcome = {
          status: 'ERROR',
          reason: `${providerName}: ${getErrorMessage(err, 'failed to read local sync file.')}`,
        };
      }
    }
  } else if (providerId === 's3') {
    s3Endpoint = status.credentials.s3Endpoint || '';
    s3Bucket = status.credentials.s3Bucket || '';
    s3Region = status.credentials.s3Region || 'us-east-1';
    s3AccessKey = status.credentials.s3AccessKey || '';
    s3SecretKey = status.credentials.s3SecretKey || '';
    const s3Prefix = status.credentials.s3Prefix || 'pustak-hub';
    if (!s3Endpoint || !s3Bucket || !s3AccessKey || !s3SecretKey) {
      throw new Error('Incomplete S3 / MinIO configuration.');
    }
    s3KeyPath = `${s3Prefix.replace(/^\/+|\/+$/g, '')}/pustak-sync-state.json`;

    try {
      const getSigned = await signS3Request(
        'GET',
        s3Endpoint,
        s3Bucket,
        s3KeyPath,
        s3Region,
        s3AccessKey,
        s3SecretKey
      );
      const getRes = await remoteStorageRequest(getSigned.url, 'GET', getSigned.headers);
      if (getRes.status === 404) {
        remoteOutcome = { status: 'NOT_FOUND' };
      } else if (!getRes.ok) {
        remoteOutcome = {
          status: 'ERROR',
          reason: `${providerName}: download failed (HTTP ${getRes.status}).`,
        };
      } else {
        remoteOutcome = await parseRemotePayloadAsync(getRes.text, providerName);
      }
    } catch (err: unknown) {
      remoteOutcome = {
        status: 'ERROR',
        reason: `${providerName}: ${getErrorMessage(err, 'failed to reach S3 / MinIO.')}`,
      };
    }
  }

  if (remoteOutcome === null) {
    remoteOutcome = {
      status: 'ERROR',
      reason: `${providerName}: unsupported sync provider or empty download result.`,
    };
  }

  // ==========================================
  // PHASE 2: ABORT ON ERROR (SKIP UPLOAD & lastSyncedAt)
  // ==========================================
  if (remoteOutcome.status === 'ERROR') {
    updateProviderStatus(providerId, (prev) => ({ ...prev, lastError: remoteOutcome.reason }));
    throw new Error(remoteOutcome.reason);
  }

  // ==========================================
  // PHASE 3: MERGE & VALIDATE BEFORE ANY UPLOAD
  // ==========================================
  const mergedPayload =
    remoteOutcome.status === 'FOUND'
      ? mergePustakData(localPayload, remoteOutcome.payload)
      : localPayload;

  if (!isValidSyncPayload(mergedPayload)) {
    const reason = `${providerName}: merged payload failed validation; sync aborted.`;
    updateProviderStatus(providerId, (prev) => ({ ...prev, lastError: reason }));
    throw new Error(reason);
  }

  if (remoteOutcome.status === 'FOUND') {
    const maxLiveBooks = Math.max(
      countLiveBooks(localPayload.books),
      countLiveBooks(remoteOutcome.payload.books)
    );
    const mergedLiveBooks = countLiveBooks(mergedPayload.books);
    if (!options?.bypassDropGuard && maxLiveBooks >= 10 && mergedLiveBooks * 10 < maxLiveBooks * 7) {
      const reason = 'Sync stopped to protect your library';
      updateProviderStatus(providerId, (prev) => ({ ...prev, lastError: reason }));
      throw new Error(reason);
    }
  }

  if (
    !options?.pullOnly &&
    remoteOutcome.status === 'NOT_FOUND' &&
    Boolean(status.lastSyncedAt) &&
    !options?.confirmMissingRemote
  ) {
    updateProviderStatus(providerId, (prev) => ({
      ...prev,
      lastError: 'Remote file is missing, upload your local library?',
    }));
    throw new Error('SYNC_REMOTE_MISSING_CONFIRM');
  }

  // ==========================================
  // PHASE 4: SAFETY COPY & GATED UPLOAD (FOUND OR NOT_FOUND ONLY)
  // ==========================================
  if (!options?.pullOnly && (remoteOutcome.status === 'FOUND' || remoteOutcome.status === 'NOT_FOUND')) {
    if (remoteOutcome.status === 'FOUND') {
      await saveRemoteSafetyCopy(providerId, remoteOutcome.rawText, providerName);
    }

    if (providerId === 'gdrive') {
      if (!gdrivePassphrase || gdrivePassphrase.length < 4) {
        throw new Error('SYNC_PASSPHRASE_REQUIRED');
      }
      const serializedMerged = await stringifyJsonOffThread(mergedPayload);
      const encryptedBody = await encryptBackupString(
        serializedMerged,
        gdrivePassphrase
      );
      const uploadedId = await executeWithGoogleAuthRetry((gdriveToken) =>
        gdriveUploadFile(
          gdriveToken,
          'pushtakhub-sync.enc',
          encryptedBody,
          gdriveIsLegacyJsonFile ? undefined : gdriveSyncFileId
        )
      );
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        credentials: { ...prev.credentials, gdriveSyncFileId: uploadedId },
      }));
    } else if (providerId === 'dropbox') {
      const serializedMerged = await stringifyJsonOffThread(mergedPayload);
      await dropboxUpload(dropboxToken, dropboxSyncPath, serializedMerged);
    } else if (providerId === 'webdav' || providerId === 'mega') {
      const mkcolRes = await remoteStorageRequest(
        `${webdavBase}/${webdavFolderPrefix}`,
        'MKCOL',
        webdavAuthHeader
      );
      if (!mkcolRes.ok && ![301, 405, 409].includes(mkcolRes.status)) {
        throw new Error(`${providerName}: folder creation failed (HTTP ${mkcolRes.status}).`);
      }
      const serializedMerged = await stringifyJsonOffThread(mergedPayload);
      const putRes = await remoteStorageRequest(
        webdavTargetUrl,
        'PUT',
        { ...webdavAuthHeader, 'Content-Type': 'application/json' },
        serializedMerged
      );
      if (!putRes.ok) {
        throw new Error(`${providerName}: upload returned HTTP ${putRes.status}.`);
      }
    } else if (providerId === 'local_folder') {
      if (localDirHandle) {
        const serializedPretty = await stringifyJsonOffThread(mergedPayload, 2);
        const wrote = await writeFileToDirectoryHandle(
          localDirHandle,
          'pustak-sync-state.json',
          serializedPretty
        );
        if (!wrote) {
          throw new Error(`${providerName}: failed to write sync file to folder.`);
        }
      } else {
        await remoteStorageFallbackSync(mergedPayload, options?.pullOnly);
      }
    } else if (providerId === 's3') {
      const bodyStr = await stringifyJsonOffThread(mergedPayload);
      const putSigned = await signS3Request(
        'PUT',
        s3Endpoint,
        s3Bucket,
        s3KeyPath,
        s3Region,
        s3AccessKey,
        s3SecretKey,
        bodyStr
      );
      const putRes = await remoteStorageRequest(
        putSigned.url,
        'PUT',
        { ...putSigned.headers, 'Content-Type': 'application/json' },
        bodyStr
      );
      if (!putRes.ok) throw new Error(`${providerName}: S3 upload failed (HTTP ${putRes.status}).`);
    }
  }

  const nowIso = new Date().toISOString();
  const nextMap = updateProviderStatus(providerId, (prev) => ({
    ...prev,
    lastSyncedAt: nowIso,
    lastError: null,
  }));

  return {
    mergedPayload,
    providerStatus: nextMap[providerId],
  };
}

async function remoteStorageFallbackSync(payload: PustakSyncPayload, pullOnly?: boolean): Promise<void> {
  if (pullOnly) return;
  localStorage.setItem('pustak_local_sync_mirror_v1', JSON.stringify(payload));
}

// ==========================================
// MULTI-DESTINATION HISTORY BACKUP (ROTATING 4)
// ==========================================
export async function backupToProvider(
  providerId: ActiveProviderId,
  payload: PustakSyncPayload,
  backupRules: BackupRules,
  options?: { force?: boolean; triggerDownloadIfNoHandle?: boolean }
): Promise<{
  skippedUnchanged?: boolean;
  snapshot?: BackupSnapshotRecord;
}> {
  const statuses = loadProviderStatuses();
  const status = statuses[providerId];
  if (!status?.connected) {
    throw new Error(`${providerId} is not connected.`);
  }

  const hash = await computePayloadHash(payload);
  if (!options?.force && backupRules.onlyIfChanged && backupRules.lastBackupHash === hash) {
    return { skippedUnchanged: true };
  }

  const plainJson = await stringifyJsonOffThread(payload, 2);
  const syncPassphrase = (loadSyncRules().syncPassphrase || '').trim();
  const effectivePassword =
    backupRules.encryptWithPassword && backupRules.encryptionPassword
      ? backupRules.encryptionPassword
      : providerId === 'gdrive' && syncPassphrase.length >= 4
        ? syncPassphrase
        : '';
  const shouldEncrypt = Boolean(effectivePassword && effectivePassword.length >= 4);
  const serialized = shouldEncrypt
    ? await encryptBackupString(plainJson, effectivePassword)
    : plainJson;

  const now = new Date();
  const filename = formatBackupFilename(now, shouldEncrypt);
  const snapshotId = `snap_${now.getTime()}_${Math.random().toString(36).slice(2, 6)}`;
  let remoteFileId: string | undefined;

  const existingAll = loadBackupSnapshots();
  const providerHistory = existingAll[providerId] || [];

  if (providerId === 'gdrive') {
    remoteFileId = await executeWithGoogleAuthRetry((token) =>
      gdriveUploadFile(token, filename, serialized)
    );
  } else if (providerId === 'dropbox') {
    const token = status.credentials.dropboxToken;
    if (!token) throw new Error('Dropbox token missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub/Backups').replace(/\/+$/, '');
    const remotePath = `${folder}/${filename}`;
    await dropboxUpload(token, remotePath, serialized);
    remoteFileId = remotePath;
  } else if (providerId === 'webdav' || providerId === 'mega') {
    const baseUrl =
      providerId === 'mega' ? status.credentials.megaBridgeUrl : status.credentials.webdavUrl;
    const username =
      providerId === 'mega' ? status.credentials.megaEmail || '' : status.credentials.webdavUsername || '';
    const password =
      providerId === 'mega' ? status.credentials.megaPasswordHint || '' : status.credentials.webdavPassword || '';
    if (!baseUrl) throw new Error('Remote URL not configured.');
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const folderPrefix = (status.credentials.webdavFolder || 'PustakHub/Backups').replace(/^\/+|\/+$/g, '');
    const authHeader: Record<string, string> = username
      ? { Authorization: encodeBasicAuth(username, password) }
      : {};
    await remoteStorageRequest(`${cleanBase}/${folderPrefix}`, 'MKCOL', authHeader).catch(() => {});
    const targetUrl = `${cleanBase}/${folderPrefix}/${filename}`;
    const putRes = await remoteStorageRequest(
      targetUrl,
      'PUT',
      { ...authHeader, 'Content-Type': 'application/json' },
      serialized
    );
    if (!putRes.ok) throw new Error(`Backup upload failed (${putRes.status})`);
    remoteFileId = targetUrl;
  } else if (providerId === 'local_folder') {
    const dirHandle = (await getDirectoryHandle('backup_folder')) || (await getDirectoryHandle('sync_folder'));
    if (dirHandle) {
      const wrote = await writeFileToDirectoryHandle(dirHandle, filename, serialized);
      if (!wrote && options?.triggerDownloadIfNoHandle) {
        triggerBrowserDownload(filename, serialized);
      }
    } else if (options?.triggerDownloadIfNoHandle) {
      triggerBrowserDownload(filename, serialized);
    }
  } else if (providerId === 's3') {
    const { s3Endpoint, s3Bucket, s3Region = 'us-east-1', s3AccessKey, s3SecretKey, s3Prefix = 'pustak-hub/backups' } =
      status.credentials;
    if (!s3Endpoint || !s3Bucket || !s3AccessKey || !s3SecretKey) {
      throw new Error('Incomplete S3 configuration.');
    }
    const keyPath = `${s3Prefix.replace(/^\/+|\/+$/g, '')}/${filename}`;
    const signed = await signS3Request('PUT', s3Endpoint, s3Bucket, keyPath, s3Region, s3AccessKey, s3SecretKey, serialized);
    const putRes = await remoteStorageRequest(
      signed.url,
      'PUT',
      { ...signed.headers, 'Content-Type': 'application/json' },
      serialized
    );
    if (!putRes.ok) throw new Error(`S3 backup upload failed (${putRes.status})`);
    remoteFileId = keyPath;
  }

  const snapRecord: BackupSnapshotRecord = {
    id: snapshotId,
    filename,
    provider: providerId,
    createdAt: now.toISOString(),
    sizeBytes: new Blob([serialized]).size,
    encrypted: shouldEncrypt,
    hash,
    remoteFileId,
    data: providerId === 'local_folder' && serialized.length < 650_000 ? serialized : undefined,
  };

  const maxKeep = providerId === 'gdrive' ? 5 : 4;
  const { kept, pruned } = rotateSnapshots([snapRecord, ...providerHistory], maxKeep);

  // Rotate remote snapshots (delete oldest beyond 4)
  for (const old of pruned) {
    if (providerId === 'gdrive' && old.remoteFileId) {
      await executeWithGoogleAuthRetry((token) => gdriveDeleteFile(token, old.remoteFileId!)).catch(() => {});
    } else if (providerId === 'dropbox' && old.remoteFileId && status.credentials.dropboxToken) {
      await dropboxDelete(status.credentials.dropboxToken, old.remoteFileId);
    } else if (providerId === 'local_folder') {
      const dirHandle = (await getDirectoryHandle('backup_folder')) || (await getDirectoryHandle('sync_folder'));
      if (dirHandle) await deleteFileFromDirectoryHandle(dirHandle, old.filename);
    }
  }

  saveBackupSnapshotsForProvider(providerId, kept);
  updateProviderStatus(providerId, (prev) => ({
    ...prev,
    lastBackupAt: now.toISOString(),
    lastError: null,
  }));

  return { snapshot: snapRecord };
}

// ==========================================
// RESTORE SNAPSHOT / REMOTE FROM CLOUD
// ==========================================
export async function restoreFromProvider(
  providerId: ActiveProviderId,
  decryptionPassword?: string
): Promise<PustakSyncPayload> {
  const statuses = loadProviderStatuses();
  const status = statuses[providerId];
  if (!status?.connected) {
    throw new Error(`${providerId} is not connected.`);
  }

  let rawText: string | null = null;

  if (providerId === 'gdrive') {
    rawText = await executeWithGoogleAuthRetry(async (token) => {
      const encFiles = await gdriveFindFile(token, 'pushtakhub-sync.enc', true);
      if (encFiles.length > 0) {
        return gdriveDownloadFile(token, encFiles[0].id);
      }
      const legacyFiles = await gdriveFindFile(token, 'pustak-sync-state.json', true);
      if (legacyFiles.length > 0) {
        return gdriveDownloadFile(token, legacyFiles[0].id);
      }
      const snaps = await gdriveFindFile(token, 'Pustak-backup-', false);
      if (snaps.length > 0) return gdriveDownloadFile(token, snaps[0].id);
      return null;
    });
  } else if (providerId === 'dropbox') {
    const token = status.credentials.dropboxToken;
    if (!token) throw new Error('Dropbox token missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub').replace(/\/+$/, '');
    rawText = await dropboxDownload(token, `${folder}/pustak-sync-state.json`);
  } else if (providerId === 'webdav' || providerId === 'mega') {
    const baseUrl =
      providerId === 'mega' ? status.credentials.megaBridgeUrl : status.credentials.webdavUrl;
    const username =
      providerId === 'mega' ? status.credentials.megaEmail || '' : status.credentials.webdavUsername || '';
    const password =
      providerId === 'mega' ? status.credentials.megaPasswordHint || '' : status.credentials.webdavPassword || '';
    if (!baseUrl) throw new Error('Remote URL missing.');
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const folderPrefix = (status.credentials.webdavFolder || 'PustakHub').replace(/^\/+|\/+$/g, '');
    const authHeader: Record<string, string> = username
      ? { Authorization: encodeBasicAuth(username, password) }
      : {};
    const res = await remoteStorageRequest(`${cleanBase}/${folderPrefix}/pustak-sync-state.json`, 'GET', authHeader);
    if (res.ok) rawText = res.text;
  } else if (providerId === 'local_folder') {
    const snapshots = loadBackupSnapshots().local_folder || [];
    const dirHandle = (await getDirectoryHandle('backup_folder')) || (await getDirectoryHandle('sync_folder'));
    if (dirHandle) {
      rawText = await readFileFromDirectoryHandle(dirHandle, 'pustak-sync-state.json');
      if (!rawText && snapshots[0]?.filename) {
        rawText = await readFileFromDirectoryHandle(dirHandle, snapshots[0].filename);
      }
    }
    if (!rawText && snapshots[0]?.data) {
      rawText = snapshots[0].data;
    }
  } else if (providerId === 's3') {
    const { s3Endpoint, s3Bucket, s3Region = 'us-east-1', s3AccessKey, s3SecretKey, s3Prefix = 'pustak-hub' } =
      status.credentials;
    if (!s3Endpoint || !s3Bucket || !s3AccessKey || !s3SecretKey) {
      throw new Error('S3 configuration incomplete.');
    }
    const keyPath = `${s3Prefix.replace(/^\/+|\/+$/g, '')}/pustak-sync-state.json`;
    const signed = await signS3Request('GET', s3Endpoint, s3Bucket, keyPath, s3Region, s3AccessKey, s3SecretKey);
    const res = await remoteStorageRequest(signed.url, 'GET', signed.headers);
    if (res.ok) rawText = res.text;
  }

  if (!rawText) {
    throw new Error('No cloud snapshot found for this provider.');
  }

  const effectivePass = decryptionPassword || loadSyncRules().syncPassphrase || '';
  const decodedText = isEncryptedEnvelope(rawText)
    ? await decryptBackupString(rawText, effectivePass)
    : rawText;

  const parsed = await parseJsonOffThread<PustakSyncPayload>(decodedText);
  if (!parsed || !Array.isArray(parsed.books)) {
    throw new Error('Cloud file is not a valid Pustak Hub backup.');
  }
  return parsed;
}
