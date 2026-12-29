from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, insert, or_, select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.deps import require_admin
from app.models import ChitFund, FundInstallment, FundMember, Member, Payment, SourceDocument, User
from app.schemas import (
    AssignMemberRequest,
    ChitFundCreate,
    ChitFundOut,
    ChitFundUpdate,
    InstallmentInput,
    InstallmentOut,
)
from app.services.audit import record_audit

router = APIRouter(prefix="/admin", tags=["Admin - Dashboard & Funds"])


def _fund_to_out(db: Session, fund: ChitFund) -> ChitFundOut:
    assigned_count = db.scalar(
        select(func.count(FundMember.id)).where(
            FundMember.fund_id == fund.id, FundMember.status == "ACTIVE"
        )
    ) or 0
    inst_count = db.scalar(
        select(func.count(FundInstallment.id)).where(FundInstallment.fund_id == fund.id)
    ) or 0
    return ChitFundOut(
        id=fund.id,
        fund_code=fund.fund_code,
        name=fund.name,
        total_value=fund.total_value,
        member_limit=fund.member_limit,
        duration_months=fund.duration_months,
        start_date=fund.start_date,
        status=fund.status,
        description=fund.description,
        created_at=fund.created_at,
        updated_at=fund.updated_at,
        assigned_member_count=assigned_count,
        installments_count=inst_count,
    )


@router.get("/dashboard")
def admin_dashboard(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    total_active_funds = db.scalar(
        select(func.count(ChitFund.id)).where(ChitFund.status == "ACTIVE")
    ) or 0
    total_members = db.scalar(
        select(func.count(Member.id)).where(Member.status == "ACTIVE")
    ) or 0
    total_payment_entries = db.scalar(
        select(func.count(Payment.id)).where(Payment.status == "CONFIRMED")
    ) or 0

    total_collected_raw = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.status == "CONFIRMED")
    )
    total_collected = Decimal(str(total_collected_raw or "0.00"))

    # Calculate total pending reliably only for ACTIVE funds that have configured installments
    # and active assigned members: sum(installment_amount * active_members) - confirmed_payments_for_active_funds
    active_funds = db.scalars(select(ChitFund).where(ChitFund.status == "ACTIVE")).all()
    total_scheduled = Decimal("0.00")
    total_paid_on_active = Decimal("0.00")
    has_calculable_schedule = False

    for fund in active_funds:
        active_member_count = db.scalar(
            select(func.count(FundMember.id)).where(
                FundMember.fund_id == fund.id, FundMember.status == "ACTIVE"
            )
        ) or 0
        inst_sum_raw = db.scalar(
            select(func.coalesce(func.sum(FundInstallment.installment_amount), 0)).where(
                FundInstallment.fund_id == fund.id
            )
        )
        inst_sum = Decimal(str(inst_sum_raw or "0.00"))
        if inst_sum > Decimal("0.00") and active_member_count > 0:
            has_calculable_schedule = True
            total_scheduled += inst_sum * Decimal(active_member_count)
            paid_raw = db.scalar(
                select(func.coalesce(func.sum(Payment.amount), 0)).where(
                    Payment.fund_id == fund.id, Payment.status == "CONFIRMED"
                )
            )
            total_paid_on_active += Decimal(str(paid_raw or "0.00"))

    total_pending: Optional[str] = (
        str(max(total_scheduled - total_paid_on_active, Decimal("0.00")))
        if has_calculable_schedule
        else None
    )

    recent_funds = db.scalars(
        select(ChitFund).order_by(ChitFund.created_at.desc()).limit(5)
    ).all()
    recent_payments = db.scalars(
        select(Payment)
        .options(selectinload(Payment.fund), selectinload(Payment.member))
        .order_by(Payment.created_at.desc())
        .limit(8)
    ).all()

    return {
        "total_active_funds": total_active_funds,
        "total_registered_members": total_members,
        "total_payment_entries": total_payment_entries,
        "total_amount_collected": str(total_collected),
        "total_pending_amount": total_pending,
        "recent_funds": [
            ChitFundOut(
                id=f.id,
                fund_code=f.fund_code,
                name=f.name,
                total_value=f.total_value,
                member_limit=f.member_limit,
                duration_months=f.duration_months,
                start_date=f.start_date,
                status=f.status,
                description=f.description,
                created_at=f.created_at,
                updated_at=f.updated_at,
                assigned_member_count=0,
                installments_count=0,
            ).model_dump()
            for f in recent_funds
        ],
        "recent_payments": [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "fund_id": p.fund_id,
                "fund_name": p.fund.name if p.fund else None,
                "member_id": p.member_id,
                "member_name": p.member.full_name if p.member else None,
                "payment_date": p.payment_date.isoformat(),
                "amount": str(p.amount),
                "payment_method": p.payment_method,
                "status": p.status,
            }
            for p in recent_payments
        ],
    }


