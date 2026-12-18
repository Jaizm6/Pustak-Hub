import { apiHeaders, apiUrl, isAiServerUnavailable } from './apiBase';
import { cleanImportedPlainText, isStrictHttpsUrl, normalizeIsbn } from './bookImportSchema';
import { normalizeGenre } from './genres';
import { loadStrictOfflineMode } from './librarySearchUtils';

export interface BookLookupCandidate {
  id: string;
  source: 'Google Books' | 'Open Library';
  title: string;
  author: string;
  isbn: string;
  year?: number;
  pages: number;
  genre: string;
  series?: string;
  description?: string;
  coverUrl?: string;
  rating?: number;
  publisher?: string;
}

export interface BookLookupResponse {
  results: BookLookupCandidate[];
  error?: string;
}

function parseYear(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1000 && raw <= 2100) {
    return Math.trunc(raw);
  }
  if (typeof raw === 'string') {
    const match = /\b(1\d{3}|20\d{2}|2100)\b/.exec(raw);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function toHttpsCover(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let candidate = raw.trim().replace(/^http:\/\//i, 'https://');
  if (candidate.includes('books.google.com')) {
    candidate = candidate.replace(/&edge=curl/gi, '').replace(/zoom=5/gi, 'zoom=1');
  }
  return isStrictHttpsUrl(candidate) ? candidate : undefined;
}

function truncateDescription(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const cleaned = cleanImportedPlainText(raw, true);
  if (!cleaned) return undefined;
  if (cleaned.length <= 600) return cleaned;
  return `${cleaned.slice(0, 597).trimEnd()}...`;
}

async function fetchJsonViaProxyOrDirect(url: string, allowDirectFallback = false): Promise<any | null> {
  if (!isAiServerUnavailable()) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(apiUrl('/api/proxy/book-api'), {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const payload = await res.json();
        return payload?.data ?? null;
      }
      if (res.status === 429) {
        throw new Error('RATE_LIMITED');
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'RATE_LIMITED') throw err;
      if (!allowDirectFallback) return null;
    }
  }

  if (!allowDirectFallback) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.status === 429) throw new Error('RATE_LIMITED');
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    if (err instanceof Error && err.message === 'RATE_LIMITED') throw err;
    return null;
  }
}

