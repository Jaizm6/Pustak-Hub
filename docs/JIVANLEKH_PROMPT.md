# Prompt for JivanLekh — Pushtak-Hub Two-Way Notes & Quotes Exchange

Copy and paste everything below the horizontal divider into your **JivanLekh** workspace assistant.

---

Add clean, reversible two-way import and export support between **JivanLekh** and **Pushtak-Hub** using the **Pushtak-Hub Exchange Format (`schemaVersion: 1`)** specified verbatim at the end of this prompt.

## Strict Safety & Compatibility Rules
1. **Do NOT alter or migrate existing JivanLekh user data:** Keep JivanLekh's existing storage schema and stored notes untouched. Only map incoming `pustak-note` / `pustak-quote` / JSON bundle items onto JivanLekh's own note model at import time, and serialize JivanLekh notes into the Pushtak-Hub format at export time.
2. **Pre-change snapshot + Preview + Undo:** Never write imported items blindly. Always show a Preview screen (counts of New vs Duplicate vs Invalid items with per-item toggles), capture a pre-change safety snapshot before saving, and provide a one-step Undo action.
3. **Deduplication Order:** Deduplicate incoming notes and quotes first by exact `id`, then by normalized `(book, title, created)` (and for quotes, also matching normalized quote body when titles are generic like `"Quote"`).
4. **Unknown fields & sanitization:** Ignore unknown YAML front matter keys and unknown JSON fields cleanly without error. Strip dangerous object keys (`__proto__`, `constructor`, `prototype`), strip unsafe HTML/control characters, and allow only `http:` / `https:` URLs.
5. **No data loss / lossless round-trip:**
   - On export from JivanLekh, set `source: "jivanlekh"`, preserve original `id`, `book_id`, `book_title`, `author`, `tags`, `page`, `created`, and `updated` if a note originally came from Pushtak-Hub (or generate stable IDs/timestamps for JivanLekh-native notes).
   - Properly YAML-escape quotes (`"` / `'`), colons (`:`), `#`, and newlines (`\n`) inside YAML front matter so files re-import cleanly into Pushtak-Hub.

## Field Mapping Guidance (JivanLekh <-> Pushtak-Hub)
- Map `type: "pustak-note"` to a JivanLekh reading/markdown note (`title`, Markdown body, `tags`, book reference `book_id` / `book_title` / `author`, optional `page`, `created`, `updated`).
- Map `type: "pustak-quote"` to a JivanLekh quote/highlight note (preserving the blockquote passage and `## Reflection` section, plus `book_id`, `book_title`, `author`, `tags`, `page`, timestamps).
- Support importing:
  1. Single or multiple `.md` files (including combined multi-document `.md` files with multiple `--- ... ---` sections).
  2. A `schemaVersion: 1` `.json` bundle (`{ schemaVersion: 1, exportedAt, books, lists, notes, quotes }`, where `books` is metadata only).
  3. Optionally a folder-style `.zip` archive containing `notes/*.md`, `quotes/*.md`, or `bundle.json`.
- Support exporting:
  - Single note/quote `.md`, book collection `.md` / `.zip`, and full `schemaVersion: 1` `.json` bundle.
  - Trigger native Share Sheet when running on mobile/Capacitor, or file save/download on desktop/web.
- Write unit tests (Vitest) covering YAML escaping/unescaping, round-trip fidelity (Export -> Import -> Export), unknown field tolerance, and deduplication.

## Reference Specification: Pushtak-Hub Exchange Format (`schemaVersion: 1`)

### 1. Markdown Note & Quote Files (`.md`)
Every `.md` file begins with a YAML front matter block delimited by `---` lines with these canonical keys:

- `type`: `"pustak-note"` | `"pustak-quote"`
- `id`: stable string UUID / ID
- `title`: string (note title, chapter label, or `"Quote"`)
- `book_id`: string
- `book_title`: string
- `author`: string
- `tags`: string array (lowercase, no leading `#`, inline `["tag1", "tag2"]` or YAML bullet list `- tag1`)
- `page`: string | number | null
- `created`: ISO-8601 UTC timestamp string
- `updated`: ISO-8601 UTC timestamp string
- `source`: string (e.g. `"pustak-hub"`, `"jivanlekh"`)

Optional keys (`chapter`, `pinned`, `color`) MAY appear. Unknown YAML keys MUST be ignored cleanly.

**`pustak-note` body:** Standard Markdown body directly below the closing `---`.

**`pustak-quote` body:** Quoted passage formatted as Markdown blockquote lines (`> ...`), followed optionally by:

```markdown
## Reflection

Personal commentary...
```

**YAML Escaping Rules:**
- Double-quote strings containing `:`, `#`, leading `-`/`[`/`{`, quotes `"`/`'`, `\`, newlines, leading/trailing spaces, or boolean/number literals.
- Inside double-quoted strings, escape `\` as `\\`, `"` as `\"`, LF as `\n`, CR as `\r`, and Tab as `\t`.

### 2. JSON Exchange Bundle (`.json`)
```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-18T08:30:00.000Z",
  "source": "pustak-hub",
  "books": [
    {
      "id": "string",
      "title": "string",
      "author": "string",
      "genre": "string",
      "status": "reading | completed | planned | paused | abandoned",
      "totalPages": 0,
      "pagesRead": 0,
      "rating": 0,
      "publishedYear": 2024,
      "isbn": "string",
      "series": "string",
      "seriesIndex": 1,
      "tags": ["string"],
      "synopsis": "string",
      "addedAt": 0,
      "updatedAt": "ISO-8601 or epoch ms"
    }
  ],
  "lists": [
    {
      "id": "string",
      "name": "string",
      "icon": "string",
      "color": "string",
      "description": "string",
      "sourceNote": "string",
      "sourceUrl": "https://...",
      "order": 0,
      "items": [
        { "id": "string", "order": 0, "bookId": "string", "placeholderTitle": "string", "placeholderAuthor": "string", "note": "string" }
      ],
      "createdAt": 0,
      "updatedAt": "ISO-8601 or epoch ms"
    }
  ],
  "notes": [
    {
      "id": "string",
      "book_id": "string",
      "book_title": "string",
      "author": "string",
      "title": "string",
      "text": "markdown body",
      "tags": ["string"],
      "page": "string | number | null",
      "chapter": "string",
      "pinned": false,
      "created": "ISO-8601",
      "updated": "ISO-8601",
      "source": "string"
    }
  ],
  "quotes": [
    {
      "id": "string",
      "book_id": "string",
      "book_title": "string",
      "author": "string",
      "title": "string",
      "text": "quoted passage",
      "note": "optional reflection",
      "color": "yellow | green | blue | pink | purple",
      "tags": ["string"],
      "page": "string | number | null",
      "created": "ISO-8601",
      "updated": "ISO-8601",
      "source": "string"
    }
  ]
}
```
Note: `books[]` contains **metadata only** — covers (`coverUrl`, `hasLocalCover`) and book text/files (`fileContent`, `fileUrl`, `hasLocalText`) are strictly excluded.

### 3. Folder-Style Archive Bundle (`.zip`)
- `manifest.json` (`schemaVersion: 1`, `exportedAt`, `source`, `counts`)
- `bundle.json` (full `schemaVersion: 1` JSON bundle)
- `notes/<slug>--<id8>.md` (`type: pustak-note`)
- `quotes/<slug>--<id8>.md` (`type: pustak-quote`)
- `lists/<slug>--<id8>.md` (Markdown checklist per curated list)
