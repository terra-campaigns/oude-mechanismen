# Dynamic Gem Operator Guide (`oude-mechanismen` RubyGem)

How the `oude-mechanismen` RubyGem powers a campaign vault's Jekyll site, how to install, configure, customise, and update it. Architecture decisions live in [ADR 001](adr/001_dynamic_engine_vs_sync_distribution.md) and [ADR 002](adr/002_python_cli_distribution_uv.md).

## What the gem provides

- **In-memory Jekyll plugins**: `lib/oude_mechanismen.rb` requires `jekyll/_plugins/data_extractor.rb` (Tier 1 catalogue compiler → local gitignored cache `.agents/context/catalog.json`, with `engine_version` stamping) and `jekyll/_plugins/generator_emitter.rb` (emits `/assets/oude/oude-generator.js` and `/assets/oude/generators/<name>.json` for opt-in generators under `systems/generators/`). No `_plugins/` directory is ever copied into the vault.
- **Shared Liquid includes**: a `Jekyll::Hooks.register :site, :after_reset` hook appends the gem's `jekyll/_includes/` to `site.includes_load_paths`, so `connected_to.html`, `image_gallery.html`, `generator.html`, and the header includes resolve from the gem. Vault-local `_includes/` still take precedence.
- **Version stamping**: the gem reads the engine `VERSION` file at build time and records it as `engine_version` in the local `catalog.json` cache (not versioned in Git).

## Installation

Copy `templates/jekyll/Gemfile.template` (or scaffold one with `oude init`) as `Gemfile` in the vault, and set the `oude-mechanismen` `tag:` to the release you want (e.g. `v0.6.0`; list available tags with `git ls-remote --tags https://github.com/terra-campaigns/oude-mechanismen.git`).

In `_config.yml`:

```yaml
plugins:
  - oude-mechanismen
```

Then:

```bash
bundle install
bundle exec jekyll build   # writes .agents/context/catalog.json in memory during the build
```

> **Debian 13 (`trixie`) & Obsidian Sync note:** Debian 13 packages Bundler for Ruby 3.3 as `bundle3.3` / `bundler3.3` without a `/usr/bin/bundle` symlink. Either invoke `bundle3.3` directly (supported by `oude doctor`), or symlink `~/.local/bin/bundle -> /usr/bin/bundle3.3`. When installing gems locally inside an Obsidian Sync-enabled vault, store them outside the repository (`bundle config set --local path ~/.local/share/bundle/<campaign>`) rather than `./vendor/bundle`.

Verify the catalogue compiled with zero errors and carries the expected `engine_version`.

## Testing the gem end to end

