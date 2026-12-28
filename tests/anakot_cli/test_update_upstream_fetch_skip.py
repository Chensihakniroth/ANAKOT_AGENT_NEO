"""The upstream fetch is skipped when upstream/main already points at the remote tip.

``_sync_with_upstream_if_needed`` used to run a plain ``git fetch upstream`` on every update, and a
fork checkout that is a partial clone (blob:none) would pull upstream's whole blob pack with it —
hundreds of MB per update when upstream moved, minutes when the link is slow. These tests pin the
two properties that make it cheap: no transfer when ``ls-remote`` already agrees with the
remote-tracking ref, and a filtered fetch (commits and trees only) when it does not.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

from anakot_cli import update_cmd_git, update_custody


def _env(home: Path) -> dict:
    return {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", "HOME": str(home),
            "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
            "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"}


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True,
                          encoding="utf-8", env=_env(cwd)).stdout.strip()


def _upstream_and_clone(tmp_path: Path, monkeypatch, *, partial: bool = False) -> tuple[Path, Path]:
    """An upstream repo at c1 and a clone of it holding refs/remotes/upstream/main at c1."""
    for name, value in _env(tmp_path).items():
        if name.startswith("GIT_") or name == "HOME":
            monkeypatch.setenv(name, value)
    upstream = tmp_path / "upstream"
    upstream.mkdir()
    _git(upstream, "init", "-q", "-b", "main")
    (upstream / "f.txt").write_text("c1\n", encoding="utf-8")
    _git(upstream, "add", "f.txt")
    _git(upstream, "commit", "-qm", "c1")
    clone = tmp_path / "clone"
    _git(tmp_path, "clone", "-q", str(upstream), str(clone))
    _git(clone, "remote", "add", "upstream", str(upstream))
    _git(clone, "fetch", "-q", "upstream")
    if partial:
        _git(clone, "config", "remote.origin.promisor", "true")
        _git(clone, "config", "remote.origin.partialclonefilter", "blob:none")
    return upstream, clone


def _recording_fetches(monkeypatch) -> list[list[str]]:
    seen: list[list[str]] = []
    real = update_custody.run_git

    def recording(git_cmd, args, **kwargs):
        if args[:1] == ["fetch"]:
            seen.append(list(args))
        return real(git_cmd, args, **kwargs)

    monkeypatch.setattr(update_custody, "run_git", recording)
    return seen


def test_the_upstream_fetch_is_skipped_when_the_remote_tip_is_already_held(tmp_path, monkeypatch, capsys):
    _, clone = _upstream_and_clone(tmp_path, monkeypatch)
    tip = _git(clone, "rev-parse", "refs/remotes/upstream/main")
    seen = _recording_fetches(monkeypatch)

    assert update_cmd_git._fetch_upstream_main(["git"], clone, filtered=True) is True

    assert seen == []
    assert "already up to date" in capsys.readouterr().out
    assert _git(clone, "rev-parse", "refs/remotes/upstream/main") == tip


def test_a_moved_upstream_is_fetched_with_the_partial_clone_filter_and_no_tags(tmp_path, monkeypatch):
    upstream, clone = _upstream_and_clone(tmp_path, monkeypatch, partial=True)
    (upstream / "f.txt").write_text("c2\n", encoding="utf-8")
    _git(upstream, "add", "f.txt")
    _git(upstream, "commit", "-qm", "c2")
    seen = _recording_fetches(monkeypatch)

    assert update_cmd_git._fetch_upstream_main(["git"], clone, filtered=True) is True

    assert len(seen) == 1, seen
    assert "--filter=blob:none" in seen[0]
    assert "--no-tags" in seen[0]
    assert "+refs/heads/main:refs/remotes/upstream/main" in seen[0]
    assert _git(clone, "rev-parse", "refs/remotes/upstream/main") == _git(upstream, "rev-parse", "HEAD")


def test_a_full_clone_fetches_without_a_filter(tmp_path, monkeypatch):
    upstream, clone = _upstream_and_clone(tmp_path, monkeypatch)
    (upstream / "f.txt").write_text("c2\n", encoding="utf-8")
    _git(upstream, "add", "f.txt")
    _git(upstream, "commit", "-qm", "c2")
    seen = _recording_fetches(monkeypatch)

    assert update_cmd_git._fetch_upstream_main(["git"], clone, filtered=True) is True

    assert len(seen) == 1, seen
    assert not any(arg.startswith("--filter") for arg in seen[0])
    assert _git(clone, "rev-parse", "refs/remotes/upstream/main") == _git(upstream, "rev-parse", "HEAD")
