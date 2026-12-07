"""``bots.desktop.runtime`` loads against a v0.23.6-cached ``anakot_cli._subprocess_compat``."""

from __future__ import annotations

import importlib
import sys
import types

from bots import desktop as bot_desktop
import anakot_cli


def test_bot_desktop_runtime_imports_against_v0236_subprocess_compat(monkeypatch):
    current = importlib.import_module("bots.desktop.runtime")
    monkeypatch.setattr(bot_desktop, "runtime", current)
    monkeypatch.delitem(sys.modules, "bots.desktop.runtime")

    real_compat = importlib.import_module("anakot_cli._subprocess_compat")
    legacy = types.ModuleType("anakot_cli._subprocess_compat")
    for name, value in vars(real_compat).items():
        if name != "reap_in_background":
            setattr(legacy, name, value)
    monkeypatch.setitem(sys.modules, "anakot_cli._subprocess_compat", legacy)
    monkeypatch.setattr(anakot_cli, "_subprocess_compat", legacy)

    runtime = importlib.import_module("bots.desktop.runtime")

    assert runtime.reap_in_background(object()) is None
