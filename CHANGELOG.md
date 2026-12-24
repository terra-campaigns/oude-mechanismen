# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [0.12.0] - 2026-12-24

### Added

- **Tier 3 unformed fragments and `capture-fragment` skill — Design 010**:
  - Added `skills/capture-fragment/SKILL.md` (registered in `NON_SHELL_OUT_SKILLS`, zero new Python scripts or CLI subcommands) for capturing single sourcebook-page images (Mode A, vision required with `[illegible]` markers) or fleeting typed ideas (Mode B) into `_gm-materials/fragments/<slug>.md` with flat, Obsidian-Properties-UI-safe YAML front matter, lowercase ASCII `snake_case` slugs, all-status non-clobber checks, append-only stacking, opt-in image retention under `_gm-materials/fragments/assets/` (never deleting GM-owned local files), zero-index capture by default with opt-in grounding, a once-scaffolded null-safe Obsidian Dataview `_index.md`, a 3-state upward-canon lifecycle (`unformed | promoted | archived`), and a `>50` stub advisory pointing to [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142).
  - Updated `skills/prep-session/SKILL.md`, `skills/weave-threads/SKILL.md`, and `skills/lookup-context/SKILL.md` to consult `_gm-materials/fragments/` read-only as an optional secondary Tier 3 source labelled *Tier 3 — Unformed Fragment*, enforcing strict one-way linking out of Pillar 2.
  - Updated `AGENTS.md`, `templates/AGENTS.md.template`, `templates/tier1_sources.yml.template`, `README.md`, and [ADR 003](docs/adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md) to document `_gm-materials/fragments/` and the 12th skill.

## [0.11.0] - 2026-12-07

### Added

- **Pure-Python Tier 1 catalogue builder & auto-refresh (`#129`)**:
  - Added `scripts/catalog.py` (`oude catalog`) compiling `.agents/context/catalog.json` directly from Tier 1 Markdown sources and `_gm-materials/session-summaries/rolling_glossary.md` without Ruby or Jekyll, matching `jekyll/_plugins/data_extractor.rb` field-for-field (`id`, `summary`, `links_out`/`links_in`, `sha`, `tier`, `engine_version`, skipping link extraction for `rolling_glossary.md`, `systems/generators/` exclusion, and preserving existing `generated` timestamps when catalogue content is unchanged).
  - Wired automatic missing/stale `catalog.json` rebuilds into `scripts/transcribe_session.py`, `scripts/scribe_session.py`, and `scripts/tier2.py` CLI (`refresh_on_corrupt=False` so corrupt caches still fail loudly), read-only in-memory fallback (`write=False, announce=False`) into `scripts/audit_coverage.py`, and pure-Python fallback into `oude doctor --fix` (when Bundler is absent), plus `skills/lookup-context/SKILL.md` guidance.

- **Local perchance-style generator engine — Design 008 (`#134`)**:
  - Added `js/oude-generator.mjs`, a dependency-free ES module (`parseLists`, `generate({lhs, rhs}, {rng, loadText})`, typed errors, fail-closed perchance subset, Walker-alias weighted draws, seeded `mulberry32`, depth limit 64, and incremental 10k-expansion/1 MiB budgets).
  - Added the safe Jekyll plugin `jekyll/_plugins/generator_emitter.rb` shipping `/assets/oude/*.js` and per-generator JSON from allowlisted `systems/generators/**` only (hidden/underscore segments skipped, symlinks rejected with `File.realpath` containment, `{import:...}` bundled via `JSON.generate`), and excluded `systems/generators/` from Tier 1 `catalog.json` indexing in `data_extractor.rb`.
  - Added `jekyll/_includes/generator.html` for in-page rendering with a re-roll button, `textContent`-only output after the `<br>`/formatting-tag pre-pass, and `#seed=` support, plus `node --test` vector tests and a CI DOM-sink grep guard.
  - Scaffolded and existing vaults keep `systems/generators/` out of the published site and Tier 1 indexing: added the `_config.yml` exclude to `templates/jekyll/_config.yml.template`, `systems/generators` to `templates/tier1_sources.yml.template` `exclude_paths`, and mirrored the exclusion in `scripts/lint_wiki.py` and `scripts/tier2.py` defaults (matching the hardcoded `data_extractor.rb` filter).

### Changed

- **Rolling glossary relocated into Pillar 2 (`#128`)**: `.agents/context/rolling_glossary.md` moved to `_gm-materials/session-summaries/rolling_glossary.md` so encrypted Obsidian Sync replicates it between workstations (ADR 003; last writer wins on sync conflicts); it stays gitignored via the wholesale `_gm-materials/` entry and is still indexed as the sole `tier: 2` `glossary` entry in `catalog.json`, with its internal links excluded from `catalog.json`/`site.data`. `oude scribe`, `oude lint-wiki`, `lint_chapter.py --glossary`, and the Jekyll `data_extractor.rb` allowlist use the new path; `oude doctor --fix` migrates legacy on-disk/tracked copies and refreshes `catalog.json`. Documented in [Design 009](docs/designs/009_rolling_glossary_pillar2_relocation.md).

### Fixed

