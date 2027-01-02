"""Dictation: the words a person speaks, turned into the text they meant to write.

A port of KOHI's Flow dictation text handling, native to Anakot (no KOHI process needed).

- ``speech.dictation.text``     — pure rewrites: snippets, replacements, dictionary, counts
- ``speech.dictation.store``    — the profile's ``dictation.json``: dictionary, history, numbers
- ``speech.dictation.cleanup``  — the auxiliary-model clean-up call (4 s budget, fail-open)
- ``speech.dictation.pipeline`` — one utterance through the steps above, in order
"""

from speech.dictation.pipeline import DictationResult, apply_dictation
from speech.dictation.store import (
    DictationSettings, DictationStore, Entry, Prefs, Style, load_store, store_path)
from speech.dictation.text import Replacement, Snippet, prepare, replacing, word_count

__all__ = [
    "DictationResult", "DictationSettings", "DictationStore", "Entry", "Prefs", "Replacement",
    "Snippet", "Style", "apply_dictation", "load_store", "prepare", "replacing", "store_path",
    "word_count",
]
