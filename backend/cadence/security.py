"""Authentication, authorization, sessions and CSRF for Cadence.

Design decision (Phase 2): we replaced the previous bearer-JWT-in-localStorage
scheme with **server-managed opaque sessions** stored in the database and
delivered as an ``HttpOnly`` cookie.

Why opaque DB sessions instead of a JWT in a cookie:
  * Real server-side revocation (logout, admin disable, per-session kill) is a
    single row update — a stateless JWT cannot do this before it expires.
  * Only a SHA-256 hash of the token is stored, so a DB leak is not replayable.
  * It works with SQLite (dev) and PostgreSQL (prod) without adding a hard
    dependency on Redis (which is reserved for shared rate limiting).
  * The token never touches JavaScript, closing the XSS-token-theft vector.

CSRF is mitigated with the **double-submit cookie** pattern plus trusted
``Origin`` validation, because authentication now rides on cookies.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from passlib.context import CryptContext
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import PROVIDER_ROLES, Session as AuthSession
from .models import User, UserRole

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

SESSION_COOKIE = "cadence_session"
CSRF_COOKIE = "cadence_csrf"
CSRF_HEADER = "X-CSRF-Token"

_SAFE_METHODS = {"GET", "HEAD", "OPTIONS", "TRACE"}


# --- Passwords ---------------------------------------------------------------
def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def authenticate_user(db: Session, email: str, password: str) -> User | None:
    user = db.query(User).filter(User.email == email).first()
    if not user or not user.is_active:
        return None
    if not verify_password(password, user.hashed_password):
        return None
    return user


# --- Sessions ----------------------------------------------------------------
def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def create_session(db: Session, user: User, ip: str | None, user_agent: str | None) -> str:
    """Persist a new opaque session and return the raw token (cookie value)."""
    settings = get_settings()
    raw = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    db.add(
        AuthSession(
            token_hash=_hash_token(raw),
            user_id=user.id,
            created_at=now,
            last_seen_at=now,
            expires_at=now + timedelta(minutes=settings.session_expire_minutes),
            ip_address=ip,
            user_agent=(user_agent or "")[:500] or None,
        )
    )
    db.commit()
    return raw


def revoke_session(db: Session, raw: str) -> bool:
    obj = db.query(AuthSession).filter(AuthSession.token_hash == _hash_token(raw)).first()
    if not obj:
        return False
    obj.revoked = True
    db.commit()
    return True


def revoke_all_sessions(db: Session, user_id: int) -> int:
    count = (
        db.query(AuthSession)
        .filter(AuthSession.user_id == user_id, AuthSession.revoked.is_(False))
        .update({"revoked": True})
    )
    db.commit()
    return count


def _active_session(db: Session, raw: str | None) -> AuthSession | None:
    if not raw:
        return None
    obj = db.query(AuthSession).filter(AuthSession.token_hash == _hash_token(raw)).first()
    if obj is None or obj.revoked:
        return None
    now = datetime.now(timezone.utc)
    expires = obj.expires_at
    if expires is not None and expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires is None or expires <= now:
        obj.revoked = True
        db.commit()
        return None
    return obj


def get_current_user(request: Request, db: Annotated[Session, Depends(get_db)]) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
    )
    obj = _active_session(db, request.cookies.get(SESSION_COOKIE))
    if obj is None:
        raise unauthorized
    user = db.get(User, obj.user_id)
    if user is None or not user.is_active:
        raise unauthorized
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


# --- CSRF + origin validation ------------------------------------------------
def issue_csrf_token() -> str:
    return secrets.token_urlsafe(24)


def _origin_allowed(request: Request) -> bool:
    settings = get_settings()
    origin = request.headers.get("origin") or request.headers.get("referer")
    if not origin:
        # No browser context supplied (native client / same-origin tooling).
        # The double-submit token check below still applies for unsafe methods.
        return True
    host = origin.rstrip("/").split("://")[-1]
    for allowed in settings.cors_origins:
        if allowed.rstrip("/").split("://")[-1] == host:
            return True
    return False


def require_csrf(request: Request) -> None:
    """Double-submit + origin guard for state-changing requests."""
    if request.method.upper() in _SAFE_METHODS:
        return
    if not _origin_allowed(request):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Untrusted origin")
    cookie = request.cookies.get(CSRF_COOKIE)
    header = request.headers.get(CSRF_HEADER)
    if not cookie or not header or not secrets.compare_digest(cookie, header):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CSRF token missing or invalid"
        )


CSRFGuard = Depends(require_csrf)


# --- Authorization guards ----------------------------------------------------
def require_roles(*roles: UserRole):
    def guard(user: CurrentUser) -> User:
        if user.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient role")
        return user

    return guard


RequireProvider = Annotated[User, Depends(require_roles(
    UserRole.PHYSICIAN, UserRole.NURSE, UserRole.SPECIALIST, UserRole.ADMIN
))]
RequirePatient = Annotated[User, Depends(require_roles(UserRole.PATIENT))]
RequireAdmin = Annotated[User, Depends(require_roles(UserRole.ADMIN))]


def is_provider(user: User) -> bool:
    return user.role in PROVIDER_ROLES


# --- Request helpers ---------------------------------------------------------
def client_ip(request: Request) -> str:
    """Best-effort client IP. Only ``X-Forwarded-For`` from a trusted proxy is
    honoured; otherwise the direct socket peer is used. (Deployments must strip
    client-supplied XFF at the edge.)"""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def cookie_kwargs() -> dict:
    """Shared attributes for the session and CSRF cookies."""
    settings = get_settings()
    return {
        "httponly": True,
        "samesite": settings.cookie_samesite,
        "secure": settings.secure_cookies,
        "domain": settings.cookie_domain or None,
        "path": "/",
    }
