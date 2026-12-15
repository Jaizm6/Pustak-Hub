import { describe, it, expect } from 'vitest';
import type { Book } from '../types/book';
import { getBookExternalLinks, isAllowedExternalUrl } from './externalOpener';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'b-1',
    title: 'Sample Book',
    author: 'Sample Author',
    genre: 'Fiction',
    totalPages: 200,
    pagesRead: 0,
    status: 'planned',
    notes: '',
    rating: 0,
    addedAt: Date.now(),
    ...overrides,
  };
}

describe('externalOpener URL validation', () => {
  it('allows only http:// and https:// URLs', () => {
    expect(isAllowedExternalUrl('https://drive.google.com/file/d/abc')).toBe(true);
    expect(isAllowedExternalUrl('http://example.com/book.pdf')).toBe(true);
    expect(isAllowedExternalUrl('  https://t.me/channel/123  ')).toBe(true);

    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isAllowedExternalUrl('file:///sdcard/book.pdf')).toBe(false);
    expect(isAllowedExternalUrl('ftp://example.com/book.pdf')).toBe(false);
    expect(isAllowedExternalUrl('blob:https://example.com/123')).toBe(false);
    expect(isAllowedExternalUrl('/relative/path.pdf')).toBe(false);
    expect(isAllowedExternalUrl('not-a-url')).toBe(false);
    expect(isAllowedExternalUrl('')).toBe(false);
    expect(isAllowedExternalUrl(null)).toBe(false);
    expect(isAllowedExternalUrl(undefined)).toBe(false);
  });

  it('extracts labeled external links, ignores unsafe/legacy fileUrl, and deduplicates', () => {
    const book = makeBook({
      tgLink: 'https://t.me/mychannel/42',
      gdriveUrl: 'https://drive.google.com/file/d/xyz',
      pdfDriveUrl: 'javascript:alert(1)',
      fileUrl: 'blob:https://example.com/legacy-blob',
    });

    const links = getBookExternalLinks(book);
    expect(links).toEqual([
      { id: 'tgLink', label: 'Telegram', url: 'https://t.me/mychannel/42' },
      { id: 'gdriveUrl', label: 'Google Drive', url: 'https://drive.google.com/file/d/xyz' },
    ]);
  });

  it('returns empty array when a book has no valid http/https links', () => {
    const book = makeBook({
      tgLink: 'ftp://bad.example/file',
      gdriveUrl: '',
      pdfDriveUrl: 'not a link',
    });
    expect(getBookExternalLinks(book)).toEqual([]);
  });
});
