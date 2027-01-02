"""Local Parakeet speech-to-text through sherpa-onnx — the engine KOHI runs.

Parakeet TDT 0.6B v3 (int8) on 16 kHz mono audio: 28 s chunks split on the quietest 100 ms
window of the last 8 s, 0.5 s of silence before and 0.3 s after each chunk so a sentence that
starts mid-beat keeps its language. Greedy search, 4 active paths.

The model files (``encoder.int8.onnx``, ``decoder.int8.onnx``, ``joiner.int8.onnx``,
``tokens.txt``) are read from this profile's ``<anakot home>/models/parakeet-tdt-0.6b-v3-int8``,
else from a KOHI install's own model folder when one is already there
(``%LOCALAPPDATA%/KOHI/Models/...`` on Windows, ``~/.local/share/kohi/Models/...`` on Linux):
nothing is downloaded and no audio leaves the machine.
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import threading
import time
import wave
from array import array
from pathlib import Path
from typing import Any, Optional, Sequence

from anakot_cli._subprocess_compat import windows_hide_flags
from speech.transcription.settings import (
    _error_result, _log_prompt_unsupported, _ok_result, _process_error_detail)

# Log-record parity with the origin module.
logger = logging.getLogger("speech.transcription.transcriber")

MODEL_ID = "parakeet-tdt-0.6b-v3-int8"
MODEL_FILES = ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt")
SAMPLE_RATE = 16000
DEFAULT_MODEL_THREADS = 2
MAX_CHUNK_SECONDS = 28.0
LEAD_SILENCE_S = 0.5
TAIL_SILENCE_S = 0.3
MIN_CHUNK_S = 0.25

_recognizer: Optional[object] = None
_recognizer_dir: Optional[str] = None
_recognizer_threads: Optional[int] = None
_install_failure: Optional[str] = None
_lock = threading.Lock()


# ---- Model location ------------------------------------------------------
def _candidate_model_dirs() -> list[Path]:
    """Where a complete Parakeet model can be: this profile's models folder, then KOHI's own."""
    from anakot_constants import get_anakot_home
    candidates = [get_anakot_home() / "models" / MODEL_ID]
    local_app_data = os.environ.get("LOCALAPPDATA", "").strip()
    if local_app_data:
        candidates.append(Path(local_app_data) / "KOHI" / "Models" / MODEL_ID)
    candidates.append(Path.home() / ".local" / "share" / "kohi" / "Models" / MODEL_ID)
    return candidates


def _is_complete(directory: Path) -> bool:
    return all((directory / name).is_file() for name in MODEL_FILES)


def model_dir() -> Optional[Path]:
    """The folder holding every Parakeet model file, or None when none is installed."""
    return next((directory for directory in _candidate_model_dirs() if _is_complete(directory)), None)


def is_ready() -> bool:
    """Passive: the model files are on disk (does not import sherpa-onnx or load the model)."""
    return model_dir() is not None


def _sherpa_importable() -> bool:
    """The wheel imports in this process (sherpa-onnx's module, not just a findable spec)."""
    if "sherpa_onnx" in sys.modules:
        return True
    try:
        import importlib.util
        return importlib.util.find_spec("sherpa_onnx") is not None
    except (ImportError, ValueError):
        return False


def is_available() -> bool:
    """Passive: the model files are on disk AND the sherpa-onnx wheel is importable."""
    return is_ready() and _sherpa_importable()


def status() -> dict[str, Any]:
    """What the settings/doctor surfaces show: readiness, folder and what is missing."""
    directory = model_dir()
    return {
        "ready": directory is not None,
        "sherpa_onnx": _sherpa_importable(),
        "dir": str(directory) if directory else None,
        "model": MODEL_ID,
    }


def lazy_install_failure() -> Optional[str]:
    """Why the on-demand sherpa-onnx install failed, if it did (remembered for this process)."""
    return _install_failure


def try_lazy_install_parakeet() -> bool:
    """Install the ``stt-parakeet`` extra (sherpa-onnx) on first use and re-check the import.

    ACTION path only (``_transcribe_parakeet``): the install takes the per-install lock for the
    length of a dependency sync, so no status probe may call this."""
    global _install_failure
    if _install_failure is not None:
        return False
    try:
        import pm
        pm.ensure_import("stt-parakeet")
        if _sherpa_importable():
            _install_failure = None
            return True
        reason = "sherpa-onnx installed, but this process can't load it yet; restart Anakot"
        logger.warning("%s", reason)
    except Exception as exc:  # health: allow BLE001 -- any install failure is reported to the user
        reason = str(getattr(exc, "cause", None) or exc)
        logger.warning("Lazy install of sherpa-onnx failed: %s", exc)
    _install_failure = reason
    return False


def not_installed_message() -> str:
    """The reason a Parakeet transcription cannot run, with where the files go."""
    if not is_ready():
        return (f"Parakeet model not found. Put the {MODEL_ID} files ({', '.join(MODEL_FILES)}) in "
                f"{_candidate_model_dirs()[0]} — a KOHI install's model folder works too.")
    if _install_failure:
        return f"Parakeet couldn't be set up: {_install_failure}"
    return "Parakeet can't run: the sherpa-onnx package is not installed."


# ---- Recognizer ----------------------------------------------------------
def _configured_threads() -> int:
    """``stt.parakeet.num_threads``, else DEFAULT_MODEL_THREADS."""
    try:
        from speech.transcription.transcriber import _load_stt_config
        section = (_load_stt_config().get("parakeet") or {})
        value = int(section.get("num_threads", DEFAULT_MODEL_THREADS))
        return value if value > 0 else DEFAULT_MODEL_THREADS
    except Exception:  # health: allow BLE001 -- a bad or missing config section never blocks dictation
        return DEFAULT_MODEL_THREADS


def recognizer() -> Optional[Any]:
    """The loaded recognizer (loads on first use, about 6 s); None without model or wheel."""
    global _recognizer, _recognizer_dir, _recognizer_threads
    directory = model_dir()
    if directory is None:
        return None
    key = str(directory)
    if _recognizer is not None and _recognizer_dir == key:
        return _recognizer
    try:
        import sherpa_onnx
    except ImportError:
        logger.warning("sherpa-onnx is not installed; Parakeet cannot run")
        return None
    threads = _configured_threads()
    with _lock:
        if _recognizer is not None and _recognizer_dir == key and _recognizer_threads == threads:
            return _recognizer
        started = time.monotonic()
        _recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            tokens=str(directory / "tokens.txt"),
            encoder=str(directory / "encoder.int8.onnx"),
            decoder=str(directory / "decoder.int8.onnx"),
            joiner=str(directory / "joiner.int8.onnx"),
            num_threads=threads, sample_rate=SAMPLE_RATE, feature_dim=80,
            decoding_method="greedy_search", max_active_paths=4,
            model_type="nemo_transducer")
        _recognizer_dir, _recognizer_threads = key, threads
        logger.info("Loaded Parakeet from %s in %.1fs", directory, time.monotonic() - started)
        return _recognizer


