from __future__ import annotations

from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import require_admin
from app.models import ChitFund, FundMember, Member, Payment, User
from app.schemas import (
    AssignedFundBrief,
    CreateUserRequest,
    MemberCreate,
    MemberOut,
    MemberUpdate,
    PaymentOut,
    ResetPasswordRequest,
    UserSummary,
)
from app.security import hash_password
from app.services.audit import record_audit

router = APIRouter(prefix="/admin", tags=["Admin - Members & Users"])


def _member_to_out(m: Member) -> MemberOut:
    active_funds = [
        AssignedFundBrief(
            fund_id=fm.fund.id,
            fund_code=fm.fund.fund_code,
            fund_name=fm.fund.name,
        )
        for fm in m.fund_assignments
        if fm.status == "ACTIVE" and fm.fund is not None
    ]
    return MemberOut(
        id=m.id,
        member_code=m.member_code,
        full_name=m.full_name,
        phone=m.phone,
        email=m.email,
        address=m.address,
        status=m.status,
        created_at=m.created_at,
        updated_at=m.updated_at,
        username=m.user.username if m.user else None,
        password=(
            None
            if (m.user is None or m.user.password_hash.startswith("pbkdf2_sha256$"))
            else m.user.password_hash
        ),
        has_login=m.user is not None,
        assigned_funds=active_funds,
    )


def _sync_member_funds(db: Session, member_id: int, target_fund_ids: list[int]) -> None:
    unique_ids = list(dict.fromkeys(target_fund_ids))
    existing_rows = {
        fm.fund_id: fm
        for fm in db.scalars(select(FundMember).where(FundMember.member_id == member_id)).all()
    }
    target_set = set(unique_ids)

    # Soft-remove funds no longer selected
    for fid, fm in existing_rows.items():
        if fid not in target_set and fm.status == "ACTIVE":
            fm.status = "REMOVED"

    # Activate or create newly selected funds
    for fid in unique_ids:
        fund = db.get(ChitFund, fid)
        if fund is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Chit fund #{fid} not found.")
        existing = existing_rows.get(fid)
        if existing is not None and existing.status == "ACTIVE":
            continue
        active_count = db.scalar(
            select(func.count(FundMember.id)).where(
                FundMember.fund_id == fid, FundMember.status == "ACTIVE"
            )
        ) or 0
        if active_count >= fund.member_limit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Fund '{fund.fund_code}' member limit ({fund.member_limit}) reached.",
            )
        if existing is not None:
            existing.status = "ACTIVE"
        else:
            db.add(FundMember(fund_id=fid, member_id=member_id, status="ACTIVE"))


@router.get("/members", response_model=list[MemberOut])
def list_members(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
):
    stmt = (
        select(Member)
        .options(
            selectinload(Member.user),
            selectinload(Member.fund_assignments).selectinload(FundMember.fund),
        )
        .order_by(Member.created_at.desc())
    )
    if status_filter:
        stmt = stmt.where(Member.status == status_filter)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            (Member.full_name.ilike(pattern))
            | (Member.phone.ilike(pattern))
            | (Member.member_code.ilike(pattern))
        )
    members = db.scalars(stmt).all()
    return [_member_to_out(m) for m in members]


