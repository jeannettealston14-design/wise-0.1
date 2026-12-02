"""Lot B2 tests for hardened Gemini Live multi-model failover & Redis TTL cooldowns."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))


class _MockRedis:
    def __init__(self) -> None:
        self.kv: Dict[str, tuple[str, int]] = {}

    def get(self, key: str) -> str | None:
        entry = self.kv.get(key)
        return entry[0] if entry else None

    def set(self, key: str, value: str, ex: int = 120) -> None:
        self.kv[key] = (value, int(ex))

    def ttl(self, key: str) -> int:
        entry = self.kv.get(key)
        return entry[1] if entry else -2

    def delete(self, key: str) -> None:
        self.kv.pop(key, None)


def test_live_failover_1011_multihop_and_normal_close_ignored(monkeypatch):
    from app.live_voice import failover

    failover.reset_live_failover_state()
    monkeypatch.setattr(failover, "_has_genai_sdk", lambda: True)
    monkeypatch.setattr(
        failover,
        "get_settings",
        lambda: type(
            "_S",
            (),
            {
                "app_env": "development",
                "enable_p2_live_voice": True,
                "gemini_api_key": "fake-key-for-unit-test",
                "gemini_live_model": "gemini-3.8-live",
                "redis_url": "",
            },
        )(),
    )

    try:
        assert failover.classify_live_close_code(1000) == "normal"
        assert failover.classify_live_close_code(1011) == "quota"
        assert failover.classify_live_close_code(503) == "transient"

        # 1000 / 1001 never trigger cooldown
        assert failover.record_live_failure("gemini-3.8-live", 1000) is False
        assert failover.select_live_model() == "gemini-3.8-live"

        # 1011 multi-hop failover: 3.8-live -> 3.1-flash-live -> 2.5-native-audio
        second = failover.next_fallback_model("gemini-3.8-live", 1011)
        assert second == "gemini-3.1-flash-live-preview"

        third = failover.next_fallback_model(second, "quota_exceeded")
        assert third == "gemini-2.5-flash-native-audio-latest"

        snap = failover.get_live_model_health_snapshot()
        assert snap["gemini-3.8-live"]["in_cooldown"] is True
        assert snap["gemini-2.5-flash-native-audio-latest"]["healthy"] is True
    finally:
        failover.reset_live_failover_state()


def test_live_failover_exponential_cooldown_cap_and_redis_ttl(monkeypatch):
    from app.live_voice import failover

    failover.reset_live_failover_state()
    mock_redis = _MockRedis()
    monkeypatch.setattr(failover, "_has_genai_sdk", lambda: True)
    monkeypatch.setattr(
        failover,
        "get_settings",
        lambda: type(
            "_S",
            (),
            {
                "app_env": "production",
                "enable_p2_live_voice": True,
                "gemini_api_key": "fake-key-for-unit-test",
                "gemini_live_model": "gemini-3.8-live",
                "redis_url": "redis://localhost:6379/0",
            },
        )(),
    )

    try:
        for _ in range(6):
            assert failover.record_live_failure(
                "gemini-3.8-live",
                1011,
                redis_client=mock_redis,
                cooldown_seconds=120,
            ) is True

        snap: Dict[str, Any] = failover.get_live_model_health_snapshot(redis_client=mock_redis)
        rem = snap["gemini-3.8-live"]["cooldown_remaining_seconds"]
        assert 120 <= rem <= failover.MAX_COOLDOWN_SECONDS
        assert mock_redis.ttl("live:cooldown:gemini-3.8-live") == failover.MAX_COOLDOWN_SECONDS

        failover.record_live_success("gemini-3.8-live", redis_client=mock_redis)
        snap_after = failover.get_live_model_health_snapshot(redis_client=mock_redis)
        assert snap_after["gemini-3.8-live"]["healthy"] is True
        assert snap_after["gemini-3.8-live"]["failure_count"] == 0
    finally:
        failover.reset_live_failover_state()


def test_live_failover_prod_fail_closed_without_key(monkeypatch):
    from app.live_voice import failover

    failover.reset_live_failover_state()
    monkeypatch.setattr(
        failover,
        "get_settings",
        lambda: type(
            "_S",
            (),
            {
                "app_env": "production",
                "enable_p2_live_voice": False,
                "gemini_api_key": "",
                "gemini_live_model": "gemini-3.8-live",
                "redis_url": "",
            },
        )(),
    )
    with pytest.raises(RuntimeError):
        failover.select_live_model_with_mode(allow_mock_fallback=False)
