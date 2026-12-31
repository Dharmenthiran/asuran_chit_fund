from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import require_admin
from app.models import ChitFund, FundInstallment, FundMember, Member, Payment, User
from app.schemas import PaymentCreate, PaymentOut, PaymentReverseRequest
from app.services.audit import record_audit
from app.services.finance import compute_installment_status, generate_receipt_number
from app.routers.receipts import build_receipt_pdf_path

router = APIRouter(prefix="/admin/payments", tags=["Admin - Payments"])


def _payment_to_out(p: Payment) -> PaymentOut:
    return PaymentOut(
        id=p.id,
        receipt_number=p.receipt_number,
        fund_id=p.fund_id,
        fund_name=p.fund.name if p.fund else None,
        member_id=p.member_id,
        member_name=p.member.full_name if p.member else None,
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
        received_by_user_id=p.received_by_user_id,
        received_by=p.received_by,
        signature_data=p.signature_data,
        proof_photo_data=p.proof_photo_data,
        receipt_pdf_url=build_receipt_pdf_path("chit", p.id),
        created_by=p.created_by,
        created_at=p.created_at,
    )


@router.get("", response_model=list[PaymentOut])
def list_payments(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    fund_id: Optional[int] = Query(default=None),
    member_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
):
    stmt = (
        select(Payment)
        .options(
            selectinload(Payment.fund),
            selectinload(Payment.member),
            selectinload(Payment.installment),
        )
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    )
    if fund_id is not None:
        stmt = stmt.where(Payment.fund_id == fund_id)
    if member_id is not None:
        stmt = stmt.where(Payment.member_id == member_id)
    if status_filter:
        stmt = stmt.where(Payment.status == status_filter)
    rows = db.scalars(stmt).all()
    return [_payment_to_out(p) for p in rows]


@router.get("/member-fund-schedule")
def get_member_fund_schedule(
    member_id: int,
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    assignment = db.scalar(
        select(FundMember).where(
            FundMember.fund_id == fund_id,
            FundMember.member_id == member_id,
            FundMember.status == "ACTIVE",
        )
    )
    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Member is not actively assigned to the selected chit fund.",
        )

    installments = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id == fund_id)
        .order_by(FundInstallment.month_number)
    ).all()
    confirmed = db.scalars(
        select(Payment).where(
            Payment.fund_id == fund_id,
            Payment.member_id == member_id,
            Payment.status == "CONFIRMED",
        )
    ).all()

    by_inst: dict[int, list[Payment]] = {}
    for p in confirmed:
        by_inst.setdefault(p.installment_id, []).append(p)

    today = date.today()
    rows = []
    recommended_installment_id: Optional[int] = None
    pending_months = []

    for inst in installments:
        paid_amt, remaining_amt, st = compute_installment_status(
            inst, by_inst.get(inst.id, []), today=today
        )
        if st != "PAID":
            if recommended_installment_id is None:
                recommended_installment_id = inst.id
            pending_months.append(
                {
                    "installment_id": inst.id,
                    "month_number": inst.month_number,
                    "remaining_amount": str(remaining_amt),
                    "status": st,
                }
            )
        rows.append(
            {
                "installment_id": inst.id,
                "month_number": inst.month_number,
                "due_date": inst.due_date.isoformat() if inst.due_date else None,
                "scheduled_amount": str(inst.installment_amount),
                "amount_paid": str(paid_amt),
                "remaining_amount": str(remaining_amt),
                "status": st,
            }
        )

    return {
        "member_id": member_id,
        "fund_id": fund_id,
        "recommended_installment_id": recommended_installment_id,
        "pending_months": pending_months,
        "installments": rows,
    }


