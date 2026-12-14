# Changelog

All notable changes to **Pushtak-Hub** are documented in this file.

---

## [1.2.0] — 2026-12-14

### Android & CI Release Pipeline
- Added automated GitHub Actions release pipeline (`.github/workflows/android-apk.yml`) to run type-checking, Vitest unit tests, production Vite builds, Capacitor Android packaging, and signed APK releases (`latest-apk`).
- Added one-time RSA keystore generator workflow (`.github/workflows/create-keystore.yml`) and build guide (`README_BUILD.md`).
- Set proper package identity (`pushtak-hub`, `1.2.0`) and `capacitor.config.json` (`com.jaiz.pustakhub`) for reliable CI builds and clean versioned APK filenames (`Pushtak-Hub-v1.2.0.<build>.apk`).
- Added automatic commit-history changelogs, SHA-256 checksums, and build details to GitHub Releases.

### UI & Branding
- Redesigned the left navigation drawer and full-screen Settings hub using Material 3 Expressive grouped tonal cards, miniature theme workspace previews, Reading Now & Favorites flip decks, and quick status indicators.
- Updated the **Pushtak-Hub** inline SVG squircle app icon and custom book-stack **H** wordmark across all 6 brand color themes.
- Standardized library view switching order to **Shelves → Poster → List → Hubs**.

### Security, Sync & Storage
- Hardened backend proxy endpoints in `server.ts` with `helmet`, per-route `express-rate-limit`, strict input validation, and DNS-pinned HTTPS SSRF protection.
- Migrated large library data and binary book assets to IndexedDB with read-back verification and LWW conflict-safe sync merging.

---

## [1.1.0]

- Added global cross-book Quotes & Highlights Hub, Vocabulary & Flashcards Studio, Goodreads/StoryGraph CSV two-way portability, ISBN barcode scanner, and Strict Offline Privacy Mode.

---

## [1.0.0]

- Initial local-first release of **Pushtak-Hub** with Visual Bookshelves, Poster Grid, List View, Author & Series Hubs, built-in EPUB/PDF/CBZ reader, and multi-theme customization.
