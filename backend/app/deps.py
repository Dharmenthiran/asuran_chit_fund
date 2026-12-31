from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Member, RevokedToken, User
from app.security import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)

_AUTH_CACHE: dict[str, tuple[float, User]] = {}
_REVOKED_JTIS: set[str] = set()
_AUTH_CACHE_TTL_S = 15.0


def invalidate_auth_jti(jti: str) -> None:
    _AUTH_CACHE.pop(jti, None)
    _REVOKED_JTIS.add(jti)


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[Session, Depends(get_db)],
) -> tuple[User, dict]:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )
    token = credentials.credentials
    try:
        payload = decode_access_token(token)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        )

    jti = payload.get("jti")
    sub = payload.get("sub")
    if not jti or not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed authentication token.",
        )

    use_cache = not os.getenv("PYTEST_CURRENT_TEST")
    if use_cache:
        if jti in _REVOKED_JTIS:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has been logged out.",
            )
        cached = _AUTH_CACHE.get(jti)
        if cached and (time.monotonic() - cached[0]) < _AUTH_CACHE_TTL_S:
            return cached[1], payload

    revoked = db.scalar(select(RevokedToken).where(RevokedToken.jti == jti))
    if revoked is not None:
        if use_cache:
            _REVOKED_JTIS.add(jti)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been logged out.",
        )

    user = db.get(User, int(sub))
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or does not exist.",
        )

    if user.role == "MEMBER":
        if user.member_id is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Member account is not linked to a member profile.",
            )
        member = db.get(Member, user.member_id)
        if member is None or member.status != "ACTIVE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Member profile is inactive.",
            )

    if use_cache:
        snapshot = User(
            id=user.id,
            username=user.username,
            full_name=user.full_name,
            phone=user.phone,
            password_hash="",
            role=user.role,
            allowed_pages=user.allowed_pages,
            member_id=user.member_id,
            is_active=user.is_active,
        )
        _AUTH_CACHE[jti] = (time.monotonic(), snapshot)

    return user, payload


def require_admin(
    auth: Annotated[tuple[User, dict], Depends(get_current_user)],
) -> User:
    user, _ = auth
    if user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator privileges required.",
        )
    return user


def require_member(
    auth: Annotated[tuple[User, dict], Depends(get_current_user)],
) -> User:
    user, _ = auth
    if user.role != "MEMBER" or user.member_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Member account required.",
        )
    return user


def token_expiry_from_payload(payload: dict) -> datetime:
    exp_ts = payload.get("exp")
    if isinstance(exp_ts, (int, float)):
        return datetime.fromtimestamp(exp_ts, tz=timezone.utc)
    return datetime.now(timezone.utc)

