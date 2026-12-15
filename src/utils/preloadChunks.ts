let bookDetailPagePromise: Promise<typeof import('../components/BookDetailPage')> | null = null;
let addBookModalPromise: Promise<typeof import('../components/AddBookModal')> | null = null;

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
