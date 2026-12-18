# Pushtak-Hub Exchange Format (`schemaVersion: 1`)

This document defines the portable, human-readable Markdown, ZIP archive, and JSON exchange formats used by **Pushtak-Hub** to share reading notes, quotes, curated lists, and book metadata with external Markdown apps (such as **JivanLekh**, Obsidian, Logseq, or any plain-text editor) and round-trip them safely back into Pushtak-Hub.

- **Current Schema Version:** `1`
- **Timestamps:** ISO-8601 UTC strings (e.g. `2026-12-18T08:30:00.000Z`)
- **Character Encoding:** UTF-8 (`\n` line endings)
- **Compatibility Rule:** Parsers and importers **MUST ignore unknown YAML front matter keys and unknown JSON fields** without failing validation.

---

## 1. Markdown Note & Quote Files (`.md`)

Every exported reading note or quote is a standalone Markdown file beginning with a YAML front matter block delimited by `---` lines.

### 1.1 Canonical Front Matter Fields

| Key | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `type` | `"pustak-note"` \| `"pustak-quote"` | Yes | Entry discriminator. |
| `id` | `string` | Yes | Stable unique identifier (UUID v4 or app-stable ID). |
| `title` | `string` | Yes | Note title, chapter/section label, or `"Quote"`. |
| `book_id` | `string` | Yes | Source book identifier in the originating app. |
| `book_title` | `string` | Yes | Title of the source book. |
| `author` | `string` | Yes | Primary author string (may be empty `""` if unknown). |
| `tags` | `string[]` | Yes | Lowercase tag names without leading `#` (may be `[]`). |
| `page` | `string \| number \| null` | Yes | Page number, range, or chapter reference (`null` if unset). |
| `created` | `string` | Yes | ISO-8601 UTC creation timestamp. |
| `updated` | `string` | Yes | ISO-8601 UTC last-modified timestamp. |
| `source` | `string` | Yes | Originating app identifier (`"pustak-hub"`, `"jivanlekh"`, etc.). |

Optional extra keys (for example `chapter`, `pinned`, `color`) MAY appear in YAML front matter. Compliant importers read any optional fields they understand and ignore unknown keys without error.

### 1.2 Note Example (`type: pustak-note`)

```markdown
---
type: pustak-note
id: "f47ac10b-58cc-4372-a567-0e02b2c3d479"
title: "Chapter 3: Identity-Based Habits"
book_id: "book-atomic-habits"
book_title: "Atomic Habits"
author: "James Clear"
tags: ["habits", "systems"]
page: 38
created: "2026-12-01T10:15:00.000Z"
updated: "2026-12-18T07:45:00.000Z"
source: "pustak-hub"
---

Focus on who you wish to become rather than only the outcome you want to achieve.

- Every action is a vote for the type of person you wish to become.
- Related: [[Deep Work]]

#habits #systems
```

### 1.3 Quote Example (`type: pustak-quote`)

Quotes serialize the verbatim quoted passage as a Markdown blockquote (`> ...`) and place any personal reflection under a `## Reflection` heading so quotes read naturally in any Markdown viewer and round-trip losslessly.

```markdown
---
type: pustak-quote
id: "q-91c2b8f4-4d1a-4c3e-8a1b-1234567890ab"
title: "Quote"
book_id: "book-atomic-habits"
book_title: "Atomic Habits"
author: "James Clear"
tags: ["compounding", "systems"]
page: "27"
created: "2026-12-02T09:00:00.000Z"
updated: "2026-12-02T09:10:00.000Z"
source: "pustak-hub"
---

> You do not rise to the level of your goals.
> You fall to the level of your systems.

## Reflection

Build a daily checklist instead of relying on willpower.
```

**Quote Parsing Rule:**
- When importing `type: pustak-quote`, extract the leading blockquote block (`>` prefixed lines, stripping `> ` or `>`) as the quote `text`.
- Extract content following a `## Reflection` heading (if present) as the quote's personal `note` / reflection.
- If no blockquote prefix exists, treat the trimmed Markdown body before `## Reflection` as the quote `text`.

### 1.4 YAML Escaping & Parsing Rules

1. **Quoting Strings:** Strings MUST be wrapped in double quotes `"..."` whenever they contain colons `:`, `#`, leading `-` / `[` / `{`, quotes `"` / `'`, backslashes `\`, leading/trailing spaces, look like booleans/numbers (`true`, `false`, `null`, `123`), or contain newlines (`\n` / `\r`).
2. **Escape Sequences Inside Double-Quoted Scalars:**
   - `\` → `\\`
   - `"` → `\"`
   - `\n` (LF) → `\n`
   - `\r` (CR) → `\r`
   - `\t` (Tab) → `\t`
