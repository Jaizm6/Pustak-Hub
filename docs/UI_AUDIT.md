
---

## Side Panel Polish (Vertical Stacked Decks, Compact Quick Status & Single-Piece Layout)

Audit date: 2026-12-19

### Before / After Decisions
- **Stacked Cards (`src/utils/stackedDeck.ts`, `src/components/StackedDeckCard.tsx`, `src/components/Drawer.tsx`)**:
  - *Before*: Horizontal-only swipe wrapper with `data-no-drawer-swipe="true"` (blocked drawer close swipe), rendered 1 card, no rubber-band or underneath peek scale/fade, no keyboard arrows.
  - *After*: Pure vertical state machine (`up = next`, `down = prev`), 1:1 `translateY`, underneath prev/next card scale (`0.92 -> 1`) + opacity (`0.35 -> 1`), release by velocity (`> 0.5 px/ms`) or distance (`> 30%` of height), clamped critically damped spring settle from `src/utils/motion.ts` (zero overshoot), `<= 24 px` rubber-band at first/last item, interruptible mid-flight. Renders **only 3 cards** (`prev`, `current`, `next`) with `loading="lazy"` on next cover; index & counter update immediately; keeps position while closed and resets on list change.
  - *Axis lock*: Strict `8 px` split matching `Drawer.tsx` (`maxSlope: 0.99` on `[data-stacked-deck="true"]`). Card uses `touch-action: pan-x` (no `data-no-drawer-swipe`) so vertical belongs to the card and horizontal passes cleanly to close the drawer. `ArrowUp`/`ArrowDown` keyboard support and existing chevron buttons/counter/tap-to-open preserved.
  - *Haptics*: `@capacitor/haptics` is not installed (no plugin added per rules); fires subtle `navigator.vibrate(10)` tick on settle when supported.
- **Quick Status (`src/utils/quickStatus.ts`, `src/components/Sidebar.tsx`)**:
  - *Before*: 7 large colored circles in a tight grid with duplicate `"All Books"` caption.
  - *After*: Compact wrapping chips (`28 px` visual height, `44 px` touch hit area) showing colour dot + short label + real count (e.g. `All 834`, `Reading 100`), active ring outline, full-name `aria-label`, duplicate caption dropped, same filter behaviour.
- **Empty & Secondary Blocks (`src/components/Sidebar.tsx`)**:
  - *Favorites*: One-line row (`Star` icon + `"Favorites · none yet"`) when empty; full stacked card appears only when 1+ favorites exist.
  - *Curated Lists*: Shows max `4` rows + `"See all N"` row (opens Curated page); `+` create button kept; nested scrollbar removed.
  - *Bottom Utility Dock*: Header Settings gear in `Topbar.tsx` only renders on the Library screen (not on `Vocab`, `Quotes`, `Curated`, `Genres`, or `Bin`), so the Settings button is kept in a compact single-row dock alongside Sync, Theme, and Bin (`44×44` hit targets).
  - *Single-piece 360×640 layout*: Tightened card padding/gaps so the panel fits compactly on `360×640` and scrolls as one piece (zero nested scrollbars) when expanded.

### Long-Task Diagnostics Check & Tests
- Added `src/utils/stackedDeck.test.ts` testing state machine (drag, flick, interrupt, reverse), `8 px` axis lock, `<= 24 px` rubber-band clamping at both ends, `1/1`, `1/2`, `2/2`, `72/100` counters, clamped spring settle, Quick Status counts/filters, Sidebar invariants, and a 900-book library benchmark (100 full swipe cycles completing well under the `50 ms` Diagnostics `LONG_TASK` threshold).

---

## A-Z Index Scroller (`src/utils/alphaIndex.ts`, `src/components/AlphaIndexScroller.tsx`)

Audit date: 2026-12-19

- **Visibility**: Shown ONLY in Library `grid`/`list` views when sorted by Title (`title`, `a_to_z`, `atoz`, `title_desc`, `z_to_a`) or Author (`author`, `author_desc`). Hidden for all other sorts (`added`, `progress`, `rating`, `start`), Shelves, Hubs, and empty/seeding states.
- **Normalization & Sort Alignment**: `getNormalizedAlphaSortKey` folds accents (`É -> E`), ignores case and leading punctuation, strips leading `"The/A/An"` for titles only (authors like `"A. J. Cronin"` keep `A`), and routes digits/symbols/empty strings to `#`. `App.tsx` uses `compareAlphaStrings` so list order matches the `A–Z, #` strip identically (ascending `A..Z,#`, descending `#,Z..A`).
- **Virtualized Jump & Safe Layout**: `VirtualizedCollection` exposes an optional `controllerRef.scrollToIndex` calling `@tanstack/react-virtual` `scrollToIndex(..., { align: 'start', behavior: 'auto' })` (and expanding `visibleCount` if jumping in unvirtualized `<= 60` mode). The strip sits in the right edge of the scrollable `<main>` wrapper (`w-5`, `~20 px`, safe-area inset aware, clear of Topbar, expanded FilterPanel, bottom bar, Add FAB, and two-pane Book Detail) with `data-no-drawer-swipe="true"` so dragging never triggers the side drawer or blocks scrolling.
- **Motion, Haptics & Perf**: Animates only `transform` (`translate3d` bubble + active letter scale) and `opacity` (idle fade after `1600 ms`, wake on scroll/drag), zero `backdrop-filter`, respects `prefers-reduced-motion` and Performance mode (`data-perf="lite"`), fires `triggerHaptic('tick')` once per letter change (uses existing safe `navigator.vibrate` helper; `@capacitor/haptics` is not installed). Index is memoized once per `[filteredBooks, alphaSortField, isAlphaDescending]`. No data or sync schema changes.
- **Tests**: Added `src/utils/alphaIndex.test.ts` covering sort visibility, leading articles, accents, punctuation, digits/symbols/empty values, ascending/descending monotonicity, empty-letter forward jump & fallback, pointer-Y mapping, 900-book indexing speed (`< 50 ms`), and no-backdrop/drawer-guard invariants.



