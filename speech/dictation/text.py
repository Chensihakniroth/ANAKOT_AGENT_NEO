"""What Anakot does to dictated words before they reach the draft — port of KOHI's
``flow/text.rs``. Nothing here touches the OS or a model, so it runs as it is in tests.

Order: snippet triggers are set aside first (they are said as they are), then the
replacements, then the dictionary's words get their exact spelling; the LLM clean-up (if
on) runs in the middle and the snippets are put back at the end.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field
from typing import Iterable, Sequence

# Typing speed used to tell how much time dictating saved.
TYPING_WORDS_PER_MINUTE = 45.0


@dataclass(frozen=True)
class Replacement:
    """A phrase Anakot writes another way: "cloud code" → "Claude Code"."""

    id: str
    source: str  # "from" on the wire
    target: str  # "to" on the wire

    def to_dict(self) -> dict[str, str]:
        return {"id": self.id, "from": self.source, "to": self.target}

    @classmethod
    def from_dict(cls, row: dict) -> Replacement:
        return cls(id=str(row.get("id") or new_id()), source=str(row.get("from") or ""),
                   target=str(row.get("to") or ""))


@dataclass(frozen=True)
class Snippet:
    """Say the trigger, get the whole text: "my signature" → "Have a nice day,\\nHika"."""

    id: str
    trigger: str
    text: str

    def to_dict(self) -> dict[str, str]:
        return {"id": self.id, "trigger": self.trigger, "text": self.text}

    @classmethod
    def from_dict(cls, row: dict) -> Snippet:
        return cls(id=str(row.get("id") or new_id()), trigger=str(row.get("trigger") or ""),
                   text=str(row.get("text") or ""))


@dataclass
class Prepared:
    """A dictation ready to insert, its snippets still set aside: each trigger heard became a
    mark (⟦1⟧) so nothing else (replacements, dictionary, clean-up) touches the snippet's text;
    :func:`finish` puts the texts in at the end."""

    text: str
    snippets: dict[str, str] = field(default_factory=dict)


def new_id() -> str:
    """A fresh id for an entry: time and a counter, unique enough for one machine."""
    return f"{time.time_ns():x}-{_counter()}"


_COUNTER = iter(range(1 << 62))


def _counter() -> int:
    return next(_COUNTER)


def prepare(text: str, words: Sequence[str], replacements: Sequence[Replacement],
            snippets: Sequence[Snippet]) -> Prepared:
    """Snippets first, then replacements, then the dictionary's spellings."""
    out = text
    marks: dict[str, str] = {}
    for index, snippet in enumerate(snippets):
        if not snippet.text:
            continue
        mark = f"⟦{index + 1}⟧"
        replaced = replacing(snippet.trigger, mark, out)
        if replaced != out:
            marks[mark] = snippet.text
            out = replaced
    for replacement in replacements:
        if replacement.target:
            out = replacing(replacement.source, replacement.target, out)
    for word in words:
        if is_plain_word(word):
            out = replacing(word, word, out)
    return Prepared(text=out, snippets=marks)


def finish(text: str, snippets: dict[str, str]) -> str:
    """The marks replaced by their snippets' text."""
    out = text
    for mark, value in snippets.items():
        out = out.replace(mark, value)
    return out


def keeps_marks(text: str, snippets: dict[str, str]) -> bool:
    """Whether a rewritten text still has every mark (otherwise the rewrite is not used)."""
    return all(mark in text for mark in snippets)


def tokens(text: str) -> list[str]:
    """The letters-and-digits runs of a phrase: "Rendez-vous !" → ["Rendez", "vous"]."""
    return [run for run in re.findall(r"[^\W_]+", text, flags=re.UNICODE)]


def _word_char(char: str) -> bool:
    return char.isalnum()


def _runs(chars: Sequence[str]) -> list[tuple[int, int, str]]:
    out: list[tuple[int, int, str]] = []
    index = 0
    while index < len(chars):
        if _word_char(chars[index]):
            start = index
            while index < len(chars) and _word_char(chars[index]):
                index += 1
            out.append((start, index, "".join(chars[start:index]).lower()))
        else:
            index += 1
    return out


def replacing(phrase: str, replacement: str, text: str) -> str:
    """Every occurrence of ``phrase``, ignoring case and what separates its words
    ("rendez vous", "Rendez-vous"), but only as whole words: "art" never matches in "partir"."""
    wanted = [token.lower() for token in tokens(phrase)]
    if not wanted:
        return text
    chars = list(text)
    runs = _runs(chars)
    out: list[str] = []
    copied = 0
    index = 0
    while index + len(wanted) <= len(runs):
        if all(runs[index + k][2] == word for k, word in enumerate(wanted)):
            start, end = runs[index][0], runs[index + len(wanted) - 1][1]
            out.extend(chars[copied:start])
            out.append(replacement)
            copied = end
            index += len(wanted)
        else:
            index += 1
    out.extend(chars[copied:])
    return "".join(out)


def is_plain_word(word: str) -> bool:
    """Only words made of letters, digits, spaces, hyphens and apostrophes get their spelling
    fixed: "C++" would match every lone "c"."""
    letters = sum(1 for char in word if char.isalnum())
    return letters >= 2 and all(
        char.isalnum() or char in (" ", "-", "'", "’") for char in word)


def word_count(text: str) -> int:
    """Words as you would count them: "c'est" is one word, a lone "?" none."""
    return sum(1 for word in text.split() if any(char.isalnum() for char in word))


def words_per_minute(words: int, seconds: float) -> int:
    if seconds < 1.0 or words == 0:
        return 0
    return round(words / (seconds / 60.0))


def minutes_saved(words: int, seconds: float) -> float:
    """Minutes saved: typing the words would have taken this long, less the time spent speaking."""
    return max(words / TYPING_WORDS_PER_MINUTE - seconds / 60.0, 0.0)


def streak(days: Iterable[str], today: str) -> int:
    """Days in a row with at least one dictation, ending today (or yesterday when today has none).
    ``today`` is a ``YYYY-MM-DD`` key, the same shape the stats store uses."""
    keys = set(days)
    from datetime import date, timedelta
    day = date.fromisoformat(today)
    if day.isoformat() not in keys:
        day -= timedelta(days=1)
    count = 0
    while day.isoformat() in keys:
        count += 1
        day -= timedelta(days=1)
    return count
