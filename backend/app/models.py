from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Member(Base):
    __tablename__ = "members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    member_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    email: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    user: Mapped[Optional["User"]] = relationship("User", back_populates="member", uselist=False)
    fund_assignments: Mapped[list["FundMember"]] = relationship("FundMember", back_populates="member")
    payments: Mapped[list["Payment"]] = relationship("Payment", back_populates="member")

    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_members_status"),
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    full_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)  # ADMIN or MEMBER
    allowed_pages: Mapped[Optional[list[str]]] = mapped_column(JSON, nullable=True)
    member_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("members.id", ondelete="SET NULL"), unique=True, nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    member: Mapped[Optional["Member"]] = relationship("Member", back_populates="user")

    __table_args__ = (
        CheckConstraint("role IN ('ADMIN', 'MEMBER')", name="ck_users_role"),
    )


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ChitFund(Base):
    __tablename__ = "chit_funds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fund_code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    total_value: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    member_limit: Mapped[int] = mapped_column(Integer, nullable=False)
    duration_months: Mapped[int] = mapped_column(Integer, nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT")
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    installments: Mapped[list["FundInstallment"]] = relationship(
        "FundInstallment", back_populates="fund", cascade="all, delete-orphan", order_by="FundInstallment.month_number"
    )
    fund_members: Mapped[list["FundMember"]] = relationship("FundMember", back_populates="fund")
    payments: Mapped[list["Payment"]] = relationship("Payment", back_populates="fund")

    __table_args__ = (
        CheckConstraint("total_value > 0", name="ck_chit_funds_total_value"),
        CheckConstraint("member_limit > 0", name="ck_chit_funds_member_limit"),
        CheckConstraint("duration_months > 0", name="ck_chit_funds_duration"),
        CheckConstraint("status IN ('DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED')", name="ck_chit_funds_status"),
    )


class FundInstallment(Base):
    __tablename__ = "fund_installments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fund_id: Mapped[int] = mapped_column(Integer, ForeignKey("chit_funds.id", ondelete="CASCADE"), nullable=False)
    month_number: Mapped[int] = mapped_column(Integer, nullable=False)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    installment_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    discount_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    prize_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    fund: Mapped["ChitFund"] = relationship("ChitFund", back_populates="installments")
    payments: Mapped[list["Payment"]] = relationship("Payment", back_populates="installment")

    __table_args__ = (
        UniqueConstraint("fund_id", "month_number", name="uq_fund_installments_fund_month"),
        CheckConstraint("month_number >= 1", name="ck_fund_installments_month"),
        CheckConstraint("installment_amount >= 0", name="ck_fund_installments_amount"),
    )


class FundMember(Base):
    __tablename__ = "fund_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fund_id: Mapped[int] = mapped_column(Integer, ForeignKey("chit_funds.id", ondelete="CASCADE"), nullable=False)
    member_id: Mapped[int] = mapped_column(Integer, ForeignKey("members.id", ondelete="RESTRICT"), nullable=False)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")

    fund: Mapped["ChitFund"] = relationship("ChitFund", back_populates="fund_members")
    member: Mapped["Member"] = relationship("Member", back_populates="fund_assignments")

    __table_args__ = (
        UniqueConstraint("fund_id", "member_id", name="uq_fund_members_fund_member"),
        CheckConstraint("status IN ('ACTIVE', 'REMOVED')", name="ck_fund_members_status"),
        Index("ix_fund_members_member_id", "member_id"),
    )


class SourceDocument(Base):
    __tablename__ = "source_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fund_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("chit_funds.id", ondelete="SET NULL"), nullable=True)
    member_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("members.id", ondelete="SET NULL"), nullable=True)
    document_type: Mapped[str] = mapped_column(String(30), nullable=False)  # FUND_SCHEDULE or PAYMENT_LEDGER
    storage_key: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(80), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    import_batches: Mapped[list["ImportBatch"]] = relationship("ImportBatch", back_populates="source_document")

    __table_args__ = (
        CheckConstraint("document_type IN ('FUND_SCHEDULE', 'PAYMENT_LEDGER')", name="ck_source_documents_type"),
    )


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_document_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("source_documents.id", ondelete="CASCADE"), nullable=False
    )
    batch_type: Mapped[str] = mapped_column(String(30), nullable=False)  # FUND_SCHEDULE or PAYMENT_LEDGER
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="NEEDS_REVIEW")
    extracted_data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    reviewed_by: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    source_document: Mapped["SourceDocument"] = relationship("SourceDocument", back_populates="import_batches")

    __table_args__ = (
        CheckConstraint("batch_type IN ('FUND_SCHEDULE', 'PAYMENT_LEDGER')", name="ck_import_batches_type"),
        CheckConstraint(
            "status IN ('PROCESSING', 'NEEDS_REVIEW', 'CONFIRMED', 'REJECTED', 'FAILED')",
            name="ck_import_batches_status",
        ),
    )


