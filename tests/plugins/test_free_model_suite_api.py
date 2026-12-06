"""Free Model Suite probe verification: batch results must say whether a model
actually answered, and why not when it did not (auth/payment/rate-limit/...)."""

from __future__ import annotations

import asyncio
import importlib.util
import sys
from pathlib import Path

import pytest


def _plugin_api():
    mod_name = "anakot_dashboard_free_model_suite_test"
    if mod_name not in sys.modules:
        plugin_file = (
            Path(__file__).resolve().parents[2]
            / "plugins"
            / "free-model-suite"
            / "dashboard"
            / "plugin_api.py"
        )
        spec = importlib.util.spec_from_file_location(mod_name, plugin_file)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[mod_name] = mod
        spec.loader.exec_module(mod)
    return sys.modules[mod_name]


class _StatusError(RuntimeError):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


def test_error_category_maps_status_then_keywords():
    api = _plugin_api()
    assert api._error_category(_StatusError(429, "slow down")) == "rate_limit"
    assert api._error_category(_StatusError(402, "pay up")) == "payment"
    assert api._error_category(_StatusError(404, "gone")) == "not_found"
    assert api._error_category(_StatusError(503, "down")) == "unavailable"
    assert api._error_category(RuntimeError("Payment required: insufficient credits")) == "payment"
    assert api._error_category(TimeoutError("timed out")) == "timeout"


def test_health_classification_distinguishes_answer_shapes():
    api = _plugin_api()
    assert api._health_for_result(content="OK", reasoning="", finish_reason="stop", tool_calls_count=0)[0] == "works"
    assert (
        api._health_for_result(content="", reasoning="thinking", finish_reason="length", tool_calls_count=0)
        == ("degraded", "reasoning_only", "")
    )
    assert (
        api._health_for_result(content="", reasoning="", finish_reason="stop", tool_calls_count=0)
        == ("degraded", "empty_reply", "")
    )


def test_verify_reports_per_model_verdicts(monkeypatch):
    api = _plugin_api()

    async def fake_probe(*, provider, model, prompt, system, max_tokens, timeout_s, profile=None):
        if model == "good":
            return {
                "provider": provider,
                "model": model,
                "content": "OK",
                "reasoning": "",
                "finish_reason": "stop",
                "tool_calls": [],
                "latency_ms": 12,
            }
        if model == "thinking":
            return {
                "provider": provider,
                "model": model,
                "content": "",
                "reasoning": "still thinking",
                "finish_reason": "length",
                "tool_calls": [],
                "latency_ms": 34,
            }
        raise _StatusError(429, "rate limit exceeded")

    monkeypatch.setattr(api, "_run_probe_once", fake_probe)

    out = asyncio.run(
        api.verify(
            api.VerifyRequest(
                targets=[
                    api.VerifyTarget(provider="openrouter", model="good"),
                    api.VerifyTarget(provider="openrouter", model="thinking"),
                    api.VerifyTarget(provider="openrouter", model="busy"),
                    api.VerifyTarget(provider="openrouter", model="good"),
                ]
            )
        )
    )

    results = out["results"]
    assert [r["model"] for r in results] == ["good", "thinking", "busy"]  # deduped, order kept
    assert [r["status"] for r in results] == ["works", "degraded", "failed"]
    assert results[0]["latency_ms"] == 12
    assert results[1]["category"] == "reasoning_only"
    assert results[2]["category"] == "rate_limit"
    assert "rate limit" in results[2]["detail"]