@router.post("", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
def record_payment(
    body: PaymentCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    # Idempotency check
    if body.idempotency_key:
        existing_idem = db.scalar(
            select(Payment).where(Payment.idempotency_key == body.idempotency_key)
        )
        if existing_idem is not None:
            return _payment_to_out(existing_idem)

    fund = db.get(ChitFund, body.fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")
    member = db.get(Member, body.member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")

    assignment = db.scalar(
        select(FundMember).where(
            FundMember.fund_id == body.fund_id,
            FundMember.member_id == body.member_id,
            FundMember.status == "ACTIVE",
        )
    )
    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Member is not actively assigned to the selected chit fund.",
        )

    installment = db.get(FundInstallment, body.installment_id)
    if installment is None or installment.fund_id != body.fund_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Installment does not belong to the selected chit fund.",
        )

    # Check if confirmed payments already meet/exceed scheduled installment amount
    already_paid_raw = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.fund_id == body.fund_id,
            Payment.member_id == body.member_id,
            Payment.installment_id == body.installment_id,
            Payment.status == "CONFIRMED",
        )
    )
    already_paid = Decimal(str(already_paid_raw or "0.00"))
    scheduled = Decimal(installment.installment_amount)
    if scheduled > Decimal("0.00") and already_paid >= scheduled:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Month {installment.month_number} is already fully paid ({already_paid} / {scheduled}).",
        )

    # Duplicate entry guard (same fund, member, installment, date, amount, method while CONFIRMED)
    duplicate = db.scalar(
        select(Payment).where(
            Payment.fund_id == body.fund_id,
            Payment.member_id == body.member_id,
            Payment.installment_id == body.installment_id,
            Payment.payment_date == body.payment_date,
            Payment.amount == body.amount,
            Payment.payment_method == body.payment_method,
            Payment.status == "CONFIRMED",
        )
    )
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate payment detected (existing receipt {duplicate.receipt_number}).",
        )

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

    payment = Payment(
        receipt_number=generate_receipt_number(body.payment_date),
        idempotency_key=body.idempotency_key,
        fund_id=body.fund_id,
        member_id=body.member_id,
        installment_id=body.installment_id,
        payment_date=body.payment_date,
        amount=body.amount,
        payment_method=body.payment_method,
        reference_number=body.reference_number.strip() if body.reference_number else None,
        status="CONFIRMED",
        notes=body.notes.strip() if body.notes else None,
        received_by_user_id=receiver_user_id,
        received_by=receiver_name,
        signature_data=body.signature_data if body.signature_data else None,
        proof_photo_data=body.proof_photo_data if body.proof_photo_data else None,
        created_by=admin.id,
    )
    db.add(payment)
    db.flush()

    record_audit(
        db,
        actor_user_id=admin.id,
        action="PAYMENT_RECORDED",
        entity_type="Payment",
        entity_id=payment.id,
        after_data={
            "receipt_number": payment.receipt_number,
            "fund_id": payment.fund_id,
            "member_id": payment.member_id,
            "installment_id": payment.installment_id,
            "amount": payment.amount,
            "payment_date": payment.payment_date,
            "payment_method": payment.payment_method,
        },
    )
    db.commit()
    return PaymentOut(
        id=payment.id,
        receipt_number=payment.receipt_number,
        fund_id=payment.fund_id,
        fund_name=fund.name,
        member_id=payment.member_id,
        member_name=member.full_name,
        installment_id=payment.installment_id,
        month_number=installment.month_number,
        payment_date=payment.payment_date,
        amount=payment.amount,
        payment_method=payment.payment_method,
        reference_number=payment.reference_number,
        status=payment.status,
        reversal_reason=payment.reversal_reason,
        reversed_by=payment.reversed_by,
        reversed_at=payment.reversed_at,
        import_batch_id=payment.import_batch_id,
        notes=payment.notes,
        received_by_user_id=payment.received_by_user_id,
        received_by=payment.received_by,
        signature_data=payment.signature_data,
        proof_photo_data=payment.proof_photo_data,
        receipt_pdf_url=build_receipt_pdf_path("chit", payment.id),
        created_by=payment.created_by,
        created_at=payment.created_at,
    )


class PaymentNotesUpdate(BaseModel):
    notes: Optional[str] = Field(default=None, max_length=500)


@router.patch("/{payment_id}/notes", response_model=PaymentOut)
def update_payment_notes(
    payment_id: int,
    body: PaymentNotesUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    payment = db.scalar(
        select(Payment)
        .options(selectinload(Payment.fund), selectinload(Payment.member), selectinload(Payment.installment))
        .where(Payment.id == payment_id)
    )
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found.")
    before = {"notes": payment.notes}
    payment.notes = body.notes.strip() if body.notes else None
    record_audit(
        db,
        actor_user_id=admin.id,
        action="PAYMENT_NOTES_UPDATED",
        entity_type="Payment",
        entity_id=payment.id,
        before_data=before,
        after_data={"notes": payment.notes},
    )
    db.commit()
    return _payment_to_out(payment)


@router.post("/{payment_id}/reverse", response_model=PaymentOut)
def reverse_payment(
    payment_id: int,
    body: PaymentReverseRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    payment = db.scalar(
        select(Payment)
        .options(selectinload(Payment.fund), selectinload(Payment.member), selectinload(Payment.installment))
        .where(Payment.id == payment_id)
    )
    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found.")
    if payment.status == "REVERSED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payment has already been reversed.",
        )

    before = {
        "status": payment.status,
        "amount": payment.amount,
        "receipt_number": payment.receipt_number,
    }
    payment.status = "REVERSED"
    payment.reversal_reason = body.reason.strip()
    payment.reversed_by = admin.id
    payment.reversed_at = datetime.now(timezone.utc)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="PAYMENT_REVERSED",
        entity_type="Payment",
        entity_id=payment.id,
        before_data=before,
        after_data={
            "status": "REVERSED",
            "reversal_reason": payment.reversal_reason,
            "reversed_by": admin.id,
        },
    )
    db.commit()
    return _payment_to_out(payment)

