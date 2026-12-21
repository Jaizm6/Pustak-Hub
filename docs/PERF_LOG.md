# Pustak Hub — Performance Log & Budgets

## Stack (Phase 0)
- **Frontend**: React 19.0.1, TypeScript 7.0.2, Tailwind CSS 4.3.3 (`@tailwindcss/vite`), `@tanstack/react-virtual` 3.15.3, `lucide-react` 0.546.0, `motion` 12.23.24
- **Bundler**: Vite 8.4.2 (Rolldown) with `scripts/checkBundleSize.mjs`
- **Native shell**: Capacitor 6 (Android)
- **Backend**: Express 4.21.2 (`server.ts`), Helmet, express-rate-limit
- **Storage**: IndexedDB (`pustak_library_db_v1` v2, one record per entity) + `folio_books_storage_v1` (`book_assets` LRU-200) + `localStorage` fallback & pre-change safety snapshots
- **Off-thread**: `src/workers/jsonCodec.worker.ts` (JSON stringify/parse worker with threshold fallback)
- **Testing**: Vitest 5.1.2 + `fake-indexeddb` 6.2.9

## Synthetic Stress Dataset
- **5,000 books** (incl. 1 very large book: 250 KB notes + 200 quotes) + **25 shelves**

## BEFORE Measurements (Phase 0 Baseline)
| Metric | BEFORE | Notes |
|---|---|---|
| Main entry chunk (`index-*.js`) | **345.64 KiB** (353.93 kB, gzip 93.93 kB) | Passed 450 kB cap, near 350 kB target |
| Cold-start `modulepreload` `vendor-zod` | **83.69 kB** (gzip 23.87 kB) | Eagerly preloaded via `updateChecker.ts` even on web |
| Cold-start `modulepreload` `googleBooks` | **7.94 kB** (gzip 3.17 kB) | Eagerly preloaded via `coverMaintenance.ts` (`isManualCover`) |
| Cold start `initializeLibraryStorage()` (5,000 books) | **116.3 ms** | Eagerly `JSON.stringify`s all 5,000 books in `hydratePersistedMap` |
| Startup duplicate IDB read | **YES** | `runLightStartupHealthCheck()` re-read all books & shelves from IDB |
| Title sort (5,000 books, `compareAlphaStrings`) | **263.9 ms** | ~60k normalizations + uncached `localeCompare` calls |
| Save 1 book change (`saveBooks` + flush) | **53.1 ms** (1st) / **34.1 ms** (2nd) | `computeRecordDiff` stringified all 5,000 books every save |
| Search exact (cold, 5,000 books) | **47.3 ms** | Builds WeakMap search blob on first pass |
| Search exact (warm, 5,000 books) | **9.6 ms** | WeakMap hit |
| Search fuzzy typo (5,000 books) | **14.8 ms** | Bounded Levenshtein |
| Single book open/find (5,000 books) | **0.199 ms** | Linear scan |
| Counts (`computeLibraryCounts`, 5,000 books) | **7.5 ms** | Single shared pass |
| Alpha index (`buildAlphaIndex`, 5,000 books) | **5.7 ms** | Single pass |
| Dashboard snapshot (`buildDashboardSnapshot`, 5,000 books) | **46.2 ms** | Uses `localeCompare` on IDs & dates |
| Register redaction terms (5,000 books) | **9.3 ms** | Re-runs on every `books` state change |
| Redact 20 log lines (1,200 registered terms) | **19.3 ms** | Lowercases text & term inside inner loop |
| `dedupeBooksById` (5,000 books) | **3.7 ms** | Map + timestamp parse |

