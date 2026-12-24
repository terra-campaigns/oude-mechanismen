---
name: capture-fragment
description: Capture an unformed Tier 3 fragment — either a photographed/screenshotted sourcebook page or a fleeting typed idea — into _gm-materials/fragments/ with portable bibliographic metadata, optional stacking, and dynamic Obsidian Dataview indexing.
argument-hint: book-page image attachment, local image path, typed idea, or status update request
---

# Capture Fragment

Capture an **unformed Tier 3 fragment** under `_gm-materials/fragments/` without polluting Tier 1 published canon, Tier 2 rulings, or formed Tier 3 digests (`_gm-materials/digests/`).

Fragments hold single book-page clippings, fleeting GM ideas, or small stacked clusters of related items. They are always **influence and possibility — never automatic canon**.

This skill invokes no `oude` or `bundle` CLI commands, requires no Python indexer, and does not modify `.agents/context/catalog.json`, `_gm-materials/.cache/tier2.json`, or `.agents/context/references.json`. (Opt-in local binary image retention may use a basic filesystem copy such as `mkdir -p` / `cp` when native file tools are text-only, falling back to manual placement if unavailable.)

## Storage Layout & Schema

```text
_gm-materials/fragments/
├── _index.md                 # Scaffolded once; Obsidian Dataview tables (never edited per capture)
├── <slug>.md                 # One stub per concept (single capture or stacked cluster)
└── assets/                   # Created only when the GM explicitly asks to keep an image
    └── <slug>_<book_slug>_p<sanitised_page>[_<n>].<ext>
```

### Canonical Front Matter

