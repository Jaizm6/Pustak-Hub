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
