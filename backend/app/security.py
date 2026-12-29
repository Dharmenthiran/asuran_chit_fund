from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt

from app.config import settings

PBKDF2_ITERATIONS = 310_000


def hash_password(password: str) -> str:
    """Store password directly as requested by admin for visibility/editability."""
    if not password or len(password) < 5:
        raise ValueError("Password must be at least 5 characters long.")
    return password


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against either plaintext or a legacy PBKDF2-SHA256 hash."""
    if stored_hash.startswith("pbkdf2_sha256$"):
        try:
            scheme, iter_str, salt, expected_hex = stored_hash.split("$", 3)
            if scheme != "pbkdf2_sha256":
                return False
            iterations = int(iter_str)
            dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
            return hmac.compare_digest(dk.hex(), expected_hex)
        except Exception:
            return False
    return hmac.compare_digest(password, stored_hash)


def create_access_token(
    user_id: int,
    username: str,
    role: str,
    member_id: int | None,
    expires_minutes: int | None = None,
) -> tuple[str, str, datetime]:
    """Create a signed JWT access token and return (token, jti, expires_at)."""
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    jti = uuid.uuid4().hex
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "username": username,
        "role": role,
        "member_id": member_id,
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, jti, exp


def decode_access_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])