async function searchGoogleBooksPublic(query: string, isbnClean: string, limit = 8): Promise<BookLookupCandidate[]> {
  const q = isbnClean ? `isbn:${isbnClean}` : query.trim();
  if (!q) return [];

  const targetUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${limit}&printType=books`;
  const data = await fetchJsonViaProxyOrDirect(targetUrl, true);
  const items = Array.isArray(data?.items) ? data.items : [];

  return items
    .map((item: any, idx: number): BookLookupCandidate | null => {
      const info = item?.volumeInfo || {};
      const title = cleanImportedPlainText(String(info.title || ''));
      if (!title) return null;

      const authors = Array.isArray(info.authors)
        ? info.authors.map((a: unknown) => cleanImportedPlainText(String(a))).filter(Boolean).join(', ')
        : typeof info.authors === 'string'
          ? cleanImportedPlainText(info.authors)
          : '';

      const identifiers = Array.isArray(info.industryIdentifiers) ? info.industryIdentifiers : [];
      const isbn13 = identifiers.find((x: any) => x?.type === 'ISBN_13')?.identifier;
      const isbn10 = identifiers.find((x: any) => x?.type === 'ISBN_10')?.identifier;
      const pickedIsbn = normalizeIsbn(isbn13 || isbn10 || isbnClean);

      const imageLinks = info.imageLinks || {};
      const rawCover =
        imageLinks.extraLarge ||
        imageLinks.large ||
        imageLinks.medium ||
        imageLinks.thumbnail ||
        imageLinks.smallThumbnail ||
        null;

      const category = Array.isArray(info.categories) && info.categories[0] ? String(info.categories[0]) : '';

      return {
        id: `gb:${item.id || idx}`,
        source: 'Google Books',
        title,
        author: authors,
        isbn: pickedIsbn,
        year: parseYear(info.publishedDate),
        pages: typeof info.pageCount === 'number' && info.pageCount > 0 ? Math.trunc(info.pageCount) : 0,
        genre: normalizeGenre(category),
        description: truncateDescription(info.description),
        coverUrl: toHttpsCover(rawCover),
        rating: typeof info.averageRating === 'number' ? info.averageRating : undefined,
        publisher: info.publisher ? cleanImportedPlainText(String(info.publisher)) : undefined,
      };
    })
    .filter((c: BookLookupCandidate | null): c is BookLookupCandidate => Boolean(c));
}

async function searchOpenLibraryPublic(query: string, isbnClean: string, limit = 8): Promise<BookLookupCandidate[]> {
  if (isbnClean) {
    const bibKey = `ISBN:${isbnClean}`;
    const isbnUrl = `https://openlibrary.org/api/books?bibkeys=${encodeURIComponent(bibKey)}&format=json&jscmd=data`;
    const data = await fetchJsonViaProxyOrDirect(isbnUrl, true);
    const entry = data?.[bibKey];
    if (entry && entry.title) {
      const authors = Array.isArray(entry.authors)
        ? entry.authors.map((a: any) => cleanImportedPlainText(String(a?.name || ''))).filter(Boolean).join(', ')
        : '';
      const subjects = Array.isArray(entry.subjects)
        ? entry.subjects.map((s: any) => String(s?.name || '')).filter(Boolean)
        : [];
      const cover = toHttpsCover(
        entry.cover?.large ||
          entry.cover?.medium ||
          `https://covers.openlibrary.org/b/isbn/${isbnClean}-L.jpg?default=false`
      );
      return [
        {
          id: `ol:isbn:${isbnClean}`,
          source: 'Open Library',
          title: cleanImportedPlainText(String(entry.title)),
          author: authors,
          isbn: isbnClean,
          year: parseYear(entry.publish_date),
          pages: typeof entry.number_of_pages === 'number' ? Math.trunc(entry.number_of_pages) : 0,
          genre: normalizeGenre(subjects[0] || ''),
          description: truncateDescription(
            typeof entry.notes === 'string'
              ? entry.notes
              : typeof entry.excerpts?.[0]?.text === 'string'
                ? entry.excerpts[0].text
                : undefined
          ),
          coverUrl: cover,
        },
      ];
    }
  }

  const params = new URLSearchParams({
    q: isbnClean || query.trim(),
    limit: String(limit),
    fields:
      'key,title,author_name,cover_i,isbn,first_publish_year,number_of_pages_median,subject,publisher',
  });
  const searchUrl = `https://openlibrary.org/search.json?${params.toString()}`;
  const data = await fetchJsonViaProxyOrDirect(searchUrl, true);
  const docs = Array.isArray(data?.docs) ? data.docs : [];

  return docs
    .map((doc: any, idx: number): BookLookupCandidate | null => {
      const title = cleanImportedPlainText(String(doc?.title || ''));
      if (!title) return null;
      const authors = Array.isArray(doc.author_name)
        ? doc.author_name.map((a: unknown) => cleanImportedPlainText(String(a))).filter(Boolean).join(', ')
        : '';

      const rawIsbns = Array.isArray(doc.isbn) ? doc.isbn : [];
      const pickedIsbn =
        rawIsbns.map((x: unknown) => normalizeIsbn(String(x))).find((x: string) => x.length === 13) ||
        rawIsbns.map((x: unknown) => normalizeIsbn(String(x))).find(Boolean) ||
        isbnClean;

      const coverUrl =
        typeof doc.cover_i === 'number'
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`
          : pickedIsbn
            ? `https://covers.openlibrary.org/b/isbn/${pickedIsbn}-L.jpg?default=false`
            : undefined;

      const subjects = Array.isArray(doc.subject) ? doc.subject.map((s: unknown) => String(s)) : [];

      return {
        id: `ol:${doc.key || idx}`,
        source: 'Open Library',
        title,
        author: authors,
        isbn: pickedIsbn,
        year: parseYear(doc.first_publish_year),
        pages:
          typeof doc.number_of_pages_median === 'number' && doc.number_of_pages_median > 0
            ? Math.trunc(doc.number_of_pages_median)
            : 0,
        genre: normalizeGenre(subjects[0] || ''),
        coverUrl: toHttpsCover(coverUrl),
        publisher: Array.isArray(doc.publisher) && doc.publisher[0]
          ? cleanImportedPlainText(String(doc.publisher[0]))
          : undefined,
      };
    })
    .filter((c: BookLookupCandidate | null): c is BookLookupCandidate => Boolean(c));
}

export async function searchPublicBookCatalogs(rawQuery: string, limitPerSource = 8): Promise<BookLookupResponse> {
  const query = rawQuery.trim();
  if (query.length < 2) {
    return { results: [], error: 'Enter at least 2 characters or an ISBN.' };
  }
  if (loadStrictOfflineMode()) {
    return {
      results: [],
      error: 'Strict Offline Mode is active. Disable it in Settings to search online catalogs.',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { results: [], error: 'You appear to be offline.' };
  }

  const strippedIsbnInput = query.replace(/^isbn[:\s]*/i, '');
  const isbnClean = normalizeIsbn(strippedIsbnInput);

  let rateLimited = false;
  const [gbRes, olRes] = await Promise.all([
    searchGoogleBooksPublic(query, isbnClean, limitPerSource).catch((err) => {
      if (err instanceof Error && err.message === 'RATE_LIMITED') rateLimited = true;
      return [] as BookLookupCandidate[];
    }),
    searchOpenLibraryPublic(query, isbnClean, limitPerSource).catch((err) => {
      if (err instanceof Error && err.message === 'RATE_LIMITED') rateLimited = true;
      return [] as BookLookupCandidate[];
    }),
  ]);

  const combined: BookLookupCandidate[] = [];
  const maxLen = Math.max(gbRes.length, olRes.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (gbRes[i]) combined.push(gbRes[i]);
    if (olRes[i]) combined.push(olRes[i]);
  }

  if (combined.length === 0 && rateLimited) {
    return {
      results: [],
      error: 'Catalog rate limit reached. Try again in a moment or use AI Prompt / Manual add.',
    };
  }

  return { results: combined };
}
