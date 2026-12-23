let bookDetailPagePromise: Promise<typeof import('../components/BookDetailPage')> | null = null;
let addBookModalPromise: Promise<typeof import('../components/AddBookModal')> | null = null;
let dashboardViewPromise: Promise<typeof import('../components/DashboardView')> | null = null;
let authorSeriesHubsViewPromise: Promise<typeof import('../components/AuthorSeriesHubsView')> | null = null;
let vocabPagePromise: Promise<typeof import('../components/VocabPage')> | null = null;
let quotesHubPagePromise: Promise<typeof import('../components/QuotesHubPage')> | null = null;
let curatedPagePromise: Promise<typeof import('../components/CuratedPage')> | null = null;
let genresPagePromise: Promise<typeof import('../components/GenresPage')> | null = null;
let binPagePromise: Promise<typeof import('../components/BinPage')> | null = null;
let yearInBooksModalPromise: Promise<typeof import('../components/YearInBooksModal')> | null = null;

export function preloadBookDetailPage(): Promise<typeof import('../components/BookDetailPage')> {
  if (!bookDetailPagePromise) {
    bookDetailPagePromise = import('../components/BookDetailPage');
  }
  return bookDetailPagePromise;
}

export function preloadAddBookModal(): Promise<typeof import('../components/AddBookModal')> {
  if (!addBookModalPromise) {
    addBookModalPromise = import('../components/AddBookModal');
  }
  return addBookModalPromise;
}

export function preloadDashboardView(): Promise<typeof import('../components/DashboardView')> {
  if (!dashboardViewPromise) {
    dashboardViewPromise = import('../components/DashboardView');
  }
  return dashboardViewPromise;
}

export function preloadAuthorSeriesHubsView(): Promise<typeof import('../components/AuthorSeriesHubsView')> {
  if (!authorSeriesHubsViewPromise) {
    authorSeriesHubsViewPromise = import('../components/AuthorSeriesHubsView');
  }
  return authorSeriesHubsViewPromise;
}

export function preloadVocabPage(): Promise<typeof import('../components/VocabPage')> {
  if (!vocabPagePromise) {
    vocabPagePromise = import('../components/VocabPage');
  }
  return vocabPagePromise;
}

export function preloadQuotesHubPage(): Promise<typeof import('../components/QuotesHubPage')> {
  if (!quotesHubPagePromise) {
    quotesHubPagePromise = import('../components/QuotesHubPage');
  }
  return quotesHubPagePromise;
}

export function preloadCuratedPage(): Promise<typeof import('../components/CuratedPage')> {
  if (!curatedPagePromise) {
    curatedPagePromise = import('../components/CuratedPage');
  }
  return curatedPagePromise;
}

export function preloadGenresPage(): Promise<typeof import('../components/GenresPage')> {
  if (!genresPagePromise) {
    genresPagePromise = import('../components/GenresPage');
  }
  return genresPagePromise;
}

export function preloadBinPage(): Promise<typeof import('../components/BinPage')> {
  if (!binPagePromise) {
    binPagePromise = import('../components/BinPage');
  }
  return binPagePromise;
}

export function preloadYearInBooksModal(): Promise<typeof import('../components/YearInBooksModal')> {
  if (!yearInBooksModalPromise) {
    yearInBooksModalPromise = import('../components/YearInBooksModal');
  }
  return yearInBooksModalPromise;
}

export type PreloadableWorkspaceTab = 'dashboard' | 'hubs' | 'vocab' | 'quotes' | 'curated' | 'genres' | 'bin';

export function preloadWorkspaceTab(tab: PreloadableWorkspaceTab): void {
  switch (tab) {
    case 'dashboard':
      void preloadDashboardView();
      break;
    case 'hubs':
      void preloadAuthorSeriesHubsView();
      break;
    case 'vocab':
      void preloadVocabPage();
      break;
    case 'quotes':
      void preloadQuotesHubPage();
      break;
    case 'curated':
      void preloadCuratedPage();
      break;
    case 'genres':
      void preloadGenresPage();
      break;
    case 'bin':
      void preloadBinPage();
      break;
  }
}

export function preloadAllBottomTabChunks(): void {
  void preloadDashboardView();
  void preloadAuthorSeriesHubsView();
  void preloadVocabPage();
  void preloadCuratedPage();
  void preloadGenresPage();
  void preloadQuotesHubPage();
  void preloadBinPage();
}
