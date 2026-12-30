from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import require_member
from app.models import ChitFund, FundInstallment, FundMember, Member, Payment, User
from app.services.finance import compute_installment_status

router = APIRouter(prefix="/member", tags=["Member Portal (Read-Only)"])


def _get_assigned_fund_or_403(db: Session, member_id: int, fund_id: int) -> ChitFund:
    assignment = db.scalar(
        select(FundMember).where(
            FundMember.member_id == member_id,
            FundMember.fund_id == fund_id,
        )
    )
    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this chit fund.",
        )
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")
    return fund


@router.get("/dashboard")
def member_dashboard(
    current_user: Annotated[User, Depends(require_member)],
    db: Annotated[Session, Depends(get_db)],
):
    member_id = current_user.member_id
    assert member_id is not None
    member = db.get(Member, member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member profile not found.")

    assignments = db.scalars(
        select(FundMember).where(
            FundMember.member_id == member_id,
            FundMember.status == "ACTIVE",
        )
    ).all()

    confirmed_payments = db.scalars(
        select(Payment)
        .where(Payment.member_id == member_id, Payment.status == "CONFIRMED")
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    ).all()

    total_paid = sum((Decimal(p.amount) for p in confirmed_payments), Decimal("0.00"))
    today = date.today()

    upcoming_dues = []
    fund_cards = []
    for fm in assignments:
        fund = fm.fund
        installments = db.scalars(
            select(FundInstallment)
            .where(FundInstallment.fund_id == fund.id)
            .order_by(FundInstallment.month_number)
        ).all()
        fund_payments = [p for p in confirmed_payments if p.fund_id == fund.id]
        by_inst: dict[int, list[Payment]] = {}
        for p in fund_payments:
            by_inst.setdefault(p.installment_id, []).append(p)

        paid_count = 0
        pending_count = 0
        overdue_count = 0
        fund_paid_total = Decimal("0.00")
        fund_scheduled_total = Decimal("0.00")

        elapsed_months = (today.year - fund.start_date.year) * 12 + (today.month - fund.start_date.month) + 1
        current_month = min(fund.duration_months, max(1, elapsed_months))

        for inst in installments:
            inst_paid, remaining, inst_status = compute_installment_status(
                inst, by_inst.get(inst.id, []), today=today
            )
            fund_paid_total += inst_paid
            fund_scheduled_total += Decimal(inst.installment_amount)
            if inst_status == "PAID":
                paid_count += 1
            elif inst_status == "OVERDUE" or (inst.month_number < current_month and remaining > Decimal("0.00")):
                overdue_count += 1
                upcoming_dues.append(
                    {
                        "fund_id": fund.id,
                        "fund_code": fund.fund_code,
                        "fund_name": fund.name,
                        "month_number": inst.month_number,
                        "due_date": inst.due_date.isoformat() if inst.due_date else None,
                        "scheduled_amount": str(inst.installment_amount),
                        "paid_amount": str(inst_paid),
                        "remaining_amount": str(remaining),
                        "status": "OVERDUE",
                    }
                )
            else:
                pending_count += 1
                if inst.month_number <= current_month and remaining > Decimal("0.00"):
                    upcoming_dues.append(
                        {
                            "fund_id": fund.id,
                            "fund_code": fund.fund_code,
                            "fund_name": fund.name,
                            "month_number": inst.month_number,
                            "due_date": inst.due_date.isoformat() if inst.due_date else None,
                            "scheduled_amount": str(inst.installment_amount),
                            "paid_amount": str(inst_paid),
                            "remaining_amount": str(remaining),
                            "status": "DUE_THIS_MONTH",
                        }
                    )

        fund_cards.append(
            {
                "id": fund.id,
                "fund_code": fund.fund_code,
                "name": fund.name,
                "total_value": str(fund.total_value),
                "duration_months": fund.duration_months,
                "start_date": fund.start_date.isoformat(),
                "status": fund.status,
                "paid_installments": paid_count,
                "pending_installments": pending_count,
                "overdue_installments": overdue_count,
                "total_installments": len(installments),
                "total_paid": str(fund_paid_total),
                "total_scheduled": str(fund_scheduled_total),
            }
        )

    return {
        "member_name": member.full_name,
        "member_code": member.member_code,
        "active_funds_count": sum(1 for fc in fund_cards if fc["status"] == "ACTIVE"),
        "total_amount_paid": str(total_paid),
        "upcoming_dues": upcoming_dues[:20],
        "recent_payments": [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "fund_id": p.fund_id,
                "fund_name": p.fund.name if p.fund else None,
                "month_number": p.installment.month_number if p.installment else None,
                "payment_date": p.payment_date.isoformat(),
                "amount": str(p.amount),
                "payment_method": p.payment_method,
            }
            for p in confirmed_payments[:5]
        ],
        "funds": fund_cards,
    }


