"""Rate limiting, atomic Redis Lua LLM concurrency leases, and UTC daily token quotas.

Uses Redis Lua scripts when available; gracefully falls back to thread-safe in-memory
tracking for local development/tests without Redis. Never serves as source of truth.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from app.core.config import get_settings

try:
    import redis
    from redis.exceptions import RedisError

    _HAS_REDIS = True
except ImportError:  # pragma: no cover - stdlib fallback
    redis = None  # type: ignore[assignment]
    RedisError = OSError  # type: ignore[assignment,misc]
    _HAS_REDIS = False

_logger = logging.getLogger("apm.rate_limit")
_DAILY_QUOTA_TTL_SECONDS = 90_000
_LLM_SLOT_LEASE_SECONDS = 120

_LUA_RATE_LIMIT = """
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
    ttl = tonumber(ARGV[2])
end
if current > tonumber(ARGV[1]) then
    return {0, ttl}
end
return {1, 0}
"""

_LUA_ACQUIRE_SLOT = """
local now = tonumber(ARGV[1])
local max_slots = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
local count = redis.call('ZCARD', KEYS[1])
if count >= max_slots then
    return 0
end
redis.call('ZADD', KEYS[1], now + ttl, member)
redis.call('EXPIRE', KEYS[1], ttl + 30)
return 1
"""

_LUA_CONSUME_TOKENS = """
local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
local add = tonumber(ARGV[1])
local quota = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
if cur + add > quota then
    return {0, math.max(0, quota - cur)}
end
local updated = redis.call('INCRBY', KEYS[1], add)
if redis.call('TTL', KEYS[1]) < 0 then
    redis.call('EXPIRE', KEYS[1], ttl)