## Dashboard View & Real Reading Activity (BookOrbit-inspired)
- **Navigation**: Added `Dashboard` inside existing view-switcher popover (`ViewMenuSheet`) and `sm+` 5-mode switcher; no new bottom-bar tab. Setting `Open on Dashboard` defaults OFF in Settings → Display & Appearance.
- **Bundle & Perf**: `DashboardView` + `DashboardCustomizeSheet` are lazy-loaded; cards animate via `transform`/`opacity` only (`scaleX` bars, `m3-press`) with zero `backdrop-filter`.
- **Single Source of Truth**: Shared pure selectors in `src/utils/dashboardSelectors.ts` drive both `DashboardView` and `ReadingInsightsModal`, removing hardcoded streak (`5`), fake weekly minutes, and hardcoded `~240 WPM`.
- **Data Integrity**: New IDB v2 `reading_activity` store (`YYYY-MM-DD`) records only inside `updateBookProgress`, supports exact Undo reversal, performs a snapshot→verify→flag-last one-time backfill marked `estimated: true`, merges per-day across sync/backups, and keeps legacy `Book[]` imports & JivanLekh exchange untouched.
- **Settings Isolation**: Card order and visibility (`pustak_dashboard_settings_v1`) live in `localStorage` only, never inside library records or sync payloads.

---

## Dashboard: Replace "Continue Reading" with "Recently Completed"

Audit date: 2026-12-20

- **Card Swap (`src/components/DashboardView.tsx`)**: Left the top **Currently Reading** swipe carousel (chevrons, Update progress, Open) completely untouched. Replaced the lower **Continue Reading** card (`continue_reading`) with **Recently Completed** (`recently_completed`) keeping the same `CardShell`, spacing, 6-book cap, row height, cover thumb, and **See all** button.
- **Data & Sort (`src/utils/bookProgress.ts`, `src/utils/dashboardSelectors.ts`)**: Shared `getBookFinishTimestamp` helper sorts finished books (`completed`/`finished`) by `finishDate` newest first with `updatedAt` (number or ISO string) fallback. `selectRecentlyCompleted` caps at 6 and excludes any ID present in `currentlyReading` (which strictly contains `status === 'reading'`, so zero overlap). Finish date renders as a compact right-aligned label (e.g. `12 Dec`, with year for prior years) without covering the title; empty state reads `"No finished books yet"`.
- **See All Navigation (`src/App.tsx`, `src/components/FilterPanel.tsx`)**: Added `Sort: Finish Date` (`finish`) reusing the shared `getBookFinishTimestamp` comparator inside the memoized `baseTabBuckets` pipeline. **See all** switches directly to the existing Library **Completed** status tab sorted by finish date newest first (no new screen).
- **Safe Migration (`src/utils/dashboardSettings.ts`)**: `normalizeDashboardSettings` maps legacy `continue_reading` IDs in place to `recently_completed` across both `cardOrder` and `hiddenCards` (deduplicating cleanly), preserving saved layout order and visibility without resetting user settings. No data or sync schema changes.
- **No Feature Lost**: Books sorted by last progress update remain directly reachable in the top **Currently Reading** carousel (`selectCurrentlyReading` already sorts strictly by latest progress timestamp).

---

## Side Panel, Library Header & Bottom Bar Cleanup

Audit date: 2026-12-20

- **Single Vertical Scroll Container (`src/components/Drawer.tsx`, `src/components/Sidebar.tsx`)**: Added `min-h-0 overflow-hidden` to both pinned and overlay `<aside>` shells, made the panel body one `flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y` scroll container, changed the card stack wrapper from `flex-1` to `shrink-0`, and exported `shouldDrawerCaptureMove` with a strict `maxSlope = 0.65` for open-panel close swipes so vertical/slightly diagonal scrolling (including 25 Curated Lists on small phones) never gets blocked or closes the drawer.
- **Removed Duplicate View Switcher (`src/components/Sidebar.tsx`)**: Removed the collapsible `"Shelves 834"` header and its `Shelves / Poster / List / Hubs` row from the side panel. Kept the page's compact view pill/switcher on the status tab row (`ViewMenuSheet` popover on mobile, 5-mode switcher on `sm+`) showing the active view name on every library view.
- **Top 2×2 Quick Actions (`src/components/Sidebar.tsx`)**: Hoisted **Quotes (count)**, **Vocab**, **Goal {year} (%)**, and accent **+ Add Book** into a compact 2×2 grid (`min-h-[44px]` targets) directly below the brand/sync card. Existing Add Book FAB on the bottom bar stays unchanged.
- **Favorites Stack (`src/components/Sidebar.tsx`)**: Reuses the exact same `StackedDeckCard` component as Reading Now (opaque single card, vertical thumb swipe, chevrons, `1/N` counter, haptics) when 1+ favorites exist; compact `"Favorites · none yet"` row when empty.
- **Merged Stats into Status Tabs (`src/utils/libraryCounts.ts`, `src/App.tsx`, `src/components/BookshelvesView.tsx`)**: Extracted shared memoized `computeLibraryCounts` selector returning both `counts` and `totalPagesRead`. Deleted the separate `<StatsBar>` stats line. Status tab counts are the single source of truth; total pages display as a compact subtitle in `BookshelvesView` (`"N shelves · M books · X pages"`).
- **Bottom Bar Reorder & Safe Migration (`src/utils/bottomTabNav.tsx`, `src/components/Sidebar.tsx`, `src/App.tsx`)**: Order updated to **Dashboard, Library, Cards, Curated, Genre** (+ Add FAB). `All` replaced by `Dashboard`; `Reading` removed (covered by Reading status tab); `Library` returns to the last non-dashboard view and keeps the last used status tab. `migrateLegacyBottomTabId` maps `'all' -> { tab: 'library' }` and `'reading' -> { tab: 'library', filter: 'reading' }` safely without resetting settings.
- **Reachability Audit (Zero Features Lost)**: View modes → page view pill / `sm+` switcher; status filters → status tab row + Quick Status chips; Quotes, Vocab, Goals, Add Book → sidebar 2×2 top grid (+ Add FAB); Curated Lists → sidebar card (`See all N`) + bottom bar; Genres → Quick Status + bottom bar; Insights/Sync/Theme/Bin → sidebar header/dock; Settings → Topbar gear on Library + sidebar dock button on sub-pages where header gear is absent.

