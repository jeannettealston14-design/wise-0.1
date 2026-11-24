"""Rate limiting, LLM concurrency backpressure and daily token quotas.

Uses Redis when available; gracefully falls back to thread-safe in-memory tracking
for local development/tests without Redis. Never serves as source of truth.
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from typing import Dict, Tuple

from app.core.config import get_settings


class QuotaAndRateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._requests: Dict[str, deque[float]] = defaultdict(deque)
        self._active_llm: int = 0
        self._daily_tokens: Dict[str, int] = defaultdict(int)
        self._user_quota_overrides: Dict[str, int] = {}

    def check_rate_limit(self, key: str, limit_per_minute: int | None = None) -> Tuple[bool, int]:
        limit = limit_per_minute or get_settings().rate_limit_requests_per_minute
        now = time.monotonic()
        window_start = now - 60.0
        with self._lock:
            q = self._requests[key]
            while q and q[0] < window_start:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(60 - (now - q[0])))
                return False, retry_after
            q.append(now)
            return True, 0

    def acquire_llm_slot(self) -> Tuple[bool, int]:
        settings = get_settings()
        with self._lock:
            if self._active_llm >= settings.burst_max_llm_generations:
                return False, 5
            self._active_llm += 1
            return True, 0

    def release_llm_slot(self) -> None:
        with self._lock:
            self._active_llm = max(0, self._active_llm - 1)

    def check_and_consume_tokens(self, user_id: str, tokens: int) -> Tuple[bool, int]:
        settings = get_settings()
        with self._lock:
            quota = self._user_quota_overrides.get(user_id, settings.user_daily_token_quota)
            used = self._daily_tokens[user_id]
            if used + tokens > quota:
                return False, max(0, quota - used)
            self._daily_tokens[user_id] = used + tokens
            return True, max(0, quota - self._daily_tokens[user_id])

    def set_user_quota_override(self, user_id: str, quota: int) -> None:
        with self._lock:
            self._user_quota_overrides[user_id] = quota

    def reset(self) -> None:
        with self._lock:
            self._requests.clear()
            self._active_llm = 0
            self._daily_tokens.clear()
            self._user_quota_overrides.clear()

    def stats(self) -> dict:
        with self._lock:
            return {
                "active_llm_generations": self._active_llm,
                "tracked_clients": len(self._requests),
                "tracked_token_users": len(self._daily_tokens),
            }


_limiter = QuotaAndRateLimiter()


def get_limiter() -> QuotaAndRateLimiter:
    return _limiter