@router.get("/funds")
def member_funds(
    current_user: Annotated[User, Depends(require_member)],
    db: Annotated[Session, Depends(get_db)],
):
    dash = member_dashboard(current_user=current_user, db=db)
    return dash["funds"]


@router.get("/funds/{fund_id}")
def member_fund_details(
    fund_id: int,
    current_user: Annotated[User, Depends(require_member)],
    db: Annotated[Session, Depends(get_db)],
):
    member_id = current_user.member_id
    assert member_id is not None
    fund = _get_assigned_fund_or_403(db, member_id, fund_id)

    installments = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id == fund_id)
        .order_by(FundInstallment.month_number)
    ).all()

    my_payments = db.scalars(
        select(Payment)
        .where(Payment.fund_id == fund_id, Payment.member_id == member_id)
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    ).all()

    by_inst: dict[int, list[Payment]] = {}
    for p in my_payments:
        by_inst.setdefault(p.installment_id, []).append(p)

    today = date.today()
    schedule_rows = []
    total_paid = Decimal("0.00")
    total_scheduled = Decimal("0.00")

    for inst in installments:
        inst_payments = by_inst.get(inst.id, [])
        confirmed = [p for p in inst_payments if p.status == "CONFIRMED"]
        paid_amt, remaining_amt, inst_status = compute_installment_status(
            inst, confirmed, today=today
        )
        total_paid += paid_amt
        total_scheduled += Decimal(inst.installment_amount)
        latest_confirmed = confirmed[0] if confirmed else None

        schedule_rows.append(
            {
                "installment_id": inst.id,
                "month_number": inst.month_number,
                "due_date": inst.due_date.isoformat() if inst.due_date else None,
                "scheduled_amount": str(inst.installment_amount),
                "amount_paid": str(paid_amt),
                "remaining_amount": str(remaining_amt),
                "payment_date": latest_confirmed.payment_date.isoformat() if latest_confirmed else None,
                "receipt_number": latest_confirmed.receipt_number if latest_confirmed else None,
                "status": inst_status,
            }
        )

    total_remaining = max(total_scheduled - total_paid, Decimal("0.00"))
    return {
        "fund": {
            "id": fund.id,
            "fund_code": fund.fund_code,
            "name": fund.name,
            "total_value": str(fund.total_value),
            "duration_months": fund.duration_months,
            "start_date": fund.start_date.isoformat(),
            "status": fund.status,
            "description": fund.description,
        },
        "summary": {
            "total_scheduled": str(total_scheduled),
            "total_paid": str(total_paid),
            "total_remaining": str(total_remaining),
            "note": "Remaining amount is calculated from the stored fund schedule and your confirmed payment records.",
        },
        "installments": schedule_rows,
        "payments": [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "month_number": p.installment.month_number if p.installment else None,
                "payment_date": p.payment_date.isoformat(),
                "amount": str(p.amount),
                "payment_method": p.payment_method,
                "reference_number": p.reference_number,
                "status": p.status,
                "reversal_reason": p.reversal_reason,
            }
            for p in my_payments
        ],
    }


@router.get("/funds/{fund_id}/payments")
def member_fund_payments(
    fund_id: int,
    current_user: Annotated[User, Depends(require_member)],
    db: Annotated[Session, Depends(get_db)],
):
    details = member_fund_details(fund_id=fund_id, current_user=current_user, db=db)
    return details["payments"]


@router.get("/payments")
def member_all_payments(
    current_user: Annotated[User, Depends(require_member)],
    db: Annotated[Session, Depends(get_db)],
):
    member_id = current_user.member_id
    assert member_id is not None
    payments = db.scalars(
        select(Payment)
        .where(Payment.member_id == member_id, Payment.status == "CONFIRMED")
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    ).all()
    return [
        {
            "id": p.id,
            "receipt_number": p.receipt_number,
            "fund_id": p.fund_id,
            "fund_code": p.fund.fund_code if p.fund else None,
            "fund_name": p.fund.name if p.fund else None,
            "month_number": p.installment.month_number if p.installment else None,
            "payment_date": p.payment_date.isoformat(),
            "amount": str(p.amount),
            "payment_method": p.payment_method,
            "reference_number": p.reference_number,
            "notes": p.notes,
            "received_by": p.received_by,
            "signature_data": p.signature_data,
            "status": p.status,
            "created_at": p.created_at.isoformat(),
        }
        for p in payments
    ]

