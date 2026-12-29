# Antigravity Build Prompt — Chit Fund Management Mobile App

## Project objective

Build a simple, reliable Chit Fund Management application with:

1. An **Admin experience** for managing chit funds, members, and payment records.
2. A **User experience** where each member can view only their own chit funds and payment history.

The current scope is intentionally limited to these workflows. Do not add online payment collection, bidding/auction automation, accounting, loan management, or unrelated features unless requested later.

The application must support entering information manually and uploading a photograph of a printed chit schedule or handwritten payment ledger. Photo extraction must always be reviewed and confirmed by an admin before saving financial data.

---

## 1. First inspect the existing project

Before changing code:

- Inspect the complete existing repository, current framework, folder structure, dependencies, database, authentication, and existing UI.
- Identify what is already implemented and what can be reused.
- Do not replace working architecture or rewrite the project unnecessarily.
- If this is a new/empty project, propose a clean architecture and explain the choices before implementation.
- Identify any missing requirements or technical blockers.
- Create or update `docs/REQUIREMENTS.md` and a concise implementation plan.
- Then implement in small, testable phases. Do not claim a feature is complete unless it has been implemented and tested.

Use the project's existing technology if one is already established. If starting from scratch, use:
- Mobile app: Flutter
- Backend: Python FastAPI
- Database: PostgreSQL
- API: REST with documented endpoints
- Authentication: secure password-based login and token-based sessions
- Admin interface: preferably a responsive web dashboard, or an admin area in the existing app if the project is mobile-only.

Keep development costs at ₹0 where practical by using free/open-source tools and local development. Do not assume free cloud hosting is suitable for real financial records.

---

## 2. Roles and permissions

There are only two application roles in the current scope.

### Admin

Admin logs in using admin credentials and has full access to all application management functions:

- View all chit funds.
- Create, edit, archive, and view chit funds.
- Add, edit, deactivate, and view members.
- Assign members to chit funds.
- Add and correct payment records.
- Upload chit schedule and payment ledger photographs.
- Review and approve extracted information before saving.
- View all members' fund and payment details.
- View summary reports and activity history.
- Create user login accounts and link each account to the correct member profile.
- Reset a user's access when required.

Do not create an unauthenticated admin registration route. Admin accounts must be provisioned securely.

### User / Member

A member can:

- Log in using their own credentials.
- View their dashboard.
- View only chit funds to which they are assigned.
- Open a fund and see its details.
- View their own installment/payment schedule.
- See paid, pending, and overdue installments.
- View payment dates, amounts, receipt/reference numbers, and payment status.
- View their own payment history.

A member must never see another member's personal details, payments, or fund-specific private information merely by changing an API ID or URL.

### Authorization rules

- Enforce permissions in the backend API, not only by hiding UI elements.
- Every member-specific query must be scoped to the authenticated member.
- Admin-only endpoints must reject normal user accounts.
- Test direct API access and ID-tampering attempts.
- Do not expose database credentials or privileged service keys in the mobile app.

---

## 3. Admin application screens

### A. Admin Dashboard

Show a clear overview:

- Total active chit funds.
- Total registered members.
- Total payment entries recorded.
- Total amount collected (based on recorded payments).
- Total pending amount, only where it can be calculated reliably from the configured schedules.
- Recently added funds.
- Recent payment entries.

Provide navigation to:
1. Dashboard
2. Chit Funds
3. Members
4. Payments
5. Reports
6. Settings / User Accounts

Do not display invented financial totals. All figures must come from database queries and have clearly defined calculation rules.

### B. Chit Funds page

Display all available chit funds in a searchable list or card layout.

Each fund should show:
- Fund name or reference number.
- Total chit value.
- Number of members.
- Duration in months.
- Start date.
- Status: Draft, Active, Completed, or Archived.

Admin can create a fund in either of two ways:

#### Option 1 — Manual fund creation

Form fields:
- Fund name / reference.
- Total chit value (₹).
- Number of members.
- Duration (months).
- Start date.
- Optional description.
- Monthly schedule rows.

For each schedule row, support the values applicable to that fund:
- Month number.
- Monthly installment / contribution.
- Discount amount (if applicable).
- Prize amount (if applicable).
- Due date (if known).

Allow the admin to add or edit schedule rows. Validate month numbers, currency values, and schedule consistency. Do not assume all chit funds use the same calculation formula.

#### Option 2 — Create fund from a photograph

Allow the admin to upload a clear image of a printed chit-fund schedule, such as the supplied example.

The example schedule contains:
- Overall chit value: ₹6,00,000.
- Subscriber/member count: 24.
- Duration: 24 months.
- A month-wise table with month number, installment amount, discount, and prize amount.
- A monthly total shown at the bottom.

