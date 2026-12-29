from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, insert, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import require_admin
from app.models import (
    ChitFund,
    FundInstallment,
    FundMember,
    ImportBatch,
    Member,
    Payment,
    SourceDocument,
    User,
)
from app.schemas import ConfirmLedgerImportRequest, ConfirmScheduleImportRequest, ImportBatchOut
from app.services.audit import record_audit
from app.services.finance import generate_receipt_number
from app.services.ocr import extract_fund_schedule, extract_payment_ledger
from app.services.storage import resolve_document_path, validate_and_save_image

router = APIRouter(prefix="/admin", tags=["Admin - Photo Imports & Documents"])


@router.post("/imports/fund-schedule", response_model=ImportBatchOut, status_code=status.HTTP_201_CREATED)
def upload_fund_schedule_image(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    file: UploadFile = File(...),
):
    try:
        storage_key, original_name, mime_type, file_size = validate_and_save_image(file)
        extracted = extract_fund_schedule(resolve_document_path(storage_key))

        doc = SourceDocument(
            document_type="FUND_SCHEDULE",
            storage_key=storage_key,
            original_filename=original_name,
            mime_type=mime_type,
            file_size=file_size,
            uploaded_by=admin.id,
        )
        db.add(doc)
        db.flush()

        batch = ImportBatch(
            source_document_id=doc.id,
            batch_type="FUND_SCHEDULE",
            status="NEEDS_REVIEW",
            extracted_data=extracted,
        )
        db.add(batch)
        db.flush()

        record_audit(
            db,
            actor_user_id=admin.id,
            action="IMPORT_BATCH_CREATED",
            entity_type="ImportBatch",
            entity_id=batch.id,
            after_data={"batch_type": "FUND_SCHEDULE", "source_document_id": doc.id},
        )
        db.commit()
        db.refresh(batch)
        return ImportBatchOut(
            id=batch.id,
            source_document_id=batch.source_document_id,
            batch_type=batch.batch_type,
            status=batch.status,
            extracted_data=batch.extracted_data,
            reviewed_by=batch.reviewed_by,
            reviewed_at=batch.reviewed_at,
            created_at=batch.created_at,
        )
    except HTTPException:
        raise
    except Exception as exc:
        try:
            db.rollback()
        except Exception:
            pass
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Schedule upload failed ({type(exc).__name__}): {exc}",
        ) from exc


