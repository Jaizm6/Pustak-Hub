# Progress Log

## HOTFIX N+10 — Clock Card Final Design (2026-12-21)

### Implemented
- Added `src/utils/clockCardSpec.ts` (single source of truth for colour tokens, `400 × 170` card constants, `160`-point superellipse squircle path `|x|^4 + |y|^4 = 72.5^4`, `60` equal arc-length ticks on `|x|^4 + |y|^4 = 66^4` pointing inward along the curve normal, `12` equal arc-length numerals on `|x|^4 + |y|^4 = 50^4`, hand polygons & angles, date formatter, and Monday-first week strip).
- Added `src/components/ClockCard.tsx` rendering the entire card as one proportional `<svg viewBox="0 0 400 170">` with locally bundled `@fontsource/roboto-condensed/700.css`, zero ghost/unlit segments, zero `min-height`, zero margins, and mounted it at the top of `src/components/DashboardView.tsx` using the page's standard `space-y-3` gap.
- Added `src/components/ClockCard.test.tsx` (written prior to component creation) covering golden time/date/AM-PM/seconds text, hand angles (`12:00:00`, `03:00:00`, `06:00:00`, `09:00:00`, `11:51:53`), card geometry, vertical symmetry (`20 px` top / `20 px` bottom), equal arc tick spacing (`<= 1%`), `>= 2 px` hand-to-tick clearance, digit/pill/date/week-strip positions, single RED today chip, zero ghost digits, and local font bundling.

### Repository Notes
- `docs/DEV_RULES.md` does not exist in this repository; reviewed diff against existing repo rules (`docs/UI_AUDIT.md`, no external CDNs, no data/sync schema changes, transform/opacity-only animations, no backdrop-filter on lists).
- No pre-existing N+8/N+9 clock card files existed in this repository, so there was no dead circle/squircle-fill/seconds-pill code to delete.

### Device-Only Unverified Items (Verify on Real Phone)
- Visual final rendered height and `400:170` proportional scaling at `360px` and `412px` widths (and below `340px` narrow screens).
- Vertical symmetry check (`20 px` top / `20 px` bottom) and horizontal divider crispness at `1x`/`2x`/`3x` DPR.
- Perceived visual evenness of all 60 equal-arc-length ticks around the 4 squircle corners.
- Locally bundled `Roboto Condensed Bold (700)` glyph rendering, `textLength="spacingAndGlyphs"` alignment on hours/minutes/seconds/date row on Android WebView and iOS Safari.

## HOTFIX N+9 — Clock Card Week Strip: Sunday-First, Sunday Red, Today Green (2026-12-21)

### Implemented
- Updated `src/utils/clockCardSpec.ts`: added `WEEK_START = 0` (Sunday) as a single exported constant, added `RED_TINT: '#FDE7EA'` once inside `CLOCK_COLORS` (kept `GREEN_TINT`/`GREEN_BORDER` for the AM/PM pill), rotated `CLOCK_WEEK.LETTERS` from `WEEK_START` (`['S','M','T','W','T','F','S']`), replaced `isWeekend` with `isSunday` in `WeekDayChip`, and updated `buildWeekStrip` so:
  - Today = `GREEN` solid chip + `WHITE` number + `GREEN` letter (wins even on Sunday).
  - Sunday (not today) = `RED_TINT` chip + `RED` number + `RED` letter.
  - Mon–Sat (including Saturday, not today) = `CHIP` fill + `NAVY` number + `SLATE` letter.
- Updated `src/components/ClockCard.tsx`: added `visibilitychange` (when `document.visibilityState === 'visible'`) and `window` `focus` listeners inside the clock `useEffect` so the week strip refreshes immediately upon returning from sleep/background, with full cleanup (`removeEventListener`, `clearTimeout`, `clearInterval`). All card geometry (`400 × 170`, positions, radii, fonts, y values) remains unchanged.
- Updated `src/components/ClockCard.test.tsx` (before implementation) with frozen-timer tests covering `WEEK_START = 0`, `RED_TINT`, Monday/Sunday/Saturday states, year boundary `2027-01-01` (`Dec 27..Jan 2`), leap day `2024-02-29`, non-leap `2026-02-28`, midnight rollover (`21→22` and Sat→Sun week shift), chip color invariants, unchanged geometry, and foreground listener cleanup.

### Repository Notes
- `docs/DEV_RULES.md` does not exist in this repository; diff was reviewed against existing repo rules (`docs/UI_AUDIT.md`, no data/sync schema changes, transform/opacity-only animations, no dead `isWeekend`/today-RED/weekend-GREEN-TINT week-strip rules).

### Device-Only Unverified Items (Verify on Real Phone)
- Real-phone visual check of Sunday (`RED_TINT`/`RED`), Today (`GREEN`/`WHITE`), and Mon–Sat (`CHIP`/`NAVY`) colours and contrast at `360px` and `412px` widths.
- Midnight rollover and wake-from-sleep (`visibilitychange`/`focus`) week-strip update on a real phone.

## Placement Update — Clock Card Moved to Left Panel (2026-12-22)
- Moved `<ClockCard />` from `src/components/DashboardView.tsx` to `src/components/Sidebar.tsx`, directly below the brand/logo header card (`live={isOpen || pinned}` so it ticks only while visible/pinned, with immediate `syncNow()` on activation).
- Updated `src/utils/taskAtoERegression.test.ts` to assert ClockCard sits before the 2×2 quick actions inside the left panel.