## Top 10 Bottlenecks Ranked by Impact
1. **Title/Author sort (`alphaIndex.ts`) — 263.9 ms**: Uncached `localeCompare` + repeated normalization in sort comparator.
2. **Single-record save (`storage.ts`) — 53.1 ms**: `computeRecordDiff` calls `JSON.stringify` on all 5,000 records instead of reference-equality short-circuiting.
3. **Cold-start eager `vendor-zod` preload — 83.69 kB (23.87 kB gzip)**: Pulled into `index.html` by `updateChecker.ts` on web where update checks never run.
4. **Cold-start eager `JSON.stringify` in `hydratePersistedMap` (`storage.ts`) — 116.3 ms**: Blocks startup even before any edit happens.
5. **IndexedDB open/close thrashing (`libraryDb.ts`)**: Opens and immediately closes a fresh DB handle per operation.
6. **Duplicate full IndexedDB read on startup (`diagnosticsHealth.ts`)**: Re-reads all books & shelves after `initializeLibraryStorage()`.
7. **Cold-start eager `googleBooks.ts` preload — 7.94 kB**: Pulled in solely by importing `isManualCover` from `coverMaintenance.ts`.
8. **Redaction inner loop (`diagnosticsRedaction.ts`) — 19.3 ms / 20 logs**: Repeats `.toLowerCase()` inside loop + `App.tsx` re-registers 10k terms on every edit.
9. **Dashboard selectors (`dashboardSelectors.ts`) — 46.2 ms**: `localeCompare` sorting inside `selectDiscoverUnread` / date sorting & full scans.
10. **Dead code & Diagnostics churn**: Unused `StatsBar.tsx`, `handleStatsFilterChange`, `absDx`/`absDy`, and unthrottled `refreshSummary()` on every log event in `DiagnosticsPanel.tsx`.

## Permanent Performance Budgets (Phase 8)
- Main entry chunk (`dist/assets/index-*.js`): **<= 360 kB** (hard build failure via `scripts/checkBundleSize.mjs`)
- Cold-start `index.html` modulepreloads: **0** forbidden heavy modules (`vendor-zod`, `googleBooks`, `IsbnScannerModal`, `MarkdownPreview`, `notionLibrary`, `ExchangeModal`, `DashboardView`, `dashboardSelectors`, `AddBookModal`, `BookDetailPage`, `SettingsModal`)
- Automated 5,000-book + 1 oversized book suite: `src/utils/perfBudgets.test.ts`
- Input / warm search latency (5,000 books): **< 16 ms** (measured 10.6 ms)
- Cold search / filter (5,000 books): **< 150 ms** (measured 48.8 ms)
- Single book open / lookup (5,000 books): **< 100 ms** (measured 0.168 ms)
- Title / Author sort (5,000 books): **< 50 ms** (measured 20.3 ms)
- Incremental save of 1 book change (5,000 books + 1 huge book): **< 20 ms** warm (measured 14.7 ms)
- Redact 20 log lines (1,200 registered terms): **< 10 ms** (measured 5.2 ms)

## BEFORE vs AFTER (5,000 books + 1 huge 250 KB/200-quote book)
| Metric | BEFORE | AFTER | Delta |
|---|---|---|---|
| Main entry chunk (`index-*.js`) | **345.64 KiB** | **299.23 KiB** | **-46.41 KiB (-13.4%)** |
| Cold-start `index.html` scripts | **16 scripts** | **13 scripts** | **-3 scripts** |
| Cold-start `vendor-zod` preload | **83.69 kB** | **0 kB (lazy)** | **-83.69 kB** |
| Cold-start `googleBooks` preload | **7.94 kB** | **0 kB (lazy)** | **-7.94 kB** |
| Cold start `initializeLibraryStorage()` | **116.3 ms** | **83.5 ms** | **-28.2%** |
| Startup duplicate full IDB read | **YES** | **NO (in-memory)** | **Eliminated** |
| Title sort (5,000 books) | **263.9 ms** | **20.3 ms** | **13.0× faster** |
| Save 1 book change (1st / 2nd) | **53.1 / 34.1 ms** | **22.2 / 14.7 ms** | **2.4× / 2.3× faster** |
| Redact 20 log lines (1,200 terms) | **19.3 ms** | **5.2 ms** | **3.7× faster** |
| Single book open/find | **0.199 ms** | **0.168 ms** | **-15.6%** |
| Search exact (cold / warm) | **47.3 / 9.6 ms** | **48.8 / 10.6 ms** | Within budget |
| Counts selector | **7.5 ms** | **7.7 ms** | Within budget |
| Alpha index build | **5.7 ms** | **5.6 ms** | Within budget |
| Dead code removed | `StatsBar.tsx`, `handleStatsFilterChange`, unused `absDx`/`absDy` | Removed | Cleaner |
| Diagnostics summary refresh | Every log event | Debounced 500 ms | No IDB churn |
