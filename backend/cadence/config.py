"""Central configuration for the Cadence consolidated API.

All secrets and deployment-specific values are read from the environment.
Development-safe defaults are provided, but production startup refuses
insecure defaults (see ``validate``).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache

# Local development convenience: a .env at the repository root is loaded into
# the environment before settings are read (no-op in containers, where the
# orchestrator injects real environment variables).
try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:  # pragma: no cover - dotenv is an optional nicety
    pass


def _split(value: str | None) -> list[str]:
    return [item.strip() for item in value.split(",")] if value else []


@dataclass(frozen=True)
class Settings:
    env: str = field(default_factory=lambda: os.getenv("CADENCE_ENV", "development"))

    # Database. Default to a local SQLite file so the app is runnable with zero
    # infrastructure; production sets DATABASE_URL to a PostgreSQL connection.
    database_url: str = field(
        default_factory=lambda: os.getenv(
            "DATABASE_URL", "sqlite:///./cadence_dev.db"
        )
    )

    # Auth / security.
    # Sessions are opaque, server-managed DB tokens (see security.py); there is
    # no signing secret and no JWT. Session lifetime is set below.
    cors_origins: list[str] = field(
        default_factory=lambda: _split(os.getenv("CORS_ORIGINS", "http://localhost:3000"))
    )

    # Server-side session cookies (HttpOnly) + CSRF double-submit cookie.
    # Defaults are safe for local http dev; production turns on Secure via env
    # or automatically because it runs with CADENCE_ENV=production.
    cookie_secure: bool = field(
        default_factory=lambda: os.getenv("COOKIE_SECURE", "").lower() == "true"
    )
    cookie_samesite: str = field(
        default_factory=lambda: os.getenv("COOKIE_SAMESITE", "lax").lower()
    )
    cookie_domain: str = field(default_factory=lambda: os.getenv("COOKIE_DOMAIN", ""))
    session_expire_minutes: int = field(
        default_factory=lambda: int(os.getenv("SESSION_EXPIRE_MINUTES", "720"))
    )
    # Self-service registration of staff roles (physician/nurse/specialist/
    # admin). Only consulted when CADENCE_ENV=production: staff self-signup is
    # refused there unless this is explicitly set to true, so a production
    # deployment is fail-safe by default. Development keeps it open so the
    # demo remains explorable across all roles.
    allow_staff_self_registration: bool = field(
        default_factory=lambda: os.getenv("ALLOW_STAFF_SELF_REGISTRATION", "false").lower() == "true"
    )

    # File storage for medical images
    storage_dir: str = field(default_factory=lambda: os.getenv("STORAGE_DIR", "./storage"))
    max_upload_bytes: int = field(
        default_factory=lambda: int(os.getenv("MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
    )
    allowed_image_types: tuple[str, ...] = (
        "image/jpeg", "image/png", "image/webp",
    )

    # Optional MedGemma / external clinical AI integration boundary.
    # When unset, the AI provider reports "unavailable" and never fabricates a
    # diagnosis. See ai_provider.py.
    medgemma_enabled: bool = field(
        default_factory=lambda: os.getenv("MEDGEMMA_ENABLED", "false").lower() == "true"
    )
    medgemma_endpoint: str = field(default_factory=lambda: os.getenv("MEDGEMMA_ENDPOINT", ""))
    medgemma_api_token: str = field(default_factory=lambda: os.getenv("MEDGEMMA_API_TOKEN", ""))
    medgemma_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("MEDGEMMA_TIMEOUT_SECONDS", "20"))
    )

    # Rate limiting. Redis-backed when REDIS_URL is set (shared across workers);
    # otherwise an in-process limiter is used for frictionless local dev.
    redis_url: str = field(default_factory=lambda: os.getenv("REDIS_URL", ""))
    rate_limit_window_seconds: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))
    )
    rate_limit_auth: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_AUTH", "10"))
    )
    rate_limit_upload: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_UPLOAD", "20"))
    )
    rate_limit_default: int = field(
        default_factory=lambda: int(os.getenv("RATE_LIMIT_DEFAULT", "120"))
    )
    # Backward-compatible alias used by older configs / tests.
    login_rate_limit: int = field(
        default_factory=lambda: int(os.getenv("LOGIN_RATE_LIMIT", "0"))
    )

    # When a Redis-backed limiter is selected but Redis errors out, reject the
    # request (fail closed) rather than silently allowing unlimited traffic.
    rate_limit_fail_closed: bool = field(
        default_factory=lambda: os.getenv("RATE_LIMIT_FAIL_CLOSED", "true").lower() == "true"
    )

    @property
    def is_production(self) -> bool:
        return self.env.lower() in {"production", "prod"}

    @property
    def secure_cookies(self) -> bool:
        # Secure cookies are mandatory in production; opt-in elsewhere.
        return self.is_production or self.cookie_secure

    def auth_rate_limit(self) -> int:
        # LOGIN_RATE_LIMIT (if > 0) overrides RATE_LIMIT_AUTH for compatibility.
        if self.login_rate_limit > 0:
            return self.login_rate_limit
        return self.rate_limit_auth

    def validate(self) -> None:
        """Fail fast on insecure configuration in production."""
        if self.is_production:
            if self.database_url.startswith("sqlite"):
                raise RuntimeError("Production must use a PostgreSQL DATABASE_URL.")
            if not self.cors_origins or self.cors_origins == ["*"]:
                raise RuntimeError("Production must set explicit CORS_ORIGINS.")
            if "*" in self.cors_origins:
                raise RuntimeError("CORS_ORIGINS cannot include '*' when credentials are enabled.")
            if not self.redis_url:
                raise RuntimeError(
                    "Production must set REDIS_URL so rate limiting is shared across workers."
                )
            if self.cookie_samesite not in {"lax", "none", "strict"}:
                raise RuntimeError("COOKIE_SAMESITE must be lax, strict, or none.")
            if self.cookie_samesite == "none" and not self.secure_cookies:
                raise RuntimeError("COOKIE_SAMESITE=none requires Secure cookies.")


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.validate()
    return settings
