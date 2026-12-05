"""@anakot is the default profile's handle only while no real profile is named 'anakot'.

A pre-reservation ``profiles/anakot`` keeps the handle: a local ``message_agent`` to @anakot
reaches it, and the roster shows exactly one @anakot (the default answers to @default).
"""

import json

import pytest

from tests.tools.test_bot_mode_dm import _canonical_target, _capture_spawn, _FakeAgent, _managed_home
from bots import dm_delivery as bot_mode_dm, roster_probe as bot_mode_probe, relay as bot_relay
from tools.message_agent_tool import message_agent_tool


@pytest.fixture(autouse=True)
def _fresh_probe_cache():
    bot_mode_probe._reset_cache_for_tests()
    yield
    bot_mode_probe._reset_cache_for_tests()


@pytest.mark.parametrize("real_anakot", [False, True])
def test_local_anakot_dm_lands_once_in_the_profile_that_owns_the_handle(tmp_path, monkeypatch, real_anakot):
    _capture_spawn(monkeypatch)
    monkeypatch.setattr(bot_relay, "_anakot_cli", lambda: "anakot")
    monkeypatch.setattr(bot_mode_dm, "_dm_dir", lambda: tmp_path)
    root = _managed_home(tmp_path, teammates=("researcher", "anakot") if real_anakot else ("researcher",))
    owner = root / "profiles" / "anakot" if real_anakot else root
    authority = _canonical_target(monkeypatch, root, root / "profiles" / "anakot")

    ack = json.loads(message_agent_tool(
        target="@anakot", message="ping", agent=_FakeAgent(root / "profiles" / "researcher")))

    assert ack["status"] == "queued" and ack["to"] == "@anakot"
    assert [home for home, _params in authority.calls] == [owner.resolve()]


@pytest.mark.parametrize("real_anakot", [False, True])
def test_roster_shows_one_anakot_handle(tmp_path, real_anakot):
    root = _managed_home(tmp_path, teammates=("researcher", "anakot") if real_anakot else ("researcher",))

    teammates = bot_mode_probe.get_bot_mode_protocol_section(root / "profiles" / "researcher").split("Your teammates")[1]
    assert teammates.count("`@anakot`") == 1
    assert ("`@default`" in teammates) is real_anakot
    you = bot_mode_probe.get_bot_mode_protocol_section(root).split("Your teammates")[0]
    assert ("You are `@default`" if real_anakot else "You are `@anakot`") in you


def test_remote_default_is_never_offered_as_a_bare_form_a_local_profile_answers_to(tmp_path, monkeypatch):
    """A remote default beside a real remote 'anakot' profile is published as handle 'default'.
    Local resolution accepts the folder id 'default' (this install's own default), so the roster a
    named local bot sees must not offer bare @default for the remote row: the DM it invites was
    admitted locally instead of relayed. Collision forms come from the install root, not the
    sender's own profile home."""
    _capture_spawn(monkeypatch)
    monkeypatch.setattr(bot_relay, "_anakot_cli", lambda: "anakot")
    monkeypatch.setattr(bot_mode_dm, "_dm_dir", lambda: tmp_path)
    root = _managed_home(tmp_path, teammates=("researcher",))
    sender = root / "profiles" / "researcher"
    authority = _canonical_target(monkeypatch, root)
    bot_relay.write_remote_roster(sender, [
        {"profile": "default", "handle": "default", "title": "Remote Main", "connection_id": "box", "connection_label": "Box"},
        {"profile": "anakot", "handle": "anakot", "connection_id": "box", "connection_label": "Box"},
    ])

    remote = bot_mode_probe.get_bot_mode_protocol_section(sender).split("OTHER connected machines")[1]
    offered = next(line for line in remote.splitlines() if "Remote Main" in line).split("`")[1].removeprefix("@")
    ack = json.loads(message_agent_tool(target=offered, message="ping", agent=_FakeAgent(sender)))

    assert offered != "default" and ack["status"] == "queued", (offered, ack)
    assert authority.calls == []
    assert [(e["target_connection"], e["target_profile"]) for e in bot_relay.claim_pending_envelopes(sender)] == [("box", "default")]
