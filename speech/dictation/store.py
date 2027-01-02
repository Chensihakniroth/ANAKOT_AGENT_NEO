"""The dictation dictionary, snippets, history and numbers, kept in ``<anakot home>/dictation.json``
— on this machine only, one file per profile (port of KOHI's ``flow/store.rs``).

One reader/writer object per file path; every setter is a read-modify-write over the one file
(atomic, so a crash never leaves half a dictionary). History is capped at HISTORY_LIMIT entries
and the numbers of earlier days are kept even when the history is emptied.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone, UTC
from pathlib import Path
from typing import Any, Optional

from speech.dictation.text import Replacement, Snippet, minutes_saved, new_id, word_count, words_per_minute
from utils.files import atomic_json_write, read_json_or_empty

HISTORY_LIMIT = 500


class Style:
    """How dictated words are written before they are inserted (KOHI's ``Style``)."""

    VERBATIM = "verbatim"  # dictionary, replacements and snippets only: code, terminals, AI chats
    NATURAL = "natural"  # without the "um" and the repeats, punctuation fixed, the tone kept
    POLISHED = "polished"  # full sentences, for mails


STYLES = (Style.VERBATIM, Style.NATURAL, Style.POLISHED)
DEFAULT_STYLE = Style.NATURAL
_FILE_NAME = "dictation.json"


@dataclass
class Prefs:
    """How dictated words are treated before they are inserted."""

    cleanup: bool = True  # AI clean-up ("um", repeats, corrections) through the auxiliary model
    style: str = DEFAULT_STYLE  # verbatim | natural | polished

    def to_dict(self) -> dict[str, Any]:
        return {"cleanup": bool(self.cleanup), "style": self.style if self.style in STYLES else DEFAULT_STYLE}

    @classmethod
    def from_dict(cls, row: Any) -> Prefs:
        row = row if isinstance(row, dict) else {}
        style = str(row.get("style") or DEFAULT_STYLE).lower()
        return cls(cleanup=bool(row.get("cleanup", True)), style=style if style in STYLES else DEFAULT_STYLE)


@dataclass
class Entry:
    """One dictation, kept for the history."""

    id: str
    date: int  # milliseconds since 1970
    text: str
    words: int
    seconds: float
    app: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "date": self.date, "text": self.text, "words": self.words,
                "seconds": round(self.seconds, 2), "app": self.app}

    @classmethod
    def from_dict(cls, row: Any) -> Entry:
        row = row if isinstance(row, dict) else {}
        return cls(id=str(row.get("id") or new_id()), date=int(row.get("date") or 0),
                   text=str(row.get("text") or ""), words=int(row.get("words") or 0),
                   seconds=float(row.get("seconds") or 0), app=row.get("app") or None)


@dataclass
class DictationSettings:
    """What the pipeline needs for one dictation: words, replacements, snippets and prefs."""

    words: list[str] = field(default_factory=list)
    replacements: list[Replacement] = field(default_factory=list)
    snippets: list[Snippet] = field(default_factory=list)
    prefs: Prefs = field(default_factory=Prefs)


def _day_key(now_ms: int) -> str:
    return datetime.fromtimestamp(now_ms / 1000, tz=UTC).strftime("%Y-%m-%d")


def _clean_words(words: Any) -> list[str]:
    if not isinstance(words, (list, tuple)):
        return []
    out: list[str] = []
    for word in words:
        text = str(word).strip() if isinstance(word, (str, int, float)) else ""
        if text and text not in out:
            out.append(text)
    return out