@router.get("/funds", response_model=list[ChitFundOut])
def list_funds(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
):
    stmt = select(ChitFund).order_by(ChitFund.created_at.desc())
    if status_filter:
        stmt = stmt.where(ChitFund.status == status_filter)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where((ChitFund.name.ilike(pattern)) | (ChitFund.fund_code.ilike(pattern)))
    funds = db.scalars(stmt).all()
    if not funds:
        return []
    fund_ids = [f.id for f in funds]
    member_counts = dict(
        db.execute(
            select(FundMember.fund_id, func.count(FundMember.id))
            .where(FundMember.fund_id.in_(fund_ids), FundMember.status == "ACTIVE")
            .group_by(FundMember.fund_id)
        ).all()
    )
    inst_counts = dict(
        db.execute(
            select(FundInstallment.fund_id, func.count(FundInstallment.id))
            .where(FundInstallment.fund_id.in_(fund_ids))
            .group_by(FundInstallment.fund_id)
        ).all()
    )
    return [
        ChitFundOut(
            id=f.id,
            fund_code=f.fund_code,
            name=f.name,
            total_value=f.total_value,
            member_limit=f.member_limit,
            duration_months=f.duration_months,
            start_date=f.start_date,
            status=f.status,
            description=f.description,
            created_at=f.created_at,
            updated_at=f.updated_at,
            assigned_member_count=member_counts.get(f.id, 0),
            installments_count=inst_counts.get(f.id, 0),
        )
        for f in funds
    ]


def _validate_installments(duration_months: int, installments: list[InstallmentInput]) -> None:
    seen_months: set[int] = set()
    for row in installments:
        if row.month_number > duration_months:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Month number {row.month_number} exceeds fund duration ({duration_months} months).",
            )
        if row.month_number in seen_months:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate month number {row.month_number} in schedule.",
            )
        seen_months.add(row.month_number)


@router.post("/funds", response_model=ChitFundOut, status_code=status.HTTP_201_CREATED)
def create_fund(
    body: ChitFundCreate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    code = body.fund_code.strip().upper()
    name_clean = body.name.strip()
    dup = db.scalar(
        select(ChitFund).where(
            or_(ChitFund.fund_code == code, func.lower(ChitFund.name) == name_clean.lower())
        )
    )
    if dup:
        if dup.fund_code == code:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Fund code '{code}' already exists.",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Fund name '{name_clean}' already exists.",
        )
    _validate_installments(body.duration_months, body.installments)

    fund = ChitFund(
        fund_code=code,
        name=name_clean,
        total_value=body.total_value,
        member_limit=body.member_limit,
        duration_months=body.duration_months,
        start_date=body.start_date,
        status=body.status,
        description=body.description,
    )
    db.add(fund)
    db.flush()

    if body.installments:
        db.execute(
            insert(FundInstallment),
            [
                {
                    "fund_id": fund.id,
                    "month_number": row.month_number,
                    "due_date": row.due_date,
                    "installment_amount": row.installment_amount,
                    "discount_amount": row.discount_amount,
                    "prize_amount": row.prize_amount,
                }
                for row in body.installments
            ],
        )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_CREATED",
        entity_type="ChitFund",
        entity_id=fund.id,
        after_data={
            "fund_code": fund.fund_code,
            "name": fund.name,
            "total_value": fund.total_value,
            "member_limit": fund.member_limit,
            "duration_months": fund.duration_months,
            "status": fund.status,
        },
    )
    db.commit()
    return ChitFundOut(
        id=fund.id,
        fund_code=fund.fund_code,
        name=fund.name,
        total_value=fund.total_value,
        member_limit=fund.member_limit,
        duration_months=fund.duration_months,
        start_date=fund.start_date,
        status=fund.status,
        description=fund.description,
        created_at=fund.created_at,
        updated_at=fund.updated_at,
        assigned_member_count=0,
    )