Use flat scalars and string lists only (fully compatible with Obsidian's visual Properties UI). Keep `updated:` as an unquoted ISO `YYYY-MM-DD` date for chronological Dataview sorting, and omit redundant `type:` or `entities:` keys.

```yaml
---
tier: 3
title: "Toll-Gate Water Bribery"
status: unformed
updated: 2026-12-19
summary: "Toll-gate guilds bribing pilots with stale water; paired with osmotic cistern rules."
tags: [economy, faction, hazard, water]
sources:
  - "Veins of the Earth, p. 142"
promoted_to: null
---
```

- `status`: strictly file-level, one of `unformed | promoted | archived`.
- `sources`: empty `[]` for pure original ideas; one plain string per clipped source (e.g. `"Book Title, p. 142"`, `"Book Title, pp. 142–144"`, or `"Book Title"` when pageless).
- `promoted_to`: nullable scalar string holding a vault-relative Tier 1 or Tier 2 path once `status: promoted`. Never use `promoted` for Tier 3 unplayed session prep (`_gm-materials/session-preps/`).

### Naming & Formatting Rules

- **Stub slug grammar:** Lowercase ASCII slug (letters, digits, underscores, or hyphens) matching `^[a-z0-9][a-z0-9_-]*$` (prevents case collisions between macOS APFS and Linux). Leading `_` and `.` are forbidden; `_index` is reserved.
- **Non-clobber check:** Before creating a new stub, verify no `<slug>.md` already exists under `_gm-materials/fragments/` in **any** status (`unformed`, `promoted`, or `archived`). Resolve collisions deterministically (`_2`, `_3`, or a GM-chosen slug).
- **Opt-in asset naming:** Preserve the original file extension (`.png`, `.jpg`, `.jpeg`, `.webp`). Derive `<book_slug>` by lowercasing the book title, dropping punctuation, and joining words with underscores (shortened cleanly if long); sanitise page tokens by replacing `/` with `-` and spaces with `_`:
  - Mode A numbered clipping: `assets/<slug>_<book_slug>_p<sanitised_page>[_<n>].<ext>`
  - Mode A pageless clipping or Mode B sketch: `assets/<slug>_<YYYYMMDD>[_<n>].<ext>`
  - Apply non-clobber suffixing (`_2`, `_3`, ...) if the target filename already exists.
  - Keep saved images cropped and lightweight (well under Obsidian Sync Standard's 5 MB per-file limit), and remind the GM to ensure image sync is enabled on all synced devices when opting in.
- **Body structure:**
  - Start with `# <Title>` followed by a blank line.
  - Use append-only dated `##` subsections:
    - Single page: `## Clipping — <Book>, p. <Page> (YYYY-MM-DD)`
    - Page range: `## Clipping — <Book>, pp. <A>–<B> (YYYY-MM-DD)`
    - Pageless clipping: `## Clipping — <Book> (YYYY-MM-DD)`
    - Typed idea: `## Idea — <Short Label> (YYYY-MM-DD)`
  - Immediately beneath each `## Clipping` heading, add a compact bibliographic line so the page remains locatable without retaining the image: `**Source:** <Book> (<Author>), p. <Page> — *<Section>*` (use `pp. <A>–<B>` for ranges, omit page for pageless clippings, and omit `(<Author>)` or `— *<Section>*` when unknown).
  - Embed any opt-in kept image directly beneath that line using a stub-relative path: `![<Book> p. <Page>](assets/<filename>)` (adjusting page label for ranges or pageless clippings).
  - Keep any optional `### Potential Campaign Ties (Tier 3 — Unformed)` bullets **inside** the relevant `##` subsection so future append-only stacking never orphans them.
- **Links & voice:** Use relative Markdown links only (no `[[wikilinks]]`), with a blank line immediately after every heading (`#`–`######`). Use British English for agent-authored summaries, headings, and hooks; preserve verbatim GM phrasing (Mode B) and quoted book excerpts (Mode A) as-is.
- **One-way link invariant:** Fragments may link outward to Tier 1, Tier 2, or Tier 3 notes. Never insert links to `_gm-materials/fragments/` inside published Pillar 1 files (`campaigns/`, `directory/`, `systems/`).

## Procedure

### Step 1 — Determine Input Mode

- **Mode A (Book Page Image):**
  - Require a vision-capable harness. If given an image in a text-only session, fail loudly and ask the GM either to paste the text or to re-run in a vision-capable session.
  - Read the page image directly and extract visible bibliographic fields (`book`, `page` as a string or omitted when unnumbered, optional `author` and `section`).
  - Ask the GM only for missing essentials needed to locate the page later.
  - Transcribe key text and tables into native Markdown, or concisely summarise visual diagrams, maps, and art. Mark blurry or obscured prose and numbers `[illegible]` for GM confirmation rather than guessing.
- **Image Handling (Mode A & Mode B Sketches):**
  - Do **not** copy the image into the vault unless the GM explicitly asks to keep it.
  - **Never delete** a GM-owned local file on disk.
  - If a supplied local image path sits inside Pillar 1 public Git (e.g. vault root or `imgs/`), warn the GM to remove it from Pillar 1 manually so commercial scans or private sketches are not committed.
  - If the GM asks to keep an inline chat attachment that has no copyable local path on disk, do **not** emit a broken image link; instead print the target path `_gm-materials/fragments/assets/<filename>` so the GM can place the file there (or ask for a local path).
- **Mode B (Typed Idea):**
  - Capture the GM's raw thought faithfully without overwriting their voice or inventing continuity.

### Step 2 — Pre-Write Stacking & Safety Check

1. If `_gm-materials/fragments/` exists, list its files and scan the YAML front matter (reading through the closing `---`, never a fixed line limit) of every `*.md` file except `_index.md` (and any `*conflict*` copy of `_index.md`).
2. Surface any Obsidian Sync `*conflict*` filenames detected during the scan so the GM can reconcile them.
3. Check `status: unformed` stubs for strong thematic matches. If a good candidate exists, propose **stacking** the new capture into it (flagging any duplicate `(book, page)` clipping and noting a soft stacking cap of ~5 items per stub). Only stack after explicit GM confirmation; otherwise default to a new stub.

### Step 3 — Opt-In Campaign Grounding (Zero-Index by Default)

- Do **not** read `.agents/context/catalog.json`, `_gm-materials/.cache/tier2.json`, or `.agents/context/references.json` during routine capture; derive concise lowercase `tags:` directly from the capture itself (or use `tags: []`).
- Only when the GM explicitly asks for campaign grounding or names an existing campaign entity:
  - Perform targeted lookups for the named entity or topic across `.agents/context/catalog.json`, `_gm-materials/.cache/tier2.json`, and `.agents/context/references.json` (silently skipping any absent cache without invoking CLI commands), and read `.agents/AGENTS.md` (`## Campaign Specification`) rather than loading whole caches.
  - Suggest relevant `tags:` and 1–3 brief `### Potential Campaign Ties (Tier 3 — Unformed)` bullets inside the new `##` subsection.

### Step 4 — Write or Stack

- **When stacking into an existing stub:**
  - Keep the `<slug>.md` filename and all prior `##` subsections verbatim (append-only).
  - Append the new dated `##` subsection.
  - Refresh `updated:` (today's ISO `YYYY-MM-DD`) and `summary:`.
  - Merge `tags:` using a case-normalised, deduplicated union.
  - For Mode A, append the new `"<Book>, p. <Page>"` (or range/pageless) string to `sources:`, deduplicating exact matches. For Mode B, leave `sources:` unchanged.
- **When creating a new stub:**
  - Run the all-status filename non-clobber check across `_gm-materials/fragments/`.
  - Write `_gm-materials/fragments/<slug>.md` (creating `_gm-materials/fragments/` on demand).
- **First-run `_index.md` scaffold:**
  - If `_gm-materials/fragments/_index.md` does not exist, create it once with the exact content below. Never edit `_index.md` manually during subsequent captures.

````markdown
# Fragments Index

## Active & Unformed

```dataview
TABLE status AS Status, summary AS Summary, tags AS Tags, sources AS Sources, updated AS Updated
FROM "_gm-materials/fragments"
WHERE file.path != this.file.path AND !startswith(file.name, "_index") AND status = "unformed"
SORT updated DESC
```

## Promoted & Archived

```dataview
TABLE status AS Status, choice(promoted_to, link(default(promoted_to, "")), "—") AS Promoted, summary AS Summary, updated AS Updated
FROM "_gm-materials/fragments"
WHERE file.path != this.file.path AND !startswith(file.name, "_index") AND (status = "promoted" OR status = "archived")
SORT updated DESC
```
````

- **Threshold advisory (`N = 50`):**
  - If the total number of top-level `*.md` stub files directly under `_gm-materials/fragments/` (excluding `_index.md` and `*conflict*` copies of `_index.md`; regular-stub `*conflict*` copies still count until reconciled) exceeds 50, emit a single-line advisory pointing to [issue #142](https://github.com/terra-campaigns/oude-mechanismen/issues/142) (deterministic fragment cache index).

### Step 5 — Lifecycle Updates

When invoked to update a fragment's status (`unformed → promoted | archived`, `archived → unformed`, or `promoted → archived`; direct `promoted → unformed` is disallowed — archive or create a new stub instead):

- Edit **only** YAML front matter fields (`status`, `updated`, `promoted_to`), except for the inline partial-promotion note described below.
- `status: promoted` requires a non-null vault-relative Tier 1 or Tier 2 path in `promoted_to:` (scalar string). On `promoted → archived`, preserve `promoted_to:` for provenance (it continues to render in the `Promoted & Archived` table).
- Using a fragment seed inside `_gm-materials/session-preps/` is unplayed Tier 3 prep, not canon promotion; move spent non-canon fragments to `archived` instead.
- If a single item inside a stacked cluster is promoted while sibling items remain `unformed`, note the promotion inline in that subsection (the sole exception to front-matter-only edits; consulting skills should respect inline promotion notices when opening a stub body) or split the promoted item out into its own stub.
- **Copyright reminder:** When promoting Mode A sourcebook material into Pillar 1 public Git, remind the GM to adapt and paraphrase it into original campaign notes rather than pasting verbatim copyrighted book prose.
