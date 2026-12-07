# EGM Review Summary — Design 008 (Local Generator Engine)

* **Author:** `efsalvarenga`
* **Status:** Complete — all findings resolved in the target document
* **Date:** 2026-11-28
* **Target Document:** [008_local_generator_engine.md](../designs/008_local_generator_engine.md)

---

## Overview

[008_local_generator_engine.md](../designs/008_local_generator_engine.md) went through EGM
brainstorm (seven Goldfish lenses), drafting, and a consolidated five-stage review
(Stages 5–9: zoom-out + inventive catalyst, comprehension, critic [design/structural/style],
intermediate zoom-out, implementation readiness [implementation-readiness/codebase-details/style]).
Ten reviewer runs in total; individual stage reports were consolidated into this record.

## Verdict and Resolutions

**Verdict:** implement-with-changes. 3 Blockers, 15 Majors, ~15 Nits — all resolved directly
in the target document.

### Blockers (resolved)

1. Emitter writing raw files into `site.dest` from a `Jekyll::Generator` — Jekyll 4.4.1's
   Cleaner deletes them before `write`. Fixed: emitter registers `Jekyll::StaticFile` entries.
2. Missing `safe true` — safe-mode builds (the ADR 001 Actions `pages.yml` target) skip the
   plugin. Fixed: `safe true` declared; Actions-build dependency stated.
3. Symlink inside the allowlisted `systems/generators/` could publish `_gm-materials/`
   content. Fixed: `File.symlink?` rejection plus `File.realpath` containment, with a
   fixture test.

### Majors (resolved)

`{import:...}` now resolved at build time into per-generator JSON with core-side
traversal rejection; zero-migration claim fixed (vaults copy `systems/perchance/` lists
into `systems/generators/` on adoption); tag-strip pre-pass consolidated to the include's
module script with a CI grep against `innerHTML` as the pinned control; `name` validated
(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, `jsonify`, `encodeURIComponent`); incremental render
budgets plus the full numeric edge-case list in the typed-error contract; one seed per page
load with the stream persisting across re-rolls, `#seed=` hash, seed shown with output;
fail-closed parser (out-of-subset constructs raise typed `ParseError`); pytest→unittest
wording fixed; verification plan pinned to the `_write_fixture_vault` e2e harness; missing
files enumerated (`tests/generator_engine.test.mjs`, vectors); error classes completed
(`CircularImport`, `CycleError`, `LoadError`); pyproject rationale corrected; `git add`
before `gem build` noted; hostile24xx defined; re-roll button ownership fixed to the
include.

### Dropped as redundant

The `lint_wiki.py` generator-placement rule and the Python test wrapper shelling out to
Node (CI runs `node --test` once over the shared vectors).

## Traceability

Raw findings were deduplicated into the consolidated report during the review; the
blocker/major lists above carry the full resolution mapping, per the `docs/reviews/`
one-record-per-design convention.
