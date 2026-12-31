from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import require_admin
from app.models import ChitFund, FundMember, Member, PreDeposit, User
from app.services.audit import record_audit

router = APIRouter(prefix="/admin/pre-deposits", tags=["Admin - Pre-Deposits"])


class PreDepositCreate(BaseModel):
    fund_id: int
    member_id: int
    deposit_date: date
    amount: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    payment_method: Literal["CASH", "BANK_TRANSFER", "UPI", "OTHER"] = "CASH"
    notes: Optional[str] = None
    given_by_user_id: Optional[int] = None
    given_by: Optional[str] = Field(default=None, max_length=120)
    signature_data: Optional[str] = Field(default=None, max_length=150000)
    proof_photo_data: Optional[str] = Field(default=None, max_length=350000)


def _pre_deposit_dict(pd: PreDeposit) -> dict:
    return {
        "id": pd.id,
        "receipt_number": pd.receipt_number,
        "fund_id": pd.fund_id,
        "fund_code": pd.fund.fund_code if pd.fund else None,
        "fund_name": pd.fund.name if pd.fund else None,
        "fund_total_value": str(pd.fund.total_value) if pd.fund else None,
        "member_id": pd.member_id,
        "member_code": pd.member.member_code if pd.member else None,
        "member_name": pd.member.full_name if pd.member else None,
        "deposit_date": pd.deposit_date.isoformat(),
        "amount": str(pd.amount),
        "payment_method": pd.payment_method,
        "notes": pd.notes,
        "given_by_user_id": pd.given_by_user_id,
        "given_by": pd.given_by,
        "signature_data": pd.signature_data,
        "proof_photo_data": pd.proof_photo_data,
        "created_at": pd.created_at.isoformat(),
    }


@router.get("")
def list_pre_deposits(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    fund_id: Optional[int] = Query(default=None),
    member_id: Optional[int] = Query(default=None),
):
    stmt = (
        select(PreDeposit)
        .options(selectinload(PreDeposit.fund), selectinload(PreDeposit.member))
        .order_by(PreDeposit.deposit_date.desc(), PreDeposit.id.desc())
    )
    if fund_id is not None:
        stmt = stmt.where(PreDeposit.fund_id == fund_id)
    if member_id is not None:
        stmt = stmt.where(PreDeposit.member_id == member_id)
    return [_pre_deposit_dict(pd) for pd in db.scalars(stmt).all()]


@router.get("/fund-members")
def list_fund_members_for_pre_deposit(
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=404, detail="Chit fund not found.")

    assignments = db.scalars(
        select(FundMember)
        .options(selectinload(FundMember.member))
        .where(FundMember.fund_id == fund_id, FundMember.status == "ACTIVE")
    ).all()

    totals_rows = db.execute(
        select(PreDeposit.member_id, func.coalesce(func.sum(PreDeposit.amount), 0))
        .where(PreDeposit.fund_id == fund_id)
        .group_by(PreDeposit.member_id)
    ).all()
    collected_by_member = {mid: Decimal(str(tot or "0.00")) for mid, tot in totals_rows}

    total_val = Decimal(fund.total_value)
    members_out = []
    for fm in assignments:
        if fm.member is None:
            continue
        collected = collected_by_member.get(fm.member_id, Decimal("0.00"))
        remaining = max(total_val - collected, Decimal("0.00"))
        members_out.append({
            "member_id": fm.member.id,
            "member_code": fm.member.member_code,
            "full_name": fm.member.full_name,
            "phone": fm.member.phone,
            "already_collected": str(collected),
            "remaining_allowed": str(remaining),
        })

    members_out.sort(key=lambda x: x["member_code"])
    return {
        "fund_id": fund.id,
        "fund_code": fund.fund_code,
        "fund_name": fund.name,
        "fund_total_value": str(total_val),
        "members": members_out,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_pre_deposit(
    body: PreDepositCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, body.fund_id)
    if fund is None:
        raise HTTPException(status_code=404, detail="Chit fund not found.")
    member = db.get(Member, body.member_id)
    if member is None:
        raise HTTPException(status_code=404, detail="Member not found.")

    assignment = db.scalar(
        select(FundMember).where(
            FundMember.fund_id == body.fund_id,
            FundMember.member_id == body.member_id,
            FundMember.status == "ACTIVE",
        )
    )
    if assignment is None:
        raise HTTPException(status_code=400, detail="Member is not actively assigned to this chit fund.")

    already_raw = db.scalar(
        select(func.coalesce(func.sum(PreDeposit.amount), 0)).where(
            PreDeposit.fund_id == body.fund_id,
            PreDeposit.member_id == body.member_id,
        )
    )
    already_collected = Decimal(str(already_raw or "0.00"))
    fund_total = Decimal(fund.total_value)
    remaining = max(fund_total - already_collected, Decimal("0.00"))

    if already_collected + body.amount > fund_total:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot record Rs. {body.amount}. Fund total is Rs. {fund_total}, "
                f"already collected Rs. {already_collected}, remaining allowed Rs. {remaining}."
            ),
        )

    giver_user_id: Optional[int] = None
    giver_name: Optional[str] = body.given_by.strip() if body.given_by else None
    if admin.allowed_pages is not None:
        giver_user_id = admin.id
        giver_name = (admin.full_name or admin.username).strip()
    elif body.given_by_user_id is not None:
        gu = db.get(User, body.given_by_user_id)
        if gu is not None:
            giver_user_id = gu.id
            if not giver_name:
                giver_name = (gu.full_name or gu.username).strip()

    rcpt = f"PRE-{body.deposit_date.strftime('%Y%m%d')}-{uuid.uuid4().hex[:8].upper()}"
    pd = PreDeposit(
        receipt_number=rcpt,
        fund_id=body.fund_id,
        member_id=body.member_id,
        deposit_date=body.deposit_date,
        amount=body.amount,
        payment_method=body.payment_method,
        notes=body.notes.strip() if body.notes else None,
        given_by_user_id=giver_user_id,
        given_by=giver_name,
        signature_data=body.signature_data if body.signature_data else None,
        proof_photo_data=body.proof_photo_data if body.proof_photo_data else None,
        created_by=admin.id,
    )
    db.add(pd)
    db.flush()
    record_audit(
        db,
        actor_user_id=admin.id,
        action="PRE_DEPOSIT_RECORDED",
        entity_type="PreDeposit",
        entity_id=pd.id,
        after_data={"receipt_number": pd.receipt_number, "fund_id": pd.fund_id, "member_id": pd.member_id, "amount": pd.amount},
    )
    db.commit()
    return {
        "id": pd.id,
        "receipt_number": pd.receipt_number,
        "fund_id": pd.fund_id,
        "fund_code": fund.fund_code,
        "fund_name": fund.name,
        "fund_total_value": str(fund.total_value),
        "member_id": pd.member_id,
        "member_code": member.member_code,
        "member_name": member.full_name,
        "deposit_date": pd.deposit_date.isoformat(),
        "amount": str(pd.amount),
        "payment_method": pd.payment_method,
        "notes": pd.notes,
        "given_by_user_id": pd.given_by_user_id,
        "given_by": pd.given_by,
        "signature_data": pd.signature_data,
        "proof_photo_data": pd.proof_photo_data,
        "created_at": pd.created_at.isoformat(),
    }


@router.delete("/{pre_deposit_id}")
def delete_pre_deposit(
    pre_deposit_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    pd = db.get(PreDeposit, pre_deposit_id)
    if pd is None:
        raise HTTPException(status_code=404, detail="Pre-deposit record not found.")
    db.delete(pd)
    db.commit()
    return {"message": "Pre-deposit deleted."}

