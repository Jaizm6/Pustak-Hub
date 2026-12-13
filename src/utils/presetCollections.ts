import { Book } from '../types/book';
import { uid } from './storage';

export interface PresetBookPack {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  books: Array<{
    title: string;
    author: string;
    genre: string;
    totalPages: number;
    publishedYear: number;
    globalRating: number;
    series?: string;
    seriesIndex?: number;
    synopsis: string;
  }>;
}

export const PRESET_BOOK_PACKS: PresetBookPack[] = [
  {
    id: 'indian-wisdom',
    name: 'Indian Wisdom & Classics',
    subtitle: 'Timeless philosophy, strategy & literary gems',
    badge: '4 Books',
    books: [
      {
        title: 'Arthashastra',
        author: 'Kautilya (Chanakya)',
        genre: 'Philosophy',
        totalPages: 432,
        publishedYear: -300,
        globalRating: 4.35,
        synopsis:
          'Ancient Indian treatise on statecraft, economic policy, military strategy, and disciplined leadership.',
      },
      {
        title: 'Gitanjali',
        author: 'Rabindranath Tagore',
        genre: 'Poetry',
        totalPages: 144,
        publishedYear: 1910,
        globalRating: 4.28,
        synopsis:
          'Nobel Prize-winning collection of deeply reflective poems on devotion, nature, and human spirit.',
      },
      {
        title: 'The Guide',
        author: 'R.K. Narayan',
        genre: 'Fiction',
        totalPages: 247,
        publishedYear: 1958,
        globalRating: 4.12,
        series: 'Malgudi Chronicles',
        seriesIndex: 1,
        synopsis:
          'The transformation of Railway Raju from a charming tour guide in Malgudi to a revered spiritual figure.',
      },
      {
        title: 'Wings of Fire',
        author: 'A.P.J. Abdul Kalam',
        genre: 'Biography',
        totalPages: 180,
        publishedYear: 1999,
        globalRating: 4.46,
        synopsis:
          'Autobiography tracing Dr. Kalam’s journey from Rameswaram to leading India’s space and missile programs.',
      },
    ],
  },
  {
    id: 'stoic-philosophy',
    name: 'Stoic & Mindful Mastery',
    subtitle: 'Foundational texts on resilience & clarity',
    badge: '4 Books',
    books: [
      {
        title: 'Meditations',
        author: 'Marcus Aurelius',
        genre: 'Philosophy',
        totalPages: 254,
        publishedYear: 180,
        globalRating: 4.38,
        synopsis:
          'Private journals of the Roman Emperor offering timeless Stoic counsel on duty, equanimity, and self-mastery.',
      },
      {
        title: 'Letters from a Stoic',
        author: 'Seneca',
        genre: 'Philosophy',
        totalPages: 256,
        publishedYear: 65,
        globalRating: 4.42,
        synopsis:
          'Practical moral epistles on time, friendship, adversity, and living a deliberate life.',
      },
      {
        title: 'Discourses and Selected Writings',
        author: 'Epictetus',
        genre: 'Philosophy',
        totalPages: 304,
        publishedYear: 108,
        globalRating: 4.33,
        synopsis:
          'Direct teachings on distinguishing between what is within our control and what is not.',
      },
      {
        title: 'Man’s Search for Meaning',
        author: 'Viktor E. Frankl',
        genre: 'Psychology',
        totalPages: 165,
        publishedYear: 1946,
        globalRating: 4.49,
        synopsis:
          'Memoir and logotherapy exploration showing how human purpose endures through extreme suffering.',
      },
    ],
  },
  {
    id: 'scifi-worldbuilding',
    name: 'Sci-Fi & Speculative Epics',
    subtitle: 'Grand sagas of technology, ecology & cosmos',
    badge: '4 Books',
    books: [
      {
        title: 'Dune',
        author: 'Frank Herbert',
        genre: 'Sci-Fi',
        totalPages: 688,
        publishedYear: 1965,
        globalRating: 4.28,
        series: 'Dune Chronicles',
        seriesIndex: 1,
        synopsis:
          'On the desert planet Arrakis, young Paul Atreides navigates interstellar politics, ecology, and destiny.',
      },
      {
        title: 'Foundation',
        author: 'Isaac Asimov',
        genre: 'Sci-Fi',
        totalPages: 244,
        publishedYear: 1951,
        globalRating: 4.19,
        series: 'Foundation Series',
        seriesIndex: 1,
        synopsis:
          'Hari Seldon uses psychohistory to preserve human knowledge across the fall of a galactic empire.',
      },
      {
        title: 'Project Hail Mary',
        author: 'Andy Weir',
        genre: 'Sci-Fi',
        totalPages: 496,
        publishedYear: 2021,
        globalRating: 4.52,
        synopsis:
          'A lone astronaut wakes up on a deep-space mission to save Earth using hard science and unexpected friendship.',
      },
      {
        title: 'The Left Hand of Darkness',
        author: 'Ursula K. Le Guin',
        genre: 'Sci-Fi',
        totalPages: 304,
        publishedYear: 1969,
        globalRating: 4.11,
        series: 'Hainish Cycle',
        seriesIndex: 4,
        synopsis:
          'An envoy to the ice world of Gethen navigates diplomacy, loyalty, and a society beyond fixed gender.',
      },
    ],
  },
];

export function instantiatePresetPack(pack: PresetBookPack, existingBooks: Book[]): Book[] {
  const existingTitles = new Set(
    existingBooks.map((b) => `${b.title.toLowerCase().trim()}::${(b.author || '').toLowerCase().trim()}`)
  );
  const nowIso = new Date().toISOString();
  const created: Book[] = [];

  pack.books.forEach((item, idx) => {
    const key = `${item.title.toLowerCase().trim()}::${item.author.toLowerCase().trim()}`;
    if (existingTitles.has(key)) return;
    created.push({
      id: uid(),
      title: item.title,
      author: item.author,
      genre: item.genre,
      totalPages: item.totalPages,
      pagesRead: 0,
      status: 'planned',
      notes: '',
      synopsis: item.synopsis,
      rating: 0,
      globalRating: item.globalRating,
      publishedYear: item.publishedYear > 0 ? item.publishedYear : undefined,
      series: item.series,
      seriesIndex: item.seriesIndex,
      format: 'epub',
      addedAt: Date.now() - idx * 500,
      updatedAt: nowIso,
      deletedAt: null,
    });
  });

  return created;
}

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
  if (!normalizedQuery) return true;

  let cached = BOOK_SEARCH_CACHE.get(book);
  if (!cached) {
    const parts: string[] = [];
    if (book.title) parts.push(book.title.toLowerCase());
    if (book.author) parts.push(book.author.toLowerCase());
    if (book.genre) parts.push(book.genre.toLowerCase());
    if (book.series) parts.push(book.series.toLowerCase());
    if (book.isbn) parts.push(book.isbn.toLowerCase());
    cached = { blob: parts.join(' '), words: null };
    BOOK_SEARCH_CACHE.set(book, cached);
  }

  const blob = cached.blob;
  if (!blob) return false;
  if (blob.includes(normalizedQuery)) return true;

  const qTokens = normalizedQuery.split(/\s+/);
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
