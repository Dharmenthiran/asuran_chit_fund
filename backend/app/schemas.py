from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


# --- Auth ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=128)


class UserSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: Optional[str] = None
    phone: Optional[str] = None
    role: Literal["ADMIN", "MEMBER"]
    allowed_pages: Optional[list[str]] = None
    member_id: Optional[int] = None
    is_active: bool
    password: Optional[str] = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=5, max_length=128)


class CreateUserRequest(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    full_name: Optional[str] = Field(default=None, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=30)
    password: str = Field(min_length=5, max_length=128)
    role: Literal["ADMIN", "MEMBER"] = "ADMIN"
    allowed_pages: Optional[list[str]] = None
    member_id: Optional[int] = None


class UpdateUserRequest(BaseModel):
    username: Optional[str] = Field(default=None, min_length=3, max_length=80)
    full_name: Optional[str] = Field(default=None, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=30)
    password: Optional[str] = Field(default=None, min_length=5, max_length=128)
    allowed_pages: Optional[list[str]] = None
    is_active: Optional[bool] = None


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=5, max_length=128)


# --- Chit Funds & Schedules ---
FundStatus = Literal["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"]


class InstallmentInput(BaseModel):
    month_number: int = Field(ge=1, le=240)
    due_date: Optional[date] = None
    installment_amount: Decimal = Field(ge=Decimal("0.00"), max_digits=14, decimal_places=2)
    discount_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), max_digits=14, decimal_places=2)
    prize_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"), max_digits=14, decimal_places=2)


class InstallmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    fund_id: int
    month_number: int
    due_date: Optional[date]
    installment_amount: Decimal
    discount_amount: Optional[Decimal]
    prize_amount: Optional[Decimal]


class ChitFundCreate(BaseModel):
    fund_code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=160)
    total_value: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    member_limit: int = Field(ge=1, le=1000)
    duration_months: int = Field(ge=1, le=240)
    start_date: date
    status: FundStatus = "DRAFT"
    description: Optional[str] = None
    installments: list[InstallmentInput] = Field(default_factory=list)


class ChitFundUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    total_value: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    member_limit: Optional[int] = Field(default=None, ge=1, le=1000)
    duration_months: Optional[int] = Field(default=None, ge=1, le=240)
    start_date: Optional[date] = None
    status: Optional[FundStatus] = None
    description: Optional[str] = None


class ChitFundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    fund_code: str
    name: str
    total_value: Decimal
    member_limit: int
    duration_months: int
    start_date: date
    status: str
    description: Optional[str]
    created_at: datetime
    updated_at: datetime
    assigned_member_count: int = 0
    installments_count: int = 0


# --- Members ---
MemberStatus = Literal["ACTIVE", "INACTIVE"]


class MemberCreate(BaseModel):
    member_code: str = Field(min_length=1, max_length=40)
    full_name: str = Field(min_length=1, max_length=160)
    phone: str = Field(min_length=5, max_length=30)
    email: Optional[str] = Field(default=None, max_length=160)
    address: Optional[str] = None
    status: MemberStatus = "ACTIVE"
    fund_ids: list[int] = Field(default_factory=list)
    username: Optional[str] = Field(default=None, min_length=3, max_length=80)
    password: Optional[str] = Field(default=None, min_length=5, max_length=128)


class MemberUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    phone: Optional[str] = Field(default=None, min_length=5, max_length=30)
    email: Optional[str] = Field(default=None, max_length=160)
    address: Optional[str] = None
    status: Optional[MemberStatus] = None
    fund_ids: Optional[list[int]] = None
    username: Optional[str] = Field(default=None, min_length=3, max_length=80)
    password: Optional[str] = Field(default=None, min_length=5, max_length=128)


class AssignedFundBrief(BaseModel):
    fund_id: int
    fund_code: str
    fund_name: str


class MemberOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    member_code: str
    full_name: str
    phone: str
    email: Optional[str]
    address: Optional[str]
    status: str
    created_at: datetime
    updated_at: datetime
    username: Optional[str] = None
    password: Optional[str] = None
    has_login: bool = False
    assigned_funds: list[AssignedFundBrief] = Field(default_factory=list)


class AssignMemberRequest(BaseModel):
    member_id: int


# --- Payments ---
PaymentMethod = Literal["CASH", "BANK_TRANSFER", "UPI", "OTHER"]


class PaymentCreate(BaseModel):
    fund_id: int
    member_id: int
    installment_id: int
    payment_date: date
    amount: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    payment_method: PaymentMethod
    reference_number: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = None
    received_by_user_id: Optional[int] = None
    received_by: Optional[str] = Field(default=None, max_length=120)
    signature_data: Optional[str] = Field(default=None, max_length=150000)
    proof_photo_data: Optional[str] = Field(default=None, max_length=350000)
    idempotency_key: Optional[str] = Field(default=None, max_length=120)


class PaymentReverseRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    receipt_number: str
    fund_id: int
    fund_name: Optional[str] = None
    member_id: int
    member_name: Optional[str] = None
    installment_id: int
    month_number: Optional[int] = None
    payment_date: date
    amount: Decimal
    payment_method: str
    reference_number: Optional[str]
    status: str
    reversal_reason: Optional[str]
    reversed_by: Optional[int]
    reversed_at: Optional[datetime]
    import_batch_id: Optional[int]
    notes: Optional[str]
    received_by_user_id: Optional[int] = None
    received_by: Optional[str] = None
    signature_data: Optional[str] = None
    proof_photo_data: Optional[str] = None
    receipt_pdf_url: Optional[str] = None
    created_by: int
    created_at: datetime


# --- OCR Import Review ---
class ConfirmScheduleImportRequest(BaseModel):
    fund_code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=160)
    total_value: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    member_limit: int = Field(ge=1, le=1000)
    duration_months: int = Field(ge=1, le=240)
    start_date: date
    status: FundStatus = "ACTIVE"
    description: Optional[str] = None
    installments: list[InstallmentInput] = Field(min_length=1)


class LedgerRowConfirm(BaseModel):
    month_number: int = Field(ge=1, le=240)
    payment_date: date
    amount: Decimal = Field(gt=Decimal("0.00"), max_digits=14, decimal_places=2)
    payment_method: PaymentMethod = "CASH"
    reference_number: Optional[str] = None
    notes: Optional[str] = None
    selected: bool = True

    @field_validator("amount")
    @classmethod
    def check_positive_amount(cls, v: Decimal) -> Decimal:
        if v <= Decimal("0.00"):
            raise ValueError("Amount must be greater than zero.")
        return v


class ConfirmLedgerImportRequest(BaseModel):
    fund_id: int
    member_id: int
    rows: list[LedgerRowConfirm] = Field(min_length=1)


class ImportBatchOut(BaseModel):
    id: int
    source_document_id: int
    batch_type: str
    status: str
    extracted_data: dict[str, Any]
    reviewed_by: Optional[int]
    reviewed_at: Optional[datetime]
    created_at: datetime

