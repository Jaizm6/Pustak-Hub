import { normalizeGenre } from './genres';

export interface GoogleBookResult {
  id: string;
  title: string;
  authors: string;
  description: string;
  pageCount: number;
  coverUrl: string | null;
  publishedYear: number | null;
  publisher: string;
  genre: string;
  isbn: string;
  averageRating?: number;
  ratingsCount?: number;
}

export interface BookCoverCandidate {
  id: string;
  url: string;
  source: 'Google Books' | 'Apple Books' | 'OpenLibrary';
  title: string;
  author: string;
  description?: string;
  publishedYear?: number | null;
  pageCount?: number;
  isbn?: string;
  score: number;
}

export interface VerifiedBookMetadata {
  coverUrl: string | null;
  synopsis?: string;
  publishedYear?: number | null;
  totalPages?: number;
  isbn?: string;
  source?: string;
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'of',
  'to',
  'in',
  'for',
  'and',
  'on',
  'at',
  'by',
  'with',
  'from',
  'is',
  'are',
  'be',
  'as',
  'or',
  'it',
  'its',
  'your',
  'my',
  'our',
  'this',
  'that',
]);

const JUNK_EDITION_KEYWORDS = [
  'summary of',
  'workbook',
  'study guide',
  'analysis of',
  'key takeaways',
  'quick read',
  'book summary',
  'unofficial',
  'trivia',
  'companion guide',
  'box set',
  'boxed set',
  '3 books in 1',
  '2 books in 1',
  'collection set',
];

const PLACEHOLDER_AUTHORS = new Set([
  'unknown author',
  'unknown',
  'anonymous',
  'notion curated author',
  'author',
  'n/a',
  'none',
]);

// Cooldown tracker when Google Books returns HTTP 429
let googleBooksCooldownUntil = 0;

export function isGenericSynopsis(text?: string | null): boolean {
  if (!text || !text.trim()) return true;
  const lower = text.trim().toLowerCase();
  return (
    lower.includes('curated from notion library notes') ||
    lower.includes('a comprehensive masterclass and practical guide on') ||
    lower.includes('imported from notion library')
  );
}

