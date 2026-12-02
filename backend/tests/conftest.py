"""Pytest fixtures: isolated SQLite DB per session + cookie-auth helpers.

The API now authenticates with HttpOnly session cookies + a double-submit CSRF
token, so the fixtures manage that handshake instead of bearer tokens.
"""
from __future__ import annotations

import os
import tempfile

import pytest

# Configure the app BEFORE importing it so the engine binds to a temp DB.
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
os.environ["CADENCE_ENV"] = "development"
os.environ["CORS_ORIGINS"] = "http://localhost:3000"
os.environ["STORAGE_DIR"] = tempfile.mkdtemp()
os.environ["CLINICAL_AI_ENABLED"] = "false"
os.environ["COOKIE_SECURE"] = "false"
# Headroom so the rate limiter never throttles the test suite. Rate-limit
# behaviour itself is exercised in dedicated tests that set tight limits.
os.environ["RATE_LIMIT_AUTH"] = "100000"
os.environ["RATE_LIMIT_UPLOAD"] = "100000"
os.environ["RATE_LIMIT_DEFAULT"] = "100000"

from fastapi.testclient import TestClient  # noqa: E402

from backend.cadence.database import init_db  # noqa: E402
from backend.cadence.main import app  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _setup_db():
    init_db()
    yield


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


class AuthedClient:
    """Wraps a TestClient with an authenticated session + CSRF token."""

    def __init__(self, client, session: str, csrf: str):
        self.client = client
        self.session = session
        self.csrf = csrf

    def _cookies(self, extra=None):
        cookies = {"cadence_session": self.session, "cadence_csrf": self.csrf}
        if extra:
            cookies.update(extra)
        return cookies

    def get(self, url, **kw):
        kw["cookies"] = self._cookies(kw.get("cookies"))
        return self.client.get(url, **kw)

    def _mutate(self, verb, url, **kw):
        kw["cookies"] = self._cookies(kw.get("cookies"))
        headers = dict(kw.get("headers") or {})
        headers.setdefault("X-CSRF-Token", self.csrf)
        kw["headers"] = headers
        return getattr(self.client, verb)(url, **kw)

    def post(self, url, **kw):
        return self._mutate("post", url, **kw)

    def put(self, url, **kw):
        return self._mutate("put", url, **kw)

    def patch(self, url, **kw):
        return self._mutate("patch", url, **kw)

    def delete(self, url, **kw):
        kw["cookies"] = self._cookies(kw.get("cookies"))
        headers = dict(kw.get("headers") or {})
        headers.setdefault("X-CSRF-Token", self.csrf)
        kw["headers"] = headers
        return self.client.request("DELETE", url, **kw)


def get_csrf(client) -> str:
    return client.get("/auth/csrf").json()["csrf_token"]


def register(client, **fields):
    csrf = get_csrf(client)
    res = client.post("/auth/register", json=fields, headers={"X-CSRF-Token": csrf})
    client.cookies.clear()
    return res


def login(client, email: str, password: str) -> AuthedClient:
    csrf = get_csrf(client)
    res = client.post(
        "/auth/login",
        data={"username": email, "password": password},
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 200, res.text
    session = client.cookies.get("cadence_session")
    new_csrf = res.json()["csrf_token"]
    client.cookies.clear()
    return AuthedClient(client, session, new_csrf)


@pytest.fixture()
def patient(client) -> AuthedClient:
    register(
        client, email="p@example.com", password="password123", full_name="Pat One", role="patient"
    )
    return login(client, "p@example.com", "password123")


@pytest.fixture()
def clinician(client) -> AuthedClient:
    register(
        client, email="d@example.com", password="password123", full_name="Dr Two", role="physician"
    )
    return login(client, "d@example.com", "password123")


@pytest.fixture()
def admin(client) -> AuthedClient:
    register(
        client, email="root@example.com", password="password123", full_name="Root", role="admin"
    )
    return login(client, "root@example.com", "password123")
