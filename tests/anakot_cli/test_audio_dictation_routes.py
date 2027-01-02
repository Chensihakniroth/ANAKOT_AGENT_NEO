"""``/api/audio/dictation`` — one dictation clip goes through speech-to-text, the dictionary, the
snippets and the clean-up, and lands in the profile's numbers; the config route replaces any
subset of that state and reads it back.

The STT engine itself is stubbed here (the engine has its own tests); this pins the route
contract the Desktop dictation flow talks to.
"""

from __future__ import annotations

import base64

import pytest

pytest.importorskip("fastapi")
from starlette.testclient import TestClient

WAV_BYTES = b"RIFF$\x00\x00\x00WAVEfmt " + b"\x00" * 28


def _data_url(raw: bytes = WAV_BYTES) -> str:
    return "data:audio/wav;base64," + base64.b64encode(raw).decode()


@pytest.fixture
def home(tmp_path, monkeypatch):
    root = tmp_path / "anakot_home"
    root.mkdir()
    monkeypatch.setenv("ANAKOT_HOME", str(root))
    from agent import secret_scope
    from tui_gateway import launch_profile_policy as lpp
    monkeypatch.setattr(secret_scope, "_MULTIPLEX_ACTIVE", False)
    monkeypatch.setattr(lpp, "_snapshot", None)
    return root


@pytest.fixture
def client(home):
    from anakot_cli.web_server import _SESSION_HEADER_NAME, _SESSION_TOKEN, app
    c = TestClient(app)
    c.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN
    return c


@pytest.fixture
def heard(monkeypatch):
    """The transcript the stubbed STT engine returns for the next clip."""
    state = {"transcript": "on passe sur supabase avec cloud code", "success": True, "error": None}
    calls: list[str] = []

    def transcribe(path: str, *args, **kwargs):
        calls.append(path)
        if not state["success"]:
            return {"success": False, "error": state["error"], "provider": "parakeet"}
        return {"success": True, "transcript": state["transcript"], "provider": "parakeet"}

    from speech.voice import mode as voice_mode
    monkeypatch.setattr(voice_mode, "transcribe_recording", transcribe)
    state["calls"] = calls
    return state


def test_the_config_route_replaces_any_subset_and_reads_it_back(client):
    first = client.post("/api/audio/dictation/config", json={
        "words": ["Supabase", " ", "Next.js"],
        "replacements": [{"from": "cloud code", "to": "Claude Code"}],
        "snippets": [{"trigger": "ma signature", "text": "Belle journée"}],
        "prefs": {"style": "polished"},
    })
    assert first.status_code == 200
    body = first.json()
    assert body["words"] == ["Supabase", "Next.js"]
    assert body["replacements"][0]["from"] == "cloud code"
    assert body["replacements"][0]["to"] == "Claude Code"
    assert body["snippets"][0]["trigger"] == "ma signature"
    assert body["prefs"] == {"cleanup": True, "style": "polished"}

    # A partial patch leaves the rest alone: only the clean-up toggle moves.
    second = client.post("/api/audio/dictation/config", json={"prefs": {"cleanup": False}}).json()
    assert second["prefs"] == {"cleanup": False, "style": "polished"}
    assert second["words"] == ["Supabase", "Next.js"]

    state = client.get("/api/audio/dictation").json()
    assert state["ok"] is True
    assert state["snippets"][0]["text"] == "Belle journée"


def test_clearing_the_history_keeps_the_numbers(client, heard):
    client.post("/api/audio/dictation", json={"data_url": _data_url()})
    before = client.get("/api/audio/dictation").json()
    assert len(before["history"]) == 1

    after = client.post("/api/audio/dictation/config", json={"clear_history": True}).json()
    assert after["history"] == []
    assert after["stats"]["total"] == before["stats"]["total"]


def test_a_clip_comes_back_with_the_dictionary_and_snippets_applied(client, heard):
    client.post("/api/audio/dictation/config", json={
        "words": ["Supabase"],
        "replacements": [{"from": "cloud code", "to": "Claude Code"}],
        "snippets": [{"trigger": "ma signature", "text": "Belle journée"}],
    })
    heard["transcript"] = "on passe sur supabase avec cloud code, ma signature"

    res = client.post("/api/audio/dictation", json={"data_url": _data_url(), "app": "Chat"})

    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["provider"] == "parakeet"
    assert body["transcript"] == "on passe sur Supabase avec Claude Code, Belle journée"
    assert body["raw"] == "on passe sur supabase avec cloud code, ma signature"
    assert heard["calls"], "the clip was handed to the STT engine"

    state = client.get("/api/audio/dictation").json()
    assert [row["text"] for row in state["history"]] == [body["transcript"]]
    assert state["stats"]["total"]["dictations"] == 1
    assert state["stats"]["total"]["words"] == body["transcript"].count(" ") + 1


def test_a_failed_transcription_is_a_400_and_records_nothing(client, heard):
    heard["success"] = False
    heard["error"] = "Parakeet model not found"

    res = client.post("/api/audio/dictation", json={"data_url": _data_url()})

    assert res.status_code == 400
    assert "Parakeet" in res.json()["detail"]
    assert client.get("/api/audio/dictation").json()["history"] == []


def test_an_empty_transcript_is_not_an_error_and_is_not_recorded(client, heard):
    heard["transcript"] = "   "

    res = client.post("/api/audio/dictation", json={"data_url": _data_url()})

    assert res.status_code == 200
    assert res.json()["transcript"] == ""
    assert client.get("/api/audio/dictation").json()["history"] == []


def test_a_payload_that_is_not_an_audio_data_url_is_refused(client):
    assert client.post("/api/audio/dictation", json={"data_url": "hello"}).status_code == 400
    assert client.post("/api/audio/dictation", json={"data_url": "data:text/plain;base64,aGk="}).status_code == 400
