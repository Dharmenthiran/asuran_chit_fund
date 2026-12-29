from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.config import settings
from app.models import AuditLog


def _json_safe(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, Decimal):
        return str(val)
    if isinstance(val, (date, datetime)):
        return val.isoformat()
    if isinstance(val, dict):
        return {str(k): _json_safe(v) for k, v in val.items()}
    if isinstance(val, (list, tuple)):
        return [_json_safe(v) for v in val]
    return val


def record_audit(
    db: Session,
    *,
    actor_user_id: int | None,
    action: str,
    entity_type: str,
    entity_id: str | int,
    before_data: dict[str, Any] | None = None,
    after_data: dict[str, Any] | None = None,
) -> AuditLog | None:
    # Skip writing audit_logs on cloud databases (PostgreSQL / Turso) to conserve storage;
    # mobile devices maintain full audit logs in their local SQLite database.
    if not settings.DATABASE_URL.startswith("sqlite:///"):
        return None
    entry = AuditLog(
        actor_user_id=actor_user_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        before_data=_json_safe(before_data) if before_data is not None else None,
        after_data=_json_safe(after_data) if after_data is not None else None,
    )
    db.add(entry)
    return entry