def unload() -> None:
    """Drop the loaded recognizer (frees ~700 MB); the next transcription reloads it."""
    global _recognizer, _recognizer_dir, _recognizer_threads
    with _lock:
        _recognizer = None
        _recognizer_dir = None
        _recognizer_threads = None


# ---- Audio ---------------------------------------------------------------
def _ffmpeg_samples(ffmpeg: str, file_path: str) -> list[float]:
    """Decode any file ffmpeg reads into 16 kHz mono float32 samples (on stdout, no temp file)."""
    try:
        done = subprocess.run(
            [ffmpeg, "-v", "error", "-i", file_path, "-f", "f32le", "-ac", "1",
             "-ar", str(SAMPLE_RATE), "-"],
            check=True, capture_output=True, timeout=300, stdin=subprocess.DEVNULL,
            creationflags=windows_hide_flags())
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(f"ffmpeg could not decode {Path(file_path).name}: "
                           f"{_process_error_detail(exc)}") from exc
    samples = array("f")
    samples.frombytes(done.stdout[: len(done.stdout) - (len(done.stdout) % 4)])
    return list(samples)


def _wav_samples(file_path: str) -> Optional[list[float]]:
    """16 kHz mono 16-bit PCM WAV without ffmpeg; None for any other shape."""
    try:
        with wave.open(file_path, "rb") as handle:
            if (handle.getframerate(), handle.getnchannels(), handle.getsampwidth()) != (SAMPLE_RATE, 1, 2):
                return None
            raw = handle.readframes(handle.getnframes())
    except (wave.Error, OSError):
        return None
    pcm = array("h")
    pcm.frombytes(raw[: len(raw) - (len(raw) % 2)])
    return [value / 32768.0 for value in pcm]


