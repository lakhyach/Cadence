"""Audit logging helper."""
from __future__ import annotations

import json

from sqlalchemy.orm import Session

from .models import AuditLog


def record(
    db: Session,
    *,
    user_id: int | None,
    action: str,
    resource_type: str,
    resource_id: int | None = None,
    details: dict | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
) -> None:
    db.add(
        AuditLog(
            user_id=user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            details=json.dumps(details) if details else None,
            ip_address=ip_address,
            user_agent=(user_agent or "")[:500] or None,
        )
    )
    db.commit()
