"""Commands an agent runs get less CPU than the Anakot process that must answer chats."""

import os
import re
import sys

import pytest

pytestmark = pytest.mark.platforms("posix")

SHOW = f"{sys.executable} -c 'import os; print(\"NICE=%d\" % os.nice(0))'"


def _foreground(command, tmp_path, monkeypatch):
    from terminal_backends.local import LocalEnvironment

    env = LocalEnvironment(cwd=str(tmp_path))
    try:
        result = env.execute(f"{command}; exit 7")
    finally:
        env.cleanup()
    assert result["returncode"] == 7
    return result["output"]


def _background(command, tmp_path, monkeypatch, use_pty=False):
    from terminal_backends.process_registry import process_registry

    session = process_registry.spawn_local(f"{command}; exit 7", cwd=str(tmp_path), use_pty=use_pty)
    result = process_registry.wait(session.id, timeout=60)
    assert (result["exit_code"], session.pty_fallback or "") == (7, "")
    return result["output"]


def _background_pty(command, tmp_path, monkeypatch):
    return _background(command, tmp_path, monkeypatch, use_pty=True)


def _cron_script(command, tmp_path, monkeypatch):
    from cron import scheduler_script

    scripts = tmp_path / "scripts"
    scripts.mkdir()
    (scripts / "job.sh").write_text(command + "\n", encoding="utf-8")
    monkeypatch.setenv("ANAKOT_HOME", str(tmp_path))
    ok, output = scheduler_script._run_job_script("job.sh")
    assert ok, output
    return output


def _code_kernel(command, tmp_path, monkeypatch):
    import json

    from tools import code_kernel
    from tools.code_execution_tool import execute_code

    monkeypatch.setenv("ANAKOT_YOLO_MODE", "1")
    try:
        result = json.loads(execute_code(f"import subprocess; print(subprocess.getoutput({command!r}))",
                                         task_id="agent-job-priority"))
    finally:
        code_kernel.shutdown_all_kernels()
    return result["output"]


@pytest.mark.parametrize("run", [_foreground, _background, _background_pty, _cron_script, _code_kernel])
def test_agent_command_runs_below_anakot(run, tmp_path, monkeypatch):
    own = os.nice(0)
    if own >= 19:
        pytest.skip("this test process already has the lowest priority")
    found = re.search(r"NICE=(\d+)", run(SHOW, tmp_path, monkeypatch))
    assert found and int(found[1]) == min(own + 10, 19)
    assert os.nice(0) == own


@pytest.mark.spawns_gateway_lookalike  # a stub named anakot that prints its priority and exits
def test_a_anakot_server_started_by_a_command_keeps_anakot_priority(tmp_path, monkeypatch):
    """It serves every chat after the command is gone, and could never raise its priority again."""
    anakot = tmp_path / "anakot"
    anakot.write_text(f"#!/bin/sh\n{SHOW}\n", encoding="utf-8")
    anakot.chmod(0o755)
    own = os.nice(0)
    for spawn in (_foreground, _background):
        for spelled in (f"{anakot}", f'"{anakot}"', f"'{anakot}'"):
            assert f"NICE={own}" in spawn(f"{spelled} gateway run --force", tmp_path, monkeypatch), spelled


SERVER_COMMANDS = [
    "anakot -p work gateway restart", "cd x && ~/.local/bin/anakot --profile=work update --yes",
    "nohup anakot serve &", "python -m anakot_cli.main dashboard", "python -m gateway.run",
    "python cli.py --gateway", "anakot proxy start", 'anakot "gateway" run', "anakot \\\n  gateway restart",
    "worker gateway restart", "worker dashboard", "bash -c 'anakot gateway run'",
    "tmux new -d -s anakot 'anakot gateway run'",
]
ORDINARY_COMMANDS = [
    "make -j64", "anakot chat -q hi", "worker chat -q hi", "rg 'anakot gateway' .", 'pytest -k "anakot gateway"',
    "rg update ~/.anakot/anakot-agent/gateway", "cd ~/anakot-agent && pytest tests/gateway",
    "git commit -m 'anakot gateway run'", "python cli.py", "echo 'unbalanced",
    "cat > start.sh <<'EOF'\nanakot gateway run\nEOF",
]


@pytest.mark.parametrize("command,lowered", [
    *((c, False) for c in SERVER_COMMANDS), *((c, True) for c in ORDINARY_COMMANDS)])
def test_only_a_command_that_runs_a_anakot_server_is_exempt(command, lowered, tmp_path, monkeypatch):
    from anakot_cli import profiles
    from anakot_cli._subprocess_compat import agent_job_prefix

    monkeypatch.setattr(profiles, "_get_wrapper_dir", lambda: tmp_path / "bin")
    assert profiles.create_wrapper_script("worker")
    assert bool(agent_job_prefix(command)) is lowered


def test_a_missing_interpreter_is_named(tmp_path, monkeypatch):
    """`nice` would start, fail to exec it, and leave the caller with `Broken pipe`."""
    import json

    from tools import code_execution_tool, code_kernel

    missing = str(tmp_path / "gone" / "python")
    monkeypatch.setenv("ANAKOT_YOLO_MODE", "1")
    monkeypatch.setattr(code_execution_tool, "_resolve_child_python", lambda *a, **k: missing)
    try:
        result = json.loads(code_execution_tool.execute_code("print(1)", task_id="missing-interpreter"))
    finally:
        code_kernel.shutdown_all_kernels()
    assert f"No such file or directory: '{missing}'" in json.dumps(result), result
