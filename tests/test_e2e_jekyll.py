#!/usr/bin/env python3
"""End-to-end Jekyll fixture-vault build tests (GitHub issue #34).

Builds a minimal campaign vault in a temporary directory, installs the
oude-mechanismen gem from the local repository checkout via a path Gemfile,
and runs a real ``bundle exec jekyll build``.

Post-removal scope (issues #25/#35, PR #72): the engine no longer ships
``jekyll/all-content.md`` or ``jekyll/_plugins/llm_content.rb``. These tests
verify that:

1. A default fixture vault builds cleanly with the gem's in-memory plugin
   and includes, emits ``.agents/context/catalog.json`` with Tier 1 entries,
   and does NOT emit ``_site/all-content.html``.
2. A vault that supplies its own root ``all-content.md`` override still
   builds cleanly and renders that page as a normal page — the retired
   ``Jekyll::LlmContentGenerator`` is gone, so there is nothing left to
   conflict with or yield to.

Skipped automatically when ``ruby``/``bundle`` are unavailable on the host.
All test assertions and docstrings strictly adhere to British English.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "src"))

RUBY_AVAILABLE = shutil.which("ruby") is not None and shutil.which("bundle") is not None


def _write_fixture_vault(vault: Path) -> None:
    """Scaffold a minimal Jekyll vault wired to the local engine checkout."""
    (vault / "campaigns").mkdir(parents=True)
    (vault / "_config.yml").write_text(
        "\n".join(
            [
                'title: "Fixture Vault"',
                "plugins:",
                "  - oude-mechanismen",
                "exclude:",
                '  - ".agents"',
                '  - "_gm-materials"',
                '  - "systems/generators"',
                '  - "Gemfile"',
                '  - "Gemfile.lock"',
                '  - "vendor"',
                '  - ".bundle"',
            ]
        ),
        encoding="utf-8",
    )
    (vault / "index.md").write_text(
        "---\ntitle: Home\n---\n\n# Fixture Home\n\nWelcome to the fixture vault.\n",
        encoding="utf-8",
    )
    (vault / "campaigns" / "session-001.md").write_text(
        "---\ntitle: Session 001\ntype: session\n---\n\n# Session 001\n\nThe party entered the mill.\n",
        encoding="utf-8",
    )
    (vault / "directory").mkdir()
    (vault / "directory" / "alpha.md").write_text(
        "---\ntitle: Alpha\ntype: npc\nid: alpha\n---\n\n# Alpha\n\nA fixture NPC with an explicit id.\n",
        encoding="utf-8",
    )
    gemfile = (
        'source "https://rubygems.org"\n'
        'gem "jekyll", "~> 4.4"\n'
        f'gem "oude-mechanismen", path: {json.dumps(str(REPO_ROOT))}\n'
    )
    (vault / "Gemfile").write_text(gemfile, encoding="utf-8")

    # Sample generator page and systems/generators/ pair (issue #134, design 008).
    (vault / "generators.md").write_text(
        '---\ntitle: Generators\n---\n\n# Generators\n\n{% include generator.html name="sample" %}\n',
        encoding="utf-8",
    )
    generators = vault / "systems" / "generators"
    generators.mkdir(parents=True)
    (generators / "shared_lhs.md").write_text("thing\n  alpha\n  beta\n", encoding="utf-8")
    (generators / "sample_lhs.md").write_text(
        "{import:shared}\nsample\n  [shared.thing] unit\n",
        encoding="utf-8",
    )
    (generators / "sample_rhs.md").write_text("Dossier: [sample]!\n", encoding="utf-8")
    # A symlink into a fake _gm-materials/ must never be emitted as a generator.
    gm = vault / "_gm-materials"
    gm.mkdir()
    (gm / "secret_lhs.md").write_text("secret\n  leaked\n", encoding="utf-8")
    os.symlink(gm / "secret_lhs.md", generators / "evil_lhs.md")
    (generators / "evil_rhs.md").write_text("[evil]\n", encoding="utf-8")

    # Rolling glossary in Pillar 2 (issue #128): indexed as tier-2 glossary, but its
    # relative links (sibling Pillar 2 note, Tier 1 note) must never leak _gm-materials paths.
    summaries = gm / "session-summaries"
    summaries.mkdir(parents=True)
    (summaries / "secret_note.md").write_text("---\ntitle: Secret\n---\n\nprivate\n", encoding="utf-8")
    (summaries / "rolling_glossary.md").write_text(
        "---\ntitle: Rolling Glossary\n---\n\n# Rolling Glossary\n\n## Kael Vorn\n\n- Definition: Protagonist.\n- See [secret](secret_note.md) and [Alpha](../../directory/alpha.md).\n",
        encoding="utf-8",
    )


def _run(cmd, cwd: Path, env_extra: dict, timeout: int = 600) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    env.update(env_extra)
    return subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)


@unittest.skipUnless(RUBY_AVAILABLE, "ruby and bundle executables not found on host system")
class TestE2EJekyllBuild(unittest.TestCase):
    """Real ``bundle exec jekyll build`` against a fixture vault (issue #34)."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="oude-e2e-jekyll-"))
        cls.vault = cls.tmp / "vault"
        cls.vault.mkdir()
        _write_fixture_vault(cls.vault)
        cls.bundle_env = {
            "BUNDLE_GEMFILE": str(cls.vault / "Gemfile"),
            "BUNDLE_PATH": str(cls.vault / "vendor" / "bundle"),
            "BUNDLE_APP_CONFIG": str(cls.vault / ".bundle"),
        }
        install = _run(["bundle", "install", "--quiet"], cwd=cls.vault, env_extra=cls.bundle_env)
        if install.returncode != 0:
            shutil.rmtree(cls.tmp, ignore_errors=True)
            raise unittest.SkipTest(
                f"bundle install unavailable (offline?): {install.stderr[-400:]}"
            )
        cls.build = _run(["bundle", "exec", "jekyll", "build"], cwd=cls.vault, env_extra=cls.bundle_env)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_1_build_succeeds_and_pages_render(self):
        """Verify the fixture vault builds and its pages render into _site/."""
        self.assertEqual(self.build.returncode, 0, self.build.stderr[-2000:])
        self.assertTrue((self.vault / "_site" / "index.html").is_file())
        self.assertTrue((self.vault / "_site" / "campaigns" / "session-001.html").is_file())

    def test_2_catalog_json_emitted_with_tier1_entries(self):
        """Verify the gem plugin writes .agents/context/catalog.json during the build."""
        self.assertEqual(self.build.returncode, 0, self.build.stderr[-2000:])
        catalog_path = self.vault / ".agents" / "context" / "catalog.json"
        self.assertTrue(catalog_path.is_file(), "catalog.json not generated by data_extractor")
        catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        self.assertEqual(catalog["tier"], 1)
        self.assertGreaterEqual(catalog["total_entries"], 1)
        paths = [entry["path"] for entry in catalog["entries"]]
        self.assertIn("campaigns/session-001.md", paths)
        by_path = {entry["path"]: entry for entry in catalog["entries"]}
        self.assertEqual(by_path["directory/alpha.md"]["id"], "alpha")
        self.assertIsNone(by_path["campaigns/session-001.md"]["id"])
        self.assertFalse(
            any(p.startswith("systems/generators/") for p in paths),
            f"generator files/symlinks must never enter catalog.json: {paths}",
        )

    def test_3_monolithic_all_content_html_not_generated(self):
        """Regression guard for #25/#35: no /all-content.html unless the vault ships its own."""
        self.assertEqual(self.build.returncode, 0, self.build.stderr[-2000:])
        self.assertFalse(
            (self.vault / "_site" / "all-content.html").exists(),
            "retired monolithic LLM dump must not be synthesised by the engine",
        )

    def test_4_vault_supplied_all_content_override_builds_as_normal_page(self):
        """Verify a vault's own root all-content.md builds cleanly (no engine generator conflict)."""
        override = self.vault / "all-content.md"
        override.write_text(
            "---\ntitle: Custom dump\n---\n\nCustom vault-supplied dump.\n",
            encoding="utf-8",
        )
        try:
            result = _run(
                ["bundle", "exec", "jekyll", "build"],
                cwd=self.vault,
                env_extra=self.bundle_env,
                timeout=300,
            )
            self.assertEqual(result.returncode, 0, result.stderr[-2000:])
            self.assertTrue(
                (self.vault / "_site" / "all-content.html").is_file(),
                "vault-supplied all-content.md must render as an ordinary page",
            )
        finally:
            override.unlink(missing_ok=True)

    def test_5_generator_engine_assets_emitted(self):
        """Design 008 (#134): the emitter ships the engine module and generator JSON."""
        self.assertEqual(self.build.returncode, 0, self.build.stderr[-2000:])
        site = self.vault / "_site"
        engine_js = site / "assets" / "oude" / "oude-generator.js"
        self.assertTrue(engine_js.is_file(), "emitter must ship /assets/oude/oude-generator.js")
        self.assertGreater(engine_js.stat().st_size, 0)

        generators_dir = site / "assets" / "oude" / "generators"
        self.assertTrue(generators_dir.is_dir(), "emitter must ship /assets/oude/generators/")
        emitted = sorted(p.name for p in generators_dir.iterdir())
        self.assertEqual(emitted, ["sample.json"], "only the allowlisted sample generator may be emitted")
        data = json.loads((generators_dir / "sample.json").read_text(encoding="utf-8"))
        self.assertEqual(data["name"], "sample")
        self.assertIn("sample", data["lhs"])
        self.assertIn("shared", data["imports"])
        self.assertIn("thing", data["imports"]["shared"])
        self.assertIn("[sample]", data["rhs"])

        self.assertFalse(
            (generators_dir / "evil.json").exists(),
            "a symlink into _gm-materials/ must never be emitted as a generator",
        )
        page = (site / "generators.html").read_text(encoding="utf-8")
        self.assertIn("oude-generator-output-sample", page)
        self.assertIn("assets/oude/oude-generator.js", page)

    def test_6_symlinked_generators_root_emits_nothing(self):
        """A symlinked systems/generators root (e.g. -> ../_gm-materials) must emit no generator assets."""
        generators = self.vault / "systems" / "generators"
        backup = self.vault / "systems" / "_generators_real"
        generators.rename(backup)
        os.symlink("../_gm-materials", generators)
        try:
            result = _run(
                ["bundle", "exec", "jekyll", "build"],
                cwd=self.vault,
                env_extra=self.bundle_env,
                timeout=300,
            )
            self.assertEqual(result.returncode, 0, result.stderr[-2000:])
            gen_dir = self.vault / "_site" / "assets" / "oude" / "generators"
            emitted = sorted(p.name for p in gen_dir.iterdir()) if gen_dir.is_dir() else []
            self.assertEqual(emitted, [], "a symlinked allowlist root must not emit any generator JSON")
            # The engine module itself still ships from the gem.
            self.assertTrue((self.vault / "_site" / "assets" / "oude" / "oude-generator.js").is_file())
            # No Tier-2 content leaks anywhere into the published site: Jekyll core
            # copies non-excluded files, so the fixture excludes systems/generators
            # and this scan covers all of _site, not just the emitted assets.
            site = self.vault / "_site"
            self.assertFalse((site / "systems" / "generators").exists(), "raw systems/generators must not be published")
            for asset in site.rglob("*"):
                if asset.is_file():
                    self.assertNotIn("leaked", asset.read_text(encoding="utf-8", errors="ignore"))
        finally:
            generators.unlink()
            backup.rename(generators)

    def test_7_rolling_glossary_indexed_in_pillar2_without_gm_leak(self):
        """Issue #128: glossary at _gm-materials/session-summaries/ is the sole tier-2 entry; its links never leak."""
        self.assertEqual(self.build.returncode, 0, self.build.stderr[-2000:])
        catalog = json.loads((self.vault / ".agents" / "context" / "catalog.json").read_text(encoding="utf-8"))
        by_path = {entry["path"]: entry for entry in catalog["entries"]}
        rg = "_gm-materials/session-summaries/rolling_glossary.md"
        self.assertIn(rg, by_path, "relocated glossary must be indexed")
        self.assertEqual(by_path[rg]["tier"], 2)
        self.assertEqual(by_path[rg]["type"], "glossary")
        self.assertEqual(by_path[rg]["links_out"], [], "glossary links must not be recorded")
        self.assertEqual(by_path[rg]["links_in"], [], "glossary links must not be recorded")
        self.assertNotIn("_gm-materials/session-summaries/secret_note.md", by_path, "sibling Pillar 2 note must stay excluded")
        alpha = by_path["directory/alpha.md"]
        self.assertNotIn(rg, alpha.get("links_in") or [], "glossary must not appear in a Tier 1 note's links_in")
        all_links = [l for e in catalog["entries"] for l in (e.get("links_out") or []) + (e.get("links_in") or [])]
        self.assertFalse(any("_gm-materials" in l for l in all_links), f"no _gm-materials path may leak into catalog links: {all_links}")


if __name__ == "__main__":
    unittest.main()
