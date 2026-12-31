from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import require_admin
from app.models import CollectionMember, CollectionPayment, CollectionPlan, User
from app.routers.receipts import build_receipt_pdf_path
from app.services.audit import record_audit

router = APIRouter(prefix="/admin/collections", tags=["Admin - Collection Module"])


class CollectionMemberCreate(BaseModel):
    member_code: str = Field(min_length=1, max_length=40)
    full_name: str = Field(min_length=1, max_length=160)
    phone: str = Field(min_length=5, max_length=30)
    address: Optional[str] = None
    collection_plan: Literal["DAILY", "WEEKLY", "MONTHLY"] = "DAILY"
    target_amount: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"), max_digits=14, decimal_places=2)


class CollectionMemberUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    phone: Optional[str] = Field(default=None, min_length=5, max_length=30)
    address: Optional[str] = None
    collection_plan: Optional[Literal["DAILY", "WEEKLY", "MONTHLY"]] = None
    target_amount: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    status: Optional[Literal["ACTIVE", "INACTIVE"]] = None


class CollectionPlanCreate(BaseModel):
    collection_member_id: int
    total_cash_given: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    collection_plan: Literal["DAILY", "WEEKLY", "MONTHLY"]
    installment_amount: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    start_date: date
    notes: Optional[str] = None


class CollectionPaymentCreate(BaseModel):
    collection_member_id: int
    collection_plan_id: Optional[int] = None
    payment_date: date
    amount: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    payment_method: Literal["CASH", "BANK_TRANSFER", "UPI", "OTHER"]
    reference_number: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = None
    received_by_user_id: Optional[int] = None
    received_by: Optional[str] = Field(default=None, max_length=120)
    signature_data: Optional[str] = Field(default=None, max_length=150000)
    proof_photo_data: Optional[str] = Field(default=None, max_length=350000)


class CollectionPaymentNotesUpdate(BaseModel):
    notes: Optional[str] = Field(default=None, max_length=500)


class CollectionPaymentReverseRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


def _member_dict(m: CollectionMember) -> dict:
    return {
        "id": m.id,
        "member_code": m.member_code,
        "full_name": m.full_name,
        "phone": m.phone,
        "address": m.address,
        "collection_plan": m.collection_plan,
        "target_amount": str(m.target_amount) if m.target_amount is not None else None,
        "status": m.status,
        "created_at": m.created_at.isoformat(),
    }


def _payment_dict(p: CollectionPayment) -> dict:
    return {
        "id": p.id,
        "receipt_number": p.receipt_number,
        "collection_member_id": p.collection_member_id,
        "collection_plan_id": p.collection_plan_id,
        "plan_label": f"{p.plan.collection_plan} · ₹{p.plan.installment_amount}" if p.plan else None,
        "member_code": p.member.member_code if p.member else None,
        "member_name": p.member.full_name if p.member else None,
        "payment_date": p.payment_date.isoformat(),
        "amount": str(p.amount),
        "payment_method": p.payment_method,
        "reference_number": p.reference_number,
        "notes": p.notes,
        "received_by_user_id": p.received_by_user_id,
        "received_by": p.received_by,
        "signature_data": p.signature_data,
        "proof_photo_data": p.proof_photo_data,
        "receipt_pdf_url": build_receipt_pdf_path("collection", p.id),
        "status": p.status,
        "reversal_reason": p.reversal_reason,
        "created_at": p.created_at.isoformat(),
    }


def _plan_dict(
    plan: CollectionPlan,
    total_collected: Decimal = Decimal("0.00"),
    payment_count: int = 0,
) -> dict:
    total_cash = Decimal(plan.total_cash_given)
    remaining = max(total_cash - total_collected, Decimal("0.00"))
    return {
        "id": plan.id,
        "collection_member_id": plan.collection_member_id,
        "member_code": plan.member.member_code if plan.member else None,
        "member_name": plan.member.full_name if plan.member else None,
        "member_phone": plan.member.phone if plan.member else None,
        "total_cash_given": str(total_cash),
        "collection_plan": plan.collection_plan,
        "installment_amount": str(plan.installment_amount),
        "total_collected": str(total_collected),
        "remaining_amount": str(remaining),
        "payment_count": payment_count,
        "start_date": plan.start_date.isoformat(),
        "notes": plan.notes,
        "status": "COMPLETED" if remaining <= Decimal("0.00") else plan.status,
        "created_at": plan.created_at.isoformat(),
    }


