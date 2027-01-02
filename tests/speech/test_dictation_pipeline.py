"""Dictation text pipeline (speech/dictation/) — the pure port of KOHI's Flow text handling,
the profile store and the clean-up's plausibility guard."""

from __future__ import annotations

import json

import pytest

from speech.dictation import cleanup, text
from speech.dictation.pipeline import apply_dictation
from speech.dictation.store import DictationStore, Prefs, Style


def _snip(trigger: str, body: str) -> text.Snippet:
    return text.Snippet(id=text.new_id(), trigger=trigger, text=body)


def _rep(source: str, target: str) -> text.Replacement:
    return text.Replacement(id=text.new_id(), source=source, target=target)


# ---- text.py (ported cases from KOHI's flow/text.rs) ----------------------
def test_replacements_ignore_case_and_separators_but_keep_whole_words():
    assert text.replacing("cloud code", "Claude Code", "j'ouvre Cloud-Code ce matin") == "j'ouvre Claude Code ce matin"
    assert text.replacing("rendez vous", "rendez-vous", "un Rendez vous demain") == "un rendez-vous demain"
    assert text.replacing("art", "ART", "partir à l'art") == "partir à l'ART"
    assert text.replacing("", "x", "rien") == "rien"
    assert text.replacing("open ai", "x", "I use OpenAI and open-ai") == "I use OpenAI and x"


def test_the_dictionary_fixes_the_spelling_of_plain_words_only():
    words = ["Supabase", "C++", "Next.js"]
    assert text.prepare("on passe sur supabase et c", words, [], []).text == "on passe sur Supabase et c"
    assert text.is_plain_word("Claude Code")
    assert text.is_plain_word("aujourd'hui")
    assert not text.is_plain_word("C++")
    assert not text.is_plain_word("x")


def test_snippets_are_set_aside_from_everything_else():
    snippets = [_snip("ma signature", "Belle journée,\nHika")]
    reps = [_rep("code", "CODE")]

    prepared = text.prepare("merci, ma signature", [], reps, snippets)

    assert prepared.text == "merci, ⟦1⟧"
    assert text.keeps_marks(prepared.text, prepared.snippets)
    assert not text.keeps_marks("merci", prepared.snippets)
    assert text.finish(prepared.text, prepared.snippets) == "merci, Belle journée,\nHika"
    # A snippet with no text is never a mark.
    empty = [_snip("vide", "")]
    prepared = text.prepare("c'est vide", [], [], empty)
    assert text.finish(prepared.text, prepared.snippets) == "c'est vide"


def test_words_are_counted_like_people_count_them():
    assert text.word_count("c'est  bon ? oui") == 3
    assert text.word_count(" ? ! ") == 0
    assert text.tokens("Rendez-vous !") == ["Rendez", "vous"]


def test_the_numbers():
    assert text.words_per_minute(150, 60.0) == 150
    assert text.words_per_minute(10, 0.5) == 0
    assert text.minutes_saved(450, 60.0) == pytest.approx(9.0)
    assert text.minutes_saved(1, 600.0) == 0.0


def test_the_streak_counts_days_in_a_row_until_today_or_yesterday():
    today = "2026-10-14"
    assert text.streak({"2026-10-14", "2026-10-13", "2026-10-11"}, today) == 2
    assert text.streak({"2026-10-13", "2026-10-12"}, today) == 2
    assert text.streak({"2026-10-12"}, today) == 0
    assert text.streak(set(), today) == 0


# ---- cleanup.py ----------------------------------------------------------
def test_an_answer_instead_of_a_clean_up_is_not_used():
    assert cleanup.plausible("On se voit à 4 h.", "euh on se voit à 3 h non à 4 h")
    assert not cleanup.plausible("", "un deux trois")
    assert not cleanup.plausible("mot " * 40, "un deux trois quatre")
    assert not cleanup.plausible("ok", "un deux trois quatre cinq six sept huit neuf dix")


def test_the_instructions_name_the_app_and_the_words():
    prompt = cleanup.system_prompt(Style.POLISHED, "Outlook", ["Supabase"])
    assert "email" in prompt
    assert "inserted in Outlook" in prompt
    assert "Supabase" in prompt
    assert "⟦1⟧" in prompt


def test_clean_is_skipped_for_verbatim_and_short_text(monkeypatch):
    import sys
    import types

    calls = []

    def fake_call_llm(**kwargs):
        calls.append(kwargs)
        raise AssertionError("clean-up must not be called")

    fake_aux = types.ModuleType("agent.auxiliary_client")
    fake_aux.call_llm = fake_call_llm
    fake_aux.get_text_auxiliary_client = lambda task="": (object(), "m")
    monkeypatch.setitem(sys.modules, "agent.auxiliary_client", fake_aux)

    assert cleanup.clean("deux mots", Style.VERBATIM) == "deux mots"
    assert cleanup.clean("deux mots", Style.NATURAL) == "deux mots"
    assert calls == []


