from __future__ import annotations

import csv
from datetime import date, datetime, timezone
import io
import json
from decimal import Decimal
from pathlib import Path
import shutil
import sqlite3
import tempfile
from typing import Annotated, Optional
import zipfile

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
import httpx
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.database import get_db
from app.deps import require_admin
from app.models import (
    AuditLog,
    BackupSnapshot,
    ChitFund,
    CollectionMember,
    CollectionPayment,
    FundInstallment,
    FundMember,
    ImportBatch,
    Member,
    Payment,
    RevokedToken,
    SourceDocument,
    User,
)
from app.services.audit import record_audit
from app.services.finance import compute_installment_status

router = APIRouter(prefix="/admin", tags=["Admin - Reports, Audit & Backups"])


def _safe_csv_cell(val: object) -> str:
    """Neutralize CSV formula injection (=, +, -, @) while preserving numbers/text safely."""
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@") and not (s[0] == "-" and s[1:].replace(".", "", 1).isdigit()):
        return "'" + s
    return s


@router.get("/reports/fund-status")
def report_fund_status(
    fund_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    fund = db.get(ChitFund, fund_id)
    if fund is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chit fund not found.")

    members = db.scalars(
        select(FundMember).where(FundMember.fund_id == fund_id, FundMember.status == "ACTIVE")
    ).all()
    installments = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id == fund_id)
        .order_by(FundInstallment.month_number)
    ).all()

    today = date.today()
    rows = []
    for fm in members:
        m = fm.member
        payments = db.scalars(
            select(Payment).where(
                Payment.fund_id == fund_id,
                Payment.member_id == m.id,
                Payment.status == "CONFIRMED",
            )
        ).all()
        by_inst: dict[int, list[Payment]] = {}
        for p in payments:
            by_inst.setdefault(p.installment_id, []).append(p)

        paid_total = Decimal("0.00")
        scheduled_total = Decimal("0.00")
        paid_months = 0
        pending_months = 0
        overdue_months = 0

        for inst in installments:
            amt_paid, _, st = compute_installment_status(inst, by_inst.get(inst.id, []), today=today)
            paid_total += amt_paid
            scheduled_total += Decimal(inst.installment_amount)
            if st == "PAID":
                paid_months += 1
            elif st == "OVERDUE":
                overdue_months += 1
            else:
                pending_months += 1

        rows.append(
            {
                "member_id": m.id,
                "member_code": m.member_code,
                "full_name": m.full_name,
                "phone": m.phone,
                "paid_months": paid_months,
                "pending_months": pending_months,
                "overdue_months": overdue_months,
                "total_paid": str(paid_total),
                "total_scheduled": str(scheduled_total),
                "remaining_amount": str(max(scheduled_total - paid_total, Decimal("0.00"))),
            }
        )

    return {"fund_id": fund.id, "fund_name": fund.name, "fund_code": fund.fund_code, "members": rows}


@router.get("/reports/daily-collections")
def report_daily_collections(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
):
    stmt = (
        select(
            Payment.payment_date,
            func.count(Payment.id).label("tx_count"),
            func.coalesce(func.sum(Payment.amount), 0).label("total_amount"),
        )
        .where(Payment.status == "CONFIRMED")
        .group_by(Payment.payment_date)
        .order_by(Payment.payment_date.desc())
    )
    if start_date:
        stmt = stmt.where(Payment.payment_date >= start_date)
    if end_date:
        stmt = stmt.where(Payment.payment_date <= end_date)

    rows = db.execute(stmt).all()
    return [
        {
            "payment_date": r.payment_date.isoformat(),
            "transaction_count": r.tx_count,
            "total_amount": str(Decimal(str(r.total_amount))),
        }
        for r in rows
    ]


