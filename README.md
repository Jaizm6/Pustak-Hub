# Pushtak-Hub

**Pushtak-Hub** is a local-first book library manager, reading progress tracker, quote vault, and built-in multi-format e-reader built with React, TypeScript, Vite, Tailwind CSS, and Capacitor for Android.

---

## Key Features

- **4 Library View Modes:** Visual **Bookshelves**, **Poster Grid**, compact **List**, and **Author & Series Hubs** (`Shelves → Poster → List → Hubs`).
- **Built-In E-Reader:** Local `.epub`, `.pdf`, and `.cbz` reader with progress tracking, themes, custom typography, and quick page logging.
- **Knowledge Vaults:** Cross-book **Quotes & Highlights Hub**, **Vocabulary & Flashcards Studio**, and **Curated Lists**.
- **Reading Goals & Reports:** Annual reading goals, streaks, Reading Wrapped cards, and CSV/Markdown/JSON export + Goodreads/StoryGraph CSV import.
- **Local-First Storage & E2EE Sync:** Works 100% offline with IndexedDB/LocalStorage persistence, optional Strict Offline Privacy Mode, 30-day Trash Bin, and optional encrypted sync (Google Drive `appDataFolder`, Dropbox, WebDAV/S3).
- **Personalization:** 7 Material 3 reading palettes (Navy Dark, AMOLED Black, Forest Sage, Espresso Roast, Warm Parchment, Crisp Light, Pure White), 6 custom **Pushtak-Hub** brand icon themes, and 4 font families.

---

## App & Build Details

| Property | Value |
| :--- | :--- |
| **App Name** | Pushtak-Hub |
| **Current Version** | `1.2.0` |
| **Android Package ID** | `com.jaiz.pustakhub` |
| **Platform Targets** | Web SPA (Vite + Express) & Android (Capacitor 6) |
| **Minimum Android** | Android 5.1+ (API 22) · Target API 34 |

---

## Documentation

- [**CHANGELOG.md**](./CHANGELOG.md) — Release notes and recent changes.
- [**README_BUILD.md**](./README_BUILD.md) — Android APK CI signing setup and mobile installation guide.
- [**DESIGN_REFERENCES.md**](./DESIGN_REFERENCES.md) — Design and reference architecture notes.

---

## Local Development

```bash
bun install
npm run dev        # Runs Vite + Express server on http://localhost:3000
npx vitest run     # Runs unit tests
npm run build      # Builds production web bundle into dist/
```
