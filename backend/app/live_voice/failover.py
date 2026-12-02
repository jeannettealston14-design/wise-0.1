"""Frozen multi-model Live Voice failover & health state contract (Lot A -> Lot B2).

Tracks per-model cooldowns in Redis when configured, falling back to a thread-safe
in-memory store for tests and single-instance development.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import get_settings

try:
    import redis
    from redis.exceptions import RedisError

    _HAS_REDIS = True
except ImportError:  # pragma: no cover - stdlib fallback
    redis = None  # type: ignore[assignment]
    RedisError = OSError  # type: ignore[assignment,misc]
    _HAS_REDIS = False

_logger = logging.getLogger("apm.live_voice.failover")

LIVE_MODEL_CANDIDATES: Tuple[str, ...] = (
    "gemini-3.8-live",
    "gemini-3.1-flash-live-preview",
    "gemini-2.5-flash-native-audio-latest",
)

_NORMAL_CLOSE_CODES = frozenset({1000, 1001})
_QUOTA_CLOSE_CODES = frozenset({1008, 1011, 429, "resource_exhausted", "quota_exceeded"})
_TRANSIENT_CLOSE_CODES = frozenset({1006, 1013, 503, 504, "unavailable", "deadline_exceeded"})
DEFAULT_COOLDOWN_SECONDS = 120
MAX_COOLDOWN_SECONDS = 900

_lock = threading.Lock()
_cooldowns: Dict[str, float] = {}
_last_failures: Dict[str, str] = {}
_failure_counts: Dict[str, int] = {}
_redis_client: Optional[Any] = None
_redis_url_cached: str = ""
_redis_down_until: float = 0.0


def _ordered_candidates(preferred: Optional[str] = None) -> List[str]:
    settings = get_settings()
    ordered: List[str] = []
    for cand in (preferred, settings.gemini_live_model, *LIVE_MODEL_CANDIDATES):
        if cand and cand not in ordered:
            ordered.append(cand)
    return ordered


def _get_redis() -> Optional[Any]:
    global _redis_client, _redis_url_cached, _redis_down_until
    if not _HAS_REDIS:
        return None
    now = time.monotonic()
    if now < _redis_down_until:
        return None
    url = get_settings().redis_url
    if not url:
        return None
    with _lock:
        if _redis_client is None or _redis_url_cached != url:
            _redis_client = redis.Redis.from_url(
                url,
                decode_responses=True,
                socket_connect_timeout=0.3,
                socket_timeout=0.3,
            )
            _redis_url_cached = url
        return _redis_client


def _is_in_cooldown(model_name: str, now_wall: float, redis_client: Optional[Any] = None) -> bool:
    global _redis_down_until
    r = redis_client if redis_client is not None else _get_redis()
    if r is not None:
        try:
            raw = r.get(f"live:cooldown:{model_name}")
            if raw is not None:
                return True
        except (RedisError, OSError) as exc:
            _logger.debug("Redis unavailable in failover cooldown check: %s", exc)
            _redis_down_until = time.monotonic() + 10.0

    with _lock:
        until = _cooldowns.get(model_name, 0.0)
        if until > now_wall:
            return True
        _cooldowns.pop(model_name, None)
        return False


def _has_genai_sdk() -> bool:
    try:
        from google import genai  # noqa: F401

        return True
    except ImportError:
        return False


def select_live_model_with_mode(
    preferred: Optional[str] = None,
    *,
    allow_mock_fallback: Optional[bool] = None,
    redis_client: Optional[Any] = None,
) -> Tuple[str, bool]:
    """Select the healthiest Gemini Live model or deterministic mock fallback.

    Returns ``(model_name, is_simulated)``.
    In production, raises ``RuntimeError`` (fail-closed) when native Gemini Live
    is unavailable unless ``allow_mock_fallback=True`` is explicitly passed.
    """
    settings = get_settings()
    is_prod = settings.app_env.strip().lower() == "production"
    allow_mock = (not is_prod) if allow_mock_fallback is None else bool(allow_mock_fallback)

    native_ready = bool(settings.enable_p2_live_voice and settings.gemini_api_key and _has_genai_sdk())
    if not native_ready:
        if not allow_mock:
            raise RuntimeError(
                "Gemini Live indisponible en production (clé GEMINI_API_KEY ou SDK google-genai manquant)."
            )
        return ("mock-live-voice-v2", True)

    now_wall = time.time()
    candidates = _ordered_candidates(preferred)
    for model_name in candidates:
        if not _is_in_cooldown(model_name, now_wall, redis_client=redis_client):
            return (model_name, False)

    if is_prod and allow_mock_fallback is False:
        raise RuntimeError("Tous les modèles Gemini Live sont temporairement en cooldown.")
    return (candidates[0], False)


def select_live_model(
    redis_client: Optional[Any] = None,
    *,
    preferred: Optional[str] = None,
    allow_mock_fallback: Optional[bool] = None,
) -> str:
    """Return the active Live Voice model name (respecting cooldowns and failover)."""
    if isinstance(redis_client, str) and preferred is None:
        preferred = redis_client
        redis_client = None

    settings = get_settings()
    if (settings.gemini_api_key and _has_genai_sdk()) or allow_mock_fallback is None:
        now_wall = time.time()
        candidates = _ordered_candidates(preferred)
        for model_name in candidates:
            if not _is_in_cooldown(model_name, now_wall, redis_client=redis_client):
                return model_name
        return candidates[0]
    model_name, _ = select_live_model_with_mode(
        preferred, allow_mock_fallback=allow_mock_fallback, redis_client=redis_client
    )
    return model_name


def classify_live_close_code(close_code: str | int | None) -> str:
    """Classify a Live Voice WebSocket / RPC close reason into normal, quota, transient, or error."""
    if close_code is None:
        return "error"
    if isinstance(close_code, int):
        if close_code in _NORMAL_CLOSE_CODES:
            return "normal"
        if close_code in _QUOTA_CLOSE_CODES:
            return "quota"
        if close_code in _TRANSIENT_CLOSE_CODES:
            return "transient"
        return "error"
    raw = str(close_code).strip().lower()
    if raw.isdigit():
        return classify_live_close_code(int(raw))
    if any(tok in raw for tok in ("quota", "resource_exhausted", "1011", "429", "1008")):
        return "quota"
    if any(tok in raw for tok in ("1013", "503", "504", "unavailable", "timeout", "deadline")):
        return "transient"
    if raw in ("1000", "1001", "normal"):
        return "normal"
    return "error"


def record_live_failure(
    model: str,
    close_code: str | int | None = None,
    redis_client: Optional[Any] = None,
    *,
    cooldown_seconds: int = DEFAULT_COOLDOWN_SECONDS,
) -> bool:
    """Place a Live Voice model in bounded exponential cooldown after a transport/quota error."""
    global _redis_down_until
    if not model:
        return False
    kind = classify_live_close_code(close_code)
    if kind == "normal":
        return False

    base_ttl = max(5, int(cooldown_seconds))
    if kind == "quota":
        base_ttl = max(base_ttl, DEFAULT_COOLDOWN_SECONDS)

    now_wall = time.time()
    reason_str = f"{kind}:{str(close_code or 'error')}"[:240]
    with _lock:
        failures = _failure_counts.get(model, 0) + 1
        _failure_counts[model] = failures
        exponent = min(4, max(0, failures - 1))
        ttl = min(MAX_COOLDOWN_SECONDS, base_ttl * (2**exponent))
        until = now_wall + ttl
        _cooldowns[model] = until
        _last_failures[model] = reason_str

    r = redis_client if redis_client is not None else _get_redis()
    if r is not None:
        try:
            r.set(f"live:cooldown:{model}", reason_str, ex=ttl)
        except (RedisError, OSError) as exc:
            _logger.debug("Redis unavailable in record_live_failure: %s", exc)
            _redis_down_until = time.monotonic() + 10.0
    return True


def next_fallback_model(
    failed_model: str,
    close_code: str | int | None = None,
    redis_client: Optional[Any] = None,
    *,
    preferred: Optional[str] = None,
    allow_mock_fallback: Optional[bool] = None,
) -> str:
    """Record failure on ``failed_model`` and return the next healthiest Live candidate."""
    record_live_failure(failed_model, close_code=close_code, redis_client=redis_client)
    model_name, _ = select_live_model_with_mode(
        preferred=preferred,
        allow_mock_fallback=allow_mock_fallback,
        redis_client=redis_client,
    )
    return model_name


def record_live_success(model_name: str, redis_client: Optional[Any] = None) -> None:
    """Clear cooldown and consecutive failure streak after a successful Live session handshake/turn."""
    global _redis_down_until
    with _lock:
        _cooldowns.pop(model_name, None)
        _failure_counts.pop(model_name, None)
    r = redis_client if redis_client is not None else _get_redis()
    if r is not None:
        try:
            r.delete(f"live:cooldown:{model_name}")
        except (RedisError, OSError) as exc:
            _logger.debug("Redis unavailable in record_live_success: %s", exc)
            _redis_down_until = time.monotonic() + 10.0


def get_live_model_health_snapshot(redis_client: Optional[Any] = None) -> Dict[str, Dict[str, Any]]:
    """Return current health & cooldown metadata for each candidate Live Voice model."""
    global _redis_down_until
    now_wall = time.time()
    r = redis_client if redis_client is not None else _get_redis()
    snapshot: Dict[str, Dict[str, Any]] = {}
    for model_name in _ordered_candidates():
        in_cd = _is_in_cooldown(model_name, now_wall, redis_client=r)
        redis_ttl = 0
        if r is not None and in_cd:
            try:
                raw_ttl = r.ttl(f"live:cooldown:{model_name}")
                if isinstance(raw_ttl, int) and raw_ttl > 0:
                    redis_ttl = raw_ttl
            except (RedisError, OSError) as exc:
                _logger.debug("Redis TTL unavailable in snapshot: %s", exc)
                _redis_down_until = time.monotonic() + 10.0

        with _lock:
            until = _cooldowns.get(model_name, 0.0)
            failures = _failure_counts.get(model_name, 0)
            last_err = _last_failures.get(model_name)

        mem_ttl = max(0, int(round(until - now_wall))) if until > now_wall else 0
        remaining = max(mem_ttl, redis_ttl) if in_cd else 0
        snapshot[model_name] = {
            "healthy": not in_cd,
            "in_cooldown": in_cd,
            "cooldown_remaining_seconds": remaining,
            "failure_count": failures,
            "last_error": last_err,
        }
    return snapshot


def reset_live_failover_state() -> None:
    """Reset in-memory failover metrics & cooldowns (primarily for tests)."""
    with _lock:
        _cooldowns.clear()
        _last_failures.clear()
        _failure_counts.clear()
