# Test Report

## 1. Backend Automated Test Suite (`pytest -v`)
Command: `cd backend && .\.venv\Scripts\pytest.exe -v`
Result: **6 passed, 0 failed** (4.90s)

| Test Case | Coverage | Result |
|---|---|---|
| `test_role_based_access_and_id_tampering` | Admin vs Member RBAC, Member A cannot access Member B's fund/payments via URL ID tampering | PASSED |
| `test_logout_revokes_token` | `/auth/logout` revokes JWT `jti` and rejects subsequent requests | PASSED |
| `test_fund_member_limit_and_payment_lifecycle` | Fund creation, schedule month validation, `member_limit` enforcement, partial/full payment status, idempotency, duplicate guard, payment reversal preserving original record | PASSED |
| `test_photo_imports_require_admin_confirmation_and_private_access` | Schedule & ledger photo uploads stay in `NEEDS_REVIEW`, private document endpoint blocks members, unselected ledger rows are not saved, confirmed rows create receipts | PASSED |
| `test_backup_create_and_verify_restore` | ZIP backup creation and SQLite `PRAGMA integrity_check` restore verification | PASSED |
| `test_alembic_migration_on_clean_db` | `alembic upgrade head` on a fresh empty database | PASSED |

## 2. Admin Web Dashboard Build (`admin-web/`)
Command: `cd admin-web && npm run build` (`tsc -b && vite build`)
Result: **Passed** (0 TypeScript errors; Vite production bundle built in 1.21s).

## 3. Member Mobile App (`mobile-app/`)
- `flutter analyze`: **No issues found** (17.8s).
- `flutter test`: **2 passed, 0 failed** (`formatInr` Indian currency grouping test, `AsuranMemberApp` login widget test).

