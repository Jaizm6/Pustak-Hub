import React from 'react';
import { Book } from '../types/book';

interface StatsBarProps {
  books: Book[];
  onFilterChange: (filter: string) => void;
  onSortChange: (sort: string) => void;
  showToast: (msg: string) => void;
}

export const StatsBar: React.FC<StatsBarProps> = React.memo(({
  books,
  onFilterChange,
  onSortChange,
  showToast,
}) => {
  const totalBooks = books.length;
  const readingNow = books.filter((b) => b.status === 'reading').length;
  const completed = books.filter((b) => b.status === 'completed').length;
  const totalPagesRead = books.reduce((sum, b) => sum + (b.pagesRead || 0), 0);

  const formatPages = (num: number) => {
    if (num >= 100000) return `${(num / 1000).toFixed(0)}k`;
    return num.toLocaleString();
  };

  const cards = [
    {
      id: 'all',
      value: totalBooks,
      label: 'Total Books',
      color: 'text-[var(--amber)]',
      onClick: () => onFilterChange('all'),
    },
    {
      id: 'reading',
      value: readingNow,
      label: 'Reading Now',
      color: 'text-[var(--sage-light)]',
      onClick: () => onFilterChange('reading'),
    },
    {
      id: 'completed',
      value: completed,
      label: 'Completed',
      color: 'text-[var(--amber-light)]',
      onClick: () => onFilterChange('completed'),
    },
    {
      id: 'pages',
      value: formatPages(totalPagesRead),
      label: 'Pages Read',
      color: 'text-[var(--text)]',
      onClick: () => {
        onSortChange('progress');
        onFilterChange('all');
        showToast('Sorted library by reading progress');
      },
    },
  ];

  return (
    <div className="grid grid-cols-4 gap-2 sm:gap-3 mb-5 w-full min-w-0 select-none">
      {cards.map((card) => (
        <button
          key={card.id}
          onClick={card.onClick}
          className="m3-press bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber-dim)] hover:bg-[var(--surface2)] rounded-[20px] hover:rounded-[26px] py-2.5 px-1.5 sm:py-3 sm:px-3 text-center flex flex-col items-center justify-center min-w-0 group cursor-pointer shadow-2xs"
        >
          <div className={`font-serif-title text-base sm:text-2xl font-bold ${card.color} truncate leading-tight tracking-tight`}>
            {card.value}
          </div>
          <div className="text-[10px] sm:text-[11px] font-medium text-[var(--text3)] group-hover:text-[var(--text2)] mt-0.5 truncate max-w-full">
            {card.label}
          </div>
        </button>
      ))}
    </div>
  );
});
