# Technical Decisions

1. **Database Engine Dual-Support (PostgreSQL + SQLite)**:
   - Production target: PostgreSQL via `DATABASE_URL` (`postgresql+psycopg://...`).
   - Local zero-cost dev & CI testing: SQLite (`sqlite:///./chitfund.db`) when `DATABASE_URL` is not set, because PostgreSQL/Docker are not installed in the current environment. All column types use standard SQLAlchemy `Numeric(14, 2)`, `Date`, `DateTime(timezone=True)`, `JSON`, and `Enum`/string constraints compatible with both engines.

2. **Exact Decimal Currency Arithmetic**:
   - All monetary values (`total_value`, `installment_amount`, `discount_amount`, `prize_amount`, `amount`) use `Numeric(14, 2)` in the database and `Decimal` in Python/Pydantic. Floating-point `float` is forbidden for financial calculations.

3. **Immutable Financial Ledger & Reversals**:
   - Confirmed payments are never deleted or overwritten.
   - To correct a payment, an admin issues a reversal (`POST /admin/payments/{id}/reverse`) with a mandatory `reason`. This marks the original payment `REVERSED` (while preserving its original amount, date, receipt, and metadata) and records an immutable `audit_logs` entry. Balance calculations sum only `CONFIRMED` payments.

4. **Authentication & Session Revocation**:
   - Passwords hashed with PBKDF2-SHA256 (`hashlib.pbkdf2_hmac`, 310,000 iterations, per-user random salt) — zero native C-extension build issues on Python 3.14 Windows while remaining cryptographically strong.
   - JWT tokens include a unique `jti`; `/auth/logout` stores the `jti` in `revoked_tokens` so logged-out tokens are immediately rejected.
   - No unauthenticated admin registration endpoint exists; initial admin is provisioned via `python -m app.cli create-admin` or environment-configured bootstrap.

5. **Pluggable Local-First OCR**:
   - Private member/payment images are never sent to external cloud AI/OCR APIs.
   - `OcrService` uses local Tesseract if installed (`shutil.which("tesseract")`), and gracefully falls back to `ManualFallbackEngine` (returning an empty/flagged draft structure) when Tesseract is absent, ensuring manual entry and human-reviewed import workflows always function.
   - Extracted rows are stored in `import_batches.extracted_data` with `NEEDS_REVIEW` status and are never written to `chit_funds`, `fund_installments`, or `payments` until an admin explicitly calls `/confirm`.

6. **Private Source Document Storage**:
   - Uploaded images are validated by extension, size (max 10 MB), and magic bytes (PNG/JPEG/WEBP), stored outside web static roots in `backend/storage/documents/`, and served only via authenticated `ADMIN`-only API endpoints.

