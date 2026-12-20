import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ALPHA_BUCKETS,
  buildAlphaIndex,
  compareAlphaStrings,
  getAlphaBucket,
  getAlphaSortField,
  getBucketFromPointerY,
  getNormalizedAlphaSortKey,
  isAlphaSortDescending,
  resolveAlphaJump,
} from './alphaIndex';

describe('alphaIndex sort field detection', () => {
  it('shows A-Z scroller only for Title and Author sorts', () => {
    expect(getAlphaSortField('title')).toBe('title');
    expect(getAlphaSortField('a_to_z')).toBe('title');
    expect(getAlphaSortField('atoz')).toBe('title');
    expect(getAlphaSortField('title_desc')).toBe('title');
    expect(getAlphaSortField('z_to_a')).toBe('title');
    expect(getAlphaSortField('author')).toBe('author');
    expect(getAlphaSortField('author_desc')).toBe('author');

    expect(getAlphaSortField('added')).toBeNull();
    expect(getAlphaSortField('progress')).toBeNull();
    expect(getAlphaSortField('rating')).toBeNull();
    expect(getAlphaSortField('start')).toBeNull();
    expect(getAlphaSortField('')).toBeNull();
  });

  it('detects descending Title/Author sorts', () => {
    expect(isAlphaSortDescending('title_desc')).toBe(true);
    expect(isAlphaSortDescending('z_to_a')).toBe(true);
    expect(isAlphaSortDescending('author_desc')).toBe(true);
    expect(isAlphaSortDescending('title')).toBe(false);
    expect(isAlphaSortDescending('author')).toBe(false);
  });
});

describe('getNormalizedAlphaSortKey & getAlphaBucket', () => {
  it('strips leading The / A / An articles for titles only', () => {
    expect(getAlphaBucket('The Alchemist', 'title')).toBe('A');
    expect(getAlphaBucket('A Brief History of Time', 'title')).toBe('B');
    expect(getAlphaBucket('An Echo in the Bone', 'title')).toBe('E');
    expect(getNormalizedAlphaSortKey('the   great gatsby', 'title')).toBe('great gatsby');

    // Standalone articles remain under their own letter
    expect(getAlphaBucket('The', 'title')).toBe('T');
    expect(getAlphaBucket('An', 'title')).toBe('A');

    // Author names do NOT strip initials like "A. J." or "An Na"
    expect(getAlphaBucket('A. J. Cronin', 'author')).toBe('A');
    expect(getAlphaBucket('An Na', 'author')).toBe('A');
    expect(getAlphaBucket('Theodor Seuss', 'author')).toBe('T');
  });

  it('folds accents and is case-insensitive', () => {
    expect(getAlphaBucket('Émigré', 'title')).toBe('E');
    expect(getAlphaBucket('école', 'title')).toBe('E');
    expect(getAlphaBucket('À la recherche', 'title')).toBe('A');
    expect(getAlphaBucket('Ñandú', 'title')).toBe('N');
    expect(getAlphaBucket('Übermensch', 'title')).toBe('U');
    expect(getAlphaBucket('çetin', 'author')).toBe('C');
    expect(getNormalizedAlphaSortKey('The Élan Vital', 'title')).toBe('elan vital');
  });

  it('ignores leading punctuation before articles and letters', () => {
    expect(getAlphaBucket('"The Hobbit"', 'title')).toBe('H');
    expect(getAlphaBucket("'A Farewell to Arms'", 'title')).toBe('F');
    expect(getAlphaBucket('...Dune', 'title')).toBe('D');
    expect(getAlphaBucket('—Kafka', 'author')).toBe('K');
  });

  it('maps digits, symbols, and empty titles to "#"', () => {
    expect(getAlphaBucket('1984', 'title')).toBe('#');
    expect(getAlphaBucket('48 Laws of Power', 'title')).toBe('#');
    expect(getAlphaBucket('#Hash', 'title')).toBe('#');
    expect(getAlphaBucket('***', 'title')).toBe('#');
    expect(getAlphaBucket('   ', 'title')).toBe('#');
    expect(getAlphaBucket('', 'title')).toBe('#');
    expect(getAlphaBucket(null, 'title')).toBe('#');
    expect(getAlphaBucket(undefined, 'author')).toBe('#');
    expect(getAlphaBucket('日本語', 'title')).toBe('#');
  });
});

