import { Book } from '../types/book';
import { apiHeaders, apiUrl, isAiServerUnavailable } from './apiBase';
import { setBookCover, isBookAssetsAvailable } from './fileStore';
import { isStrictHttpsUrl } from './bookImportSchema';
import {
  COVER_DEFAULT_QUALITY,
  COVER_MAX_HEIGHT,
  COVER_MAX_WIDTH,
  COVER_TARGET_MAX_BYTES,
  compressCoverUrl,
  isDataCoverUrl,
} from './storage';
import { loadStrictOfflineMode } from './librarySearchUtils';

export const COVER_RESIZE_SPEC = {
  maxWidth: COVER_MAX_WIDTH,
  maxHeight: COVER_MAX_HEIGHT,
  quality: COVER_DEFAULT_QUALITY,
  maxBytes: COVER_TARGET_MAX_BYTES,
} as const;

export function computeCoverResizeDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth = COVER_MAX_WIDTH,
  maxHeight = COVER_MAX_HEIGHT
): { width: number; height: number } {
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { width: maxWidth, height: maxHeight };
  }
  const scale = Math.min(1, maxWidth / srcWidth, maxHeight / srcHeight);
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

export function isAllowlistedProxyCoverHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'covers.openlibrary.org') return parsed.pathname.startsWith('/b/');
    if (host === 'books.google.com') {
      return parsed.pathname === '/books/content' || parsed.pathname === '/books/publisher/content';
    }
    return false;
  } catch {
    return false;
  }
}

export interface CoverDownloadResult {
  localDataUrl: string | null;
  fallbackHttpsUrl: string | null;
  storedLocally: boolean;
}

export async function downloadAndOptimizeBookCover(
  rawCoverUrl?: string | null
): Promise<CoverDownloadResult> {
  if (!rawCoverUrl || !isStrictHttpsUrl(rawCoverUrl)) {
    return { localDataUrl: null, fallbackHttpsUrl: null, storedLocally: false };
  }

  const httpsUrl = rawCoverUrl.trim();
  if (loadStrictOfflineMode() || typeof document === 'undefined') {
    return { localDataUrl: null, fallbackHttpsUrl: httpsUrl, storedLocally: false };
  }

  // Attempt 1: Direct browser canvas load / CORS fetch
  try {
    const directResult = await compressCoverUrl(
      httpsUrl,
      COVER_MAX_WIDTH,
      COVER_DEFAULT_QUALITY,
      COVER_MAX_HEIGHT
    );
    if (isDataCoverUrl(directResult)) {
      return { localDataUrl: directResult, fallbackHttpsUrl: httpsUrl, storedLocally: true };
    }
  } catch {
    // Fall through to proxy check
  }

  // Attempt 2: Hardened allowlisted server proxy (Open Library / Google Books covers only)
  if (isAllowlistedProxyCoverHost(httpsUrl) && !isAiServerUnavailable()) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(apiUrl('/api/proxy/book-cover'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url: httpsUrl }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const payload = await res.json();
        const rawDataUrl = typeof payload?.dataUrl === 'string' ? payload.dataUrl : null;
        if (rawDataUrl && isDataCoverUrl(rawDataUrl)) {
          const optimized = await compressCoverUrl(
            rawDataUrl,
            COVER_MAX_WIDTH,
            COVER_DEFAULT_QUALITY,
            COVER_MAX_HEIGHT
          );
          if (isDataCoverUrl(optimized)) {
            return { localDataUrl: optimized, fallbackHttpsUrl: httpsUrl, storedLocally: true };
          }
        }
      }
    } catch {
      // Never fail import when cover proxy is unreachable
    }
  }

  return { localDataUrl: null, fallbackHttpsUrl: httpsUrl, storedLocally: false };
}

/**
 * Persists a compressed cover in IndexedDB `book_assets` and ensures the library Book JSON
 * record NEVER stores inline `data:` URLs (only `hasLocalCover: true` or `https://` fallback).
 */
export async function applyCoverForImportedBook(
  book: Book,
  rawCoverUrl?: string | null
): Promise<{ book: Book; coverStoredLocally: boolean }> {
  const downloaded = await downloadAndOptimizeBookCover(rawCoverUrl);

  if (downloaded.localDataUrl && isBookAssetsAvailable()) {
    try {
      await setBookCover(book.id, downloaded.localDataUrl);
      return {
        book: {
          ...book,
          coverUrl: null,
          hasLocalCover: true,
          coverSource: 'online',
        },
        coverStoredLocally: true,
      };
    } catch {
      // Fall back safely to HTTPS URL if IndexedDB write fails
    }
  }

  return {
    book: {
      ...book,
      coverUrl: downloaded.fallbackHttpsUrl || null,
      hasLocalCover: undefined,
      coverSource: downloaded.fallbackHttpsUrl ? 'online' : undefined,
    },
    coverStoredLocally: false,
  };
}

/**
 * Pure guard ensuring library JSON books never persist `data:` cover URLs.
 */
export function sanitizeImportedBookForLibraryJson(book: Book): Book {
  if (isDataCoverUrl(book.coverUrl)) {
    return {
      ...book,
      coverUrl: null,
    };
  }
  return book;
}