def _sync_plan_completion(db: Session, plan_id: int) -> None:
    plan = db.get(CollectionPlan, plan_id)
    if plan is None:
        return
    collected_raw = db.scalar(
        select(func.coalesce(func.sum(CollectionPayment.amount), 0)).where(
            CollectionPayment.collection_plan_id == plan_id,
            CollectionPayment.status == "CONFIRMED",
        )
    )
    collected = Decimal(str(collected_raw or "0.00"))
    plan.status = "COMPLETED" if collected >= Decimal(plan.total_cash_given) else "ACTIVE"


@router.get("/dashboard")
def collection_dashboard(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    today = date.today()
    active_members = db.scalar(
        select(func.count(CollectionMember.id)).where(CollectionMember.status == "ACTIVE")
    ) or 0
    total_entries = db.scalar(
        select(func.count(CollectionPayment.id)).where(CollectionPayment.status == "CONFIRMED")
    ) or 0
    total_collected_raw = db.scalar(
        select(func.coalesce(func.sum(CollectionPayment.amount), 0)).where(
            CollectionPayment.status == "CONFIRMED"
        )
    )
    today_collected_raw = db.scalar(
        select(func.coalesce(func.sum(CollectionPayment.amount), 0)).where(
            CollectionPayment.status == "CONFIRMED",
            CollectionPayment.payment_date == today,
        )
    )
    recent = db.scalars(
        select(CollectionPayment)
        .options(selectinload(CollectionPayment.member), selectinload(CollectionPayment.plan))
        .where(CollectionPayment.status == "CONFIRMED")
        .order_by(CollectionPayment.created_at.desc())
        .limit(10)
    ).all()

    active_plans = db.scalars(
        select(CollectionPlan)
        .options(selectinload(CollectionPlan.member))
        .where(CollectionPlan.status == "ACTIVE")
        .order_by(CollectionPlan.id.desc())
    ).all()

    paid_today_member_ids = set(
        db.scalars(
            select(CollectionPayment.collection_member_id).where(
                CollectionPayment.status == "CONFIRMED",
                CollectionPayment.payment_date == today,
            )
        ).all()
    )

    plan_totals: dict[int, Decimal] = {}
    if active_plans:
        plan_ids = [pl.id for pl in active_plans]
        rows = db.execute(
            select(
                CollectionPayment.collection_plan_id,
                func.coalesce(func.sum(CollectionPayment.amount), 0),
            )
            .where(
                CollectionPayment.collection_plan_id.in_(plan_ids),
                CollectionPayment.status == "CONFIRMED",
            )
            .group_by(CollectionPayment.collection_plan_id)
        ).all()
        plan_totals = {pid: Decimal(str(tot or "0.00")) for pid, tot in rows if pid is not None}

    today_pending = []
    for pl in active_plans:
        if pl.member is None or pl.member.status != "ACTIVE":
            continue
        if pl.collection_member_id in paid_today_member_ids:
            continue
        collected = plan_totals.get(pl.id, Decimal("0.00"))
        remaining = max(Decimal(pl.total_cash_given) - collected, Decimal("0.00"))
        if remaining <= Decimal("0.00"):
            continue
        today_pending.append({
            "plan_id": pl.id,
            "collection_member_id": pl.collection_member_id,
            "member_code": pl.member.member_code,
            "member_name": pl.member.full_name,
            "member_phone": pl.member.phone,
            "collection_plan": pl.collection_plan,
            "installment_amount": str(pl.installment_amount),
            "remaining_amount": str(remaining),
        })

    return {
        "active_collection_members": active_members,
        "total_collection_entries": total_entries,
        "total_collected": str(Decimal(str(total_collected_raw or "0.00"))),
        "today_collected": str(Decimal(str(today_collected_raw or "0.00"))),
        "today_pending": today_pending,
        "recent_payments": [_payment_dict(p) for p in recent],
    }


@router.get("/members")
def list_collection_members(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
):
    stmt = select(CollectionMember).order_by(CollectionMember.created_at.desc())
    if status_filter:
        stmt = stmt.where(CollectionMember.status == status_filter)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            (CollectionMember.full_name.ilike(pattern))
            | (CollectionMember.phone.ilike(pattern))
            | (CollectionMember.member_code.ilike(pattern))
        )
    return [_member_dict(m) for m in db.scalars(stmt).all()]


