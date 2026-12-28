"""``_evict_modules`` drops a plugin's modules and nothing else."""

from __future__ import annotations

import types

import pytest

from anakot_cli import plugins_loader


@pytest.fixture
def isolated_modules(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Point the loader at a private ``sys.modules`` stand-in.

    The whole ``sys`` reference is swapped (the real ``sys.modules`` cannot be replaced
    without breaking the process), so only ``_evict_modules`` may be called under this
    fixture: any loader path that reaches ``sys.path``/``sys.executable`` would fail with
    ``AttributeError`` on the stand-in.
    """
    modules: dict[str, object] = {}
    monkeypatch.setattr(plugins_loader, "sys", types.SimpleNamespace(modules=modules))
    return modules


def test_evict_modules_drops_module_and_submodules(isolated_modules: dict) -> None:
    for name in ("anakot_plugins.aop", "anakot_plugins.aop.client", "anakot_plugins.aop_other"):
        isolated_modules[name] = types.ModuleType(name)

    plugins_loader._evict_modules("anakot_plugins.aop")

    assert "anakot_plugins.aop" not in isolated_modules
    assert "anakot_plugins.aop.client" not in isolated_modules
    # A sibling sharing the prefix without the dot boundary must survive.
    assert "anakot_plugins.aop_other" in isolated_modules
