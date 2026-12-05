import {
  ActiveProviderId,
  BackupRules,
  BackupSnapshotRecord,
  PustakSyncPayload,
  ProviderStatus,
} from '../types/sync';
import { mergePustakData } from './syncMerge';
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
    id: 'telegram',
    name: 'Telegram',
    subtitle: 'Bot chat vault sync & encrypted JSON backups',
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
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    throw new Error('Google Drive OAuth session expired. Click Connect to refresh permissions.');
  }
  if (!res.ok) {
    throw new Error(`Google Drive list error (${res.status})`);
  }
  const json = await res.json();
  return json.files || [];
}

async function gdriveDownloadFile(accessToken: string, fileId: string): Promise<string> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) throw new Error(`Google Drive download error (${res.status})`);
  return res.text();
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
    throw new Error(`Google Drive upload error (${res.status}): ${errText.slice(0, 120)}`);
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
async function dropboxDownload(token: string, path: string): Promise<string | null> {
  const res = await fetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Dropbox-API-Arg': JSON.stringify({ path }),
    },
  });
  if (res.status === 409) return null; // Not found yet
  if (!res.ok) throw new Error(`Dropbox download failed (${res.status})`);
  return res.text();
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
// TELEGRAM HELPERS (VIA SERVER PROXY)
// ==========================================
async function callTelegramProxy(payload: Record<string, any>): Promise<any> {
  const res = await fetch('/api/proxy/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || data.description || 'Telegram Bot API request failed.');
  }
  return data;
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
  const res = await fetch('/api/proxy/remote-storage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
  options?: { pullOnly?: boolean; syncPassphrase?: string }
): Promise<{
  mergedPayload: PustakSyncPayload;
  providerStatus: ProviderStatus;
}> {
  const statuses = loadProviderStatuses();
  const status = statuses[providerId];
  if (!status?.connected) {
    throw new Error(`${providerId} is not connected.`);
  }

  let remotePayload: PustakSyncPayload | null = null;
  let mergedPayload = localPayload;

  if (providerId === 'gdrive') {
    const token = status.credentials.gdriveAccessToken;
    if (!token) {
      throw new Error('Google Drive token missing. Connect Google Drive first.');
    }
    const passphrase = (options?.syncPassphrase ?? loadSyncRules().syncPassphrase ?? '').trim();

    let syncFileId = status.credentials.gdriveSyncFileId;
    let isLegacyJsonFile = false;

    if (!syncFileId) {
      const encFiles = await gdriveFindFile(token, 'pushtakhub-sync.enc', true);
      if (encFiles.length > 0) {
        syncFileId = encFiles[0].id;
      } else {
        const legacyFiles = await gdriveFindFile(token, 'pustak-sync-state.json', true);
        if (legacyFiles.length > 0) {
          syncFileId = legacyFiles[0].id;
          isLegacyJsonFile = true;
        }
      }
    }

    if (syncFileId) {
      let remoteStr: string | null = null;
      try {
        remoteStr = await gdriveDownloadFile(token, syncFileId);
      } catch {
        syncFileId = undefined;
      }
      if (remoteStr) {
        if (isEncryptedEnvelope(remoteStr)) {
          if (!passphrase || passphrase.length < 4) {
            throw new Error('SYNC_PASSPHRASE_REQUIRED');
          }
          try {
            const plain = await decryptBackupString(remoteStr, passphrase);
            remotePayload = JSON.parse(plain) as PustakSyncPayload;
          } catch {
            throw new Error('SYNC_PASSPHRASE_INVALID');
          }
        } else {
          try {
            remotePayload = JSON.parse(remoteStr) as PustakSyncPayload;
          } catch {}
        }
      }
    }

    mergedPayload = remotePayload
      ? mergePustakData(localPayload, remotePayload)
      : localPayload;

    if (!options?.pullOnly) {
      if (!passphrase || passphrase.length < 4) {
        throw new Error('SYNC_PASSPHRASE_REQUIRED');
      }
      const encryptedBody = await encryptBackupString(
        JSON.stringify(mergedPayload),
        passphrase
      );
      const uploadedId = await gdriveUploadFile(
        token,
        'pushtakhub-sync.enc',
        encryptedBody,
        isLegacyJsonFile ? undefined : syncFileId
      );
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        credentials: { ...prev.credentials, gdriveSyncFileId: uploadedId },
      }));
    }
  } else if (providerId === 'dropbox') {
    const token = status.credentials.dropboxToken;
    if (!token) throw new Error('Dropbox token is missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub').replace(/\/+$/, '');
    const syncPath = `${folder}/pustak-sync-state.json`;

    const remoteStr = await dropboxDownload(token, syncPath);
    if (remoteStr) {
      remotePayload = JSON.parse(remoteStr) as PustakSyncPayload;
    }
    mergedPayload = remotePayload
      ? mergePustakData(localPayload, remotePayload)
      : localPayload;

    if (!options?.pullOnly) {
      await dropboxUpload(token, syncPath, JSON.stringify(mergedPayload));
    }
  } else if (providerId === 'telegram') {
    const { telegramBotToken, telegramChatId, telegramLastSyncFileId } = status.credentials;
    if (!telegramBotToken || !telegramChatId) {
      throw new Error('Telegram Bot Token and Chat ID are required.');
    }

    // Check known fileId or recent bot updates for newer sync file
    let latestFileId = telegramLastSyncFileId;
    try {
      const updates = await callTelegramProxy({
        botToken: telegramBotToken,
        action: 'getUpdates',
      });
      const list = Array.isArray(updates.result) ? updates.result : [];
      for (let i = list.length - 1; i >= 0; i--) {
        const msg = list[i]?.message || list[i]?.channel_post;
        if (
          msg &&
          String(msg.chat?.id) === String(telegramChatId).trim() &&
          msg.document?.file_name === 'pustak-sync-state.json'
        ) {
          latestFileId = msg.document.file_id;
          break;
        }
      }
    } catch {}

    if (latestFileId) {
      try {
        const dl = await callTelegramProxy({
          botToken: telegramBotToken,
          action: 'getFile',
          fileId: latestFileId,
        });
        if (dl.content) {
          remotePayload = JSON.parse(dl.content) as PustakSyncPayload;
        }
      } catch {}
    }

    mergedPayload = remotePayload
      ? mergePustakData(localPayload, remotePayload)
      : localPayload;

    if (!options?.pullOnly) {
      const sent = await callTelegramProxy({
        botToken: telegramBotToken,
        chatId: telegramChatId,
        action: 'sendDocument',
        filename: 'pustak-sync-state.json',
        content: JSON.stringify(mergedPayload),
      });
      const newFileId = sent?.result?.document?.file_id;
      if (newFileId) {
        updateProviderStatus('telegram', (prev) => ({
          ...prev,
          credentials: { ...prev.credentials, telegramLastSyncFileId: newFileId },
        }));
      }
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
      throw new Error(`${providerId === 'mega' ? 'MEGA bridge' : 'WebDAV'} URL is not configured.`);
    }

    const folderPrefix = (status.credentials.webdavFolder || 'PustakHub').replace(/^\/+|\/+$/g, '');
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanBase}/${folderPrefix}/pustak-sync-state.json`;
    const authHeader: Record<string, string> = username
      ? { Authorization: encodeBasicAuth(username, password) }
      : {};

    const getRes = await remoteStorageRequest(targetUrl, 'GET', authHeader);
    if (getRes.ok && getRes.text) {
      try {
        remotePayload = JSON.parse(getRes.text) as PustakSyncPayload;
      } catch {}
    }

    mergedPayload = remotePayload
      ? mergePustakData(localPayload, remotePayload)
      : localPayload;

    if (!options?.pullOnly) {
      await remoteStorageRequest(`${cleanBase}/${folderPrefix}`, 'MKCOL', authHeader).catch(() => {});
      const putRes = await remoteStorageRequest(
        targetUrl,
        'PUT',
        { ...authHeader, 'Content-Type': 'application/json' },
        JSON.stringify(mergedPayload)
      );
      if (!putRes.ok) {
        throw new Error(`Upload returned HTTP ${putRes.status}`);
      }
    }
  } else if (providerId === 'local_folder') {
    const dirHandle = await getDirectoryHandle('sync_folder');
    if (dirHandle) {
      const existingStr = await readFileFromDirectoryHandle(dirHandle, 'pustak-sync-state.json');
      if (existingStr) {
        try {
          remotePayload = JSON.parse(existingStr) as PustakSyncPayload;
        } catch {}
      }
      mergedPayload = remotePayload
        ? mergePustakData(localPayload, remotePayload)
        : localPayload;

      if (!options?.pullOnly) {
        await writeFileToDirectoryHandle(
          dirHandle,
          'pustak-sync-state.json',
          JSON.stringify(mergedPayload, null, 2)
        );
      }
    } else {
      // Offline local mirror fallback when browser doesn't have an active directory handle
      await remoteStorageFallbackSync(localPayload, options?.pullOnly);
      mergedPayload = localPayload;
    }
  } else if (providerId === 's3') {
    const { s3Endpoint, s3Bucket, s3Region = 'us-east-1', s3AccessKey, s3SecretKey, s3Prefix = 'pustak-hub' } =
      status.credentials;
    if (!s3Endpoint || !s3Bucket || !s3AccessKey || !s3SecretKey) {
      throw new Error('Incomplete S3 / MinIO configuration.');
    }
    const keyPath = `${s3Prefix.replace(/^\/+|\/+$/g, '')}/pustak-sync-state.json`;
    const getSigned = await signS3Request('GET', s3Endpoint, s3Bucket, keyPath, s3Region, s3AccessKey, s3SecretKey);
    const getRes = await remoteStorageRequest(getSigned.url, 'GET', getSigned.headers);
    if (getRes.ok && getRes.text) {
      try {
        remotePayload = JSON.parse(getRes.text) as PustakSyncPayload;
      } catch {}
    }

    mergedPayload = remotePayload
      ? mergePustakData(localPayload, remotePayload)
      : localPayload;

    if (!options?.pullOnly) {
      const bodyStr = JSON.stringify(mergedPayload);
      const putSigned = await signS3Request(
        'PUT',
        s3Endpoint,
        s3Bucket,
        keyPath,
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
      if (!putRes.ok) throw new Error(`S3 upload failed (${putRes.status})`);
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
  try {
    localStorage.setItem('pustak_local_sync_mirror_v1', JSON.stringify(payload));
  } catch {}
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

  const plainJson = JSON.stringify(payload, null, 2);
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
    const token = status.credentials.gdriveAccessToken;
    if (!token) throw new Error('Google Drive session missing.');
    remoteFileId = await gdriveUploadFile(token, filename, serialized);
  } else if (providerId === 'dropbox') {
    const token = status.credentials.dropboxToken;
    if (!token) throw new Error('Dropbox token missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub/Backups').replace(/\/+$/, '');
    const remotePath = `${folder}/${filename}`;
    await dropboxUpload(token, remotePath, serialized);
    remoteFileId = remotePath;
  } else if (providerId === 'telegram') {
    const { telegramBotToken, telegramChatId } = status.credentials;
    if (!telegramBotToken || !telegramChatId) throw new Error('Telegram credentials missing.');
    const sent = await callTelegramProxy({
      botToken: telegramBotToken,
      chatId: telegramChatId,
      action: 'sendDocument',
      filename,
      content: serialized,
    });
    remoteFileId = sent?.result?.document?.file_id;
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
    if (providerId === 'gdrive' && old.remoteFileId && status.credentials.gdriveAccessToken) {
      await gdriveDeleteFile(status.credentials.gdriveAccessToken, old.remoteFileId);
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
    const token = status.credentials.gdriveAccessToken;
    if (!token) throw new Error('Google Drive access token missing.');
    const encFiles = await gdriveFindFile(token, 'pushtakhub-sync.enc', true);
    if (encFiles.length > 0) {
      rawText = await gdriveDownloadFile(token, encFiles[0].id);
    } else {
      const legacyFiles = await gdriveFindFile(token, 'pustak-sync-state.json', true);
      if (legacyFiles.length > 0) {
        rawText = await gdriveDownloadFile(token, legacyFiles[0].id);
      } else {
        const snaps = await gdriveFindFile(token, 'Pustak-backup-', false);
        if (snaps.length > 0) rawText = await gdriveDownloadFile(token, snaps[0].id);
      }
    }
  } else if (providerId === 'dropbox') {
    const token = status.credentials.dropboxToken;
    if (!token) throw new Error('Dropbox token missing.');
    const folder = (status.credentials.dropboxFolder || '/Apps/PustakHub').replace(/\/+$/, '');
    rawText = await dropboxDownload(token, `${folder}/pustak-sync-state.json`);
  } else if (providerId === 'telegram') {
    const { telegramBotToken, telegramLastSyncFileId } = status.credentials;
    const snapshots = loadBackupSnapshots().telegram || [];
    const targetFileId = telegramLastSyncFileId || snapshots[0]?.remoteFileId;
    if (!telegramBotToken || !targetFileId) {
      throw new Error('No Telegram cloud file found yet. Run Sync or Backup first.');
    }
    const dl = await callTelegramProxy({
      botToken: telegramBotToken,
      action: 'getFile',
      fileId: targetFileId,
    });
    rawText = dl.content || null;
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

  const parsed = JSON.parse(decodedText) as PustakSyncPayload;
  if (!parsed || !Array.isArray(parsed.books)) {
    throw new Error('Cloud file is not a valid Pustak Hub backup.');
  }
  return parsed;
}
