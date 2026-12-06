"""Free Model Suite plugin API.

A thin namespace around Anakot's canonical model inventory and assignment paths,
plus a stateless one-shot completion used to test a candidate before applying it.
The plugin owns no model/provider policy of its own.
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import UTC, datetime
from typing import Any, Optional

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from agent.auxiliary_client import resolve_provider_client
from anakot_cli.inventory import build_model_options_payload, load_picker_context
from anakot_cli.web_models import ModelAssignment
from anakot_cli.web_routers.models import set_model_assignment
from anakot_cli.web_server_profiles import _config_profile_scope

log = logging.getLogger(__name__)
router = APIRouter()


class ApplyModelRequest(BaseModel):
    provider: str = Field(min_length=1, max_length=200)
    model: str = Field(min_length=1, max_length=300)
    confirm_expensive_model: bool = False


class ProbeRequest(BaseModel):
    provider: str = Field(min_length=1, max_length=200)
    model: str = Field(min_length=1, max_length=300)
    prompt: str = Field(min_length=1, max_length=1000)
    system: Optional[str] = Field(default=None, max_length=4000)
    max_tokens: Optional[int] = Field(default=1024, ge=1, le=4096)
    timeout_s: Optional[float] = Field(default=30.0, ge=1, le=120)


class VerifyTarget(BaseModel):
    provider: str = Field(min_length=1, max_length=200)
    model: str = Field(min_length=1, max_length=300)


class VerifyRequest(BaseModel):
    targets: list[VerifyTarget] = Field(min_length=1, max_length=40)
    prompt: str = Field(default="Reply with OK only.", min_length=1, max_length=1000)
    timeout_s: float = Field(default=20.0, ge=5, le=60)


@router.get("/catalog")
async def catalog(refresh: bool = False, profile: Optional[str] = None) -> dict[str, Any]:
    """Configured providers and their current inventory, under the requested profile."""
    def build() -> dict[str, Any]:
        with _config_profile_scope(profile):
            return build_model_options_payload(
                load_picker_context(),
                explicit_only=False,
                include_unconfigured=False,
                refresh=bool(refresh),
            )

    return await asyncio.to_thread(build)


@router.post("/models")
async def apply_model(
    body: ApplyModelRequest,
    profile: Optional[str] = None,
) -> dict[str, Any]:
    """Apply a provider/model through the same guarded contract as core Settings."""
    provider = body.provider.strip()
    model = body.model.strip()
    if not provider or not model:
        raise HTTPException(status_code=400, detail="provider and model are required")

    assignment = ModelAssignment(
        scope="main",
        provider=provider,
        model=model,
        confirm_expensive_model=body.confirm_expensive_model,
    )
    return await set_model_assignment(assignment, profile=profile)


def _short_text(value: Any, limit: int = 240) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _error_status(exc: BaseException) -> Optional[int]:
    for attr in ("status_code", "status"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
    response = getattr(exc, "response", None)
    value = getattr(response, "status_code", None)
    return value if isinstance(value, int) else None


def _error_category(exc: BaseException, message: str = "") -> str:
    if isinstance(exc, (TimeoutError, asyncio.TimeoutError)):
        return "timeout"
    status = _error_status(exc)
    if status == 401 or status == 403:
        return "auth"
    if status == 402:
        return "payment"
    if status == 404:
        return "not_found"
    if status == 429:
        return "rate_limit"
    if status is not None and status >= 500:
        return "unavailable"
    text = (message or str(exc)).lower()
    if "timed out" in text or "timeout" in text:
        return "timeout"
    if "payment required" in text or "insufficient" in text or "no credits" in text or "credit balance" in text:
        return "payment"
    if "rate limit" in text or "too many requests" in text:
        return "rate_limit"
    if "unauthorized" in text or "invalid api key" in text or "authentication" in text:
        return "auth"
    if "not found" in text or "no such model" in text or "does not exist" in text:
        return "not_found"
    if "connect" in text or "connection" in text:
        return "unavailable"
    return "provider_error"


def _health_for_result(
    *, content: str, reasoning: str, finish_reason: Optional[str], tool_calls_count: int
) -> tuple[str, str, str]:
    """Classify a completed probe: works / degraded (+ machine-readable reason)."""
    if content.strip():
        if finish_reason in ("length", "content_filter"):
            return "degraded", finish_reason, ""
        return "works", "", ""
    if reasoning.strip():
        return "degraded", "reasoning_only", ""
    if tool_calls_count:
        return "degraded", "tool_call_only", ""
    return "degraded", "empty_reply", ""


async def _run_probe_once(
    *,
    provider: str,
    model: str,
    prompt: str,
    system: Optional[str],
    max_tokens: int,
    timeout_s: float,
    profile: Optional[str] = None,
) -> dict[str, Any]:
    """Run one stateless completion. Provider errors propagate raw so callers
    can classify them (single probe wraps them; batch verify categorizes)."""
    provider = provider.strip().lower()
    model = model.strip()
    prompt = prompt.strip()
    if not provider or not model or not prompt:
        raise HTTPException(status_code=400, detail="provider, model, and prompt are required")

    with _config_profile_scope(profile):
        try:
            client, resolved_model = resolve_provider_client(provider, model=model, async_mode=True)
        except Exception as exc:
            log.exception("free-model-suite: failed to resolve provider")
            raise HTTPException(status_code=502, detail=f"failed to resolve provider: {exc}") from exc

        if client is None or not resolved_model:
            raise HTTPException(
                status_code=400,
                detail=f"provider '{provider}' is not configured — check its API key or sign-in",
            )

        messages = ([{"role": "system", "content": system}] if system else []) + [
            {"role": "user", "content": prompt}
        ]
        timeout_s = max(1.0, float(timeout_s or 30.0))
        request = {
            "model": resolved_model,
            "messages": messages,
            "max_tokens": max(1, int(max_tokens or 256)),
            "stream": False,
        }

        started = time.monotonic()
        try:
            result = await asyncio.wait_for(
                client.chat.completions.create(**request),
                timeout=timeout_s,
            )
        except Exception:
            log.exception("free-model-suite: provider probe failed")
            raise

    try:
        choice = result.choices[0]
        message = choice.message
        content = message.content or ""
        if not isinstance(content, str):
            content = "".join(
                part.get("text", "") for part in content if isinstance(part, dict)
            )

        reasoning_parts: list[str] = []
        for field in ("reasoning", "reasoning_content"):
            value = getattr(message, field, None)
            if isinstance(value, str) and value.strip() and value.strip() not in reasoning_parts:
                reasoning_parts.append(value.strip())
        details = getattr(message, "reasoning_details", None)
        if isinstance(details, list):
            for detail in details:
                if not isinstance(detail, dict):
                    continue
                value = detail.get("summary") or detail.get("content") or detail.get("text")
                text = value.strip() if isinstance(value, str) else str(value) if value else ""
                if text and text not in reasoning_parts:
                    reasoning_parts.append(text)

        tool_calls = []
        for call in getattr(message, "tool_calls", None) or []:
            function = getattr(call, "function", None)
            tool_calls.append({
                "name": getattr(function, "name", "") or "",
                "arguments": getattr(function, "arguments", "") or "",
            })

        return {
            "ok": True,
            "provider": provider,
            "model": resolved_model,
            "content": content,
            "reasoning": "\n\n".join(reasoning_parts),
            "finish_reason": getattr(choice, "finish_reason", None),
            "tool_calls": tool_calls,
            "latency_ms": int((time.monotonic() - started) * 1000),
        }
    except HTTPException:
        raise
    except Exception as exc:
        log.exception("free-model-suite: could not parse provider response")
        raise HTTPException(status_code=502, detail=f"unparseable provider response: {exc}") from exc


@router.post("/probe")
async def probe(body: ProbeRequest, profile: Optional[str] = None) -> dict[str, Any]:
    """Run one stateless completion against an explicit provider/model pair."""
    timeout_s = float(body.timeout_s or 30.0)
    try:
        return await _run_probe_once(
            provider=body.provider,
            model=body.model,
            prompt=body.prompt,
            system=body.system,
            max_tokens=int(body.max_tokens or 1024),
            timeout_s=timeout_s,
            profile=profile,
        )
    except TimeoutError as exc:
        raise HTTPException(status_code=504, detail=f"probe timed out after {timeout_s:.0f}s") from exc
    except httpx.ConnectError as exc:
        raise HTTPException(status_code=502, detail=f"cannot connect to provider: {exc}") from exc
    except HTTPException:
        raise
    except Exception as exc:
        message = str(exc)
        detail = message.rsplit("Error: ", 1)[-1] if "Error: " in message else message
        raise HTTPException(status_code=502, detail=f"provider error: {detail or exc!r}") from exc


@router.post("/verify")
async def verify(body: VerifyRequest, profile: Optional[str] = None) -> dict[str, Any]:
    """Batch health-check candidate models: works / degraded / failed, with the
    failure category (auth, payment, rate_limit, timeout, not_found, ...)."""
    targets: list[VerifyTarget] = []
    seen: set[tuple[str, str]] = set()
    for target in body.targets:
        provider = target.provider.strip().lower()
        model = target.model.strip()
        if not provider or not model or (provider, model) in seen:
            continue
        seen.add((provider, model))
        targets.append(VerifyTarget(provider=provider, model=model))
    if not targets:
        raise HTTPException(status_code=400, detail="at least one provider/model target is required")

    semaphore = asyncio.Semaphore(4)

    async def one(target: VerifyTarget) -> dict[str, Any]:
        async with semaphore:
            started = time.monotonic()
            try:
                result = await _run_probe_once(
                    provider=target.provider,
                    model=target.model,
                    prompt=body.prompt,
                    system=None,
                    max_tokens=1024,
                    timeout_s=float(body.timeout_s),
                    profile=profile,
                )
            except Exception as exc:  # health: allow BLE001 -- one bad target must not abort the batch; it becomes a failed verdict
                detail = str(getattr(exc, "detail", "") or exc)
                return {
                    "provider": target.provider,
                    "model": target.model,
                    "status": "failed",
                    "category": _error_category(exc, detail),
                    "detail": _short_text(detail),
                    "latency_ms": int((time.monotonic() - started) * 1000),
                    "finish_reason": None,
                }
            status, category, detail = _health_for_result(
                content=result.get("content") or "",
                reasoning=result.get("reasoning") or "",
                finish_reason=result.get("finish_reason"),
                tool_calls_count=len(result.get("tool_calls") or []),
            )
            return {
                "provider": result.get("provider") or target.provider,
                "model": result.get("model") or target.model,
                "status": status,
                "category": category,
                "detail": detail,
                "latency_ms": int(result.get("latency_ms") or (time.monotonic() - started) * 1000),
                "finish_reason": result.get("finish_reason"),
            }

    results = await asyncio.gather(*(one(target) for target in targets))
    return {"results": list(results), "checked_at": datetime.now(UTC).isoformat()}
