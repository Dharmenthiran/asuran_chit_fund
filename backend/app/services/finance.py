from __future__ import annotations

from datetime import date
from decimal import Decimal
import uuid

from app.models import FundInstallment, Payment


def generate_receipt_number(payment_date: date) -> str:
    """Generate a unique receipt number with date prefix and random suffix."""
    suffix = uuid.uuid4().hex[:8].upper()
    return f"RCPT-{payment_date.strftime('%Y%m%d')}-{suffix}"


def compute_installment_status(
    installment: FundInstallment,
    confirmed_payments: list[Payment],
    today: date | None = None,
) -> tuple[Decimal, Decimal, str]:
    """
    Compute (amount_paid, remaining_amount, status) for a single installment
    using only CONFIRMED payments and exact Decimal arithmetic.
    """
    today = today or date.today()
    scheduled = Decimal(installment.installment_amount)
    paid = sum(
        (Decimal(p.amount) for p in confirmed_payments if p.status == "CONFIRMED"),
        Decimal("0.00"),
    )
    remaining = max(scheduled - paid, Decimal("0.00"))

    if paid >= scheduled and scheduled > Decimal("0.00"):
        status = "PAID"
    elif paid > Decimal("0.00"):
        status = "PARTIALLY_PAID"
    elif installment.due_date is not None and installment.due_date < today:
        status = "OVERDUE"
    else:
        status = "PENDING"

    return paid, remaining, status

