export type BookDetailTab = 'track' | 'notes' | 'quotes' | 'about';

export const BOOK_DETAIL_TABS: ReadonlyArray<{ id: BookDetailTab; label: string }> = [
  { id: 'track', label: 'Track' },
  { id: 'notes', label: 'Notes' },
  { id: 'quotes', label: 'Quotes' },
  { id: 'about', label: 'About' },
];

const SESSION_KEY = 'pustakhub_book_detail_last_tab_v1';
let memoryLastTab: BookDetailTab = 'track';

function isValidTab(value: unknown): value is BookDetailTab {
  return value === 'track' || value === 'notes' || value === 'quotes' || value === 'about';
}

export function loadBookDetailSessionTab(): BookDetailTab {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem(SESSION_KEY);
      if (isValidTab(stored)) {
        memoryLastTab = stored;
        return stored;
      }
    }
  } catch {
    // Ignore restricted storage contexts
  }
  return memoryLastTab;
}

export function saveBookDetailSessionTab(tab: BookDetailTab): void {
  memoryLastTab = tab;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_KEY, tab);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function resetBookDetailSessionTabForTests(): void {
  memoryLastTab = 'track';
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}
