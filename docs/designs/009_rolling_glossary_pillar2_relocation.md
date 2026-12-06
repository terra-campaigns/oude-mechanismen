# Relocate the Rolling Glossary into Pillar 2 for Dual-Workstation Sync

*   **Author:** `efsalvarenga`
*   **Status:** Proposed (light design drafted from issue #128 decisions, 2026-12-04)
*   **Tracking Issue:** [#128](https://github.com/terra-campaigns/oude-mechanismen/issues/128)
*   **Date:** 2026-12-04

---

## Overview

Move the rolling session glossary from `.agents/context/rolling_glossary.md` to
`_gm-materials/session-summaries/rolling_glossary.md` so that encrypted peer-to-peer
Obsidian Sync replicates it between `ryu` (local `oude scribe` extraction) and `artemis`
(Jekyll builds, `oude lint-wiki`), per the [ADR 003](../adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md) dual-workstation topology. The file
remains excluded from public Git via the existing wholesale `_gm-materials/` gitignore
entry.

### Background and Terminology

* **Rolling glossary:** the stateful, session-growing list of unverified terms that
  `scripts/scribe_session.py:update_rolling_glossary()` merges into
  `_gm-materials/session-summaries/rolling_glossary.md` (formerly
  `.agents/context/rolling_glossary.md`) until terms are promoted to Tier 1 `directory/`
  notes. Unlike `catalog.json` / `references.json` / `tier2.json` it is **not** a pure
  derived cache — it carries hand-edited definitions and incremental session state.
* **Pillar 2 (ADR 003):** `_gm-materials/` — gitignored private GM materials synced
  encrypted between workstations by Obsidian Sync.
* **ryu / artemis:** the two workstations in the ADR 003 topology — `ryu` (macOS tabletop,
  runs local `oude scribe` extraction) and `artemis` (Debian hub, runs Jekyll builds and
  `oude lint-wiki`).

## The Problem

`.agents/context/rolling_glossary.md` is gitignored and `.agents` is excluded from
Obsidian Sync ([MIGRATION_GUIDE.md](../MIGRATION_GUIDE.md) Step 6), so glossary updates written by
`oude scribe` on `ryu` never reach `artemis`. `jekyll/_plugins/data_extractor.rb` (which
indexes the glossary into `catalog.json` as a `tier: 2` `glossary` entry) and
`scripts/lint_wiki.py:check_rolling_glossary()` run on `artemis` and therefore never see
session terms captured on `ryu`.

## Goals

1. The rolling glossary lives at `_gm-materials/session-summaries/rolling_glossary.md`
   and replicates via Obsidian Sync like other Pillar 2 material.
2. The `_gm-materials/` defence-in-depth exclusion invariant in `data_extractor.rb`
   holds: only the relocated glossary file is indexed (`tier: 2`, `type: glossary`); no
   other private `_gm-materials/` content leaks into `catalog.json`.
3. All writers, validators, and the CLI point at the new path; legacy vaults are migrated
   by `oude doctor --fix`.
4. Sync conflicts are handled by Obsidian Sync itself (last writer wins); this is
   documented, not engineered around.

## Non-Goals

* No merge/reconciliation logic for concurrent glossary edits (Obsidian Sync is trusted to
  manage conflicts; last writer wins is documented).
* No `oude doctor` check for sync conflicts or glossary shrinkage.
* No changes to the promotion flow (terms still graduate to Tier 1 by hand).
* No vault-side adoption (`charged`, `hostile` campaign vaults) in this PR; `oude doctor --fix` covers it.
* Pre-ADR-003 vaults with an external `drive_dir` are handled by the existing migration guide, not this change.

## Decisions

* **Path:** `_gm-materials/session-summaries/rolling_glossary.md` (nested with the session
  summaries it grows from), per maintainer decision on issue #128. The alternative
  `_gm-materials/rolling_glossary.md` (top of Pillar 2) was considered and rejected in
  favour of keeping session-derived material together.
* **Legacy path:** `.agents/context/rolling_glossary.md` stays in `DERIVED_CACHE_FILES` /
  `REQUIRED_GITIGNORE_ENTRIES` so old vaults still get it untracked and gitignored;
  `oude doctor --fix` additionally moves an on-disk legacy file to the new path.

## Technical Plan (Architecture)

### Component 1: Writer — `scripts/scribe_session.py`

`ROLLING_GLOSSARY_REL` becomes `Path("_gm-materials/session-summaries/rolling_glossary.md")`;
`update_rolling_glossary()` docstring and the `--rolling-glossary` help text are updated.
Parent directories are created on write.

### Component 2: Validators — `scripts/lint_wiki.py` and `scripts/lint_chapter.py`

In `scripts/lint_wiki.py`, `check_rolling_glossary()` and the targeted-mode `rg_resolved`
use the new path via a shared `ROLLING_GLOSSARY_REL` constant (also used for finding
`rel` strings). `scripts/lint_chapter.py`'s default `--glossary` path is updated likewise.

### Component 3: Indexer — `jekyll/_plugins/data_extractor.rb`

The `rolling_glossary` special-case allowlist variable is re-pointed to
`_gm-materials/session-summaries/rolling_glossary.md`. The top-level skip filter still
drops all `_gm-materials/` files, and only the glossary is re-added — preserving the
invariant that no other private `_gm-materials/` note is indexed. `tier: 2` /
`type: glossary` behaviour is unchanged. Because the glossary now lives inside
`_gm-materials/`, its links are no longer extracted at all (plus a post-resolution
`_gm-materials` segment guard), so no Pillar 2 path can leak into `catalog.json`
`links_out`/`links_in` or `site.data.markdown_links`.

### Component 4: CLI — `src/oude_mechanismen/cli.py`

* `DEFAULT_GITIGNORE` comment for the legacy glossary line is updated (legacy path);
  the new path is already covered by the wholesale `_gm-materials/` entry.
* `_doctor(fix=True)` gains a migration step: if `.agents/context/rolling_glossary.md`
  exists on disk and the new path does not, move it (creating
  `_gm-materials/session-summaries/` as needed) and report; if both exist, warn and leave
  both (manual merge). In check-only mode (`fix=False`) a legacy glossary warns and fails
  the run (exit 1) without touching disk. A successful move also triggers the
  `catalog.json` rebuild (or an advisory in check-only mode), so `oude lint-wiki` does not
  flag a stale catalogue entry immediately after migration. The existing
  `DERIVED_CACHE_FILES` loop continues to untrack the legacy path from the Git index when
  `--fix` runs.

### Component 5: Docs, skills, templates, changelog

Update path references in `skills/scribe-session/SKILL.md`, `skills/lint-wiki/SKILL.md`,
`AGENTS.md`, `templates/AGENTS.md.template`, `README.md`, `docs/MIGRATION_GUIDE.md`, and add
a `CHANGELOG.md` `[Unreleased]` entry.

## Alternatives Considered

### Alternative A: `_gm-materials/rolling_glossary.md` (top of Pillar 2)

Rejected by maintainer decision: the glossary is session-derived and belongs next to
`_gm-materials/session-summaries/`.

### Alternative B: Keep `.agents/context/` and add it to Obsidian Sync

Rejected: `.agents` is excluded from Obsidian Sync by design (derived caches are
regenerated locally, not synced); making the glossary an exception inside a synced
exclusion is more confusing than moving it into Pillar 2 where sync is the norm.

### Alternative C: Rebuild the glossary as a derived cache from session summaries

Rejected: the glossary is stateful (hand-edited definitions, incremental merges), not
rebuildable from source notes.

## Detailed Implementation Plan

1. `scripts/scribe_session.py` — re-point `ROLLING_GLOSSARY_REL`, docstrings, CLI help.
2. `scripts/lint_wiki.py` — re-point `check_rolling_glossary()` and `rg_resolved`.
3. `scripts/lint_chapter.py` — re-point default `--glossary` path and candidate lookup.
4. `jekyll/_plugins/data_extractor.rb` — re-point `rolling_glossary` allowlist variable.
5. `src/oude_mechanismen/cli.py` — update `DEFAULT_GITIGNORE` comment; add legacy→new
   move migration in `_doctor(fix=True)`.
6. Tests — update `tests/test_scribe_session.py`, `tests/test_lint_wiki.py`,
   `tests/test_cli.py`, `tests/test_tier2.py` expectations; add a doctor-migration test
   (legacy file moved to new path; both-exist case warns without deleting).
7. Docs — `skills/scribe-session/SKILL.md`, `skills/lint-wiki/SKILL.md`, `AGENTS.md`,
   `templates/AGENTS.md.template`, `README.md`, `docs/MIGRATION_GUIDE.md`, `CHANGELOG.md`.

## Verification Plan

* `python3 -m unittest discover -s tests` — green (including new doctor-migration test).
* `ruby -c jekyll/_plugins/data_extractor.rb` — syntax OK.
* CI Markdown heading blank-line check across all scanned files — pass.
* Manual vault smoke: legacy `.agents/context/rolling_glossary.md` present →
  `oude doctor --fix` moves it to `_gm-materials/session-summaries/rolling_glossary.md`;
  `oude scribe --rolling-glossary` writes the new path; `bundle exec jekyll build` indexes
  it at `tier: 2`; `oude lint-wiki` validates the new path.
