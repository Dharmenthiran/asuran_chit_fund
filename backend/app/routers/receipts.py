from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import CollectionPayment, CollectionPlan, Payment

router = APIRouter(prefix="/receipts", tags=["Receipts"])

_LOGO_PATH = Path(__file__).resolve().parent.parent / "assets" / "logo.png"


def sign_receipt_token(kind: Literal["chit", "collection"], payment_id: int) -> str:
    msg = f"{kind}:{payment_id}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:24]


def build_receipt_pdf_path(kind: Literal["chit", "collection"], payment_id: int) -> str:
    sig = sign_receipt_token(kind, payment_id)
    return f"/receipts/{kind}/{payment_id}.pdf?sig={sig}"


def _verify_receipt_token(kind: str, payment_id: int, sig: str) -> bool:
    if kind not in ("chit", "collection"):
        return False
    expected = sign_receipt_token(kind, payment_id)  # type: ignore[arg-type]
    return hmac.compare_digest(expected, sig)


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "arialbd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            continue
    try:
        return ImageFont.load_default(size=size)
    except Exception:
        return ImageFont.load_default()


def _decode_signature_image(data_url: Optional[str]) -> Optional[Image.Image]:
    if not data_url:
        return None
    try:
        raw = data_url.split(",", 1)[1] if "," in data_url else data_url
        img_bytes = base64.b64decode(raw)
        return Image.open(BytesIO(img_bytes)).convert("RGBA")
    except Exception:
        return None


def _safe_filename(raw: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in raw.strip())
    while "__" in cleaned:
        cleaned = cleaned.replace("__", "_")
    return cleaned.strip("_") or "Receipt"


_IST = timezone(timedelta(hours=5, minutes=30))


def _fmt_ist_date_time(payment_date_str: str, created_at: Optional[datetime]) -> tuple[str, str]:
    try:
        d_obj = datetime.strptime(payment_date_str, "%Y-%m-%d")
        date_in = d_obj.strftime("%d-%m-%Y")
    except Exception:
        date_in = payment_date_str
    time_in = ""
    if created_at is not None:
        dt = created_at if created_at.tzinfo is not None else created_at.replace(tzinfo=timezone.utc)
        time_in = dt.astimezone(_IST).strftime("%I:%M:%S %p IST")
    return date_in, time_in


def _fmt_inr(val: str) -> str:
    try:
        num = float(val)
        return f"Rs. {num:,.2f}"
    except Exception:
        return f"Rs. {val}"