describe('compareAlphaStrings & buildAlphaIndex / resolveAlphaJump', () => {
  const sampleTitles = [
    '1984',
    'The Alchemist',
    'Apple Pie',
    'A Brief History of Time',
    'Émile',
    'Dune',
    'An Echo',
    '...',
    'Zorro',
    'The 4-Hour Workweek',
  ];

  it('sorts monotonically in exact alignment with A-Z + "#" buckets (asc and desc)', () => {
    const asc = [...sampleTitles].sort((a, b) => compareAlphaStrings(a, b, 'title', false));
    expect(asc).toEqual([
      'The Alchemist',
      'Apple Pie',
      'A Brief History of Time',
      'Dune',
      'An Echo',
      'Émile',
      'Zorro',
      '...',
      'The 4-Hour Workweek',
      '1984',
    ]);

    const ascIndex = buildAlphaIndex(asc, (t) => t, 'title', false);
    expect(ascIndex.buckets).toEqual(ALPHA_BUCKETS);
    expect(ascIndex.firstIndexByBucket.get('A')).toBe(0);
    expect(ascIndex.countsByBucket.get('A')).toBe(2);
    expect(ascIndex.firstIndexByBucket.get('B')).toBe(2);
    expect(ascIndex.countsByBucket.get('B')).toBe(1);
    expect(ascIndex.firstIndexByBucket.get('D')).toBe(3);
    expect(ascIndex.firstIndexByBucket.get('E')).toBe(4);
    expect(ascIndex.countsByBucket.get('E')).toBe(2);
    expect(ascIndex.firstIndexByBucket.get('Z')).toBe(6);
    expect(ascIndex.firstIndexByBucket.get('#')).toBe(7);
    expect(ascIndex.countsByBucket.get('#')).toBe(3);

    const desc = [...sampleTitles].sort((a, b) => compareAlphaStrings(a, b, 'title', true));
    const descIndex = buildAlphaIndex(desc, (t) => t, 'title', true);
    expect(descIndex.buckets[0]).toBe('#');
    expect(descIndex.buckets[descIndex.buckets.length - 1]).toBe('A');
    expect(descIndex.firstIndexByBucket.get('#')).toBe(0);
    expect(descIndex.firstIndexByBucket.get('Z')).toBe(3);
    expect(descIndex.firstIndexByBucket.get('B')).toBe(7);
    expect(descIndex.firstIndexByBucket.get('A')).toBe(8);
  });

  it('jumps directly on populated letters and falls forward to next available on empty letters', () => {
    const sorted = ['Apple', 'Dune', 'Echo', 'Zebra'].sort((a, b) =>
      compareAlphaStrings(a, b, 'title', false)
    );
    const index = buildAlphaIndex(sorted, (t) => t, 'title', false);

    expect(resolveAlphaJump(index, 'D')).toEqual({ bucket: 'D', itemIndex: 1, exact: true });
    // Empty B -> next available is D (index 1)
    expect(resolveAlphaJump(index, 'B')).toEqual({ bucket: 'D', itemIndex: 1, exact: false });
    // Empty F..Y -> next available is Z (index 3)
    expect(resolveAlphaJump(index, 'M')).toEqual({ bucket: 'Z', itemIndex: 3, exact: false });
    // Empty "#" after Z -> falls back to nearest preceding populated letter Z (index 3)
    expect(resolveAlphaJump(index, '#')).toEqual({ bucket: 'Z', itemIndex: 3, exact: false });
  });

  it('returns null on empty list', () => {
    const index = buildAlphaIndex([] as string[], (t) => t, 'title', false);
    expect(resolveAlphaJump(index, 'A')).toBeNull();
    expect(index.availableBuckets).toEqual([]);
  });

  it('maps pointer Y positions cleanly and clamps out-of-bounds', () => {
    expect(getBucketFromPointerY(-20, 100, 270)).toBe('A');
    expect(getBucketFromPointerY(100, 100, 270)).toBe('A');
    expect(getBucketFromPointerY(115, 100, 270)).toBe('B');
    expect(getBucketFromPointerY(369, 100, 270)).toBe('#');
    expect(getBucketFromPointerY(999, 100, 270)).toBe('#');
  });

  it('indexes 900 books well under 50ms', () => {
    const books = Array.from({ length: 900 }, (_, i) => ({
      title: `${['The ', 'A ', 'An ', ''][i % 4]}${String.fromCharCode(65 + (i % 26))} Book ${i}`,
      author: `Author ${String.fromCharCode(65 + ((i * 7) % 26))} ${i}`,
    }));
    books.sort((a, b) => compareAlphaStrings(a.title, b.title, 'title', false));

    const t0 = performance.now();
    const idx = buildAlphaIndex(books, (b) => b.title, 'title', false);
    const elapsedMs = performance.now() - t0;

    expect(idx.total).toBe(900);
    expect(idx.availableBuckets.length).toBeGreaterThanOrEqual(25);
    expect(elapsedMs).toBeLessThan(50);
  });

  it('enforces no backdrop-filter and drawer-swipe guard on AlphaIndexScroller', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/components/AlphaIndexScroller.tsx'),
      'utf8'
    );
    expect(src).not.toMatch(/backdrop-blur|backdropFilter/);
    expect(src).toContain('data-no-drawer-swipe="true"');
    expect(src).toContain("triggerHaptic('tick')");
    expect(src).toContain('resolveMotionConfig');
  });
});
