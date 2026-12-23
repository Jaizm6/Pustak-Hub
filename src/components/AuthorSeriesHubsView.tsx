import React, { useCallback, useMemo, useState, memo } from 'react';
import { toProgressScale } from '../utils/uiAudit';
import { User, Layers, Star, CheckCircle2, ChevronRight } from 'lucide-react';
import { Book } from '../types/book';
import { useBookCover } from '../utils/fileStore';
import { coverGradientClasses } from './BookCardGrid';
import { VirtualizedCollection, getThreeColCardLayout } from './VirtualizedCollection';

interface AuthorSeriesHubsViewProps {
  books: Book[];
  scrollElementRef?: React.RefObject<HTMLElement | null>;
  onSelectAuthor: (authorName: string) => void;
  onSelectSeries: (seriesName: string) => void;
  onSelectBook: (book: Book) => void;
}

const MiniHubCover: React.FC<{
  book: Book;
  index: number;
  badge?: string;
  onClick: () => void;
}> = ({ book, index, badge, onClick }) => {
  const { src: coverSrc } = useBookCover(book);
  const [imgError, setImgError] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      title={book.title}
      className="relative w-8 h-[46px] rounded-[6px] overflow-hidden bg-[var(--surface2)] border border-[var(--border)] hover:border-[var(--amber)] shrink-0 shadow-2xs transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
    >
      {coverSrc && !imgError ? (
        <img
          src={coverSrc}
          alt={book.title}
          width={32}
          height={46}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div
          className={`w-full h-full ${
            coverGradientClasses[index % coverGradientClasses.length]
          } flex items-center justify-center p-1 text-[7px] text-white font-semibold text-center leading-tight`}
        >
          <span className="line-clamp-3">{book.title}</span>
        </div>
      )}
      {badge && (
        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[8px] font-mono text-white">
          {badge}
        </span>
      )}
    </button>
  );
};

interface AuthorHubEntry {
  name: string;
  books: Book[];
  completed: number;
  totalPagesRead: number;
  avgRating: number;
}

interface SeriesHubEntry {
  name: string;
  books: Book[];
  completed: number;
}

const AuthorHubCard: React.FC<{
  hub: AuthorHubEntry;
  onSelectAuthor: (name: string) => void;
  onSelectBook: (book: Book) => void;
}> = memo(({ hub, onSelectAuthor, onSelectBook }) => {
  const pct = hub.books.length > 0 ? Math.round((hub.completed / hub.books.length) * 100) : 0;
  const previewBooks = hub.books.slice(0, 4);
  const remaining = Math.max(0, hub.books.length - previewBooks.length);

  return (
    <div className="p-3.5 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 flex flex-col justify-between gap-2.5 transition-colors h-full">
      <button
        type="button"
        onClick={() => onSelectAuthor(hub.name)}
        className="flex items-start justify-between gap-2 text-left group cursor-pointer"
      >
        <div className="min-w-0">
          <h3 className="font-serif-title font-semibold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate leading-snug">
            {hub.name}
          </h3>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text3)] mt-0.5 tabular-nums truncate">
            <span>
              {hub.books.length} {hub.books.length === 1 ? 'book' : 'books'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{hub.totalPagesRead.toLocaleString()}p read</span>
            {hub.avgRating > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-0.5 text-[var(--amber)] font-mono">
                  <Star className="w-2.5 h-2.5 fill-[var(--amber)]" />
                  {hub.avgRating.toFixed(1)}
                </span>
              </>
            )}
          </div>
        </div>

        <span className="text-[11px] font-mono font-semibold text-[var(--amber)] tabular-nums shrink-0 pt-0.5">
          {hub.completed}/{hub.books.length}
        </span>
      </button>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-hidden">
          {previewBooks.map((b, idx) => (
            <MiniHubCover key={b.id} book={b} index={idx} onClick={() => onSelectBook(b)} />
          ))}
        </div>

        <button
          type="button"
          onClick={() => onSelectAuthor(hub.name)}
          title={`Show all ${hub.books.length} books by ${hub.name}`}
          className="h-[46px] min-w-[42px] px-2.5 rounded-[9px] bg-[var(--surface2)] hover:bg-[var(--amber)]/15 border border-[var(--border)] hover:border-[var(--amber)]/50 text-[var(--amber)] font-mono font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          {remaining > 0 ? <span>+{remaining}</span> : <ChevronRight className="w-4 h-4" />}
        </button>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <div className="flex-1 h-1 bg-[var(--surface3)] rounded-full overflow-hidden">
          <div
            className="h-full w-full origin-left bg-[var(--amber)] rounded-full transition-transform duration-300"
            style={{ transform: `scaleX(${toProgressScale(pct)})` }}
          />
        </div>
        <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums">{pct}%</span>
      </div>
    </div>
  );
});