---

## Root-Cause Bug Fixes: Side Panel Scroll, Dashboard Flash & Tab Switch Jitter

Audit date: 2026-12-21

### BUG 1 — Curated Lists / Side Panel Scroll Blocked
- **Root Causes**:
  1. `StackedDeckCard.tsx` applied `touch-pan-x` even when `count <= 1`. Nested inside `touch-pan-y` ancestors (`Drawer` `<aside>` and `Sidebar` scroll container), CSS `touch-action` intersected to `none`, blocking compositor vertical scrolling whenever a touch began on a single-card Reading/Favorites deck. Its native `touchmove` listener also called `preventDefault()` even for 1-card bounce gestures.
  2. `Drawer.tsx` `shouldDrawerCaptureMove` used generous open-panel slopes (`0.65` normal / `0.99` on stacked decks), allowing diagonal thumb scrolls to be captured as drawer-close swipes.
  3. `Sidebar.tsx` placed `overflow-y-auto` directly on a `flex-col` container with `pb-[env(...)]` inside `h-screen` (`100vh`) ancestors — causing WebKit/Android WebView scroll-height clipping on short phone viewports.
- **Fixes**:
  - `StackedDeckCard.tsx`: apply `count > 1 ? 'touch-pan-x' : 'touch-pan-y'`; bail out of native non-passive touch listeners immediately when `count <= 1`.
  - `Drawer.tsx`: tighten open-panel close-swipe slope to strictly horizontal (`0.45` normal, `0.5` stacked deck) and add `h-full max-h-[100dvh]` to overlay `<aside>`.
  - `Sidebar.tsx` + `App.tsx`: convert `data-sidebar-scroll="true"` to a block-flow scroll container (`flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y no-scrollbar`) wrapping an inner `min-h-full flex flex-col`, and switch root layout to `h-screen supports-[height:100dvh]:h-dvh`.

### BUG 2 — Tapping Dashboard First Shows Library, Then Jumps to Dashboard
- **Root Causes**:
  1. `onOpenDashboard` (and `onOpenLibrary`, `handleSelectFilter`, `handleOpenShelvesView`, `handleOpenHubsView`, `handleSelectViewModeFromSidebar`) closed overlay pages (`setIs*Open(false)`) at **urgent synchronous priority** while calling `setViewMode('dashboard')` inside **`startTransition`**. Frame 1 committed `activePage === 'library'` with the old `viewMode`, flashing Library before Dashboard committed.
  2. The `activeFilterCount > 0` `useEffect` in `App.tsx` ran `resolveSearchViewTransition` unconditionally and could redirect `viewMode` from `'dashboard'` back to `'grid'`.
- **Fixes**:
  - Added single synchronous `navigateToLibraryViewSync` in `App.tsx` (and pure `resolveSynchronousLibraryNav` helper in `src/utils/bottomTabNav.tsx`) so closing overlays and setting `viewMode` commit atomically in one render with zero intermediate Library flash.
  - Guarded the `activeFilterCount > 0` `useEffect` with `if (viewMode === 'dashboard') return;`.
  - Startup view remains resolved once synchronously in `useState(() => loadDashboardSettings().openOnDashboard ? 'dashboard' : 'shelves')`.

### BUG 3 — Jitter Switching Dashboard ↔ Library & Between Tabs
- **Root Causes**:
  1. `DashboardView` and `AuthorSeriesHubsView` were absent from `preloadChunks.ts`, `preloadAllBottomTabChunks()`, `Sidebar` Dashboard press handlers, and `ViewMenuSheet` press handlers.
  2. `App.tsx` used `<Suspense fallback={null}>` (blank flash) and `TabPageSkeleton.tsx` ran `m3-animate-in` (overshoot bounce).
  3. Switching Dashboard ↔ Library unmounted and remounted `DashboardView` / `BookshelvesView` / `VirtualizedCollection`, dropping scroll position and rebuilding lists.
  4. `MOTION_DURATION.tabFade` was `160ms` (`> 150ms`), and `.workspace-tab-active` still animated under `[data-perf="lite"]` and `prefers-reduced-motion: reduce`.
  5. `MiniCover` in `DashboardView.tsx` lacked explicit `aspect-[5/7]` and `width`/`height` attributes.
- **Fixes**:
  - Added memoized `preloadDashboardView()` and `preloadAuthorSeriesHubsView()` to `preloadChunks.ts`, idle preloading, and `onPointerDown`/`onTouchStart` preloads on `Sidebar` Dashboard and `ViewMenuSheet`.
  - Removed `m3-animate-in` from `TabPageSkeleton.tsx`, added `inline` `dashboard` and `hubs` variants, and replaced blank `fallback={null}` sites in `App.tsx`.
  - Kept visited `data-library-panel="dashboard"` and `data-library-panel="library"` mounted (`hidden` + `content-visibility: auto`) with separate saved scroll positions (`dashboardScrollTopRef` / `libraryScrollTopRef`).
  - Added `aspect-[5/7]`, `width={86}`, and `height={120}` to `DashboardView` `MiniCover`.
  - Lowered tab transition duration to `140ms` (`opacity`/`transform` only) and set `animation: none !important; transition: none !important;` for `.workspace-tab-active` and `.workspace-tab-outgoing` under both `prefers-reduced-motion: reduce` and `[data-perf="lite"]`.
  - Added dev-only `performance.mark`/`performance.measure` helpers (`markTabSwitchStart`/`recordTabSwitchEnd`) in `src/utils/diagnosticsCapture.ts` logging `TAB_SWITCH` to Diagnostics.

