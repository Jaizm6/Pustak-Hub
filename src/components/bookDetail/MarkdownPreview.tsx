import React, { memo, useCallback, useMemo } from 'react';
import type { Book } from '../../types/book';
import { resolveWikiLinkBook } from '../../utils/bookNotes';
import { renderMarkdownToSafeHtml } from '../../utils/markdownRenderer';

export interface MarkdownPreviewProps {
  markdown: string;
  allBooks?: readonly Book[];
  onOpenWikiBook?: (book: Book, targetTitle: string) => void;
  onUnresolvedWikiLink?: (targetTitle: string) => void;
  onSelectTag?: (tag: string) => void;
  className?: string;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = memo(({
  markdown,
  allBooks = [],
  onOpenWikiBook,
  onUnresolvedWikiLink,
  onSelectTag,
  className = '',
}) => {
  const resolveBook = useCallback(
    (target: string) => resolveWikiLinkBook(target, allBooks),
    [allBooks]
  );

  const safeHtml = useMemo(
    () => renderMarkdownToSafeHtml(markdown, { resolveBook }),
    [markdown, resolveBook]
  );

  const handleActivateTarget = useCallback(
    (targetEl: HTMLElement | null) => {
      if (!targetEl) return;

      const wikiEl = targetEl.closest<HTMLElement>('[data-wikilink]');
      if (wikiEl) {
        const target = wikiEl.getAttribute('data-wikilink') || '';
        const match = resolveBook(target);
        if (match) {
          onOpenWikiBook?.(match, target);
        } else if (target) {
          onUnresolvedWikiLink?.(target);
        }
        return;
      }

      const tagEl = targetEl.closest<HTMLElement>('[data-note-tag]');
      if (tagEl) {
        const tag = tagEl.getAttribute('data-note-tag') || '';
        if (tag) onSelectTag?.(tag);
      }
    },
    [resolveBook, onOpenWikiBook, onUnresolvedWikiLink, onSelectTag]
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-wikilink]') || target.closest('[data-note-tag]')) {
        e.preventDefault();
        e.stopPropagation();
        handleActivateTarget(target);
      }
    },
    [handleActivateTarget]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-wikilink]') || target.closest('[data-note-tag]')) {
        e.preventDefault();
        e.stopPropagation();
        handleActivateTarget(target);
      }
    },
    [handleActivateTarget]
  );

  if (!safeHtml.trim()) {
    return (
      <p className="text-xs italic text-[var(--text3)]">
        Nothing written yet. Switch to Write mode to start adding markdown notes.
      </p>
    );
  }

  return (
    <div
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={`pustak-markdown text-[14.5px] leading-[1.75] text-[var(--text2)] break-words ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
});

MarkdownPreview.displayName = 'MarkdownPreview';
