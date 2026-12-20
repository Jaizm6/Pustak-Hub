/**
 * Pure A-Z (+ "#") index bucketing, normalization, sorting, and lookup helpers
 * for the Library list and grid views.
 *
 * Rules:
 * - Case-insensitive, accents folded (e.g. É -> E, ñ -> n).
 * - Leading punctuation and symbols are ignored when determining sort key/letter.
 * - For titles, leading English articles ("The ", "A ", "An ") are ignored
 *   when followed by more text.
 * - Numbers, symbols, and empty values fall under "#".
 */

export const ALPHA_BUCKETS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
  '#',
] as const;

export type AlphaBucket = (typeof ALPHA_BUCKETS)[number];
export type AlphaSortField = 'title' | 'author';

const BUCKET_RANK: Record<AlphaBucket, number> = ALPHA_BUCKETS.reduce(
  (acc, letter, idx) => {
    acc[letter] = idx;
    return acc;
  },
  {} as Record<AlphaBucket, number>
);

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
// Strip enclosing/leading punctuation, quotes, dashes, and whitespace,
// while preserving digits and symbols (e.g. "#", "$", "@") so they bucket under "#".
const LEADING_PUNCT_RE = /^[\s'"“”‘’`()[\]{}.,;:!?—–\-]+/;
const LEADING_ARTICLE_RE = /^(?:the|a|an)\s+/i;
const ASCII_LETTER_RE = /^[a-z]$/i;

export function getAlphaSortField(sortBy: string): AlphaSortField | null {
  if (
    sortBy === 'title' ||
    sortBy === 'a_to_z' ||
    sortBy === 'atoz' ||
    sortBy === 'title_desc' ||
    sortBy === 'z_to_a'
  ) {
    return 'title';
  }
  if (sortBy === 'author' || sortBy === 'author_desc') {
    return 'author';
  }
  return null;
}

export function isAlphaSortDescending(sortBy: string): boolean {
  return sortBy === 'title_desc' || sortBy === 'z_to_a' || sortBy === 'author_desc';
}

/**
 * Normalizes a title or author into a lowercase, accent-folded sort key
 * with leading punctuation removed (and leading "The/A/An" stripped for titles).
 */
export function getNormalizedAlphaSortKey(
  raw: string | null | undefined,
  field: AlphaSortField = 'title'
): string {
  if (!raw) return '';

  // Remove leading punctuation/quotes/dashes before checking for English articles
  let cleaned = raw.trim().replace(LEADING_PUNCT_RE, '');
  if (!cleaned) return '';

  // Strip leading English articles BEFORE accent folding so e.g. French "À la recherche" stays under "A"
  if (field === 'title') {
    const withoutArticle = cleaned.replace(LEADING_ARTICLE_RE, '');
    if (withoutArticle.length > 0 && withoutArticle !== cleaned) {
      cleaned = withoutArticle.replace(LEADING_PUNCT_RE, '') || withoutArticle;
    }
  }

  return cleaned
    .normalize('NFD')
    .replace(COMBINING_MARKS_RE, '')
    .toLowerCase()
    .trim();
}

/**
 * Maps a raw title or author string into one of 'A'..'Z' or '#'.
 */
export function getAlphaBucket(
  raw: string | null | undefined,
  field: AlphaSortField = 'title'
): AlphaBucket {
  const key = getNormalizedAlphaSortKey(raw, field);
  if (!key) return '#';
  const firstChar = key.charAt(0);
  if (ASCII_LETTER_RE.test(firstChar)) {
    return firstChar.toUpperCase() as AlphaBucket;
  }
  return '#';
}

/**
 * Consistent comparator matching the A-Z (#) bucket rules so the sorted list
 * always aligns with the right-edge A-Z scroller.
 */
export function compareAlphaStrings(
  rawA: string | null | undefined,
  rawB: string | null | undefined,
  field: AlphaSortField = 'title',
  descending = false
): number {
  const keyA = getNormalizedAlphaSortKey(rawA, field);
  const keyB = getNormalizedAlphaSortKey(rawB, field);
  const bucketA = getAlphaBucket(rawA, field);
  const bucketB = getAlphaBucket(rawB, field);

  const rankDiff = BUCKET_RANK[bucketA] - BUCKET_RANK[bucketB];
  if (rankDiff !== 0) {
    return descending ? -rankDiff : rankDiff;
  }

  const keyDiff = keyA.localeCompare(keyB, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (keyDiff !== 0) {
    return descending ? -keyDiff : keyDiff;
  }

  const rawDiff = (rawA || '').localeCompare(rawB || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  return descending ? -rawDiff : rawDiff;
}

export interface AlphaIndexResult {
  /** Display order of buckets (A..Z,# ascending, or #,Z..A descending). */
  buckets: readonly AlphaBucket[];
  /** Index of the first item in the sorted list for each populated bucket. */
  firstIndexByBucket: ReadonlyMap<AlphaBucket, number>;
  /** Item counts per populated bucket. */
  countsByBucket: ReadonlyMap<AlphaBucket, number>;
  /** Populated buckets in display order. */
  availableBuckets: AlphaBucket[];
  /** Total items indexed. */
  total: number;
}

const ALPHA_BUCKETS_DESC: readonly AlphaBucket[] = [...ALPHA_BUCKETS].reverse();

export function buildAlphaIndex<T>(
  items: readonly T[],
  getValue: (item: T) => string | null | undefined,
  field: AlphaSortField = 'title',
  descending = false
): AlphaIndexResult {
  const buckets = descending ? ALPHA_BUCKETS_DESC : ALPHA_BUCKETS;
  const firstIndexByBucket = new Map<AlphaBucket, number>();
  const countsByBucket = new Map<AlphaBucket, number>();

  for (let i = 0; i < items.length; i += 1) {
    const bucket = getAlphaBucket(getValue(items[i]), field);
    if (!firstIndexByBucket.has(bucket)) {
      firstIndexByBucket.set(bucket, i);
    }
    countsByBucket.set(bucket, (countsByBucket.get(bucket) || 0) + 1);
  }

  const availableBuckets: AlphaBucket[] = [];
  for (let i = 0; i < buckets.length; i += 1) {
    const letter = buckets[i];
    if (firstIndexByBucket.has(letter)) {
      availableBuckets.push(letter);
    }
  }

  return {
    buckets,
    firstIndexByBucket,
    countsByBucket,
    availableBuckets,
    total: items.length,
  };
}

export interface AlphaJumpTarget {
  bucket: AlphaBucket;
  itemIndex: number;
  exact: boolean;
}

/**
 * Looks up the first item index for `bucket`. If `bucket` has no items,
 * jumps to the next available bucket in strip order; if none exists after it,
 * falls back to the closest preceding available bucket.
 */
export function resolveAlphaJump(
  index: AlphaIndexResult,
  bucket: AlphaBucket
): AlphaJumpTarget | null {
  const direct = index.firstIndexByBucket.get(bucket);
  if (direct !== undefined) {
    return { bucket, itemIndex: direct, exact: true };
  }

  const startPos = index.buckets.indexOf(bucket);
  if (startPos === -1 || index.availableBuckets.length === 0) {
    return null;
  }

  // Forward search: next available letter
  for (let i = startPos + 1; i < index.buckets.length; i += 1) {
    const candidate = index.buckets[i];
    const hit = index.firstIndexByBucket.get(candidate);
    if (hit !== undefined) {
      return { bucket: candidate, itemIndex: hit, exact: false };
    }
  }

  // Fallback: nearest previous available letter (when landing after last populated letter)
  for (let i = startPos - 1; i >= 0; i -= 1) {
    const candidate = index.buckets[i];
    const hit = index.firstIndexByBucket.get(candidate);
    if (hit !== undefined) {
      return { bucket: candidate, itemIndex: hit, exact: false };
    }
  }

  return null;
}

/**
 * Maps a pointer Y coordinate inside the strip's bounding box to a bucket letter.
 */
export function getBucketFromPointerY(
  clientY: number,
  top: number,
  height: number,
  buckets: readonly AlphaBucket[] = ALPHA_BUCKETS
): AlphaBucket {
  if (buckets.length === 0) return '#';
  const safeHeight = Math.max(1, height);
  const ratio = Math.max(0, Math.min(0.999999, (clientY - top) / safeHeight));
  const idx = Math.floor(ratio * buckets.length);
  return buckets[Math.max(0, Math.min(buckets.length - 1, idx))];
}