export function stripHtmlTags(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanMainTitle(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/\s*[:(\-–—]\s*/)[0]
    .replace(/['’`]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeFull(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractCoreTokens(raw: string): string[] {
  const words = cleanMainTitle(raw)
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  if (words.length > 0) return words;
  return normalizeFull(raw)
    .split(' ')
    .filter((w) => w.length >= 2);
}

function isFuzzyWordMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  // Single-edit Levenshtein check (handles typos like "psychopats" vs "psychopaths")
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function extractCleanAuthor(author?: string): string {
  if (!author) return '';
  const trimmed = author.trim();
  if (!trimmed || PLACEHOLDER_AUTHORS.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

/**
 * Strictly scores whether a candidate book result genuinely matches the requested book title & author.
 * Returns 0 when the candidate is a mismatched title (e.g., "The Daily Dad" for "The Daily Stoic").
 */
export function scoreBookMatch(
  queryTitle: string,
  queryAuthor: string,
  candidateTitle: string,
  candidateAuthor: string
): number {
  const qMain = cleanMainTitle(queryTitle);
  const cMain = cleanMainTitle(candidateTitle);
  const cFull = normalizeFull(candidateTitle);
  const qFull = normalizeFull(queryTitle);

  if (!qMain || !cMain) return 0;

  // Reject summary/workbook/study-guide knockoffs unless explicitly asked for
  const qLower = queryTitle.toLowerCase();
  const cLower = candidateTitle.toLowerCase();
  for (const kw of JUNK_EDITION_KEYWORDS) {
    if (cLower.includes(kw) && !qLower.includes(kw)) {
      return 0;
    }
  }

  const qTokens = extractCoreTokens(queryTitle);
  const cMainTokens = extractCoreTokens(candidateTitle);
  const cFullTokens = cFull.split(' ').filter((w) => w.length >= 2);

  if (qTokens.length === 0) return 0;

  // Count how many core query title tokens appear in candidate main title vs full title
  let matchedInMain = 0;
  let matchedInFull = 0;
  for (const qt of qTokens) {
    if (cMainTokens.some((ct) => isFuzzyWordMatch(qt, ct))) {
      matchedInMain++;
      matchedInFull++;
    } else if (cFullTokens.some((ct) => isFuzzyWordMatch(qt, ct))) {
      matchedInFull++;
    }
  }

  const mainCoverage = matchedInMain / qTokens.length;
  const fullCoverage = matchedInFull / qTokens.length;

  // CRITICAL STRICT GATE:
  // For 1-2 core-word titles (e.g., "Daily Stoic", "Obstacle Way", "Power Now"),
  // ALL core words MUST match in the candidate title!
  if (qTokens.length <= 2) {
    if (matchedInFull < qTokens.length) return 0;
  } else {
    // For longer titles, require at least 75% core-token coverage
    if (fullCoverage < 0.75) return 0;
  }

  // Reject candidates whose main title adds many unrelated words (e.g., anthology/companion)
  const extraMainTokens = cMainTokens.filter(
    (ct) => !qTokens.some((qt) => isFuzzyWordMatch(qt, ct))
  ).length;
  if (qTokens.length <= 3 && extraMainTokens > Math.max(2, qTokens.length)) {
    return 0;
  }

  let score = 0;

  if (cMain === qMain) {
    score += 70;
  } else if (cFull === qFull) {
    score += 68;
  } else if (mainCoverage === 1) {
    score += 56 - extraMainTokens * 6;
  } else {
    score += Math.round(mainCoverage * 42 + fullCoverage * 14) - extraMainTokens * 5;
  }

  // Author verification
  const cleanQAuthor = extractCleanAuthor(queryAuthor);
  const cleanCAuthor = extractCleanAuthor(candidateAuthor);
  if (cleanQAuthor && cleanCAuthor) {
    const qAuthorWords = normalizeFull(cleanQAuthor)
      .split(' ')
      .filter((w) => w.length >= 2);
    const cAuthorWords = normalizeFull(cleanCAuthor)
      .split(' ')
      .filter((w) => w.length >= 2);
    const qLast = qAuthorWords[qAuthorWords.length - 1];
    const hasLastMatch = qLast && cAuthorWords.some((cw) => isFuzzyWordMatch(qLast, cw));
    const authorOverlap = qAuthorWords.filter((qw) =>
      cAuthorWords.some((cw) => isFuzzyWordMatch(qw, cw))
    ).length;

    if (hasLastMatch) {
      score += 35;
    } else if (authorOverlap > 0) {
      score += 18;
    } else {
      // Different author: heavily penalize, reject unless title is long & exact
      score -= 35;
      if (qTokens.length <= 2) {
        return 0;
      }
    }
  }

  return Math.max(0, score);
}

export async function searchGoogleBooks(query: string, limit = 5): Promise<GoogleBookResult[]> {
  if (!query || query.trim().length < 2) return [];
  if (Date.now() < googleBooksCooldownUntil) return [];

  const cleanQuery = encodeURIComponent(query.trim());
  const url = `https://www.googleapis.com/books/v1/volumes?q=${cleanQuery}&maxResults=${limit}&printType=books`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.status === 429) {
      // Respect quota gracefully for 60s and let Apple Books / OpenLibrary handle requests
      googleBooksCooldownUntil = Date.now() + 60_000;
      return [];
    }
    if (!res.ok) {
      return [];
    }

    const data = await res.json();
    if (!data.items || !Array.isArray(data.items)) {
      return [];
    }

    return data.items.map((item: any) => {
      const volumeInfo = item.volumeInfo || {};
      const imageLinks = volumeInfo.imageLinks || {};

      let cover =
        imageLinks.extraLarge ||
        imageLinks.large ||
        imageLinks.medium ||
        imageLinks.thumbnail ||
        imageLinks.smallThumbnail ||
        null;
      if (cover) {
        if (cover.startsWith('http://')) {
          cover = cover.replace('http://', 'https://');
        }
        cover = cover.replace(/&edge=curl/gi, '').replace(/zoom=5/gi, 'zoom=1');
      }

      // Extract Year
      let pubYear: number | null = null;
      if (volumeInfo.publishedDate) {
        const parsedYear = parseInt(String(volumeInfo.publishedDate).substring(0, 4), 10);
        if (!isNaN(parsedYear)) pubYear = parsedYear;
      }

      // Extract ISBN
      let isbn = '';
      if (volumeInfo.industryIdentifiers && Array.isArray(volumeInfo.industryIdentifiers)) {
        const isbn13 = volumeInfo.industryIdentifiers.find((id: any) => id.type === 'ISBN_13');
        const isbn10 = volumeInfo.industryIdentifiers.find((id: any) => id.type === 'ISBN_10');
        isbn = isbn13?.identifier || isbn10?.identifier || '';
      }

      const rawCategory = volumeInfo.categories?.[0] || '';
      const mappedGenre = normalizeGenre(rawCategory);

      return {
        id: item.id || Math.random().toString(36),
        title: volumeInfo.title || 'Untitled',
        authors: Array.isArray(volumeInfo.authors)
          ? volumeInfo.authors.join(', ')
          : volumeInfo.authors || 'Unknown',
        description: stripHtmlTags(volumeInfo.description || ''),
        pageCount: volumeInfo.pageCount || 0,
        coverUrl: cover,
        publishedYear: pubYear,
        publisher: volumeInfo.publisher || '',
        genre: mappedGenre,
        isbn,
        averageRating: volumeInfo.averageRating,
        ratingsCount: volumeInfo.ratingsCount,
      };
    });
  } catch (error) {
    console.warn('Google Books search failed:', error);
    return [];
  }
}

async function queryAppleBooks(
  title: string,
  author: string,
  limit = 8
): Promise<BookCoverCandidate[]> {
  const cleanAuthor = extractCleanAuthor(author);
  const mainTitle = title.split(/\s*[:(]\s*/)[0].trim();
  const term = `${mainTitle} ${cleanAuthor}`.trim();
  if (term.length < 2) return [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=ebook&limit=${limit}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data.results) ? data.results : [];
    const candidates: BookCoverCandidate[] = [];

    for (const item of items) {
      if (!item.artworkUrl100 || !item.trackName) continue;
      const score = scoreBookMatch(title, author, item.trackName, item.artistName || '');
      if (score < 42) continue;

      // 600x900bb preserves authentic 2:3 portrait cover dimensions in crisp resolution
      const hiResUrl = String(item.artworkUrl100)
        .replace(/^http:\/\//i, 'https://')
        .replace(/100x100bb/i, '600x900bb');

      let pubYear: number | null = null;
      if (item.releaseDate) {
        const y = parseInt(String(item.releaseDate).substring(0, 4), 10);
        if (!isNaN(y)) pubYear = y;
      }

      candidates.push({
        id: `apple_${item.trackId || Math.random().toString(36).slice(2)}`,
        url: hiResUrl,
        source: 'Apple Books',
        title: String(item.trackName),
        author: String(item.artistName || ''),
        description: stripHtmlTags(item.description || ''),
        publishedYear: pubYear,
        score: score + 4, // Crisp high-res publisher artwork bonus
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

async function queryGoogleBookCandidates(
  title: string,
  author: string,
  isbn?: string,
  limit = 8
): Promise<BookCoverCandidate[]> {
  if (Date.now() < googleBooksCooldownUntil) return [];

  const cleanAuthor = extractCleanAuthor(author);
  const mainTitle = title.split(/\s*[:(]\s*/)[0].trim();
  const cleanIsbn = isbn ? isbn.replace(/[^0-9Xx]/g, '') : '';

  const queries: string[] = [];
  if (cleanIsbn.length >= 10) {
    queries.push(`isbn:${cleanIsbn}`);
  }
  if (cleanAuthor) {
    const authorLast = cleanAuthor.split(/\s+/).slice(-1)[0];
    queries.push(`intitle:"${mainTitle}" inauthor:"${authorLast}"`);
  } else {
    queries.push(`intitle:"${mainTitle}"`);
  }

  const candidates: BookCoverCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const q of queries) {
    const results = await searchGoogleBooks(q, limit);
    for (const r of results) {
      if (!r.coverUrl || seenUrls.has(r.coverUrl)) continue;
      // ISBN exact lookups get high base confidence if title loosely aligns; otherwise strict score
      const score = q.startsWith('isbn:')
        ? Math.max(78, scoreBookMatch(title, author, r.title, r.authors))
        : scoreBookMatch(title, author, r.title, r.authors);
      if (score < 42) continue;
      seenUrls.add(r.coverUrl);
      candidates.push({
        id: `google_${r.id}`,
        url: r.coverUrl,
        source: 'Google Books',
        title: r.title,
        author: r.authors,
        description: r.description || undefined,
        publishedYear: r.publishedYear,
        pageCount: r.pageCount || undefined,
        isbn: r.isbn || undefined,
        score,
      });
    }
    if (candidates.length >= 3) break;
  }

  return candidates;
}

async function queryOpenLibraryCandidates(
  title: string,
  author: string,
  limit = 8
): Promise<BookCoverCandidate[]> {
  const cleanAuthor = extractCleanAuthor(author);
  const mainTitle = title.split(/\s*[:(]\s*/)[0].trim();
  if (mainTitle.length < 2) return [];

  try {
    const params = new URLSearchParams({
      title: mainTitle,
      limit: String(limit),
      fields: 'key,title,author_name,cover_i,first_publish_year,number_of_pages_median',
    });
    if (cleanAuthor) {
      params.set('author', cleanAuthor);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://openlibrary.org/search.json?${params.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const data = await res.json();
    const docs = Array.isArray(data.docs) ? data.docs : [];
    const candidates: BookCoverCandidate[] = [];

    for (const doc of docs) {
      if (!doc.cover_i || !doc.title) continue;
      const docAuthor = Array.isArray(doc.author_name) ? doc.author_name.join(', ') : '';
      const score = scoreBookMatch(title, author, String(doc.title), docAuthor);
      if (score < 42) continue;

      candidates.push({
        id: `ol_${doc.cover_i}`,
        // ?default=false guarantees HTTP 404 instead of an ugly 1x1 blank placeholder image
        url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`,
        source: 'OpenLibrary',
        title: String(doc.title),
        author: docAuthor,
        publishedYear: typeof doc.first_publish_year === 'number' ? doc.first_publish_year : null,
        pageCount: typeof doc.number_of_pages_median === 'number' ? doc.number_of_pages_median : undefined,
        score: score + 2, // True 2:3 print cover bonus
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

/**
 * Searches Google Books, Apple Books, and OpenLibrary in parallel and returns
 * strictly title-verified high-resolution book cover candidates sorted by accuracy.
 */
export async function searchBookCoverCandidates(
  title: string,
  author: string,
  isbn?: string,
  maxCandidates = 9
): Promise<BookCoverCandidate[]> {
  if (!title || title.trim().length < 2) return [];

  const [appleRes, googleRes, olRes] = await Promise.all([
    queryAppleBooks(title, author, 8),
    queryGoogleBookCandidates(title, author, isbn, 8),
    queryOpenLibraryCandidates(title, author, 8),
  ]);

  const combined = [...appleRes, ...googleRes, ...olRes];
  combined.sort((a, b) => b.score - a.score);

  const unique: BookCoverCandidate[] = [];
  const seenUrl = new Set<string>();
  for (const item of combined) {
    if (seenUrl.has(item.url)) continue;
    seenUrl.add(item.url);
    unique.push(item);
    if (unique.length >= maxCandidates) break;
  }

  return unique;
}

/**
 * Fetches the single highest-confidence verified cover + real synopsis + metadata
 * for a book. Never returns mismatched titles like "The Daily Dad" for "The Daily Stoic".
 */
export async function fetchVerifiedBookMetadata(
  title: string,
  author: string,
  isbn?: string
): Promise<VerifiedBookMetadata> {
  if (!title || title.trim().length < 2) return { coverUrl: null };

  // 1. Try Apple Books & Google Books in parallel first (both give crisp covers + real synopses)
  const [appleRes, googleRes] = await Promise.all([
    queryAppleBooks(title, author, 6),
    queryGoogleBookCandidates(title, author, isbn, 6),
  ]);

  let all = [...appleRes, ...googleRes];

  // 2. If neither gave a strong verified match (>= 72), also query OpenLibrary
  const topEarly = all.sort((a, b) => b.score - a.score)[0];
  if (!topEarly || topEarly.score < 72) {
    const olRes = await queryOpenLibraryCandidates(title, author, 6);
    all = [...all, ...olRes];
  }

  all.sort((a, b) => b.score - a.score);
  const best = all[0];

  if (!best) {
    return { coverUrl: null };
  }

  // Pick the richest real synopsis among verified high-scoring matches
  const bestWithSynopsis = all.find(
    (c) => c.score >= Math.max(50, best.score - 15) && c.description && c.description.length > 60
  );

  return {
    coverUrl: best.url,
    synopsis: bestWithSynopsis?.description || best.description || undefined,
    publishedYear: best.publishedYear || all.find((c) => c.publishedYear)?.publishedYear || null,
    totalPages: best.pageCount || all.find((c) => c.pageCount)?.pageCount || undefined,
    isbn: best.isbn || all.find((c) => c.isbn)?.isbn || undefined,
    source: best.source,
  };
}
