"""One dictated utterance → the text that lands in the draft (port of KOHI's ``flow::process``).

Order: snippets set aside as marks, replacements, dictionary spellings, the optional LLM
clean-up (kept only when it still carries every mark and is a plausible rewrite), then the
snippet texts put back.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional

from speech.dictation import cleanup as cleanup_module
from speech.dictation import text as text_module
from speech.dictation.store import DictationStore, Style, load_store


@dataclass(frozen=True)
class DictationResult:
    """What the pipeline produced: the text to insert plus what went into it."""

    text: str
    raw: str
    cleaned: bool


def apply_dictation(
    raw: str, app: Optional[str] = None, *,
    store: Optional[DictationStore] = None,
    cleaner: Callable[..., str] = cleanup_module.clean,
) -> DictationResult:
    """Turn the raw transcript *raw* into the text to insert. Never raises: a clean-up that
    fails (or is off) leaves the prepared words exactly as they are."""
    settings = (store or load_store()).settings()
    if not text_module.word_count(raw):
        # Nothing was heard (silence, a noise burst): no text to insert, and no clean-up to pay for.
        return DictationResult(text="", raw=raw, cleaned=False)
    prepared = text_module.prepare(raw, settings.words, settings.replacements, settings.snippets)
    written = prepared.text
    cleaned = False
    if settings.prefs.cleanup and settings.prefs.style != Style.VERBATIM:
        rewritten = cleaner(prepared.text, settings.prefs.style, app, settings.words)
        if rewritten != prepared.text and text_module.keeps_marks(rewritten, prepared.snippets):
            written, cleaned = rewritten, True
    return DictationResult(text=text_module.finish(written, prepared.snippets), raw=raw, cleaned=cleaned)