@router.delete("/funds/{fund_id}")
def delete_fund(
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")

    payment_count = db.scalar(
        select(func.count(Payment.id)).where(Payment.fund_id == fund_id)
    ) or 0
    if payment_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete chit fund with existing payment records. Archive the fund instead.",
        )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_DELETED",
        entity_type="ChitFund",
        entity_id=fund.id,
        before_data={"fund_code": fund.fund_code, "name": fund.name, "status": fund.status},
    )
    db.execute(delete(FundInstallment).where(FundInstallment.fund_id == fund_id))
    db.execute(delete(FundMember).where(FundMember.fund_id == fund_id))
    db.execute(delete(ChitFund).where(ChitFund.id == fund_id))
    db.commit()
    return {"message": f"Chit fund '{fund.fund_code}' deleted."}


@router.get("/funds/{fund_id}")
def get_fund_details(
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")

    installments = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id == fund_id)
        .order_by(FundInstallment.month_number)
    ).all()

    assignments = db.scalars(
        select(FundMember)
        .where(FundMember.fund_id == fund_id, FundMember.status == "ACTIVE")
        .order_by(FundMember.joined_at)
    ).all()

    total_collected = db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.fund_id == fund_id, Payment.status == "CONFIRMED"
        )
    )

    docs = db.scalars(
        select(SourceDocument)
        .where(SourceDocument.fund_id == fund_id)
        .order_by(SourceDocument.uploaded_at.desc())
    ).all()

    return {
        "fund": _fund_to_out(db, fund).model_dump(),
        "installments": [InstallmentOut.model_validate(i).model_dump() for i in installments],
        "assigned_members": [
            {
                "assignment_id": fm.id,
                "member_id": fm.member.id,
                "member_code": fm.member.member_code,
                "full_name": fm.member.full_name,
                "phone": fm.member.phone,
                "status": fm.member.status,
                "joined_at": fm.joined_at.isoformat(),
            }
            for fm in assignments
        ],
        "total_collected": str(Decimal(str(total_collected or "0.00"))),
        "source_documents": [
            {
                "id": d.id,
                "document_type": d.document_type,
                "original_filename": d.original_filename,
                "uploaded_at": d.uploaded_at.isoformat(),
            }
            for d in docs
        ],
    }


@router.patch("/funds/{fund_id}", response_model=ChitFundOut)
def update_fund(
    fund_id: int,
    body: ChitFundUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")

    before = {
        "name": fund.name,
        "total_value": fund.total_value,
        "member_limit": fund.member_limit,
        "duration_months": fund.duration_months,
        "status": fund.status,
    }
    if body.name is not None:
        name_clean = body.name.strip()
        dup_name = db.scalar(
            select(ChitFund).where(func.lower(ChitFund.name) == name_clean.lower(), ChitFund.id != fund_id)
        )
        if dup_name is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Fund name '{name_clean}' already exists.",
            )
    if body.member_limit is not None:
        current_assigned = db.scalar(
            select(func.count(FundMember.id)).where(
                FundMember.fund_id == fund_id, FundMember.status == "ACTIVE"
            )
        ) or 0
        if body.member_limit < current_assigned:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot reduce member_limit below currently assigned members ({current_assigned}).",
            )

    for field in ("name", "total_value", "member_limit", "duration_months", "start_date", "status", "description"):
        val = getattr(body, field)
        if val is not None:
            setattr(fund, field, val.strip() if isinstance(val, str) else val)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_UPDATED",
        entity_type="ChitFund",
        entity_id=fund.id,
        before_data=before,
        after_data={
            "name": fund.name,
            "total_value": fund.total_value,
            "member_limit": fund.member_limit,
            "duration_months": fund.duration_months,
            "status": fund.status,
        },
    )
    db.commit()
    db.refresh(fund)
    return _fund_to_out(db, fund)


