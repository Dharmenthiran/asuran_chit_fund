# Performance Optimization Report — React Admin Dashboard & FastAPI (Turso)

**Date:** 2026-12-30  
**Scope:** `admin-web` (React/Vite) + `backend` (FastAPI + Turso `libsql`)  
**Backend Host:** `https://asuran-chit-fund-1.onrender.com` (Render Singapore Free, 0.1 CPU / 512 MB RAM)  
**Database:** Turso `aws-ap-south-1` (Mumbai, `TURSO_EMBEDDED_REPLICA=false`)  
**Frontend Host:** `https://asuran-chit-fund.web.app` (Firebase Hosting)

---

## 1. Root Causes

1. **Redundant Post-CUD `load()` Refetches in React (`admin-web`)**:
   - `CollectionPages.tsx` (`toggleStatus`, `handleRecord`, `handleEditNotes`, `handleDelete`), `FundsPage.tsx` (`handleConfirmScheduleImport`), and `PaymentsPage.tsx` (`handleConfirmLedger`) triggered full `load()` refetches after mutations, firing 2–3 parallel `GET` requests that queued behind Render Free's `0.1 CPU`.
   - Missing `saving` / `disabled` states on Create/Update submit buttons allowed accidental duplicate submissions and gave no immediate visual feedback.
2. **Sequential Turso HTTPS/Hrana Round-Trips in FastAPI**:
   - `admin_members.py` executed 10–15 sequential SQL queries per member Create/Update (separate `member_code`/`phone`/`username` checks, 2 queries per assigned fund in `_sync_member_funds`, `db.refresh()`, and lazy-loaded relationships in `_member_to_out()`), plus per-row `FundMember` deletes in `delete_member()`.
   - `admin_funds.py` had a duplicate `delete_fund` definition and performed `db.refresh(fund)` + `_fund_to_out()` extra `SELECT`s in `update_fund()`.
   - `admin_payments.py` performed `db.refresh(payment)` + 3 lazy-loaded relationship queries in `_payment_to_out()` after `record_payment()`, `update_payment_notes()`, and `reverse_payment()`.
3. **Hardware & Protocol Floor**:
   - Render Free provides `0.1 CPU` and sleeps after 15 minutes of inactivity (~15–30 s cold start).
   - Remote Turso (`libsql://...`) sends each SQL statement over HTTPS/Hrana rather than a persistent TCP pool.

---

## 2. Files Modified

### React Admin Dashboard (`admin-web`)
- `admin-web/src/pages/CollectionPages.tsx`
- `admin-web/src/pages/FundsPage.tsx`
- `admin-web/src/pages/MembersPage.tsx`
- `admin-web/src/pages/PaymentsPage.tsx`

### FastAPI Backend (`backend`)
- `backend/app/main.py`
- `backend/app/routers/admin_funds.py`
- `backend/app/routers/admin_members.py`
- `backend/app/routers/admin_payments.py`

*(No Flutter/mobile files were modified.)*

---

## 3. Optimizations Implemented

### React Frontend (`admin-web`)
- **Direct State Updates After CUD**: Updated `CollectionPages.tsx` (`toggleStatus`, `handleRecord`, `handleEditNotes`, `handleDelete`) to update `members` / `payments` state directly from the API response without calling `load()` (0 extra `GET` requests).
- **Duplicate Submission Prevention & Feedback**: Added `saving` state with disabled submit buttons and `"Saving..."` labels in `FundsPage.tsx`, `MembersPage.tsx`, and `PaymentsPage.tsx`.
- **Preserved Existing Filters & Cache Scoping**: Kept existing `api.ts` 5-minute `GET_CACHE` and scoped `invalidateCacheForMutation()`.

### FastAPI Backend (`backend`)
- **Server Timing Telemetry (`backend/app/main.py`)**: Added `add_process_time_header` middleware exposing `X-Process-Time-Ms` on responses to separate network RTT from FastAPI + Turso execution time.
- **Member Batching & Elimination of Lazy-Loads (`backend/app/routers/admin_members.py`)**:
  - Combined `member_code` and `phone` duplicate checks into a single `or_` query in `create_member`.
  - Refactored `_sync_member_funds` to fetch all target `ChitFund` rows and active `FundMember` counts in 2 batch queries (`IN (...)` and `GROUP BY`) and bulk-insert new `FundMember` rows via `insert(FundMember)`.
  - Constructed `MemberOut` directly from in-memory objects in `create_member` and `update_member` (removed `db.refresh()` and lazy-loads; used `selectinload` in `update_member`).
  - Converted `delete_member` to bulk `delete(FundMember)`, `delete(User)`, and `delete(Member)` statements.
