from __future__ import annotations

from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, insert, or_, select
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
    UpdateUserRequest,
    UserSummary,
)
from app.security import hash_password, verify_password
from app.services.audit import record_audit

router = APIRouter(prefix="/admin", tags=["Admin - Members & Users"])


def _ensure_unique_credentials(
    db: Session,
    username: str,
    password: str,
    *,
    exclude_user_id: Optional[int] = None,
) -> None:
    """Allow duplicate usernames only when passwords differ; reject identical username + password."""
    stmt = select(User).where(User.username == username)
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    for existing in db.scalars(stmt).all():
        if verify_password(password, existing.password_hash):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with the same username and password already exists. Please change username or password.",
            )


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


def _sync_member_funds(
    db: Session,
    member_id: int,
    target_fund_ids: list[int],
    *,
    is_new_member: bool = False,
) -> list[AssignedFundBrief]:
    unique_ids = list(dict.fromkeys(target_fund_ids))
    existing_rows: dict[int, FundMember] = {}
    if not is_new_member:
        existing_rows = {
            fm.fund_id: fm
            for fm in db.scalars(select(FundMember).where(FundMember.member_id == member_id)).all()
        }
    target_set = set(unique_ids)

    # Soft-remove funds no longer selected
    for fid, fm in existing_rows.items():
        if fid not in target_set and fm.status == "ACTIVE":
            fm.status = "REMOVED"

    if not unique_ids:
        return []

    funds_by_id = {
        f.id: f for f in db.scalars(select(ChitFund).where(ChitFund.id.in_(unique_ids))).all()
    }
    for fid in unique_ids:
        if fid not in funds_by_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Chit fund #{fid} not found.")

    need_activate = [
        fid for fid in unique_ids
        if not (fid in existing_rows and existing_rows[fid].status == "ACTIVE")
    ]
    if need_activate:
        counts_rows = db.execute(
            select(FundMember.fund_id, func.count(FundMember.id))
            .where(FundMember.fund_id.in_(need_activate), FundMember.status == "ACTIVE")
            .group_by(FundMember.fund_id)
        ).all()
        counts_by_fid = {row[0]: int(row[1]) for row in counts_rows}
        to_insert: list[dict] = []
        for fid in need_activate:
            fund = funds_by_id[fid]
            if counts_by_fid.get(fid, 0) >= fund.member_limit:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Fund '{fund.fund_code}' member limit ({fund.member_limit}) reached.",
                )
            existing = existing_rows.get(fid)
            if existing is not None:
                existing.status = "ACTIVE"
            else:
                to_insert.append({"fund_id": fid, "member_id": member_id, "status": "ACTIVE"})
        if to_insert:
            db.execute(insert(FundMember), to_insert)

    return [
        AssignedFundBrief(
            fund_id=funds_by_id[fid].id,
            fund_code=funds_by_id[fid].fund_code,
            fund_name=funds_by_id[fid].name,
        )
        for fid in unique_ids
    ]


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
    phone_clean = body.phone.strip()
    dup_member = db.scalar(
        select(Member).where(or_(Member.member_code == code, Member.phone == phone_clean))
    )
    if dup_member is not None:
        if dup_member.member_code == code:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Member code '{code}' already exists.",
            )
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
    if normalized_username and body.password:
        _ensure_unique_credentials(db, normalized_username, body.password)

    member = Member(
        member_code=code,
        full_name=body.full_name.strip(),
        phone=phone_clean,
        email=body.email.strip() if body.email else None,
        address=body.address.strip() if body.address else None,
        status=body.status,
    )
    db.add(member)
    db.flush()
    assigned_funds: list[AssignedFundBrief] = []
    if body.fund_ids:
        assigned_funds = _sync_member_funds(db, member.id, body.fund_ids, is_new_member=True)
    created_pwd: str | None = None
    if normalized_username and body.password:
        stored_pwd = hash_password(body.password)
        created_pwd = None if stored_pwd.startswith("pbkdf2_sha256$") else stored_pwd
        db.add(
            User(
                username=normalized_username,
                password_hash=stored_pwd,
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
    return MemberOut(
        id=member.id,
        member_code=member.member_code,
        full_name=member.full_name,
        phone=member.phone,
        email=member.email,
        address=member.address,
        status=member.status,
        created_at=member.created_at,
        updated_at=member.updated_at,
        username=normalized_username,
        password=created_pwd,
        has_login=normalized_username is not None,
        assigned_funds=assigned_funds,
    )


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
    member = db.scalar(
        select(Member)
        .options(
            selectinload(Member.user),
            selectinload(Member.fund_assignments).selectinload(FundMember.fund),
        )
        .where(Member.id == member_id)
    )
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

    assigned_funds: list[AssignedFundBrief] | None = None
    if body.fund_ids is not None:
        assigned_funds = _sync_member_funds(db, member.id, body.fund_ids)

    normalized_username = body.username.strip().lower() if body.username else None
    out_username = member.user.username if member.user else None
    out_pwd = (
        None
        if (member.user is None or member.user.password_hash.startswith("pbkdf2_sha256$"))
        else member.user.password_hash
    )
    has_login = member.user is not None

    if member.user is not None:
        target_username = normalized_username or member.user.username
        if body.password:
            _ensure_unique_credentials(db, target_username, body.password, exclude_user_id=member.user.id)
        elif normalized_username and normalized_username != member.user.username and not member.user.password_hash.startswith("pbkdf2_sha256$"):
            _ensure_unique_credentials(db, normalized_username, member.user.password_hash, exclude_user_id=member.user.id)
        if normalized_username and normalized_username != member.user.username:
            member.user.username = normalized_username
            out_username = normalized_username
        if body.password:
            stored_pwd = hash_password(body.password)
            member.user.password_hash = stored_pwd
            out_pwd = None if stored_pwd.startswith("pbkdf2_sha256$") else stored_pwd
    elif normalized_username or body.password:
        if not (normalized_username and body.password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Both username and password are required to create a member login.",
            )
        _ensure_unique_credentials(db, normalized_username, body.password)
        stored_pwd = hash_password(body.password)
        db.add(
            User(
                username=normalized_username,
                password_hash=stored_pwd,
                role="MEMBER",
                member_id=member.id,
                is_active=True,
            )
        )
        out_username = normalized_username
        out_pwd = None if stored_pwd.startswith("pbkdf2_sha256$") else stored_pwd
        has_login = True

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
    if assigned_funds is None:
        assigned_funds = [
            AssignedFundBrief(
                fund_id=fm.fund.id,
                fund_code=fm.fund.fund_code,
                fund_name=fm.fund.name,
            )
            for fm in member.fund_assignments
            if fm.status == "ACTIVE" and fm.fund is not None
        ]
    db.commit()
    return MemberOut(
        id=member.id,
        member_code=member.member_code,
        full_name=member.full_name,
        phone=member.phone,
        email=member.email,
        address=member.address,
        status=member.status,
        created_at=member.created_at,
        updated_at=member.updated_at,
        username=out_username,
        password=out_pwd,
        has_login=has_login,
        assigned_funds=assigned_funds,
    )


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

    record_audit(
        db,
        actor_user_id=admin.id,
        action="MEMBER_DELETED",
        entity_type="Member",
        entity_id=member.id,
        before_data={"member_code": member.member_code, "full_name": member.full_name},
    )
    db.execute(delete(FundMember).where(FundMember.member_id == member_id))
    db.execute(delete(User).where(User.member_id == member_id))
    db.execute(delete(Member).where(Member.id == member_id))
    db.commit()
    return {"message": f"Member '{member.full_name}' deleted."}


def _user_to_out(u: User, *, include_password: bool = False) -> UserSummary:
    pwd = None
    if include_password and not u.password_hash.startswith("pbkdf2_sha256$"):
        pwd = u.password_hash
    return UserSummary(
        id=u.id,
        username=u.username,
        full_name=u.full_name,
        phone=u.phone,
        role=u.role,
        allowed_pages=u.allowed_pages,
        member_id=u.member_id,
        is_active=u.is_active,
        password=pwd,
    )


@router.get("/users", response_model=list[UserSummary])
def list_users(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    role: Optional[str] = Query(default=None),
):
    stmt = select(User).order_by(User.id)
    if role:
        stmt = stmt.where(User.role == role.upper())
    users = db.scalars(stmt).all()
    return [_user_to_out(u, include_password=True) for u in users]


@router.post("/users", response_model=UserSummary, status_code=status.HTTP_201_CREATED)
def create_user_account(
    body: CreateUserRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    normalized = body.username.strip().lower()
    _ensure_unique_credentials(db, normalized, body.password)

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

    clean_name = body.full_name.strip() if body.full_name else None
    clean_phone = body.phone.strip() if body.phone else None
    clean_pages = list(dict.fromkeys(body.allowed_pages)) if body.allowed_pages is not None else None

    user = User(
        username=normalized,
        full_name=clean_name,
        phone=clean_phone,
        password_hash=hash_password(body.password),
        role=body.role,
        allowed_pages=clean_pages,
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
        after_data={"username": user.username, "full_name": user.full_name, "role": user.role, "allowed_pages": user.allowed_pages},
    )
    db.commit()
    db.refresh(user)
    return _user_to_out(user, include_password=True)


@router.put("/users/{user_id}", response_model=UserSummary)
def update_user_account(
    user_id: int,
    body: UpdateUserRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    is_super_admin = user.allowed_pages is None and user.role == "ADMIN"

    if body.phone is not None:
        user.phone = body.phone.strip() or None

    if not is_super_admin:
        target_username = body.username.strip().lower() if body.username is not None else user.username
        if body.password is not None and body.password.strip():
            _ensure_unique_credentials(db, target_username, body.password, exclude_user_id=user_id)
        elif body.username is not None and target_username != user.username and not user.password_hash.startswith("pbkdf2_sha256$"):
            _ensure_unique_credentials(db, target_username, user.password_hash, exclude_user_id=user_id)

        if body.username is not None:
            user.username = target_username

        if body.full_name is not None:
            user.full_name = body.full_name.strip() or None
        if body.password is not None and body.password.strip():
            user.password_hash = hash_password(body.password)
        if body.allowed_pages is not None:
            user.allowed_pages = list(dict.fromkeys(body.allowed_pages))
        if body.is_active is not None:
            if user.id == admin.id and not body.is_active:
                raise HTTPException(status_code=400, detail="Cannot deactivate your own admin account.")
            user.is_active = body.is_active

    record_audit(
        db,
        actor_user_id=admin.id,
        action="USER_UPDATED",
        entity_type="User",
        entity_id=user.id,
        after_data={"username": user.username, "full_name": user.full_name, "phone": user.phone, "allowed_pages": user.allowed_pages, "is_active": user.is_active},
    )
    db.commit()
    db.refresh(user)
    return _user_to_out(user, include_password=True)


@router.delete("/users/{user_id}")
def delete_user_account(
    user_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if user.id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own admin account.")
    if user.allowed_pages is None and user.role == "ADMIN":
        raise HTTPException(status_code=400, detail="Cannot delete primary super-admin account.")

    pay_refs = db.scalar(select(func.count(Payment.id)).where(Payment.created_by == user_id)) or 0
    if pay_refs > 0:
        raise HTTPException(
            status_code=409,
            detail="User has recorded payments. Deactivate the user instead of deleting.",
        )

    db.delete(user)
    db.commit()
    return {"message": f"User '{user.username}' deleted."}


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