Expected workflow:
1. Admin selects or captures an image.
2. Backend processes the image using an OCR/document-extraction component.
3. Show the extracted fund details and every schedule row in an editable review screen.
4. Highlight uncertain or unreadable values.
5. Admin corrects the extracted values.
6. Admin explicitly confirms the complete data.
7. Only then save the fund and its schedule to the database.

Important:
- OCR output is a suggestion, not verified financial data.
- Never save OCR-extracted payment or schedule amounts automatically.
- Do not silently fill missing values or guess unclear digits.
- Preserve the original uploaded image as a source document if storage is configured.
- Record who uploaded and who confirmed the extracted data.

### C. Fund Details page

When admin opens a fund, show:

- Fund overview and schedule.
- Assigned members.
- Member count versus allowed member count.
- Payment status summary.
- Edit and archive actions.
- Related uploaded source document, if available.

Admin must be able to add members to the fund and remove an assignment with an appropriate confirmation. Do not delete historical payment records when an assignment is changed.

### D. Members page

Admin can:
- Add a member manually.
- Edit member information.
- Search by name, phone number, or member reference.
- Activate/deactivate a member.
- Create or link a login account.
- Assign a member to one or more chit funds.
- View the member's fund-wise payment history.

Suggested member fields:
- Member reference / ID.
- Full name.
- Phone number.
- Optional email.
- Optional address.
- Account status.
- Login account link.

Collect only the personal information that the business actually needs. Avoid storing sensitive identity documents unless there is a clear, lawful requirement and suitable security controls.

### E. Payments page

This page is for recording payments received from members. It is not an online payment gateway.

Admin can record a payment manually with:
- Chit fund.
- Member.
- Installment/month number.
- Payment date.
- Amount received (₹).
- Payment method (Cash, Bank Transfer, UPI, Other).
- Transaction/reference number (optional).
- Receipt number (generated uniquely).
- Notes (optional).

Before saving:
- Validate that the member is assigned to the selected fund.
- Validate the installment belongs to the fund schedule.
- Prevent accidental duplicate entries.
- Show a confirmation summary.

Support partial payments only if the data model and UI can clearly represent them. Do not mark an installment fully paid when only part of the amount has been received.

Payment corrections:
- Do not permanently delete confirmed financial transactions.
- Use a reversal/cancellation entry with reason, actor, and timestamp.
- Preserve the original transaction and full audit trail.
- Make corrected balances and statuses clear.

### F. Upload payment details from a photograph

Support an image of a handwritten member ledger, similar to the supplied notebook photograph.

The example contains:
- A member name (for example, “Sharmila”).
- A fund/member reference written on the page.
- Dates against installment numbers.
- A “விபரம்” (details) column containing recorded amounts.
- A “பற்று” (debit/amount) column containing installment amounts.
- Rows for installments, some of which may not yet have a payment date or recorded payment.

Expected workflow:
1. Admin chooses the fund and member, or selects them after extraction.
2. Admin uploads/captures the ledger photograph.
3. OCR attempts to extract dates, installment numbers, and amounts.
4. Display the original image beside an editable extracted table.
5. Admin checks each row against the photograph.
6. Highlight uncertain dates, digits, blank rows, and mismatches.
7. Admin confirms selected rows.
8. Save only the confirmed rows as payment records.

Critical safeguards:
- A printed installment amount in a ledger is not proof that the member paid it.
- A blank payment date or blank payment-details cell must not become a payment.
- Do not infer payment from a scheduled amount, due date, or red-ink column alone.
- Do not create a payment for an unclear or unconfirmed row.
- Check for duplicate payments before saving.
- Keep a link from each imported payment to its source image and import batch.
- Record the admin who reviewed and confirmed the rows.

If OCR cannot reliably read the handwriting, provide manual entry. Do not claim that handwriting recognition will be 100% accurate.

### G. Reports

Keep reports simple for the current version:

- Fund-wise member list.
- Fund-wise installment/payment status.
- Member-wise payment history.
- Daily collection summary.
- Pending installment summary, where schedule data is sufficient.

Allow export to CSV or PDF only if implemented safely. Apply the same admin/member access rules to exports.

---

## 4. Member mobile app screens

### A. Login

- Member login.
- Secure session handling.
- Logout.
- Password reset flow if configured.

### B. Member Dashboard

Show only the authenticated member's data:

- Member name.
- Number of active chit funds.
- Total amount paid across assigned funds.
- Upcoming dues, if due dates are configured.
- Recent payments.
- Fund cards.

Do not display another member's information or admin-only collection totals.

### C. My Funds