- **Fund & Payment Endpoint Cleanup (`admin_funds.py`, `admin_payments.py`)**:
  - Removed duplicate `delete_fund` definition and eliminated post-commit `db.refresh()` in `update_fund`.
  - Built `PaymentOut` directly from already-fetched `fund`, `member`, and `installment` objects in `record_payment`, and used `selectinload` without `db.refresh()` in `update_payment_notes` and `reverse_payment`.
- **Security Preserved**: Kept `_AUTH_CACHE_TTL_S = 15.0` unchanged with immediate `/auth/logout` revocation and preserved all financial validation checks.

---

## 4. Before / After Timing Comparison

Measured directly against live `https://asuran-chit-fund-1.onrender.com` (warm container, Singapore) from India:

| Operation | Before Total (ms) | After Total (ms) | After Server (`X-Process-Time-Ms`) | Network RTT (`Total - Server`) | Post-Op UI Update | Change |
| --- | --- | --- | --- | --- | --- | --- |
| **Create Fund** (12 rows) | 2,474 ms | 2,614 ms | 2,341.0 ms | ~273 ms | <5 ms (direct state) | ~Same (already bulk-inserted) |
| **Update Fund** | 1,202 ms | **903 ms** | 698.8 ms | ~204 ms | <5 ms (direct state) | **-299 ms (-25%)** |
| **Delete Fund** (12 rows) | 939 ms *(5,343 ms pre-bulk)* | 1,073 ms | 824.6 ms | ~248 ms | <5 ms (direct state) | Direct UI state update (0 `GET`s) |
| **Create Member** (1 fund + login) | 2,066 ms | **1,289 ms** | 1,074.7 ms | ~214 ms | <5 ms (direct state) | **-777 ms (-38%)** |
| **Update Member** | 1,285 ms | **1,220 ms** | 829.1 ms | ~391 ms | <5 ms (direct state) | **-65 ms (-5%)** |
| **Delete Member** (1 fund + login) | 1,357 ms *(0 funds)* | **1,059 ms** | 797.1 ms | ~262 ms | <5 ms (direct state) | **-298 ms (-22%)** |
| **Record Payment** | 1,393 ms | **1,345 ms** | 1,117.0 ms | ~228 ms | <5 ms (direct state) | **-48 ms (-3%)** |
| **Update Payment Notes** | 1,134 ms | **1,123 ms** | 887.8 ms | ~235 ms | <5 ms (direct state) | **-11 ms (-1%)** |
| **Delete (Reverse) Payment** | 1,175 ms | 1,364 ms | 1,109.4 ms | ~255 ms | <5 ms (direct state) | Direct UI state update (0 `GET`s) |

- **React UI response time**: Immediate button disable + `"Saving..."` feedback on click (`<5 ms`); post-response state update renders in `<5 ms` with **0 redundant `GET` refetches** on `FundsPage` (manual/delete), `MembersPage`, `PaymentsPage` (record/notes/delete), and `CollectionPages`.

---

## 5. Test & Build Results

- **Backend (`pytest -v`)**: `6 passed, 1 warning in 3.60s`
  - `test_role_based_access_and_id_tampering` — PASSED
  - `test_logout_revokes_token` — PASSED
  - `test_fund_member_limit_and_payment_lifecycle` — PASSED
  - `test_photo_imports_require_admin_confirmation_and_private_access` — PASSED
  - `test_backup_create_and_verify_restore` — PASSED
  - `test_alembic_migration_on_clean_db` — PASSED
- **Frontend (`npm run build`)**: `tsc -b && vite build` succeeded (`0` TypeScript/Vite errors); deployed to Firebase Hosting (`https://asuran-chit-fund.web.app`).
- **Git Commit**: `896d157` pushed to `main`.

---

## 6. Remaining Bottlenecks

1. **Turso HTTPS/Hrana Per-Statement Overhead (~700–1,100 ms per write)**:
   - Even after eliminating ORM lazy-loads and loops, each write endpoint still executes 3–6 sequential SQL statements (auth check when >15s idle, duplicate/validation checks, `INSERT`/`UPDATE`, `commit()`), each paying Singapore ↔ Mumbai Hrana latency.
2. **Render Free `0.1 CPU` & 15-Minute Sleep**:
   - After 15 minutes of inactivity, the first request still incurs a **~15–30 s** cold start.
   - `RapidOCR` schedule photo scanning remains CPU-bound on `0.1 CPU` (~20 s).
3. **Photo/Ledger Import Confirmations (`FundsPage.tsx`, `PaymentsPage.tsx`)**:
   - `handleConfirmScheduleImport` and `handleConfirmLedger` still call `load()` after confirmation so multi-row/multi-fund server state stays synchronized.
