# Dashboard & Reading Activity

## Where It Lives
- Entry point: **Dashboard** option in the existing view switcher (`ViewMenuSheet` on mobile, 5-mode switcher on `sm+`, view cycle button in `Topbar`). No new bottom-bar tab was added.
- Startup option: **Settings → Display & Appearance → Start Screen → Open on Dashboard** (default **OFF**).
- Bundle strategy: `DashboardView` and `DashboardCustomizeSheet` are lazy-loaded chunks via `React.lazy`.
- Card customization: **Customize** button (sliders icon) opens `DashboardCustomizeSheet` to show/hide, reorder, and reset cards. Saved strictly in `localStorage` (`pustak_dashboard_settings_v1`), never inside library records or sync payloads.

## Data Store: `reading_activity` (IndexedDB v2)
- Store name: `reading_activity`, key path: `date` (local calendar date `YYYY-MM-DD`).
- Record shape:
  ```ts
  {
    date: string;         // YYYY-MM-DD (device local time)
    pages: number;        // total pages read on that date
    bookIds: string[];    // unique books touched on that date
    finishedIds: string[]; // unique books completed on that date
    updatedAt: number;    // epoch ms of last update
    estimated?: boolean;  // true only for one-time backfilled days
  }
  ```
- Writes: Recorded **only** inside `updateBookProgress` (when `pagesDelta > 0` or a book transitions to `completed`).
- Undo: `updateBookProgress` returns an `activityUndoToken` inside `BookProgressUndoSnapshot`. `applyProgressUndo` reverses that exact delta (pages, newly added `bookId`/`finishedId`, and deletes the day entry if empty and newly created).
- One-time backfill: Runs on idle after startup via `backfillReadingActivityOnce`:
  1. Checks flag (`pustak_reading_activity_backfilled_v1` in `localStorage` and IDB `meta`).
  2. Snapshots existing `reading_activity` rows into IDB `meta` (`readingActivityPreBackfillSnapshot`).
  3. Builds estimated entries from books' `progressLog`, `startDate`, and `finishDate` without deleting or modifying any original book field.
  4. Merges non-destructively (never overwrites non-estimated live data).
  5. Reads back and verifies counts/pages match before setting the completion flag **last**.
- Sync & backup:
  - Per-day merge: union of `bookIds` and `finishedIds`, `max(pages)`, `max(updatedAt)`.
  - Included in `PustakSyncPayload` (`readingActivity?`) and therefore automatically saved in pre-upload safety copies.
  - Exported in JSON v2 backups (`{ format: 'pustak_backup_v2', exportedAt, books, readingActivity }`).
  - Importing legacy `Book[]` backups without `readingActivity` works cleanly.
  - Existing JivanLekh exchange format is unchanged.
- Health Check: Reports `activityDays` count and flags any invalid `YYYY-MM-DD` keys.

## Pace & Estimates
- Window: last **30** local calendar days from `reading_activity`.
- Formula: `pagesPerActiveDay = totalPages / activeDays`.
- Threshold: Requires at least **3 active days** (`pages > 0` or `finishedIds.length > 0`).
- Below threshold: hides `~date` ETA on Currently Reading cards and shows `"Log a few days to see an estimate"` in Streak & Insights.
- Zero hardcoded WPM or fake activity arrays remain in `ReadingInsightsModal`.

## Dashboard Cards (10 Real-Data Cards)
1. **Currently Reading** (`currently_reading`): Horizontal swipe carousel (`1 of N`) with chevrons, cover, title, author, `scaleX` progress bar, pages left, `~date` ETA (only when pace has ≥3 active days), **Update progress** (opens shared `UpdateProgressSheet`), and **Open** (only if a readable link exists).
2. **Highlight of the Day** (`highlight_of_day`): Deterministic quote/highlight pick stable for the full local day, refresh button, book title & author; tap opens book's Quotes tab.
3. **Pick for Me** (`pick_for_me`): Oldest unread book (`"N days on your shelf"`), **Start** button (via `updateBookProgress` with Undo toast), reroll button.
4. **Your Series** (`your_series`): Horizontal swipe row showing next-up volume per series with `"x of y read"` progress bar.
5. **Your Week** (`your_week`): 7-day strip (today highlighted), cover thumbnail of a book updated/finished each day, total pages for the week.
6. **Yearly Goal** (`yearly_goal`): Books & pages finished in the current year vs `ReadingGoal`; tap opens `ReadingGoalsModal`.
7. **Streak & Activity** (`streak_heatmap`): Current & best streak (breaks only after local midnight), 26-week heatmap grid with month labels and today outline, link to Insights modal.
8. **Continue Reading** (`continue_reading`): Active reading list sorted by last progress update; **See all** filters library to `reading`.
9. **Recently Added** (`recently_added`): Horizontal swipe shelf of newest books.
10. **Discover Something New** (`discover_new`): Deterministic daily unread pick with reroll button.