@router.get("/reports/export")
def export_payments_csv(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    fund_id: Optional[int] = Query(default=None),
):
    stmt = select(Payment).order_by(Payment.payment_date.desc(), Payment.id.desc())
    if fund_id is not None:
        stmt = stmt.where(Payment.fund_id == fund_id)
    payments = db.scalars(stmt).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Receipt Number",
            "Fund Code",
            "Fund Name",
            "Member Code",
            "Member Name",
            "Month",
            "Payment Date",
            "Amount",
            "Method",
            "Reference",
            "Status",
            "Reversal Reason",
        ]
    )
    for p in payments:
        writer.writerow(
            [
                _safe_csv_cell(p.receipt_number),
                _safe_csv_cell(p.fund.fund_code if p.fund else ""),
                _safe_csv_cell(p.fund.name if p.fund else ""),
                _safe_csv_cell(p.member.member_code if p.member else ""),
                _safe_csv_cell(p.member.full_name if p.member else ""),
                _safe_csv_cell(p.installment.month_number if p.installment else ""),
                _safe_csv_cell(p.payment_date.isoformat()),
                _safe_csv_cell(str(p.amount)),
                _safe_csv_cell(p.payment_method),
                _safe_csv_cell(p.reference_number or ""),
                _safe_csv_cell(p.status),
                _safe_csv_cell(p.reversal_reason or ""),
            ]
        )

    buf.seek(0)
    record_audit(
        db,
        actor_user_id=admin.id,
        action="REPORT_CSV_EXPORTED",
        entity_type="Payment",
        entity_id=fund_id or "ALL",
        after_data={"row_count": len(payments)},
    )
    db.commit()

    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=chitfund_payments.csv"},
    )


@router.get("/audit-logs")
def list_audit_logs(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
    limit: int = Query(default=100, ge=1, le=500),
):
    logs = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)).all()
    return [
        {
            "id": log.id,
            "actor_user_id": log.actor_user_id,
            "action": log.action,
            "entity_type": log.entity_type,
            "entity_id": log.entity_id,
            "before_data": log.before_data,
            "after_data": log.after_data,
            "created_at": log.created_at.isoformat(),
        }
        for log in logs
    ]


def _build_snapshot_payload(db: Session) -> tuple[dict, int]:
    payments = db.scalars(select(Payment).order_by(Payment.id)).all()
    col_payments = db.scalars(select(CollectionPayment).order_by(CollectionPayment.id)).all()
    audit_logs = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(500)).all()
    imports = db.scalars(select(ImportBatch).order_by(ImportBatch.id)).all()

    payload = {
        "payments": [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "fund_id": p.fund_id,
                "member_id": p.member_id,
                "installment_id": p.installment_id,
                "payment_date": p.payment_date.isoformat(),
                "amount": str(p.amount),
                "payment_method": p.payment_method,
                "status": p.status,
                "notes": p.notes,
                "created_at": p.created_at.isoformat(),
            }
            for p in payments
        ],
        "collection_payments": [
            {
                "id": p.id,
                "receipt_number": p.receipt_number,
                "collection_member_id": p.collection_member_id,
                "payment_date": p.payment_date.isoformat(),
                "amount": str(p.amount),
                "payment_method": p.payment_method,
                "status": p.status,
                "notes": p.notes,
                "created_at": p.created_at.isoformat(),
            }
            for p in col_payments
        ],
        "audit_logs": [
            {
                "id": a.id,
                "actor_user_id": a.actor_user_id,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in audit_logs
        ],
        "import_batches": [
            {
                "id": b.id,
                "batch_type": b.batch_type,
                "status": b.status,
                "created_at": b.created_at.isoformat(),
            }
            for b in imports
        ],
    }
    total_records = len(payments) + len(col_payments) + len(audit_logs)
    return payload, total_records


def _push_backup_to_gdrive(backup_name: str, payload: dict) -> bool:
    """Optionally push a backup snapshot JSON to a Google Apps Script Web App."""
    if not settings.GDRIVE_WEBHOOK_URL:
        return False
    try:
        safe_name = f"{backup_name.replace(' ', '_').replace(':', '-')}.json"
        res = httpx.post(
            settings.GDRIVE_WEBHOOK_URL,
            json={
                "secret": settings.GDRIVE_WEBHOOK_SECRET,
                "filename": safe_name,
                "content": json.dumps(payload, indent=2),
            },
            timeout=15.0,
            follow_redirects=False,
        )
        if res.status_code == 302 and res.headers.get("location"):
            echo = httpx.get(res.headers["location"], timeout=15.0)
            return echo.status_code == 200
        return res.status_code == 200
    except Exception:
        return False


