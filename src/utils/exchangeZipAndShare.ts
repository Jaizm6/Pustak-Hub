import { Capacitor } from '@capacitor/core';
import {
  MAX_EXCHANGE_FILE_BYTES,
  MAX_EXCHANGE_ITEMS_PER_TYPE,
  buildExchangeArchiveFileMap,
  buildExchangeJsonBundle,
  serializeScopeToMarkdownDocument,
  type ExchangeExportScope,
} from './exchangeFormat';
import type { Book, Shelf } from '../types/book';
import { logger } from './logger';

export type ExchangeExportFormat = 'md' | 'zip' | 'json';

export interface GeneratedExchangePayload {
  filename: string;
  mimeType: string;
  data: string | Uint8Array;
  byteLength: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Dynamically loads `fflate` only when building a `.zip` archive so the main bundle stays light.
 */
export async function createZipBytesFromTextMap(
  files: Record<string, string>
): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate');
  const encoded: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(files)) {
    encoded[path] = strToU8(text);
  }
  return zipSync(encoded, { level: 6 });
}

/**
 * Dynamically loads `fflate` to extract `.md` and `.json` files from an imported `.zip` archive.
 */
export async function extractExchangeFilesFromZip(
  zipBytes: Uint8Array
): Promise<{ jsonText?: string; markdownFiles: Array<{ name: string; content: string }> }> {
  if (zipBytes.byteLength > MAX_EXCHANGE_FILE_BYTES) {
    throw new Error('ZIP archive exceeds the 15 MB safety size limit.');
  }
  const { unzipSync, strFromU8 } = await import('fflate');
  const extracted = unzipSync(zipBytes);

  let jsonText: string | undefined;
  const markdownFiles: Array<{ name: string; content: string }> = [];
  const entries = Object.entries(extracted).slice(0, MAX_EXCHANGE_ITEMS_PER_TYPE);

  for (const [rawPath, bytes] of entries) {
    const cleanPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanPath || cleanPath.endsWith('/') || cleanPath.includes('..')) continue;
    if (bytes.byteLength > MAX_EXCHANGE_FILE_BYTES) continue;

    const lower = cleanPath.toLowerCase();
    if (lower === 'bundle.json' || (!jsonText && lower.endsWith('.json') && lower !== 'manifest.json')) {
      jsonText = strFromU8(bytes);
    } else if (lower.endsWith('.md') && !lower.startsWith('lists/')) {
      markdownFiles.push({
        name: cleanPath.split('/').pop() || cleanPath,
        content: strFromU8(bytes),
      });
    }
  }

  return { jsonText, markdownFiles };
}

export async function generateExchangeExportPayload(params: {
  books: readonly Book[];
  shelves?: readonly Shelf[];
  scope: ExchangeExportScope;
  format: ExchangeExportFormat;
}): Promise<GeneratedExchangePayload> {
  const { books, shelves = [], scope, format } = params;
  const dateStamp = new Date().toISOString().split('T')[0];

  if (format === 'json') {
    const bundle = buildExchangeJsonBundle({ books, shelves, scope });
    const jsonText = JSON.stringify(bundle, null, 2);
    const filename =
      scope.kind === 'book'
        ? `pushtak-book-${scope.bookId.slice(0, 8)}-${dateStamp}.json`
        : scope.kind === 'shelf'
          ? `pushtak-list-${scope.shelfId.slice(-8)}-${dateStamp}.json`
          : `pushtak-exchange-${dateStamp}.json`;
    return {
      filename,
      mimeType: 'application/json;charset=utf-8',
      data: jsonText,
      byteLength: new TextEncoder().encode(jsonText).byteLength,
    };
  }

  if (format === 'zip') {
    const fileMap = buildExchangeArchiveFileMap({ books, shelves, scope });
    const zipBytes = await createZipBytesFromTextMap(fileMap);
    const filename =
      scope.kind === 'book'
        ? `pushtak-book-notes-${dateStamp}.zip`
        : scope.kind === 'shelf'
          ? `pushtak-list-bundle-${dateStamp}.zip`
          : `pushtak-notes-bundle-${dateStamp}.zip`;
    return {
      filename,
      mimeType: 'application/zip',
      data: zipBytes,
      byteLength: zipBytes.byteLength,
    };
  }

  const md = serializeScopeToMarkdownDocument({ books, shelves, scope });
  return {
    filename: md.filename,
    mimeType: 'text/markdown;charset=utf-8',
    data: md.content,
    byteLength: new TextEncoder().encode(md.content).byteLength,
  };
}

