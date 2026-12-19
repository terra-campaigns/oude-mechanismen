# EGM Light Review Summary — Design 010 (Tier 3 Unformed Fragments)

* **Author:** `efsalvarenga`
* **Status:** Complete — all findings resolved in the target document
* **Date:** 2026-12-19
* **Target Document:** [010_tier3_unformed_fragments.md](../designs/010_tier3_unformed_fragments.md)
* **Follow-Up Issue:** [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142)

---

## Overview

[010_tier3_unformed_fragments.md](../designs/010_tier3_unformed_fragments.md) underwent a light single-round Elephant-Goldfish Model (EGM) review across four parallel fresh-context Goldfish lenses (`egm-zoom-out`, `egm-design`, `egm-codebase-details`, and `egm-implementation-readiness`). Findings were deduplicated and resolved directly in the target document following maintainer confirmation on schema simplification and zero-index default capture.

## Verdict and Resolutions

**Verdict:** `implement-with-changes` — 5 Blockers, 5 Majors, 4 Nits — all resolved directly in [010_tier3_unformed_fragments.md](../designs/010_tier3_unformed_fragments.md).

### Blockers (resolved)

1. **Broken Obsidian Dataview DQL (`default()` vectorisation and eager `choice()` null error):** Flattened `sources:` to plain strings (`sources AS Sources`), added null-safe `link(default(promoted_to, ""))` on scalar `promoted_to:`, and replaced `WHERE file.name != "_index"` with `file.path != this.file.path AND !startswith(file.name, "_index")` to exclude conflict copies.
2. **`SHELL_OUT_SKILLS` misclassification:** Moved `"capture-fragment"` to `NON_SHELL_OUT_SKILLS` (`tests/test_cli.py`) without `## Sandboxed Terminals`, corrected the `TestSkillHygieneInvariants` rationale, and added `README.md:41, 155` count/note updates.
3. **Overstated Pillar 2 wholesale exclusion:** Reworded Background & Terminology to note the explicit `rolling_glossary.md` (`catalog.json`) and local `lint_wiki.py` (`rulings/`, `rolling_glossary.md`) exceptions whilst confirming `_gm-materials/fragments/` is ignored in full mode.
4. **Missing slug grammar and cross-status clobber risk:** Mandated lowercase ASCII `snake_case` slugs (`^[a-z0-9][a-z0-9_-]*$`), reserved `_index`, required all-status non-clobber filename checks before writing new stubs, and added `*conflict*` file surfacing during scan.
5. **Opt-in image path contract and discard safety:** Pinned kept images to stub-relative inline Markdown embeds under `assets/<slug>_<book_slug>_p<sanitised_page>[_<n>].<ext>` preserving original extensions, added inline-attachment fallback (no dangling links), clarified non-deletion safety plus Pillar 1 warning, and noted Obsidian Sync 5 MB limits and per-host image sync.

### Majors (resolved)

1. **3-state upward-canon lifecycle:** Collapsed `status` to `unformed | promoted | archived`, reserving `promoted` / `promoted_to:` strictly for graduation into Tier 2 rulings or Tier 1 canon, with unquoted ISO `updated:` dates and file-level status semantics.
2. **Obsidian Properties-UI-safe front matter:** Flattened `sources:` to strings (moving optional `author`/`section` into a `**Source:**` line under `## Clipping`) and removed redundant `type:` and YAGNI `entities:`.
3. **One-way link and copyright guardrails:** Forbade `weave-threads` (`### 3. Discovered tie-ins`) and other skills from writing `_gm-materials/fragments/` links into Pillar 1 notes, and required paraphrasing/adapting Mode A excerpts upon Pillar 1 promotion.
4. **Zero-index capture, scan hygiene, and threshold sensor:** Made capture-time campaign grounding opt-in, added `lookup-context` Tier 1/2 short-circuit + targeted keyword/tag scan over `unformed` + `promoted`, added `prep-session` Step 3 coverage, specified reading through closing `---`, revised Alternative D scan-cost notes, and added a `>50` stub advisory pointing to [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142).
5. **Stacking merge rules and exact touchpoints:** Locked append-only stacking (per-subsection `### Potential Campaign Ties`, deduplicated `tags:`/`sources:`, ~5-item soft cap, page-range and pageless headings), corrected Alternative A's `oude digest --validate` summary, and marked exact `Create`/`Modify` files including `templates/tier1_sources.yml.template` and an ADR 003 addendum.

### Nits (resolved)

Added Mode A non-vision fail-loud and `[illegible]` transcription rules; clarified British English vs verbatim GM/book preservation; pinned CI heading-check globs, full-mode `oude lint-wiki` scope, and a 5-case Dataview verification matrix; and documented mandatory `SKILL.md` front matter and CI fence-toggle hygiene.

## Follow-Up Issue Note

[#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142) tracks deterministic local caching (`_gm-materials/.cache/fragments.json`) once a vault passes 50 fragments; its front-matter field list will reflect the simplified schema (`title`, `status`, `updated`, `summary`, `tags`, `sources`, `promoted_to`) when implemented.