def decode_samples(file_path: str) -> list[float]:
    """16 kHz mono float samples of *file_path*: ffmpeg when present, a plain 16 kHz WAV without."""
    from speech.transcription.audio import _find_ffmpeg_binary
    ffmpeg = _find_ffmpeg_binary()
    if ffmpeg:
        return _ffmpeg_samples(ffmpeg, file_path)
    samples = _wav_samples(file_path)
    if samples is None:
        raise RuntimeError("Parakeet needs ffmpeg to decode this audio, but ffmpeg was not found")
    return samples


def split_for_model(samples: Sequence[float], max_seconds: float = MAX_CHUNK_SECONDS) -> list[tuple[int, Sequence[float]]]:
    """``(offset, chunk)`` pieces: at most *max_seconds* each, cut on the quietest 100 ms window
    of the last 8 s of the stretch so a word is not sliced in half."""
    longest = int(max_seconds * SAMPLE_RATE)
    window = SAMPLE_RATE // 10
    pieces: list[tuple[int, Sequence[float]]] = []
    start = 0
    while start < len(samples):
        if len(samples) - start <= longest:
            pieces.append((start, samples[start:]))
            break
        search_from = start + max(0, longest - 8 * SAMPLE_RATE)
        best, best_energy = start + longest, float("inf")
        at = search_from
        while at + window <= start + longest:
            energy = sum(float(sample) * float(sample) for sample in samples[at:at + window])
            if energy < best_energy:
                best_energy, best = energy, at + window // 2
            at += window // 2
        pieces.append((start, samples[start:best]))
        start = best
    return pieces


def _padded(chunk: Sequence[float]) -> list[float]:
    """Half a second of silence before and 0.3 s after, as KOHI feeds the model."""
    return [0.0] * int(LEAD_SILENCE_S * SAMPLE_RATE) + list(chunk) + [0.0] * int(TAIL_SILENCE_S * SAMPLE_RATE)


def transcribe_samples(samples: Sequence[float], rec: Optional[Any] = None) -> str:
    """Transcribe 16 kHz mono ``samples``; "" when nothing was heard (or no model)."""
    rec = rec or recognizer()
    if rec is None or not samples:
        return ""
    pieces: list[str] = []
    for _offset, chunk in split_for_model(samples):
        if len(chunk) < SAMPLE_RATE * MIN_CHUNK_S:
            continue
        stream = rec.create_stream()
        stream.accept_waveform(SAMPLE_RATE, _padded(chunk))
        rec.decode_stream(stream)
        text = str(stream.result.text or "").strip()
        if text:
            pieces.append(text)
    return " ".join(pieces)


# ---- Provider entry ------------------------------------------------------
def _transcribe_parakeet(
    file_path: str, model_name: Optional[str] = None, *, language: Optional[str] = None,
    prompt: Optional[str] = None,
) -> dict[str, Any]:
    """Transcribe a file with the local Parakeet model. Parakeet picks the language itself and
    takes no prompt, so both hints are ignored (logged at debug)."""
    if not is_ready():
        return _error_result(not_installed_message(), provider="parakeet")
    rec = recognizer()
    if rec is None and not _sherpa_importable() and try_lazy_install_parakeet():
        rec = recognizer()
    if rec is None:
        return _error_result(not_installed_message(), provider="parakeet")
    if language:
        logger.debug("Parakeet detects the language itself; ignoring hint %r", language)
    if prompt:
        _log_prompt_unsupported("Parakeet")
    try:
        started = time.monotonic()
        samples = decode_samples(file_path)
        if len(samples) < SAMPLE_RATE * MIN_CHUNK_S:
            return _error_result("Parakeet returned empty transcript", no_speech=True, provider="parakeet")
        text = transcribe_samples(samples, rec)
        if not text:
            return _error_result("Parakeet returned empty transcript", no_speech=True, provider="parakeet")
        logger.info("Transcribed %s via Parakeet (%.1fs audio, %.1fs decode)",
                    Path(file_path).name, len(samples) / SAMPLE_RATE, time.monotonic() - started)
        return _ok_result(text, "parakeet")
    except Exception as exc:  # health: allow BLE001 -- every failure becomes the error envelope
        logger.error("Parakeet transcription failed: %s", exc, exc_info=True)
        return _error_result(f"Parakeet transcription failed: {exc}", provider="parakeet")
