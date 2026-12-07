#!/usr/bin/env python3
"""
scripts/catalog.py — Pure-Python Tier 1 catalogue builder (`oude catalog`).

Generates and refreshes `.agents/context/catalog.json` directly from Tier 1
Markdown sources and `_gm-materials/session-summaries/rolling_glossary.md`
without requiring Ruby or Jekyll. Matches the schema and exclusion rules of
`jekyll/_plugins/data_extractor.rb`.

Usage:
  python3 scripts/catalog.py [--root PATH] [--force] [--quiet]

Exit code is 0 on success, 2 when --root is not a directory.
All messages and docstrings strictly adhere to British English.
"""

import argparse
import json
import os
import posixpath
import re
import sys
import tempfile
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import unquote

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

import tier2  # noqa: E402

CATALOG_REL_PATH = tier2.CATALOG_REL_PATH
TIER1_CONFIG_REL_PATH = Path(".agents") / "context" / "tier1_sources.yml"
ROLLING_GLOSSARY_REL = "_gm-materials/session-summaries/rolling_glossary.md"
SKIPPED_DIR_SEGMENTS = frozenset({"_site", "vendor", "_plugins", "_gm-materials"})

FRONT_MATTER_RE = tier2.FRONT_MATTER_RE
LINK_RE = re.compile(r"(?<!\!)\[([^\n]*?)\]\(([^\n]*?)\)")
IMAGE_RE = re.compile(r"!\[[^\n]*?\]\([^\n]*?\)")
FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
LIQUID_COMMENT_RE = re.compile(r"\{%-?\s*comment\s*-?%\}.*?\{%-?\s*endcomment\s*-?%\}", re.DOTALL)
LIQUID_TAG_RE = re.compile(r"\{%.*?%\}", re.DOTALL)
LIQUID_EXPR_RE = re.compile(r"\{\{.*?\}\}", re.DOTALL)
KRAMDOWN_ATTR_RE = re.compile(r"\{:\s*\..*?\s*\}")
HEADING_LINE_RE = re.compile(r"^\s*#")
DOSSIER_FIELD_RE = re.compile(
    r"(?:SPECIALITY|ORIGIN|PATCH|PHYSICAL NOTES|VICE|VOCAL PATTERN)\.{2,}:[ \t]*([^\r\n]+)",
    re.IGNORECASE,
)


def _engine_version() -> str:
    """Resolve the active oude-mechanismen version for catalog.json stamping."""
    try:
        from oude_mechanismen import __version__  # type: ignore

        return str(__version__)
    except ImportError:
        pass
    version_file = Path(__file__).resolve().parent.parent / "VERSION"
    if version_file.is_file():
        return version_file.read_text(encoding="utf-8").strip()
    return "unknown"


def _json_scalar(value: Any) -> Any:
    """Normalise YAML values (such as dates) for JSON serialisation."""
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, list):
        return [_json_scalar(item) for item in value]
    if isinstance(value, dict):
        return {str(k): _json_scalar(v) for k, v in value.items()}
    return value


def _discover_markdown_files(repo_root: Path) -> List[str]:
    """Return sorted relative POSIX paths matching data_extractor.rb discovery."""
    resolved_root = repo_root.resolve()
    discovered: List[str] = []

    for dirpath, dirnames, filenames in os.walk(resolved_root, followlinks=False):
        rel_dir = Path(dirpath).relative_to(resolved_root)
        # Prune dot-directories, engine/build directories, and systems/generators
        kept_dirs: List[str] = []
        for d in sorted(dirnames):
            if d.startswith(".") or d in SKIPPED_DIR_SEGMENTS:
                continue
            sub_rel = (rel_dir / d).as_posix() if rel_dir.parts else d
            if sub_rel == "systems/generators" or sub_rel.startswith("systems/generators/"):
                continue
            if (Path(dirpath) / d).is_symlink():
                continue
            kept_dirs.append(d)
        dirnames[:] = kept_dirs

        for fname in sorted(filenames):
            if fname.startswith(".") or not fname.lower().endswith(".md"):
                continue
            fpath = Path(dirpath) / fname
            if fpath.is_symlink():
                try:
                    if not fpath.resolve().is_relative_to(resolved_root):
                        continue
                except OSError:
                    continue
            rel_posix = (rel_dir / fname).as_posix() if rel_dir.parts else fname
            if rel_posix.startswith("systems/generators/"):
                continue
            discovered.append(rel_posix)

    if (resolved_root / ROLLING_GLOSSARY_REL).is_file() and ROLLING_GLOSSARY_REL not in discovered:
        discovered.append(ROLLING_GLOSSARY_REL)

    return discovered


