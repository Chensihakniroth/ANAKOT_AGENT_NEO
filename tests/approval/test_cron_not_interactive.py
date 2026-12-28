"""Unattended approval contexts never resolve as interactive (#110932).

A gateway sets ANAKOT_EXEC_ASK=1 at startup and hands its environ to every external cron
worker; interactive launches export ANAKOT_INTERACTIVE=1. Inside cron nobody can answer the
card, so ``_presence()`` must clear the trio and let the gate resolve from
``approvals.cron_mode``. Unattended platforms keep ``is_ask`` only while their session has a
registered approval notifier: api_server answers via the ``/v1/runs`` approval bridge, which
registers one; without a notifier (non-streaming /v1/chat/completions) the card can never be
answered, so the gate resolves from ``approvals.unattended_mode`` instead (#100532).
"""

import pytest

from approval import gate as approval_mod


@pytest.fixture
def leaked_presence(monkeypatch):
    monkeypatch.setenv("ANAKOT_INTERACTIVE", "1")
    monkeypatch.setenv("ANAKOT_EXEC_ASK", "1")
    monkeypatch.setenv("ANAKOT_GATEWAY_SESSION", "1")
    monkeypatch.delenv("ANAKOT_CRON_SESSION", raising=False)
    monkeypatch.delenv("ANAKOT_SINGLE_QUERY_SESSION", raising=False)
    monkeypatch.delenv("ANAKOT_SESSION_PLATFORM", raising=False)


def test_cron_context_clears_leaked_presence(monkeypatch, leaked_presence):
    monkeypatch.setenv("ANAKOT_CRON_SESSION", "1")
    _, is_cli, is_gateway, is_ask = approval_mod._presence()
    assert (is_cli, is_gateway, is_ask) == (False, False, False)


def test_interactive_session_keeps_presence(monkeypatch, leaked_presence):
    _, is_cli, is_gateway, is_ask = approval_mod._presence()
    assert (is_cli, is_gateway, is_ask) == (True, True, True)
