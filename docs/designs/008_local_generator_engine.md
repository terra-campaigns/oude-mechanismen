# Perchance-Style Local Generator Engine for Campaign Vaults

*   **Author:** `efsalvarenga`
*   **Status:** Approved (efsalvarenga, 2026-11-29 — PR #133 merged to develop)
*   **Review Records:** [006_design_008_egm_review.md](../reviews/006_design_008_egm_review.md)
*   **Date:** 2026-11-28

---

## Overview

`oude-mechanismen` gains a dependency-free, client-side random generator engine that runs
Perchance-style generators (list definitions plus an output template) directly on a campaign
vault's published Jekyll page, with no network dependency at view time and no perchance.org
account. The engine is one vanilla-JavaScript ES module; generator definitions stay in the
campaign vault, keeping the engine generic per AGENTS.md §1.

### Background and Terminology

* **Engine (`oude-mechanismen`):** this repository — the shared procedural tooling, agent
  skills, and Jekyll plugin bundle that parameterises downstream campaign vaults.
* **Campaign vault:** a downstream Git repository that is both an Obsidian vault and a Jekyll
  static website. The live vaults are `charged` and `hostile`.
* **Perchance.org:** a website for text/list-based random generators. Its engine is
  closed-source and runs in the browser; generators on it are forkable and shareable.
* **hostile24xx:** a 24XX RPG NPC dossier generator hosted on perchance.org
  (`https://perchance.org/hostile24xx`); its list source is the reference for the supported
  subset beyond the vaults' own files.
* **LHS / RHS:** the two halves of a Perchance generator page — the left-hand side holds the
  list definitions, the right-hand side holds the output template. Vault generator files keep
  this convention as `<name>_lhs.md` and `<name>_rhs.md`.
* **ES module:** a JavaScript file using `import`/`export`, loadable in the browser via
  `<script type="module">` and in Node/Bun directly, with no build step.
* **GitHub Pages ("Pages"):** serves only the static output of the vault's own build; vaults
  build via the GitHub Actions `pages.yml` pipeline pinned by ADR 001.
* **Air-gapped:** two distinct senses are in play here — the Tier 0 player-privacy boundary
  (raw session recordings never leave local disk), and "no network at view time" for the
  published site. This design concerns the second sense only.
* **Algorithms:** mulberry32 is the seeded PRNG (not cryptographic — fine for dice, never for
  anything security-relevant); the Walker alias method does O(1) weighted draws after an O(n)
  build; partial Fisher–Yates implements `.selectUnique(n)`.

## The Problem

Campaign vaults currently depend on perchance.org to run character and NPC generators: the
`charged` vault keeps its generator lists in `systems/perchance/`, and hostile24xx-style
dossiers run on perchance.org itself. That means a network dependency at view time, output
that cannot be rendered inside the vault's own site, a closed-source engine whose syntax we
do not control, and no way to guarantee the site still works if the external service changes
or goes away. The GM wants the same dot-matrix dossier output (a monospace, retro-printer
text block) rendered in the vault page itself, eventually for all generators.

## Goals

*   Run Perchance-style generators locally in the browser on the static Jekyll vault page,
    rendered in-page as a styled monospace text block, with a re-roll button and an initial
    render on page load.
*   Support the Perchance subset actually in use (the "native format"; canonical list in
    Engine semantics below): indented lists, `^weight` weights, `{1-6}` dice ranges, `[list]`
    references, `[var = expr]` assignment, `.selectOne`, `.selectUnique(n)`, `.joinItems`,
    `{a|b}` alternation, `.upperCase`, sub-list attributes, `+` arithmetic, and
    `{import:local-file}` resolved at build time from local vault files only. Existing vault
    files and generators copied from perchance.org run unmodified, so definitions stay
    shareable with perchance.org in both directions. The parser fails closed: any construct
    outside the subset raises a typed error naming the construct, so local output never
    silently diverges from perchance.org.
*   Keep the engine generic: one host-agnostic module `js/oude-generator.mjs` shipped by the
    gem, with all generator definitions living in the campaign vault.
*   Deliver the module and the vault's generator definitions to the published site through
    the gem (a Jekyll emitter plugin plus a Liquid include), so GitHub Pages serves them.
*   Render vault-authored content safely: text-only rendering, no script execution from
    generator files, no expression evaluation via `eval`.
*   Be robust against hand-edited files: typed errors with file/list/line, cycle detection,
    incrementally enforced render budgets, and a seeded random generator so results are
    reproducible (the seed is shown with the output and can be supplied via `#seed=`).

## Non-Goals

*   Full Perchance syntax compatibility beyond the subset listed above.
*   A Python reimplementation (e.g. PyChance) or calling the Perchance HTTP API / embedding
    perchance.org in an iframe (network dependency at view time).
*   An `oude` CLI wrapper in v1 (deferred by author; when added later it needs runtime
    detection, wheel packaging, a `doctor` check, and CI changes).
*   Rich HTML rendering of vault templates (would need a sanitiser; deferred).
*   Exporting a generated result directly into a Tier 1 wiki note (manual paste for now).

## Technical Plan (Architecture)

### Components

*   `js/oude-generator.mjs` — the single canonical engine file (Create). A host-agnostic ES
    module with no DOM, `process`, or `fs` references at import time. Exports
    `parseLists(lhsText)` and `generate({ lhs, rhs }, { rng, loadText }) → string`, plus
    error classes `ParseError` (carries file/list/line and the unrecognised construct),
    `UndefinedReference`, `CircularImport`, `CycleError`, `RenderBudgetExceeded`, and
    `LoadError`. Hosts inject the RNG (browser: mulberry32 seeded from
    `crypto.getRandomValues` once per page load, with the stream persisting across re-rolls;
    overridable via a `#seed=` URL hash) and a `loadText` function used by any future host.
*   `jekyll/_plugins/generator_emitter.rb` — new `Jekyll::Generator` with `safe true` (Create),
    required from `lib/oude_mechanismen.rb` next to `data_extractor`. It registers
    `Jekyll::StaticFile` entries so Jekyll's own cleaner keeps the emitted assets: the gem's
    `js/*.mjs` copied to `/assets/oude/*.js` (renamed because Pages serves `.js` with a JS
    MIME, which module scripts require), and generator JSON at
    `/assets/oude/generators/<name>.json`. It scans only the allowlisted public directory
    `systems/generators/**` in the vault, skipping hidden and underscore-prefixed segments,
    rejecting symlinks and asserting `File.realpath` containment under the allowlisted
    directory (a symlink into `_gm-materials/` must never be emitted), and resolves
    `{import:...}` at build time into each generator's JSON, so the browser fetches exactly one
    file per generator. Generator definitions are public Tier 1 content by construction; the
    emitter never reads excluded directories such as `_gm-materials/` or `.agents/`. JSON is
    written with `JSON.generate`, never string interpolation. Note: this plugin runs only in
    the ADR 001 Actions `pages.yml` build; a Pages built-in-builder vault would not emit the
    assets.
*   `jekyll/_includes/generator.html` — Liquid include (Create), served in-memory via the
    existing `includes_load_paths` hook. A page opts in with
    `{% include generator.html name="hostile24xx" %}`. The include validates `name` against
    `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, emits the JS-side constant with `{{ name | jsonify }}`,
    and emits a `<pre>`-style container plus the re-roll button (the include owns all DOM; the
    engine stays DOM-free). The module script imports `/assets/oude/oude-generator.js`
    (baseurl-aware), fetches the generator JSON on load with `encodeURIComponent`, renders on
    load and re-rolls on click, and writes output via `textContent` only, after a pre-pass
    owned by this module script that converts `<br>` to newlines and strips the normative
    formatting-tag subset (`b i u p style button` and HTML comments). Import, fetch, and
    JSON-parse failures render a fallback line into the container (also via `textContent`),
    and a `<noscript>` fallback is included. `generate()` failures render the error class name
    and message.
*   Vault-side definition pairs — per generator, `<name>_lhs.md` (lists) and `<name>_rhs.md`
    (plain-text template) under `systems/generators/` in the campaign vault. Adopting a vault
    copies its existing `systems/perchance/` lists into `systems/generators/` (a one-time
    vault-side move; the syntax itself is unchanged). HTML RHS files convert once to
    plain-text templates, by the vault author.

### Data flow

```text
gem build (Actions pages.yml, safe plugins) ──► jekyll/_plugins/generator_emitter.rb
    ├─ registers StaticFile: js/oude-generator.mjs ──► _site/assets/oude/oude-generator.js
    └─ reads vault systems/generators/** (allowlist, no symlinks)
       └─ resolves {import:...} at build time ──► _site/assets/oude/generators/<name>.json
vault page ──► {% include generator.html name="<name>" %}
    └─ module script fetches JSON on load, generate() renders text, re-roll on click
```

### Engine semantics (canonical contract for the evaluator)

*   LHS: `listname` header line, items indented by exactly two spaces (tabs rejected), `^n`
    trailing weight (default 1; `^0` allowed; non-numeric, negative, or huge weights above
    10⁶ are a typed `ParseError`; an all-zero list falls back to uniform), `{a-b}` integer
    dice ranges (lazily evaluated, never materialised; reversed or non-integer ranges are a
    typed error), sub-list attributes as indented `attr = value` lines under an item
    (`EB ^9` followed by `skill = …`), `{import:file}` merged with a namespace prefix
    (`chargedrpg_uvg.bgname`) with cycle detection raising `CircularImport`.
*   RHS: single left-to-right pass with recursive re-evaluation of inserted text; `[list]`
    reference, `[var = expr]` assignment (per-render variable scope, reset each `generate`
    call — but the RNG stream does not reset), comma sequences (each evaluated in order, last
    value wins), `.selectOne`, `.selectUnique(n)` (partial Fisher–Yates, weights apply,
    `n <= 0` or `n > size` is a typed error), `.joinItems(sep)`, `{a|b}` alternation,
    `.upperCase`, attribute access `b.name` (where `b` is an assigned list item), and
    `+ - * /` arithmetic via the hand-rolled parser — never `eval`; division by zero is a
    typed error, not `Infinity`.
*   Safety: cycle detection by reference path (including RHS self-references) raising
    `CycleError`, plus depth limit 64; render budget enforced incrementally — checked per
    expansion (max 10,000) and per output append (max 1 MB) — raising
    `RenderBudgetExceeded`; typed `ParseError` carrying file/list/line for every malformed
    construct, so out-of-subset syntax fails loudly instead of silently diverging from
    perchance.org; rendering is `textContent`-only — CI greps the engine and include for
    `innerHTML`/`outerHTML`/`insertAdjacentHTML` and fails if present.

## Alternatives Considered

### Alternative A: Unofficial Python reimplementation (PyChance)

*   **Pros**: runs server-side, testable from the existing unittest suite.
*   **Cons**: Python-only, so it cannot run in the browser on the published vault page; partial
    syntax coverage we do not need.
*   **Rejected by author:** browser rendering is the primary target, and a Python engine
    cannot serve it.

### Alternative B: Perchance HTTP API or iframe embed of perchance.org

*   **Pros**: zero new code, always current syntax.
*   **Cons**: network dependency at view time; output cannot be styled inside the vault page;
    breaks the local/no-network posture and dies with the external service.
*   **Rejected by author:** network dependency at view time conflicts with the vault's
    local-first operation.

### Alternative C: Divergent "simple native" dialect

*   **Pros**: smallest possible parser, one dialect to learn.
*   **Cons**: forces a one-time rewrite of every existing vault generator file and of
    hostile24xx's list source, and every future generator copied from perchance.org would
    need manual conversion; breaks shareability with perchance.org.
*   **Rejected by author:** would force converting existing files; the used perchance subset
    is adopted as the native format instead (zero syntax migration, shareable both ways).

### Alternative D: `oude` CLI wrapper in v1

*   **Pros**: generation from the terminal without a browser.
*   **Cons**: the CLI is pure Python, so a JS engine behind it adds a node/bun runtime
    dependency, a wheel packaging change, a `doctor` check, and a CI Node step.
*   **Deferred by author:** browser-first; the CLI wrapper may be added later when a terminal
    workflow is actually requested.

---

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `js/oude-generator.mjs` (Create)

*   **Type / Scope**: JavaScript ES module, the engine core.
*   **Proposed Changes**: Exports `parseLists(lhsText)`, `generate({ lhs, rhs }, { rng,
    loadText }) → string`, and the error classes `ParseError`, `UndefinedReference`,
    `CircularImport`, `CycleError`, `RenderBudgetExceeded`, `LoadError`. Implements the
    canonical LHS/RHS semantics above. No DOM/`process`/`fs` at import time; Walker alias
    method for weighted draws; depth limit 64; incremental budgets (10,000 expansions,
    1 MB output). Single dependency-free module.

#### 2. `jekyll/_plugins/generator_emitter.rb` (Create)

*   **Type / Scope**: Ruby `Jekyll::Generator` with `safe true`.
*   **Proposed Changes**: Registers `Jekyll::StaticFile` entries so the cleaner keeps them:
    copies the gem's `js/*.mjs` to `/assets/oude/*.js`, and scans only the allowlisted
    `systems/generators/**` vault directory (skipping hidden/underscore segments, rejecting
    symlinks, asserting `File.realpath` containment), resolving `{import:...}` at build time
    and emitting `assets/oude/generators/<name>.json` via `JSON.generate`. Locates the gem's
    engine root via `Gem.loaded_specs["oude-mechanismen"].full_gem_path`.

#### 3. `jekyll/_includes/generator.html` (Create)

*   **Type / Scope**: Liquid include, served in-memory via the existing `includes_load_paths`
    hook.
*   **Proposed Changes**: `{% include generator.html name="<name>" %}` validates `name`
    against `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, emits the container, the re-roll button, and a
    `<script type="module">` with `{{ name | jsonify }}` and baseurl-aware URLs. The module
    script fetches the generator JSON on load (`encodeURIComponent`), renders on load and
    re-rolls on click, applies the `<br>`→newline + formatting-tag pre-pass, writes via
    `textContent` only, shows the seed (or honours `#seed=`), and renders fallback lines for
    import/fetch/JSON errors and `generate()` errors; includes a `<noscript>` fallback.

#### 4. `lib/oude_mechanismen.rb` (Modify)

*   **Type / Scope**: RubyGem entrypoint.
*   **Proposed Changes**: `require_relative "../jekyll/_plugins/generator_emitter"` alongside
    the existing `data_extractor` require, so the emitter registers for every vault build.

#### 5. `tests/fixtures/generator_vectors.json` (Create)

*   **Type / Scope**: Shared test vectors.
*   **Proposed Changes**: `{ lhs, rhs, seed, expected }` cases covering plain lists, weights
    (including `^0` and all-zero fallback), dice ranges, references, assignment, comma
    sequences, `.selectOne`, `.selectUnique`, `.joinItems`, `{a|b}`, `.upperCase`, sub-list
    attributes, attribute access, arithmetic, imports, and error cases (unknown reference,
    circular import, reference cycle, budget exceeded, traversal import, division by zero,
    bad weight, reversed range).

#### 6. `tests/generator_engine.test.mjs` (Create)

*   **Type / Scope**: Node test-runner file.
*   **Proposed Changes**: `node --test` suite that loads the shared vectors, runs
    `generate()` with mulberry32 at each vector's seed, and asserts byte-identical output and
    the specified error classes.

#### 7. `tests/test_dynamic_gem.rb` (Modify)

*   **Type / Scope**: Ruby minitest over the built gem.
*   **Proposed Changes**: Assert the gem bundles `js/`, `jekyll/_plugins/generator_emitter.rb`,
    and `jekyll/_includes/generator.html`. Note: the gemspec builds `spec.files` from
    `git ls-files`, so new files must be `git add`ed before `gem build` or they are silently
    omitted. Also fix the pre-existing duplicate `lib/oude-mechanismen.rb` assertion at
    lines 62–63.

#### 8. `.github/workflows/ci.yml` (Modify)

*   **Type / Scope**: CI workflow.
*   **Proposed Changes**: Add a `setup-node` step running `node --test tests/generator_engine.test.mjs`
    (the existing `validate` job sets up no Node runtime), plus a grep step failing on
    `innerHTML`/`outerHTML`/`insertAdjacentHTML` in `js/` and `jekyll/_includes/`.

#### 9. `CHANGELOG.md` (Modify)

*   **Type / Scope**: Changelog.
*   **Proposed Changes**: One entry under `## [Unreleased]` describing the local generator
    engine. No `VERSION` bump on the feature branch.

#### 10. This document, `docs/designs/008_local_generator_engine.md` (Create)

*   **Type / Scope**: This design document.

### Dropped during review

*   A `scripts/lint_wiki.py` rule rejecting generator files under `_gm-materials/`: redundant —
    the linter already skips those segments and the emitter never reads them.
*   A Python unittest wrapper shelling out to `node`/`bun`: with the CI Node step above, a
    second runner would execute the same vectors twice; `node --test` is the single runner.

### Not touched (and why)

*   `pyproject.toml`: its wheel `force-include` already exists and is load-bearing; `js/` is
    added there only when the deferred `oude` CLI wrapper (Alternative D) is built.
*   `src/oude_mechanismen/cli.py`: no CLI subcommand in v1.
*   Vault repositories (`charged`, `hostile`): they add `systems/generators/` pairs, copy
    `systems/perchance/` lists over, and convert RHS files vault-side; the engine repo stays
    generic.

### Verification Plan

*   **Build**: extend `tests/test_e2e_jekyll.py`'s `_write_fixture_vault` scaffold with a sample
    generator page and `systems/generators/` pair (that harness builds a temp vault and
    asserts emitted files; `tests/fixtures/vault/` belongs to `test_dynamic_gem.rb` and is
    not the e2e target), asserting `_site/assets/oude/oude-generator.js` and the generator
    JSON exist and that a symlink into a fake `_gm-materials/` is not emitted.
*   **Unit Tests**: `node --test tests/generator_engine.test.mjs` against the shared vectors;
    `python3 -m unittest discover -s tests`; `ruby tests/test_dynamic_gem.rb`.
*   **Lint**: the existing blank-line-after-heading CI check already covers `docs/**/*.md`;
    the new CI grep guards `innerHTML` in the engine and include.
*   **Manual**: open the built fixture page in a browser, confirm the dossier renders on load
    as text, re-roll twice, and confirm a `#seed=`-pinned run reproduces identically.

---

*Drafted with EGM*
