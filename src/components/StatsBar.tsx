import React from 'react';

interface StatsBarProps {
  totalBooks: number;
  readingCount: number;
  completedCount: number;
  totalPagesRead: number;
  onFilterChange: (filter: string) => void;
  onSortChange: (sort: string) => void;
  showToast: (msg: string) => void;
}

/**
 * Calm, unboxed editorial library summary strip.
 * Uses precomputed primitive counts (zero array scans on render).
 */
export const StatsBar: React.FC<StatsBarProps> = React.memo(
  ({
    totalBooks,
    readingCount,
    completedCount,
    totalPagesRead,
    onFilterChange,
    onSortChange,
    showToast,
  }) => {
    const formatPages = (num: number) => {
      if (num >= 100000) return `${(num / 1000).toFixed(0)}k`;
      return num.toLocaleString();
    };

    const items = [
      {
        id: 'all',
        value: totalBooks.toLocaleString(),
        label: totalBooks === 1 ? 'book' : 'books',
        accent: 'text-[var(--text)]',
        onClick: () => onFilterChange('all'),
      },
      {
        id: 'reading',
        value: readingCount.toLocaleString(),
        label: 'reading',
        accent: 'text-[var(--sage)]',
        onClick: () => onFilterChange('reading'),
      },
      {
        id: 'completed',
        value: completedCount.toLocaleString(),
        label: 'finished',
        accent: 'text-[var(--amber)]',
        onClick: () => onFilterChange('completed'),
      },
      {
        id: 'pages',
        value: formatPages(totalPagesRead),
        label: 'pages turned',
        accent: 'text-[var(--text)]',
        onClick: () => {
          onSortChange('progress');
          onFilterChange('all');
          showToast('Sorted library by reading progress');
        },
      },
    ];

    return (
      <div className="flex items-center flex-wrap gap-x-2 sm:gap-x-3 gap-y-0.5 pb-[var(--section-gap,8px)] mb-[var(--section-gap,8px)] border-b border-[var(--border)]/65 select-none">
        {items.map((item, idx) => (
          <React.Fragment key={item.id}>
            <button
              type="button"
              onClick={item.onClick}
              className="group inline-flex items-baseline gap-1 min-h-[32px] py-1 text-[11px] sm:text-[12px] cursor-pointer transition-opacity hover:opacity-80 whitespace-nowrap"
            >
              <span className={`font-mono font-bold text-[12px] sm:text-[13px] tabular-nums ${item.accent}`}>
                {item.value}
              </span>
              <span className="text-[var(--text3)] group-hover:text-[var(--text2)] transition-colors">
                {item.id === 'pages' ? (
                  <>
                    pages<span className="hidden sm:inline"> turned</span>
                  </>
                ) : (
                  item.label
                )}
              </span>
            </button>
            {idx < items.length - 1 && (
              <span aria-hidden="true" className="text-[var(--border2)] text-[11px]">
                ·
              </span>
            )}
          </React.Fragment>
        ))}
      </div>
    );
  }
);

StatsBar.displayName = 'StatsBar';
