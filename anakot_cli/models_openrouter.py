"""The OpenRouter curated-catalog disk cache.

The picker's result is memoized per process (``_openrouter_catalog_cache``), but a cold process
would re-download the full ~686KB ``/api/v1/models`` catalog on every open, so the post-filter list
is also persisted here under the catalog manifest's own TTL -- both layers then go stale together.

Lives below ``models.py`` so the picker can import it without a cycle. The generic JSON helpers it
writes with stay in ``models`` and are imported lazily inside each function, the same way every
topic sibling in this family reaches back for them.
"""

from __future__ import annotations

import logging
import time
from pathlib import Path

logger = logging.getLogger(__name__)


def _openrouter_catalog_disk_ttl() -> float:
    """Same TTL as the catalog manifest this list is filtered from (honours ``model_catalog.ttl_minutes``)."""
    from anakot_cli.model_catalog import refresh_interval_seconds

    return refresh_interval_seconds()


def _openrouter_catalog_disk_path() -> Path:
    from anakot_constants import get_anakot_home

    return get_anakot_home() / "cache" / "openrouter_curated_catalog.json"


def _read_openrouter_catalog_disk(*, allow_stale: bool = False) -> list[tuple[str, str]] | None:
    """Fresh curated catalog from disk, or None (missing, corrupt, expired, or empty).

    ``allow_stale`` ignores the TTL — the cache-only read path prefers a stale copy over a live GET."""
    from anakot_cli.models import _read_json_cache

    obj = _read_json_cache(_openrouter_catalog_disk_path())
    if obj is None:
        return None
    try:
        if not allow_stale and time.time() - float(obj.get("fetched_at", 0)) > _openrouter_catalog_disk_ttl():
            return None
    except (TypeError, ValueError):
        return None
    items = obj.get("curated")
    if not isinstance(items, list):
        return None
    out = [(str(it[0]), str(it[1])) for it in items if isinstance(it, (list, tuple)) and len(it) == 2]
    return out or None


def _write_openrouter_catalog_disk(curated: list[tuple[str, str]]) -> None:
    from anakot_cli.models import _write_json_cache

    try:
        _write_json_cache(
            _openrouter_catalog_disk_path(),
            {"fetched_at": time.time(), "curated": [list(c) for c in curated]})
    except Exception as exc:
        logger.debug("openrouter curated catalog disk write failed: %s", exc)