"""Redis-backed rate-limit reliability tests (Phase 3).

These require a reachable Redis. Point ``CADENCE_TEST_REDIS_URL`` at an isolated
database (defaults to ``redis://localhost:6399/15``); the suite only touches
that DB. If Redis is unavailable every test skips rather than failing.

They prove the properties the mission calls for: shared state across independent
"workers", atomic counters under concurrency, correct expiry reset, per-key
isolation, and the fail-closed policy when the backend errors.
"""
from __future__ import annotations

import os
import threading
import uuid

import pytest

redis = pytest.importorskip("redis")

from backend.cadence import ratelimit  # noqa: E402
from backend.cadence.ratelimit import (  # noqa: E402
    RateLimitExceeded,
    RateLimitUnavailable,
    RedisRateLimiter,
)

URL = os.getenv("CADENCE_TEST_REDIS_URL", "redis://localhost:6399/15")


@pytest.fixture(scope="module")
def rdb():
    try:
        client = redis.Redis.from_url(URL, decode_responses=True, socket_timeout=2)
        client.ping()
    except Exception as exc:  # noqa: BLE001
        pytest.skip(f"Redis not reachable at {URL}: {exc}")
    yield client
    client.flushdb()  # test DB only
    client.close()


def _limiter(client):
    return RedisRateLimiter(client)


def test_limit_is_shared_across_two_workers(rdb):
    # Two independent limiter instances — the only state they share is Redis.
    worker_a = _limiter(rdb)
    worker_b = _limiter(rdb)
    key = f"rl:auth:shared-{uuid.uuid4().hex}"
    limit = 5

    allowed = 0
    for i in range(10):
        ok, _ = (worker_a if i % 2 == 0 else worker_b).consume(key, limit, 60)
        allowed += int(ok)

    assert allowed == limit


def test_concurrent_requests_cannot_race_past_limit(rdb):
    worker = _limiter(rdb)
    key = f"rl:auth:race-{uuid.uuid4().hex}"
    limit = 10
    hits = 60
    counter = {"allowed": 0}
    lock = threading.Lock()

    def _fire():
        ok, _ = worker.consume(key, limit, 60)
        if ok:
            with lock:
                counter["allowed"] += 1

    threads = [threading.Thread(target=_fire) for _ in range(hits)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert counter["allowed"] == limit


def test_expired_counter_resets(rdb):
    worker = _limiter(rdb)
    key = f"rl:auth:expiry-{uuid.uuid4().hex}"
    for _ in range(3):
        worker.consume(key, 3, 1)  # 1-second window
    blocked, _ = worker.consume(key, 3, 1)
    assert blocked is False
    import time

    time.sleep(1.3)
    allowed_again, _ = worker.consume(key, 3, 1)
    assert allowed_again is True


def test_different_keys_are_isolated(rdb):
    worker = _limiter(rdb)
    k1 = f"rl:auth:k1-{uuid.uuid4().hex}"
    k2 = f"rl:auth:k2-{uuid.uuid4().hex}"
    worker.consume(k1, 1, 60)
    assert worker.consume(k1, 1, 60)[0] is False
    assert worker.consume(k2, 1, 60)[0] is True  # k2 unaffected


def test_enforce_raises_429_on_breach(rdb):
    from backend.cadence.config import get_settings

    # Use the real redis-backed limiter through the enforce() wrapper.
    limiter = _limiter(rdb)
    original = ratelimit._ensure_limiter
    ratelimit._ensure_limiter = lambda: (limiter, True)
    try:
        key = f"rl:auth:enforce-{uuid.uuid4().hex}"
        settings = get_settings()
        window = settings.rate_limit_window_seconds
        for _ in range(3):
            ratelimit.enforce(key, 3, window)
        with pytest.raises(RateLimitExceeded) as exc:
            ratelimit.enforce(key, 3, window)
        assert exc.value.status_code == 429
        assert "Retry-After" in exc.value.headers
    finally:
        ratelimit._ensure_limiter = original


def test_fail_closed_when_redis_errors():
    from backend.cadence.config import get_settings

    class BrokenLimiter:
        backend = "redis"

        def consume(self, *a, **k):
            raise ConnectionError("redis down")

    original = ratelimit._ensure_limiter
    ratelimit._ensure_limiter = lambda: (BrokenLimiter(), True)
    try:
        settings = get_settings()
        assert settings.rate_limit_fail_closed is True  # default policy
        with pytest.raises(RateLimitUnavailable) as exc:
            ratelimit.enforce("rl:auth:broken", 5, 60)
        assert exc.value.status_code == 503
    finally:
        ratelimit._ensure_limiter = original