class DictationStore:
    """Reads and writes ``dictation.json``; a missing or malformed file reads as empty."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()

    def _read(self) -> dict[str, Any]:
        return read_json_or_empty(self.path)

    def _write(self, data: dict[str, Any]) -> None:
        atomic_json_write(self.path, data)

    # ---- dictionary, replacements, snippets, prefs ----
    def settings(self) -> DictationSettings:
        data = self._read()
        return DictationSettings(
            words=_clean_words(data.get("words")),
            replacements=[Replacement.from_dict(row) for row in data.get("replacements") or [] if isinstance(row, dict)],
            snippets=[Snippet.from_dict(row) for row in data.get("snippets") or [] if isinstance(row, dict)],
            prefs=Prefs.from_dict(data.get("prefs")),
        )

    def set_words(self, words: Any) -> list[str]:
        with self._lock:
            data = self._read()
            data["words"] = _clean_words(words)
            self._write(data)
            return data["words"]

    def set_replacements(self, rows: Any) -> list[Replacement]:
        replacements = [Replacement.from_dict(row) for row in rows or [] if isinstance(row, dict)
                        and (str(row.get("from") or "").strip()) and (str(row.get("to") or "").strip())]
        with self._lock:
            data = self._read()
            data["replacements"] = [row.to_dict() for row in replacements]
            self._write(data)
        return replacements

    def set_snippets(self, rows: Any) -> list[Snippet]:
        snippets = [Snippet.from_dict(row) for row in rows or [] if isinstance(row, dict)
                    and str(row.get("trigger") or "").strip() and str(row.get("text") or "")]
        with self._lock:
            data = self._read()
            data["snippets"] = [row.to_dict() for row in snippets]
            self._write(data)
        return snippets

    def set_prefs(self, patch: Any) -> Prefs:
        # Merge under the lock: two patches sent at once (cleanup + style from one click each)
        # must not both merge into the same stale read and lose one of them.
        with self._lock:
            data = self._read()
            current = Prefs.from_dict(data.get("prefs")).to_dict()
            prefs = Prefs.from_dict({**current, **(patch if isinstance(patch, dict) else {})})
            data["prefs"] = prefs.to_dict()
            self._write(data)
        return prefs

    # ---- history and numbers ----
    def record(self, text: str, app: Optional[str], seconds: float, now_ms: Optional[int] = None) -> Entry:
        """Append one dictation to the history and to the day's numbers."""
        now_ms = int(now_ms if now_ms is not None else datetime.now(tz=UTC).timestamp() * 1000)
        entry = Entry(id=new_id(), date=now_ms, text=text, words=word_count(text), seconds=seconds, app=app)
        with self._lock:
            data = self._read()
            history = [row for row in data.get("history") or [] if isinstance(row, dict)]
            history.insert(0, entry.to_dict())
            data["history"] = history[:HISTORY_LIMIT]
            days_raw = data.get("days")
            days: dict[str, Any] = days_raw if isinstance(days_raw, dict) else {}
            key = _day_key(now_ms)
            day_raw = days.get(key)
            day: dict[str, Any] = day_raw if isinstance(day_raw, dict) else {}
            day.update(words=int(day.get("words") or 0) + entry.words,
                       seconds=round(float(day.get("seconds") or 0) + seconds, 2),
                       dictations=int(day.get("dictations") or 0) + 1)
            days[key] = day
            data["days"] = days
            self._write(data)
        return entry

    def history(self) -> list[Entry]:
        return [Entry.from_dict(row) for row in self._read().get("history") or [] if isinstance(row, dict)]

    def clear_history(self) -> None:
        with self._lock:
            data = self._read()
            data["history"] = []  # the day numbers stay, as in KOHI
            self._write(data)

    def stats(self) -> dict[str, Any]:
        """The numbers today / all time, words per minute and minutes saved."""
        days_raw = self._read().get("days")
        days: dict[str, Any] = days_raw if isinstance(days_raw, dict) else {}
        today = _day_key(int(datetime.now(tz=UTC).timestamp() * 1000))
        total_words = total_seconds = total_dictations = 0
        for row in days.values():
            if not isinstance(row, dict):
                continue
            total_words += int(row.get("words") or 0)
            total_seconds += float(row.get("seconds") or 0)
            total_dictations += int(row.get("dictations") or 0)
        today_raw = days.get(today)
        today_row: dict[str, Any] = today_raw if isinstance(today_raw, dict) else {}
        return {
            "today": {"words": int(today_row.get("words") or 0), "seconds": round(float(today_row.get("seconds") or 0), 2),
                      "dictations": int(today_row.get("dictations") or 0)},
            "days": sorted(days.keys()),
            "total": {"words": total_words, "seconds": round(total_seconds, 2), "dictations": total_dictations},
            "words_per_minute": words_per_minute(total_words, total_seconds),
            "minutes_saved": round(minutes_saved(total_words, total_seconds), 1),
        }


def store_path() -> Path:
    """This profile's dictation file (``<anakot home>/dictation.json``), read at call time so
    every served profile gets its own."""
    from anakot_constants import get_anakot_home
    return get_anakot_home() / _FILE_NAME


def load_store() -> DictationStore:
    return DictationStore(store_path())


def day_range(days_back: int, now: Optional[datetime] = None) -> list[str]:
    """The last *days_back* ``YYYY-MM-DD`` keys, today first (a plain helper for the stats view)."""
    now = now or datetime.now(tz=UTC)
    return [(now - timedelta(days=offset)).strftime("%Y-%m-%d") for offset in range(max(days_back, 1))]
