# UI & Motion Audit

Audit date: 2026-12-18

## Rules Enforced
- **Data safety**: Zero deletes or overwrites of user data; no storage, sync, or Undo/snapshot logic modified.
- **Feature parity**: Zero features, tabs, buttons, or routes removed; every action remains reachable exactly as before.
- **Compositor-only motion**: Animations and transitions target only `transform` and `opacity`. No `transition-all` remains in components; progress and chart fills animate via GPU `scaleX`/`scaleY` transforms using `toProgressScale()`.
- **No `backdrop-filter` on lists**: Removed all `backdrop-blur-*` utilities from scrollable page headers, sticky list bars, filter panels, and scrollable modal backdrops to prevent GPU blur readback jank on mobile/Android WebView.

## Changes Applied

### 1. Removed `backdrop-blur` from Lists & Scrollable Surfaces
- `src/components/VocabPage.tsx`: sticky list header changed from `bg-[var(--surface)]/92 backdrop-blur-md` to solid `bg-[var(--surface)]`.
- `src/components/BinPage.tsx`: sticky list header changed from `bg-[var(--surface)]/92 backdrop-blur-md` to solid `bg-[var(--surface)]`.
- `src/components/GenresPage.tsx`: sticky list header changed from `bg-[var(--surface)]/92 backdrop-blur-md` to solid `bg-[var(--surface)]`.
- `src/components/QuotesHubPage.tsx`: list header changed from `bg-[var(--surface)]/92 backdrop-blur-md` to solid `bg-[var(--surface)]`.
- `src/components/SettingsModal.tsx`: sticky settings list header changed from `bg-[var(--surface)]/95 backdrop-blur-md` to solid `bg-[var(--surface)]`.
- `src/components/FilterPanel.tsx`: collapsible filter strip above library list changed from `bg-[var(--surface2)]/90 backdrop-blur-sm` to solid `bg-[var(--surface2)]`.
- `src/components/BookDetailModal.tsx`: scrollable (`overflow-y-auto`) overlay changed from `bg-black/80 backdrop-blur-sm` to solid `bg-black/85`.

### 2. Replaced `transition-all` & Layout Progress Animations
- Added `src/utils/uiAudit.ts` exporting `toProgressScale()` plus pure static audit helpers (`extractKeyframeProperties`, `findDisallowedKeyframeProps`, `findBackdropFilterClasses`, `findTransitionAllClasses`).
- Converted progress bars from `width` + `transition-all` to `w-full origin-left transition-transform` with `style={{ transform: scaleX(...) }}`:
  - `src/components/ImportPreviewPanel.tsx`
  - `src/components/BookPreviewModal.tsx`
  - `src/components/VocabPage.tsx`
  - `src/components/AuthorSeriesHubsView.tsx` (Author & Series hub cards)
  - `src/components/ReadingGoalsModal.tsx` (Books & Pages goal bars)
  - `src/components/BookDetailModal.tsx`
- Converted weekly bar chart fills in `src/components/ReadingInsightsModal.tsx` from `height` + `transition-all` to `h-full origin-bottom transition-[transform,opacity]` with `style={{ transform: scaleY(...) }}`.
- Removed `transition-all duration-500` on the stacked status distribution slices in `src/components/SettingsModal.tsx`.
- Replaced remaining `transition-all` declarations with `transition-[transform,opacity]` or `transition-transform`:
  - `src/components/QuoteCardModal.tsx`
  - `src/components/SettingsModal.tsx` (theme preview card, logo picker, font picker)
  - `src/components/BookDetailModal.tsx` (tabs, AI action chips)
  - `src/components/AddBookModal.tsx` (drag-and-drop zone)
  - `src/components/ReadingInsightsModal.tsx` (tab switcher)

### 3. Already Compliant (Verified, No Change Needed)
- All `@keyframes` in `src/index.css` (`m3SheetUp`, `m3ListItemEnter`, `stitchPanelEnter`) animate only `transform` and `opacity`, with `prefers-reduced-motion` overrides and `[data-tab-hidden="true"]` pause rules.
- `CuratedPage.tsx`, `DiagnosticsPanel.tsx`, `BookCardList.tsx`, `BookCardGrid.tsx`, and `Topbar.tsx` already avoid `backdrop-filter` on scrollable content.
- Static non-scrolling modal scrims (`AddBookModal`, `AuthModal`, `BackupRulesModal`, `BookPreviewModal`, `IsbnScannerModal`, `ProviderConnectModal`, `QuoteCardModal`, `ReadingGoalsModal`, `ReadingInsightsModal`, `SyncBackupPanel`, `SyncRulesModal`, `UpdateProgressSheet`) are retained for visual depth and remain disabled automatically under `[data-perf="lite"]`.