### Prior Speed-Pass Confirmations
- **(a) Lazy storage serialization & reused IndexedDB connection**: `storage.ts` flushes pending writes synchronously on `visibilitychange` (`hidden`) and `pagehide` (lazy diff serializes on demand); `libraryDb.ts` clears the cached handle on both `onclose` and `onversionchange` so subsequent writes reopen cleanly. Added automated tests in `src/utils/libraryIdb.test.ts` verifying both paths without losing a save.
- **(b) Removed dead code (`StatsBar.tsx`, `handleStatsFilterChange`, unused `absDx`/`absDy`)**: Zero remaining references in `src/`; all stats/counts remain reachable through the top status tabs and `BookshelvesView` subtitle (`computeLibraryCounts`).

---

## Side Panel Restructure, Scroll Debug, Status Dots & Icon-Only Bottom Bar (Tasks A–E)

Audit date: 2026-12-21

### Task A — Curated Lists Scroll Debug & Gesture Hardening
- **Playwright Status**: Verified unavailable in this container (`playwright`/Chromium not installed). Per fallback specification, added **Settings → Diagnostics → Scroll debug** (`src/utils/scrollDebug.ts` + `src/components/DiagnosticsPanel.tsx`).
- **Scroll Debug Capabilities**: Walks `[data-curated-lists-card="true"]` → `[data-sidebar-scroll="true"]` → ancestors up to `body`, reporting `tag`, `id`, marker, `className`, `scrollHeight`, `clientHeight`, `canScrollY`, `overflow-y`, `touch-action`, `position`, `transform`, `pointer-events`, plus `touchstart`/`touchmove` `preventDefault()` counts and handler names with Inspect, Reset, and Copy buttons.
- **Root Causes Found & Fixed**:
  1. `Drawer.tsx` registered `window.addEventListener('pointermove', ..., { capture: true, passive: false })`, unnecessarily blocking scroll responsiveness on pointer moves — switched to `passive: true`.
  2. `shouldDrawerCaptureMove` waited until `10 px` before bailing on vertical gestures inside an open panel — added immediate early return `'ignore'` when `!startedFromClosed && absDy >= 6 && absDy > absDx`, and tightened open-panel close-swipe slopes to `0.4` (normal) / `0.45` (stacked deck).
  3. Instrumented `Drawer.onTouchMove` and `StackedDeckCard.onTouchMove` with `recordTouchPreventDefault` so real-device diagnostics expose exact handler counts.
  4. Verified `Curated Lists` (`data-curated-lists-card="true"`) uses `pointer-events-auto` and has **zero** nested overflow containers or touch handlers of its own; the side panel body remains the single `overflow-y-auto overscroll-contain touch-pan-y` scroll container.

### Task B — Side Panel Restructure & Notes Button
- **Removed**: The `"Quick Status"` chip card inside the side panel (nothing replaces it there).
- **Exact New Order**: Brand/Sync row → 2×2 compact top actions (`Quotes`, `Vocab`, `Goal`, `+ Add Book`) → `Reading Now` stack → `Favorites` stack → **NEW full-width `Notes` button** (`data-sidebar-notes-btn="true"`, `FileText` icon + `notesCount`) → `Curated Lists` (moved below) → Bottom Utility Dock.
- **Single Source of Truth**: Added `countTotalBookNotes` in `src/utils/bookNotes.ts` mirroring `buildUnifiedVaultItems` rules (skips `deletedAt`/`purgedAt`, counts live `noteItems` or non-boilerplate legacy `notes`). Tapping `Notes` opens the existing `QuotesHubPage` filtered to **notes** (`initialView: 'all_notes'`, `initialEntryTypeFilter: 'note'`); tapping `Quotes` opens the same page filtered to **quotes** (`initialView: 'quotes'`, `initialEntryTypeFilter: 'all'`). Added `filterRequestKey` sync `useEffect` because `WorkspaceViewport` keeps `QuotesHubPage` mounted once visited.

### Task C — Shared Status-Color Dots on Page Status Tabs
- Extracted `STATUS_COLOR_MAP` in `src/utils/quickStatus.ts` (`all: #F43F5E`, `reading: #F97316`, `planned: #EAB308`, `completed: #10B981`, `paused: #0EA5E9`, `favorites: #EC4899`, `quotes: #8B5CF6`, `genres: #64748B`).
- Rendered a compact `w-2 h-2 rounded-full shrink-0` colored dot (`data-status-dot={tab.id}`) before each label + count on the Library status tab row (`All`, `Reading`, `To Read`, `Finished`, `On Hold`, `Favorites`). Active tab keeps a crisp fixed-width border highlight (`border-[var(--amber)]/60`) for zero layout shift. `buildQuickStatusChips` reuses the exact same `STATUS_COLOR_MAP`.

### Task D — Icon-Only Bottom Bar & Deduplicated Dashboard
- **Icon-Only Navigation (`src/components/Sidebar.tsx`, `src/utils/bottomTabNav.tsx`, `src/index.css`)**:
  - Removed visible text labels from bottom bar buttons while keeping `aria-label`, `title`, and a long-press tooltip (`>= 450 ms`).
  - Order stays: Dashboard, Library, Cards, Curated, Genre (+ Add FAB). Every button has `min-h-[48px] min-w-[48px]`.
  - Added single GPU sliding pill (`data-bottom-nav-pill="true"`) driven by `getActiveBottomTabIndex` with `transform: translate3d(index * 100%, 0, 0)` (`180ms ease-out`). Active icon scales `1 -> 1.08` with opacity `0.78 -> 1`. Zero layout animation; transitions disabled completely under `prefers-reduced-motion: reduce` and `[data-perf="lite"]`.
