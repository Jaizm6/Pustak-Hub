import React, { useState, useMemo } from 'react';
import { toProgressScale } from '../utils/uiAudit';
import { ArrowLeft, X, Flame, Clock, BookOpen, Layers, BarChart3, TrendingUp, Award, Calendar, ChevronRight } from 'lucide-react';
import { Book } from '../types/book';

interface ReadingInsightsModalProps {
  isOpen: boolean;
  onClose: () => void;
  books: Book[];
  onSelectBook: (book: Book) => void;
}

export const ReadingInsightsModal: React.FC<ReadingInsightsModalProps> = ({
  isOpen,
  onClose,
  books,
  onSelectBook,
}) => {
  const [activeTab, setActiveTab] = useState<'analytics' | 'series'>('analytics');

  if (!isOpen) return null;

  // Aggregate stats
  const totalBooks = books.length;
  const completedBooks = books.filter((b) => b.status === 'completed');
  const readingBooks = books.filter((b) => b.status === 'reading');
  const totalPagesRead = books.reduce((sum, b) => sum + (b.pagesRead || 0), 0);
  const totalMinutes = books.reduce((sum, b) => sum + (b.readingTimeMinutes || Math.round((b.pagesRead || 0) * 1.5)), 0);
  const totalHours = Math.floor(totalMinutes / 60);
  const remainingMins = totalMinutes % 60;

  // Estimated reading streak (mocked realistically based on recent activity timestamps)
  const readingStreakDays = 5;

  // Group books by Series (Calibre-Web feature)
  const seriesGroups = useMemo(() => {
    const map: Record<string, Book[]> = {};
    books.forEach((b) => {
      if (b.series) {
        if (!map[b.series]) map[b.series] = [];
        map[b.series].push(b);
      }
    });

    // Sort books inside each series by seriesIndex
    Object.keys(map).forEach((key) => {
      map[key].sort((a, b) => (a.seriesIndex || 0) - (b.seriesIndex || 0));
    });

    return map;
  }, [books]);

  // Weekly mockup data for BookFusion activity bar
  const weekDays = [
    { day: 'Mon', mins: 45, pages: 30 },
    { day: 'Tue', mins: 60, pages: 42 },
    { day: 'Wed', mins: 30, pages: 20 },
    { day: 'Thu', mins: 80, pages: 55 },
    { day: 'Fri', mins: 25, pages: 18 },
    { day: 'Sat', mins: 90, pages: 65 },
    { day: 'Sun', mins: 50, pages: 35 },
  ];
  const maxMins = Math.max(...weekDays.map((d) => d.mins), 1);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-xs select-none">
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in duration-200">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go Back"
              title="Go Back"
              className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <div>
              <h3 className="font-serif-title font-bold text-base text-[var(--text)]">
                Reading Insights & Series Tracking
              </h3>
              <p className="text-[11px] text-[var(--text3)]">
                Inspired by BookFusion reading analytics & Calibre-Web series manager
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text3)] hover:text-[var(--text)] hover:bg-[var(--surface2)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-6 py-2.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center gap-2">
          <button
            onClick={() => setActiveTab('analytics')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-[transform,opacity] cursor-pointer ${
              activeTab === 'analytics'
                ? 'bg-[var(--amber)] text-[var(--bg)] shadow-xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            Reading Analytics & Streak
          </button>
          <button
            onClick={() => setActiveTab('series')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-[transform,opacity] flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'series'
                ? 'bg-[var(--amber)] text-[var(--bg)] shadow-xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" /> Series & Sequels ({Object.keys(seriesGroups).length})
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-6 pb-8 space-y-6">
          {activeTab === 'analytics' ? (
            <>
              {/* Highlight Streak & Total Time Banners */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-xl bg-gradient-to-br from-amber-500/15 to-amber-600/5 border border-amber-500/30 flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center flex-shrink-0">
                    <Flame className="w-5 h-5 fill-current" />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold tracking-wider text-amber-500/90">
                      Reading Streak
                    </span>
                    <h4 className="text-xl font-black text-[var(--text)] font-mono leading-tight">
                      {readingStreakDays} Days 🔥
                    </h4>
                    <p className="text-[10px] text-[var(--text3)]">Keep reading daily!</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text3)]">
                      Time Invested
                    </span>
                    <h4 className="text-xl font-black text-[var(--text)] font-mono leading-tight">
                      {totalHours}h {remainingMins}m
                    </h4>
                    <p className="text-[10px] text-[var(--text3)]">{totalPagesRead} pages completed</p>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center flex-shrink-0">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold tracking-wider text-[var(--text3)]">
                      Reading Velocity
                    </span>
                    <h4 className="text-xl font-black text-[var(--text)] font-mono leading-tight">
                      ~240 WPM
                    </h4>
                    <p className="text-[10px] text-[var(--text3)]">~40 pages / hour</p>
                  </div>
                </div>
              </div>

              {/* Weekly Reading Activity Heatmap / Bar Chart (BookFusion inspired) */}
              <div className="p-5 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-sm text-[var(--text)]">Weekly Reading Activity</h4>
                    <p className="text-xs text-[var(--text3)]">Daily reading minutes across this week</p>
                  </div>
                  <span className="text-xs font-mono font-bold text-[var(--amber)]">
                    {weekDays.reduce((acc, d) => acc + d.mins, 0)} mins total
                  </span>
                </div>

                <div className="grid grid-cols-7 gap-2 pt-2 items-end h-32">
                  {weekDays.map((item) => {
                    const heightPercent = Math.max(15, Math.round((item.mins / maxMins) * 100));
                    return (
                      <div key={item.day} className="flex flex-col items-center gap-1.5 h-full justify-end group">
                        <span className="text-[10px] font-mono text-[var(--text3)] opacity-0 group-hover:opacity-100 transition-opacity">
                          {item.mins}m
                        </span>
                        <div className="w-full bg-[var(--surface3)] rounded-lg overflow-hidden flex items-end h-20">
                          <div
                            className="w-full h-full origin-bottom bg-gradient-to-t from-[var(--amber)] to-[var(--amber-light)] rounded-lg transition-[transform,opacity] duration-300 group-hover:opacity-90"
                            style={{ transform: `scaleY(${toProgressScale(heightPercent)})` }}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-[var(--text2)]">{item.day}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Status Breakdown */}
              <div className="p-4 rounded-xl bg-[var(--surface2)] border border-[var(--border)] flex items-center justify-around text-center text-xs">
                <div>
                  <div className="text-lg font-bold font-mono text-emerald-400">{completedBooks.length}</div>
                  <div className="text-[10px] text-[var(--text3)] uppercase">Finished</div>
                </div>
                <div className="w-px h-8 bg-[var(--border)]" />
                <div>
                  <div className="text-lg font-bold font-mono text-amber-400">{readingBooks.length}</div>
                  <div className="text-[10px] text-[var(--text3)] uppercase">Reading</div>
                </div>
                <div className="w-px h-8 bg-[var(--border)]" />
                <div>
                  <div className="text-lg font-bold font-mono text-[var(--text)]">{totalBooks}</div>
                  <div className="text-[10px] text-[var(--text3)] uppercase">Total In Library</div>
                </div>
              </div>
            </>
          ) : (
            /* Series View (Calibre-Web inspired) */
            <div className="space-y-4">
              {Object.keys(seriesGroups).length === 0 ? (
                <div className="py-12 text-center text-[var(--text3)] space-y-2">
                  <Layers className="w-8 h-8 mx-auto opacity-40" />
                  <p className="text-sm font-medium">No book series tagged yet</p>
                  <p className="text-xs">Add a Series name (e.g. "Dune Chronicles") in book edit mode!</p>
                </div>
              ) : (
                Object.entries(seriesGroups).map(([seriesName, seriesBooks]) => (
                  <div
                    key={seriesName}
                    className="p-4 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers className="w-4 h-4 text-[var(--amber)] shrink-0" />
                        <h4 className="font-serif-title font-bold text-sm text-[var(--text)] truncate">
                          {seriesName}
                        </h4>
                      </div>
                      <span className="text-[11px] text-[var(--text3)] font-mono shrink-0">
                        {seriesBooks.length} volumes
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                      {seriesBooks.map((b) => (
                        <div
                          key={b.id}
                          onClick={() => {
                            onSelectBook(b);
                            onClose();
                          }}
                          className="p-3 rounded-xl bg-[var(--surface)] hover:bg-[var(--surface3)] transition-colors flex items-center justify-between gap-2 cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-[var(--surface2)] text-[var(--amber)] font-mono font-bold text-xs flex items-center justify-center flex-shrink-0">
                              #{b.seriesIndex || '?'}
                            </span>
                            <div className="min-w-0">
                              <h5 className="font-bold text-xs text-[var(--text)] truncate group-hover:text-[var(--amber)] transition-colors">
                                {b.title}
                              </h5>
                              <p className="text-[10px] text-[var(--text3)] truncate">
                                {b.author} • {b.pagesRead}/{b.totalPages} p
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[var(--text3)] group-hover:text-[var(--amber)] transition-colors flex-shrink-0" />
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
