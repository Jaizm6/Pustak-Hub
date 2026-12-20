export type BookStatus = 'reading' | 'completed' | 'planned' | 'paused' | 'abandoned';

export interface Quote {
  id: string;
  text: string;
  page?: number | string;
  note?: string;
  createdAt: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
  duplicateOf?: string;
}

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple';

export interface BookHighlight {
  id: string;
  text: string;
  color: HighlightColor;
  note?: string;
  page?: number | string;
  chapterTitle?: string;
  createdAt: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
}

export interface BookNote {
  id: string;
  title?: string;
  text: string;
  pinned?: boolean;
  page?: number | string;
  chapter?: string;
  tags?: string[];
  templateId?: string;
  conflictOf?: string;
  duplicateOf?: string;
  createdAt: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
}

export interface VocabWord {
  id: string;
  word: string;
  definition: string;
  phonetic?: string;
  partOfSpeech?: string;
  contextSentence?: string;
  bookTitle?: string;
  createdAt: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
}

export interface ReadingLogEntry {
  id: string;
  bookId: string;
  date: string; // YYYY-MM-DD
  pagesReadDelta: number;
  minutesSpent?: number;
}

export interface ProgressLogEntry {
  at: number;
  from: number;
  to: number;
  status: BookStatus;
}

export interface ReadingActivityEntry {
  /** Local calendar date YYYY-MM-DD (device local time). */
  date: string;
  /** Positive pages read recorded on this local date. */
  pages: number;
  /** Unique book IDs updated or finished on this local date. */
  bookIds: string[];
  /** Unique book IDs finished on this local date. */
  finishedIds: string[];
  /** Epoch ms when this day's entry was last updated. */
  updatedAt: number;
  /** True for entries created by the one-time backfill migration. */
  estimated?: boolean;
}

export interface BookSource {
  id: string;
  title: string;
  url: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  genre: string;
  totalPages: number;
  pagesRead: number;
  progressPercent?: number;
  previousPagesRead?: number;
  previousProgressPercent?: number;
  previousStatus?: BookStatus;
  progressLog?: ProgressLogEntry[];
  status: BookStatus;
  startDate?: string;
  finishDate?: string;
  notes: string;
  noteItems?: BookNote[];
  rating: number; // 0 to 5 (supports 0.5 half-star increments)
  isFavorite?: boolean;
  globalRating?: number;
  ratingsCount?: number;
  ratingSource?: string;
  ratingEstimate?: boolean;
  addedAt: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
  conflictOf?: string;
  mergedInto?: string;
  coverUrl?: string | null;
  coverSource?: 'manual' | 'online';
  hasLocalCover?: boolean;
  fileName?: string | null;
  fileId?: string | null;
  synopsis?: string;
  fileContent?: string | null;
  hasLocalText?: boolean;
  fileUrl?: string | null;
  hasFile?: boolean;
  fileType?: string | null;
  quotes?: Quote[];
  highlights?: BookHighlight[];
  vocabWords?: VocabWord[];
  shelves?: string[];
  tags?: string[];
  publishedYear?: number;
  format?: 'epub' | 'pdf' | 'cbz' | 'txt' | 'audio' | 'paperback';
  publisher?: string;
  isbn?: string;
  // Calibre-Web & BookFusion extensions
  series?: string;
  seriesIndex?: number;
  readingTimeMinutes?: number;
  // External Links (new structured list + legacy fields kept for compatibility)
  sources?: BookSource[];
  tgLink?: string;
  gdriveUrl?: string;
  pdfDriveUrl?: string;
}

export type ShelfColorToken =
  | 'amber'
  | 'sage'
  | 'sky'
  | 'rose'
  | 'purple'
  | 'emerald'
  | 'slate';

export interface ShelfListItem {
  id: string;
  order: number;
  bookId?: string;
  placeholderTitle?: string;
  placeholderAuthor?: string;
  note?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number | null;
  purgedAt?: number | null;
}

export interface Shelf {
  id: string;
  name: string;
  icon?: string;
  color?: ShelfColorToken | string;
  description?: string;
  sourceNote?: string;
  sourceUrl?: string;
  order?: number;
  items?: ShelfListItem[];
  isSmart?: boolean;
  rule?: 'quick' | 'top' | 'tomes' | 'backlog';
  createdAt?: number;
  updatedAt?: number | string;
  deletedAt?: number | string | null;
  purgedAt?: number | string | null;
}

export interface ReadingGoal {
  year: number;
  targetBooks: number;
  targetPages: number;
  updatedAt?: number | string;
}

export type ThemeMode = 'dark' | 'amoled' | 'parchment' | 'sage' | 'espresso' | 'light' | 'white';


