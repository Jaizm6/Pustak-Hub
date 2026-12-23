import React, { memo } from 'react';
import type { YearMonthBlock } from '../utils/calendarSelectors';

interface YearHeatmapGridProps {
  blocks: YearMonthBlock[];
  metric?: 'books' | 'pages';
  selectedDateKey?: string | null;
  onSelectDay?: (dateKey: string) => void;
  compact?: boolean;
}

const HEATMAP_LEVEL_BG: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-[var(--surface3)]/80',
  1: 'bg-[var(--amber)]/25',
  2: 'bg-[var(--amber)]/45',
  3: 'bg-[var(--amber)]/72',
  4: 'bg-[var(--amber)]',
};

export const YearHeatmapGrid: React.FC<YearHeatmapGridProps> = memo(({
  blocks,
  metric = 'books',
  selectedDateKey = null,
  onSelectDay,
  compact = false,
}) => {
  return (
    <div data-year-heatmap-grid="true" className="space-y-2.5">
      <div className={`grid grid-cols-3 sm:grid-cols-4 ${compact ? 'gap-2' : 'gap-2.5'}`}>
        {blocks.map((block) => {
          const rightCount =
            metric === 'pages'
              ? block.pagesTotal > 0
                ? `${block.pagesTotal.toLocaleString()}p`
                : '0'
              : String(block.booksFinishedCount);
          const colCount = block.weeks.length;

          return (
            <div
              key={block.monthIndex}
              data-year-month-block={block.label}
              className={`rounded-[12px] p-2 bg-[var(--surface2)]/65 space-y-1.5 min-w-0 ${
                block.isCurrentMonth
                  ? 'border border-[var(--amber)]/70'
                  : 'border border-[var(--border)]/50'
              }`}
            >
              <div className="flex items-baseline justify-between gap-1 leading-none">
                <span
                  className={`text-[11px] font-bold truncate ${
                    block.isCurrentMonth ? 'text-[var(--amber)]' : 'text-[var(--text)]'
                  }`}
                >
                  {block.label}
                </span>
                <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums shrink-0">
                  {rightCount}
                </span>
              </div>

              <div
                className="grid gap-[2px]"
                style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
              >
                {block.weeks.map((weekCol, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[2px]">
                    {weekCol.map((cell) => {
                      if (!cell.inMonth) {
                        return (
                          <div
                            key={cell.date}
                            className="aspect-square rounded-[2px] bg-transparent"
                          />
                        );
                      }
                      const isSelected = selectedDateKey === cell.date;
                      const title = cell.isFuture
                        ? cell.date
                        : `${cell.date}: ${cell.pages}p${cell.finishedCount ? ` · ${cell.finishedCount} finished` : ''}${cell.estimated ? ' (est.)' : ''}`;
                      return (
                        <button
                          key={cell.date}
                          type="button"
                          disabled={!onSelectDay}
                          onClick={onSelectDay ? () => onSelectDay(cell.date) : undefined}
                          title={title}
                          aria-label={title}
                          className={`aspect-square w-full rounded-[2px] ${
                            cell.isFuture
                              ? 'bg-[var(--surface3)]/35'
                              : HEATMAP_LEVEL_BG[cell.level]
                          } ${
                            isSelected
                              ? 'ring-1 ring-[var(--text)]'
                              : cell.isToday
                                ? 'ring-1 ring-[var(--amber)]'
                                : ''
                          } ${onSelectDay ? 'cursor-pointer' : 'cursor-default'}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Legend: Less ... More */}
      <div className="flex items-center justify-end gap-1.5 text-[10.5px] text-[var(--text3)]">
        <span>Less</span>
        {([0, 1, 2, 3, 4] as const).map((lvl) => (
          <span
            key={lvl}
            aria-hidden="true"
            className={`w-2.5 h-2.5 rounded-[2px] ${HEATMAP_LEVEL_BG[lvl]}`}
          />
        ))}
        <span>More</span>
      </div>
    </div>
  );
});

YearHeatmapGrid.displayName = 'YearHeatmapGrid';
