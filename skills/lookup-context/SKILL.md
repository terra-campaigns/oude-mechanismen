---
name: lookup-context
description: Consult campaign lore, characters, locations, rulings, and rules across Tier 1 (canonical notes), Tier 2 (active rulings), and Tier 3 (reference digests) using low-token progressive retrieval.
argument-hint: topic, entity name, or question
---

# Lookup Context

Perform progressive, token-efficient context lookups across all tiers of campaign knowledge without reading files in bulk.

## Procedure

### 1. Consult Tier 1 & Tier 2 Indexes First

- **Tier 1 (Catalogue):** Inspect the local `.agents/context/catalog.json` cache. Search the `entries` list for matches against `title`, `type`, `region`, or `parent` (entries may also carry an explicit optional `id:` used for Tier 2 joins). If `catalog.json` is not yet generated (e.g. on a fresh clone), run `bundle exec jekyll build` (or `oude doctor --fix`) to build it, or fall back to targeted `rg` searches across `campaigns/`, `directory/`, and `systems/`.
- **Tier 2 (Rulings Index & Session Records):**
  - Inspect the local `_gm-materials/.cache/tier2.json` index (rebuild via `oude tier2` if absent or stale). Filter to `status == "active"` entries for current behind-the-screen world state; when you need private actor `opinions` or turn narrative, match `entities`/`actors`/`resolved_entities` and open the ruling file at its `path` under `_gm-materials/rulings/`.
  - When querying recent table events, party conditions, inventory/debts, or unresolved plot hooks, inspect recent synthesised session notes in `_gm-materials/session-summaries/*_session_notes.md`.

### 2. Targeted Reading

- If an entry is found in `catalog.json`, open only the relevant file (`path`) using `view_file`.
- Use line ranges where practical rather than loading entire long files.
- If the file's current SHA does not match `sha` in `catalog.json`, read the file directly as the entry may be slightly stale.

### 3. Consult Tier 3 Reference Digests (When Needed)

- If the topic relates to unvisited sectors/trail stations, weird rules, external sourcebooks, or general setting lore not yet found in Tier 1:
  1. Inspect `.agents/context/references.json` (if absent on a fresh clone, run `oude digest` to regenerate it from `_gm-materials/digests/`) to find the relevant source (`source` field, plus `slug`) and section (`digest_path` under `_gm-materials/digests/`). When several books share entity names, match on `source` to disambiguate.
  2. Follow the progressive 3-hop workflow: `references.json` entry → the book's `_index.md` hub or the targeted entity note via its relative `digest_path` → annotated relative links only when the annotation justifies the hop (`[Label](../category/entity.md) — reason`).
  3. Only inspect raw source PDFs if exact table entries or art details on a specific cited page (`[p. X]`) are strictly needed.

### 4. Response & Grounding Rules

- **Label Canon Tiers:** Always mark facts by their canon status:
  - **Tier 1 (Established Canon):** Drawn directly from published campaign notes.
  - **Tier 2 (Agreed Rulings & Table Records):** Structured rulings indexed in `_gm-materials/.cache/tier2.json` (sources in `_gm-materials/rulings/`) or session notes (`_gm-materials/session-summaries/*_session_notes.md`).
  - **Tier 3 (Influence / Possibility):** From reference PDFs, digests (`_gm-materials/digests/`), and unplayed session prep (`_gm-materials/session-preps/`); not canon until adopted by the GM.
- **Mark Gaps:** If an entity or fact is not found in the indexes, report it clearly as unestablished. Never invent lore or continuity without explicitly marking it as a proposal for the GM.

## Sandboxed Terminals (agy)

If a command from this skill fails inside a sandboxed shell — agy `run_command` with `BypassSandbox: false` — with exit 127 (`command not found`) for `oude`, `bundle`, or `uv`, or with an unreadable path under `~/.local` (exit 2 / permission denied), the sandbox is the cause: its `PATH` lacks `~/.local/bin` and it cannot read `~/.local` ([issue #121](https://github.com/terra-campaigns/oude-mechanismen/issues/121)). Remedies:

1. Re-run the command with `BypassSandbox: true`; outside the sandbox, `~/.local/bin` is on `PATH`.
2. Or have the operator mount `~/.local` read-only into the sandbox with a `permissions.allow` rule `read_file(<absolute path to ~/.local>)` in `~/.gemini/antigravity-cli/settings.json`, or enable the `allowNonWorkspaceAccess` setting; then `"$HOME/.local/bin/oude" <command>` works by absolute path.
3. Or persist a standing `command(oude *)` / `unsandboxed(oude *)` allow rule so per-command bypasses do not prompt.
