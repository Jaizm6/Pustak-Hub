import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { FileOpener } from '@capacitor-community/file-opener';
import type { Book } from '../types/book';
import {
  MAX_SOURCES_PER_BOOK,
  normalizeAndValidateSourceUrl,
  sanitizeSourceTitle,
} from './bookSources';

export interface ExternalBookLink {
  id: string;
  label: string;
  url: string;
}

const CACHE_DIR = 'external-reader-tmp';

const EXT_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  txt: 'text/plain',
  cbz: 'application/vnd.comicbook+zip',
  cbr: 'application/vnd.comicbook-rar',
  mobi: 'application/x-mobipocket-ebook',
  azw3: 'application/vnd.amazon.ebook',
  fb2: 'application/x-fictionbook+xml',
  djvu: 'image/vnd.djvu',
  rtf: 'application/rtf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Only http:// and https:// URLs may be opened externally.
 */
export function isAllowedExternalUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const KNOWN_LINK_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'tgLink', label: 'Telegram' },
  { key: 'gdriveUrl', label: 'Google Drive' },
  { key: 'pdfDriveUrl', label: 'PDF Drive' },
  { key: 'externalUrl', label: 'External Link' },
  { key: 'readUrl', label: 'Reading Link' },
  { key: 'downloadUrl', label: 'Download Link' },
  { key: 'sourceUrl', label: 'Source Link' },
  { key: 'webUrl', label: 'Web Link' },
  { key: 'link', label: 'Book Link' },
  { key: 'url', label: 'Book Link' },
];

export function getBookExternalLinks(book: Book): ExternalBookLink[] {
  const seenUrls = new Set<string>();
  const tombstonedUrls = new Set<string>();
  const links: ExternalBookLink[] = [];

  // 1. Live book.sources first
  if (Array.isArray(book.sources)) {
    for (const source of book.sources) {
      if (!source || typeof source !== 'object') continue;
      const checked = normalizeAndValidateSourceUrl(source.url);
      if (source.deletedAt) {
        if (checked.ok) tombstonedUrls.add(checked.url);
        continue;
      }
      if (!checked.ok || seenUrls.has(checked.url)) continue;
      seenUrls.add(checked.url);
      links.push({
        id: source.id,
        label: sanitizeSourceTitle(source.title, checked.url),
        url: checked.url,
      });
      if (links.length >= MAX_SOURCES_PER_BOOK) return links;
    }
  }

  // 2. Any legacy fields not yet migrated (and not tombstoned in sources)
  const record = book as unknown as Record<string, unknown>;
  for (const field of KNOWN_LINK_FIELDS) {
    if (links.length >= MAX_SOURCES_PER_BOOK) break;
    const val = record[field.key];
    if (typeof val !== 'string') continue;
    const checked = normalizeAndValidateSourceUrl(val);
    if (!checked.ok) continue;
    if (seenUrls.has(checked.url) || tombstonedUrls.has(checked.url)) continue;
    seenUrls.add(checked.url);
    links.push({ id: field.key, label: field.label, url: checked.url });
  }

  return links;
}

function openViaSystemAnchor(url: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}

/**
 * Open an http(s) URL in Capacitor Browser on native or in the system browser
 * via rel="noopener noreferrer" anchor on web. Never loads inside the app WebView.
 */
export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  const checked = normalizeAndValidateSourceUrl(rawUrl);
  if (!checked.ok || !isAllowedExternalUrl(checked.url)) return false;
  const safeUrl = checked.url;

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url: safeUrl });
      return true;
    } catch {
      return openViaSystemAnchor(safeUrl);
    }
  }

  return openViaSystemAnchor(safeUrl);
}

function inferMimeType(file: File): string {
  if (file.type && file.type.trim()) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return EXT_TO_MIME[ext] || 'application/octet-stream';
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned || 'book.pdf';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode file'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

async function deleteCachedFileQuietly(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Cache });
  } catch {
    // Already removed or unavailable
  }
}

function scheduleCleanupOnReturn(path: string): void {
  if (typeof document === 'undefined') return;
  let sawHidden = false;
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      sawHidden = true;
    } else if (document.visibilityState === 'visible' && sawHidden) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void deleteCachedFileQuietly(path);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
}

/**
 * Remove any temporary external-reader cache copies left over from a previous session.
 */
export async function cleanupCachedReaderFiles(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.rmdir({
      path: CACHE_DIR,
      directory: Directory.Cache,
      recursive: true,
    });
  } catch {
    // Directory did not exist or already cleaned
  }
}

/**
 * Write a user-picked file to app cache, open it via the Android "Open with" chooser
 * so the user can select PaperWren, MJ PDF, ReadEra, etc., and clean up the cache copy
 * when returning to the app (or on next startup).
 */
export async function openPickedFileInExternalReader(
  file: File
): Promise<{ ok: boolean; message?: string }> {
  if (!Capacitor.isNativePlatform()) {
    try {
      const blobUrl = URL.createObjectURL(file);
      const opened = openViaSystemAnchor(blobUrl);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      return opened
        ? { ok: true, message: `Opened "${file.name}" in browser` }
        : { ok: false, message: 'Could not open file in browser' };
    } catch {
      return { ok: false, message: 'Could not open file in browser' };
    }
  }

  const safeName = sanitizeFileName(file.name);
  const cachePath = `${CACHE_DIR}/${Date.now()}-${safeName}`;
  const contentType = inferMimeType(file);

  try {
    const base64Data = await fileToBase64(file);
    await Filesystem.writeFile({
      path: cachePath,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });

    const { uri } = await Filesystem.getUri({
      path: cachePath,
      directory: Directory.Cache,
    });

    scheduleCleanupOnReturn(cachePath);

    await FileOpener.open({
      filePath: uri,
      contentType,
      openWithDefault: false,
    });

    return { ok: true };
  } catch {
    await deleteCachedFileQuietly(cachePath);
    return {
      ok: false,
      message: 'No compatible reader app opened this file.',
    };
  }
}
