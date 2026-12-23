# ADR 003: Dual-Workstation Topology, Four-Pillar Storage, and Semantic Wiki Ingestion

- **Status:** Accepted — Phases 1–3 Implemented (Phase 1 in v0.6.0 via PR #38/#43; Phase 2 zero-wrapper LAN preview and Phase 3 `oude digest --extract`/`--validate` + `skills/digest-book/` in v0.7.0 via Design 004 Stages B–D, PRs #47/#48/#51; operational acceptance tracked in [#55](https://github.com/terra-campaigns/oude-mechanismen/issues/55))
- **Date:** 2026-11-10
- **Author:** Antigravity (Pair Programming with Estevão Alvarenga)
- **Component:** `scripts/generate_digests.py`, `scripts/transcribe_session.py`, `skills/lookup-context/`, `templates/`, `docs/`, `src/oude_mechanismen/cli.py`
- **Origin:** Operational evaluation of `terra-campaigns/hostile` across MacBook Air (`ryu`) and Debian Linux (`artemis`)
- **Tracking Issue:** [#17](https://github.com/terra-campaigns/oude-mechanismen/issues/17) (predates Four-Pillar / `_gm-materials/` refinements; reconcile or split by phase upon ADR acceptance)

> [!NOTE]
> Amended 2026-11-25 by [Design 007](../designs/007_unified_type_key_for_digests.md): digest notes (§3.5.3 note template) and `references.json` (§3.5.4 index schema) use `type` (values `index | people | faction | location | creature | artefact | mechanic | table | reference | other`); `entity_type` is a deprecated alias.

---

## 1. Context & Problem Statement

In [ADR 001](001_dynamic_engine_vs_sync_distribution.md) and [ADR 002](002_python_cli_distribution_uv.md), `oude-mechanismen` successfully decoupled its static site generation into a dynamic RubyGem and centralised its Python tooling into a zero-clone CLI distribution (`oude`). Downstream campaign vaults (`hostile`, `charged`) now maintain clean repositories focused strictly on narrative canon and campaign configuration.

However, operational deployment across the author's real-world hardware topology—a portable MacBook Air (`ryu`) used at the tabletop and an always-on Debian Linux workstation (`artemis`) serving as a central development and agentic hub—exposed three fundamental friction points:

```mermaid
flowchart TD
    subgraph Friction1 ["Friction 1: Cloud Storage Couplings"]
        MacPath["Hardcoded macOS Path (/Users/efsa/.../GoogleDrive)"]
        LinuxMount["Artemis Missing Google Drive Daemon"]
        MacPath -.->|Path Incompatibility| LinuxMount
    end

    subgraph Friction2 ["Friction 2: Copyright Binary Bloat"]
        PDFs["Tier 3 Sourcebook PDFs (100s of MBs of Copyright Material)"]
        PublicGit["Public Git Vaults (terra-campaigns/hostile)"]
        SyncOverhead["Sync Quota & Local SSD Exhaustion"]
        PDFs -.->|Cannot Commit to Public Git| PublicGit
        PDFs -.->|Bloats Cloud Storage| SyncOverhead
    end

    subgraph Friction3 ["Friction 3: Incomplete Reference Digests"]
        Phase1Digests["generate_digests.py (Phase 1)"]
        TOCBookmarks["Outline Bookmarks & Page Cites Only"]
        ZeroLore["Zero Extracted Lore, Factions or Spark Tables"]
        Phase1Digests --> TOCBookmarks --> ZeroLore
    end
```

### Observed Operational Friction

1. **Cloud Sync Lock-In & Cross-OS Path Divergence:**
   `oude-mechanismen` historically parameterised its external session and digest directory via `drive_dir` in `.agents/context/tier1_sources.yml`. On macOS (`ryu`), this pointed to a machine-specific Google Drive path (`/Users/efsa/Library/CloudStorage/GoogleDrive-...`). On Debian Linux (`artemis`), Google Drive lacks a native first-party client. Running third-party sync daemons (like `rclone mount`) on Artemis adds unnecessary background services and authentication overhead.

2. **Copyright Binary Exposure vs Storage Bloat:**
   Tier 3 campaign lore comprises commercial RPG rulebooks, scenario modules, and gazetteer PDFs. Because downstream campaign repositories (`terra-campaigns/hostile`, `terra-campaigns/charged`) are **public** open-source sites, copyrighted PDFs cannot be committed to Git. Simultaneously, duplicating hundreds of megabytes of heavy static PDFs onto portable laptop SSDs wastes limited storage.

3. **The Incomplete Digest Defect:**
   The current digest generator (`scripts/generate_digests.py`) is merely a **structural table-of-contents scraper**. It uses `pypdf` to extract PDF bookmarks and page ranges (e.g. `pp. 14–28`), generating placeholder Markdown files in `_gm-materials/digests/`. The actual operational lore—room descriptions, hazard tables, faction politics, NPC stat blocks, and equipment rules—remains trapped inside the binary PDF, inaccessible to the AI agent during session prep and chapter drafting.

---

## 2. Multi-Layer Feasibility & Options Analysis

To establish a resilient, sovereign, and low-token workflow across machines, we evaluated the hardware capabilities, storage boundaries, and knowledge representation models:

```mermaid
flowchart LR
    L1["Layer 1: Dual Workstations"] --> D1["Asymmetric Division (ryu ↔ artemis)"]
    L2["Layer 2: Storage Boundaries"] --> D2["Four-Pillar Separation & Sovereign Air-Gap"]
    L3["Layer 3: Knowledge Model"] --> D3["Semantic Wiki Graph vs Vector DB"]
    L4["Layer 4: Localhost Preview"] --> D4["Avahi mDNS Broadcast (0.0.0.0:4000)"]
```

---

### Layer 1: Asymmetric Dual-Workstation Division of Labour

Rather than attempting to make both machines functionally identical, the architecture embraces their asymmetric hardware strengths:

| Capability / Attribute | `ryu` (MacBook Air / macOS) | `artemis` (Debian 13 Linux Workstation) |
| :--- | :--- | :--- |
| **Physical Context** | Portable, battery-powered, tabletop companion | Fixed, always-on, high-bandwidth wired workstation |
| **Storage Capacity** | Constrained internal SSD | 420+ GB available local NVMe/SSD storage |
| **Hardware Strengths** | Apple Silicon Metal GPU (silent, high-efficiency Whisper) | Persistent CPU/RAM, background daemon runner, headless host |
| **Primary Responsibility** | **Tabletop Enclave & Tier 0 Ingest**: Audio recording, Whisper transcription, local air-gap | **Production Hub & Host**: Agentic synthesis, chapter drafting, art curation, 3-gate audits, Jekyll server |

---

### Layer 2: The Four-Pillar Storage Model & Sovereign Air-Gap

> **Clarification — Storage Pillars vs Canon Tiers:** The **Storage Pillars (0–3)** describe *physical storage locations, sync mechanisms, and privacy boundaries* (where bytes live and how they move). The **Canon Tiers (1–3)** describe the *narrative authority hierarchy* consulted during agent retrieval (which source outranks which). The two axes are orthogonal: a file's pillar determines its sync and privacy treatment, while its tier determines its evidentiary weight.

To completely remove Google Drive from Artemis, protect player privacy, and prevent copyright infringement on public Git repositories, we decouple campaign data into four strict operational pillars:

```mermaid
flowchart TD
    subgraph Pillar0 ["Pillar 0: Local Sovereign Air-Gap (Tier 0 — Private Media)"]
        Audio["Raw Audio/Video (~/Private/rpg-sessions/hostile/)"]
        Transcript["Verbatim Transcripts (*_transcript.txt)"]
        LocalModels["Local Whisper (Metal GPU) & Local Ollama (qwen2.5:14b)"]
        Audio --> LocalModels
        LocalModels --> Transcript
    end

    subgraph Pillar1 ["Pillar 1: Public Git (Tier 1 Hard Canon)"]
        Chapters["campaigns/ (*.md)"]
        Dossiers["directory/ (*.md)"]
        Lore["systems/ (*.md)"]
        Site["_config.yml, Gemfile, imgs/"]
    end

    subgraph Pillar2 ["Pillar 2: Private GM Materials (.gitignore + Obsidian Sync)"]
        Sessions["_gm-materials/session-summaries/ (Tactical facts, sensory textures, GM notes)"]
        Prep["_gm-materials/session-preps/ (Confidential GM prep, encounter seeds, countdowns)"]
        Digests["_gm-materials/digests/ (Distilled Markdown reference networks)"]
    end

    subgraph Pillar3 ["Pillar 3: Central Static Archive (Tier 3 Commercial Binaries)"]
        PDFs["sourcebooks/*.pdf (Commercial rulebooks, modules, high-res maps)"]
    end

    LocalModels -->|Air-Gap Boundary: de-personalised facts only| Sessions
    Pillar1 -->|git push / pull| PublicGitHub["Public GitHub Repository (GitHub Pages)"]
    Pillar2 <==>|"Encrypted Auto-Sync (ob sync daemon)"| ObSync["Obsidian Sync Service (ryu ↔ artemis)"]
    Pillar3 ===|"Local Storage or Optional SMB (smb://artemis.local/rpg)"| LocalViewer["Human PDF Reading & Scaffolding"]
```

#### Pillar 0: Local Sovereign Air-Gap (Tier 0 — Private Media & Local Ingest)

- **Location**: `~/Private/rpg-sessions/<campaign>/` on local disk (`ryu`).
- **Contents**: Raw session audio and video recordings (`.mkv`, `.mp4`, `.wav`), unredacted verbatim speech-to-text transcripts (`<slug>_transcript.txt`), and acoustic calibration cache.
- **Execution & Models**: Strictly executed by **local, on-device sovereign models** (Apple Silicon Metal GPU Whisper via `whisper-cli`; local Ollama `qwen2.5:14b` for Pass 2A/2B de-personalisation).
- **Privacy Boundary**: **100% Air-Gapped**. Excluded from Git, Google Drive, Obsidian Sync, and all network shares. Never uploaded to cloud chat or hosted frontier APIs.
- **Air-Gap Clearance**: Only de-personalised, non-verbatim tactical facts (`<slug>_tactical_facts.md`) and sensory textures (`<slug>_sensory_textures.md`) ever cross the air-gap boundary into Pillar 2 (`_gm-materials/session-summaries/`).

#### Pillar 1: Public Git (Tier 1 — Canonical Published Lore & Static Site)

- **Location**: `campaigns/`, `directory/`, `systems/`, `imgs/`, `_config.yml`, `Gemfile`.
- **Contents**: Published session chronicles, player dossiers, setting gazetteers, and curated illustrations.
- **Boundary**: Public GitHub repository deployed via GitHub Actions to GitHub Pages. Zero player table chatter, zero real names, zero GM secrets.

#### Pillar 2: Private GM Materials & Digests (Tier 2 & Structured Tier 3 — Git-Ignored + Obsidian Sync)

- **Location**: The single unified root folder `_gm-materials/` directly inside the campaign workspace, containing `session-summaries/`, `session-preps/`, and `digests/`.
- **Contents**: De-personalised tactical facts, sensory textures, synthesised 8-section archival GM notes (`_gm-materials/session-summaries/`), confidential GM prep agendas, encounter seeds (`_gm-materials/session-preps/`), and distilled Markdown reference networks (`_gm-materials/digests/`).
- **Boundary**: Excluded from version control via `.gitignore`, and synchronised peer-to-peer / encrypted across `ryu` and `artemis` via the background **Obsidian Sync daemon** (`obsidian-sync.service`).
- **Jekyll Exclusion Invariant**: Although `_gm-materials/` starts with an underscore (`_`) so Jekyll skips rendering it as pages, defence-in-depth exclusion must still be enforced across **all four layers**: (1) `.gitignore` via `DEFAULT_GITIGNORE` in `src/oude_mechanismen/cli.py` (verified by `oude doctor`); (2) `_config.yml` `exclude:` (`"_gm-materials"` in `templates/jekyll/_config.yml.template`, verified by `oude doctor`); (3) `jekyll/_plugins/data_extractor.rb` (`f.start_with?("_gm-materials/")` so `catalog.json` never ingests private GM materials); (4) script, skill, and template path updates in `scripts/transcribe_session.py`, `scripts/scribe_session.py`, `scripts/generate_digests.py`, `scripts/audit_coverage.py`, `skills/lookup-context/`, `skills/prep-session/`, `skills/scribe-session/`, `skills/add-chapter/SKILL.md`, `templates/AGENTS.md.template`, and `AGENTS.md`.
- **Operational Dependency Note**: Obsidian Sync (`obsidian-sync.service`) is an operational, host-level contract. The `oude` CLI and `oude doctor` cannot programmatically verify or enforce its presence or health; operators must confirm the daemon is running on both workstations out of band.
- **Path Portability**: Normalises `drive_dir` to `.` (the repository root). The same configuration works out of the box on macOS and Linux with zero environment variable juggling.

#### Pillar 3: Central Static Archive (Tier 3 — Commercial Copyright PDFs)

- **Location**: Local OneDrive on `ryu` or permanent local archive on `artemis` (optionally accessible via SMB at `smb://artemis.local/rpg`).
- **Contents**: Commercial rulebook PDFs, campaign scenario modules, and high-resolution map assets.
- **Boundary**: Completely decoupled from active session workflows. Never synced through Obsidian Sync and never committed to Git.

---

### Layer 3: Knowledge Representation — Flat Vector DB (RAG) vs Semantic Wiki Distillation

We critically evaluated how to transform raw Tier 3 sourcebook PDFs into rich, accessible context for the agent:

| Evaluation Criterion | Option A: Flat Vector Database (RAG / Embeddings) | Option B: Semantic Wiki Knowledge Graph (Obsidian-Native) |
| :--- | :--- | :--- |
| **Table & Statblock Integrity** | **Fails**: Standard chunking slices d100 encounter tables and NPC statblocks into incoherent fragments. | **Preserved**: Tables, mechanics, and stats are distilled into native Markdown tables. |
| **Relational Reasoning** | **Poor**: Vector similarity retrieves words, failing multi-hop queries (*"Which faction supplies weapons to Outpost 4?"*). | **Native**: Entities are connected via annotated relative Markdown links (`[Faction](../factions/faction.md)` $\rightarrow$ `[Location](../locations/location.md)`). |
| **Human Ergonomics** | **Opaque**: Binary vector stores cannot be browsed, audited, or edited in an Obsidian vault. | **Transparent**: Browsable in Obsidian Graph View and readable in any Markdown editor. |
| **Token Economy** | **Variable**: Retrieves multiple 500-token chunks with surrounding noise. | **Surgical**: Agent opens only the targeted note (`deck_01.md`), spending ~300 tokens. |

```mermaid
flowchart TD
    PDF["Sourcebook PDF (e.g. Eclipse Phase / BF1 Morgansfort)"]
    
    subgraph Synthesis ["Gemini 1M+ Long-Context Ingestion (Artemis)"]
        Ingest["Multimodal Native PDF Read"]
        PassA["Pass A: Extract Faction Political Web & Agendas"]
        PassB["Pass B: Extract Deck / Room Topology & Hazards"]
        PassC["Pass C: Extract Procedural Tables & Encounter Matrices"]
    end

    subgraph OutputWiki ["Connected Markdown Knowledge Wiki (_gm-materials/digests/<source>/)"]
        Overview["_index.md (Premise, Themes, Survival Clock)"]
        Factions["factions/*.md (annotated relative links between entities)"]
        Rooms["locations/*.md (one note per deck, sub-level, or airlock)"]
        Tables["tables/*.md (Rollable d100 salvage, spark tables)"]
    end

    PDF --> Ingest
    Ingest --> PassA --> Factions
    Ingest --> PassB --> Rooms
    Ingest --> PassC --> Tables
    Ingest --> Overview
```

#### Decision: Adopt Option B (Semantic Wiki Knowledge Graph)

Leveraging modern multimodal LLMs with 1M+ token context windows (Gemini Pro/Flash), sourcebooks are ingested in a single comprehensive pass and compiled into a structured, hyperlinked Markdown knowledge wiki within `_gm-materials/digests/<source>/` (see Section 3.5 for the target format).

---

### Layer 4: Multi-Device Localhosting & LAN Broadcast

To test newly authored chapters across devices (MacBook Air, iPad, smartphone) before committing:

1. **Pre-flight verification**: run `oude doctor` in the campaign vault to confirm `_config.yml` `exclude:` safety (notably `_gm-materials/`) before binding to the LAN.
2. **mDNS Resolution**: `artemis` runs `avahi-daemon.service`, broadcasting `artemis.local` across the local Wi-Fi subnet (`192.168.2.0/24`). Zero manual IP configuration is required on Apple or Linux client devices.
3. **Server Binding**: Jekyll serves on all interfaces with the production `_config.yml` untouched:
   ```bash
   bundle exec jekyll serve --host 0.0.0.0 --port 4000 --livereload --baseurl ""
   ```
4. **No dev overlay or wrapper subcommand**: `use_wsrv` (the external `https://wsrv.nl` image proxy and sole consumer of `site.url`) activates only when `jekyll.environment == "production"` and `site.url` is neither `localhost` nor `127.0.0.1` (`jekyll/_includes/image_gallery.html`, `jekyll/_includes/connected_to.html`), and internal links use `| relative_url`. Because `jekyll serve` runs in `development` mode, the production `url:` stays inert locally and the site renders correctly on LAN browsers with no `_config_dev.yml` overlay and no `oude serve` wrapper. Preview one vault at a time on port `4000`.
5. **Client URLs**: open `http://artemis.local:4000` on mDNS-capable devices, or `http://<artemis-ip>:4000` on non-mDNS clients.

---

## 3. Detailed Technical Specification

Throughout this section, `compile_references()` in `scripts/generate_digests.py` must index digests recursively and portably:
- Replace the non-recursive `digests_dir.glob("*.md")` with `digests_dir.rglob("*.md")` so that nested `_gm-materials/digests/<source>/**/*.md` semantic wiki notes are compiled into `.agents/context/references.json`.
- Derive `"slug"` from the path relative to `digests_dir` (e.g. `md_file.relative_to(digests_dir).with_suffix("").as_posix()`, yielding `"<source>/_index"`) rather than bare `md_file.stem`, preventing collisions between identically named files across different sourcebooks.
- Store `"digest_path"` relative to `drive_dir` (using POSIX separators) rather than as a machine-specific absolute path (`str(md_file)`), keeping `references.json` portable across `ryu` and `artemis`.

### 3.1 Normalised Campaign Configuration (`tier1_sources.yml.template`)

Update starter and active `tier1_sources.yml` files to treat the local vault as the root for private session and digest records. The `drive_dir` key is retained as a **backwards-compatible configuration alias** for the campaign working directory; setting `drive_dir: .` anchors Tier 2 sessions and Tier 3 digests to the repository root:

```yaml
# .agents/context/tier1_sources.yml
# drive_dir is retained as a backwards-compatible alias for the campaign working
# directory. When set to '.' or a relative path, Tier 2 session records and Tier 3
# digests reside directly within the vault in the .git-ignored unified root folder
# _gm-materials/ (session-summaries/, session-preps/, digests/).
drive_dir: .

include_paths:
  - campaigns
  - directory
  - systems

exclude_paths:
  - _inklings.md
  - _TODO.md
  - _notions.md
```

### 3.2 Standardised `.gitignore` via the `oude` CLI

On `main` (`v0.5.0+`), `templates/jekyll/.gitignore.template` no longer exists; `.gitignore` is managed programmatically via the `DEFAULT_GITIGNORE` constant and the `_ensure_gitignore()` function in `src/oude_mechanismen/cli.py`. Enshrine the Four-Pillar privacy boundary by adding the unified `_gm-materials/` root to `DEFAULT_GITIGNORE`, preserving all existing entries:

```gitignore
# Private GM materials: session summaries, session preps, and reference digests (backed up via Obsidian Sync)
_gm-materials/

# Local Jekyll build artefacts and engine state
_site/
.jekyll-cache/
.sass-cache/
.DS_Store
.agents/venv/
__pycache__/
*.pyc
.env
.bundle/
vendor/
*_studio.html
*_preview_*.png
*_raw.*
```

Additionally, extend `oude doctor` with remediation checks that verify existing campaign vaults carry these entries in their `.gitignore` and report (or repair) any missing pillar exclusions. `oude init` scaffolds only the top-level `_gm-materials/` directory alongside `.gitignore`; it does **not** pre-create `session-summaries/`, `session-preps/`, or `digests/` subdirectories (individual tools create those on demand).

Although `_gm-materials/` starts with an underscore so Jekyll skips rendering it as pages, defence-in-depth exclusion must still be enforced across **all four layers**:

1. **`.gitignore`**: `_gm-materials/` in `DEFAULT_GITIGNORE` in `src/oude_mechanismen/cli.py`, verified by `oude doctor`.
2. **`_config.yml` `exclude:`**: `"_gm-materials"` in `templates/jekyll/_config.yml.template`, verified by `oude doctor`.
3. **`jekyll/_plugins/data_extractor.rb`**: reject `f.start_with?("_gm-materials/")` alongside the existing `_site/`, `vendor/`, `.git/`, `_plugins/`, and `.agents/` rejections, so `catalog.json` never ingests private GM materials.
4. **Script, skill & template path updates**: `scripts/transcribe_session.py`, `scripts/scribe_session.py`, `scripts/generate_digests.py`, `scripts/audit_coverage.py`, `skills/lookup-context/`, `skills/prep-session/`, `skills/scribe-session/`, `skills/add-chapter/SKILL.md`, `templates/AGENTS.md.template`, and `AGENTS.md` must resolve session summaries, session preps, and digests under `_gm-materials/`.

### 3.3 Dynamic Script Path Resolution

Update `find_drive_dir` in `scripts/transcribe_session.py` and `scripts/generate_digests.py` (harmonising the signature `explicit_drive_dir: Optional[str] = None` across both) to resolve relative `drive_dir` values directly against `repo_root` while preserving strict fail-loud validation:

```python
def find_drive_dir(repo_root: Path, explicit_drive_dir: Optional[str] = None) -> Path:
    """Resolve campaign working directory from tier1_sources.yml, relative to repo root."""
    if explicit_drive_dir:
        p = Path(explicit_drive_dir).expanduser()
        target = (repo_root / p).resolve() if not p.is_absolute() else p.resolve()
        if target.is_dir():
            return target
        raise FileNotFoundError(
            f"Explicit drive_dir '{explicit_drive_dir}' does not exist or is not a directory."
        )

    config_file = repo_root / ".agents" / "context" / "tier1_sources.yml"
    if config_file.exists():
        try:
            cfg = yaml.safe_load(config_file.read_text(encoding="utf-8")) or {}
        except Exception as e:
            print(f"[WARN] Failed to read drive_dir from {config_file}: {e}", file=sys.stderr)
            raise
        raw = cfg.get("drive_dir")
        if raw:
            p = Path(raw).expanduser()
            target = (repo_root / p).resolve() if not p.is_absolute() else p.resolve()
            if target.is_dir():
                return target
            raise FileNotFoundError(
                f"Configured drive_dir '{raw}' does not exist or is not a directory."
            )
    # Fall back to the repository root only when drive_dir is omitted or unset.
    return repo_root
```

### 3.4 Multi-Device LAN Preview (Zero-Wrapper, No Dev Overlay)

LAN preview deliberately ships **no** `oude serve` subcommand and **no** tracked `templates/jekyll/_config_dev.yml.template`. Verified against `jekyll/_includes/image_gallery.html` and `jekyll/_includes/connected_to.html`: `use_wsrv` is enabled only when `jekyll.environment == "production"` and `site.url` is neither `localhost` nor `127.0.0.1`, and all internal links use `| relative_url`. `jekyll serve` runs in `development` mode, so the production `url:` in `_config.yml` is inert locally and no overlay is needed.

The canonical operator workflow is:

1. `oude doctor` — pre-flight check of `_config.yml` `exclude:` and `.gitignore` so `_gm-materials/` is never exposed on the LAN.
2. `bundle exec jekyll serve --host 0.0.0.0 --port 4000 --livereload --baseurl ""` — single active vault at a time on port `4000`.
3. Browse from any LAN device at `http://artemis.local:4000` (Avahi mDNS) or `http://<artemis-ip>:4000` (non-mDNS fallback).

### 3.5 Target Digest Wiki Format (`_gm-materials/digests/<source_name>/`)

`oude digest --extract <path/to/sourcebook.pdf>` (deterministic helpers delivered in Phase 3, with synthesis guided by the harness-agnostic `skills/digest-book/` skill) accepts an **explicit user-supplied PDF file path** and ingests **one book at a time** — there is no bulk archive scanning or multi-book batch ingestion, and `generate_digests.py` drops legacy `drive_dir.parents[1]` (`rpg_root`) PDF auto-discovery. It transforms that Tier 3 sourcebook PDF into a navigable knowledge wiki under `_gm-materials/digests/<source_name>/` (`source_pdf` in frontmatter records a portable relative reference or filename rather than an OS-specific absolute path). The format below is the target design: multi-file entity granularity, standard relative Markdown links, a canonical note schema, and a lean recursive index.

#### 3.5.1 Multi-File Entity Granularity (No Monolithic Files)

Each sourcebook produces multiple files — normally one per entity or cohesive mechanical subsystem — never a single massive file. The goal is to let agents navigate through related files instead of loading one monolithic document:

```text
_gm-materials/digests/<source_name>/
├── _index.md                  # Entry-point hub
├── factions/                  # One note per faction or organisation
├── locations/                 # One note per deck, sub-level, room, or station
├── people/                    # One note per named NPC or persona
├── creatures/                 # One note per monster, android, or fauna type
├── artefacts/                 # One note per notable item, relic, or vessel
├── mechanics/                 # One note per cohesive rules subsystem
├── tables/                    # One note per rollable table or generator
└── other/                     # Catch-all for unclassified material
```

- `_index.md` is the entry-point hub: book premise, themes, survival/campaign clocks, a chapter/page map, and annotated links to the entity folders and top-level entities.
- The categorised subdirectories (`factions/`, `locations/`, `people/`, `creatures/`, `artefacts/`, `mechanics/`, `tables/`, `other/`) are adaptable to both module/dungeon books (*BF1 Morgansfort*) and core rulebooks/gazetteers (*Eclipse Phase*); a sourcebook may omit categories it does not need, routing any unclassified material into `other/`.
- **Target sizing rule**: each note should be roughly 30–120 lines (~300–1,200 tokens), so one targeted `read_file` yields full operational detail on the entity without pulling in unrelated chapters.
- **Subfolder subdivision rule (`n = 20`)**: if a category folder would contain more than `20` substantial notes (commonly `locations/` in a megadungeon or sector gazetteer), subdivide it into semantic subfolders (e.g. `locations/sub_level_01/airlock_03.md`), subject to three guardrails:
  1. *Maximum depth of 1 below the category* (`<category>/<subgroup>/<note>.md`): never nest deeper, avoiding extra `list_dir` hops and brittle relative paths.
  2. *Respect the ~30–120-line sizing floor first*: group small adjacent keyed rooms into one cohesive zone/deck note rather than creating dozens of 10-line stubs.
  3. *Minimum subgroup size & hub links*: only create a `<subgroup>/` folder when it holds at least `4` notes, and list all subgroups in the root `_index.md`.

#### 3.5.2 Hyperlink Strategy: Relative Markdown Links vs Wikilinks

| Criterion | `[[wikilinks]]` | Standard relative Markdown links |
| :--- | :--- | :--- |
| **Obsidian rendering** | Native graph view and link resolution. | Rendered and graphed natively by Obsidian as standard Markdown links. |
| **Agent navigation cost** | Requires a filename search hop to resolve `[[Name]]` to a file. | `read_file` / `view_file` / `lookup-context` get the exact filesystem path in zero extra search hops. |
| **Collision safety** | Ambiguous when two `<source_name>` folders contain an entity with the same name. | Zero filename collision across different `<source_name>` folders, because every link carries its full relative path. |
| **Portability** | Vault-relative resolution depends on Obsidian settings. | Plain relative paths work in any Markdown renderer and in Git. |

**Decision**: use **standard relative Markdown links** (`[Label](../category/entity.md)`), because (1) Obsidian renders and graphs them natively, and (2) AI agents obtain the exact filesystem path in zero extra search hops with zero filename collision across different `<source_name>` folders.

**Annotated links are mandatory**: every link must carry a short annotation so an agent knows *why* to follow it before spending tokens opening the file:

```markdown
- [Harbour Guild](../factions/harbour_guild.md) — controls docking permits and levies cargo tariffs.
```

#### 3.5.3 Canonical Note Schema (YAML Frontmatter + Body Structure)

Every entity note follows one canonical schema. YAML frontmatter:

```yaml
---
source: sector_module
source_pdf: modules/sector_module.pdf
pages: "14-18"
tier: 3
entity_type: faction
title: Harbour Guild
tags: [faction, trade, docking]
related: ["../locations/docking_bay_01.md", "../tables/cargo_encounters.md"]
---
```

Markdown body template:

```markdown
# <Title>

<1–2 sentence executive summary — fast orientation in lines 1–25.>

## Overview

<Context, goals, and current state, with inline page citations like [p. 14] or [pp. 14–18].>

## Key Details / Rules / Hazards

<Native Markdown tables for statblocks and rollable tables; operational mechanics.>

## Connections / See Also

- [Related entity](../category/entity.md) — one-line reason to follow the link.
```

Invariants: a blank line follows every heading (`#`–`####`); `entity_type` is one of `index | faction | location | person | creature | artefact | mechanic | table | other`; page citations use `[p. 14]` / `[pp. 14–18]`; statblocks and rollable tables are native Markdown tables.

#### 3.5.4 Index & Retrieval Performance (`.agents/context/references.json` & `lookup-context`)

`compile_references()` in `scripts/generate_digests.py` recursively indexes `_gm-materials/digests/<source_name>/**/*.md` into `.agents/context/references.json` without bloating the index. Each entry carries:

- `slug`: collision-free relative identifier `<source_name>/<rel_path_without_ext>` (e.g. `sector_module/factions/harbour_guild`).
- `digest_path`: portable POSIX path relative to `_gm-materials/digests/` (or `drive_dir`), never a machine-specific absolute path.
- `source`, `entity_type`, `pages`, `title`, and `sections` (headings plus line numbers).
- Optional lightweight `summary` / `tags` — never duplicating full note bodies into `references.json`.

Example entry in `.agents/context/references.json`:

```json
{
  "slug": "sector_module/factions/harbour_guild",
  "source": "sector_module",
  "entity_type": "faction",
  "title": "Harbour Guild",
  "pages": "14-18",
  "tier": 3,
  "source_pdf": "modules/sector_module.pdf",
  "digest_path": "_gm-materials/digests/sector_module/factions/harbour_guild.md",
  "digest_exists": true,
  "tags": ["faction", "trade", "docking"],
  "sections": [
    {"level": 2, "heading": "Overview", "line": 17},
    {"level": 2, "heading": "Key Details / Rules / Hazards", "line": 23},
    {"level": 2, "heading": "Connections / See Also", "line": 35}
  ]
}
```

**Backwards compatibility**: during migration, flat legacy `<slug>.md` digests sitting directly in the digests directory remain valid and are indexed alongside nested `_gm-materials/digests/<source_name>/**/*.md` wikis.

**Progressive 3-hop agent retrieval workflow**:

1. Consult `.agents/context/references.json` to locate the `<source_name>/<rel_path>` slug and its sections.
2. Open `_index.md` or the targeted entity file via its relative `digest_path`.
3. Follow annotated relative links to connected entity notes only when the annotation justifies the hop.

#### 3.5.5 Empirical Validation Plan

`oude digest --extract` plus the `skills/digest-book/` skill were delivered in Phase 3 (`v0.7.0`, PR #48). Extraction validation ran against the following test cases (measuring page coverage, slice byte caps, parser agreement, and `references.json` index leanness — see PR #48 comments), with full `/digest-book` operational runs tracked in [#55](https://github.com/terra-campaigns/oude-mechanismen/issues/55):

- **Eclipse Phase (1st Edition)** ([PDFs](https://robboyle.wordpress.com/eclipse-phase-pdfs)) (dense core rulebook, lore, gear, and factions)
- **BF1 Morgansfort** ([PDF](https://www.basicfantasy.org/downloads.html)) (classic settlement, wilderness, and multi-level dungeon module)

---

## 4. Consequences & Benefits

### Positive Consequences

1. **Zero Cloud Account Sync on Linux**: Artemis does not need Google Drive authentication, OAuth refresh tokens, or FUSE mounts.
2. **Deterministic Privacy Air-Gap**: Table secrets, unredacted session prep, and candidate rulings are physically barred from entering public Git history via `.gitignore`.
3. **Automated Multi-Device Continuity**: Obsidian Sync handles background synchronisation of Markdown notes seamlessly across `ryu`, `artemis`, and mobile devices.
4. **Rich Knowledge Representation**: Transitioning from bare TOC digests to a connected Markdown wiki unleashes deep contextual grounding for Antigravity with zero token waste during routine queries.
5. **Instant Local Network Validation**: Any device on the home network can preview live formatting, image galleries, and cross-references at `http://artemis.local:4000`.

### Negative Consequences & Mitigations

1. **Manual Ingestion Effort for Large Books**: Deep knowledge graph extraction from PDFs requires dedicated prompt execution.
   - *Mitigation*: Automated via the deterministic `oude digest --extract` / `--validate` helpers and the harness-agnostic `skills/digest-book/` skill (delivered in Phase 3, `v0.7.0`), following the Section 3.5 target format.
2. **Obsidian Sync File Count**: Creating dozens of sub-notes for a single sourcebook increases vault note count.
   - *Mitigation*: Keep digests scoped within modular sub-folders (`_gm-materials/digests/<source>/`) with the Section 3.5 sizing rule (~30–120 lines per note), avoiding monolithic single-file dense matrices.

---

## 5. Implementation Roadmap

- [x] **ADR 003 Formulation**: Codify dual-workstation topology, four-pillar storage, and semantic wiki digestion.
- [x] **Phase 1: Path & Gitignore Normalisation** *(Implemented in PR #38 / v0.6.0; follow-up hardening tracked in [#39](https://github.com/terra-campaigns/oude-mechanismen/issues/39))*: Update `scripts/generate_digests.py`, `scripts/transcribe_session.py`, `scripts/audit_coverage.py`, `src/oude_mechanismen/cli.py` (`DEFAULT_GITIGNORE`, `_ensure_gitignore()`, `oude init` scaffolding only top-level `_gm-materials/`, `oude doctor` checks), `templates/AGENTS.md.template`, `AGENTS.md` (§1 & §4), and affected skills (`lookup-context`, `prep-session`, `scribe-session`, `add-chapter`) to anchor Pillar 2 at `_gm-materials/` and support relative `drive_dir: .`. Update `compile_references()` in `scripts/generate_digests.py` to recursive `rglob("*.md")` indexing with relative `slug` and `digest_path` values (preserving flat legacy `<slug>.md` compatibility). Coordinate overlapping edits with [#36](https://github.com/terra-campaigns/oude-mechanismen/issues/36) (`scripts/audit_coverage.py`), [#37](https://github.com/terra-campaigns/oude-mechanismen/issues/37) (`templates/AGENTS.md.template`), and [#22](https://github.com/terra-campaigns/oude-mechanismen/issues/22) (`MIGRATION_GUIDE.md`).
  - *Acceptance criteria*: Unit tests covering relative `drive_dir: .` resolution against `repo_root` and `FileNotFoundError` raised on missing explicit or configured paths; `oude init` tests confirming `_gm-materials/` (without pre-created subdirectories) and `DEFAULT_GITIGNORE` in `tests/test_cli.py`; `oude doctor` checks verifying `"_gm-materials"` in `_config.yml` `exclude:` and the `f.start_with?("_gm-materials/")` rejection in `jekyll/_plugins/data_extractor.rb`; recursive `_gm-materials/digests/**/*.md` indexing tests confirming nested semantic wiki notes appear in `.agents/context/references.json` with collision-free relative `slug`s and portable relative `digest_path`s.
- [x] **Phase 2: Zero-Wrapper LAN Preview (documentation only, Design 004 Stage B)**: No `oude serve` subcommand and no `_config_dev.yml.template`; the documented workflow is pre-flight `oude doctor` followed by `bundle exec jekyll serve --host 0.0.0.0 --port 4000 --livereload --baseurl ""` (see §3.4 and §2 Layer 4).
  - *Acceptance criteria*: ADR 003 §3.4 and `README.md` document the zero-wrapper command; a manual smoke check from `artemis` to `ryu` / mobile at `http://artemis.local:4000` passes with live rendering, `relative_url` links, and gallery images intact.
- [x] **Phase 3: Book-to-Wiki Knowledge Synthesiser (`oude digest --extract` + `skills/digest-book/`)** *(Implemented in PR #48 / v0.7.0; extraction empirically validated against BF1 Morgansfort and Eclipse Phase 1e — see PR #48 comments; parser auto-detection follow-up in [#49](https://github.com/terra-campaigns/oude-mechanismen/issues/49), operational runs in [#55](https://github.com/terra-campaigns/oude-mechanismen/issues/55))*: Develop the deterministic `oude digest --extract <pdf_path>` / `--validate` helpers (single-book explicit file path, no bulk archive scanning) and the procedural skill `skills/digest-book/` to extract rich relational knowledge wikis from sourcebook PDFs into nested `_gm-materials/digests/<source>/**/*.md` following the Section 3.5 target format (multi-file entity granularity, `n = 20` subfolder subdivision, annotated relative Markdown links, canonical note schema), indexed recursively into `references.json` via the `rglob("*.md")` change from Phase 1.
  - *Acceptance criteria*: Empirical format and navigation experiments run against *Eclipse Phase (1st Edition)* ([PDFs](https://robboyle.wordpress.com/eclipse-phase-pdfs)) and *BF1 Morgansfort* ([PDF](https://www.basicfantasy.org/downloads.html)); a sample sourcebook produces a hyperlinked multi-file Markdown knowledge wiki under `_gm-materials/digests/<source>/` with an `_index.md` hub and ~30–120-line entity notes; `compile_references()` with `rglob("*.md")` indexes every nested note into `.agents/context/references.json` with collision-free relative `slug`s; `lookup-context` retrieves entities from the nested notes via the 3-hop workflow.

---

## Addendum — 2026-11-25: Tier 2 Rulings & Derived Index (Design 006)

This addendum refines the Pillar 2 contents described in §2 Layer 2 without rewriting the historical body above (issue #117, [Design 006](../designs/006_tier2_canon_and_faction_turns.md)):

- **Pillar 2 gains `_gm-materials/rulings/`**: structured GM rulings and faction-turn records (YAML front matter + narrative body, one file per ruling, recommended `<id>_<slug>.md`), plus the derived local index `_gm-materials/.cache/tier2.json` compiled by `oude tier2` (`scripts/tier2.py`). Both live inside `_gm-materials/`, so all four exclusion layers (`.gitignore`, `_config.yml` `exclude:`, Jekyll leading-underscore skip, `jekyll/_plugins/data_extractor.rb`) apply unchanged; the dot-folder `.cache/` is additionally skipped by Obsidian Sync under default hidden-files settings.
- **Tier 2 vs Tier 3 alignment**: `_gm-materials/rulings/` and `_gm-materials/session-summaries/` are Tier 2 (behind-the-screen working canon and unverified records); `_gm-materials/session-preps/` (unplayed prep) and `_gm-materials/digests/` are Tier 3, and commercial sourcebook PDFs remain outside Tier 3 in Pillar 3. The legacy `.agents/context/decisions.md` is retired in favour of `_gm-materials/rulings/`; already-pushed public Git history containing it in `charged`/`hostile` is accepted without history rewrites, and `oude doctor` only advises (never auto-deletes) while it coexists.
- **Compile-time entity joins**: Tier 1 notes may carry an optional explicit `id:` front-matter field, indexed by `data_extractor.rb` into `catalog.json` (`null` when absent, no filename fallback). `oude tier2` left-joins ruling `entities`/`actors` slugs against those ids, storing `resolved_entities` and an 8-char `catalog_sha` in `tier2.json` so any change to the indexed `id`→`path` projection flags the index stale (volatile catalog fields excluded).

---

## Addendum — 2026-12-22: Tier 3 Unformed Fragments (Design 010)

This addendum records the addition of the unformed Tier 3 subdivision inside Pillar 2 without rewriting the historical body above ([Design 010](../designs/010_tier3_unformed_fragments.md)):

- **Pillar 2 gains `_gm-materials/fragments/`**: unformed Tier 3 Markdown stubs holding single book-page clippings, fleeting GM ideas, or small stacked clusters, plus a once-scaffolded Obsidian Dataview `_index.md` and an opt-in `assets/` subfolder created only when the GM explicitly asks to retain an image. Captured by the pure-prompt `skills/capture-fragment/SKILL.md` skill (zero new Python scripts or CLI subcommands until a vault exceeds 50 stubs, tracked in [#142](https://github.com/terra-campaigns/oude-mechanismen/issues/142)).
- **Existing exclusion layers apply unchanged**: living inside `_gm-materials/`, fragments automatically inherit `.gitignore`, `_config.yml` `exclude:`, Jekyll leading-underscore skipping, and `jekyll/_plugins/data_extractor.rb` filtering (and remain ignored by `scripts/lint_wiki.py` in full mode). Strict one-way linking prevents `_gm-materials/fragments/` paths from entering Pillar 1 public Git.