class Payment(Base):
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    receipt_number: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(120), unique=True, nullable=True)
    fund_id: Mapped[int] = mapped_column(Integer, ForeignKey("chit_funds.id", ondelete="RESTRICT"), nullable=False)
    member_id: Mapped[int] = mapped_column(Integer, ForeignKey("members.id", ondelete="RESTRICT"), nullable=False)
    installment_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("fund_installments.id", ondelete="RESTRICT"), nullable=False
    )
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), nullable=False)
    reference_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="CONFIRMED")
    reversal_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reversed_by: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reversed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    import_batch_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("import_batches.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    received_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    received_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    signature_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    proof_photo_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    fund: Mapped["ChitFund"] = relationship("ChitFund", back_populates="payments")
    member: Mapped["Member"] = relationship("Member", back_populates="payments")
    installment: Mapped["FundInstallment"] = relationship("FundInstallment", back_populates="payments")

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_payments_amount"),
        CheckConstraint("payment_method IN ('CASH', 'BANK_TRANSFER', 'UPI', 'OTHER')", name="ck_payments_method"),
        CheckConstraint("status IN ('CONFIRMED', 'REVERSED')", name="ck_payments_status"),
        Index("ix_payments_fund_member_inst", "fund_id", "member_id", "installment_id"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_user_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    entity_id: Mapped[str] = mapped_column(String(60), nullable=False)
    before_data: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    after_data: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class CollectionMember(Base):
    __tablename__ = "collection_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    member_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    collection_plan: Mapped[str] = mapped_column(String(20), nullable=False, default="DAILY")
    target_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 2), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    payments: Mapped[list["CollectionPayment"]] = relationship("CollectionPayment", back_populates="member")
    plans: Mapped[list["CollectionPlan"]] = relationship("CollectionPlan", back_populates="member")

    __table_args__ = (
        CheckConstraint("collection_plan IN ('DAILY', 'WEEKLY', 'MONTHLY')", name="ck_col_members_plan"),
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="ck_col_members_status"),
    )


class CollectionPlan(Base):
    __tablename__ = "collection_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    collection_member_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("collection_members.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    total_cash_given: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    collection_plan: Mapped[str] = mapped_column(String(20), nullable=False, default="MONTHLY")
    installment_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    member: Mapped["CollectionMember"] = relationship("CollectionMember", back_populates="plans")
    payments: Mapped[list["CollectionPayment"]] = relationship("CollectionPayment", back_populates="plan")

    __table_args__ = (
        CheckConstraint("total_cash_given > 0", name="ck_col_plans_total_cash"),
        CheckConstraint("installment_amount > 0", name="ck_col_plans_installment"),
        CheckConstraint("collection_plan IN ('DAILY', 'WEEKLY', 'MONTHLY')", name="ck_col_plans_type"),
        CheckConstraint("status IN ('ACTIVE', 'COMPLETED')", name="ck_col_plans_status"),
    )


class CollectionPayment(Base):
    __tablename__ = "collection_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    receipt_number: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    collection_member_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("collection_members.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    collection_plan_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("collection_plans.id", ondelete="SET NULL"), nullable=True, index=True
    )
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), nullable=False)
    reference_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    received_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    received_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    signature_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    proof_photo_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="CONFIRMED")
    reversal_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    reversed_by: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    reversed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    member: Mapped["CollectionMember"] = relationship("CollectionMember", back_populates="payments")
    plan: Mapped[Optional["CollectionPlan"]] = relationship("CollectionPlan", back_populates="payments")

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_col_payments_amount"),
        CheckConstraint("payment_method IN ('CASH', 'BANK_TRANSFER', 'UPI', 'OTHER')", name="ck_col_payments_method"),
        CheckConstraint("status IN ('CONFIRMED', 'REVERSED')", name="ck_col_payments_status"),
    )


class PreDeposit(Base):
    __tablename__ = "pre_deposits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    receipt_number: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    fund_id: Mapped[int] = mapped_column(Integer, ForeignKey("chit_funds.id", ondelete="RESTRICT"), nullable=False, index=True)
    member_id: Mapped[int] = mapped_column(Integer, ForeignKey("members.id", ondelete="RESTRICT"), nullable=False, index=True)
    deposit_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(30), nullable=False, default="CASH")
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    given_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    given_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    signature_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    proof_photo_data: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    fund: Mapped["ChitFund"] = relationship("ChitFund")
    member: Mapped["Member"] = relationship("Member")

    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_pre_deposits_amount"),
        CheckConstraint("payment_method IN ('CASH', 'BANK_TRANSFER', 'UPI', 'OTHER')", name="ck_pre_deposits_method"),
        Index("ix_pre_deposits_fund_member", "fund_id", "member_id"),
    )


class BackupSnapshot(Base):
    __tablename__ = "backup_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    backup_name: Mapped[str] = mapped_column(String(120), nullable=False)
    snapshot_type: Mapped[str] = mapped_column(String(20), nullable=False, default="AUTO")
    record_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    snapshot_data: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

