import React, { memo } from 'react';
import { BookOpen, ChevronRight, FileText, Quote as QuoteIcon, X } from 'lucide-react';
import type { Book } from '../types/book';
import type { BookDetailTab } from '../utils/bookDetailTabSession';
import type { DayDetailResult } from '../utils/calendarSelectors';
import { useBookCover } from '../utils/fileStore';

interface DayDetailInlineProps {
  detail: DayDetailResult;
  onSelectBook: (book: Book, options?: { initialTab?: BookDetailTab }) => void;
  onClose?: () => void;
}

const InlineMiniCover: React.FC<{ book: Book }> = ({ book }) => {
  const { src } = useBookCover(book);
  return (
    <div className="w-8 h-11 rounded-[6px] overflow-hidden bg-[var(--surface3)] border border-[var(--border)]/60 shrink-0 flex items-center justify-center">
      {src ? (
        <img
          src={src}
          alt={book.title}
          width={32}
          height={44}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      ) : (
        <BookOpen className="w-3.5 h-3.5 text-[var(--text3)]" />
      )}
    </div>
  );
};

export const DayDetailInline: React.FC<DayDetailInlineProps> = memo(({
  detail,
  onSelectBook,
  onClose,
}) => {
  return (
    <div
      data-day-detail-inline="true"
      data-day-detail-date={detail.dateKey}
      className="rounded-[14px] bg-[var(--surface2)]/75 border border-[var(--border)] p-3 space-y-2.5 transition-[transform,opacity] duration-150"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12.5px] font-bold text-[var(--text)] truncate">
            {detail.displayLabel}
          </div>
          <div className="text-[11px] text-[var(--text3)] tabular-nums flex items-center gap-1.5 flex-wrap">
            {detail.totalPages > 0 && <span>{detail.totalPages.toLocaleString()} pages</span>}
            {detail.totalPages > 0 && detail.finishedCount > 0 && <span aria-hidden="true">·</span>}
            {detail.finishedCount > 0 && (
              <span className="text-[var(--sage)] font-semibold">
                {detail.finishedCount} finished
              </span>
            )}
            {detail.estimated && (
              <>
                {(detail.totalPages > 0 || detail.finishedCount > 0) && (
                  <span aria-hidden="true">·</span>
                )}
                <span>estimated</span>
              </>
            )}
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close day detail"
            className="m3-press min-w-[36px] min-h-[36px] -my-1 -mr-1 rounded-full text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface3)] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {detail.isEmpty ? (
        <p className="py-2 text-[12px] text-[var(--text3)]">Nothing logged</p>
      ) : (
        <div className="space-y-2.5">
          {detail.booksUpdated.length > 0 && (
            <div className="divide-y divide-[var(--border)]/50">
              {detail.booksUpdated.map((item) => {
                const statusNotes: string[] = [];
                if (item.startedToday) statusNotes.push('Started');
                if (item.finishedToday) statusNotes.push('Finished');
                const progressText =
                  item.progressFrom !== null && item.progressTo !== null
                    ? `${item.progressFrom} → ${item.progressTo}p`
                    : null;
                return (
                  <button
                    key={item.book.id}
                    type="button"
                    onClick={() => onSelectBook(item.book)}
                    className="m3-press w-full py-2 first:pt-0.5 last:pb-0.5 flex items-center gap-2.5 text-left cursor-pointer min-h-[44px]"
                  >
                    <InlineMiniCover book={item.book} />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[12.5px] font-bold text-[var(--text)] truncate">
                        {item.book.title}
                      </div>
                      <div className="text-[11px] text-[var(--text3)] tabular-nums flex items-center gap-1.5 flex-wrap">
                        {item.pagesDelta > 0 && (
                          <span className="font-mono text-[var(--amber)] font-semibold">
                            +{item.pagesDelta}p
                          </span>
                        )}
                        {progressText && (
                          <>
                            {item.pagesDelta > 0 && <span aria-hidden="true">·</span>}
                            <span className="font-mono">{progressText}</span>
                          </>
                        )}
                        {statusNotes.map((label) => (
                          <React.Fragment key={label}>
                            {(item.pagesDelta > 0 || progressText || label !== statusNotes[0]) && (
                              <span aria-hidden="true">·</span>
                            )}
                            <span
                              className={
                                label === 'Finished'
                                  ? 'text-[var(--sage)] font-semibold'
                                  : 'text-[var(--amber)] font-semibold'
                              }
                            >
                              {label}
                            </span>
                          </React.Fragment>
                        ))}
                        {item.estimated && statusNotes.length === 0 && item.pagesDelta === 0 && (
                          <span>Estimated activity</span>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--text3)] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {detail.quotesAdded.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--border)]/50">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text2)]">
                <QuoteIcon className="w-3 h-3 text-[var(--amber)]" />
                <span>Quotes &amp; highlights ({detail.quotesAdded.length})</span>
              </div>
              <div className="space-y-1">
                {detail.quotesAdded.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => onSelectBook(q.book, { initialTab: 'quotes' })}
                    className="m3-press w-full text-left py-1.5 px-2 rounded-[10px] hover:bg-[var(--surface)]/70 cursor-pointer space-y-0.5"
                  >
                    <p className="text-[12px] font-serif-title italic text-[var(--text)] line-clamp-2 leading-snug">
                      “{q.text}”
                    </p>
                    <p className="text-[11px] text-[var(--text3)] truncate tabular-nums">
                      {q.book.title}
                      {q.page ? ` · p. ${q.page}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {detail.notesAdded.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-[var(--border)]/50">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text2)]">
                <FileText className="w-3 h-3 text-[var(--sage)]" />
                <span>Notes ({detail.notesAdded.length})</span>
              </div>
              <div className="space-y-1">
                {detail.notesAdded.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectBook(n.book, { initialTab: 'notes' })}
                    className="m3-press w-full text-left py-1.5 px-2 rounded-[10px] hover:bg-[var(--surface)]/70 cursor-pointer space-y-0.5"
                  >
                    {n.title && (
                      <div className="text-[12px] font-bold text-[var(--text)] truncate">
                        {n.title}
                      </div>
                    )}
                    <p className="text-[11.5px] text-[var(--text2)] line-clamp-2 leading-snug">
                      {n.text}
                    </p>
                    <p className="text-[11px] text-[var(--text3)] truncate tabular-nums">
                      {n.book.title}
                      {n.page ? ` · p. ${n.page}` : ''}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

DayDetailInline.displayName = 'DayDetailInline';