function triggerBrowserDownload(payload: GeneratedExchangePayload): void {
  const blobPart: BlobPart =
    payload.data instanceof Uint8Array
      ? new Uint8Array(payload.data)
      : payload.data;
  const blob = new Blob([blobPart], { type: payload.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = payload.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Saves an exported file via browser Save File Picker or `<a download>`,
 * OR invokes the native Android/Capacitor Share Sheet (`@capacitor/share` + `@capacitor/filesystem`)
 * or Web Share API (`navigator.share({ files })`).
 */
export async function deliverExchangePayload(params: {
  payload: GeneratedExchangePayload;
  mode: 'share' | 'save';
  shareTitle?: string;
}): Promise<'shared' | 'saved' | 'cancelled'> {
  const { payload, mode, shareTitle = 'Pushtak-Hub Export' } = params;
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (mode === 'share') {
    if (Capacitor.isNativePlatform()) {
      const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
        import('@capacitor/filesystem'),
        import('@capacitor/share'),
      ]);

      const safeFileName = payload.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const cachePath = `exchange/${safeFileName}`;

      if (typeof payload.data === 'string') {
        await Filesystem.writeFile({
          path: cachePath,
          data: payload.data,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
          recursive: true,
        });
      } else {
        await Filesystem.writeFile({
          path: cachePath,
          data: uint8ToBase64(payload.data),
          directory: Directory.Cache,
          recursive: true,
        });
      }

      const { uri } = await Filesystem.getUri({
        path: cachePath,
        directory: Directory.Cache,
      });

      try {
        await Share.share({
          title: shareTitle,
          files: [uri],
          dialogTitle: shareTitle,
        });
        logger.info('ui', 'EXCHANGE_SHARE_NATIVE_OK', 'Shared export via Capacitor Share', {
          sizeBytes: payload.byteLength,
          durationMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start),
        });
        return 'shared';
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('cancel') || msg.includes('dismiss')) {
          return 'cancelled';
        }
        throw err;
      }
    }

    // Web Share API with File support (when browser allows)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
      try {
        const filePart: BlobPart =
          payload.data instanceof Uint8Array ? new Uint8Array(payload.data) : payload.data;
        const file = new File([filePart], payload.filename, { type: payload.mimeType });
        const canShareFiles =
          typeof navigator.canShare === 'function'
            ? navigator.canShare({ files: [file] })
            : false;
        if (canShareFiles) {
          await navigator.share({
            title: shareTitle,
            files: [file],
          });
          logger.info('ui', 'EXCHANGE_SHARE_WEB_OK', 'Shared export via Web Share API', {
            sizeBytes: payload.byteLength,
          });
          return 'shared';
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return 'cancelled';
        // Fall back to file download on desktop browsers where navigator.share rejects
      }
    }
  }

  // Save to user-chosen location when File System Access API is available on web desktop
  const win = typeof window !== 'undefined' ? (window as unknown as { showSaveFilePicker?: (opts: unknown) => Promise<any> }) : null;
  if (mode === 'save' && !Capacitor.isNativePlatform() && win?.showSaveFilePicker) {
    try {
      const ext = payload.filename.includes('.') ? `.${payload.filename.split('.').pop()}` : '.md';
      const handle = await win.showSaveFilePicker({
        suggestedName: payload.filename,
        types: [
          {
            description: 'Pushtak-Hub Exchange File',
            accept: { [payload.mimeType.split(';')[0]]: [ext] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(
        payload.data instanceof Uint8Array ? new Uint8Array(payload.data) : payload.data
      );
      await writable.close();
      logger.info('ui', 'EXCHANGE_SAVE_PICKER_OK', 'Saved exchange export via file picker', {
        sizeBytes: payload.byteLength,
      });
      return 'saved';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'cancelled';
      // Fall back to anchor download if blocked inside iframe
    }
  }

  triggerBrowserDownload(payload);
  logger.info('ui', 'EXCHANGE_SAVE_OK', 'Downloaded exchange export', {
    sizeBytes: payload.byteLength,
  });
  return 'saved';
}
