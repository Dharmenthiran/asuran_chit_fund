# Project Implementation Plan

## 1. Existing Project Assessment
- **Repository state**: Greenfield workspace containing only `chit_fund_antigravity_build_prompt.md`.
- **Available local tooling**: Python 3.14.0 (`pip`, `venv`), Node.js v24.11.0 (`npm` 11.6.1), Flutter 3.35.7 (Dart 3.9.2).
- **Not installed locally**: PostgreSQL (`psql`), Docker, Tesseract OCR binary.

## 2. Proposed Architecture
- **Backend (`backend/`)**: Python **FastAPI** + **SQLAlchemy 2.0** + **Alembic** + **Pydantic v2**.
  - **Database**: PostgreSQL-compatible schema (`Numeric(14, 2)` for all currency values). Defaults to local SQLite (`chitfund.db`) when `DATABASE_URL` is unset so zero-cost local development and automated testing work immediately, while supporting PostgreSQL via `DATABASE_URL` in production.
  - **Auth**: PBKDF2-SHA256 password hashing, JWT Bearer tokens with `jti` revocation table for `/auth/logout`, strict server-side `ADMIN` / `MEMBER` RBAC.
  - **OCR Service (`app/services/ocr.py`)**: Pluggable adapter interface (`OcrEngine`) with `LocalTesseractEngine` (if `tesseract` + `pytesseract` available) and `ManualFallbackEngine` (returns structured empty/template rows with low-confidence flags so the review UI always works even without Tesseract).
  - **Storage (`app/services/storage.py`)**: Private local file storage (`storage/documents/`) with content-type/magic-byte validation, size limits, and authenticated download endpoints (never public).
- **Admin Web Dashboard (`admin-web/`)**: React + TypeScript + Vite responsive web application for Admin workflows (Dashboard, Chit Funds & Schedules, Members, Payments & Reversals, Photo Import Review with side-by-side image viewer, Reports & CSV Export, Users/Audit/Backup).
- **Member Mobile App (`mobile-app/`)**: Flutter application for Member workflows (Login, Member Dashboard, My Funds, Fund Payment Details with Paid / Partially Paid / Pending / Overdue statuses).

## 3. Database ERD & Core Tables
- `users` (`id`, `username`, `password_hash`, `role`, `member_id` FK nullable, `is_active`, `created_at`, `updated_at`)
- `revoked_tokens` (`jti`, `expires_at`, `revoked_at`)
- `members` (`id`, `member_code`, `full_name`, `phone`, `email`, `address`, `status`, `created_at`, `updated_at`)
- `chit_funds` (`id`, `fund_code`, `name`, `total_value`, `member_limit`, `duration_months`, `start_date`, `status`, `description`, `created_at`, `updated_at`)
- `fund_installments` (`id`, `fund_id` FK, `month_number`, `due_date`, `installment_amount`, `discount_amount`, `prize_amount`, `created_at`; unique `(fund_id, month_number)`)
- `fund_members` (`id`, `fund_id` FK, `member_id` FK, `joined_at`, `status`; unique `(fund_id, member_id)`)
- `payments` (`id`, `receipt_number` unique, `idempotency_key` unique nullable, `fund_id` FK, `member_id` FK, `installment_id` FK, `payment_date`, `amount`, `payment_method`, `reference_number`, `status` [`CONFIRMED`, `REVERSED`], `reversed_payment_id` FK nullable, `reversal_reason` nullable, `import_batch_id` FK nullable, `notes`, `created_by` FK, `created_at`)
- `source_documents` (`id`, `fund_id` FK nullable, `member_id` FK nullable, `document_type`, `storage_key`, `original_filename`, `mime_type`, `file_size`, `uploaded_by` FK, `uploaded_at`)
- `import_batches` (`id`, `source_document_id` FK, `batch_type`, `status`, `extracted_data` JSON, `reviewed_by` FK nullable, `reviewed_at` nullable, `created_at`)
- `audit_logs` (`id`, `actor_user_id` FK nullable, `action`, `entity_type`, `entity_id`, `before_data` JSON, `after_data` JSON, `created_at`)

## 4. Phased Implementation Plan
1. **Phase 1 — Inspection, Requirements & Architecture**: Docs (`REQUIREMENTS.md`, `PROJECT_IMPLEMENTATION_PLAN.md`, `TECHNICAL_DECISIONS.md`, `IMPLEMENTATION_PROGRESS.md`).
2. **Phase 2 — Backend Core, Schema & Migrations**: FastAPI app, SQLAlchemy models, Alembic initial migration, CLI seed for initial Admin account.
3. **Phase 3 — Auth, Admin & Member Core APIs**: Login/logout, Admin CRUD for funds/schedules/members/assignments/users, manual payments & reversals, Member read-only endpoints with strict ID-tampering protection.
4. **Phase 4 — OCR Photo Import, Reports, Audit & Backup APIs**: Private document upload/download, pluggable OCR extraction + review/confirm endpoints, CSV reports, audit log viewer, SQLite/JSON + document backup & restore verification.
5. **Phase 5 — Admin Web Dashboard (`admin-web/`)**: Full React + TypeScript UI for all Admin screens including side-by-side photo review.
6. **Phase 6 — Member Mobile App (`mobile-app/`)**: Flutter app for Member Login, Dashboard, My Funds, and Fund Payment Details.
7. **Phase 7 — End-to-End Verification & Documentation**: Pytest suite, Vitest/build check, `flutter analyze` & `flutter test`, `TEST_REPORT.md`, and local run instructions.

