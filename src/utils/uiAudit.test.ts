import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extractKeyframeProperties,
  findBackdropFilterClasses,
  findDisallowedKeyframeProps,
  findTransitionAllClasses,
  toProgressScale,
} from './uiAudit';

const LIST_AND_SCROLL_COMPONENTS = [
  'src/components/VocabPage.tsx',
  'src/components/BinPage.tsx',
  'src/components/GenresPage.tsx',
  'src/components/QuotesHubPage.tsx',
  'src/components/CuratedPage.tsx',
  'src/components/FilterPanel.tsx',
  'src/components/SettingsModal.tsx',
  'src/components/DiagnosticsPanel.tsx',
  'src/components/BookCardList.tsx',
  'src/components/BookCardGrid.tsx',
  'src/components/AuthorSeriesHubsView.tsx',
  'src/components/BookDetailModal.tsx',
];

const AUDITED_TRANSITION_COMPONENTS = [
  'src/components/QuoteCardModal.tsx',
  'src/components/ImportPreviewPanel.tsx',
  'src/components/BookPreviewModal.tsx',
  'src/components/VocabPage.tsx',
  'src/components/AuthorSeriesHubsView.tsx',
  'src/components/ReadingGoalsModal.tsx',
  'src/components/SettingsModal.tsx',
  'src/components/BookDetailModal.tsx',
  'src/components/AddBookModal.tsx',
  'src/components/ReadingInsightsModal.tsx',
];

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

describe('uiAudit helpers', () => {
  it('clamps progress percentages to [0, 1] scale factors', () => {
    expect(toProgressScale(0)).toBe(0);
    expect(toProgressScale(50)).toBe(0.5);
    expect(toProgressScale(100)).toBe(1);
    expect(toProgressScale(-25)).toBe(0);
    expect(toProgressScale(180)).toBe(1);
    expect(toProgressScale(Number.NaN)).toBe(0);
    expect(toProgressScale(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('extracts animated CSS properties from @keyframes blocks', () => {
    const sample = `
      @keyframes goodOne {
        from { opacity: 0; transform: translate3d(0, 8px, 0); }
        to { opacity: 1; transform: translate3d(0, 0, 0); }
      }
      @keyframes badOne {
        from { width: 0%; height: 10px; }
        to { width: 100%; height: 20px; }
      }
    `;
    expect(extractKeyframeProperties(sample)).toEqual({
      goodOne: ['opacity', 'transform'],
      badOne: ['height', 'width'],
    });
    expect(findDisallowedKeyframeProps(sample)).toEqual([
      { keyframe: 'badOne', property: 'height' },
      { keyframe: 'badOne', property: 'width' },
    ]);
  });

  it('detects backdrop-blur classes while ignoring comments', () => {
    const src = [
      '// no backdrop-blur on lists',
      '{/* backdrop-filter disabled */}',
      '<div className="bg-black/80 backdrop-blur-md" />',
      '.foo { backdrop-filter: blur(8px); }',
    ].join('\n');
    expect(findBackdropFilterClasses(src)).toEqual([3, 4]);
  });

  it('detects transition-all classes with exact line numbers', () => {
    const src = [
      '<div className="transition-transform" />',
      '<div className="transition-all duration-300" />',
    ].join('\n');
    expect(findTransitionAllClasses(src)).toEqual([2]);
  });
});

describe('repository UI motion & rendering invariants', () => {
  it('animates only transform and opacity in all src/index.css @keyframes', () => {
    const css = readRepoFile('src/index.css');
    expect(findDisallowedKeyframeProps(css)).toEqual([]);
  });

  it('keeps list screens and scrollable headers free of backdrop-filter / backdrop-blur', () => {
    for (const file of LIST_AND_SCROLL_COMPONENTS) {
      const source = readRepoFile(file);
      expect(findBackdropFilterClasses(source), file).toEqual([]);
    }
  });

  it('keeps audited components free of transition-all', () => {
    for (const file of AUDITED_TRANSITION_COMPONENTS) {
      const source = readRepoFile(file);
      expect(findTransitionAllClasses(source), file).toEqual([]);
    }
  });
});
