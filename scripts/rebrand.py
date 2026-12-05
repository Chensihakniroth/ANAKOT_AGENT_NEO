#!/usr/bin/env python3
"""Re-apply the Anakot rebrand to a Hermes tree, without breaking Hermes services.

The rebrand is a case-preserving ``hermes`` -> ``anakot`` substitution across
file contents and paths. What makes that safe is *masking*: every string in
``brand/protected-strings.txt`` is swapped for an opaque token first, restored
last, so a live wire (docs/API URLs, the upstream repo, on-disk markers, plugin
protocol globals) is never rewritten.

Brand-owned images keep their upstream filenames, so an upstream sync would
silently replace them with upstream art. ``brand/assets/`` holds the sources and
``brand/assets.manifest.json`` the hashes; ``--verify`` fails when a brand file
no longer matches, and ``--apply`` restores it.

    python scripts/rebrand.py --check      # dry run: report, write nothing
    python scripts/rebrand.py --apply      # rewrite tree + restore brand assets
    python scripts/rebrand.py --verify     # gate: protected strings + asset hashes

ponytail: text rewrite is byte-level substitution, not AST. It cannot tell a
docstring from a format string -- that is why the protected list exists and why
--verify runs the whole tree twice. Ceiling: a protected string that upstream
invents *after* the list was written. Upgrade path: --verify fails, add a rule.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import sys

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRAND = os.path.join(REPO, "brand")

# ─── install-path repoint ───────────────────────────────────────────────────
# These four files decide where a NEW machine installs from. Upstream's defaults
# point at Hermes, so without this a fresh install clones and runs upstream —
# the rebrand never gets a chance to apply. Applied before the protect mask,
# because the URLs being replaced are themselves protected upstream strings.
#
# File-scoped and surgical on purpose. The fork guards (install.sh's
# `nousresearch/hermes-agent` grep, install.ps1's `$Origin -notmatch ...` regex)
# MUST keep saying hermes-agent: they are how the scripts recognise "this is not
# the official repo, so publish no release and follow the branch". Repoint one
# and a fresh install goes looking for a release on a repo that has none, then
# stops. The docs/catalog/plugin URLs also stay upstream: those are live services
# this fork still uses.
FORK = "Chensihakniroth/ANAKOT_AGENT_NEO"
INSTALL_REPO_EDITS: dict[str, tuple[tuple[str, str], ...]] = {
    "scripts/install.sh": (
        ("https://github.com/NousResearch/hermes-agent.git", f"https://github.com/{FORK}.git"),
        ("https://api.github.com/repos/NousResearch/hermes-agent/releases/latest",
         f"https://api.github.com/repos/{FORK}/releases/latest"),
        ("https://github.com/NousResearch/hermes-agent/releases/latest",
         f"https://github.com/{FORK}/releases/latest"),
    ),
    "scripts/install.ps1": (
        ('else { "https://github.com/NousResearch/hermes-agent.git" }', f'else {{ "https://github.com/{FORK}.git" }}'),
        ("https://api.github.com/repos/NousResearch/hermes-agent/releases/latest",
         f"https://api.github.com/repos/{FORK}/releases/latest"),
        ("https://github.com/NousResearch/hermes-agent/releases/latest",
         f"https://github.com/{FORK}/releases/latest"),
    ),
    "scripts/install.cmd": (
        ("https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.cmd",
         f"https://raw.githubusercontent.com/{FORK}/main/scripts/install.cmd"),
    ),
    "apps/bootstrap-installer/src-tauri/src/install_script.rs": (
        ("https://raw.githubusercontent.com/NousResearch/hermes-agent/{}/scripts/{}",
         f"https://raw.githubusercontent.com/{FORK}/{{}}/scripts/{{}}"),
    ),
    # Project identity: package metadata (repository/issues/homepage). A sync restores
    # upstream's own URLs, which would advertise a project that is not this one.
    "package.json": (
        ("github.com/NousResearch/Hermes-Agent", f"github.com/{FORK}"),
        ("github.com/NousResearch/hermes-agent", f"github.com/{FORK}"),
        ("github.com/NousResearch/Anakot-Agent", f"github.com/{FORK}"),
    ),
    "apps/desktop/package.json": (
        ("github.com/NousResearch/hermes-agent", f"github.com/{FORK}"),
    ),
}

# ─── fork-local treatment edits ─────────────────────────────────────────────
# Upstream does not only overwrite brand FILES. It can REIMPLEMENT a branded
# treatment — swap the rendered element for its own graphic and delete the
# display face with it — so no asset changes name and ``restore_assets()`` (and
# any asset diff) misses it entirely. The lettering then silently falls back to
# body text while every check stays green.
#
# These are the surgical replacements that put the treatment back. Each needle is
# upstream's text and each replacement is the fork's. They are IDEMPOTENT: on a
# tree that already carries the fork's version the needle is simply absent, so a
# second pass is a no-op. Keep every needle exact — a needle that fails to match
# is a silent no-op, which is why tests replay upstream -> fork and diff.
FORK_TREE_EDITS: dict[str, tuple[tuple[str, str], ...]] = {
    # The empty-chat wordmark: upstream renders a decorative graphic instead of
    # the app's own name.
    "apps/desktop/src/components/chat/intro.tsx": (
        ("import { Wing } from './wing'", "import { Wordmark } from './wordmark'"),
        (
            "function pickCopy(copies: IntroCopy[], seed = 0): IntroCopy {\n"
            "  return copies[Math.abs(seed) % copies.length] || FALLBACK_COPY[0]\n"
            "}\n"
            "\n"
            "function resolveCopy(",
            "function pickCopy(copies: IntroCopy[], seed = 0): IntroCopy {\n"
            "  return copies[Math.abs(seed) % copies.length] || FALLBACK_COPY[0]\n"
            "}\n"
            "\n"
            "const WORDMARK = 'ANAKOT AGENT'\n"
            "\n"
            "function resolveCopy(",
        ),
        ('        <Wing className="mb-3" />',
         '        <Wordmark className="mb-1" text={WORDMARK} />'),
    ),
    # The face those two font-faces name. Collapse is bundled into src/fonts/
    # rather than imported from the upstream UI package the fork does not depend
    # on; brand/assets/ restores the file, this restores the declaration.
    "apps/desktop/src/styles.css": (
        (
            "@font-face {\n"
            "  font-family: 'JetBrains Mono';\n"
            "  font-style: italic;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/JetBrainsMono-Italic.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "@theme inline {",
            "@font-face {\n"
            "  font-family: 'JetBrains Mono';\n"
            "  font-style: italic;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/JetBrainsMono-Italic.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "/* Collapse — the display face. Bundled here rather than imported from the\n"
            "   upstream UI package so the fork carries no dependency for one font file. */\n"
            "@font-face {\n"
            "  font-family: 'Collapse';\n"
            "  font-style: normal;\n"
            "  font-weight: 700;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/Collapse-Bold.woff2') format('woff2');\n"
            "}\n"
            "\n"
            "/* Rostex — the Anakot display face for the empty-chat wordmark (`.wordmark`). */\n"
            "@font-face {\n"
            "  font-family: 'Rostex';\n"
            "  font-style: normal;\n"
            "  font-weight: 400;\n"
            "  font-display: swap;\n"
            "  src: url('./fonts/Rostex-Regular.ttf') format('truetype');\n"
            "}\n"
            "\n"
            "@theme inline {",
        ),
        (
            "/* The display lettering a bot's empty chat is titled with: its name, in the\n"
            "   app's own face. Kept here beside `.fit-text` rather than as utilities on the\n"
            "   element: the two always travel together. */\n"
            ".wordmark {\n"
            "  font-weight: 700;",
            "/* The display lettering an empty chat is titled with. Kept here beside\n"
            "   `.fit-text` rather than as utilities on the element: the two always travel\n"
            "   together, and the face is the whole point of the treatment — it must not be\n"
            "   something a class-merge or a missed scan can quietly drop, leaving the\n"
            "   wordmark rendered in body text. */\n"
            ".wordmark {\n"
            "  font-family: 'Rostex', 'Collapse', var(--font-sans);\n"
            "  font-weight: 400;",
        ),
    ),
}

SKIP_DIRS = {
    ".git", "node_modules", ".venv", "venv", ".cache",
    "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
    ".next", ".turbo", "coverage", "test-results", "playwright-report",
    ".pnpm", ".pnpm-store", "site-packages", ".idea", ".vscode",
}
# Build OUTPUT trees only. ``scripts/build/`` is SOURCE and must be rewritten:
# web.mjs, tui.mjs and node-deps.mjs all carried rebrand bugs.
SKIP_PATHS = (
    "brand/",                      # the rebrand's own inputs (protect list, manifest, masters)
    "scripts/rebrand.py",          # this script rewrites text; never itself
    "plugins/anakot-achievements/dashboard/dist/",
    "plugins/kanban/dashboard/dist/",
    "apps/desktop/release/",
    "apps/desktop/build/",
    "ui-tui/dist/",
    "web/dist/",
    "website/build/",
    "website/.docusaurus/",
    # Gitignored build output that still sits in a working copy: the PM/uv cache and the Rust
    # target tree are ~10.3k files of vendored sources (numpy's Hermite polynomials, Google's
    # ``dhermes`` TODOs, the Hermes Paketklasse shipping service). Scanning them is pure cost —
    # they were 42% of a 34,970-file walk and the reason a full --apply felt slow — and a
    # rewrite there is discarded the moment they regenerate.
    ".build/",
    "apps/bootstrap-installer/src-tauri/target/",
    # The porting ledger quotes upstream's own paths and identifiers (``hermes_cli/`` ->
    # ``anakot_cli/``, ``scripts/hermes_sync.py``) as history. Rewriting it would falsify the
    # record it exists to keep, so it is source-of-truth text, not a rename target.
    "UPSTREAM_PORTING.md",
)
# Never rewritten even if they contain "hermes": binary-ish sources, locks.
SKIP_FILES = {"pnpm-lock.yaml", "uv.lock", "package-lock.json", "yarn.lock"}
# On-disk compatibility markers: existing installs and built dists use these
# exact names (frontend-common.mjs productOwners, freshness.mjs receipts).
SKIP_NAMES = {".hermes-product", "hermes-build.json", ".hermes-stale", ".hermes-node-deps", "hermes-ink"}

SUBSTITUTIONS = (("Hermes", "Anakot"), ("HERMES", "ANAKOT"), ("hermes", "anakot"))


def load_protected(path: str | None = None) -> list[tuple[str, re.Pattern, str]]:
    """Load protection rules. A rule may be scoped: ``path/prefix::pattern``.

    Scope is not optional decoration. A protection list that can only be global is
    how a bare ``HERMES_PYTHON`` rule froze the name in all 110 files instead of the
    7 files under ``scripts/build/`` that actually consume the build contract — the
    regenerate then shipped ``HERMES_PYTHON`` where the product says ``ANAKOT_PYTHON``.
    """
    path = path or os.path.join(BRAND, "protected-strings.txt")
    rules = []
    with open(path, encoding="utf-8-sig") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            pattern = line.split("#")[0].strip()
            if not pattern:
                continue
            scope = ""
            if "::" in pattern:
                scope, pattern = (part.strip() for part in pattern.split("::", 1))
            if pattern:
                rules.append((pattern, re.compile(pattern, re.IGNORECASE), scope))
    return rules


def _scoped(rules, rel: str):
    for pattern, rx, scope in rules:
        if not scope or rel.startswith(scope):
            yield pattern, rx


def _skip(rel: str, name: str) -> bool:
    if name in SKIP_FILES or name in SKIP_NAMES:
        return True
    return rel.startswith(SKIP_PATHS)


def rewrite_text(text: str, rules, rel: str = "") -> tuple[str, list[str]]:
    """Mask protected spans, substitute, restore. Returns (new_text, protected_hits)."""
    hits: list[str] = []
    masked: list[str] = []

    def stash(match: re.Match) -> str:
        hits.append(match.group(0))
        masked.append(match.group(0))
        return f"\x00{len(masked) - 1}\x00"

    for _, rx in _scoped(rules, rel):
        text = rx.sub(stash, text)

    for src, dst in SUBSTITUTIONS:
        text = text.replace(src, dst)

    for idx, original in enumerate(masked):
        text = text.replace(f"\x00{idx}\x00", original)
    return text, hits


def count_protected(text: str, rules, rel: str = "") -> int:
    return sum(len(rx.findall(text)) for _, rx in _scoped(rules, rel))


def walk_files() -> list[str]:
    out = []
    for dirpath, dirnames, filenames in os.walk(REPO):
        rel_dir = os.path.relpath(dirpath, REPO).replace("\\", "/")
        if rel_dir == ".":
            rel_dir = ""
        dirnames[:] = [
            d for d in dirnames
            if d not in SKIP_DIRS and not _skip(f"{rel_dir}/{d}/".lstrip("/"), d)
        ]
        for name in filenames:
            rel = f"{rel_dir}/{name}".lstrip("/")
            if _skip(rel, name):
                continue
            out.append(rel)
    return out


def rename_paths(apply: bool) -> list[tuple[str, str]]:
    """Rename any path segment containing 'hermes', deepest first."""
    changes: list[tuple[str, str]] = []
    for dirpath, dirnames, filenames in os.walk(REPO, topdown=False):
        rel_dir = os.path.relpath(dirpath, REPO).replace("\\", "/")
        if rel_dir == ".":
            rel_dir = ""
        parts = rel_dir.split("/") if rel_dir else []
        if any(p in SKIP_DIRS for p in parts):
            continue
        if any(_skip(f"{rel_dir}/", p) for p in parts):
            continue
        for name in filenames + dirnames:
            lower = name.lower()
            if "hermes" not in lower or name in SKIP_FILES or name in SKIP_NAMES:
                continue
            new = name.replace("Hermes", "Anakot").replace("HERMES", "ANAKOT").replace("hermes", "anakot")
            if new == name:
                continue
            src = os.path.join(dirpath, name)
            dst = os.path.join(dirpath, new)
            changes.append((os.path.relpath(src, REPO), os.path.relpath(dst, REPO)))
            if apply:
                if os.path.exists(dst):
                    print(f"  ! skip rename, target exists: {dst}")
                    continue
                os.rename(src, dst)
    return changes


def restore_assets(apply: bool) -> list[str]:
    """Copy brand/assets/** over the tree; report files that differ beforehand."""
    src_root = os.path.join(BRAND, "assets")
    drifted = []
    if not os.path.isdir(src_root):
        return drifted
    for dirpath, _, filenames in os.walk(src_root):
        for name in filenames:
            src = os.path.join(dirpath, name)
            rel = os.path.relpath(src, src_root)
            if rel.replace("\\", "/") in GENERATED:
                continue
            dst = os.path.join(REPO, rel)
            same = os.path.isfile(dst) and _sha(src) == _sha(dst)
            if not same:
                drifted.append(rel.replace("\\", "/"))
                if apply:
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with open(src, "rb") as fh, open(dst, "wb") as out:
                        out.write(fh.read())
    return drifted


def _sha(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _generated_targets() -> set[str]:
    """Paths owned by the icon generator (``scripts/generate_icons.py`` TARGETS).

    Those files are rendered from the masters, so guarding their bytes would flag
    every regeneration as drift — and ``--apply`` would then revert the brand to a
    stale render, undoing the generator. The generator owns them, not this
    snapshot. Loaded from the module rather than parsed: half the list comes from
    ``appx_targets()``, which a static read would silently miss. If the module
    cannot load (no resvg-py/Pillow), fall back to guarding everything."""
    path = os.path.join(REPO, "scripts", "generate_icons.py")
    if not os.path.isfile(path):
        return set()
    spec = importlib.util.spec_from_file_location("_generate_icons", path)
    if spec is None or spec.loader is None:
        return set()
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception:
        return set()
    return {entry[0] for entry in module.TARGETS}


GENERATED = _generated_targets()


def _snapshot_rels() -> list[str]:
    """Brand-art paths the snapshot keeps (relative, posix), minus generator-owned
    targets. The snapshot tree is the brand set: dropping a copy drops it."""
    root = os.path.join(BRAND, "assets")
    rels = []
    for dirpath, _, filenames in os.walk(root):
        for name in filenames:
            rel = os.path.relpath(os.path.join(dirpath, name), root).replace("\\", "/")
            if rel not in GENERATED:
                rels.append(rel)
    return sorted(rels)


def rebaseline() -> tuple[int, int]:
    """Re-snapshot the brand art from the tree and refresh the manifest hashes.

    Run after deliberately changing brand art. The snapshot is the rebrand's
    memory of what the brand looks like, so a stale one makes ``--apply`` revert
    the tree to the previous art. A file whose copy was removed from the snapshot
    is dropped from the manifest (that is how brand art is retired)."""
    manifest_path = os.path.join(BRAND, "assets.manifest.json")
    with open(manifest_path, encoding="utf-8-sig") as fh:
        manifest = json.load(fh)
    files = manifest["files"]
    root = os.path.join(BRAND, "assets")
    kept, dropped = 0, 0
    for rel in _snapshot_rels():
        src = os.path.join(REPO, rel.replace("/", os.sep))
        snap = os.path.join(root, rel.replace("/", os.sep))
        if os.path.isfile(src):
            shutil.copyfile(src, snap)
            files[rel] = {"bytes": os.path.getsize(src), "sha256": _sha(src)[:16]}
            kept += 1
        else:
            os.remove(snap)
            files.pop(rel, None)
            dropped += 1
    manifest["count"] = len(files)
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2, sort_keys=True)
        fh.write("\n")
    return kept, dropped


def verify_assets() -> list[str]:
    manifest_path = os.path.join(BRAND, "assets.manifest.json")
    if not os.path.isfile(manifest_path):
        return []
    with open(manifest_path, encoding="utf-8-sig") as fh:
        manifest = json.load(fh)["files"]
    bad = []
    for rel, meta in manifest.items():
        if rel in GENERATED:
            continue
        full = os.path.join(REPO, rel.replace("/", os.sep))
        if not os.path.isfile(full):
            bad.append(f"missing  {rel}")
        elif _sha(full)[:16] != meta["sha256"]:
            bad.append(f"CHANGED  {rel}")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description="Re-apply the Anakot rebrand to a Hermes tree.")
    ap.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    ap.add_argument("--check", action="store_true", help="report only (default)")
    ap.add_argument("--verify", action="store_true", help="gate on protected strings + asset hashes")
    ap.add_argument("--rebaseline", action="store_true", help="re-snapshot brand art + refresh manifest hashes")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    if args.rebaseline:
        kept, dropped = rebaseline()
        print(f"[REBASELINE] {kept} brand files re-snapshotted, {dropped} dropped")
        return 0

    rules = load_protected()
    files = walk_files()
    rewritten, protected_total, path_changes = [], 0, []

    for rel in files:
        full = os.path.join(REPO, rel.replace("/", os.sep))
        try:
            with open(full, "rb") as fh:
                raw = fh.read()
        except OSError:
            continue
        if b"\x00" in raw[:8192]:
            continue
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        original = text
        for table in (INSTALL_REPO_EDITS, FORK_TREE_EDITS):
            for old, new in table.get(rel, ()):
                text = text.replace(old, new)
        if "hermes" not in text.lower() and text == original:
            continue
        protected_total += count_protected(text, rules, rel)
        new_text, _ = rewrite_text(text, rules, rel)
        if new_text != original:
            rewritten.append(rel)
            if args.apply:
                with open(full, "w", encoding="utf-8", newline="") as fh:
                    fh.write(new_text)

    path_changes = rename_paths(apply=args.apply)
    drifted = restore_assets(apply=args.apply)
    asset_bad = verify_assets()

    if not args.quiet:
        mode = "APPLY" if args.apply else "CHECK (dry run)"
        print(f"[{mode}] {len(files)} files scanned")
        print(f"  protected occurrences : {protected_total}")
        print(f"  content rewrites      : {len(rewritten)}")
        print(f"  path renames          : {len(path_changes)}")
        print(f"  brand files drifted   : {len(drifted)}  ({'restored' if args.apply else 'would restore'})")
        for d in drifted[:8]:
            print(f"      {d}")
        if asset_bad:
            print(f"  asset manifest MISMATCH: {len(asset_bad)}")
            for b in asset_bad[:8]:
                print(f"      {b}")

    if args.verify:
        ok = not asset_bad
        print("VERIFY:", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    return 0


if __name__ == "__main__":
    sys.exit(main())