3. **Arrays (`tags`):** Exported as YAML inline arrays, e.g. `tags: ["tag-a", "tag-b"]` or `tags: []`. Importers MUST also accept multi-line YAML bullet lists (`- tag-a`).
4. **Combined Markdown Exports:** When exporting an entire book, list, or library as a single `.md` file, concatenate individual front-matter + body documents separated by `\n\n` (each item retains its full `--- ... ---` front matter header so re-import splits multi-document Markdown exports accurately).

---

## 2. JSON Exchange Bundle (`.json`)

A JSON exchange bundle is designed for portable sharing and lossless import of notes, quotes, lists, and **book metadata only**.

### 2.1 Top-Level Schema

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-18T08:30:00.000Z",
  "source": "pustak-hub",
  "books": [],
  "lists": [],
  "notes": [],
  "quotes": []
}
```

### 2.2 Privacy & Payload Size Stripping (`books[]` Metadata Only)

Exported `books[]` entries **MUST contain bibliographic & reading-state metadata only**:
- **Included metadata fields:** `id`, `title`, `author`, `genre`, `status`, `totalPages`, `pagesRead`, `rating`, `publishedYear`, `publisher`, `isbn`, `series`, `seriesIndex`, `format`, `tags`, `synopsis`, `addedAt`, `updatedAt`.
- **STRICTLY EXCLUDED fields:** `coverUrl`, `hasLocalCover`, `coverSource`, `fileContent`, `hasLocalText`, `fileUrl`, `fileId`, `fileName`, `hasFile`, and any base64 `data:` blobs or full ebook text.

### 2.3 `lists[]`, `notes[]`, and `quotes[]` Records

- **`lists[]`**: `{ id, name, icon, color, description, sourceNote, sourceUrl, order, items[], createdAt, updatedAt }` where each item in `items[]` represents either a linked `bookId` or a `{ placeholderTitle, placeholderAuthor }` entry.
- **`notes[]`**: `{ id, book_id, book_title, author, title, text, tags, page, chapter?, pinned?, created, updated, source }`.
- **`quotes[]`**: `{ id, book_id, book_title, author, title, text, note?, color?, tags, page, created, updated, source }`.

---

## 3. Folder-Style Archive Bundle (`.zip`)

When exporting a folder-style ZIP bundle (or sharing multi-note collections):

```text
pustak-hub-export-YYYY-MM-DD.zip
├── manifest.json          # { schemaVersion: 1, exportedAt, source, counts }
├── bundle.json            # Complete schemaVersion: 1 JSON bundle
├── notes/
│   └── <slug>--<id8>.md   # Individual type: pustak-note Markdown files
├── quotes/
│   └── <slug>--<id8>.md   # Individual type: pustak-quote Markdown files
└── lists/
    └── <slug>--<id8>.md   # Readable Markdown checklist for each curated list
```

---

## 4. Safe Import, Sanitization & Deduplication Rules

1. **Pre-Change Snapshot:** Before mutating local storage, create a reversible safety snapshot so the entire import can be undone in one action.
2. **Sanitization & Security:**
   - Reject dangerous object keys (`__proto__`, `constructor`, `prototype`).
   - Enforce maximum file/string sizes and item counts.
   - Strip `<script>`, inline event handlers, and unsafe control characters from titles, authors, and metadata; allow only `http:` / `https:` URLs in any Markdown links or list source URLs.
   - Ignore unknown fields during validation without failing; preserve any existing unknown fields on matched local records.
3. **Deduplication Order:**
   1. **Exact `id` match** against existing non-deleted notes or quotes.
   2. **Normalized `(book, title, created)` match:** normalized book (`book_id` or normalized `book_title`), normalized `title` (or quote passage for quotes), and matching `created` timestamp (ISO UTC or epoch ms rounded to seconds).
4. **Book Resolution:** Match `book_id` first, then normalized `(book_title, author)` (or exact normalized `book_title` if author is empty). If no matching book exists in the library, preview allowing the user to auto-create a minimal `"planned"` (To Read) book entry from the note/bundle metadata.
5. **Preview Before Saving:** Always present new, duplicate (skipped by default), and invalid items for user review before committing changes.