def _parse_front_matter(content: str) -> Tuple[Dict[str, Any], str]:
    """Split Markdown content into (front_matter_dict, body)."""
    match = FRONT_MATTER_RE.match(content)
    if not match:
        return {}, content
    fm_raw = match.group(1)
    body = match.group(2) if match.group(2) is not None else ""
    try:
        parsed = yaml.safe_load(fm_raw) or {}
    except yaml.YAMLError:
        parsed = {}
    if not isinstance(parsed, dict):
        parsed = {}
    return parsed, body


def _extract_summary(body: str) -> Optional[str]:
    """Extract first prose paragraph or dot-matrix dossier summary (mirrors data_extractor.rb)."""
    clean_body = LIQUID_COMMENT_RE.sub("", body)
    clean_body = LIQUID_TAG_RE.sub("", clean_body)
    clean_body = LIQUID_EXPR_RE.sub("", clean_body)
    clean_body = KRAMDOWN_ATTR_RE.sub("", clean_body)

    prose_body = FENCE_RE.sub("", clean_body)
    prose_body = IMAGE_RE.sub("", prose_body)
    prose_body = "".join(line for line in prose_body.splitlines(keepends=True) if not HEADING_LINE_RE.match(line))

    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", prose_body) if p.strip()]
    first_p = next(
        (p for p in paragraphs if not p.startswith("---") and "english version below" not in p.lower()),
        None,
    )
    if first_p is not None:
        return re.sub(r"\s+", " ", first_p).strip()

    dossier_fields: List[str] = []
    for match in DOSSIER_FIELD_RE.finditer(body):
        cleaned = match.group(1).strip()
        if not cleaned or ".." in cleaned or cleaned.startswith("---"):
            continue
        dossier_fields.append(cleaned)
    return " | ".join(dossier_fields) if dossier_fields else None


def _extract_internal_links(
    md_contents: Dict[str, str],
) -> Tuple[Dict[str, List[str]], Dict[str, List[str]]]:
    """Build outbound/inbound internal link maps, excluding Pillar 2 glossary and _gm-materials targets."""
    outbound: Dict[str, List[str]] = {path: [] for path in md_contents}
    inbound: Dict[str, List[str]] = {}

    for file_path, content in md_contents.items():
        if file_path == ROLLING_GLOSSARY_REL:
            continue
        dir_path = posixpath.dirname(file_path)
        for match in LINK_RE.finditer(content):
            text, url = match.group(1), match.group(2)
            if any(tok in text for tok in ("{{", "}}", "+", '"')):
                continue
            if any(tok in url for tok in ("{{", "}}", "+", '"')):
                continue
            if url.startswith(("http://", "https://")):
                continue

            clean_url = url.split("#", 1)[0]
            if not clean_url:
                continue
            guard_url = unquote(clean_url.split("?", 1)[0])
            if any(seg.lower() == "_gm-materials" for seg in guard_url.split("/")):
                continue

            joined = posixpath.join(dir_path, clean_url) if dir_path else clean_url
            resolved_path = posixpath.normpath(joined)
            if any(seg.lower() == "_gm-materials" for seg in resolved_path.split("/")):
                continue

            if resolved_path not in outbound[file_path]:
                outbound[file_path].append(resolved_path)
            inbound.setdefault(resolved_path, [])
            if file_path not in inbound[resolved_path]:
                inbound[resolved_path].append(file_path)

    return outbound, inbound