## Regression Tests
- Added `src/utils/uiAudit.test.ts` validating `toProgressScale()`, keyframe extraction, and asserting zero disallowed `@keyframes` properties, zero `backdrop-filter`/`backdrop-blur` on 12 list/scrollable components, and zero `transition-all` across all 10 audited components.

---

## Side Panel Jump Root Cause & Unified Motion System

Audit date: 2026-12-18

### Root Causes Found
1. **Overshoot spring on an edge-anchored panel** (`src/index.css`): `[data-drawer-sidebar="true"][data-open="true"]` used `var(--ease-spring-overshoot)` (`cubic-bezier(0.34, 1.56, 0.64, 1)`), pushing the left-anchored panel past `translate3d(0,0,0)` (~10% overshoot) so it visibly detached/jumped off the viewport edge when opened with the menu button.
2. **Two conflicting animation paths**: Button open relied on CSS attribute transitions (`data-open="true"`), while edge swipe ran a separate imperative DOM path (`src/hooks/useDrawerSwipe.ts`) with inline `cubic-bezier(0.05, 0.7, 0.1, 1)` and a `setTimeout` cleanup that conflicted with React state and snapped on interruption.
3. **Frame-0 property snaps**: Opening via the menu button toggled `box-shadow: none -> 2px 0 20px rgba(...)` and `will-change: auto -> transform` on the exact frame the transition began.
4. **Input & accessibility gaps**: Swipe used raw touch/mouse listeners instead of Pointer Events + `setPointerCapture`; background content lacked `inert`; body scroll was not locked; focus was not moved into the drawer or restored on close; Android hardware back button did not close the drawer.

### Unified Architecture Implemented
- **`src/utils/motion.ts`**: Shared zero-dependency duration/easing tokens (`panelOpen: 260ms`, `panelClose: 230ms`, `reducedFade: 120ms`, `floatingSpring` reserved strictly for floating buttons/chips/cards) plus analytic critically damped spring sampling (`zeta = 1`) strictly clamped to `[0, 1]` and travel bounds so no overshoot can occur.
- **`src/utils/drawerStateMachine.ts`**: Pure state machine (`closed | dragging | opening | open | closing`) shared by menu button, `Ctrl/Cmd+B`, Escape, Android back button, and edge swipes. Release resolves by velocity (`> 0.5 px/ms`) or distance (`> 40%`). Interrupting mid-flight continues smoothly from the exact live computed progress.
- **`src/components/Drawer.tsx`**: Single unified side panel component using Pointer Capture (`setPointerCapture` / `releasePointerCapture`), 1:1 `translate3d(x, 0, 0)` tracking on a fixed-width panel, WAAPI spring settle (220–300 ms), opacity-only backdrop (zero blur), body scroll lock, `inert` background & closed panel, focus save/focus-in/restore, Escape, `Ctrl/Cmd+B`, Capacitor `@capacitor/app` Android `backButton`, and `prefers-reduced-motion` 120 ms opacity fade.
- **Cleanup**: Removed `src/hooks/useDrawerSwipe.ts` and the conflicting `[data-drawer-sidebar]` / `[data-drawer-backdrop]` CSS transitions/shadow-snaps from `src/index.css`; wrapped `Sidebar.tsx` directly in `<Drawer>`.

### Long-Task Diagnostics Check
- Existing `src/utils/diagnosticsCapture.ts` observes `longtask` (> 50 ms) via `PerformanceObserver` and logs `LONG_TASK` entries to Diagnostics.
- Confirmed in `src/utils/drawerMotion.test.ts` that 100 full open/close state transitions plus critically damped spring sampling and WAAPI keyframe builds execute in well under 50 ms total (sub-millisecond per open/close), keeping the main thread clear during drawer motion.
- Verified with `tsc --noEmit`, `vitest`, production build, lint, and `uiAudit.test.ts` invariants.

