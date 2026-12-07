#!/usr/bin/env python3
"""Unit and Ruby-parity tests for scripts/catalog.py (issue #129)."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "src"))
sys.path.insert(0, str(REPO_ROOT / "scripts"))

import audit_coverage  # noqa: E402
import catalog  # noqa: E402
import scribe_session  # noqa: E402
import tier2  # noqa: E402
import transcribe_session  # noqa: E402
from oude_mechanismen import cli  # noqa: E402


class TestCatalogBuilder(unittest.TestCase):
    """Tests for pure-Python Tier 1 catalogue building, staleness detection, and callers."""

    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="oude_catalog_test_")
        self.root = (Path(self.test_dir) / "vault").resolve()
        self.root.mkdir()
        (self.root / ".agents" / "context").mkdir(parents=True)
        (self.root / "_config.yml").write_text("title: Test Campaign\n", encoding="utf-8")
        (self.root / ".agents" / "context" / "tier1_sources.yml").write_text(
            "include_paths:\n  - campaigns\n  - directory\n  - systems\n"
            "exclude_paths:\n  - _inklings.md\n  - _TODO.md\n",
            encoding="utf-8",
        )

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def _write(self, rel_path: str, text: str) -> Path:
        target = self.root / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        return target

    def test_python_matches_ruby_data_extractor_parity(self):
        """Python build_catalog matches Ruby DataExtractor.extract field-for-field."""
        ruby_bin = shutil.which("ruby")
        if not ruby_bin:
            self.skipTest("ruby interpreter not available")

        self._write(
            "index.md",
            "---\ntitle: Home\n---\n\nCampaign landing page linking [Alpha](directory/alpha.md).\n",
        )
        self._write(
            "directory/alpha.md",
            "---\nid: alpha\ntitle: Captain Alpha\ntype: people\nrole: Pilot\n"
            "status: active\nlocation: Mars Orbit\n---\n\n"
            "{% comment %}[Secret](../_gm-materials/session-summaries/secret_note.md){% endcomment %}\n"
            "First seen in [Episode 1](../campaigns/ep_001.md).\n",
        )
        self._write(
            "directory/dossier_npc.md",
            "---\ntitle: Rook\ntype: people\nrole: Tech\n---\n\n"
            "```text\nSPECIALITY....: Reactor Repair\nORIGIN........: Ceres\n```\n",
        )
        self._write(
            "campaigns/ep_001.md",
            "---\ntitle: Episode 1\ntype: session\nnav_order: 1\nregion: Mars\n---\n\n"
            "The crew met [Captain Alpha](../directory/alpha.md) at dock.\n",
        )
        self._write(
            "directory/_inklings.md",
            "---\ntitle: Excluded Inklings\n---\n\nMust be excluded.\n",
        )
        self._write(
            "_gm-materials/session-summaries/rolling_glossary.md",
            "---\ntitle: Rolling Glossary\n---\n\n"
            "Unverified table terms; mentions [Alpha](../../directory/alpha.md).\n",
        )
        self._write(
            "_gm-materials/session-summaries/secret_note.md",
            "---\ntitle: Secret GM Note\n---\n\nNever exposed in catalog.json.\n",
        )
        (self.root / "systems").mkdir(parents=True, exist_ok=True)
        os.symlink("../_gm-materials", self.root / "systems" / "generators")

        data_extractor_rb = REPO_ROOT / "jekyll" / "_plugins" / "data_extractor.rb"
        ruby_script = (
            f"require 'json'; require '{data_extractor_rb}'; "
            f"OudeMechanismen::DataExtractor.extract('{self.root}', write_catalog: true)"
        )
        res = subprocess.run([ruby_bin, "-e", ruby_script], capture_output=True, text=True, check=False)
        self.assertEqual(res.returncode, 0, res.stderr)

        catalog_path = self.root / ".agents" / "context" / "catalog.json"
        ruby_catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        catalog_path.unlink()

        py_catalog = catalog.build_catalog(self.root, write=True)
        self.assertEqual(
            tier2.payload_without_generated(py_catalog),
            tier2.payload_without_generated(ruby_catalog),
        )

    def test_unchanged_rebuild_preserves_generated_timestamp(self):
        """Rebuilding unchanged content preserves existing `generated` and skips rewrite."""
        self._write("directory/vorn.md", "---\ntitle: Kael Vorn\ntype: people\n---\n\nSpacer.\n")
        first = catalog.build_catalog(self.root, write=True)
        catalog_path = self.root / ".agents" / "context" / "catalog.json"
        first_mtime = catalog_path.stat().st_mtime_ns
        time.sleep(0.01)

        second = catalog.build_catalog(self.root, write=True)
        self.assertEqual(second["generated"], first["generated"])
        self.assertEqual(catalog_path.stat().st_mtime_ns, first_mtime)

    def test_transcribe_and_scribe_auto_build_missing_and_stale_catalog(self):
        """Missing or stale catalog.json is rebuilt automatically by transcribe and scribe."""
        self._write(
            "directory/kael.md",
            "---\ntitle: Kael Vorn\ntype: people\nrole: Navigator\nregion: Belt\n---\n\n"
            "Experienced pilot from [Episode 1](../campaigns/my_arc/ep_001.md).\n",
        )
        self._write(
            "campaigns/my_arc/ep_001.md",
            "---\ntitle: Episode 1\ntype: session\nnav_order: 1\n---\n\nCrew launched.\n",
        )

        glossary_out = self.root / "_gm-materials" / "session-summaries" / "s01_glossary.md"
        with contextlib.redirect_stderr(io.StringIO()) as err:
            content, nouns = transcribe_session.build_dynamic_glossary(
                self.root, glossary_out, "s01", defaults={"campaign_subfolder": "campaigns/my_arc"}
            )
        self.assertIn("rebuilding .agents/context/catalog.json in Python", err.getvalue())
        self.assertIn("Kael Vorn", content)
        self.assertIn("Kael Vorn", nouns)
        self.assertTrue((self.root / ".agents" / "context" / "catalog.json").is_file())

        # Modify/add a Tier 1 file with a newer mtime than catalog.json -> scribe detects staleness and refreshes
        time.sleep(0.02)
        self._write(
            "directory/vesper.md",
            "---\ntitle: Vesper Station\ntype: location\n---\n\nOrbital dock.\n",
        )
        with contextlib.redirect_stderr(io.StringIO()) as err2:
            titles = scribe_session.load_catalog_titles(self.root)
        self.assertIn("rebuilding .agents/context/catalog.json in Python", err2.getvalue())
        self.assertIn("kael vorn", titles)
        self.assertIn("vesper station", titles)

    def test_rolling_glossary_update_triggers_staleness_refresh(self):
        """Newer _gm-materials/session-summaries/rolling_glossary.md refreshes catalog.json."""
        self._write("directory/kael.md", "---\ntitle: Kael Vorn\ntype: people\n---\n\nSpacer.\n")
        catalog.build_catalog(self.root, write=True)
        time.sleep(0.02)
        self._write(
            "_gm-materials/session-summaries/rolling_glossary.md",
            "---\ntitle: Rolling Glossary\n---\n\n## New Term\n\n- Definition: Pending.\n",
        )
        status, _, _ = catalog.inspect_catalog(self.root)
        self.assertEqual(status, "stale")
        titles = scribe_session.load_catalog_titles(self.root)
        self.assertIn("rolling glossary", titles)

    def test_deletion_in_tier1_dir_triggers_staleness_refresh(self):
        """Deleting a Tier 1 note updates its directory mtime and refreshes catalog.json."""
        temp_npc = self._write("directory/temp_npc.md", "---\ntitle: Temp NPC\ntype: people\n---\n\nGone soon.\n")
        catalog.build_catalog(self.root, write=True)
        time.sleep(0.02)
        temp_npc.unlink()
        status, _, _ = catalog.inspect_catalog(self.root)
        self.assertEqual(status, "stale")
        titles = scribe_session.load_catalog_titles(self.root)
        self.assertNotIn("temp npc", titles)

    def test_tier2_cli_refreshes_missing_catalog_but_fails_loudly_on_corrupt(self):
        """oude tier2 refreshes missing catalog.json for joins, yet preserves loud FAIL on corrupt JSON."""
        self._write("directory/alpha.md", "---\nid: alpha\ntitle: Alpha\ntype: people\n---\n\nPilot.\n")
        self._write(
            "_gm-materials/rulings/R-001_pact.md",
            "---\nid: R-001\ntitle: Pact\ndate: 2026-12-01\nkind: ruling\nstatus: active\n"
            "fact: Alpha signed the pact.\nentities: [alpha]\n---\n\nDetails.\n",
        )
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            rc = tier2.main(["--root", str(self.root)])
        self.assertEqual(rc, 0)
        tier2_cache = json.loads((self.root / "_gm-materials" / ".cache" / "tier2.json").read_text(encoding="utf-8"))
        self.assertEqual(tier2_cache["entries"][0]["resolved_entities"], {"alpha": "directory/alpha.md"})

        # Corrupt catalog.json must still FAIL loudly without being silently overwritten
        catalog_path = self.root / ".agents" / "context" / "catalog.json"
        catalog_path.write_text("{corrupt", encoding="utf-8")
        err = io.StringIO()
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            rc_corrupt = tier2.main(["--root", str(self.root)])
        self.assertEqual(rc_corrupt, 1)
        self.assertIn("not valid JSON", err.getvalue())
        self.assertEqual(catalog_path.read_text(encoding="utf-8"), "{corrupt")

    def test_audit_coverage_uses_catalog_fallback(self):
        """audit_coverage.audit_untapped_factions stays read-only and populates catalog titles when catalog.json is absent."""
        self._write("directory/zeta.md", "---\ntitle: Zeta Syndicate\ntype: faction\n---\n\nSmugglers.\n")
        route_graph = {
            "station_lore": {
                "Port": {
                    "canon_entities": [{"name": "Zeta Syndicate", "type": "faction"}],
                    "road_hazards": [],
                }
            }
        }
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            res = audit_coverage.audit_untapped_factions("Port", [], route_graph, self.root, {})
        self.assertEqual([e["name"] for e in res["current_station"]["introduced"]], ["Zeta Syndicate"])
        self.assertEqual(err.getvalue(), "")
        self.assertFalse((self.root / ".agents" / "context" / "catalog.json").exists())

    def test_oude_catalog_cli_and_doctor_fix_python_fallback(self):
        """oude catalog CLI works standalone, doctor check warns on stale sources, and doctor --fix falls back to Python."""
        self._write("directory/beta.md", "---\ntitle: Beta Hub\ntype: location\n---\n\nStation.\n")
        with contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()):
            rc = catalog.main(["--root", str(self.root)])
        self.assertEqual(rc, 0)
        self.assertIn("Catalogue ready at .agents/context/catalog.json", out.getvalue())

        catalog_path = self.root / ".agents" / "context" / "catalog.json"
        catalog_path.unlink()
        self.assertEqual(cli.main(["catalog", "--root", str(self.root), "--quiet"]), 0)
        self.assertTrue(catalog_path.is_file())

        # Remove catalog.json and run doctor --fix without Bundler
        with patch.object(cli, "_enable_auto_branch_deletion", return_value=True), \
             patch.object(cli, "_install_skills", return_value=0):
            cli._init_repository(self.root)
        catalog_path.unlink(missing_ok=True)

        with patch.object(cli, "_find_bundle_cmd", return_value=None), \
             patch("sys.stdout", new=io.StringIO()) as doc_out:
            rc_doc = cli._doctor(self.root, fix=True)
        self.assertEqual(rc_doc, 0)
        self.assertIn("Rebuilt Tier 1 catalogue in Python", doc_out.getvalue())
        self.assertTrue(catalog_path.is_file())

        # Check-only doctor emits a stale-source advisory when Tier 1 files become newer
        time.sleep(0.02)
        self._write("directory/gamma.md", "---\ntitle: Gamma Outpost\ntype: location\n---\n\nRelay.\n")
        with patch.object(cli, "_find_bundle_cmd", return_value=None), \
             patch("sys.stdout", new=io.StringIO()) as chk_out:
            rc_chk = cli._doctor(self.root, fix=False)
        self.assertEqual(rc_chk, 0)
        self.assertIn("Tier 1 sources or rolling glossary are newer than catalog.json", chk_out.getvalue())
        self.assertNotIn("Tier 1 catalogue cache compiled", chk_out.getvalue())


if __name__ == "__main__":
    unittest.main()