# ---- store + pipeline ----------------------------------------------------
def test_store_defaults_and_round_trip(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")

    assert store.settings().words == []
    assert store.settings().prefs == Prefs(cleanup=True, style=Style.NATURAL)

    store.set_words(["Supabase", "Supabase", " ", "Next.js"])
    store.set_replacements([{"from": "cloud code", "to": "Claude Code"}, {"from": "", "to": "x"}])
    store.set_snippets([{"trigger": "ma signature", "text": "Belle journée"}, {"trigger": "", "text": "y"}])
    prefs = store.set_prefs({"style": "polished"})
    reloaded = DictationStore(tmp_path / "dictation.json").settings()

    assert reloaded.words == ["Supabase", "Next.js"]
    assert [r.source for r in reloaded.replacements] == ["cloud code"]
    assert [s.trigger for s in reloaded.snippets] == ["ma signature"]
    assert prefs == Prefs(cleanup=True, style=Style.POLISHED)
    # A clean-up toggle is a partial update: the style survives.
    assert store.set_prefs({"cleanup": False}) == Prefs(cleanup=False, style=Style.POLISHED)


def test_a_prefs_merge_reads_under_the_store_lock(tmp_path):
    """Two prefs patches arriving together (clean-up toggle + style, one click each) must merge,
    not both build on the same stale read and lose one: set_prefs reads while holding the lock."""
    store = DictationStore(tmp_path / "dictation.json")
    original = store._read
    locked_at_read: list[bool] = []

    def read():
        locked_at_read.append(store._lock.locked())
        return original()

    store._read = read  # type: ignore[method-assign]
    prefs = store.set_prefs({"cleanup": False})

    assert locked_at_read and all(locked_at_read)
    assert prefs == Prefs(cleanup=False, style=Style.NATURAL)


def test_store_records_history_and_day_numbers(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")

    entry = store.record("un deux trois", "Chat", 4.0, now_ms=1_700_000_000_000)

    assert entry.words == 3
    assert [row.text for row in store.history()] == ["un deux trois"]
    stats = store.stats()
    assert stats["total"]["words"] == 3
    assert stats["total"]["dictations"] == 1
    assert stats["total"]["seconds"] == pytest.approx(4.0)
    store.clear_history()
    assert store.history() == []
    # The day numbers stay after the history is emptied, as in KOHI.
    assert store.stats()["total"]["dictations"] == 1


def test_store_survives_a_malformed_file(tmp_path):
    path = tmp_path / "dictation.json"
    path.write_text("{not json", encoding="utf-8")

    assert DictationStore(path).settings().words == []


def test_pipeline_applies_dictionary_and_snippets_and_keeps_a_good_rewrite(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")
    store.set_words(["Supabase"])
    store.set_replacements([{"from": "cloud code", "to": "Claude Code"}])
    store.set_snippets([{"trigger": "ma signature", "text": "Belle journée"}])
    seen = {}

    def cleaner(prepared, style, app, words):
        seen.update(prepared=prepared, style=style, app=app, words=words)
        return prepared.replace("euh ", "")

    outcome = apply_dictation("euh on passe sur supabase avec cloud code, ma signature", "Chat",
                              store=store, cleaner=cleaner)

    assert outcome.cleaned
    assert outcome.text == "on passe sur Supabase avec Claude Code, Belle journée"
    assert "⟦1⟧" in seen["prepared"]  # the snippet was still a mark during the clean-up
    assert seen["app"] == "Chat"
    assert seen["words"] == ["Supabase"]


def test_pipeline_drops_a_rewrite_that_lost_a_snippet_mark(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")
    store.set_snippets([{"trigger": "ma signature", "text": "Belle journée"}])

    outcome = apply_dictation("merci, ma signature", store=store,
                              cleaner=lambda prepared, *_: prepared.replace("⟦1⟧", "(lost)"))

    assert not outcome.cleaned
    assert outcome.text == "merci, Belle journée"


def test_pipeline_returns_nothing_when_no_words_were_heard(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")

    def explode(*_args):
        raise AssertionError("silence must not reach the clean-up")

    outcome = apply_dictation("   ", store=store, cleaner=explode)

    assert outcome.text == ""
    assert not outcome.cleaned


def test_pipeline_never_calls_the_cleaner_when_prefs_turn_it_off(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")
    store.set_prefs({"cleanup": False})

    def explode(*_args):
        raise AssertionError("clean-up is off")

    assert apply_dictation("un deux trois", store=store, cleaner=explode).text == "un deux trois"


def test_dictation_json_is_written_atomically(tmp_path):
    store = DictationStore(tmp_path / "dictation.json")
    store.set_words(["Supabase"])

    data = json.loads((tmp_path / "dictation.json").read_text(encoding="utf-8"))
    assert data["words"] == ["Supabase"]


# ---- parakeet engine (offline parts) -------------------------------------
def test_parakeet_splits_long_audio_on_the_quietest_window():
    from speech.transcription import parakeet

    rate = parakeet.SAMPLE_RATE
    samples = [0.5] * (rate * 30)
    # A silent stretch 4 s before the 28 s limit wins over the loud default cut.
    quiet_at = rate * 24
    samples[quiet_at:quiet_at + rate // 5] = [0.0] * (rate // 5)

    pieces = parakeet.split_for_model(samples)

    assert len(pieces) == 2
    offset, first = pieces[0]
    assert offset == 0
    assert quiet_at - rate // 10 <= len(first) <= quiet_at + rate // 5
    assert pieces[1][0] == len(first)
    assert len(pieces[1][1]) == len(samples) - len(first)


def test_parakeet_reports_the_missing_model_instead_of_raising(monkeypatch):
    from speech.transcription import parakeet

    monkeypatch.setattr(parakeet, "model_dir", lambda: None)

    result = parakeet._transcribe_parakeet("whatever.wav")

    assert result["success"] is False
    assert "Parakeet model not found" in result["error"]
    assert result["provider"] == "parakeet"
