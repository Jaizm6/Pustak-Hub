import { Book } from '../types/book';

const STRICT_OFFLINE_STORAGE_KEY = 'pustak_strict_offline_v1';

export function loadStrictOfflineMode(): boolean {
  try {
    return localStorage.getItem(STRICT_OFFLINE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveStrictOfflineMode(enabled: boolean): void {
  try {
    localStorage.setItem(STRICT_OFFLINE_STORAGE_KEY, String(enabled));
    window.dispatchEvent(new CustomEvent('pustak-offline-mode-changed', { detail: { enabled } }));
  } catch {}
}

/**
 * Shelf (tn3w/Shelf) Typo-Tolerant Fuzzy Matcher:
 * Matches exact substring, token prefix, or bounded 1-edit-distance / subsequence match.
 */
const LEV_ROW_A = new Int16Array(128);
const LEV_ROW_B = new Int16Array(128);
const BOOK_SEARCH_CACHE = new WeakMap<Book, { blob: string; words: string[] | null }>();

export function bookMatchesQuery(book: Book, normalizedQuery: string): boolean {
  const q = normalizedQuery.toLowerCase().trim();
  if (!q) return true;

  let cached = BOOK_SEARCH_CACHE.get(book);
  if (!cached) {
    const parts: string[] = [];
    if (book.title) parts.push(book.title.toLowerCase());
    if (book.author) parts.push(book.author.toLowerCase());
    if (book.genre) parts.push(book.genre.toLowerCase());
    if (book.series) parts.push(book.series.toLowerCase());
    if (book.isbn) parts.push(book.isbn.toLowerCase());
    if (book.publisher) parts.push(book.publisher.toLowerCase());
    if (book.publishedYear) parts.push(String(book.publishedYear));
    if (book.tags && book.tags.length > 0) parts.push(book.tags.join(' ').toLowerCase());
    cached = { blob: parts.join(' '), words: null };
    BOOK_SEARCH_CACHE.set(book, cached);
  }

  const blob = cached.blob;
  if (!blob) return false;
  if (blob.includes(q)) return true;

  const qTokens = q.split(/\s+/);
  for (let t = 0; t < qTokens.length; t++) {
    const qt = qTokens[t];
    if (!qt) continue;
    if (blob.includes(qt)) continue;
    if (qt.length < 3) return false;
    if (!cached.words) {
      cached.words = blob.split(/[\s,.:;!?()-]+/).filter(Boolean);
    }
    const words = cached.words;
    const maxDist = qt.length >= 6 ? 2 : 1;
    let matchedWord = false;
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const w = words[wIdx];
      if (Math.abs(w.length - qt.length) <= maxDist && levenshteinWithin(qt, w, maxDist)) {
        matchedWord = true;
        break;
      }
    }
    if (!matchedWord) return false;
  }
  return true;
}

export function fuzzyMatchesQuery(query: string, ...fields: Array<string | undefined>): boolean {
  const q = query.toLowerCase().trim();
  if (!q) return true;

  // Ultra-fast single-field direct substring check before joining strings
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f && f.toLowerCase().includes(q)) return true;
  }

  let combined = '';
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f) combined += (combined ? ' ' : '') + f.toLowerCase();
  }
  if (!combined) return false;
  if (combined.includes(q)) return true;

  const qTokens = q.split(/\s+/).filter(Boolean);
  let words: string[] | null = null;

  for (let t = 0; t < qTokens.length; t++) {
    const qt = qTokens[t];
    if (combined.includes(qt)) continue;
    if (qt.length < 3) return false;
    if (!words) {
      words = combined.split(/[\s,.:;!?()-]+/).filter(Boolean);
    }
    const maxDist = qt.length >= 6 ? 2 : 1;
    let matchedWord = false;
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const w = words[wIdx];
      if (Math.abs(w.length - qt.length) <= maxDist && levenshteinWithin(qt, w, maxDist)) {
        matchedWord = true;
        break;
      }
    }
    if (!matchedWord) return false;
  }
  return true;
}

function levenshteinWithin(a: string, b: string, maxDist: number): boolean {
  const m = a.length;
  const n = b.length;
  if (n >= LEV_ROW_A.length) return false;

  let prev = LEV_ROW_A;
  let curr = LEV_ROW_B;
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      const val = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] <= maxDist;
}