### Finger Swipe-to-Open Follow-Up Fix
- **Root causes**: (1) Left-edge sensor used `touch-pan-y`, allowing mobile browsers/Android WebView to claim touches and fire `pointercancel` before JS locked the horizontal drag; (2) `preventDefault()` on `pointermove` does not suppress native browser scrolling (only `touch-action: none` or non-passive `touchmove` does); (3) touches between `16px` and `28px` fell outside `edgeSensorRef` and tried to `setPointerCapture` on the offscreen `inert` panel element; (4) `applyStaticProgress` disabled `edgeSensor.style.pointerEvents` mid-drag at `p >= 0.02`.
- **Fix**: Switched edge sensor to `touch-none` (`top-14 bottom-0 w-5 sm:w-4 z-[25]`, below bottom dock `z-30`), widened edge hit zone to `44px` with `6px` axis lock and forgiving diagonal thumb slope, handled touch gestures via `touchstart`/`touchmove` (non-passive `preventDefault` on horizontal lock) while keeping Pointer Events + `setPointerCapture` strictly for mouse/pen on active non-`inert` elements, and kept edge sensor active throughout `dragging`.

---

## Compact UI, Density, Contrast & Wide-Screen Audit

Audit date: 2026-12-19

### Per-Screen Changes (One Line Each)
- **Design Tokens & Boot (`src/design/tokens.ts`, `src/index.css`, `index.html`)**: Unified spacing (`2/4/6/8/12/16/20/24`), radii, type scale (`11/12/13/14/16/20/24`), `1280px` max width, `44px` min hit area, Compact (default, ~20–25% tighter) / Comfortable density CSS variables, and safe-area helpers.
- **Topbar (`src/components/Topbar.tsx`)**: Slimmed header height to `--header-h` (`48px` compact), added notch/cutout safe-area padding, kept `44×44` targets, hid duplicate mobile view cycle (`md+` only) for `360px` fit, and hid menu toggle at `>= 1024px` (`lg:hidden`) for the pinned rail.
- **Status Tabs & View Row (`src/App.tsx`)**: Merged stacked status tabs and view switcher onto ONE horizontal row with `44px` hit areas, compact cycle button on `< sm`, and compact 4-mode switcher on `sm+`.
- **StatsBar & Library Banners (`src/components/StatsBar.tsx`, `src/App.tsx`)**: Applied density section gaps, capped card padding `<= 16px`, and replaced raw Tailwind greens/ambers with theme contrast tokens.
- **FilterPanel (`src/components/FilterPanel.tsx`)**: Tightened inner padding with density tokens and added safe-area left inset.
- **Poster Grid (`src/components/BookCardGrid.tsx`, `src/components/VirtualizedCollection.tsx`)**: Added density-aware gaps/row estimates (`8/12` compact vs `12/16` comfortable), `11px` floor font size, theme-token status chips, and GPU `scaleX` progress bar to fit more books per screen.
- **Compact List Row (`src/components/BookCardList.tsx`)**: Rebuilt as a tight single-row layout (cover thumb, 1-line title, author, status chip, slim `scaleX` progress bar, `%`) with `min-h-[44px]` and `44×44` progress action target.
- **Sidebar, Bottom Dock & Pinned Rail (`src/components/Drawer.tsx`, `src/components/Sidebar.tsx`)**: Added static pinned rail mode (`w-[272px]`) at `>= 1024px` with zero drawer overlay/animation, offset floating bottom dock over main area, safe-area padding, and `44px` dock tab hit targets.
- **Book Detail Two-Pane (`src/components/BookDetailPage.tsx`, `src/App.tsx`)**: Added `embedded` right-hand pane mode at `>= 1100px` (`400px`/`440px`), safe-area sticky header (`--header-h`), and `44×44` header buttons; narrower screens keep fullscreen overlay.
- **Settings → Appearance (`src/components/SettingsModal.tsx`)**: Added Density selector (`Compact` default / `Comfortable`) with `44px` option hit areas and live `data-density` + `localStorage` persistence.
- **Theme Contrast (`src/index.css`, `src/design/tokens.ts`)**: Verified and fixed one unified text-colour set per core theme (`dark`, `amoled`, `light`, `white`) so every foreground/surface pair meets WCAG AA (`>= 4.5:1`).
- **Wide-Screen Content Framing (`src/App.tsx`)**: Constrained main scrollable library content to `max-w-[1280px] mx-auto` with notch/gesture-bar safe-area padding in portrait and landscape.

### Regression Tests
- Added `src/design/tokens.test.ts` validating spacing/type scales, Compact vs Comfortable density reduction (~20–25%), `data-density` switching/persistence, `44×44` touch targets in both densities, WCAG AA (`>= 4.5:1`) contrast across `dark`/`amoled`/`light`/`white`, `viewport-fit=cover` & safe-area insets, `360px` no-overflow layout, and wide-screen pinned-rail / two-pane invariants.