The engine repository covers the packaged gem with a headless integration suite (issue #23), run by the CI `validate` job:

```bash
gem install --no-document jekyll -v '~> 4.4.1'   # once per machine
ruby tests/test_dynamic_gem.rb                   # JekyllHeadlessTest: gem build + isolated GEM_HOME load + fixture vault headless jekyll build
```

`tests/test_dynamic_gem.rb` builds the gemspec, installs the built gem into a scratch `GEM_HOME`, and builds the minimal `tests/fixtures/vault/` site with that installed gem to prove plugin execution, in-memory includes, and catalogue generation. See [tests/README.md](../tests/README.md) for details.

## Configuration & customisation

- **Site identity**: `title`, `description`, `url`, `baseurl` in `_config.yml` (production GitHub Pages values; LAN preview works without touching them — see the [Migration Guide](MIGRATION_GUIDE.md#step-7--lan-preview-smoke-check)).
- **Exclusions**: keep `_gm-materials` (and friends) in `_config.yml` `exclude:` — `oude doctor` verifies this.
- **Theme overrides**: `_sass/custom/custom.scss` for just-the-docs overrides; vault-local `_includes/` shadow gem includes of the same name.
- **Art filter presets**: `.agents/context/aesthetics.yml`.
- **Agent skills & procedural tooling**: the Python CLI and global skills (`oude init`, `oude install-skills`, `oude doctor`, `oude digest`, `oude audit`, …) are distributed separately via `uv` (ADR 002) and registered in `~/.gemini/config/skills.json` — the gem covers only the Jekyll build.

## Local generators (perchance-style, design 008)

The gem also ships a dependency-free, client-side generator engine for [perchance.org](https://perchance.org)-style text generators (`js/oude-generator.mjs`, emitted to `/assets/oude/oude-generator.js` at build time) and the `jekyll/_includes/generator.html` Liquid include. Generator definitions stay in the vault, keeping the engine setting-agnostic.

To opt a page in, create a definition pair under `systems/generators/` — `<name>_lhs.md` holding the list definitions (the LHS) and `<name>_rhs.md` holding the output template (the RHS) — then include the generator on any page:

```liquid
{% include generator.html name="<name>" %}
```

A minimal pair — `systems/generators/greeting_lhs.md`:

```text
greeting
  hello
  hi ^2
```

and `systems/generators/greeting_rhs.md`:

```text
[ greeting ]!
```

The build bundles `{import:other}` files referenced in the LHS into `/assets/oude/generators/<name>.json` (one JSON file per generator):

- **Naming & uniqueness**: generator `<name>` must match `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` and be unique across `systems/generators/**` subdirectories.
- **Imports**: `{import:other}` resolves `other_lhs.md` or `other.md` (use `other.md` for shared list-only libraries without a standalone `_rhs.md`) under an `other.` namespace prefix; subdirectory paths flatten `/` to `_` (`{import:sub/other}` merges under `sub_other.`).
- **Seeds & re-rolling**: the block prints `seed: <n>` at the bottom. Clicking **Re-roll** advances the existing RNG stream; loading or reloading the page with `#seed=<n>` replays from that seed.
- **Styling & build**: target `.oude-generator`, `.oude-generator-output`, `.oude-generator-reroll`, and `.oude-generator-invalid` in `_sass/custom/custom.scss`. Because `generator_emitter.rb` is a gem plugin, it runs in the ADR 001 GitHub Actions `pages.yml` build (not GitHub Pages' built-in Jekyll builder).
- **Containment**: the emitter only ever reads or emits regular files inside `systems/generators/` — hidden and underscore-prefixed folders are skipped, and symlinks (at root, subdirectory, or file level) are rejected via `File.realpath` containment — so `_gm-materials/` (private Tier 2/3 GM materials — see [AGENTS.md](../AGENTS.md)) can never be emitted as a generator asset or indexed into `catalog.json`. Jekyll core, however, still copies any non-excluded file under the source, so add `systems/generators` to your `_config.yml` `exclude:` list to keep the raw definition files (and any symlinked file inside) out of the published `_site`. See [design 008](designs/008_local_generator_engine.md) for the supported syntax subset and typed error classes.

## Engine branches: `main` vs `develop`

The engine repository uses a two-branch flow. `main` is release-only and always sits exactly on the latest `vX.Y.Z` tag, so vaults pin the gem `tag:` (and the `uv tool install …@<tag>` CLI) to a release tag on `main`. All unreleased feature and fix work integrates on `develop`, the default base for pull requests; CI runs on both branches. `develop` is promoted to `main` only via a release-cut PR (`VERSION` bump plus a dated `CHANGELOG.md` section), after which the `vX.Y.Z` tag is created.

## Updating the engine

1. Bump the `tag:` in the vault `Gemfile` to the new release.
2. Run `bundle update oude-mechanismen && bundle exec jekyll build`.
3. Update the Python CLI and global skills (if needed): `uv tool install --force git+https://github.com/terra-campaigns/oude-mechanismen.git@<tag>` followed by `oude install-skills`.
4. Run `oude doctor --fix` inside the vault to verify configuration and prune any legacy files (such as `.agents/scripts/` runners, shadowing `_plugins/`, or `.agents/.engine-version`).

## Dependabot and git-tag pinning

Campaign vaults pin the engine with a git tag in the `Gemfile` (see `templates/jekyll/Gemfile.template`: `gem "oude-mechanismen", git: "https://github.com/terra-campaigns/oude-mechanismen.git", tag: "vX.Y.Z"`). Because the gem is not published to RubyGems or GitHub Packages, Dependabot has no registry to compare versions against and falls back to its git-ref updater, which resolves the "latest" ref using git heuristics (tag ordering, annotated vs lightweight tag metadata, commit timestamps) rather than semver. When those heuristics mis-sort tags, Dependabot opens inverted PRs titled as bumps but pointing at older releases (e.g. "Bump oude-mechanismen from v0.5.3 to v0.4.1").

Until the gem is published to a registry — the future alternative, which makes Dependabot compare real semver — vaults must exclude the engine from Dependabot:

- `oude init` scaffolds `.github/dependabot.yml` from `templates/github/dependabot.yml.template`, whose bundler update carries an `ignore` rule for all `oude-mechanismen` versions. Existing files are never clobbered.
- `oude doctor` warns when a git-pinned `Gemfile` lacks that ignore rule, and `oude doctor --fix` creates or patches `.github/dependabot.yml` idempotently, preserving unrelated entries.
- Bump the engine manually by editing the `tag:` in the `Gemfile` (see [Updating the engine](#updating-the-engine)) and re-run `oude doctor`.

## Deprecations

- `sync.sh` and `bin/init_vault.sh` were removed from the engine repo in favour of gem-served Jekyll assets (ADR 001), `oude` CLI distribution (ADR 002), `oude init <target>`, and `oude doctor --fix`.
- `.agents/scripts/*.py` runner wrappers are legacy and removed by `oude doctor --fix`; call the `oude` CLI directly.

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `bundle exec jekyll build` fails with `cannot load such file -- oude_mechanismen` | `_config.yml` declares `- oude-mechanismen`, but Bundler cannot find the gem; add it to `Gemfile`, run `bundle install`, and invoke Jekyll via `bundle exec jekyll build`. |
| `catalog.json` is not generated during build | `_config.yml` is missing `- oude-mechanismen` under `plugins:`; add it (or run `oude doctor --fix`). |
| Catalogue is stale after editing notes | Rebuild (`bundle exec jekyll build`) or run `oude doctor --fix`; the catalogue is generated in-memory at build time. |
| `engine_version` in `catalog.json` does not match the gem tag | Update the gem (`bundle update oude-mechanismen`) and rebuild. |
| Private `_gm-materials/` leaks into the built site | Check all four ADR 003 exclusion layers — `.gitignore`, `_config.yml` `exclude:`, the gem's `data_extractor.rb` filter, and updated script/skill/template paths — then run `oude doctor --fix`. |
| `bundle: command not found` on Debian 13 (`trixie`) | Use `bundle3.3` (e.g. `bundle3.3 install && bundle3.3 exec jekyll build`), or create `~/.local/bin/bundle -> /usr/bin/bundle3.3`. |
| Gem build fails locally | `gem build oude-mechanismen.gemspec` in the engine checkout; CI validates this on every PR. |
| Dependabot opens an inverted "downgrade" PR for `oude-mechanismen` (e.g. v0.5.3 → v0.4.1) | The gem is git-tag pinned, so Dependabot's git-ref updater mis-sorts tags without a registry. Ensure `.github/dependabot.yml` ignores `oude-mechanismen` (`oude doctor --fix` adds the rule) and bump the `tag:` in the `Gemfile` manually. |
| Generator shows `Could not load generator "<name>": HTTP 404` or `ParseError` | Verify `systems/generators/<name>_lhs.md` and `<name>_rhs.md` exist with a valid `<name>` (`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`), check the site builds via GitHub Actions `pages.yml`, and read the `file`/`list`/`line` suffix reported in the fallback block for syntax errors. |