@router.post("/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
def create_member(
    body: MemberCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    code = body.member_code.strip().upper()
    if db.scalar(select(Member).where(Member.member_code == code)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Member code '{code}' already exists.",
        )
    phone_clean = body.phone.strip()
    if db.scalar(select(Member).where(Member.phone == phone_clean)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A member with phone '{phone_clean}' already exists.",
        )

    if (body.username and not body.password) or (body.password and not body.username):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Both username and password are required to create a member login.",
        )
    normalized_username = body.username.strip().lower() if body.username else None
    if normalized_username and db.scalar(select(User).where(User.username == normalized_username)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Username '{normalized_username}' is already taken.",
        )

    member = Member(
        member_code=code,
        full_name=body.full_name.strip(),
        phone=body.phone.strip(),
        email=body.email.strip() if body.email else None,
        address=body.address.strip() if body.address else None,
        status=body.status,
    )
    db.add(member)
    db.flush()
    if body.fund_ids:
        _sync_member_funds(db, member.id, body.fund_ids)
    if normalized_username and body.password:
        db.add(
            User(
                username=normalized_username,
                password_hash=hash_password(body.password),
                role="MEMBER",
                member_id=member.id,
                is_active=True,
            )
        )
    record_audit(
        db,
        actor_user_id=admin.id,
        action="MEMBER_CREATED",
        entity_type="Member",
        entity_id=member.id,
        after_data={
            "member_code": member.member_code,
            "full_name": member.full_name,
            "fund_ids": body.fund_ids,
            "username": normalized_username,
        },
    )
    db.commit()
    db.refresh(member)
    return _member_to_out(member)


@router.get("/members/{member_id}")
def get_member_details(
    member_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")

    assignments = db.scalars(
        select(FundMember).where(FundMember.member_id == member_id)
    ).all()
    payments = db.scalars(
        select(Payment)
        .where(Payment.member_id == member_id)
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    ).all()

    return {
        "member": _member_to_out(member).model_dump(),
        "funds": [
            {
                "fund_id": fm.fund.id,
                "fund_code": fm.fund.fund_code,
                "fund_name": fm.fund.name,
                "assignment_status": fm.status,
                "joined_at": fm.joined_at.isoformat(),
            }
            for fm in assignments
        ],
        "payments": [
            PaymentOut(
                id=p.id,
                receipt_number=p.receipt_number,
                fund_id=p.fund_id,
                fund_name=p.fund.name if p.fund else None,
                member_id=p.member_id,
                member_name=member.full_name,
                installment_id=p.installment_id,
                month_number=p.installment.month_number if p.installment else None,
                payment_date=p.payment_date,
                amount=p.amount,
                payment_method=p.payment_method,
                reference_number=p.reference_number,
                status=p.status,
                reversal_reason=p.reversal_reason,
                reversed_by=p.reversed_by,
                reversed_at=p.reversed_at,
                import_batch_id=p.import_batch_id,
                notes=p.notes,
                created_by=p.created_by,
                created_at=p.created_at,
            ).model_dump()
            for p in payments
        ],
    }


@router.patch("/members/{member_id}", response_model=MemberOut)
def update_member(
    member_id: int,
    body: MemberUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")

    before = {
        "full_name": member.full_name,
        "phone": member.phone,
        "status": member.status,
    }
    if body.phone is not None:
        phone_clean = body.phone.strip()
        dup_phone = db.scalar(
            select(Member).where(Member.phone == phone_clean, Member.id != member_id)
        )
        if dup_phone is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"A member with phone '{phone_clean}' already exists.",
            )
    for field in ("full_name", "phone", "email", "address", "status"):
        val = getattr(body, field)
        if val is not None:
            setattr(member, field, val.strip() if isinstance(val, str) else val)

    if body.fund_ids is not None:
        _sync_member_funds(db, member.id, body.fund_ids)

    normalized_username = body.username.strip().lower() if body.username else None
    if member.user is not None:
        if normalized_username and normalized_username != member.user.username:
            if db.scalar(select(User).where(User.username == normalized_username)):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Username '{normalized_username}' is already taken.",
                )
            member.user.username = normalized_username
        if body.password:
            member.user.password_hash = hash_password(body.password)
    elif normalized_username or body.password:
        if not (normalized_username and body.password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Both username and password are required to create a member login.",
            )
        if db.scalar(select(User).where(User.username == normalized_username)):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Username '{normalized_username}' is already taken.",
            )
        db.add(
            User(
                username=normalized_username,
                password_hash=hash_password(body.password),
                role="MEMBER",
                member_id=member.id,
                is_active=True,
            )
        )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="MEMBER_UPDATED",
        entity_type="Member",
        entity_id=member.id,
        before_data=before,
        after_data={
            "full_name": member.full_name,
            "phone": member.phone,
            "status": member.status,
            "fund_ids": body.fund_ids,
        },
    )
    db.commit()
    db.refresh(member)
    return _member_to_out(member)


@router.delete("/members/{member_id}")
def delete_member(
    member_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")

    payment_count = db.scalar(
        select(func.count(Payment.id)).where(Payment.member_id == member_id)
    ) or 0
    if payment_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete member with existing payment records. Deactivate the member instead.",
        )

    for fm in db.scalars(select(FundMember).where(FundMember.member_id == member_id)).all():
        db.delete(fm)

    if member.user is not None:
        db.delete(member.user)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="MEMBER_DELETED",
        entity_type="Member",
        entity_id=member.id,
        before_data={"member_code": member.member_code, "full_name": member.full_name},
    )
    db.delete(member)
    db.commit()
    return {"message": f"Member '{member.full_name}' deleted."}


@router.get("/users", response_model=list[UserSummary])
def list_users(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    users = db.scalars(select(User).order_by(User.id)).all()
    return [UserSummary.model_validate(u) for u in users]


@router.post("/users", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user_account(
    body: CreateUserRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    normalized = body.username.strip().lower()
    if db.scalar(select(User).where(User.username == normalized)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Username '{normalized}' is already taken.",
        )

    if body.role == "MEMBER":
        if body.member_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="member_id is required when creating a MEMBER login account.",
            )
        member = db.get(Member, body.member_id)
        if member is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")
        if db.scalar(select(User).where(User.member_id == body.member_id)):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This member already has a linked login account.",
            )
    else:
        if body.member_id is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="ADMIN accounts must not be linked to a member_id.",
            )

    user = User(
        username=normalized,
        password_hash=hash_password(body.password),
        role=body.role,
        member_id=body.member_id,
        is_active=True,
    )
    db.add(user)
    db.flush()
    record_audit(
        db,
        actor_user_id=admin.id,
        action="USER_CREATED",
        entity_type="User",
        entity_id=user.id,
        after_data={"username": user.username, "role": user.role, "member_id": user.member_id},
    )
    db.commit()
    db.refresh(user)
    return UserSummary.model_validate(user)


@router.post("/users/{user_id}/reset-password")
def admin_reset_user_password(
    user_id: int,
    body: ResetPasswordRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    user.password_hash = hash_password(body.new_password)
    record_audit(
        db,
        actor_user_id=admin.id,
        action="ADMIN_RESET_PASSWORD",
        entity_type="User",
        entity_id=user.id,
    )
    db.commit()
    return {"message": f"Password reset for user '{user.username}'."}


@router.post("/users/{user_id}/toggle-active", response_model=UserSummary)
def toggle_user_active(
    user_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot deactivate your own admin account.",
        )
    before = {"is_active": user.is_active}
    user.is_active = not user.is_active
    record_audit(
        db,
        actor_user_id=admin.id,
        action="USER_ACTIVE_TOGGLED",
        entity_type="User",
        entity_id=user.id,
        before_data=before,
        after_data={"is_active": user.is_active},
    )
    db.commit()
    db.refresh(user)
    return UserSummary.model_validate(user)

