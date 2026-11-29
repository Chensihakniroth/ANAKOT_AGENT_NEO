"""``returnTo`` is a gateway-validated wire value, not a brand the fork may rename.

The hosted connector gateway answers 400 ``invalid_value`` with
``values: [hermes-desktop, hermes-desktop-dev, portal]`` for anything else. Renaming it to
``anakot-desktop`` broke the Capabilities-tab Connect button outright, while the agent path — which
sends no ``returnTo`` at all — kept working, so the regression looked surface-specific.
"""
import pytest

from tools.connectors.gateway import client as client_module
from tools.connectors.gateway import wire

# The allowlist the connector gateway itself publishes when it rejects a value.
GATEWAY_RETURN_TARGETS = {"hermes-desktop", "hermes-desktop-dev", "portal"}


def _desktop(monkeypatch, dev: bool) -> None:
    monkeypatch.setattr(client_module, "session_platform", lambda: "desktop")
    if dev:
        monkeypatch.setenv("ANAKOT_DESKTOP_DEV_SERVER", "http://127.0.0.1:5174")
    else:
        monkeypatch.delenv("ANAKOT_DESKTOP_DEV_SERVER", raising=False)


@pytest.mark.parametrize("dev", [False, True])
def test_the_desktop_return_target_is_one_the_gateway_accepts(monkeypatch, dev):
    _desktop(monkeypatch, dev)

    args = client_module.return_to_args(op="connect")

    assert args["return_to"] in GATEWAY_RETURN_TARGETS
    assert args["op"] == "connect"


@pytest.mark.parametrize("dev", [False, True])
def test_the_client_and_its_wire_model_agree_on_the_value(monkeypatch, dev):
    """What the client builds must validate through the request model it travels in."""
    _desktop(monkeypatch, dev)

    body = wire.ConnectorConnectionsRequest(connectors=["notion"], **client_module.return_to_args(op="connect"))

    assert body.return_to in GATEWAY_RETURN_TARGETS


def test_an_agent_turn_sends_no_return_target_at_all(monkeypatch):
    monkeypatch.setattr(client_module, "session_platform", lambda: "cli")

    assert client_module.return_to_args(op="connect") == {}