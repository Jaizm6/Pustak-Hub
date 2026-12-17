import { BackupSnapshotRecord, PustakSyncPayload } from '../types/sync';
import { parseJsonOffThread, stringifyJsonOffThread } from './jsonWorker';

export interface EncryptedBackupEnvelope {
  format: 'pustak-aes-256-gcm-v1';
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: string;
}

export function formatBackupFilename(date = new Date(), encrypted = false): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ext = encrypted ? 'enc.json' : 'json';
  return `Pustak-backup-${yyyy}-${mm}-${dd}-${hh}${min}.${ext}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function computePayloadHash(payload: PustakSyncPayload): Promise<string> {
  // Hash canonical library content (exclude volatile payload.updatedAt so identical state has identical hash)
  const canonical = await stringifyJsonOffThread({
    books: payload.books,
    shelves: payload.shelves,
    vocabWords: payload.vocabWords,
    readingGoal: payload.readingGoal,
    theme: payload.theme,
  });

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Fallback FNV-1a 64-bit style hex
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

async function deriveAesKey(password: string, salt: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

export async function encryptBackupString(plaintext: string, password: string): Promise<string> {
  if (!password || password.length < 4) {
    throw new Error('Encryption password must be at least 4 characters.');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto AES-256-GCM encryption is unavailable in this browser context.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt, ['encrypt']);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    encoded
  );

  const envelope: EncryptedBackupEnvelope = {
    format: 'pustak-aes-256-gcm-v1',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    createdAt: new Date().toISOString(),
  };

  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackupString(rawJson: string, password: string): Promise<string> {
  const parsed = await parseJsonOffThread<Partial<EncryptedBackupEnvelope>>(rawJson);
  if (parsed?.format !== 'pustak-aes-256-gcm-v1' || !parsed.salt || !parsed.iv || !parsed.ciphertext) {
    return rawJson;
  }
  if (!password) {
    throw new Error('This backup is encrypted with AES-256-GCM. Please enter your backup password.');
  }
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const cipherBytes = base64ToBytes(parsed.ciphertext);
  const key = await deriveAesKey(password, salt, ['decrypt']);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipherBytes as BufferSource
  );
  return new TextDecoder().decode(plainBuffer);
}

export function isEncryptedEnvelope(rawJson: string): boolean {
  try {
    const parsed = JSON.parse(rawJson);
    return parsed?.format === 'pustak-aes-256-gcm-v1';
  } catch {
    return false;
  }
}

export function rotateSnapshots(
  snapshots: BackupSnapshotRecord[],
  maxSnapshots = 4
): { kept: BackupSnapshotRecord[]; pruned: BackupSnapshotRecord[] } {
  const sorted = [...snapshots].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  return {
    kept: sorted.slice(0, maxSnapshots),
    pruned: sorted.slice(maxSnapshots),
  };
}