- Removed broken cwd-relative script fallbacks (`python3 scripts/...`, `OUDE_MECHANISMEN_DIR`) and stale `ruby --disable-gems _plugins/data_extractor.rb` references from skill docs, replacing them with `oude` CLI commands, `bundle exec jekyll build`, and `oude-mechanismen` RubyGem prose. Documented `agy` (Antigravity CLI) sandbox fallbacks, capability boundaries, read-only `~/.local` subdirectory mounts, and subcommand-scoped allow rules in `README.md`, `docs/MIGRATION_GUIDE.md`, and a shared `## Sandboxed Terminals` note across the ten shell-out skills, backed by skill-hygiene regression tests in `tests/test_cli.py` ([#121](https://github.com/terra-campaigns/oude-mechanismen/issues/121)).

## [0.10.0] - 2026-11-27

### Added

- **Tier 2 rulings & faction-turn engine — Design 006 (`#117`, `#120`, `#123`)**: added the `oude tier2` CLI command and compiler (`scripts/tier2.py`) validating structured GM rulings and faction-turn notes in `_gm-materials/rulings/` (`R-NNN` identifiers, `active | superseded | retracted | promoted` lifecycle, supersession DAG cycle/dangling validation, private actor `opinions` kept out of the compiled index) and compiling `_gm-materials/.cache/tier2.json`; added optional explicit `id:` front-matter indexing in `jekyll/_plugins/data_extractor.rb` (joined at compile time against ruling `entities`/`actors`); added duplicate/invalid `id:` and Tier 2 rulings checks in `scripts/lint_wiki.py`; integrated `oude tier2` and a tree-wide `git ls-files -z -- _gm-materials/` force-add guard in `oude doctor` / `oude doctor --fix`; cut over `transcribe_session.py`, `scribe_session.py`, skills (`lookup-context`, `prep-session`, `scribe-session`, `weave-threads`, `lint-wiki`), and `docs/MIGRATION_GUIDE.md`.
- **Release-cut checklist (`#114`)**: documented the five-step release checklist (including synchronised version files, `Closes #...` issue links on `main` PRs, tagging, and `main` → `develop` back-sync) in `AGENTS.md` §8.

### Changed

- `catalog_sha` in `_gm-materials/.cache/tier2.json` now hashes the canonical `id`→`path` projection of `catalog.json` instead of its raw bytes, so volatile fields (`generated`, `engine_version`, the rewritten `rolling_glossary.md` entry) no longer flag the index stale; id-affecting rebuilds still do (`#120`).
- Retired `templates/decisions.md.template` in favour of structured `_gm-materials/rulings/` notes, retaining a read-only legacy fallback in `transcribe_session.py` when `_gm-materials/rulings/` is absent (`#117`, `#120`).
- **Unified `type` front matter key across Tier 1 notes and Tier 3 digests (`#115`, `#125`)**: aligned Tier 3 digest classification on `type` with vocabulary `index | people | faction | location | creature | artefact | mechanic | table | reference | other` (`person` → `people`, `reference` added); `compile_references()` in `scripts/generate_digests.py` now writes `"type"` only into `.agents/context/references.json` (immediate field rename from `"entity_type"`) and prints a stderr `[WARN]` while omitting `"type"` when absent or invalid; added line-level atomic `oude digest --migrate-type [--dry-run]`, mutually exclusive CLI mode flags (`--dry-run` requires `--migrate-type`), and the `Digest type keys` check in `oude doctor` / `oude doctor --fix`.
- **`.agents/context/references.json` classified as a gitignored derived cache (`#118`)**: kept `.agents/context/references.json` at its existing path and added it to `DERIVED_CACHE_FILES`, `DEFAULT_GITIGNORE`, and `oude doctor` / `oude doctor --fix` untracking guards so private `_gm-materials/digests/` titles and headings are never leaked into public Git repositories; added fresh-clone `oude digest` regeneration guidance across docs and skills and amended Design 004.

### Fixed

- **`.gitignore` trailing-`#` matching in `oude doctor` (`#118`)**: `_has_gitignore_entry()` in `src/oude_mechanismen/cli.py` now follows `gitignore(5)` semantics (ignoring only trailing ASCII spaces and rejecting trailing `# ...` text as literal pattern characters) so lines carrying inline notes cannot produce false-positive privacy checks.
- **Documentation & changelog housekeeping (`#114`, `#123`)**: corrected stale `v0.9.0` version wording in `## [0.9.1]` release notes (`#114`, PR `#116`) and fixed the broken EGM review link in Design 006 (`#123`).

### Deprecated

- **`entity_type` (and value `person`) on Tier 3 digest front matter (`#115`, `#125`)**: `oude digest --validate` emits an indefinite non-fatal `[WARN]` for legacy `entity_type` and redundant `type`+`entity_type` headers until migrated via `oude doctor --fix`.

## [0.9.1] - 2026-11-21

### Fixed

- **Rolling-glossary text reporting and targeted-mode gating (`#102`)**: `render_text_report()` in `scripts/lint_wiki.py` now renders `rolling-glossary` (and any unexpected check keys) in both the summary bullets and findings tables, whilst `lint_wiki()` skips `check_rolling_glossary()` in targeted mode unless `.agents/context/rolling_glossary.md` is explicitly targeted.
- **Pending rolling-glossary placeholder severity (`#103`)**: `check_rolling_glossary()` in `scripts/lint_wiki.py` now reports `- Definition: Pending canonical definition.` generated by `scribe_session.py` as `WARN` rather than `FAIL`, retaining `FAIL` for missing definition lines and canon casing conflicts.
- **Rolling-glossary `.gitignore` and `oude doctor` remediation (`#104`)**: `DEFAULT_GITIGNORE` and `oude doctor` (`--fix`) in `src/oude_mechanismen/cli.py` now include `.agents/context/rolling_glossary.md` alongside `.agents/context/catalog.json` for exclusion checks and `git rm --cached` untracking.
- **Package fallback version and `Gemfile.template` synchronisation (`#105`, `#106`)**: bumped `templates/jekyll/Gemfile.template` to `tag: "v0.9.1"` and `src/oude_mechanismen/__init__.py` fallback to `"0.9.1"` (the pre-release sync target was `v0.9.0`), guarded by a CI version-synchronisation test in `tests/test_cli.py`.
- **Changelog deduplication (`#107`)**: removed the four duplicated `v0.8.0` bullets under `## [0.9.0]` and collapsed the duplicate horizontal rule before `## [0.7.3]`.
- **GM Recap Anchor Ollama stop sequences (`#108`)**: dropped the trailing colon from the GM Recap Anchor entries in `OLLAMA_STOP_SEQUENCES` (and added bare `"### Active Decisions"`) in `scripts/scribe_session.py` so every emitted `### ...` prompt boundary is prefix-matched.
- **Liquid comment block handling in stub detection (`#109`)**: `prose_line_count()` in `scripts/lint_wiki.py` now strips multi-line `{% comment %}...{% endcomment %}` blocks so pure-include/comment notes count as stubs without triggering false `summary is null` warnings.
- **`tier1_sources.yml` exclusions and YAML front matter parsing in `audit_unillustrated_entries()` (`#110`)**: `scripts/audit_coverage.py` now parses `tier1_sources.yml` and note front matter via `yaml.safe_load()`, honours `exclude_paths`, supports `image:` and inline/block `images:` variants, and aligns dynamic `fallback_badge` detection with `jekyll/_includes/connected_to.html`.

## [0.9.0] - 2026-11-21

### Added

- **Route graph audit (`#29`)**: findings on the issue — `.agents/context/route_graph.json` is not redundant (sole consumer: proximity-gap analysis in `oude audit`, live in the `charged` vault); purpose noted in `AGENTS.md`, proximity logic covered by a regression test.

### Removed

- **Template cleanup (`#92`)**: dropped the redundant `gem "webrick"` pin from `templates/jekyll/Gemfile.template` (transitive via `jekyll ~> 4.4.1`), added `"TASKS.md"` to `exclude:` and pruned retired `"sync.sh"` / unscaffolded `"bin"` from `templates/jekyll/_config.yml.template`, and refreshed the stale `_data/` description and legacy runner names in `templates/AGENTS.md.template`.
- **Legacy root scripts removed (`#52` Occam's razor pass)**: deleted deprecated `sync.sh` and `bin/init_vault.sh` (superseded by ADR 001/002 gem + `oude` CLI), their shell-syntax CI step, and `tests/test_init_vault.py` (init behaviour covered by `tests/test_cli.py`, with auto-branch-deletion coverage re-added there); dropped stale per-file version stamps from `jekyll/_includes/`.

### Changed

- **`oude digest --validate` enforces the full `digest-book` SKILL.md invariant set (`#73`)**: FAIL on broken/escaping `related:` frontmatter paths, `[[wikilinks]]` outside code fences, absolute `source_pdf` paths, non-string `pages:`, and `pages:` / `[p. N]` / `[pp. A–B]` citations outside `1..total_pages` when `--manifest` is supplied; WARN on orphan notes unreachable from `_index.md`.
- **`oude audit` summary now counts unillustrated entries (`#21` pilot)**: one `Unillustrated Entries` line with fallback-badge vs missing-image split, so the per-note table no longer reads as the whole signal.

## [0.8.0] - 2026-11-20

### Added

- **New `crosslink-tiers` skill (`#70`, PR `#85`)**: scans Tier 1 notes (`catalog.json`) and Tier 3 digest notes (`references.json` / `_gm-materials/digests/`) for cross-tier related entities and inserts relative Markdown links inside `{% comment %} ... {% endcomment %}` blocks — visible in Obsidian graph view, hidden from the published Jekyll site. `data_extractor.rb` and `lint_wiki.py` gained `_gm-materials`-safe link guards so digest paths never leak into the published catalogue or rendered pages.
- **Python e2e suites + all-content/all-agents architectural evaluation (`#32`, `#34`, PR `#86`)**: `tests/test_e2e_jekyll.py` (real `bundle exec jekyll build` of a fixture vault) and `tests/test_e2e_wheel.py` (`uv build` + clean-venv install outside the checkout, `resolve_asset_dir` checks), wired into the CI `validate` job; `docs/designs/005_all_content_all_agents_architectural_evaluation.md` records the evaluation that confirmed progressive retrieval (`catalog.json`/`references.json`/`lookup-context`) supersedes the legacy `/all-content.html` monolith.
- **Headless integration coverage for the packaged dynamic gem (`#23`; `#34`'s fixture-build and wheel-smoke suites landed separately on `develop`)**: `tests/test_dynamic_gem.rb` (`JekyllHeadlessTest`) builds the gemspec, validates the built `.gem` archive and its isolated scratch-`GEM_HOME` install/load, and runs a headless `jekyll build` of `tests/fixtures/vault/` driven by the installed gem (rendering, in-memory includes, `data_extractor.rb` catalogue). Runs in the CI `validate` job; details in `tests/README.md`.
- **Scribe-session cluster (`#26`, `#27`, `#28`)**: `scripts/scribe_session.py` now supports GM recap anchors (`--recap` or auto-discovered `<slug>_recap.md`, validated schema with level-1 title, injected as a `### GM Recap Anchor:` prompt section that is stripped from outputs like other Tier 0 boundaries), chunked extraction (`--chunk-size` words, sentence-boundary chunks each lint-validated before the next, merged via a link-graph-prioritised pass from the new pure `scripts/link_graph.py` module), and a rolling session add-on glossary (`--rolling-glossary`/`--no-rolling-glossary`; session-new terms derived from the transcript via link-graph candidates, canon titles excluded, merged into `.agents/context/rolling_glossary.md` with dedupe and first-definition-wins conflict resolution). The rolling glossary is indexed into `.agents/context/catalog.json` by `jekyll/_plugins/data_extractor.rb` (type `glossary`, tier 2) for progressive retrieval; both files are gitignored local caches.
- **Linter support (`#26`, `#27`, `#28`)**: `scripts/lint_chapter.py` gains `--chunk` (independent chunk validation via shared `lint_chunk_text`, also called per chunk inside `scribe_session.py`'s chunked passes) and canon name/ledger validation against the rolling glossary (`canon-name-casing` with word boundaries, `ledger-entry-numeric` warnings); `scripts/lint_wiki.py` gains a type-safe `rolling-glossary` check validating definitions and flagging casing conflicts with published catalog titles. `.agents/context/rolling_glossary.md` and `catalog.json` are gitignored local caches.
- **Published-canon delivery policy (package #91: `#20`, `#18`)**: prep-session is documented as paper-notebook-centric delivery with a strict no-read-aloud-boxes rule (#20; no change to scribe input types); episode cross-references must be narrative-anchored markdown links, with `lint_chapter.py` (Gate 1, the episode-authoring lint) emitting a `mechanical-parenthetical` WARN for `(See Episode N)` forms (#18); narrative links are indexed in `catalog.json` via `links_out`/`links_in` as before.

---

## [0.7.3] - 2026-11-20

### Fixed

- **Flat digest stubs no longer co-indexed with nested wikis (`#74`, PR `#79`)**: `compile_references()` in `scripts/generate_digests.py` detects a legacy flat `<slug>.md` left alongside a nested `<slug>/` wiki at any depth, emits `[WARN]` naming both paths, and excludes the stub from `.agents/context/references.json` (the nested wiki supersedes it).
- **Dependabot no longer opens inverted downgrade PRs for the git-pinned engine in campaign vaults (`#76`, PR `#81`)**: vaults scaffold `.github/dependabot.yml` (via `oude init` / `bin/init_vault.sh`) with a bundler `ignore` rule for `oude-mechanismen`; `oude doctor` warns when a git-sourced Gemfile pin lacks the rule and `--fix` adds it idempotently with duplicate-key-safe YAML validation.

### Changed

- **Two-branch release flow (`#77`, PR `#80`, follow-up `#82`)**: `develop` is the integration branch and default PR base for feature/fix work; `main` is release-only (release-cut PRs with `VERSION` bump + dated changelog + `vX.Y.Z` tag after merge). Enforced by active GitHub rulesets (`main-release-only`, `protect-develop`) committed in `.github/rulesets/` and verified by a push-only `rulesets` CI job; CI runs on both branches.

## [0.7.2] - 2026-11-19

### Changed

- **Stage C PDF Extraction Calibration & Image XObject Telemetry (`#49`)**:
  - Raised default `--min-chars-per-page` in `scripts/generate_digests.py` from `80` to `160` (`DEFAULT_MIN_CHARS_PER_PAGE`) and added `auto`-mode fallback for sparse image-heavy pages (`< 2 * min_chars_per_page` with large `/Image` XObjects).
  - Added non-decoding `/Resources /XObject` inspection (`_count_xobject_images`, `_page_image_stats`) emitting `image_count`, `has_large_images`, and `large_image_pages` per slice in `manifest.json`, plus `[INFO] text slices with large images:` telemetry in `oude digest --validate --manifest`.
  - Updated `skills/digest-book/SKILL.md` to prioritise text slices with `has_large_images: true` / `large_image_pages` during the visual quality-gate pass.

### Removed

- **Legacy `/all-content.html` Monolithic LLM Dump Retired (`#25`, `#35`, refs `#32`, `#34`)**:
  - Removed `jekyll/all-content.md` and `jekyll/_plugins/llm_content.rb` (`raw_markdown` Liquid filter and `Jekyll::LlmContentGenerator`) in favour of progressive retrieval (`catalog.json`, `references.json`, and `lookup-context`), along with the `lib/oude_mechanismen.rb` require, `pyproject.toml` `force-include`, and `LAYOUT_EXEMPT` entry in `scripts/lint_wiki.py`.
  - Updated `oude doctor` (`--fix`) in `src/oude_mechanismen/cli.py` to unconditionally flag and remove deprecated root `all-content.md` files (alongside `_plugins/llm_content.rb`) in downstream vaults, and reconciled `AGENTS.md`, `docs/DYNAMIC_GEM.md`, `docs/MIGRATION_GUIDE.md`, and Design 002.

### Fixed

- **Book-Level Digest Category Inference & `digest-book` Skill Gates (`#66`, `#67`, PR `#71`)**:
  - `scripts/generate_digests.py` honours an explicit `category:` YAML frontmatter field first, resolves book-level category for nested digest wikis from `_index.md` frontmatter (`category:`/`source_pdf:`) and the top-level `<source>` folder slug instead of keyword-matching leaf filenames (preventing misclassification of e.g. `locations/floor_5_ai_core.md` as `core_setting`), and retains the stem heuristic for legacy flat `<source>.md` digests (new helpers `_normalise_source_pdf()`, `_infer_digest_category()`, `_load_book_index_meta()`).
  - `skills/digest-book/SKILL.md` expands the Step 1 visual quality gate (prose-concealed mini-maps, per-floor encounter tables, icon-keyed maps, colour-coded tables), documents retiring legacy flat `<source>.md` summaries during the Step 3 atomic swap, and adds an optional Step 4 zero-context audit against `manifest.json`.

---

## [0.7.1] - 2026-11-19

### Changed

- **Stop Versioning Derived `.agents/context/catalog.json` (`#64`, PR `#68`)**:
  - Added `.agents/context/catalog.json` to `DEFAULT_GITIGNORE` in `src/oude_mechanismen/cli.py` and `bin/init_vault.sh`; updated `oude doctor` (`--fix`) to audit and repair `.gitignore`, and to detect and untrack any git-tracked `catalog.json` via `git rm --cached` whilst preserving the local cache on disk.
  - Updated `oude doctor` and `scripts/lint_wiki.py` (`check_catalogue`) to treat an absent `catalog.json` as an advisory local cache (`WARN` instead of `FAIL` in `lint_wiki.py`, retaining `FAIL` on invalid JSON or `sha` drift when present).
  - Dropped `"lastmod"` from `catalog.json` entries in `jekyll/_plugins/data_extractor.rb` to prevent `git log -1` pre-commit/post-commit timing drift, whilst keeping in-memory `site.data['lastmod']` populated for `jekyll/_includes/image_gallery.html`.
  - Updated `templates/AGENTS.md.template`, `skills/lookup-context/SKILL.md`, `skills/lint-wiki/SKILL.md`, `docs/MIGRATION_GUIDE.md`, `docs/DYNAMIC_GEM.md`, `AGENTS.md`, and `README.md` with local-cache and `git rm --cached` migration guidance.

- **ADR 003 Marked Fully Implemented (`#53`, `#17`, PR `#58`)**:
  - Updated status line, §3.5.5/§4 tense, and §5 Phase 3 roadmap checkbox in `docs/adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md` (Phases 1–3, v0.6.0–v0.7.0, PRs `#38`/`#43`/`#47`/`#48`/`#51`; operational acceptance tracked in `#55`).

### Removed

- **Dead Legacy Scaffolding & CI Checks (`#56`, PR `#59`)**:
  - Deleted obsolete `githooks/pre-commit`, `templates/bin/setup.template`, and `templates/skills.json.template`.
  - Removed `.githooks` from `templates/jekyll/_config.yml.template` `exclude:` and dropped the deleted script checks from `.github/workflows/ci.yml`.

### Fixed

- **v0.7.0 Cross-OS Migration & Tooling Bugs (`#60`, PR `#65`)**:
  - **Debian 13 (`bundle3.3`) compatibility**: Added `_find_bundle_cmd()` (`bundle` → `bundle3.3`) in `src/oude_mechanismen/cli.py` and documented `bundle3.3` in `docs/DYNAMIC_GEM.md` and `docs/MIGRATION_GUIDE.md`.
  - **Stale `catalog.json` refresh under `oude doctor --fix`**: Triggered `bundle exec jekyll build` (or `bundle3.3`) whenever `engine_version != __version__`, rather than only when `engine_version` is absent.
  - **`scripts/lint_wiki.py` image & `nav_exclude` handling**: `check_unused_images` skips hidden dotfiles/dot-directories under `imgs/` (such as `.DS_Store`) and counts `_config.yml` `logo` and `favicon_ico` paths as referenced; `check_front_matter` exempts `nav_exclude: true` pages from the `parent:` requirement.
  - **`jekyll/_plugins/data_extractor.rb` timestamp churn**: Added a `path` tie-breaker to `sorted_entries` and compared the JSON-normalised catalogue payload (excluding `"generated"`) against existing `catalog.json` so YAML `Date`/`Time` values no longer trigger spurious rewrites.
  - **Obsidian Sync & Bundler guidance**: Documented configuring Bundler outside Obsidian Sync vaults (`~/.local/share/bundle/<campaign>`) and applying `ob sync-config --configs "" --file-types image,audio,video,pdf --excluded-folders ...` before the first `ob sync` in `docs/MIGRATION_GUIDE.md` / `docs/DYNAMIC_GEM.md`, and added an advisory `vendor/` warning in `oude doctor`.

---

## [0.7.0] - 2026-11-18

### Added

- **Stage C Hybrid PDF Extraction, Validation & `skills/digest-book/` (Design 004, `#45`)**:
  - `scripts/generate_digests.py` gained `oude digest --extract <PDF_PATH>` (`--format auto|text|pdf`, `--out-dir`, `--max-depth`, `--chunk-pages`, `--pdf-slice-pages`, `--max-bytes`, `--min-chars-per-page`, `--pages RANGES`) emitting bounded page-tagged slices plus `manifest.json`, with outline/chunk-window splitting, recursive halving, newline line-split for oversized single pages, and per-page low-density `.pdf` auto-fallback; `--pages` re-extracts flagged page ranges in a chosen format and rebuilds the manifest for the whole book (stale slices pruned). `oude digest --validate [DIGEST_DIR]` enforces hard invariants (YAML frontmatter schema with `tier: 3` and `entity_type`, blank line after every heading, resolvable in-repo relative links) with `file:line:` diagnostics and non-fatal fallback telemetry via `--manifest`; `compile_references()` now copies the optional `source` frontmatter field into `references.json`.
  - New harness-agnostic `skills/digest-book/SKILL.md` (manifest-driven synthesis, priority-order folder classification, atomic staged replace, dense-table spot-checking guidance); `skills/lookup-context/SKILL.md` documents the 3-hop digest navigation and `source` matching.
  - Programmatic `pypdf.PdfWriter` synthetic-PDF tests cover extraction modes, chunking, line-split, auto-fallback, validation failures, and `source` parity.
  - Empirically validated against *BF1 Morgansfort* (r26, 70 pages → 14 slices: 13 text + 1 `.pdf` auto-fallback for the 0-char cover page, max text slice 35,519 B) and *Eclipse Phase 1st Edition* core (3rd printing, 402 pages → 141 slices: 139 text + 2 `.pdf` fallbacks, max text slice 37,955 B): full page coverage including pre-outline front matter, all text slices ≤ `--max-bytes`, `--validate` exit 0, portable basename `source_pdf` / relative `digest_path` only in `references.json`. A full hosted judge sweep of all 152 text slices (alternative model, user-directed) found **25% of EP slices two-column interleaved** (105 pages) vs 15% of BF1 — those EP ranges were re-extracted via `--pages … --format pdf` (all 105 now `.pdf`, coverage still 402/402). PyMuPDF cross-parser agreement: median token-Jaccard 0.997–1.0 on 25 sampled pages per book. `skills/digest-book/` documents this interleaving quality-gate pass.

- **Stage D Reconciled Migration, Gem Docs & Legacy Plumbing Cleanup (Design 004, `#46`, closes `#22`)**: new `docs/MIGRATION_GUIDE.md` and `docs/DYNAMIC_GEM.md` (linked from `AGENTS.md` / `README.md`); `README.md` and `AGENTS.md` onboarding/update flows reconciled with zero-clone `uv` / `oude` CLI and gem usage; `sync.sh` deprecated and `MANAGED_FILES` emptied (`templates/runners/` deleted); `bin/init_vault.sh` deprecated in favour of `oude init` and aligned with `_gm-materials/` exclusions; `lib/oude_mechanismen/version.rb` fallback and `templates/jekyll/Gemfile.template` tag updated; CI heading check covers `docs/**/*.md`.

- **Deterministic Wiki Linter (`scripts/lint_wiki.py`, `oude lint-wiki`, `#19`)**:
  - New Gate 3 CLI offloading all structural wiki checks from the LLM-based `lint-wiki` skill: dead internal links, orphan pages, empty stubs, unused images, deprecated `hooks:` front matter, `catalog.json` catalogue health (sha drift, unindexed/stale notes, null summaries), missing `title`/`parent` front matter, and duplicate titles.
  - Text and `--format json` machine-readable reports, targeted path scanning (file-level checks only), `--root`, and `--strict` (WARN becomes exit 1); exit 1 on FAIL findings, 2 on usage errors.
  - Registered `lint-wiki` pass-through in `src/oude_mechanismen/cli.py`, added runner template `templates/runners/lint_wiki.py.template` to `sync.sh` `MANAGED_FILES` (pre-sync distribution), added a non-fatal Gate 3 smoke check to `bin/init_vault.sh`, rewrote `skills/lint-wiki/SKILL.md` to run and interpret the CLI, and added `tests/test_lint_wiki.py` (34 tests).

### Changed

- **Phase 2 Zero-Wrapper LAN Preview & ADR 003 Amendment (Design 004 Stage B, `#44`)**:
  - Amended `docs/adr/003_dual_workstation_topology_and_semantic_wiki_ingestion.md` (§2 Layer 4, §3.4, §3.5, §4, §5): dropped the planned `oude serve` wrapper and `_config_dev.yml` overlay in favour of pre-flight `oude doctor` plus `bundle exec jekyll serve --host 0.0.0.0 --port 4000 --livereload --baseurl ""` (`use_wsrv` stays disabled outside `JEKYLL_ENV=production`), and `oude digest` + `skills/digest-book/` replacing `oude digest-deep`.
  - Updated `README.md` quickstart: `oude init` instead of `./sync.sh --init`, `_gm-materials/` instead of `_sessions/` / `_digests/`, pre-serve `oude doctor`, and LAN preview at `http://artemis.local:4000` (avahi-daemon) with non-mDNS IP fallback.
  - Marked Design 004 status as Accepted.

### Fixed

- **`scripts/lint_wiki.py` (PR #50 external review)**: exempt top-level section `index.md` pages (`has_children`) from the `parent:` requirement and the stub check; skip fenced code blocks, front matter, and Liquid `{{ }}` targets when scanning links; exempt `imgs/badges/` fallback badges from the unused-image check; apply `exclude_paths` when expanding directories in targeted mode and list `duplicate-title` under `checks_skipped` there; register `lint_wiki.py` in `LEGACY_RUNNER_SCRIPTS` so `oude doctor --fix` prunes the runner; British spelling (`artefact`) in `skills/lint-wiki/SKILL.md`.
- **`scripts/generate_digests.py` (PR #48 Gatekeeper & Occam's razor reviews)**: `validate_digests()` accepts relative links inside external `<out-dir>/staged/<source>/` directories, reports accurate `file:line:` numbers, rejects empty/comment-only frontmatter and empty digest directories, runs in a single pass over Markdown lines (skipping fenced code blocks, supporting link titles and `%20` paths), and aggregates `auto-fallback` telemetry by reason prefix; `_split_single_page()` reserves part-marker bytes upfront so no characters are silently truncated; `extract_pdf()` preserves prior `--pages` overrides from `manifest.json`, evaluates density for `--pages --format auto`, emits slices monotonically in page order, validates `--pages` syntax/bounds, skips text sizing in pure `--format pdf` mode, and shares `_portable_source_pdf()` with `scaffold_digest()`; `_span_bytes()` includes `--- Page N ---` marker overhead; `skills/digest-book/SKILL.md` stages sibling temp copies directly under `_gm-materials/`. Regression tests added (192 tests OK).

- **Phase 1 Hygiene & Google Drive Decoupling (Design 004 Stage A, `#36`, `#37`, `#39`)**:
  - Updated `resolve_unindexed_file_action()` in `scripts/audit_coverage.py` to suggest `oude digest --scaffold "{rel}"` instead of the deleted `.agents/scripts/generate_digests.py`, aligned `resolve_drive_dir()` with `yaml.safe_load()` and loud error propagation, and removed obsolete Google Drive phrasing.
  - Propagated non-YAML read failures (`OSError`, `UnicodeDecodeError`) in `find_drive_dir()` (`scripts/transcribe_session.py`, `scripts/generate_digests.py`) instead of silently falling back to `repo_root`.
  - Updated `_has_jekyll_exclude()`, `_has_jekyll_plugin()`, and `_append_jekyll_list_item()` in `src/oude_mechanismen/cli.py` to tolerate CRLF (`\r\n`) line endings and blank/comment lines inside YAML list blocks.
  - Replaced the deleted `_plugins/data_extractor.rb` instruction in `templates/AGENTS.md.template` with `bundle exec jekyll build` / `oude doctor --fix`, and clarified `drive_dir: .` as the portable repository-root default in `templates/tier1_sources.yml.template`.
  - Guarded `compile_references()` in `scripts/generate_digests.py` against slicing Markdown thematic breaks (`---`) when frontmatter is absent or non-mapping, removed `rpg_root` (`drive_dir.parents[1]`) and `find_pdf()` (`drive_dir.rglob("*.pdf")`), and updated `scaffold_digest()` to resolve explicit `<PDF_PATH>` arguments with portable `source_pdf` identifiers (`--source-pdf`).

## [0.6.0] - 2026-11-15

### Added

- **Unified `_gm-materials/` Root & Four-Layer Exclusion (ADR 003 Phase 1, PR #38)**:
  - Consolidated Pillar 2 private GM artefacts under `<drive_dir>/_gm-materials/` (`session-summaries/`, `session-preps/`, `digests/`), defaulting `drive_dir: .` in `templates/tier1_sources.yml.template`.
  - Enforced four-layer exclusion across `DEFAULT_GITIGNORE` / `sync.sh`, `templates/jekyll/_config.yml.template`, `jekyll/_plugins/data_extractor.rb` (`_gm-materials/` filter), and `oude doctor` / `oude doctor --fix` (with CRLF `.gitignore` tolerance and shared `_append_jekyll_list_item` helper).

- **Recursive Reference Indexing & Frontmatter Metadata (`scripts/generate_digests.py`)**:
  - Updated `compile_references()` to recursively index `_gm-materials/digests/**/*.md` with collision-free relative slugs (`<source>/<rel_path>`) whilst preserving bare `<slug>` identifiers for root-level flat digests.
  - Added optional YAML frontmatter parsing (`entity_type`, `pages`, `tags`, `title`, `source_pdf`) with `[WARN]` fallback on malformed/non-mapping headers, `--clean-headings` isolation from frontmatter blocks, exact section line offsets, and portable POSIX relative `source_pdf` normalisation.

- **Normalised `drive_dir` Resolution & Tooling Alignment**:
  - Harmonised `find_drive_dir()` (`scripts/generate_digests.py`, `scripts/transcribe_session.py`) and `resolve_drive_dir()` (`scripts/audit_coverage.py`) to resolve relative paths against `repo_root`, validate `is_dir()`, strip inline YAML comments without multiline spillover, and fall back to `repo_root.resolve()`.
  - Updated `scripts/audit_coverage.py`, `scripts/scribe_session.py`, `AGENTS.md`, `templates/AGENTS.md.template`, and skills (`add-chapter`, `lookup-context`, `prep-session`, `scribe-session`) to target `_gm-materials/` subdirectories.
  - Added comprehensive unit test suites in `tests/test_generate_digests.py`, `tests/test_audit_coverage.py`, `tests/test_cli.py`, and `tests/test_transcribe_session.py` (`111 passed, 45 subtests passed`).

## [0.5.3] - 2026-11-12

### Added

- **Dynamic LLM Context Generation (`jekyll/_plugins/llm_content.rb`)**:
  - Added `Jekyll::LlmContentPage` and `Jekyll::LlmContentGenerator` to dynamically synthesise `/all-content.html` without requiring a root `all-content.md` in campaign vaults, yielding automatically if a vault supplies its own override.
  - Force-included `jekyll/_includes` and `jekyll/all-content.md` in `pyproject.toml` wheel builds.

- **Self-Healing Doctor Remediation (`oude doctor --fix` in `src/oude_mechanismen/cli.py`)**:
  - Detects and prunes shadowing duplicate includes in `_includes/`, obsolete runner scripts in `.agents/scripts/`, deprecated `.agents/.engine-version` stamp files (`is_file()` guarded), and unmodified root `all-content.md` files (with CRLF/LF normalisation and missing-asset guards). Issues #13, #14, #15, #16.
  - Extracted `_has_jekyll_plugin`, `_format_inline_plugin_list`, and `_append_jekyll_plugin` helpers so `_config.yml` `plugins:` detection and `--fix` injection support inline YAML sequences, quoted entries, trailing commas/comments, empty files, and token-boundary checks without duplicating keys.
  - Updated engine-version mismatch checks against `catalog.json` to emit advisory warnings.

- **Process, Documentation & Verification**:
  - Retired `TASKS.md` (migrated backlog to GitHub Issues #13–#30, #34–#35) and updated `.github/workflows/ci.yml` heading lint scope.
  - Authored `docs/designs/002_doctor_remediation_and_dynamic_llm_content.md` (status: `Implemented`) and updated `README.md`, `AGENTS.md`, `bin/init_vault.sh`, `sync.sh`, and `templates/runners/README.md`.
  - Expanded `tests/test_cli.py` to cover all remediation rules, inline/quoted YAML plugin handling, CRLF normalisation, missing bundled templates, and asset resolution (89 tests passing, 1 skipped on hosts without Ruby).

---

## [0.5.2] - 2026-11-11

### Fixed

- **Doctor Diagnostic Precision & Occam's Razor Simplification**:
  - Anchored `_config.yml` plugin detection and insertion regexes (`r"(?m)^[ \t]*-[ \t]*oude-mechanismen\b"`, `r"(?m)^(plugins:[ \t]*\n)"`) to prevent false positives from commented-out lines.
  - Eliminated duplicate file and plugin checks in `oude doctor`, consolidating terminal output into a single coherent diagnostic flow.
  - Enforced read-only invariant in `oude doctor` by gating empty `_plugins/` directory cleanup strictly behind `--fix`.
  - Removed dead unreachable code in `_register_skills_path()` and cleaned up trailing whitespace.
  - Ensured `templates/bin/setup.template` executes within the vault root directory via `cd "$REPO_ROOT"`.

---

## [0.5.1] - 2026-11-11

### Added

- **Self-Healing Diagnostics & Automated Vault Remediation (`oude doctor --fix`)**:
  - Enhanced `oude doctor` to validate `oude-mechanismen` plugin activation in `_config.yml` and detect legacy files (`_plugins/data_extractor.rb`, `_plugins/llm_content.rb`, `.agents/venv`) from pre-ADR 001/002 synchronisation.
  - Added `--fix` flag to `oude doctor` to automatically inject `- oude-mechanismen` under `plugins:`, prune legacy shadowing files and `.agents/venv`, and rebuild stale `catalog.json` via `bundle exec jekyll build`.
  - Simplified `templates/bin/setup.template` by removing obsolete local clone searches and per-vault virtual environment creation.
  - Added unit test coverage in `tests/test_cli.py` and dynamic version assertions in `tests/test_init_vault.py`.

---

## [0.5.0] - 2026-11-10

### Added

- **Cross-Vault Python Tooling & Zero-Clone CLI Distribution via Astral `uv` (ADR 002)**:
  - Authored and formally proposed [ADR 002](docs/adr/002_python_cli_distribution_uv.md) establishing zero-clone engine distribution and decoupling procedural tooling from local repository clones.
  - Packaged `oude-mechanismen` with modern Python standards via `pyproject.toml` (`hatchling` backend, Python bounds `>=3.11`, single source of truth versioning bound to `VERSION`).
  - Implemented unified console entrypoint `oude` (`src/oude_mechanismen/cli.py` and `src/oude_mechanismen/__init__.py`) supporting `init`, `install-skills`, `doctor`, and pass-through execution of bundled scripts (`lint`, `audit`, `digest`, `harvest`, `filter`, `transcribe`, `scribe`, `benchmark`).
  - Added dual-mode asset resolution (`_resolve_asset_dir`) supporting both editable git checkouts and isolated wheel distributions installed via `uv tool`.
  - Added global skills synchronisation (`oude install-skills`) into XDG data directory `~/.local/share/oude-mechanismen/skills` with idempotent registration in `~/.gemini/config/skills.json`.
  - Consolidated `skills/illustrate-entry/scripts/art_filter.py` into `scripts/art_filter.py` and simplified the import in `scripts/harvest_archival.py`.
  - Added PEP 723 `# /// script` metadata blocks to standalone scripts with third-party dependencies (`art_filter.py`, `generate_digests.py`, `harvest_archival.py`, `transcribe_session.py`).
  - Updated procedural skills (`skills/add-chapter/SKILL.md`, `skills/illustrate-entry/SKILL.md`, `skills/scribe-session/SKILL.md`) and `templates/AGENTS.md.template` to invoke `oude <subcommand>` rather than local script paths.
  - Added corrupt configuration backup protection in `_load_gemini_skills_config()` preventing data loss upon invalid `skills.json`.
  - Added comprehensive automated unit test suite in `tests/test_cli.py` (9 test cases, 67 tests passing across entire suite).
  - Extended CI workflow (`.github/workflows/ci.yml`) with Astral `uv` setup, wheel packaging validation, and CLI execution tests.

---

## [0.4.1] - 2026-11-10

### Added

- **Enforced Automatic Branch Deletion on Merge**:
  - Updated `bin/init_vault.sh` to opportunistically enable `gh repo edit --delete-branch-on-merge` when target repositories possess a configured GitHub remote.
  - Added `## Agent Behaviour` to `templates/AGENTS.md.template` enshrining the Branch Lifecycle invariant and mandatory post-merge local branch cleanup.
  - Added Section 7 (`## 7. Git Hygiene & Branch Lifecycle`) to `AGENTS.md`.
  - Added explicit post-merge local branch cleanup instructions (`git checkout main && git pull`, `git branch -d <branch>`, `git fetch --prune`) to procedural skills (`skills/add-chapter/SKILL.md`, `skills/scribe-session/SKILL.md`, and `skills/add-character/SKILL.md`).
  - Added automated unit test coverage in `tests/test_init_vault.py` verifying opportunistic remote branch deletion.

---

## [0.4.0] - 2026-11-09

### Added

- **Dynamic Decoupled Jekyll Gem Architecture (ADR 001)**:
  - Packaged `oude-mechanismen` as a native Jekyll plugin RubyGem (`oude-mechanismen.gemspec` and `lib/oude_mechanismen.rb`) serving plugins and in-memory Liquid includes (`_includes/`) via Jekyll's `site.includes_load_paths` hook (`:site, :after_reset`), eliminating the need to copy engine templates into downstream campaign repositories.
  - Added `lib/oude_mechanismen/version.rb` dynamically bound to root `VERSION` file (`0.4.0`) and `lib/oude-mechanismen.rb` compatibility shim for Bundler/Jekyll plugin discovery.
  - Updated `jekyll/_plugins/data_extractor.rb` to stamp `"engine_version": "0.4.0"` into `.agents/context/catalog.json` and automatically invalidate the build cache whenever the engine version changes.
  - Implemented `bin/init_vault.sh` (63 lines), an idempotent, declarative campaign vault bootstrapper replacing continuous file synchronisation (`sync.sh`) with one-time starter scaffolding (`cp -n`).
  - Updated starter templates (`templates/jekyll/Gemfile.template`, `templates/jekyll/_config.yml.template`) to declare `gem "oude-mechanismen", git: "https://github.com/terra-campaigns/oude-mechanismen.git", tag: "v0.4.0"` and registered `oude-mechanismen` under `plugins:`.
  - Authored and committed [ADR 001](docs/adr/001_dynamic_engine_vs_sync_distribution.md) formalising the Hybrid Decoupled Architecture, versioning policy, and Git pre-commit hook elimination.
  - Added automated unit test suite in `tests/test_init_vault.py` covering directory topology, template scaffolding, no-clobber idempotence, and Ruby gem version binding.
  - Extended CI workflow (`.github/workflows/ci.yml`) to validate `bin/init_vault.sh` (`bash -n` and `shellcheck`), Ruby module syntax, and automated `gem build`.

- **The Archival Scriptorium (`scripts/harvest_archival.py`)**:
  - Implemented headless cultural asset excavator querying keyless open-access collections (Wikimedia Commons Action API and The Metropolitan Museum of Art Open Access API).
  - Implemented anti-AI lexical filtering across categories and descriptions, and machine-readable rights validation (`CC0`, `Public domain`, `CC BY`).
  - Added semantic query expansion via local Ollama (`qwen2.5:14b`), translating campaign entities into pre-20th-century historical museum terms with deterministic fallback.
  - Added note-relative image path calculation (`../../imgs/gallery/<slug>.jpg`) ensuring full compatibility with Jekyll's `_plugins/data_extractor.rb` and bidirectional gallery indexing.
  - Added theme-compliant HTML attribution generation (`<a href="..." target="_blank" rel="noopener noreferrer">...</a>`) for `footer_content:`.
  - Added multi-preset graphic-novel variant styling via `scripts/art_filter.py` and automated disk cleanup of unselected candidate assets.
  - Added downstream runner `templates/runners/harvest_archival.py.template` and registered in `sync.sh`'s `MANAGED_FILES`.
  - Added comprehensive automated unit test suite in `tests/test_harvest_archival.py` with 28 tests passing in 0.003s.

- **Vault Gap Coverage Extension (`scripts/audit_coverage.py --unillustrated`)**:
  - Added `--unillustrated` flag to `scripts/audit_coverage.py`, scanning campaign markdown notes across included paths to identify entries lacking `images:` or displaying fallback geometric badges (`/imgs/badges/`).
  - Added JSON export and markdown table reporting for discovery sweeps.

---

## [0.3.0] - 2026-11-08

### Added

- **Deterministic Chapter Prose Architecture Linter (`scripts/lint_chapter.py`)**:
  - Implemented static verification of the **2-4 Framework** (2–4 headings, 2–4 paragraphs per heading, 2–4 sentences per paragraph, and one sentence per line cadence).
  - Built-in noise masking preserving exact line numbering across YAML front matter, Jekyll Liquid includes/comments, Obsidian Dataview blocks, and HTML comments.
  - Sentence boundary disambiguation supporting abbreviations (`e.g.`, `i.e.`, `Dr.`, `vs.`, military ranks), uppercase initials, decimals, and dialogue attributions (e.g. `"You unfixed me!" he says.`).
  - Dual parallel section support for bilingual campaigns (`English version below`, Portuguese on top, horizontal rule `---`, British English on bottom).
  - CLI output formats for human inspection (`--format text`) and agent consumption (`--format json`).
  - Added runner template `templates/runners/lint_chapter.py.template` and registered in `sync.sh`'s `MANAGED_FILES` array.

- **Mandatory 3-Gate Pre-Publishing Protocol (`skills/add-chapter/SKILL.md`)**:
  - Formalised three publication quality gates: Gate 1 (Prose Architecture via `scripts/lint_chapter.py`), Gate 2 (Tone & Voice Calibration via `review-style`), and Gate 3 (Wiki & Asset Integrity via `lint-wiki`).
  - Codified the standardised Pre-Publishing Readiness Scorecard for agent reporting.
  - Restricted full 3-Gate execution strictly to pre-PR drafting and pre-final-review checkpoints to prevent LLM token burn on routine intermediate commits.

- **Pre-Publishing Policy Invariants (`AGENTS.md` & `templates/AGENTS.md.template`)**:
  - Enshrined the operational invariant prohibiting agents from declaring publication readiness on the basis of Git, CI, or Jekyll build status alone without executing the 3-Gate Audit.

- **Automated Unit Test Suite (`tests/test_lint_chapter.py`)**:
  - Authored 10 unit tests covering compliant monolingual, compliant bilingual, heading violations, paragraph count violations, sentence count violations, inline cadence violations, noise masking line preservation, abbreviation disambiguation, and JSON serialisation.

### Removed

- **Legacy Interactive Filter Studio**:
  - Removed `skills/illustrate-entry/resources/filter_studio.html` and deleted the HTML generator block from `skills/illustrate-entry/scripts/art_filter.py`, simplifying image curation into a clean, 100% chat-native pair-programming workflow.
  - Rewrote Step 3 of `skills/illustrate-entry/SKILL.md` to focus on direct in-chat curated candidate showcase and selection.
  - Pruned obsolete filter studio references from `AGENTS.md` and `README.md`.

### Fixed

- **Session Slug Date Regex Boundary**:
  - Fixed regex in `scripts/scribe_session.py` (`resolve_session_metadata`) from `r"^(\d{4}-\d{2}-\d{2})\b"` to `r"^(\d{4}-\d{2}-\d{2})(?:[_\b]|$)"`, ensuring session slugs with underscore suffixes (`YYYY-MM-DD_NNN`) correctly extract the recording date across calendar days.

---

## [0.2.0] - 2026-11-05

### Added

- **Three-Tier Storage Separation & Privacy Air-Gap**:
  - Implemented local disk air-gap resolution (`~/Private/rpg-sessions/<campaign>/`) in `scripts/transcribe_session.py` and `scripts/scribe_session.py`, completely excluding raw table audio and verbatim speech transcripts from Git and Google Drive for player privacy.
  - Formalised Google Drive `<drive_dir>/_sessions/` (`<slug>_session_notes.md`, `<slug>_prep.md`, `<slug>_glossary.md`) as active Tier 2 Canon across `AGENTS.md`, `templates/AGENTS.md.template`, and `skills/lookup-context/SKILL.md`.
  - Added `--airgap-dir` CLI override and `RPG_SESSIONS_DIR` environment variable support.
  - Added automated unit and integration test suite in `tests/test_transcribe_session.py`.

- **Decomposed Local Two-Pass Extraction (Pass 2A & Pass 2B)**:
  - Decomposed Ollama extraction over Tier 0 transcripts in `scripts/scribe_session.py` into Pass 2A (tactical facts, combat actions, damage, mechanical rolls, wounds, and economy ledger) and Pass 2B (sensory textures, environmental grime, acoustics, lighting, odours, and in-character quotes).
  - Emitted `<slug>_tactical_facts.md` and `<slug>_sensory_textures.md` to Google Drive `_sessions/` in completely de-personalised Markdown, clearing the privacy air-gap for Gemini chat orchestration.

- **Objective In-World Observer Notes Synthesis (Pass 2C) & In-Voice Chapter Drafting (Pass 3)**:
  - Updated `skills/scribe-session/SKILL.md` to codify Gemini chat orchestration: merging de-personalised 2A and 2B files into canonical 8-section notes in Google Drive (`<slug>_session_notes.md`) under the Objective In-World Observer perspective (zero player meta-talk, zero boxed read-aloud prose).
  - Codified in-voice chapter drafting adhering to the **2-4 Framework** (2–4 headings, 2–4 paragraphs per heading, 2–4 sentences per paragraph, and one sentence per line) with tone and cadence derived strictly from the target campaign's `AGENTS.md`, supporting ingestion of multiple past chapters for continuity, and bilingual mirror translation.

- **Campaign-Parameterised Character Condition Reconciliation (Pass 4)**:
  - Codified character condition reconciliation as a dedicated chat skill step in `skills/scribe-session/SKILL.md` where Gemini surgically updates `conditions:` lists and declared campaign state markers (e.g. `stress`, `bends`, `charge`, `status`) in `directory/` character YAML front matter, leaving markdown body text byte-for-byte untouched.
  - Documented tracker parameterisation in `templates/AGENTS.md.template`.

- **Local Model Benchmark Runner & Empirical Evaluation**:
  - Authored empirical benchmark harness in `scripts/benchmark_models.py` evaluating candidate local Ollama models on actual session transcripts across Pass 2A and Pass 2B tokens/second and extraction throughput.
  - Completed side-by-side empirical benchmark of `qwen2.5:14b` vs `mistral-nemo:latest` across a 10,313-word multilingual session transcript. Selected `qwen2.5:14b` as the canonical default model for local extraction due to zero repetition loops and superior factual accuracy.

- **Automated Unit Test Suite & CI Execution**:
  - Expanded unit test suite in `tests/test_scribe_session.py` covering fence-aware markdown cleanliness, air-gap prompt-echo stripping, session metadata resolution, optional input auto-discovery, setting-agnostic British English prompts, and weighted benchmark reporting (14/14 tests passing across suite and wired into GitHub Actions CI).

---

## [0.1.0] - 2026-10-25

### Added

- **Procedural Agent Skills**:
  - `lookup-context`: Progressive context retrieval across Tier 1 (published canon), Tier 2 (active rulings), and Tier 3 (reference digests).
  - `lint-wiki`: Automated structural health-checking for orphan pages, broken links, stubs, and catalogue health.
  - `review-style`: Setting tone, cadence, and vocabulary calibration checks based on `AGENTS.md`.
  - `add-chapter`: Canonical session log and chapter authoring with Dataview scaffolding and parent navigation.
  - `add-character`: Character dossier creation for PCs and NPCs with biographical prompts and directory linking.
  - `prep-session`: Guided 8-step GM session preparation procedure.
  - `weave-threads`: Strategic analysis connecting unresolved narrative threads, faction moves, and economic anomalies.
  - `scribe-session`: Single-pass acoustic transcription (Apple Metal GPU Whisper) and dual synthesis (Google Drive GM notes + in-voice chapter log).
  - `illustrate-entry`: Archival public-domain artwork curation, graphic-novel filtering, and interactive slider studio.

- **Jekyll Static Site Engine (`jekyll/`)**:
  - `_plugins/data_extractor.rb`: Native in-memory Jekyll generator compiling `.agents/context/catalog.json`, bidirectional backlinks, and image galleries.
  - `_plugins/llm_content.rb`: Plaintext and structured LLM context generator (`/all-content.html`).
  - `_includes/connected_to.html`: Auto-rendered responsive entity and location galleries with campaign-isolated badge caching.
  - `_includes/header_chapter.md`, `_includes/header_directories.md`, and `_includes/image_gallery.html`.

- **Tooling & Release Infrastructure**:
  - `sync.sh`: Multi-repo synchronisation engine supporting drift detection (`--check`), unified diffs (`--diff`), forced overwrite (`--force`), and new vault initialisation (`--init`).
  - `templates/jekyll/`: Starter Jekyll content templates (`index.md`, `directory/index.md`, `campaigns/index.md`, `systems/index.md`) scaffolded on `--init`.
  - Dynamic discovery path generation for `.agents/skills.json` ensuring seamless skill discovery regardless of clone location.
  - `bin/setup`: Idempotent environment bootstrapper setting up Python virtual environment, dependencies, Git hooks, and verifying catalogue compilation.
  - `resources/filter_studio.html`: Standalone interactive generative UI studio for real-time preset blending, inking, grain, and lens flare placement.
  - GitHub Actions CI workflow verifying Python, Ruby, and Shell script syntax, ShellCheck, and comprehensive Markdown heading spacing rules on push and pull requests.

[Unreleased]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.12.0...HEAD
[0.12.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.7.3...v0.8.0
[0.7.3]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.6.0...v0.7.0
[0.2.0]: https://github.com/terra-campaigns/oude-mechanismen/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/terra-campaigns/oude-mechanismen/releases/tag/v0.1.0