- **Removed Duplicate Dashboard Entry**: Deleted the `Dashboard` option from `ViewMenuSheet.tsx` and the `sm+` layout switcher in `App.tsx` (now 4 modes: `Shelves`, `Poster`, `List`, `Hubs`). The bottom bar is the single entry point to open Dashboard. `"Open on Dashboard"` setting and legacy migrations (`normalizeDashboardSettings`, `migrateLegacyBottomTabId`) remain intact.

### Moved / Removed Functions Audit (Zero Features Lost)
| Former Location | Action | New Single Reachable Location |
| --- | --- | --- |
| Side panel `Quick Status` → `All` / `Reading` / `To Read` / `Finished` / `On Hold` / `Favorites` | Removed duplicate card | Page status tab row (now with matching `STATUS_COLOR_MAP` colored dots + counts) |
| Side panel `Quick Status` → `Quotes` | Removed duplicate chip | Side panel 2×2 top button `Quotes` (count) & Topbar Quotes button |
| Side panel `Quick Status` → `Genres` | Removed duplicate chip | Bottom bar `Genre` icon button |
| `ViewMenuSheet` → `Dashboard` | Removed duplicate option | Bottom bar `Dashboard` icon button (+ `"Open on Dashboard"` setting) |
| `App.tsx` `sm+` switcher → `Dashboard` | Removed duplicate option | Bottom bar `Dashboard` icon button (+ `"Open on Dashboard"` setting) |
| Bottom bar visible text labels | Hidden visually (icon-only) | Preserved via `aria-label`, `title`, and `>= 450 ms` long-press tooltip |
| Side panel `Curated Lists` (above Quick Status) | Moved below `Notes` button | Same side panel single scroll container (`See all N`, `+` create kept) |
| Book notes access | Added shortcut | New side panel `Notes` full-width button (opens existing `QuotesHubPage` filtered to notes) |
| Diagnostics scroll inspection | Added fallback tool | Settings → Diagnostics → `Scroll debug` (Inspect / Reset / Copy) |

- **No Data or Sync Schema Changes**: All edits are UI, pure helpers, diagnostics, tests, and documentation only.

---

## Navigation Cleanup: Bottom Bar, Anchored View Dropdown & Side Panel 2×2 (2026-12-21)

### Decisions
- **Bottom Bar (`src/components/Sidebar.tsx`, `src/utils/bottomTabNav.tsx`)**:
  - Exactly 5 icon-only buttons (`>= 48px`, `aria-label`, `title`, long-press tooltip, GPU sliding pill) in order: **Dashboard** (`LayoutDashboard`), **Library** (`Library`), **Shelves** (`Rows3`), **Hubs** (`Users`), **Cards** (`GraduationCap`), plus the detached **Add Book FAB** (`Plus`).
  - `Shelves` opens the existing `BookshelvesView` (`viewMode === 'shelves'`). `Hubs` opens the existing `AuthorSeriesHubsView` (`viewMode === 'hubs'`). Zero component/logic rewrite.
  - `Curated` and `Genre` removed from the bottom bar. When viewing `Curated`, `Genre`, `Quotes`, or `Bin`, `getActiveBottomTabIndex` returns `-1` and the sliding pill fades out (`opacity: 0`).
- **Library Tap = All Books (`src/App.tsx`, `resolveLibraryTapAction`)**:
  - Tapping **Library** always resets status to `'all'` and clears `searchQuery`, `personalRatingFilter`, `goodreadsRatingFilter`, `yearFilter`, and `genreFilter` while preserving `sortBy` and the chosen Library display mode (`Poster`/`List`).
  - If already on Library (`grid`/`list`) with no filters active, scroll position is preserved; otherwise filters reset and the list scrolls to top. Replaces the prior "keep last status tab" rule.
- **Anchored View Dropdown (`src/components/ViewMenuSheet.tsx`, `src/App.tsx`, `src/index.css`)**:
  - Trigger on the right end of the status tab row shows **icon + chevron only** (no text label) and renders **ONLY** on the Library page (`viewMode === 'grid' || viewMode === 'list'`). Hidden on Dashboard, Shelves, Hubs, Cards, Genre, and Curated.
  - Replaced the dimmed bottom sheet and the `sm+` 4-mode layout switcher with a single compact right-aligned portal dropdown (`152px` wide, no dim overlay) containing **only 2 options**: **Poster** (`LayoutGrid`) and **List** (`List`) with a check on the active mode.
  - Flips upward when space below is tight (`transform-origin: bottom right` vs `top right`), closes on selection, outside tap, browser back (`popstate`), and `Escape`. Animates `opacity` + `transform: scale(...)` over `120ms ease-out` (disabled under `prefers-reduced-motion: reduce` and `[data-perf="lite"]`).
- **Side Panel 2×2 Quick Actions (`src/components/Sidebar.tsx`)**:
  - Replaced **"+ Add Book"** with **"Genre"** (`Shapes` icon, opens Genre page). Quotes, Vocab, and Goal stay.
  - The floating **Add Book FAB** stays mounted outside `<Drawer>` across every main page including Dashboard, Library, Shelves, Hubs, Cards, Genre, Curated, Quotes, and Bin.
- **Distinct Icon Map (`lucide-react`)**:
  - Dashboard: `LayoutDashboard` · Library: `Library` · Shelves: `Rows3` · Hubs: `Users` · Cards: `GraduationCap` · Genre: `Shapes` · Poster view: `LayoutGrid` · List view: `List` · Curated Lists: `BookMarked` · Add Book FAB: `Plus`. No navigation items share similar icons.
- **Migrations (Zero Settings Reset)**:
  - `migrateLegacyBottomTabId`: `'curated'` → Curated page, `'genre'`/`'genres'` → Genre page, `'all'` → Library, `'reading'` → Library filtered to `'reading'`.
  - `migrateLegacyLibraryViewMode`: `'shelves'` → Shelves page (Library display mode falls back to Poster `'grid'`), `'hubs'` → Hubs page (Library display mode falls back to Poster `'grid'`). `"Open on Dashboard"` setting unchanged.

### Reachability Audit (Every Moved Function Reachable Once)
| Function | Where Reachable Now |
| --- | --- |
| **Dashboard** | Bottom bar slot 0 (`LayoutDashboard`) + `"Open on Dashboard"` setting |
| **Library (All Books)** | Bottom bar slot 1 (`Library`) — resets filters & scrolls top unless already unfiltered |
| **Shelves** | Bottom bar slot 2 (`Rows3`) |
| **Hubs** | Bottom bar slot 3 (`Users`) |
| **Cards (Vocab)** | Bottom bar slot 4 (`GraduationCap`) & side panel 2×2 `Vocab` |
| **Curated** | Side panel `Curated Lists >` header & `See all N` row |
| **Genre** | Side panel 2×2 `Genre` button (`Shapes`) |
| **Add Book** | Floating circular **Add Book FAB** on every main page (including Dashboard) |
| **View modes (Poster / List)** | Library-only compact icon + chevron dropdown (status tab row, right end) |

- **No Data or Sync Schema Changes**: All updates are strictly navigation/UI, pure helpers, tests, and docs.

---

## Dashboard as Default Start Page (2026-12-22)

### Decisions
- **Single-Pass Startup Resolution (`src/utils/dashboardSettings.ts`, `src/App.tsx`)**:
  - Added `startPage: 'dashboard' | 'library'` (default `'dashboard'`) and pure `resolveStartPage` / `resolveStartupTarget` helpers.
  - Resolved **once** inside `useState(() => ...)` before the first render — zero Library first-render flash, zero redirect `useEffect`. `hasVisitedDashboardRef` starts `true` and `hasVisitedLibraryRef` starts `false` when launching on Dashboard.
  - Legacy migration keeps every other setting (`cardOrder`, `hiddenCards`) intact: old `openOnDashboard: false` → `'library'`; `openOnDashboard: true`, unset, or invalid values → `'dashboard'`. `openOnDashboard` stays mirrored for backward compatibility.
- **Earliest Preload & Same-Size Skeleton (`src/main.tsx`, `src/components/TabPageSkeleton.tsx`)**:
  - `main.tsx` calls `void preloadDashboardView()` immediately before `createRoot(...)` when `startPage === 'dashboard'`, overlapping chunk fetch with IndexedDB startup.
  - Added a dedicated `dashboard` skeleton variant in `TabPageSkeleton` matching `DashboardView`'s `max-w-3xl mx-auto space-y-3 pb-6` layout, header, and card stack sizes (no `backdrop-filter`, no bounce animation).
- **Settings UI (`src/components/SettingsModal.tsx`, `src/components/DashboardCustomizeSheet.tsx`)**:
  - Replaced `"Open on Dashboard"` toggle with a `"Start page"` radio selector (`Dashboard` | `Library`, default `Dashboard`, `min-h-[44px]` targets). Resetting card layout preserves `startPage`.
- **Android Back Button & Root Back Arrow (`src/utils/bottomTabNav.tsx`, `src/App.tsx`)**:
  - Added pure `resolveRootViewMode` and `resolveBackNavigationAction`. `canGoBackTopbar` checks `viewMode !== rootViewMode` so the root Dashboard shows **no back arrow**.
  - On native Android, back exits when on the Start page root with no open drawer/modal/history/filters; from any other bottom-bar page or overlay page it returns to Start page first, then exits on the next press.
- **Deep Links / Share Intents / Opened Files**:
  - `resolveStartupTarget` detects explicit flags and query/hash intents (`?share=`, `?book=`, `?view=`, `?openFile=`, `#/book/`, etc.) and flags `overrideApplied: true` so they ignore Start page.
- **Empty Library on Dashboard (`src/components/DashboardView.tsx`)**:
  - When `books.length === 0`, Dashboard displays real zero counts (`0 reading · 0 finished · 0d streak`, no fake numbers) and a clear `"Add book"` CTA wired to `handleOpenAddManual`.
- **No Data or Sync Schema Changes**: Strictly local settings (`pustak_dashboard_settings_v1`), navigation/UI, skeleton, tests, and docs.

---

## Diagnostics Log Fixes (2026-12-22)

### Root Causes & Fixes
1. **`UI_RENDER_CRASH` ("Maximum update depth exceeded") on Hubs (`tab:library:hubs`)**:
   - **Root cause**: `VirtualizedCollection` passed `ref={virtualizer.measureElement}` straight into JSX. Inside `@tanstack/react-virtual`, `measureElement` invokes `onChange` → `dispatchReducerAction` **synchronously during React's commit phase**; combined with unrounded heights and zero-height hidden containers on Hubs (>60 authors), this triggered an infinite re-render loop and a 486 ms long task.
   - **Fix**: Replaced direct `ref={virtualizer.measureElement}` in `src/components/VirtualizedCollection.tsx` with rAF-batched `pendingMeasureNodesRef` + `rowMeasureRef`, set `useFlushSync: false`, rounded heights and skipped detached/zero-height nodes (`rect.height <= 0`), guarded `updateMeasurements` (`clientWidth <= 0`), and only re-measured when `cols` changes. Memoized `getHubKey`, `renderAuthorHub`, and `renderSeriesHub` in `src/components/AuthorSeriesHubsView.tsx`. Added a loop-safe `"Try again"` button with `retryKey` remounting (`MAX_RAPID_RETRIES = 2` within 5 s) in `src/components/ErrorBoundary.tsx`.
