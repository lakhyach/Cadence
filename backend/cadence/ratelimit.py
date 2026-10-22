"""Shared, atomic rate limiting for the Cadence API.

Two backends are provided behind a single interface:

* ``RedisRateLimiter`` — used when ``REDIS_URL`` is configured. Counters live in
  Redis so the limit is enforced **across all workers and app instances**. The
  increment + expiry happen inside one Lua script so concurrent requests cannot
  race past the limit.
* ``InMemoryRateLimiter`` — a sliding-window fallback for zero-infrastructure
  local development. It is per-process only; the README documents that it is not
  a substitute for Redis in multi-worker deployments.

Failure policy (only relevant to the Redis backend): if Redis errors, the
configured ``RATE_LIMIT_FAIL_CLOSED`` decides whether the request is rejected
(``503`` — the safe default for abuse protection) or allowed (fail-open). This
is deliberate and logged, never silent.
"""
from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, status

from .config import get_settings

logger = logging.getLogger("cadence.ratelimit")


class RateLimitExceeded(HTTPException):
    def __init__(self, retry_after: int) -> None:
        super().__init__(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests. Please slow down.",
            headers={"Retry-After": str(max(1, retry_after))},
        )


class RateLimitUnavailable(HTTPException):
    def __init__(self) -> None:
        super().__init__(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Rate limiting service unavailable.",
        )


class BaseRateLimiter:
    backend = "memory"

    def consume(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        """Return ``(allowed, retry_after_seconds)`` for one hit on ``key``."""
        raise NotImplementedError


class InMemoryRateLimiter(BaseRateLimiter):
    backend = "memory"

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def consume(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            bucket = self._hits[key]
            while bucket and now - bucket[0] > window_seconds:
                bucket.popleft()
            if len(bucket) >= limit:
                retry = int(window_seconds - (now - bucket[0])) + 1
                return False, max(1, retry)
            bucket.append(now)
            return True, 0


class RedisRateLimiter(BaseRateLimiter):
    backend = "redis"

    _LUA = """
    local key = KEYS[1]
    local limit = tonumber(ARGV[1])
    local window_ms = tonumber(ARGV[2])
    local current = redis.call('INCR', key)
    if current == 1 then
      redis.call('PEXPIRE', key, window_ms)
    end
    local ttl = redis.call('PTTL', key)
    if current > limit then
      return {0, ttl}
    end
    return {1, ttl}
    """

    def __init__(self, redis_client) -> None:
        self._redis = redis_client
        self._script = redis_client.register_script(self._LUA)

    def consume(self, key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
        allowed, ttl_ms = self._script(keys=[key], args=[limit, window_seconds * 1000])
        if int(allowed) == 1:
            return True, 0
        retry = (int(ttl_ms) + 999) // 1000 if int(ttl_ms) > 0 else window_seconds
        return False, max(1, retry)


_limiter: BaseRateLimiter | None = None
_redis_selected = False
_limiter_lock = threading.Lock()


def _build_limiter() -> tuple[BaseRateLimiter, bool]:
    """Return ``(limiter, redis_selected)``. ``redis_selected`` is True when a
    Redis backend was configured (so a runtime Redis error should fail closed)."""
    settings = get_settings()
    if settings.redis_url:
        try:
            import redis  # local import: only required when REDIS_URL is set

            client = redis.Redis.from_url(
                settings.redis_url, decode_responses=True, socket_timeout=2, socket_connect_timeout=2
            )
            client.ping()
            return RedisRateLimiter(client), True
        except Exception as exc:  # noqa: BLE001
            logger.error("Redis unavailable at startup (%s); using in-memory limiter", exc)
            return InMemoryRateLimiter(), True
    return InMemoryRateLimiter(), False


def _ensure_limiter() -> tuple[BaseRateLimiter, bool]:
    global _limiter, _redis_selected
    if _limiter is None:
        with _limiter_lock:
            if _limiter is None:
                _limiter, _redis_selected = _build_limiter()
    return _limiter, _redis_selected


def reset_limiter() -> None:
    """Drop the cached limiter (used by tests after changing env)."""
    global _limiter, _redis_selected
    with _limiter_lock:
        _limiter, _redis_selected = _build_limiter()


def backend_name() -> str:
    limiter, redis_selected = _ensure_limiter()
    return limiter.backend if limiter.backend == "redis" else ("redis" if redis_selected else "memory")


def enforce(key: str, limit: int, window_seconds: int | None = None) -> None:
    """Enforce a limit; raise HTTPException on breach or on Redis failure."""
    settings = get_settings()
    window = window_seconds or settings.rate_limit_window_seconds
    limiter, redis_selected = _ensure_limiter()
    try:
        allowed, retry_after = limiter.consume(key, limit, window)
    except Exception as exc:  # noqa: BLE001 — redis runtime failure
        logger.error("Rate limiter backend error: %s", exc)
        if redis_selected and settings.rate_limit_fail_closed:
            raise RateLimitUnavailable() from exc
        return  # fail open only when explicitly configured / non-redis
    if not allowed:
        raise RateLimitExceeded(retry_after)