AuthorHubCard.displayName = 'AuthorHubCard';

const SeriesHubCard: React.FC<{
  hub: SeriesHubEntry;
  onSelectSeries: (name: string) => void;
  onSelectBook: (book: Book) => void;
}> = memo(({ hub, onSelectSeries, onSelectBook }) => {
  const pct = hub.books.length > 0 ? Math.round((hub.completed / hub.books.length) * 100) : 0;
  const sortedBooks = useMemo(
    () => hub.books.slice().sort((a, b) => (a.seriesIndex || 99) - (b.seriesIndex || 99)),
    [hub.books]
  );
  const previewBooks = sortedBooks.slice(0, 4);
  const remaining = Math.max(0, sortedBooks.length - previewBooks.length);

  return (
    <div className="p-3.5 rounded-[20px] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--amber)]/45 flex flex-col justify-between gap-2.5 transition-colors h-full">
      <button
        type="button"
        onClick={() => onSelectSeries(`series:${hub.name}`)}
        className="flex items-start justify-between gap-2 text-left group cursor-pointer"
      >
        <div className="min-w-0">
          <h3 className="font-serif-title font-semibold text-[15px] text-[var(--text)] group-hover:text-[var(--amber)] transition-colors truncate flex items-center gap-1.5 leading-snug">
            <Layers className="w-3.5 h-3.5 text-[var(--amber)] shrink-0" />
            <span className="truncate">{hub.name}</span>
          </h3>
          <p className="text-[11px] text-[var(--text3)] mt-0.5 tabular-nums">
            {hub.books.length} {hub.books.length === 1 ? 'volume' : 'volumes'}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-500 tabular-nums shrink-0 pt-0.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {hub.completed}/{hub.books.length}
        </span>
      </button>

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-hidden">
          {previewBooks.map((b, idx) => (
            <MiniHubCover
              key={b.id}
              book={b}
              index={idx}
              badge={b.seriesIndex !== undefined ? `#${b.seriesIndex}` : undefined}
              onClick={() => onSelectBook(b)}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => onSelectSeries(`series:${hub.name}`)}
          title={`Show all ${hub.books.length} volumes in ${hub.name}`}
          className="h-[46px] min-w-[42px] px-2.5 rounded-[9px] bg-[var(--surface2)] hover:bg-[var(--amber)]/15 border border-[var(--border)] hover:border-[var(--amber)]/50 text-[var(--amber)] font-mono font-bold text-xs flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          {remaining > 0 ? <span>+{remaining}</span> : <ChevronRight className="w-4 h-4" />}
        </button>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <div className="flex-1 h-1 bg-[var(--surface3)] rounded-full overflow-hidden">
          <div
            className="h-full w-full origin-left bg-emerald-500 rounded-full transition-transform duration-300"
            style={{ transform: `scaleX(${toProgressScale(pct)})` }}
          />
        </div>
        <span className="text-[10px] font-mono text-[var(--text3)] tabular-nums">{pct}%</span>
      </div>
    </div>
  );
});

SeriesHubCard.displayName = 'SeriesHubCard';

export const AuthorSeriesHubsView: React.FC<AuthorSeriesHubsViewProps> = memo(({
  books,
  scrollElementRef,
  onSelectAuthor,
  onSelectSeries,
  onSelectBook,
}) => {
  const [activeTab, setActiveTab] = useState<'authors' | 'series'>('authors');
  const [visibleLimit, setVisibleLimit] = useState(24);

  const authorHubs = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        books: Book[];
        completed: number;
        totalPagesRead: number;
        avgRating: number;
      }
    >();

    books.forEach((b) => {
      const name = (b.author || 'Unknown Author').trim();
      const entry = map.get(name) || {
        name,
        books: [],
        completed: 0,
        totalPagesRead: 0,
        avgRating: 0,
      };
      entry.books.push(b);
      if (b.status === 'completed') entry.completed += 1;
      entry.totalPagesRead += b.pagesRead || 0;
      map.set(name, entry);
    });

    return Array.from(map.values())
      .map((entry) => {
        const rated = entry.books.filter((b) => (b.rating || b.globalRating || 0) > 0);
        const avg =
          rated.length > 0
            ? rated.reduce((s, b) => s + (b.rating || b.globalRating || 0), 0) / rated.length
            : 0;
        return { ...entry, avgRating: avg };
      })
      .sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
  }, [books]);

  const seriesHubs = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        books: Book[];
        completed: number;
      }
    >();

    books.forEach((b) => {
      if (!b.series) return;
      const name = b.series.trim();
      const entry = map.get(name) || { name, books: [], completed: 0 };
      entry.books.push(b);
      if (b.status === 'completed') entry.completed += 1;
      map.set(name, entry);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name)
    );
  }, [books]);

  const visibleAuthors = useMemo(
    () => authorHubs.slice(0, visibleLimit),
    [authorHubs, visibleLimit]
  );
  const visibleSeries = useMemo(
    () => seriesHubs.slice(0, visibleLimit),
    [seriesHubs, visibleLimit]
  );

  const getHubKey = useCallback((hub: { name: string }) => hub.name, []);
  const renderAuthorHub = useCallback(
    (hub: AuthorHubEntry) => (
      <AuthorHubCard
        hub={hub}
        onSelectAuthor={onSelectAuthor}
        onSelectBook={onSelectBook}
      />
    ),
    [onSelectAuthor, onSelectBook]
  );
  const renderSeriesHub = useCallback(
    (hub: SeriesHubEntry) => (
      <SeriesHubCard
        hub={hub}
        onSelectSeries={onSelectSeries}
        onSelectBook={onSelectBook}
      />
    ),
    [onSelectSeries, onSelectBook]
  );

  return (
    <div className="space-y-3.5">
      {/* Compact M3 Sub-Navigation */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-0.5 bg-[var(--surface)] border border-[var(--border)] p-1 rounded-full">
          <button
            type="button"
            onClick={() => {
              setActiveTab('authors');
              setVisibleLimit(24);
            }}
            className={`px-3.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              activeTab === 'authors'
                ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Authors ({authorHubs.length})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('series');
              setVisibleLimit(24);
            }}
            className={`px-3.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              activeTab === 'series'
                ? 'bg-[var(--amber)] text-[var(--amber-contrast)] shadow-2xs'
                : 'text-[var(--text2)] hover:text-[var(--text)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Series ({seriesHubs.length})</span>
          </button>
        </div>

        <span className="text-[11px] text-[var(--text3)] hidden sm:inline">
          Tap any book cover or the right button to open all titles
        </span>
      </div>

      {activeTab === 'authors' ? (
        authorHubs.length > 60 ? (
          <VirtualizedCollection
            items={authorHubs}
            scrollElementRef={scrollElementRef}
            mode="grid"
            estimateRowHeight={158}
            getLayout={getThreeColCardLayout}
            getItemKey={getHubKey}
            renderItem={renderAuthorHub}
          />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {visibleAuthors.map((hub) => (
                <AuthorHubCard
                  key={hub.name}
                  hub={hub}
                  onSelectAuthor={onSelectAuthor}
                  onSelectBook={onSelectBook}
                />
              ))}
            </div>
            {visibleLimit < authorHubs.length && (
              <div className="flex flex-col items-center pt-4 pb-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((v) => v + 24)}
                  className="m3-press px-6 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--amber-dim)] text-[var(--amber)] text-xs font-bold cursor-pointer"
                >
                  Show More Authors ({authorHubs.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </>
        )
      ) : seriesHubs.length === 0 ? (
        <div className="p-10 rounded-[22px] bg-[var(--surface)] border border-[var(--border)] text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-[var(--surface2)] flex items-center justify-center mx-auto">
            <Layers className="w-5 h-5 text-[var(--amber)]" />
          </div>
          <h3 className="font-serif-title font-semibold text-base text-[var(--text)]">
            No series metadata yet
          </h3>
          <p className="text-xs text-[var(--text3)] max-w-md mx-auto">
            Add a Series name and volume number when editing any book to group multi-volume sagas
            here.
          </p>
        </div>
      ) : seriesHubs.length > 60 ? (
        <VirtualizedCollection
          items={seriesHubs}
          scrollElementRef={scrollElementRef}
          mode="grid"
          estimateRowHeight={158}
          getLayout={getThreeColCardLayout}
          getItemKey={getHubKey}
          renderItem={renderSeriesHub}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleSeries.map((hub) => (
              <SeriesHubCard
                key={hub.name}
                hub={hub}
                onSelectSeries={onSelectSeries}
                onSelectBook={onSelectBook}
              />
            ))}
          </div>
          {visibleLimit < seriesHubs.length && (
            <div className="flex flex-col items-center pt-4 pb-2">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + 24)}
                className="m3-press px-6 py-2 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--amber-dim)] text-[var(--amber)] text-xs font-bold cursor-pointer"
              >
                Show More Series ({seriesHubs.length - visibleLimit} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
});

AuthorSeriesHubsView.displayName = 'AuthorSeriesHubsView';