def _render_receipt_pdf_bytes(
    *,
    receipt_number: str,
    payment_date: str,
    created_at: Optional[datetime] = None,
    member_name: str,
    member_phone: Optional[str],
    details: str,
    method: str,
    reference_number: Optional[str],
    amount: str,
    remaining: Optional[str],
    notes: Optional[str],
    received_by: Optional[str],
    signature_data: Optional[str],
    proof_photo_data: Optional[str] = None,
) -> bytes:
    w, h = 920, 1240
    img = Image.new("RGB", (w, h), "#ffffff")
    draw = ImageDraw.Draw(img)

    font_title = _load_font(30, bold=True)
    font_sub = _load_font(19, bold=False)
    font_badge = _load_font(18, bold=True)
    font_bold = _load_font(22, bold=True)
    font_reg = _load_font(22, bold=False)
    font_amt_lbl = _load_font(18, bold=True)
    font_amt_val = _load_font(32, bold=True)
    font_small = _load_font(17, bold=False)

    # Outer receipt frame
    draw.rectangle([28, 28, w - 28, h - 28], outline="#cbd5e1", width=3)

    # Header banner
    draw.rectangle([28, 28, w - 28, 178], fill="#1e3a8a")
    draw.rectangle([28, 172, w - 28, 180], fill="#f59e0b")

    if _LOGO_PATH.exists():
        try:
            logo = Image.open(_LOGO_PATH).convert("RGBA")
            logo.thumbnail((110, 110))
            lx = 56
            ly = 48
            draw.rounded_rectangle([lx - 6, ly - 6, lx + logo.width + 6, ly + logo.height + 6], radius=10, fill="#ffffff")
            img.paste(logo, (lx, ly), mask=logo.split()[3])
        except Exception:
            pass

    draw.text((196, 64), "ASURAN CHITS PRIVATE LIMITED", fill="#ffffff", font=font_title)
    draw.text((196, 114), "OFFICIAL PAYMENT RECEIPT", fill="#cbd5e1", font=font_sub)

    # Status pill positioned cleanly below "LIMITED"
    draw.rounded_rectangle([w - 196, 108, w - 52, 146], radius=16, fill="#16a34a")
    draw.text((w - 124, 127), "CONFIRMED", fill="#ffffff", font=font_badge, anchor="mm")

    # Meta bar (Upper labels, below values — prevents any overlap for long receipt numbers)
    date_in, time_in = _fmt_ist_date_time(payment_date, created_at)
    draw.rectangle([52, 200, w - 52, 280], fill="#f1f5f9", outline="#cbd5e1", width=2)
    draw.line([480, 210, 480, 270], fill="#cbd5e1", width=2)
    draw.text((72, 212), "RECEIPT NUMBER", fill="#64748b", font=font_amt_lbl)
    draw.text((72, 238), receipt_number, fill="#0f172a", font=font_bold)
    draw.text((502, 212), "DATE & TIME (IST)", fill="#64748b", font=font_amt_lbl)
    draw.text((502, 238), f"{date_in}  {time_in}".strip(), fill="#0f172a", font=font_bold)

    # Structured details table
    rows: list[tuple[str, str]] = [
        ("Member Name", member_name),
        ("Mobile Number", member_phone or "—"),
        ("Payment For", details),
        ("Payment Method", method),
    ]
    if reference_number:
        rows.append(("Reference No", reference_number))
    if received_by:
        rows.append(("Received By", received_by))
    if notes:
        rows.append(("Notes", notes))

    table_top = 302
    row_h = 58
    draw.rectangle([52, table_top, w - 52, table_top + row_h * len(rows)], outline="#cbd5e1", width=2)
    for idx, (label, val) in enumerate(rows):
        ry = table_top + idx * row_h
        bg = "#f8fafc" if idx % 2 == 0 else "#ffffff"
        draw.rectangle([54, ry + 1, w - 54, ry + row_h - 1], fill=bg)
        if idx > 0:
            draw.line([52, ry, w - 52, ry], fill="#e2e8f0", width=2)
        draw.line([280, ry, 280, ry + row_h], fill="#e2e8f0", width=2)
        draw.text((72, ry + 17), label, fill="#475569", font=font_bold)
        draw.text((300, ry + 17), str(val)[:44], fill="#0f172a", font=font_reg)

    # Highlighted Amount Box
    amt_top = table_top + row_h * len(rows) + 28
    amt_h = 104
    draw.rounded_rectangle([52, amt_top, w - 52, amt_top + amt_h], radius=12, fill="#eff6ff", outline="#1d4ed8", width=3)
    draw.text((78, amt_top + 18), "AMOUNT PAID", fill="#1e40af", font=font_amt_lbl)
    draw.text((78, amt_top + 48), _fmt_inr(amount), fill="#0f172a", font=font_amt_val)

    if remaining is not None:
        draw.line([w // 2 + 20, amt_top + 16, w // 2 + 20, amt_top + amt_h - 16], fill="#93c5fd", width=2)
        draw.text((w // 2 + 48, amt_top + 18), "REMAINING BALANCE", fill="#1e40af", font=font_amt_lbl)
        draw.text((w // 2 + 48, amt_top + 48), _fmt_inr(remaining), fill="#b45309", font=font_amt_val)

    # Proof Photo (left) & Signature (right) section
    sig_top = amt_top + amt_h + 36
    if proof_photo_data:
        draw.rounded_rectangle([52, sig_top, 430, sig_top + 185], radius=10, fill="#ffffff", outline="#cbd5e1", width=2)
        draw.text((70, sig_top + 14), "Payment Proof Photo", fill="#475569", font=font_amt_lbl)
        photo_img = _decode_signature_image(proof_photo_data)
        if photo_img is not None:
            photo_img.thumbnail((340, 125))
            p_bg = Image.new("RGB", photo_img.size, "#ffffff")
            p_bg.paste(photo_img, mask=photo_img.split()[3] if photo_img.mode == "RGBA" else None)
            img.paste(p_bg, (70, sig_top + 44))

    draw.rounded_rectangle([w - 412, sig_top, w - 52, sig_top + 185], radius=10, fill="#ffffff", outline="#cbd5e1", width=2)
    draw.text((w - 392, sig_top + 14), "Receiver Signature", fill="#475569", font=font_amt_lbl)

    sig_img = _decode_signature_image(signature_data)
    if sig_img is not None:
        sig_img.thumbnail((310, 110))
        bg = Image.new("RGB", sig_img.size, "#ffffff")
        bg.paste(sig_img, mask=sig_img.split()[3] if sig_img.mode == "RGBA" else None)
        img.paste(bg, (w - 385, sig_top + 44))
    else:
        draw.text((w - 385, sig_top + 82), "— Not signed —", fill="#94a3b8", font=font_sub)

    draw.line([w - 392, sig_top + 162, w - 72, sig_top + 162], fill="#94a3b8", width=2)

    # Footer
    draw.line([52, h - 92, w - 52, h - 92], fill="#e2e8f0", width=2)
    draw.text(
        (w // 2, h - 60),
        "Thank you for your payment · Asuran Chit Fund Management Portal",
        fill="#64748b",
        font=font_small,
        anchor="mm",
    )

    out = BytesIO()
    img.save(out, format="PDF", resolution=120.0, optimize=True)
    return out.getvalue()


@router.get("/{kind}/{payment_id}.pdf")
def get_receipt_pdf(
    kind: Literal["chit", "collection"],
    payment_id: int,
    sig: Annotated[str, Query(min_length=8)],
    db: Annotated[Session, Depends(get_db)],
):
    if not _verify_receipt_token(kind, payment_id, sig):
        raise HTTPException(status_code=403, detail="Invalid receipt signature.")

    if kind == "chit":
        p = db.get(Payment, payment_id)
        if p is None:
            raise HTTPException(status_code=404, detail="Payment not found.")
        member_name_str = p.member.full_name if p.member else f"Member_{p.member_id}"
        pdf_bytes = _render_receipt_pdf_bytes(
            receipt_number=p.receipt_number,
            payment_date=p.payment_date.isoformat(),
            created_at=p.created_at,
            member_name=member_name_str,
            member_phone=p.member.phone if p.member else None,
            details=f"{p.fund.name if p.fund else 'Chit'} (Month {p.installment.month_number if p.installment else ''})",
            method=p.payment_method,
            reference_number=p.reference_number,
            amount=str(p.amount),
            remaining=None,
            notes=p.notes,
            received_by=p.received_by,
            signature_data=p.signature_data,
            proof_photo_data=p.proof_photo_data,
        )
        filename = f"{_safe_filename(member_name_str)}_{p.receipt_number}.pdf"
    else:
        cp = db.get(CollectionPayment, payment_id)
        if cp is None:
            raise HTTPException(status_code=404, detail="Collection payment not found.")
        rem_str: Optional[str] = None
        if cp.collection_plan_id:
            plan = db.get(CollectionPlan, cp.collection_plan_id)
            if plan is not None:
                from decimal import Decimal
                collected = db.scalar(
                    select(func.coalesce(func.sum(CollectionPayment.amount), 0)).where(
                        CollectionPayment.collection_plan_id == plan.id,
                        CollectionPayment.status == "CONFIRMED",
                    )
                ) or 0
                rem_val = max(Decimal(plan.total_cash_given) - Decimal(str(collected)), Decimal("0.00"))
                rem_str = str(rem_val)
        member_name_str = cp.member.full_name if cp.member else f"Member_{cp.collection_member_id}"
        pdf_bytes = _render_receipt_pdf_bytes(
            receipt_number=cp.receipt_number,
            payment_date=cp.payment_date.isoformat(),
            created_at=cp.created_at,
            member_name=member_name_str,
            member_phone=cp.member.phone if cp.member else None,
            details=f"Collection ({cp.plan.collection_plan})" if cp.plan else "Collection Payment",
            method=cp.payment_method,
            reference_number=cp.reference_number,
            amount=str(cp.amount),
            remaining=rem_str,
            notes=cp.notes,
            received_by=cp.received_by,
            signature_data=cp.signature_data,
            proof_photo_data=cp.proof_photo_data,
        )
        filename = f"{_safe_filename(member_name_str)}_{cp.receipt_number}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )
