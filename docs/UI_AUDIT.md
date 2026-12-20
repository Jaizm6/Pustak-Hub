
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
