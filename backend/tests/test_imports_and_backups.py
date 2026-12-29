from __future__ import annotations

import io
from pathlib import Path
import subprocess
import sys
import tempfile

from PIL import Image

from tests.conftest import login_headers


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (120, 80), color=(240, 240, 240))
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_photo_imports_require_admin_confirmation_and_private_access(test_env):
    client, _ = test_env
    admin_hdrs = login_headers(client, "admin", "AdminPass123!")
    m1_hdrs = login_headers(client, "member1", "MemberPass123!")

    png_bytes = _make_png_bytes()

    # 1. Upload fund schedule image -> does NOT create a fund yet
    up_sched = client.post(
        "/admin/imports/fund-schedule",
        headers=admin_hdrs,
        files={"file": ("schedule.png", png_bytes, "image/png")},
    )
    assert up_sched.status_code == 201
    batch = up_sched.json()
    assert batch["status"] == "NEEDS_REVIEW"
    assert len(client.get("/admin/funds", headers=admin_hdrs).json()) == 0

    # Private document endpoint rejects member
    doc_id = batch["source_document_id"]
    assert client.get(f"/admin/documents/{doc_id}", headers=m1_hdrs).status_code == 403
    assert client.get(f"/admin/documents/{doc_id}", headers=admin_hdrs).status_code == 200

    # 2. Admin reviews and confirms schedule
    confirm_sched = client.post(
        f"/admin/imports/{batch['id']}/confirm-schedule",
        headers=admin_hdrs,
        json={
            "fund_code": "CF-IMG-01",
            "name": "Reviewed Image Fund",
            "total_value": "600000.00",
            "member_limit": 24,
            "duration_months": 24,
            "start_date": "2026-01-01",
            "status": "ACTIVE",
            "installments": [
                {"month_number": 1, "installment_amount": "25000.00"},
                {"month_number": 2, "installment_amount": "24000.00", "discount_amount": "1000.00"},
            ],
        },
    )
    assert confirm_sched.status_code == 200
    fund_id = confirm_sched.json()["fund_id"]

    # Assign member1
    members = client.get("/admin/members", headers=admin_hdrs).json()
    m1_id = next(m["id"] for m in members if m["member_code"] == "MEM001")
    assert client.post(f"/admin/funds/{fund_id}/members", headers=admin_hdrs, json={"member_id": m1_id}).status_code == 201

    # 3. Upload ledger image -> does NOT create payments yet
    up_ledger = client.post(
        "/admin/imports/payment-ledger",
        headers=admin_hdrs,
        data={"fund_id": str(fund_id), "member_id": str(m1_id)},
        files={"file": ("ledger.png", png_bytes, "image/png")},
    )
    assert up_ledger.status_code == 201
    l_batch_id = up_ledger.json()["id"]
    assert len(client.get("/admin/payments", headers=admin_hdrs).json()) == 0

    # Confirm only selected=True rows (unselected rows must not be saved)
    confirm_ledger = client.post(
        f"/admin/imports/{l_batch_id}/confirm-ledger",
        headers=admin_hdrs,
        json={
            "fund_id": fund_id,
            "member_id": m1_id,
            "rows": [
                {
                    "month_number": 1,
                    "payment_date": "2026-01-05",
                    "amount": "25000.00",
                    "payment_method": "CASH",
                    "selected": True,
                },
                {
                    "month_number": 2,
                    "payment_date": "2026-02-05",
                    "amount": "24000.00",
                    "payment_method": "CASH",
                    "selected": False,
                },
            ],
        },
    )
    assert confirm_ledger.status_code == 200
    assert len(confirm_ledger.json()["receipts"]) == 1
    assert len(client.get("/admin/payments", headers=admin_hdrs).json()) == 1


def test_backup_create_and_verify_restore(test_env):
    client, _ = test_env
    admin_hdrs = login_headers(client, "admin", "AdminPass123!")

    created = client.post("/admin/backups/create", headers=admin_hdrs)
    assert created.status_code == 200
    filename = created.json()["filename"]

    verified = client.post(f"/admin/backups/verify?filename={filename}", headers=admin_hdrs)
    assert verified.status_code == 200
    assert verified.json()["integrity_ok"] is True
    assert verified.json()["restored_tables_count"] >= 9


def test_alembic_migration_on_clean_db():
    backend_dir = Path(__file__).resolve().parent.parent
    alembic_exe = backend_dir / ".venv" / "Scripts" / "alembic.exe"
    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "clean_migration.db"
        env = {"DATABASE_URL": f"sqlite:///{db_path.as_posix()}"}
        import os
        merged_env = {**os.environ, **env}
        proc = subprocess.run(
            [str(alembic_exe), "upgrade", "head"],
            cwd=str(backend_dir),
            env=merged_env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert proc.returncode == 0, proc.stderr