2. **Double `TAB_SWITCH` Navigation Events**:
   - **Root cause**: Both `App.tsx` (`navigateToLibraryViewSync`) and `WorkspaceViewport`'s `useEffect` simultaneously logged `TAB_SWITCH` for the same tap (e.g. `vocab -> dashboard` and `vocab -> library`).
   - **Fix**: Added `suppressSwitchLog` to `WorkspaceViewport` in `src/utils/bottomTabNav.tsx`, passed it from `App.tsx`, and routed overlay openers (`handleOpenVocab`, `handleOpenQuotesHub`, `handleOpenNotesHub`, `handleOpenCurated`, `handleOpenGenres`, `handleOpenBin`) through a single `logOverlaySwitch` helper so one tap emits exactly one `TAB_SWITCH`.
3. **Stale `activeScreen` Labels & `APP_START` Screen**:
   - **Root cause**: `App.tsx` formatted active screen unconditionally as `` `${activePage}:${viewMode}` `` (producing `"vocab:hubs"`), and `diagnosticsCapture.ts` defaulted `activeScreenName` to `'library:shelves'` before `App` mounted.
   - **Fix**: Exported `formatActiveScreenName(activePage, viewMode)` in `src/utils/bottomTabNav.tsx` (omitting `viewMode` on overlay pages), defaulted `activeScreenName` to `'library:dashboard'`, added optional `activeScreen` parameter to `recordAppStartup`, and updated `src/main.tsx` to resolve `initialStartupTarget` and call `setActiveScreenName(initialActiveScreen)` before `recordAppStartup`.
4. **Dashboard Long Tasks & Idle Isolation**:
   - **Root cause**: `buildDashboardSnapshot` recomputed all selectors on every invocation without reference caching, `DashboardView` received inline callback props and wasn't memoized, and `ClockCard` rebuilt `weekDays` on every 1-second tick.
   - **Fix**: Added a bounded `WeakMap` reference cache to `buildDashboardSnapshot` in `src/utils/dashboardSelectors.ts` (keyed by `books` ref, `activityMap` ref, `todayKey`, goal fields, and salts). Wrapped `DashboardView` and `ClockCard` in `React.memo`, stabilized `DashboardView` callbacks in `src/App.tsx` (`handleOpenGoalModal`, `handleOpenInsightsModal`, `handleSeeAllCompleted`), and cached `ClockCard`'s `weekDays` array per local calendar day.
5. **Dev-only `"WebSocket closed without opened"` Rejection**:
   - **Confirmation**: Repo-wide grep for `WebSocket|ws://|wss://` (excluding `node_modules`, `dist`, `.git`, `notionLibrary.json`) returned **0 matches** — zero app code opens a WebSocket.
   - **Fix**: Ignored `/WebSocket closed without opened/i` inside `handleWindowError` and `handleUnhandledRejection` in `src/utils/diagnosticsCapture.ts` while continuing to log real errors.

### Verification
- Reproducing test suite `src/utils/diagnosticsFixes.test.tsx` (834 & 5,000 books on Hubs, <50 ms Dashboard snapshot for 834 books, exact cached reference for 2,000 books, single `TAB_SWITCH`, `activeScreen`/`APP_START`, `ClockCard`/`DashboardView` memoization, WebSocket filter).
- No data or sync schema changes; no features removed; animations remain transform/opacity only with zero `backdrop-filter` on lists.

---

## Calendar Card & Year in Books Analytics (2026-12-23)

### Notes on Reference & Data Store
- `https://github.com/Jaizm6/JivanOS` was not publicly indexed/readable, so implementation followed the explicit spec cleanly.
- The daily `reading_activity` store in IndexedDB v2 **already exists** (`src/utils/readingActivity.ts`, keyed by local `YYYY-MM-DD`). When empty, `getEffectiveActivityMap` falls back to pure `buildBackfillActivityEntries(books)` derived from `progressLog`, `startDate`, and `finishDate`, explicitly labeled `"estimated"`.

### Decisions
- **Task A — Dashboard Calendar Card (`src/components/CalendarCard.tsx`, `src/components/DayDetailInline.tsx`)**:
  - Kept the existing card ID `'your_week'` so saved Dashboard layouts stay intact.
  - Header shows `"Dec 2026"` (3-letter month + year), prev/next chevrons, `"Today"` button when away from current period, and compact `Week | Month` toggle (default `Week`).
  - Added `"Week starts on"` (`Monday` default / `Sunday`) to Settings (`src/components/SettingsModal.tsx`) stored strictly in `localStorage` (`pustak_dashboard_settings_v1`); preserved across Dashboard layout reset.
  - Week mode: 7 columns, 3-letter weekday, date number, today in filled circle, future dimmed, up to 2 mini covers + page count, dim dot for empty past days, transform-only horizontal swipe navigation, and summary line (total pages, `activeDays/7`, finished this week, delta vs last week).
  - Month mode: 7-column grid (max 6 rows), intensity tint by pages, finished-book marker dot, today ring, chevron & swipe navigation.
  - Day tap opens `DayDetailInline` **inline** below the calendar (never a bottom sheet) showing books updated with pages delta / progress range, Started/Finished labels, quotes/highlights/notes created that day, or `"Nothing logged"`.
