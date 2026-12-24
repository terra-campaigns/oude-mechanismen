# Tier 3 Unformed Fragments and Capture Skill

* **Author:** `efsalvarenga`
* **Status:** Approved — implemented in [PR #146](https://github.com/terra-campaigns/oude-mechanismen/pull/146) (light EGM review resolved 2026-12-19; maintainer implementation authorisation 2026-12-22; no separate Stage 9 run recorded)
* **Review Record:** [007_design_010_egm_review.md](../reviews/007_design_010_egm_review.md)
* **Follow-Up Issue:** [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142) (deterministic cache index past 50 entries)
* **Date:** 2026-12-19

---

## Overview

Introduce a third, **unformed** subdivision of Tier 3 canon at `_gm-materials/fragments/` together with a new procedural skill, `skills/capture-fragment/SKILL.md`. The skill lets a Game Master (GM) capture either an uploaded photograph/screenshot of a single sourcebook page or a fleeting typed idea, catalogue it with portable bibliographic metadata, optionally stack related captures into an existing stub file, and surface relevant fragments lightly during session preparation, thread weaving, and context lookup.

In line with Occam's razor, this initial release adds **zero new Python scripts or CLI subcommands**. Human browsing uses a dynamic Obsidian Dataview table in `_gm-materials/fragments/_index.md`, while agent skills scan YAML front matter directly on disk until a vault exceeds 50 fragment files (tracked in [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142)).

### Background and Terminology

* **Tier 3 Canon (ADR 003 / Design 006):** Influence and possibility, never automatic canon. Currently comprises formed sourcebook wikis (`_gm-materials/digests/`, compiled into `.agents/context/references.json` via `oude digest`) and unplayed session prep (`_gm-materials/session-preps/`).
* **Pillar 2 (`_gm-materials/`):** Private GM materials excluded from public Git and Jekyll builds (`_config.yml` `exclude`), synchronised encrypted between workstations (`ryu` and `artemis`) via Obsidian Sync. `catalog.json` (`scripts/catalog.py`, `jekyll/_plugins/data_extractor.rb`) excludes `_gm-materials/` except for the explicitly allowlisted `_gm-materials/session-summaries/rolling_glossary.md` (`tier: 2`, `type: glossary`, Design 009). Locally, `scripts/lint_wiki.py` validates `_gm-materials/rulings/` and `rolling_glossary.md` (skipped on public CI where `_gm-materials/` is absent), while ignoring `_gm-materials/fragments/` in full mode.
* **Fragment:** One unformed Tier 3 Markdown stub under `_gm-materials/fragments/<slug>.md` holding a single book-page clipping, a single raw idea, or a stacked cluster of related clippings and ideas.

## The Problem

1. **No home for single-page references:** `digest-book` is designed to distil full commercial PDFs from Pillar 3 into structured multi-note wikis under `_gm-materials/digests/<source>/`. Photographing a single intriguing table, monster, or paragraph from a physical book — or screenshotting one PDF page — has no lightweight capture workflow and cannot live under `digests/` without polluting `.agents/context/references.json` and failing `oude digest --validate`.
2. **No private capture loop for fleeting ideas:** Historically, `templates/tier1_sources.yml.template` excluded `_inklings.md` and `_notions.md` from Tier 1, leaving ad-hoc GM ideas either stranded in public Git drafts or scattered outside the vault where `prep-session` and `weave-threads` never see them.
3. **Manual index drift and sync bloat:** Manually maintaining a bulleted index file creates Obsidian Sync conflicts across workstations and drifts as notes change status, while saving every raw page photograph into Pillar 2 would bloat Obsidian Sync and replicate commercial book scans unnecessarily.

## Goals

1. Define `_gm-materials/fragments/` as the unformed Tier 3 subdivision inside Pillar 2, inheriting existing `_gm-materials/` Git, Jekyll, and catalogue exclusions with zero engine code changes.
2. Provide `skills/capture-fragment/SKILL.md` supporting two input modes: uploaded book-page images (Mode A) and typed ideas (Mode B), remaining zero-index and fast by default.
3. Keep Pillar 2 lightweight by not copying uploaded page images into the vault by default whilst recording bibliographic metadata (`book`, `page`, optional `author`/`section`) so the GM can relocate the original page later; retain an image under `_gm-materials/fragments/assets/` only on explicit GM request.
4. Default to one stub file per page or idea, while proactively proposing to **stack** a new capture into an existing `unformed` stub when it belongs to the same concept.
5. Keep `_gm-materials/fragments/_index.md` dynamically driven from flat, Obsidian-Properties-UI-safe YAML front matter via Obsidian Dataview (scaffolded once, never manually edited on capture), and have skills scan YAML front matter directly on disk.
6. Update `prep-session`, `weave-threads`, and `lookup-context` to consult `_gm-materials/fragments/` optionally — surfacing ideas only when fitting, never enforcing use, and enforcing strict one-way linking out of Pillar 2.

## Non-Goals

* No new Python indexer, derived JSON cache, or `oude fragments` CLI subcommand in this phase (deferred to [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142) once a vault passes 50 fragment files).
* No changes to `scripts/generate_digests.py`, `scripts/catalog.py`, `scripts/lint_wiki.py`, `jekyll/_plugins/data_extractor.rb`, or `src/oude_mechanismen/cli.py` (`oude install-skills` already discovers every `skills/*/SKILL.md` dynamically).
* No automated image OCR pipeline or local Ollama vision step; vision reading is performed harness-agnostically by the active agent session.
* No automatic promotion from Tier 3 fragments into Tier 2 rulings or Tier 1 canon without explicit GM confirmation.

## Decisions

* **Folder name:** `_gm-materials/fragments/` (in-vault Pillar 2 sibling of `digests/` and `session-preps/`, matching Designs 006 and 009), created on demand on first capture rather than eagerly by `oude init`.
* **Skill name and registry:** `capture-fragment` (matching `<verb>-<noun>` kebab-case conventions across `skills/`). Because it invokes neither `oude` nor `bundle`, register it in `NON_SHELL_OUT_SKILLS` (`tests/test_cli.py`) without `## Sandboxed Terminals` (`TestSkillHygieneInvariants` already runs legacy-fallback checks on every `skills/*/SKILL.md` unconditionally).
* **Flat Properties-UI-safe schema:** Flatten `sources:` to plain strings (`["Veins of the Earth, p. 142"]`), place optional `author`/`section` metadata in a `**Source:**` line under each `## Clipping` heading, embed opt-in kept images directly in the relevant `##` subsection, and omit redundant `type:` (avoids clashing with Design 007's entity `type` vocabulary) and YAGNI `entities:`.
* **Three-state upward-canon lifecycle (`unformed | promoted | archived`):** Reserve `promoted` and `promoted_to:` strictly for graduation into **Tier 2 rulings** or **Tier 1 canon** (using a seed in Tier 3 `_gm-materials/session-preps/` is unplayed prep, not canon promotion; spent non-canon fragments move to `archived`).
* **Zero-index capture by default:** Do not load `catalog.json`, `tier2.json`, or `references.json` during routine capture; run campaign grounding only when the GM explicitly asks or mentions a campaign entity (skipping missing caches silently without shelling out).
* **Image retention and safety:** Do not copy uploaded images into the vault by default, and **never delete** a GM-owned local file on disk (warn if a supplied image sits inside Pillar 1 public Git). Copy to `_gm-materials/fragments/assets/` only on explicit GM request, preserving the original file extension and embedding via stub-relative Markdown (`![...](assets/...)`).
* **Slug grammar and non-clobber stacking:** Mandate lowercase ASCII `snake_case` slugs matching `^[a-z0-9][a-z0-9_-]*$` (preventing case collisions between `artemis` Linux and `ryu` macOS APFS), ban leading `_`/`.` and reserve `_index`, check all existing filenames across **all statuses** before creating a new stub, and surface any Obsidian Sync `*conflict*` files detected during scan.
* **Dynamic indexing threshold (`N = 50`):** Use Dataview in `_index.md` for Obsidian and front-matter / targeted keyword scanning for agents up to 50 stub files (aligning with `ACTIVE_RULINGS_WARN_THRESHOLD = 50` in `scripts/tier2.py`). Above 50 stubs, `capture-fragment` emits a one-line advisory pointing to [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142).

## Technical Plan (Architecture)

### Component 1: Storage Layout and Front Matter Schema (`_gm-materials/fragments/`)

```text
_gm-materials/fragments/
├── _index.md                 # Scaffolded once; Obsidian Dataview tables (never edited per capture)
├── <slug>.md                 # One stub per concept (single capture or stacked cluster)
└── assets/                   # Created only if GM explicitly asks to keep an image
    └── <slug>_<book_slug>_p<page>.<ext>
```

Canonical YAML front matter for every `<slug>.md` stub (flat scalars and string lists only — fully compatible with Obsidian's visual Properties UI, with unquoted ISO `YYYY-MM-DD` dates for chronological Dataview sorting):

```yaml
---
tier: 3
title: "Toll-Gate Water Bribery"
status: unformed              # unformed | promoted | archived
updated: 2026-12-19
summary: "Toll-gate guilds bribing pilots with stale water; paired with osmotic cistern rules."
tags: [economy, faction, hazard, water]
sources:                      # empty [] for pure original ideas; one string per clipped source
  - "Veins of the Earth, p. 142"
promoted_to: null             # nullable vault-relative Tier 1 or Tier 2 path once promoted
---
```

* **Slug and asset naming:**
  * Stubs use lowercase ASCII `snake_case` slugs matching `^[a-z0-9][a-z0-9_-]*$` (`_index` reserved; leading `_` and `.` forbidden). Before writing a new stub, verify no file with `<slug>.md` exists under `_gm-materials/fragments/` in **any** status; resolve collisions deterministically (`_2`, `_3`, or GM-chosen slug).
  * Opt-in kept images preserve their original extension (`.png`, `.jpg`, `.jpeg`, `.webp`), sanitising page tokens (`/` and spaces → `-`/`_`): `assets/<slug>_<book_slug>_p<sanitised_page>[_<n>].<ext>` for Mode A clippings, or `assets/<slug>_<YYYYMMDD>[_<n>].<ext>` for pageless clippings and Mode B sketches, with non-clobber suffixing. Keep images cropped/lightweight (well under Obsidian Sync Standard's 5 MB per-file limit), and ensure image sync is enabled on both `ryu` and `artemis` when opting in.
* **Body layout and voice:**
  * `# <Title>` followed by a blank line, then append-only dated `##` subsections:
    * Single page: `## Clipping — <Book>, p. <Page> (YYYY-MM-DD)`
    * Page range: `## Clipping — <Book>, pp. <A>–<B> (YYYY-MM-DD)`
    * Pageless clipping: `## Clipping — <Book> (YYYY-MM-DD)`
    * Typed idea: `## Idea — <Short Label> (YYYY-MM-DD)`
  * Beneath each `## Clipping` heading, include a compact bibliographic line so the original page is always locatable without keeping the image: `**Source:** <Book> (<Author>), p. <Page> — *<Section>*` (omitting optional fields when unknown). Embed any opt-in kept image inline beneath that line using a stub-relative path (`![<Book> p. <Page>](assets/<filename>)`).
  * Optional `### Potential Campaign Ties (Tier 3 — Unformed)` bullets (only when campaign grounding is requested) live **inside** the relevant `##` subsection so subsequent append-only stacking never orphans them.
  * Relative Markdown links only (no `[[wikilinks]]`), blank line immediately after every heading (`#`–`######`). British English governs agent-authored summaries, headings, and hooks; verbatim GM phrasing (Mode B) and quoted book excerpts (Mode A) are preserved as-is.
* **Lifecycle invariants:**
  * `status` is strictly file-level (`unformed → promoted | archived`, `archived → unformed`, `promoted → archived`).
  * `status: promoted` requires a non-null vault-relative Tier 1 or Tier 2 path in `promoted_to:` (scalar string); if one item inside a stacked cluster promotes while sibling items stay unformed, note the promotion inline in that subsection or split the promoted item out into its own stub.

### Component 2: New Skill — `skills/capture-fragment/SKILL.md`

Includes required YAML front matter (`name: capture-fragment`, `description`, `argument-hint`) per `AGENTS.md` §6.1 and omits `## Sandboxed Terminals` (`NON_SHELL_OUT_SKILLS`).

1. **Determine Input Mode:**
   * **Mode A (Book Page Image):** Require a vision-capable harness; fail loudly if given an image in a text-only session (ask for pasted text or a vision session). Read the page image directly, extract visible bibliographic fields (`book`, `page` as string or omitted when unnumbered, optional `author`/`section`), and ask the GM only for missing essentials needed to locate the page later. Transcribe key text/tables into native Markdown or summarise visual diagrams/maps/art, marking blurry/obscured prose or numbers `[illegible]` for GM confirmation rather than guessing.
   * **Image handling (Mode A and Mode B sketches):** Do not copy the image into the vault unless the GM explicitly asks to keep it. Never delete a GM-owned local file on disk; if a supplied local image sits inside Pillar 1 public Git (e.g. vault root or `imgs/`), warn the GM to remove it from Pillar 1 manually. When asked to keep an inline chat attachment that has no copyable local path on disk, do not emit a broken image link — print the target path `_gm-materials/fragments/assets/<filename>` for the GM to place the file (or ask for a local path).
   * **Mode B (Typed Idea):** Capture the GM's raw thought faithfully without over-writing their voice or inventing continuity.
2. **Pre-Write Stacking and Safety Check:** Scan YAML front matter (through closing `---`, excluding `_index.md`) of existing files under `_gm-materials/fragments/`. Surface any `*conflict*` filenames detected. Check `status: unformed` stubs for strong thematic matches and propose stacking into the best candidate (flagging duplicate `(book, page)` captures and noting a soft stacking cap of ~5 items per stub). Only stack on GM confirmation.
3. **Opt-In Campaign Grounding (Zero-Index by Default):** Skip campaign caches during routine capture. Only when the GM explicitly asks or names an existing campaign entity, read `.agents/context/catalog.json`, `_gm-materials/.cache/tier2.json`, `.agents/context/references.json` (skipping absent caches silently without shelling out), and `.agents/AGENTS.md` (`## Campaign Specification`) to suggest relevant `tags:` and 1–3 brief `### Potential Campaign Ties (Tier 3 — Unformed)` bullets.
4. **Write or Stack:**
   * **Stacking into existing stub:** Keep `<slug>.md` filename and all prior `##` subsections verbatim (append-only). Append the new dated `##` subsection, refresh `updated:` and `summary:`, merge `tags:` (case-normalised deduplicated union), and for Mode A append the new `"<Book>, p. <Page>"` string to `sources:` (deduplicating exact matches; Mode B leaves `sources:` unchanged).
   * **New stub:** Run the all-status filename non-clobber check, then write `_gm-materials/fragments/<slug>.md`.
   * **First-run `_index.md`:** If `_gm-materials/fragments/_index.md` does not exist, scaffold it once (Component 3).
   * **Threshold advisory:** If total stub files under `_gm-materials/fragments/` (excluding `_index.md`) exceed 50, print a one-line advisory pointing to [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142).
5. **Lifecycle Updates:** When invoked to mark a fragment `promoted` (with target Tier 1/2 path), `archived`, or reopened to `unformed`, edit only YAML front matter (`status`, `updated`, `promoted_to`). When promoting Mode A material to Pillar 1, remind the GM to adapt/paraphrase into original campaign notes rather than pasting verbatim copyrighted book prose into public Git.

### Component 3: Dynamic `_index.md` and Front-Matter Discovery

`_gm-materials/fragments/_index.md` is scaffolded once with two null-safe Obsidian Dataview tables (excluding `_index.md` and any Obsidian Sync conflict copies of `_index.md`):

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

Because Dataview does not execute outside Obsidian, agents never rely on `_index.md` for listing entries; instead, consulting skills silently no-op if `_gm-materials/fragments/` is absent or empty, read YAML front matter through the closing `---` (never a fixed line limit, excluding `_index.md`), and open full bodies only for relevant matches. (Note: when authoring `skills/capture-fragment/SKILL.md`, keep an even number of triple-backtick blocks inside any four-backtick example fence and avoid `#` headings without blank lines so `.github/workflows/ci.yml`'s fence toggle passes.)

### Component 4: Light Integration into Consulting Skills and Docs

All three consulting skills treat `_gm-materials/fragments/` as **read-only**, silently skip when absent or empty, and enforce the **one-way link invariant**: fragments may link outward to Tier 1/2/3 notes, but skills must **never** insert `_gm-materials/fragments/` links into published Pillar 1 files (preventing public Git/Jekyll leaks and local `oude lint-wiki` `dead-link` FAILs).

* `skills/prep-session/SKILL.md`: Add `_gm-materials/fragments/` in Guiding Principles and Steps 3–6 (hazards, encounters, artefacts/landmarks, rumours) as an optional read-only inspiration pool of `status: unformed` stubs — surface only when fitting, never force inclusion.
* `skills/weave-threads/SKILL.md`: Update `### Reference digests (Tier 3 canon)`, `**Grounded**`, `## Procedure` Step 5, and `## Rules` to include `status: unformed` fragments as an optional secondary Tier 3 source (always labelled *Tier 3 — Unformed Fragment*), and add an explicit guard in `### 3. Discovered tie-ins` forbidding `_gm-materials/fragments/` links in Pillar 1 files.
* `skills/lookup-context/SKILL.md`: Update front matter `description` and §§3–4 to include `_gm-materials/fragments/` as the unformed Tier 3 subdivision. Short-circuit if Tier 1/2 already answers the query; otherwise run targeted keyword/tag search over `_gm-materials/fragments/` including `unformed` and `promoted` stubs (skipping `archived` only, so GMs can still locate previously clipped citations and `promoted_to` targets), always labelled *Tier 3 — Unformed Fragment*.
* Repository docs and templates:
  * `AGENTS.md`: Update §1 (Storage Separation Tier 3), §2 (Repository Topology tree adding `capture-fragment/`), and §4 (Canon & Context Architecture Tier 3).
  * `templates/AGENTS.md.template`: Update the Tier 3 canon bullet (line 45) to mention `_gm-materials/fragments/` (note: keep in-vault path `_gm-materials/fragments/`, matching Designs 006 and 009; avoid `#` comments inside fenced blocks per `tests/test_cli.py:1248-1254`).
  * `templates/tier1_sources.yml.template`: Update the `_gm-materials/` subdirectory comment (line 10).
  * `README.md`: Update the Tier 3 bullet (line 35), skill count `11` → `12` (line 41), skills table (lines 43–55), and non-shell-out skills note (line 155: `review-style` and `capture-fragment`).
  * `docs/adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md`: Append a brief dated addendum recording `_gm-materials/fragments/` in Pillar 2 (matching the Design 006 addendum).
  * `CHANGELOG.md`: Add an `[Unreleased]` entry.

### Component 5: Packaging and Test Registration

* `pyproject.toml` already bundles `skills/` into the wheel (`"skills" = "oude_mechanismen/skills"`), and `src/oude_mechanismen/cli.py:_sync_skills()` copies every directory under `skills/` automatically.
* Add `"capture-fragment"` to `NON_SHELL_OUT_SKILLS` in `tests/test_cli.py` (`TestSkillHygieneInvariants`), asserting no `## Sandboxed Terminals` boilerplate while CI continues to enforce legacy-fallback and invalid-agy-rule checks across all skills.

## Alternatives Considered

### Alternative A: Store book-page clippings under `_gm-materials/digests/`

Rejected: `scripts/generate_digests.py:compile_references()` recursively scans every `*.md` file under `digests/`, and `oude digest --validate` fails on notes missing `VALID_DIGEST_TYPES`, `source`, `title`, or `tier == 3` (and emits orphan `[WARN]`s when `_index.md` exists or enforces page ranges when `--manifest` is supplied). Mixing unformed scraps into `digests/` would break validation and dilute `.agents/context/references.json`.

### Alternative B: Save uploaded page images by default

Rejected: Phone photos and high-resolution screenshots (1–5 MB each, close to Obsidian Sync Standard's 5 MB limit) would bloat encrypted Obsidian Sync across workstations and copy copyrighted book scans into Pillar 2 unnecessarily. Retaining images strictly on explicit GM request keeps Pillar 2 light while bibliographic metadata preserves full traceability.

### Alternative C: Nested YAML object array for `sources:` and four-state lifecycle (`used`)

Rejected after light EGM review: Nested object lists break Obsidian's visual Properties view and require fragile Dataview lambdas, while `status: used` sat in a contradiction between Dataview's active table and agent `status: unformed` filters. Flat `sources:` strings plus 3-state upward-canon lifecycle (`unformed | promoted | archived`) keeps Obsidian Properties, Dataview, and agent logic aligned.

### Alternative D: Build a Python indexer (`_gm-materials/.cache/fragments.json`) immediately

Rejected under Occam's razor: Below 50 stubs, targeted keyword searches and direct front-matter reads keep friction and maintenance at zero; above 50 stubs, per-file read framing and YAML volume push full sweeps past ~10–15k tokens, at which point `capture-fragment` advises implementing `_gm-materials/.cache/fragments.json` per [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142).

## Detailed Implementation Plan

1. **Create** `skills/capture-fragment/SKILL.md` — dual-mode capture skill (Mode A image with degraded-input guards, Mode B typed idea, opt-in image storage with safe non-deletion, zero-index default with opt-in grounding, append-only stacking with all-status non-clobber check, Dataview `_index.md` scaffold, 3-state lifecycle, `>50` advisory).
2. **Modify** `skills/prep-session/SKILL.md` — optional read-only consultation of `status: unformed` fragments in Guiding Principles and Steps 3–6.
3. **Modify** `skills/weave-threads/SKILL.md` — optional read-only consultation of `status: unformed` fragments (`### Reference digests`, `**Grounded**`, Step 5, `## Rules`) plus one-way link guard in `### 3. Discovered tie-ins`.
4. **Modify** `skills/lookup-context/SKILL.md` — update `description` and §§3–4 with short-circuit, targeted keyword/tag search over `unformed` + `promoted` fragments, and *Tier 3 — Unformed Fragment* label.
5. **Modify** `tests/test_cli.py` — register `"capture-fragment"` in `NON_SHELL_OUT_SKILLS`.
6. **Modify** `AGENTS.md`, `templates/AGENTS.md.template`, `templates/tier1_sources.yml.template`, `README.md`, `docs/adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md`, and `CHANGELOG.md`.

## Verification Plan

* `python3 -m unittest discover -s tests -v` — green (including `TestSkillHygieneInvariants` verifying `capture-fragment` in `NON_SHELL_OUT_SKILLS` and template checks on `templates/AGENTS.md.template`).
* CI Markdown heading blank-line check across `skills/*/SKILL.md`, `AGENTS.md`, `templates/*.md.template`, `templates/jekyll/*.md.template`, `README.md`, `CHANGELOG.md`, and `docs/**/*.md` — pass.
* `uv build` and `oude install-skills` smoke check — confirms `capture-fragment/SKILL.md` is packaged and synchronised cleanly.
* Manual vault smoke on a campaign vault:
  1. Capture a book-page image (verify bibliographic metadata recorded in front matter and `**Source:**` line, no image copied by default, `_index.md` Dataview table created once).
  2. Capture a second image with explicit keep-image request (verify non-clobber copy under `_gm-materials/fragments/assets/` preserving extension, embedded inline via stub-relative Markdown).
  3. Capture a related typed idea and confirm append-only stacking updates `updated:`, `summary:`, and `tags:` without modifying `sources:` or earlier subsections.
  4. Verify Obsidian Dataview rendering across a 5-case matrix: `sources: []`, omitted `sources`, pageless clipping, 2+ stacked sources, and `status: promoted` with clickable `promoted_to` link (plus conflict copy exclusion on `_index`).
  5. Verify `oude catalog`, `oude digest`, `oude lint-wiki` (full mode), and `oude doctor` ignore `_gm-materials/fragments/` with zero leakage or false warnings.