List every fund assigned to the logged-in member.

Each card should show:
- Fund name/reference.
- Total chit value.
- Duration.
- Start date.
- Member's installment progress.
- Paid and pending status.

### D. Fund Payment Details

When the member opens a fund, show:
- Fund summary.
- Month/installment number.
- Due date, if available.
- Scheduled installment amount.
- Amount paid.
- Payment date.
- Receipt/reference number.
- Status: Paid, Partially Paid, Pending, or Overdue.

Show a clear total paid and remaining scheduled amount. Explain that the remaining amount is based on the stored schedule and confirmed payment records.

Members have read-only access in this version. They cannot edit payment records or upload financial ledger data.

---

## 5. Suggested database design

Design a normalized relational schema. At minimum, consider these tables:

### `users`
- `id`
- `username` or normalized login identifier
- `password_hash` (never plaintext)
- `role` (`ADMIN` or `MEMBER`)
- `member_id` (nullable for admin)
- `is_active`
- `created_at`
- `updated_at`

### `members`
- `id`
- `member_code`
- `full_name`
- `phone`
- `email` (nullable)
- `address` (nullable)
- `status`
- `created_at`
- `updated_at`

### `chit_funds`
- `id`
- `fund_code`
- `name`
- `total_value`
- `member_limit`
- `duration_months`
- `start_date`
- `status`
- `description`
- `created_at`
- `updated_at`

### `fund_installments`
- `id`
- `fund_id`
- `month_number`
- `due_date` (nullable)
- `installment_amount`
- `discount_amount` (nullable)
- `prize_amount` (nullable)
- `created_at`
- Unique constraint on (`fund_id`, `month_number`).

### `fund_members`
- `id`
- `fund_id`
- `member_id`
- `joined_at`
- `status`
- Unique constraint on (`fund_id`, `member_id`).

### `payments`
- `id`
- `receipt_number`
- `fund_id`
- `member_id`
- `installment_id`
- `payment_date`
- `amount`
- `payment_method`
- `reference_number` (nullable)
- `status`
- `notes` (nullable)
- `created_by`
- `created_at`

Use appropriate constraints and indexes. Decide how to represent partial payments and reversals explicitly; do not rely on a single editable `is_paid` boolean as the financial source of truth.

### `source_documents`
- `id`
- `fund_id` (nullable)
- `member_id` (nullable)
- `document_type` (`FUND_SCHEDULE` or `PAYMENT_LEDGER`)
- `storage_key`
- `original_filename`
- `uploaded_by`
- `uploaded_at`

### `import_batches`
- `id`
- `source_document_id`
- `status` (`PROCESSING`, `NEEDS_REVIEW`, `CONFIRMED`, `REJECTED`, `FAILED`)
- `extracted_data` (JSON, with appropriate validation)
- `reviewed_by` (nullable)
- `reviewed_at` (nullable)
- `created_at`

### `audit_logs`
- `id`
- `actor_user_id`
- `action`
- `entity_type`
- `entity_id`
- `before_data` (carefully controlled JSON)
- `after_data` (carefully controlled JSON)
- `created_at`

Refine this schema after inspecting the existing project. Use database migrations. Financial values must use exact decimal/numeric types, not floating-point types.

---

## 6. API design

Create REST endpoints with role-based authorization. Example route groups:

- `/auth/login`
- `/auth/logout`
- `/admin/dashboard`
- `/admin/funds`
- `/admin/funds/{fund_id}`
- `/admin/funds/{fund_id}/installments`
- `/admin/funds/{fund_id}/members`
- `/admin/members`
- `/admin/payments`
- `/admin/payments/{payment_id}/reverse`
- `/admin/imports/fund-schedule`
- `/admin/imports/payment-ledger`
- `/admin/imports/{batch_id}`
- `/admin/imports/{batch_id}/confirm`
- `/member/dashboard`
- `/member/funds`
- `/member/funds/{fund_id}`
- `/member/funds/{fund_id}/payments`

These are suggested routes, not a requirement to duplicate an existing API structure. Validate all IDs and permissions on the server. Never trust a member ID supplied by the mobile client to determine whose records are returned.

---

## 7. Photo processing and OCR design

Build OCR as a replaceable service so the app can start with manual entry and later use a suitable OCR engine.

- First inspect free/local OCR options and their support for printed numbers, Tamil labels, dates, and handwritten numerals.
- Printed schedule extraction and handwritten ledger extraction are different difficulty levels; evaluate them separately.
- Do not send private member/payment photographs to an external AI/OCR service without explicit business approval.
- Keep original images access-controlled.
- Validate extracted data against fund/member context.
- Show confidence or uncertainty where the OCR engine provides it.
- Require explicit human review before financial writes.
- If OCR is unavailable or fails, manual entry must still work.