def _atomic_write_json(path: Path, payload: Dict[str, Any]) -> None:
    """Write JSON atomically with UTF-8 encoding and no stray temp files."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload, indent=2, ensure_ascii=False)
    fd, tmp_name = tempfile.mkstemp(prefix=".catalog_", suffix=".tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(text)
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def build_catalog(repo_root: Path, *, write: bool = True) -> Dict[str, Any]:
    """Compile the Tier 1 semantic catalogue directly from Markdown notes on disk."""
    resolved_root = repo_root.resolve()
    md_files = _discover_markdown_files(resolved_root)

    md_contents: Dict[str, str] = {}
    for rel_path in md_files:
        try:
            md_contents[rel_path] = (resolved_root / rel_path).read_text(encoding="utf-8", errors="replace")
        except OSError:
            md_contents[rel_path] = ""

    outbound, inbound = _extract_internal_links(md_contents)
    include_paths, exclude_paths = tier2.load_tier1_config(resolved_root)

    catalog_entries: List[Dict[str, Any]] = []
    for file_path in md_files:
        included = (file_path == ROLLING_GLOSSARY_REL) or any(
            file_path == inc or file_path.startswith(f"{inc}/") for inc in include_paths
        )
        excluded = (file_path != ROLLING_GLOSSARY_REL) and tier2.is_excluded(file_path, exclude_paths)
        if not (included and not excluded):
            continue

        content = md_contents[file_path]
        fm, body = _parse_front_matter(content)

        raw_id = fm.get("id")
        entry_id = str(raw_id).strip() if raw_id is not None else None
        if not entry_id:
            entry_id = None

        raw_title = fm.get("title")
        title = _json_scalar(raw_title) if raw_title not in (None, "", False) else Path(file_path).stem

        raw_type = fm.get("type")
        entry_type = (
            _json_scalar(raw_type)
            if raw_type not in (None, "", False)
            else ("glossary" if file_path == ROLLING_GLOSSARY_REL else "misc")
        )

        raw_nav = fm.get("nav_order")
        nav_order = None if raw_nav is None or raw_nav is False else str(_json_scalar(raw_nav))

        region = fm.get("region")
        if region in (None, "", False):
            region = fm.get("location")

        catalog_entries.append(
            {
                "path": file_path,
                "id": entry_id,
                "title": title,
                "type": entry_type,
                "parent": _json_scalar(fm.get("parent")),
                "role": _json_scalar(fm.get("role")),
                "status": _json_scalar(fm.get("status")),
                "region": _json_scalar(region),
                "nav_order": nav_order,
                "summary": _extract_summary(body),
                "links_out": sorted(outbound.get(file_path, [])),
                "links_in": sorted(inbound.get(file_path, [])),
                "sha": tier2.sha8(content.encode("utf-8")),
                "tier": 2 if file_path == ROLLING_GLOSSARY_REL else 1,
            }
        )

    sorted_entries = sorted(
        catalog_entries,
        key=lambda e: (str(e["type"] or ""), str(e["title"] or ""), str(e["path"] or "")),
    )

    base_catalog_data: Dict[str, Any] = {
        "engine_version": _engine_version(),
        "tier": 1,
        "total_entries": len(sorted_entries),
        "entries": sorted_entries,
    }

    catalog_path = resolved_root / CATALOG_REL_PATH
    generated_time = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    should_write = True

    if catalog_path.is_file():
        try:
            existing = json.loads(catalog_path.read_text(encoding="utf-8"))
            if isinstance(existing, dict) and tier2.payload_without_generated(existing) == base_catalog_data:
                should_write = False
                if isinstance(existing.get("generated"), str) and existing["generated"]:
                    generated_time = existing["generated"]
        except (OSError, ValueError):
            should_write = True

    catalog_data = {"generated": generated_time, **base_catalog_data}
    if write and should_write:
        _atomic_write_json(catalog_path, catalog_data)

    return catalog_data


def _relevant_source_mtime_ns(repo_root: Path) -> Optional[int]:
    """Return the newest mtime_ns across Tier 1 Markdown inputs, tier1_sources.yml, and rolling_glossary.md."""
    resolved_root = repo_root.resolve()
    include_paths, exclude_paths = tier2.load_tier1_config(resolved_root)
    newest_ns: Optional[int] = None

    def _bump(path: Path) -> None:
        nonlocal newest_ns
        try:
            mtime = path.stat().st_mtime_ns
        except OSError:
            return
        if newest_ns is None or mtime > newest_ns:
            newest_ns = mtime

    cfg_path = resolved_root / TIER1_CONFIG_REL_PATH
    if cfg_path.is_file():
        _bump(cfg_path)

    glossary_path = resolved_root / ROLLING_GLOSSARY_REL
    if glossary_path.is_file():
        _bump(glossary_path)
    elif glossary_path.parent.is_dir():
        _bump(glossary_path.parent)

    for rel_path in _discover_markdown_files(resolved_root):
        included = (rel_path == ROLLING_GLOSSARY_REL) or any(
            rel_path == inc or rel_path.startswith(f"{inc}/") for inc in include_paths
        )
        excluded = (rel_path != ROLLING_GLOSSARY_REL) and tier2.is_excluded(rel_path, exclude_paths)
        if included and not excluded:
            _bump(resolved_root / rel_path)

    # Also track existing Tier 1 directories so deletions trigger staleness without
    # false-triggering on synthetic catalog fixtures with no source directories on disk.
    for inc in include_paths:
        inc_path = resolved_root / inc
        if inc_path.is_dir():
            _bump(inc_path)
            for dirpath, dirnames, _ in os.walk(inc_path, followlinks=False):
                dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in SKIPPED_DIR_SEGMENTS]
                _bump(Path(dirpath))

    return newest_ns


def inspect_catalog(repo_root: Path) -> Tuple[str, Optional[Dict[str, Any]], Optional[str]]:
    """Return (status, parsed_data, detail) where status is 'fresh', 'missing', 'invalid', or 'stale'."""
    catalog_path = repo_root.resolve() / CATALOG_REL_PATH
    if not catalog_path.is_file():
        return "missing", None, "absent"
    try:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return "invalid", None, str(exc)
    if not isinstance(data, dict) or not isinstance(data.get("entries"), list):
        return "invalid", None, "missing entries list"

    try:
        catalog_mtime_ns = catalog_path.stat().st_mtime_ns
    except OSError as exc:
        return "invalid", None, str(exc)

    source_mtime_ns = _relevant_source_mtime_ns(repo_root)
    if source_mtime_ns is not None and source_mtime_ns > catalog_mtime_ns:
        return "stale", data, "Tier 1 sources or rolling glossary are newer than catalog.json"

    return "fresh", data, None


def ensure_catalog(
    repo_root: Path,
    *,
    force: bool = False,
    refresh_on_corrupt: bool = True,
    announce: bool = True,
    write: bool = True,
) -> Dict[str, Any]:
    """Load catalog.json if fresh, otherwise rebuild it in Python (writing if `write` is True).

    When `refresh_on_corrupt` is False and catalog.json is present but invalid
    JSON, returns `{}` without overwriting so strict validators (such as
    `tier2.compile_tier2_index`) can still fail loudly on corrupt caches.
    """
    resolved_root = repo_root.resolve()
    if force:
        if announce:
            print("[INFO] Rebuilding .agents/context/catalog.json from disk...", file=sys.stderr)
        return build_catalog(resolved_root, write=write)

    status, data, detail = inspect_catalog(resolved_root)
    if status == "fresh" and data is not None:
        return data
    if status == "invalid" and not refresh_on_corrupt:
        return {}

    if announce:
        reason = {
            "missing": "catalog.json is absent",
            "invalid": f"catalog.json is unreadable ({detail})",
            "stale": detail or "catalog.json is stale",
        }.get(status, status)
        action = "rebuilding .agents/context/catalog.json" if write else "computing Tier 1 catalogue in memory"
        print(f"[INFO] {reason}; {action} in Python...", file=sys.stderr)
    return build_catalog(resolved_root, write=write)


def main(argv: Optional[List[str]] = None) -> int:
    """CLI entrypoint for `oude catalog`."""
    parser = argparse.ArgumentParser(
        prog="catalog",
        description="Build or refresh .agents/context/catalog.json directly from Tier 1 Markdown notes.",
    )
    parser.add_argument(
        "--root",
        default=".",
        help="Campaign vault root (default: current directory).",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rebuild catalog.json unconditionally even when timestamps look fresh.",
    )
    parser.add_argument(
        "--quiet",
        action="store_true",
        help="Suppress status output.",
    )
    args = parser.parse_args(argv)

    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"Error: root '{root}' is not a directory", file=sys.stderr)
        return 2

    data = ensure_catalog(root, force=args.force, announce=not args.quiet)
    if not args.quiet:
        print(
            f"Catalogue ready at {CATALOG_REL_PATH.as_posix()} "
            f"({data.get('total_entries', 0)} entries, engine_version {data.get('engine_version')})."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