end
return {1, math.max(0, quota - updated)}
"""


def _utc_day_str() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


class QuotaAndRateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._requests: Dict[str, deque[float]] = defaultdict(deque)
        self._active_llm: int = 0
        self._daily_tokens: Dict[str, int] = defaultdict(int)
        self._user_quota_overrides: Dict[str, int] = {}
        self._redis_client: Optional[Any] = None
        self._redis_url_cached: str = ""
        self._redis_down_until: float = 0.0
        self._thread_local = threading.local()

    def _get_redis(self) -> Optional[Any]:
        if not _HAS_REDIS:
            return None
        now = time.monotonic()
        if now < self._redis_down_until:
            return None
        url = get_settings().redis_url
        if not url:
            return None
        with self._lock:
            if self._redis_client is None or self._redis_url_cached != url:
                self._redis_client = redis.Redis.from_url(
                    url,
                    decode_responses=True,
                    socket_connect_timeout=0.5,
                    socket_timeout=0.5,
                )
                self._redis_url_cached = url
            return self._redis_client

    def _mark_redis_down(self, exc: Exception) -> None:
        _logger.debug("Redis unavailable, using in-memory rate-limit fallback: %s", exc)
        self._redis_down_until = time.monotonic() + 10.0

    def _lease_stack(self) -> list[str]:
        stack = getattr(self._thread_local, "leases", None)
        if stack is None:
            stack = []
            self._thread_local.leases = stack
        return stack

    def check_rate_limit(self, key: str, limit_per_minute: int | None = None) -> Tuple[bool, int]:
        limit = limit_per_minute or get_settings().rate_limit_requests_per_minute
        r = self._get_redis()
        if r is not None:
            try:
                bucket = int(time.time() // 60)
                rkey = f"rl:{key}:{bucket}"
                res = r.eval(_LUA_RATE_LIMIT, 1, rkey, limit, 60)
                allowed = int(res[0]) == 1
                retry_after = int(res[1])
                return (True, 0) if allowed else (False, max(1, retry_after))
            except (RedisError, OSError) as exc:
                self._mark_redis_down(exc)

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
        r = self._get_redis()
        if r is not None:
            try:
                skey = "llm:active_slots:zset"
                lease_id = str(uuid.uuid4())
                now_wall = int(time.time())
                acquired = int(
                    r.eval(
                        _LUA_ACQUIRE_SLOT,
                        1,
                        skey,
                        now_wall,
                        settings.burst_max_llm_generations,
                        _LLM_SLOT_LEASE_SECONDS,
                        lease_id,
                    )
                )
                if acquired != 1:
                    return False, 5
                self._lease_stack().append(lease_id)
                return True, 0
            except (RedisError, OSError) as exc:
                self._mark_redis_down(exc)

        with self._lock:
            if self._active_llm >= settings.burst_max_llm_generations:
                return False, 5
            self._active_llm += 1
            return True, 0

    def release_llm_slot(self) -> None:
        r = self._get_redis()
        if r is not None:
            stack = self._lease_stack()
            if stack:
                lease_id = stack.pop()
                try:
                    r.zrem("llm:active_slots:zset", lease_id)
                    return
                except (RedisError, OSError) as exc:
                    self._mark_redis_down(exc)

        with self._lock:
            self._active_llm = max(0, self._active_llm - 1)

    def check_and_consume_tokens(self, user_id: str, tokens: int) -> Tuple[bool, int]:
        settings = get_settings()
        day = _utc_day_str()
        with self._lock:
            quota = self._user_quota_overrides.get(user_id, settings.user_daily_token_quota)

        r = self._get_redis()
        if r is not None:
            try:
                qkey = f"quota:{user_id}:{day}"
                res = r.eval(_LUA_CONSUME_TOKENS, 1, qkey, tokens, quota, _DAILY_QUOTA_TTL_SECONDS)
                return (int(res[0]) == 1), max(0, int(res[1]))
            except (RedisError, OSError) as exc:
                self._mark_redis_down(exc)

        mem_key = f"{user_id}:{day}"
        with self._lock:
            used = self._daily_tokens[mem_key]
            if used + tokens > quota:
                return False, max(0, quota - used)
            self._daily_tokens[mem_key] = used + tokens
            return True, max(0, quota - self._daily_tokens[mem_key])

    def record_additional_tokens(self, user_id: str, delta: int) -> int:
        """Reconcile actual LLM tokens consumed after generation completes."""
        day = _utc_day_str()
        r = self._get_redis()
        if r is not None:
            try:
                qkey = f"quota:{user_id}:{day}"
                if delta == 0:
                    return int(r.get(qkey) or 0)
                new_total = int(r.incrby(qkey, delta))
                if new_total < 0:
                    r.set(qkey, 0, ex=_DAILY_QUOTA_TTL_SECONDS)
                    return 0
                if int(r.ttl(qkey)) < 0:
                    r.expire(qkey, _DAILY_QUOTA_TTL_SECONDS)
                return new_total
            except (RedisError, OSError) as exc:
                self._mark_redis_down(exc)

        mem_key = f"{user_id}:{day}"
        with self._lock:
            new_total = max(0, self._daily_tokens[mem_key] + delta)
            self._daily_tokens[mem_key] = new_total
            return new_total

    def set_user_quota_override(self, user_id: str, quota: int) -> None:
        with self._lock:
            self._user_quota_overrides[user_id] = quota

    def reset(self) -> None:
        with self._lock:
            self._requests.clear()
            self._active_llm = 0
            self._daily_tokens.clear()
            self._user_quota_overrides.clear()
            self._redis_down_until = 0.0
            self._thread_local = threading.local()

    def stats(self) -> dict:
        with self._lock:
            return {
                "active_llm_generations": self._active_llm,
                "tracked_clients": len(self._requests),
                "tracked_token_users": len(self._daily_tokens),
                "redis_configured": bool(get_settings().redis_url),
            }


_limiter = QuotaAndRateLimiter()


def get_limiter() -> QuotaAndRateLimiter:
    return _limiter