@router.delete("/funds/{fund_id}")
def delete_fund(
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")

    payment_count = db.scalar(
        select(func.count(Payment.id)).where(Payment.fund_id == fund_id)
    ) or 0
    if payment_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete chit fund with existing payment records. Archive the fund instead.",
        )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_DELETED",
        entity_type="ChitFund",
        entity_id=fund.id,
        before_data={"fund_code": fund.fund_code, "name": fund.name, "status": fund.status},
    )
    db.execute(delete(FundInstallment).where(FundInstallment.fund_id == fund_id))
    db.execute(delete(FundMember).where(FundMember.fund_id == fund_id))
    db.execute(delete(ChitFund).where(ChitFund.id == fund_id))
    db.commit()
    return {"message": f"Chit fund '{fund.fund_code}' deleted."}


@router.put("/funds/{fund_id}/installments", response_model=list[InstallmentOut])
def upsert_fund_installments(
    fund_id: int,
    installments: list[InstallmentInput],
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")
    _validate_installments(fund.duration_months, installments)

    existing_rows = {
        row.month_number: row
        for row in db.scalars(
            select(FundInstallment).where(FundInstallment.fund_id == fund_id)
        ).all()
    }
    incoming_months = {r.month_number for r in installments}

    # Prevent deleting an installment that already has payments
    for month_num, row in existing_rows.items():
        if month_num not in incoming_months:
            has_payments = db.scalar(
                select(func.count(Payment.id)).where(Payment.installment_id == row.id)
            ) or 0
            if has_payments > 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Cannot remove month {month_num} because payments are linked to it.",
                )
            db.delete(row)

    for row in installments:
        if row.month_number in existing_rows:
            existing = existing_rows[row.month_number]
            existing.due_date = row.due_date
            existing.installment_amount = row.installment_amount
            existing.discount_amount = row.discount_amount
            existing.prize_amount = row.prize_amount
        else:
            db.add(
                FundInstallment(
                    fund_id=fund_id,
                    month_number=row.month_number,
                    due_date=row.due_date,
                    installment_amount=row.installment_amount,
                    discount_amount=row.discount_amount,
                    prize_amount=row.prize_amount,
                )
            )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_SCHEDULE_UPDATED",
        entity_type="ChitFund",
        entity_id=fund_id,
        after_data={"installment_count": len(installments)},
    )
    db.commit()

    updated = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id == fund_id)
        .order_by(FundInstallment.month_number)
    ).all()
    return [InstallmentOut.model_validate(i) for i in updated]


@router.post("/funds/{fund_id}/members", status_code=status.HTTP_201_CREATED)
def assign_member_to_fund(
    fund_id: int,
    body: AssignMemberRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")
    member = db.get(Member, body.member_id)
    if member is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")
    if member.status != "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot assign an inactive member to a fund.",
        )

    existing = db.scalar(
        select(FundMember).where(
            FundMember.fund_id == fund_id, FundMember.member_id == body.member_id
        )
    )
    if existing is not None and existing.status == "ACTIVE":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Member is already assigned to this fund.",
        )

    active_count = db.scalar(
        select(func.count(FundMember.id)).where(
            FundMember.fund_id == fund_id, FundMember.status == "ACTIVE"
        )
    ) or 0
    if active_count >= fund.member_limit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Fund member limit ({fund.member_limit}) reached. Increase member_limit explicitly if needed.",
        )

    if existing is not None:
        existing.status = "ACTIVE"
        assignment = existing
    else:
        assignment = FundMember(fund_id=fund_id, member_id=body.member_id, status="ACTIVE")
        db.add(assignment)
        db.flush()

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_MEMBER_ASSIGNED",
        entity_type="FundMember",
        entity_id=assignment.id,
        after_data={"fund_id": fund_id, "member_id": body.member_id},
    )
    db.commit()
    return {"message": "Member assigned to fund.", "assignment_id": assignment.id}


@router.delete("/funds/{fund_id}/members/{member_id}")
def remove_member_from_fund(
    fund_id: int,
    member_id: int,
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
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Active assignment not found.")

    # Soft-remove assignment so historical payment records remain intact
    assignment.status = "REMOVED"
    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_MEMBER_REMOVED",
        entity_type="FundMember",
        entity_id=assignment.id,
        before_data={"fund_id": fund_id, "member_id": member_id, "status": "ACTIVE"},
        after_data={"fund_id": fund_id, "member_id": member_id, "status": "REMOVED"},
    )
    db.commit()
    return {"message": "Member assignment removed. Historical payment records preserved."}

