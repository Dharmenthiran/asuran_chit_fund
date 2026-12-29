# Requirements — Chit Fund Management Application

## 1. Purpose & Scope
A simple, reliable Chit Fund Management application with:
1. **Admin experience** (responsive Web Dashboard) for managing chit funds, members, payment records, photo-based schedule/ledger imports (human-reviewed), reports, audit logs, and backups.
2. **Member experience** (Flutter Mobile App) where each member logs in and views **only their own** assigned chit funds, installment schedules, and payment history (read-only).

### Out of Scope (Current Version)
- Online payment collection / payment gateways
- Bidding / auction automation
- General accounting / double-entry bookkeeping
- Loan management
- Unauthenticated admin registration

## 2. Roles & Authorization
- **ADMIN**: Full management access to funds, members, fund-member assignments, manual payments, payment reversals, photo imports & approvals, reports, user account provisioning/reset, audit logs, and backups.
- **MEMBER**: Read-only access strictly scoped to the authenticated user's linked `member_id`. Cannot access admin endpoints or any other member's data even via direct API calls or ID tampering.

## 3. Core Functional Requirements
1. **Chit Funds & Schedules**:
   - Create/edit/archive funds (`DRAFT`, `ACTIVE`, `COMPLETED`, `ARCHIVED`).
   - Manual month-wise schedule creation (month number, installment amount, optional discount, optional prize, optional due date).
   - Photo-based schedule extraction: upload image -> OCR/extraction -> editable review screen -> explicit admin confirmation before saving.
2. **Members & Assignments**:
   - Register/edit/deactivate members (`member_code`, `full_name`, `phone`, optional `email`, `address`).
   - Provision/link `MEMBER` user login accounts and reset passwords.
   - Assign members to funds while enforcing `member_limit` (unless admin explicitly updates the limit).
   - Removing an assignment must preserve historical payment records.
3. **Payments & Reversals**:
   - Manual payment entry (`CASH`, `BANK_TRANSFER`, `UPI`, `OTHER`) with unique generated `receipt_number` and idempotency/duplicate protection.
   - Validate member assignment to fund and installment membership in fund.
   - Support partial payments explicitly; never mark a partially paid installment as `PAID`.
   - Never permanently delete confirmed financial transactions; use reversal records (`REVERSAL` / `REVERSED` status) with reason, actor, and timestamp, preserving the original transaction and audit trail.
4. **Photo-Based Ledger Extraction**:
   - Upload handwritten member payment ledger photo.
   - Side-by-side original image + editable extracted rows.
   - Blank dates/amounts or uncertain rows must never auto-save as payments; admin must explicitly check and confirm rows.
   - Duplicate check and linkage to `source_documents` and `import_batches`.
   - Manual entry works completely independently of OCR.
5. **Reports, Audit Logs & Backups**:
   - Fund-wise member list, fund-wise installment/payment status, member-wise payment history, daily collection summary, pending installment summary.
   - Safe CSV export with role-based access control.
   - Immutable `audit_logs` for financial and administrative actions.
   - Database + source document backup and verified restore workflow.

## 4. Reference Images Note
- Both reference images described in `chit_fund_antigravity_build_prompt.md` (printed chit schedule of ₹6,00,000 / 24 months / 24 members, and handwritten member ledger with Tamil labels "விபரம்" and "பற்று") were not present as image files in the repository. Workflows and OCR parsers are designed from the detailed structural specifications in the prompt, with no sample data hardcoded into production.

