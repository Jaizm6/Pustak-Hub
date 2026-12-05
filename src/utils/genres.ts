export const GLOBAL_GENRES = [
  'Self-Improvement',
  'Business & Career',
  'Lifestyle',
  'Finance Brain',
  'Studies',
  'Parenting & Mentoring',
  'Classics',
  'Others',
] as const;

export type GlobalGenre = (typeof GLOBAL_GENRES)[number];

export function normalizeGenre(input: string): string {
  if (!input) return 'Others';
  const clean = input.trim();
  if (!clean) return 'Others';
  const lower = clean.toLowerCase();

  // 1. Check exact or case-insensitive match with GLOBAL_GENRES
  const directMatch = GLOBAL_GENRES.find((g) => g.toLowerCase() === lower);
  if (directMatch) return directMatch;

  // 2. Notion specific exact matches
  if (lower.includes('self-improvement') || lower === 'self improvement') return 'Self-Improvement';
  if (lower.includes('business') || lower.includes('career')) return 'Business & Career';
  if (lower.includes('finance brain') || lower === 'finance') return 'Finance Brain';
  if (lower.includes('lifestyle')) return 'Lifestyle';
  if (lower.includes('studies') || lower === 'study') return 'Studies';
  if (lower.includes('parenting') || lower.includes('mentoring')) return 'Parenting & Mentoring';

  // 3. Fallbacks for classics / fiction
  if (lower.includes('classic') || lower.includes('fiction') || lower.includes('literary')) return 'Classics';
  if (lower === 'other' || lower === 'others') return 'Others';

  // Return original clean input if no mapping needed, keeping user's exact genre name
  return clean;
}