- **Task B — Year Card & Lazy-Loaded "Year in Books" (`src/components/YearCard.tsx`, `src/components/YearInBooksModal.tsx`, `src/components/YearHeatmapGrid.tsx`)**:
  - Added `'year_analytics'` at the **end** of `DEFAULT_DASHBOARD_CARD_ORDER`, visible by default; existing saved `cardOrder` and `hiddenCards` are never reset or reordered.
  - 12-month block heatmap (`grid-cols-3 sm:grid-cols-4`): each block is a mini calendar (week columns, 7 rows) with 3-letter label top-left, books/pages count top-right, current-month outline, `Less ... More` legend, and inline day detail on tap.
  - Full-screen `YearInBooksModal` is lazy-loaded (`preloadYearInBooksModal`), linked from `YearCard`, the `Streak & Activity` card, and `ReadingInsightsModal`. Shows totals, 12-month heatmap, `Books | Pages` monthly bar chart (`scaleY`), and a virtualized Year Log (`@tanstack/react-virtual`, `useFlushSync: false`) with current month expanded and older months collapsed.
  - Finished books without a valid `finishDate` are excluded from monthly counts and grouped under `"Undated"` at the end with `"N finished books have no date"`.
  - Upgraded the 26-week `Streak & Activity` heatmap with locale-aware 3-letter month labels at each month's first column plus subtle gaps and alternating month tint.
- **Task C — Performance & Safety**:
  - Pure DST-safe local `YYYY-MM-DD` selectors in `src/utils/calendarSelectors.ts` (zero 24h ms math) with bounded `WeakMap` reference caching.
  - Zero data or sync schema changes; animations use `transform`/`opacity` only; zero `backdrop-filter` or `transition-all`.

---

## Calendar Card Restyle & Google Drive Sign-in Help (2026-12-24)

### Task A — Habit-Tracker Calendar Card Restyle (`src/index.css`, `src/utils/calendarSelectors.ts`, `src/components/CalendarCard.tsx`)
- Kept card ID `'your_week'`, saved layouts, `Week | Month` toggle, `DayDetailInline`, and all pure selectors intact.
- Added a clickable month/year dropdown picker (`data-calendar-month-picker`) in the header alongside prev/next chevrons, `Today`, and compact `Week | Month` toggle.
- Extended `CalendarWeekDay` with a single-pass week scan yielding 4 boolean dot flags: `hasPagesRead`, `hasFinished`, `hasQuoteOrNote`, and `hasStarted`.
- Defined `--cal-card-bg`, `--cal-card-border`, `--cal-selected-bg`, `--cal-selected-fg`, `--cal-today-ring`, `--cal-muted-fg`, `--cal-dot-pages`, `--cal-dot-finished`, `--cal-dot-note`, and `--cal-dot-started` across **all 7 themes** (`dark`, `amoled`, `parchment`, `sage`, `espresso`, `light`, `white`). Zero hardcoded hex colors remain in `CalendarCard.tsx`.
  - Selected badge white text (`#FFFFFF`) achieves **5.71:1–7.90:1** contrast on every theme's deep primary-700 `--cal-selected-bg` (AA ≥ 4.5:1).
  - All 4 dot colors achieve **5.06:1–10.34:1** contrast on every theme's `--cal-card-bg` (≥ 3:1). Selected cards place dots inside a compact `--cal-card-bg` pill tray to preserve identical contrast.
- Material 3 Expressive 8-petal flower badge uses **ONE shared SVG mask path** (`.cal-flower-badge` in `src/index.css`, zero filters/blur). Selection pop animates `transform` only (`scale` + `rotate`, `150ms`). Under `[data-perf="lite"]` and `@media (prefers-reduced-motion: reduce)`, badges fall back to rounded squares (`border-radius: 10px`) with no animation.
- Month grid shows flower badges **only** for today, the selected day, and days with a finished book (`finishedCount > 0`); `YearHeatmapGrid.tsx` and Dashboard Streak heatmap remain rounded squares with no flowers.
- Week strip swipe gesture is strictly isolated (`data-calendar-swipe-strip`, `touch-action: pan-y`, horizontal angle lock `Math.abs(dx) > Math.abs(dy) * 1.3`, `stopPropagation` on touch/pointer handlers) so swipes never open the side drawer or move the Dashboard card row.

### Task B — Google Drive Sign-in Diagnosis & "Sign-in help" (`src/lib/googleOAuth.ts`, `src/components/SyncBackupPanel.tsx`, `src/components/AuthModal.tsx`)
- **No sync logic or schema changes.** Scope remains strictly `https://www.googleapis.com/auth/drive.appdata` only; zero client secrets exist in `src/` or `.env.example`.
- **Env var names**: `VITE_GOOGLE_WEB_CLIENT_ID` (fallback public web client ID) and `VITE_GOOGLE_ANDROID_CLIENT_ID` (fallback public Android client ID).
- **Web flow & origins**: Google Identity Services (GIS) OAuth2 Token Client popup (`initTokenClient` / `requestAccessToken`). Origins to authorize in Google Cloud Web client:
  - `https://ais-dev-wr7q4lx53rbbziodyxff6b-1027081880380.asia-southeast1.run.app`
  - `https://ais-pre-wr7q4lx53rbbziodyxff6b-1027081880380.asia-southeast1.run.app`
  - `http://localhost:3000` (local dev)
  - Note: `https://localhost` is the Capacitor Android WebView origin (`androidScheme: "https"`), but native Android does NOT use Web GIS popup/redirect.
- **Native Android path**: `@capgo/capacitor-social-login@6.0.1` (`SocialLogin.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' } })`). Requires an Android OAuth client in the same Google Cloud project for package `com.jaiz.pustakhub` with the signing keystore SHA-1. Confirmed both `signInWithGoogleOAuth()` and `silentRefreshGoogleToken()` branch on `isNativeCapacitorAndroid()` and never open a WebView popup/redirect.
- **UI & Error Mapping**: Added exported `getCurrentOrigin()` and `mapGoogleAuthError()` (maps `invalid_client`, `origin_mismatch`, `access_denied`, `popup_closed`, never echoes tokens/secrets) and a collapsible **"Sign-in help"** panel under Google Drive in `SyncBackupPanel.tsx` showing current origin + Copy button, active public client ID, and the 3 plain setup steps.
