---
name: lookup-context
description: Consult campaign lore, characters, locations, rulings, and rules across Tier 1 (canonical notes), Tier 2 (active rulings), and Tier 3 (reference digests and unformed fragments) using low-token progressive retrieval.
argument-hint: topic, entity name, or question
---

# Lookup Context

Perform progressive, token-efficient context lookups across all tiers of campaign knowledge without reading files in bulk.

## Procedure

### 1. Consult Tier 1 & Tier 2 Indexes First

- **Tier 1 (Catalogue):** Inspect the local `.agents/context/catalog.json` cache. Search the `entries` list for matches against `title`, `type`, `region`, or `parent` (entries may also carry an explicit optional `id:` used for Tier 2 joins). If `catalog.json` is not yet generated or stale (e.g. on a fresh clone or after `git pull`), run `oude catalog` (or `bundle exec jekyll build` / `oude doctor --fix`) to build it, or fall back to targeted `rg` searches across `campaigns/`, `directory/`, and `systems/`.
- **Tier 2 (Rulings Index & Session Records):**
  - Inspect the local `_gm-materials/.cache/tier2.json` index (rebuild via `oude tier2` if absent or stale). Filter to `status == "active"` entries for current behind-the-screen world state; when you need private actor `opinions` or turn narrative, match `entities`/`actors`/`resolved_entities` and open the ruling file at its `path` under `_gm-materials/rulings/`.
  - When querying recent table events, party conditions, inventory/debts, or unresolved plot hooks, inspect recent synthesised session notes in `_gm-materials/session-summaries/*_session_notes.md`.

### 2. Targeted Reading

- If an entry is found in `catalog.json`, open only the relevant file (`path`) using `view_file`.
- Use line ranges where practical rather than loading entire long files.
- If the file's current SHA does not match `sha` in `catalog.json`, read the file directly as the entry may be slightly stale.

### 3. Consult Tier 3 Reference Digests & Unformed Fragments (When Needed)

- **Short-circuit first:** If Tier 1 or Tier 2 already answers the query fully — and the user is not asking about clipped pages, original sources, or promotion provenance — do not scan `_gm-materials/fragments/`.
- If the topic relates to unvisited sectors/trail stations, weird rules, external sourcebooks, or general setting lore not yet found in Tier 1:
  1. Inspect `.agents/context/references.json` (if absent on a fresh clone, run `oude digest` to regenerate it from `_gm-materials/digests/`) to find the relevant source (`source` field, plus `slug`) and section (`digest_path` under `_gm-materials/digests/`). When several books share entity names, match on `source` to disambiguate.
  2. Follow the progressive 3-hop workflow: `references.json` entry → the book's `_index.md` hub or the targeted entity note via its relative `digest_path` → annotated relative links only when the annotation justifies the hop (`[Label](../category/entity.md) — reason`).
  3. Only inspect raw source PDFs if exact table entries or art details on a specific cited page (`[p. X]`) are strictly needed.
- **Unformed fragments (`_gm-materials/fragments/`):** If the query is still unanswered (or asks for clipped pages, original citations, or unformed ideas), run a targeted keyword or tag search over `_gm-materials/fragments/` (read-only; silently skip if absent or empty; read YAML front matter through closing `---`, excluding `_index*.md`). Include both `status: unformed` and `status: promoted` stubs (skipping `status: archived` only, so previously clipped citations and `promoted_to` targets remain discoverable). Open full bodies only for matching stubs (respecting any inline partial-promotion notices). Label `status: unformed` hits *Tier 3 — Unformed Fragment*, and label `status: promoted` hits *Tier 3 — Clipping Provenance (`promoted_to: <path>`)* while deferring to the Tier 1/2 target note as authoritative.

### 4. Response & Grounding Rules

- **Label Canon Tiers:** Always mark facts by their canon status:
  - **Tier 1 (Established Canon):** Drawn directly from published campaign notes.
  - **Tier 2 (Agreed Rulings & Table Records):** Structured rulings indexed in `_gm-materials/.cache/tier2.json` (sources in `_gm-materials/rulings/`) or session notes (`_gm-materials/session-summaries/*_session_notes.md`).
  - **Tier 3 (Influence / Possibility):** From reference PDFs, digests (`_gm-materials/digests/`), unplayed session prep (`_gm-materials/session-preps/`), and unformed fragments (`_gm-materials/fragments/`, labelled *Tier 3 — Unformed Fragment* when `status: unformed`, or *Tier 3 — Clipping Provenance (`promoted_to: <path>`)* when `status: promoted`); not canon until adopted by the GM. Never insert links to `_gm-materials/fragments/` into published Pillar 1 files.
- **Mark Gaps:** If an entity or fact is not found in the indexes, report it clearly as unestablished. Never invent lore or continuity without explicitly marking it as a proposal for the GM.

## Sandboxed Terminals

If `oude` or `bundle` exits `127` (`command not found`) or cannot read `~/.local` inside a sandboxed shell (such as Antigravity CLI `run_command` with `BypassSandbox: false`), invoke `"$HOME/.local/bin/oude"` by absolute path (or `/usr/bin/bundle3.3` on Debian 13) for workspace-only commands when `~/.local` is mounted read-only, or re-run unsandboxed (`BypassSandbox: true`). Commands needing network, local Ollama, Tier 0 (`~/Private/rpg-sessions/`), or external sourcebook PDFs (Pillar 3) always require unsandboxed execution; see the `oude-mechanismen` [README.md](https://github.com/terra-campaigns/oude-mechanismen#sandboxed-agent-harnesses-agy) for operator configuration.