@router.post("/members", status_code=status.HTTP_201_CREATED)
def create_collection_member(
    body: CollectionMemberCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    code = body.member_code.strip().upper()
    if db.scalar(select(CollectionMember).where(CollectionMember.member_code == code)):
        raise HTTPException(status_code=409, detail=f"Collection member code '{code}' already exists.")
    phone_clean = body.phone.strip()
    if db.scalar(select(CollectionMember).where(CollectionMember.phone == phone_clean)):
        raise HTTPException(status_code=409, detail=f"A collection member with phone '{phone_clean}' already exists.")

    m = CollectionMember(
        member_code=code,
        full_name=body.full_name.strip(),
        phone=phone_clean,
        address=body.address.strip() if body.address else None,
        collection_plan=body.collection_plan,
        target_amount=body.target_amount,
        status="ACTIVE",
    )
    db.add(m)
    db.flush()
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_MEMBER_CREATED",
        entity_type="CollectionMember",
        entity_id=m.id,
        after_data={"member_code": m.member_code, "full_name": m.full_name},
    )
    db.commit()
    db.refresh(m)
    return _member_dict(m)


@router.patch("/members/{member_id}")
def update_collection_member(
    member_id: int,
    body: CollectionMemberUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    m = db.get(CollectionMember, member_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Collection member not found.")
    if body.phone is not None:
        phone_clean = body.phone.strip()
        dup = db.scalar(
            select(CollectionMember).where(CollectionMember.phone == phone_clean, CollectionMember.id != member_id)
        )
        if dup is not None:
            raise HTTPException(status_code=409, detail=f"A collection member with phone '{phone_clean}' already exists.")
    for field in ("full_name", "phone", "address", "collection_plan", "target_amount", "status"):
        val = getattr(body, field)
        if val is not None:
            setattr(m, field, val.strip() if isinstance(val, str) else val)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_MEMBER_UPDATED",
        entity_type="CollectionMember",
        entity_id=m.id,
        after_data={"full_name": m.full_name, "status": m.status},
    )
    db.commit()
    db.refresh(m)
    return _member_dict(m)


@router.delete("/members/{member_id}")
def delete_collection_member(
    member_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    m = db.get(CollectionMember, member_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Collection member not found.")
    pay_count = db.scalar(
        select(func.count(CollectionPayment.id)).where(CollectionPayment.collection_member_id == member_id)
    ) or 0
    if pay_count > 0:
        raise HTTPException(
            status_code=409,
            detail="Cannot delete collection member with existing payment records. Deactivate instead.",
        )
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_MEMBER_DELETED",
        entity_type="CollectionMember",
        entity_id=m.id,
        before_data={"member_code": m.member_code, "full_name": m.full_name},
    )
    db.delete(m)
    db.commit()
    return {"message": f"Collection member '{m.full_name}' deleted."}


@router.get("/plans")
def list_collection_plans(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    member_id: Optional[int] = Query(default=None),
):
    stmt = (
        select(CollectionPlan)
        .options(selectinload(CollectionPlan.member))
        .order_by(CollectionPlan.created_at.desc(), CollectionPlan.id.desc())
    )
    if member_id is not None:
        stmt = stmt.where(CollectionPlan.collection_member_id == member_id)
    plans = db.scalars(stmt).all()
    if not plans:
        return []

    plan_ids = [p.id for p in plans]
    agg_rows = db.execute(
        select(
            CollectionPayment.collection_plan_id,
            func.coalesce(func.sum(CollectionPayment.amount), 0),
            func.count(CollectionPayment.id),
        )
        .where(
            CollectionPayment.collection_plan_id.in_(plan_ids),
            CollectionPayment.status == "CONFIRMED",
        )
        .group_by(CollectionPayment.collection_plan_id)
    ).all()
    agg_map = {
        row[0]: (Decimal(str(row[1] or "0.00")), int(row[2] or 0))
        for row in agg_rows
    }
    return [
        _plan_dict(pl, *agg_map.get(pl.id, (Decimal("0.00"), 0)))
        for pl in plans
    ]


@router.post("/plans", status_code=status.HTTP_201_CREATED)
def create_collection_plan(
    body: CollectionPlanCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    m = db.get(CollectionMember, body.collection_member_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Collection member not found.")
    if m.status != "ACTIVE":
        raise HTTPException(status_code=400, detail="Collection member is inactive.")
    plan = CollectionPlan(
        collection_member_id=m.id,
        total_cash_given=body.total_cash_given,
        collection_plan=body.collection_plan,
        installment_amount=body.installment_amount,
        start_date=body.start_date,
        notes=body.notes.strip() if body.notes else None,
        status="ACTIVE",
    )
    db.add(plan)
    db.flush()
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_PLAN_CREATED",
        entity_type="CollectionPlan",
        entity_id=plan.id,
        after_data={
            "member_id": m.id,
            "total_cash_given": plan.total_cash_given,
            "collection_plan": plan.collection_plan,
            "installment_amount": plan.installment_amount,
        },
    )
    db.commit()
    return {
        "id": plan.id,
        "collection_member_id": m.id,
        "member_code": m.member_code,
        "member_name": m.full_name,
        "member_phone": m.phone,
        "total_cash_given": str(plan.total_cash_given),
        "collection_plan": plan.collection_plan,
        "installment_amount": str(plan.installment_amount),
        "total_collected": "0.00",
        "remaining_amount": str(plan.total_cash_given),
        "payment_count": 0,
        "start_date": plan.start_date.isoformat(),
        "notes": plan.notes,
        "status": plan.status,
        "created_at": plan.created_at.isoformat(),
    }


@router.get("/plans/{plan_id}")
def get_collection_plan_detail(
    plan_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    plan = db.scalar(
        select(CollectionPlan)
        .options(selectinload(CollectionPlan.member))
        .where(CollectionPlan.id == plan_id)
    )
    if plan is None:
        raise HTTPException(status_code=404, detail="Collection plan not found.")
    payments = db.scalars(
        select(CollectionPayment)
        .options(selectinload(CollectionPayment.member), selectinload(CollectionPayment.plan))
        .where(CollectionPayment.collection_plan_id == plan_id, CollectionPayment.status == "CONFIRMED")
        .order_by(CollectionPayment.payment_date.desc(), CollectionPayment.id.desc())
    ).all()
    total_collected = sum((Decimal(p.amount) for p in payments), Decimal("0.00"))
    return {
        "plan": _plan_dict(plan, total_collected=total_collected, payment_count=len(payments)),
        "payments": [_payment_dict(p) for p in payments],
    }


@router.delete("/plans/{plan_id}")
def delete_collection_plan(
    plan_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    plan = db.get(CollectionPlan, plan_id)
    if plan is None:
        raise HTTPException(status_code=404, detail="Collection plan not found.")
    pay_count = db.scalar(
        select(func.count(CollectionPayment.id)).where(CollectionPayment.collection_plan_id == plan_id)
    ) or 0
    if pay_count > 0:
        raise HTTPException(status_code=409, detail="Cannot delete plan with existing payment records.")
    db.delete(plan)
    db.commit()
    return {"message": "Collection plan deleted."}


@router.get("/payments")
def list_collection_payments(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    status_filter: Optional[str] = Query(default="CONFIRMED", alias="status"),
):
    stmt = select(CollectionPayment).order_by(CollectionPayment.payment_date.desc(), CollectionPayment.id.desc())
    if status_filter:
        stmt = stmt.where(CollectionPayment.status == status_filter)
    return [_payment_dict(p) for p in db.scalars(stmt).all()]


@router.post("/payments", status_code=status.HTTP_201_CREATED)
def record_collection_payment(
    body: CollectionPaymentCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    m = db.get(CollectionMember, body.collection_member_id)
    if m is None:
        raise HTTPException(status_code=404, detail="Collection member not found.")
    if m.status != "ACTIVE":
        raise HTTPException(status_code=400, detail="Collection member is inactive.")

    if body.collection_plan_id is not None:
        plan = db.get(CollectionPlan, body.collection_plan_id)
        if plan is None or plan.collection_member_id != m.id:
            raise HTTPException(status_code=400, detail="Collection plan does not belong to selected member.")

    receiver_user_id: Optional[int] = None
    receiver_name: Optional[str] = body.received_by.strip() if body.received_by else None
    if admin.allowed_pages is not None:
        receiver_user_id = admin.id
        receiver_name = (admin.full_name or admin.username).strip()
    elif body.received_by_user_id is not None:
        rec_user = db.get(User, body.received_by_user_id)
        if rec_user is not None:
            receiver_user_id = rec_user.id
            if not receiver_name:
                receiver_name = (rec_user.full_name or rec_user.username).strip()

    rcpt = f"COL-{body.payment_date.strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"
    p = CollectionPayment(
        receipt_number=rcpt,
        collection_member_id=m.id,
        collection_plan_id=body.collection_plan_id,
        payment_date=body.payment_date,
        amount=body.amount,
        payment_method=body.payment_method,
        reference_number=body.reference_number.strip() if body.reference_number else None,
        notes=body.notes.strip() if body.notes else None,
        received_by_user_id=receiver_user_id,
        received_by=receiver_name,
        signature_data=body.signature_data if body.signature_data else None,
        proof_photo_data=body.proof_photo_data if body.proof_photo_data else None,
        status="CONFIRMED",
        created_by=admin.id,
    )
    db.add(p)
    db.flush()
    if body.collection_plan_id is not None:
        _sync_plan_completion(db, body.collection_plan_id)
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_PAYMENT_RECORDED",
        entity_type="CollectionPayment",
        entity_id=p.id,
        after_data={"receipt_number": p.receipt_number, "amount": p.amount, "member_id": m.id},
    )
    db.commit()
    db.refresh(p)
    return _payment_dict(p)


@router.patch("/payments/{payment_id}/notes")
def update_collection_payment_notes(
    payment_id: int,
    body: CollectionPaymentNotesUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    p = db.get(CollectionPayment, payment_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Collection payment not found.")
    before = {"notes": p.notes}
    p.notes = body.notes.strip() if body.notes else None
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_PAYMENT_NOTES_UPDATED",
        entity_type="CollectionPayment",
        entity_id=p.id,
        before_data=before,
        after_data={"notes": p.notes},
    )
    db.commit()
    db.refresh(p)
    return _payment_dict(p)


@router.post("/payments/{payment_id}/reverse")
def reverse_collection_payment(
    payment_id: int,
    body: CollectionPaymentReverseRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    p = db.get(CollectionPayment, payment_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Collection payment not found.")
    if p.status == "REVERSED":
        raise HTTPException(status_code=409, detail="Collection payment already reversed.")
    p.status = "REVERSED"
    p.reversal_reason = body.reason.strip()
    p.reversed_by = admin.id
    p.reversed_at = datetime.now(timezone.utc)
    if p.collection_plan_id is not None:
        _sync_plan_completion(db, p.collection_plan_id)
    record_audit(
        db,
        actor_user_id=admin.id,
        action="COLLECTION_PAYMENT_REVERSED",
        entity_type="CollectionPayment",
        entity_id=p.id,
        after_data={"status": "REVERSED", "reason": p.reversal_reason},
    )
    db.commit()
    db.refresh(p)
    return _payment_dict(p)