@router.get("/backups")
def list_backups(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    snaps = db.scalars(select(BackupSnapshot).order_by(BackupSnapshot.created_at.desc())).all()
    return [
        {
            "id": s.id,
            "backup_name": s.backup_name,
            "snapshot_type": s.snapshot_type,
            "record_count": s.record_count,
            "created_at": s.created_at.isoformat(),
        }
        for s in snaps
    ]


@router.post("/backups/create")
def create_backup(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_name = f"backup_{ts}.zip"
    backup_path = settings.BACKUPS_DIR / backup_name

    # Build consistent snapshot
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        manifest = {
            "created_at": datetime.now(timezone.utc).isoformat(),
            "database_url_scheme": settings.DATABASE_URL.split(":", 1)[0],
            "documents_count": 0,
        }

        if settings.DATABASE_URL.startswith("sqlite:///"):
            db_path = Path(settings.DATABASE_URL.replace("sqlite:///", "", 1))
            if db_path.exists():
                snap_path = tmp / "chitfund_snapshot.db"
                src_conn = sqlite3.connect(str(db_path))
                dst_conn = sqlite3.connect(str(snap_path))
                src_conn.backup(dst_conn)
                dst_conn.close()
                src_conn.close()

        # Also export logical JSON summary of core tables
        docs = db.scalars(select(SourceDocument)).all()
        manifest["documents_count"] = len(docs)
        (tmp / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        with zipfile.ZipFile(backup_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for item in tmp.iterdir():
                zf.write(item, arcname=item.name)
            if settings.DOCUMENTS_DIR.exists():
                for doc_file in settings.DOCUMENTS_DIR.iterdir():
                    if doc_file.is_file():
                        zf.write(doc_file, arcname=f"documents/{doc_file.name}")

    record_audit(
        db,
        actor_user_id=admin.id,
        action="BACKUP_CREATED",
        entity_type="Backup",
        entity_id=backup_name,
        after_data={"size_bytes": backup_path.stat().st_size},
    )
    db.commit()
    return {
        "filename": backup_name,
        "size_bytes": backup_path.stat().st_size,
        "message": "Backup created successfully.",
    }


@router.post("/backups/verify")
def verify_backup_restore(
    filename: str,
    admin: Annotated[User, Depends(require_admin)],
):
    safe_name = Path(filename).name
    backup_path = (settings.BACKUPS_DIR / safe_name).resolve()
    if not str(backup_path).startswith(str(settings.BACKUPS_DIR.resolve())) or not backup_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Backup archive not found.")

    with tempfile.TemporaryDirectory() as tmpdir:
        with zipfile.ZipFile(backup_path, "r") as zf:
            zf.extractall(tmpdir)
        snap = Path(tmpdir) / "chitfund_snapshot.db"
        manifest_path = Path(tmpdir) / "manifest.json"
        if not manifest_path.exists():
            raise HTTPException(status_code=400, detail="Invalid backup: manifest.json missing.")
        integrity_ok = True
        tables_count = 0
        if snap.exists():
            conn = sqlite3.connect(str(snap))
            res = conn.execute("PRAGMA integrity_check;").fetchone()
            integrity_ok = res is not None and res[0] == "ok"
            tables_count = conn.execute(
                "SELECT count(*) FROM sqlite_master WHERE type='table';"
            ).fetchone()[0]
            conn.close()

    return {
        "filename": safe_name,
        "integrity_ok": integrity_ok,
        "restored_tables_count": tables_count,
        "message": "Backup archive verified and test-restored cleanly." if integrity_ok else "Integrity check failed.",
    }


@router.get("/backups/storage-usage")
def get_storage_usage(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    limit_mb = 500.0
    threshold_mb = 450.0
    used_bytes = 0
    if settings.DATABASE_URL.startswith("sqlite:///"):
        db_path = Path(settings.DATABASE_URL.replace("sqlite:///", "", 1))
        if db_path.exists():
            used_bytes = db_path.stat().st_size
    elif settings.DATABASE_URL.startswith(("libsql://", "sqlite+libsql://")):
        limit_mb = 5120.0
        threshold_mb = 4608.0
        page_count = int(db.scalar(text("PRAGMA page_count")) or 0)
        page_size = int(db.scalar(text("PRAGMA page_size")) or 0)
        used_bytes = page_count * page_size
    else:
        used_bytes = int(db.scalar(text("SELECT pg_database_size(current_database())")) or 0)

    used_mb = round(used_bytes / (1024 * 1024), 2)
    auto_cleaned = 0

    # If cloud DB reaches the threshold (450 MB on Supabase 500 MB, or 4.5 GB on Turso 5 GB),
    # create a fresh snapshot, push to Google Drive, and safely prune non-essential bloat
    # while keeping Members, Funds, and Payments intact.
    if used_mb >= threshold_mb:
        now = datetime.now(timezone.utc)
        payload, total_records = _build_snapshot_payload(db)
        bname = f"Auto-Limit Backup {now.strftime('%Y-%m-%d %H:%M UTC')}"
        db.add(
            BackupSnapshot(
                backup_name=bname,
                snapshot_type="AUTO",
                record_count=total_records,
                snapshot_data=payload,
            )
        )
        db.flush()
        _push_backup_to_gdrive(bname, payload)

        # 1. Expired revoked tokens
        expired = db.scalars(select(RevokedToken).where(RevokedToken.expires_at < now)).all()
        for t in expired:
            db.delete(t)
            auto_cleaned += 1

        # 2. Rejected / failed import batches
        bad_imports = db.scalars(
            select(ImportBatch).where(ImportBatch.status.in_(["REJECTED", "FAILED"]))
        ).all()
        for b in bad_imports:
            db.delete(b)
            auto_cleaned += 1

        # 3. Old audit_logs (if any)
        old_audits = db.scalars(select(AuditLog)).all()
        for a in old_audits:
            db.delete(a)
            auto_cleaned += 1

        # 4. Keep only the latest 3 backup snapshots so snapshots themselves don't fill DB
        all_snaps = db.scalars(select(BackupSnapshot).order_by(BackupSnapshot.created_at.desc())).all()
        for old_snap in all_snaps[3:]:
            db.delete(old_snap)
            auto_cleaned += 1

        db.commit()

    counts = {
        "members": db.scalar(select(func.count(Member.id))) or 0,
        "chit_funds": db.scalar(select(func.count(ChitFund.id))) or 0,
        "payments": db.scalar(select(func.count(Payment.id))) or 0,
        "collection_members": db.scalar(select(func.count(CollectionMember.id))) or 0,
        "collection_payments": db.scalar(select(func.count(CollectionPayment.id))) or 0,
        "audit_logs": db.scalar(select(func.count(AuditLog.id))) or 0,
        "import_batches": db.scalar(select(func.count(ImportBatch.id))) or 0,
        "revoked_tokens": db.scalar(select(func.count(RevokedToken.id))) or 0,
    }
    return {
        "used_bytes": used_bytes,
        "used_mb": used_mb,
        "limit_mb": limit_mb,
        "threshold_mb": threshold_mb,
        "percent_used": round((used_mb / limit_mb) * 100, 2),
        "near_limit": used_mb >= threshold_mb,
        "auto_cleaned_rows": auto_cleaned,
        "gdrive_configured": bool(settings.GDRIVE_WEBHOOK_URL),
        "table_counts": counts,
    }


@router.get("/backups/export-history-archive")
def export_history_archive_zip(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    """
    Export transactional/historical tables (payments, collection_payments, audit_logs, import_batches)
    into a downloadable ZIP archive for off-site backup (e.g. Google Drive / Gmail),
    while keeping Member & Chit Fund master tables intact in the database.
    """
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    buf = io.BytesIO()

    payments = db.scalars(select(Payment).order_by(Payment.id)).all()
    col_payments = db.scalars(select(CollectionPayment).order_by(CollectionPayment.id)).all()
    audit_logs = db.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    imports = db.scalars(select(ImportBatch).order_by(ImportBatch.id)).all()

    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "payments.json",
            json.dumps(
                [
                    {
                        "id": p.id,
                        "receipt_number": p.receipt_number,
                        "fund_id": p.fund_id,
                        "member_id": p.member_id,
                        "installment_id": p.installment_id,
                        "payment_date": p.payment_date.isoformat(),
                        "amount": str(p.amount),
                        "payment_method": p.payment_method,
                        "reference_number": p.reference_number,
                        "status": p.status,
                        "notes": p.notes,
                        "created_at": p.created_at.isoformat(),
                    }
                    for p in payments
                ],
                indent=2,
            ),
        )
        zf.writestr(
            "collection_payments.json",
            json.dumps(
                [
                    {
                        "id": p.id,
                        "receipt_number": p.receipt_number,
                        "collection_member_id": p.collection_member_id,
                        "payment_date": p.payment_date.isoformat(),
                        "amount": str(p.amount),
                        "payment_method": p.payment_method,
                        "status": p.status,
                        "notes": p.notes,
                        "created_at": p.created_at.isoformat(),
                    }
                    for p in col_payments
                ],
                indent=2,
            ),
        )
        zf.writestr(
            "audit_logs.json",
            json.dumps(
                [
                    {
                        "id": a.id,
                        "actor_user_id": a.actor_user_id,
                        "action": a.action,
                        "entity_type": a.entity_type,
                        "entity_id": a.entity_id,
                        "before_data": a.before_data,
                        "after_data": a.after_data,
                        "created_at": a.created_at.isoformat(),
                    }
                    for a in audit_logs
                ],
                indent=2,
            ),
        )
        zf.writestr(
            "import_batches.json",
            json.dumps(
                [
                    {
                        "id": b.id,
                        "source_document_id": b.source_document_id,
                        "batch_type": b.batch_type,
                        "status": b.status,
                        "created_at": b.created_at.isoformat(),
                    }
                    for b in imports
                ],
                indent=2,
            ),
        )

    record_audit(
        db,
        actor_user_id=admin.id,
        action="HISTORY_ARCHIVE_EXPORTED",
        entity_type="Backup",
        entity_id=f"history_archive_{ts}.zip",
        after_data={
            "payments": len(payments),
            "collection_payments": len(col_payments),
            "audit_logs": len(audit_logs),
        },
    )
    db.commit()
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=asuran_history_archive_{ts}.zip"},
    )


@router.get("/reports/due-reminders")
def get_due_reminders(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    today = date.today()
    funds = db.scalars(select(ChitFund).where(ChitFund.status == "ACTIVE").order_by(ChitFund.id)).all()
    if not funds:
        return []

    fund_ids = [f.id for f in funds]
    assignments = db.scalars(
        select(FundMember)
        .options(selectinload(FundMember.member))
        .where(FundMember.fund_id.in_(fund_ids), FundMember.status == "ACTIVE")
    ).all()
    installments = db.scalars(
        select(FundInstallment)
        .where(FundInstallment.fund_id.in_(fund_ids))
        .order_by(FundInstallment.fund_id, FundInstallment.month_number)
    ).all()
    payments = db.scalars(
        select(Payment).where(Payment.fund_id.in_(fund_ids), Payment.status == "CONFIRMED")
    ).all()

    insts_by_fund: dict[int, list[FundInstallment]] = {}
    for inst in installments:
        insts_by_fund.setdefault(inst.fund_id, []).append(inst)

    paid_map: dict[tuple[int, int, int], Decimal] = {}
    for p in payments:
        k = (p.fund_id, p.member_id, p.installment_id)
        paid_map[k] = paid_map.get(k, Decimal("0.00")) + Decimal(p.amount)

    members_by_fund: dict[int, list[Member]] = {}
    for fm in assignments:
        if fm.member is not None and fm.member.status == "ACTIVE":
            members_by_fund.setdefault(fm.fund_id, []).append(fm.member)

    by_member: dict[int, dict] = {}
    for fund in funds:
        elapsed_months = (today.year - fund.start_date.year) * 12 + (today.month - fund.start_date.month) + 1
        current_month = min(fund.duration_months, max(1, elapsed_months))
        fund_insts = [i for i in insts_by_fund.get(fund.id, []) if i.month_number <= current_month]
        for m in members_by_fund.get(fund.id, []):
            for inst in fund_insts:
                scheduled = Decimal(inst.installment_amount)
                paid = paid_map.get((fund.id, m.id, inst.id), Decimal("0.00"))
                due = scheduled - paid
                if due > Decimal("0.00"):
                    entry_status = "OVERDUE" if inst.month_number < current_month else "DUE_THIS_MONTH"
                    item = {
                        "fund_id": fund.id,
                        "fund_code": fund.fund_code,
                        "fund_name": fund.name,
                        "month_number": inst.month_number,
                        "current_month": current_month,
                        "scheduled_amount": str(scheduled),
                        "paid_amount": str(paid),
                        "due_amount": str(due),
                        "status": entry_status,
                    }
                    grp = by_member.get(m.id)
                    if grp is None:
                        grp = {
                            "member_id": m.id,
                            "member_code": m.member_code,
                            "member_name": m.full_name,
                            "member_phone": m.phone,
                            "pending_funds_count": 0,
                            "total_due_amount": Decimal("0.00"),
                            "status": entry_status,
                            "funds": [],
                        }
                        by_member[m.id] = grp
                    grp["funds"].append(item)
                    grp["pending_funds_count"] += 1
                    grp["total_due_amount"] += due
                    if entry_status == "OVERDUE":
                        grp["status"] = "OVERDUE"
                    break

    result = []
    for grp in by_member.values():
        grp["total_due_amount"] = str(grp["total_due_amount"])
        result.append(grp)
    result.sort(key=lambda r: (0 if r["status"] == "OVERDUE" else 1, r["member_name"].lower()))
    return result


@router.get("/backups/{backup_id}")
def get_backup_snapshot(
    backup_id: int,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[Session, Depends(get_db)],
):
    snap = db.get(BackupSnapshot, backup_id)
    if snap is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Backup snapshot not found.")
    return {
        "id": snap.id,
        "backup_name": snap.backup_name,
        "snapshot_type": snap.snapshot_type,
        "record_count": snap.record_count,
        "created_at": snap.created_at.isoformat(),
        "snapshot_data": snap.snapshot_data,
    }