Do not promise perfect OCR. The application must remain usable without OCR.

---

## 8. Security, correctness, and reliability

These are mandatory:

- Hash passwords with a modern password hashing algorithm.
- Use HTTPS in any deployed environment.
- Enforce backend authorization for every protected endpoint.
- Validate all financial inputs and use decimal currency types.
- Use database transactions for payment creation and reversal.
- Prevent duplicate payment submissions (including retry/idempotency handling).
- Generate unique receipt numbers.
- Maintain immutable audit history for important financial actions.
- Restrict uploaded file types and sizes; validate actual file content.
- Store files privately, not in public buckets.
- Do not expose secrets in source code, app builds, logs, or error messages.
- Avoid logging personal data, passwords, tokens, or full payment details unnecessarily.
- Back up the database and uploaded source documents separately.
- Document backup retention and test restoration before real use.

This software is a record-management tool. Do not claim that building it makes a chit business legally registered or compliant. Before real-world operation, the business must obtain appropriate legal and regulatory review and approvals.

---

## 9. UI/UX expectations

- Clean, simple, professional finance-app design.
- Currency displayed in Indian Rupees (`₹`) with Indian number grouping where appropriate.
- Clear Paid / Pending / Partially Paid / Overdue statuses.
- Search, filtering, loading, empty, and error states.
- Confirmation dialogs for sensitive admin actions.
- Responsive layouts.
- Readable tables for fund schedules and ledger review.
- On photo review, keep the source image visible while the extracted rows are edited.
- Avoid clutter and unnecessary charts.

Use the supplied two sample images as reference material:
1. **Printed chit schedule image:** use it to understand the fund-level month-wise schedule structure.
2. **Handwritten member ledger image:** use it to understand member-level installment dates and payment entries.

Do not hardcode the values from the sample images as production data. Use them only as examples for designing the forms and photo-review workflow.

---

## 10. Testing requirements

Create automated tests for at least:

### Authentication and access
- Admin can access admin functions.
- Member cannot access admin functions.
- Member A cannot view Member B's fund or payment details.
- Changing an ID in an API request does not bypass authorization.

### Funds and members
- Create and edit a fund.
- Validate schedule rows and month numbers.
- Assign a member to a fund.
- Prevent assignments beyond the configured member limit unless an admin explicitly changes the limit under a controlled workflow.

### Payments
- Record a valid payment.
- Reject invalid amount/date/member/fund combinations.
- Prevent duplicate payment submissions.
- Correctly calculate partial and full payment status.
- Reverse a payment without deleting the original record.
- Confirm that balances update correctly after reversal.

### Photo imports
- Upload a fund schedule image and review extracted values.
- Upload a ledger image and review extracted rows.
- Blank/unreadable rows do not become payments.
- No extracted data is saved as a confirmed financial record before admin approval.
- Duplicate rows are detected or flagged.

### Reliability
- Database migration works on a clean database.
- Backup can be restored into a test database.
- File access is private and permission-checked.

---

## 11. Implementation order

Implement in this order, with a working checkpoint after each phase:

1. Repository inspection, requirements, and architecture.
2. Database schema and migrations.
3. Authentication and Admin/Member authorization.
4. Admin dashboard and chit fund CRUD.
5. Fund installment schedule management.
6. Member CRUD and fund assignment.
7. Manual payment entry and member payment history.
8. Member mobile dashboard and fund details.
9. Fund schedule photo upload and human-reviewed extraction.
10. Payment ledger photo upload and human-reviewed extraction.
11. Reports, audit history, and backup/restore workflow.
12. Automated tests, security review, and deployment documentation.

For each phase:
- List files created/modified.
- Explain the implementation briefly.
- Run relevant tests and report actual results.
- List known limitations and unfinished items.
- Do not silently skip failing tests.
- Keep the application runnable at each checkpoint.

---

## 12. First task for Antigravity

**Do not start by generating the entire application in one pass.**

First inspect the repository and the two attached sample images. Then return:

1. Existing project assessment.
2. Proposed architecture based on the actual repository.
3. Screen-by-screen workflow for Admin and Member.
4. Database ERD and table relationships.
5. API endpoint plan.
6. OCR feasibility and privacy assessment for the two image types.
7. Free/local development and hosting options, with their limitations.
8. Phased implementation plan and risks.

Wait for approval of that plan before making large architectural changes. After approval, implement Phase 1 and continue phase by phase.

**Priority:** accurate financial records, strict member privacy, admin control, simple member experience, and a genuinely usable manual workflow even when OCR is unavailable.