@router.post("/imports/payment-ledger", response_model=ImportBatchOut, status_code=status.HTTP_201_CREATED)
def upload_payment_ledger_image(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    file: UploadFile = File(...),
    fund_id: Optional[int] = Form(default=None),
    member_id: Optional[int] = Form(default=None),
):
    if fund_id is not None and db.get(ChitFund, fund_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")
    if member_id is not None and db.get(Member, member_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not found.")

    storage_key, original_name, mime_type, file_size = validate_and_save_image(file)
    extracted = extract_payment_ledger(resolve_document_path(storage_key))
    extracted["fund_id"] = fund_id
    extracted["member_id"] = member_id

    doc = SourceDocument(
        fund_id=fund_id,
        member_id=member_id,
        document_type="PAYMENT_LEDGER",
        storage_key=storage_key,
        original_filename=original_name,
        mime_type=mime_type,
        file_size=file_size,
        uploaded_by=admin.id,
    )
    db.add(doc)
    db.flush()

    batch = ImportBatch(
        source_document_id=doc.id,
        batch_type="PAYMENT_LEDGER",
        status="NEEDS_REVIEW",
        extracted_data=extracted,
    )
    db.add(batch)
    db.flush()

    record_audit(
        db,
        actor_user_id=admin.id,
        action="IMPORT_BATCH_CREATED",
        entity_type="ImportBatch",
        entity_id=batch.id,
        after_data={
            "batch_type": "PAYMENT_LEDGER",
            "source_document_id": doc.id,
            "fund_id": fund_id,
            "member_id": member_id,
        },
    )
    db.commit()
    db.refresh(batch)
    return ImportBatchOut(
        id=batch.id,
        source_document_id=batch.source_document_id,
        batch_type=batch.batch_type,
        status=batch.status,
        extracted_data=batch.extracted_data,
        reviewed_by=batch.reviewed_by,
        reviewed_at=batch.reviewed_at,
        created_at=batch.created_at,
    )


@router.get("/imports", response_model=list[ImportBatchOut])
def list_import_batches(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    batches = db.scalars(select(ImportBatch).order_by(ImportBatch.created_at.desc())).all()
    return [
        ImportBatchOut(
            id=b.id,
            source_document_id=b.source_document_id,
            batch_type=b.batch_type,
            status=b.status,
            extracted_data=b.extracted_data,
            reviewed_by=b.reviewed_by,
            reviewed_at=b.reviewed_at,
            created_at=b.created_at,
        )
        for b in batches
    ]


@router.get("/imports/{batch_id}", response_model=ImportBatchOut)
def get_import_batch(
    batch_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import batch not found.")
    return ImportBatchOut(
        id=batch.id,
        source_document_id=batch.source_document_id,
        batch_type=batch.batch_type,
        status=batch.status,
        extracted_data=batch.extracted_data,
        reviewed_by=batch.reviewed_by,
        reviewed_at=batch.reviewed_at,
        created_at=batch.created_at,
    )


@router.post("/imports/{batch_id}/confirm-schedule")
def confirm_schedule_import(
    batch_id: int,
    body: ConfirmScheduleImportRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import batch not found.")
    if batch.batch_type != "FUND_SCHEDULE":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Batch is not a fund schedule import.")
    if batch.status == "CONFIRMED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Import batch is already confirmed.")

    code = body.fund_code.strip().upper()
    if db.scalar(select(ChitFund).where(ChitFund.fund_code == code)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Fund code '{code}' already exists.")
    name_clean = body.name.strip()
    if db.scalar(select(ChitFund).where(func.lower(ChitFund.name) == name_clean.lower())):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Fund name '{name_clean}' already exists.")

    seen: set[int] = set()
    for row in body.installments:
        if row.month_number > body.duration_months:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Month {row.month_number} exceeds duration ({body.duration_months}).",
            )
        if row.month_number in seen:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate month number {row.month_number}.",
            )
        seen.add(row.month_number)

    fund = ChitFund(
        fund_code=code,
        name=body.name.strip(),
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

    doc = db.get(SourceDocument, batch.source_document_id)
    if doc is not None:
        doc.fund_id = fund.id

    batch.status = "CONFIRMED"
    batch.reviewed_by = admin.id
    batch.reviewed_at = datetime.now(timezone.utc)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="FUND_SCHEDULE_IMPORT_CONFIRMED",
        entity_type="ImportBatch",
        entity_id=batch.id,
        after_data={"fund_id": fund.id, "fund_code": fund.fund_code, "installments": len(body.installments)},
    )
    db.commit()
    return {"message": "Fund schedule confirmed and saved.", "fund_id": fund.id, "batch_id": batch.id}


@router.post("/imports/{batch_id}/confirm-ledger")
def confirm_ledger_import(
    batch_id: int,
    body: ConfirmLedgerImportRequest,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import batch not found.")
    if batch.batch_type != "PAYMENT_LEDGER":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Batch is not a payment ledger import.")
    if batch.status == "CONFIRMED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Import batch is already confirmed.")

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

    selected_rows = [r for r in body.rows if r.selected]
    if not selected_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one verified row to save.",
        )

    installments_by_month = {
        inst.month_number: inst
        for inst in db.scalars(
            select(FundInstallment).where(FundInstallment.fund_id == body.fund_id)
        ).all()
    }

    created_receipts: list[str] = []
    for row in selected_rows:
        inst = installments_by_month.get(row.month_number)
        if inst is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Month {row.month_number} does not exist in fund schedule.",
            )

        # Duplicate check against existing CONFIRMED payments
        duplicate = db.scalar(
            select(Payment).where(
                Payment.fund_id == body.fund_id,
                Payment.member_id == body.member_id,
                Payment.installment_id == inst.id,
                Payment.payment_date == row.payment_date,
                Payment.amount == row.amount,
                Payment.status == "CONFIRMED",
            )
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Duplicate payment detected for month {row.month_number} on {row.payment_date} (receipt {duplicate.receipt_number}).",
            )

        already_paid_raw = db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.fund_id == body.fund_id,
                Payment.member_id == body.member_id,
                Payment.installment_id == inst.id,
                Payment.status == "CONFIRMED",
            )
        )
        already_paid = Decimal(str(already_paid_raw or "0.00"))
        if Decimal(inst.installment_amount) > Decimal("0.00") and already_paid >= Decimal(inst.installment_amount):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Month {row.month_number} is already fully paid.",
            )

        rcpt = generate_receipt_number(row.payment_date)
        db.add(
            Payment(
                receipt_number=rcpt,
                fund_id=body.fund_id,
                member_id=body.member_id,
                installment_id=inst.id,
                payment_date=row.payment_date,
                amount=row.amount,
                payment_method=row.payment_method,
                reference_number=row.reference_number,
                status="CONFIRMED",
                import_batch_id=batch.id,
                notes=row.notes,
                created_by=admin.id,
            )
        )
        created_receipts.append(rcpt)

    doc = db.get(SourceDocument, batch.source_document_id)
    if doc is not None:
        doc.fund_id = body.fund_id
        doc.member_id = body.member_id

    batch.status = "CONFIRMED"
    batch.reviewed_by = admin.id
    batch.reviewed_at = datetime.now(timezone.utc)

    record_audit(
        db,
        actor_user_id=admin.id,
        action="PAYMENT_LEDGER_IMPORT_CONFIRMED",
        entity_type="ImportBatch",
        entity_id=batch.id,
        after_data={
            "fund_id": body.fund_id,
            "member_id": body.member_id,
            "saved_count": len(created_receipts),
            "receipts": created_receipts,
        },
    )
    db.commit()
    return {
        "message": f"Saved {len(created_receipts)} confirmed payment(s).",
        "receipts": created_receipts,
        "batch_id": batch.id,
    }


@router.post("/imports/{batch_id}/reject")
def reject_import_batch(
    batch_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import batch not found.")
    if batch.status == "CONFIRMED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Confirmed batch cannot be rejected.")
    batch.status = "REJECTED"
    batch.reviewed_by = admin.id
    batch.reviewed_at = datetime.now(timezone.utc)
    record_audit(
        db,
        actor_user_id=admin.id,
        action="IMPORT_BATCH_REJECTED",
        entity_type="ImportBatch",
        entity_id=batch.id,
    )
    db.commit()
    return {"message": "Import batch rejected."}


@router.get("/documents/{document_id}")
def get_private_document(
    document_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    doc = db.get(SourceDocument, document_id)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    file_path = resolve_document_path(doc.storage_key)
    return FileResponse(path=file_path, media_type=doc.mime_type, filename=doc.original_filename)

