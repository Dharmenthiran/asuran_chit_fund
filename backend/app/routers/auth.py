from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_user, invalidate_auth_jti, token_expiry_from_payload
from app.models import Member, RevokedToken, User
from app.schemas import ChangePasswordRequest, LoginRequest, LoginResponse, UserSummary
from app.security import create_access_token, hash_password, verify_password
from app.services.audit import record_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest, db: Annotated[Session, Depends(get_db)]):
    normalized = body.username.strip().lower()
    candidates = db.scalars(select(User).where(User.username == normalized)).all()
    user = next((u for u in candidates if verify_password(body.password, u.password_hash)), None)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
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

    token, _, _ = create_access_token(
        user_id=user.id,
        username=user.username,
        role=user.role,
        member_id=user.member_id,
    )
    record_audit(
        db,
        actor_user_id=user.id,
        action="USER_LOGIN",
        entity_type="User",
        entity_id=user.id,
        after_data={"username": user.username, "role": user.role},
    )
    db.commit()
    return LoginResponse(
        access_token=token,
        user=UserSummary.model_validate(user),
    )


@router.post("/logout")
def logout(
    auth: Annotated[tuple[User, dict], Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    user, payload = auth
    jti = payload["jti"]
    if db.scalar(select(RevokedToken).where(RevokedToken.jti == jti)) is None:
        db.add(RevokedToken(jti=jti, expires_at=token_expiry_from_payload(payload)))
    record_audit(
        db,
        actor_user_id=user.id,
        action="USER_LOGOUT",
        entity_type="User",
        entity_id=user.id,
    )
    db.commit()
    invalidate_auth_jti(jti)
    return {"message": "Logged out successfully."}


@router.get("/me", response_model=UserSummary)
def me(auth: Annotated[tuple[User, dict], Depends(get_current_user)]):
    user, _ = auth
    return UserSummary.model_validate(user)


@router.post("/change-password")
def change_password(
    body: ChangePasswordRequest,
    auth: Annotated[tuple[User, dict], Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
):
    user, _ = auth
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    user.password_hash = hash_password(body.new_password)
    record_audit(
        db,
        actor_user_id=user.id,
        action="USER_PASSWORD_CHANGED",
        entity_type="User",
        entity_id=user.id,
    )
    db.commit()
    return {"message": "Password updated successfully."}

