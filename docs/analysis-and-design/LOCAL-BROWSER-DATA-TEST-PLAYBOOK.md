# ShelfHelp — Local Browser UI & Database Verification Playbook (Agent-Executable)

> **LOCAL ONLY — DO NOT COMMIT OR PUSH TO REMOTE.**  
> **Purpose:** Single end-to-end test specification for an AI Browser Agent to test **both UI/UX (live browser)** and **Database/API Data Integrity (PostgreSQL + Edge Functions)** directly on the local Docker + Vite stack.  
> **Baseline:** `src/` through migration `0031_pa5_unimplemented_completion.sql` (50 business Edge Functions, 11 `pg_cron` jobs, 10 pgTAP suites / 166 assertions).

---

## 0. Local Stack Preconditions & Startup

Run everything **locally** before starting browser execution:

```powershell
# 1. Start local Supabase stack (ports 55321-55324 per src/supabase/config.toml)
npm run db:start
npm run db:reset

# 2. Verify all 10 pgTAP database suites pass (expected: 10/10 files, 166/166 assertions)
npm run db:test

# 3. Start Edge Functions runtime (separate terminal)
npm run functions:serve

# 4. Start Vite frontend dev server (separate terminal, http://127.0.0.1:5173)
npm run dev
```

### Local Endpoints & Seeded Credentials

| Resource | URL / Value |
| :--- | :--- |
| **Frontend App (Vite)** | `http://127.0.0.1:5173` |
| **Supabase API / Edge Functions** | `http://127.0.0.1:55321` |
| **PostgreSQL Direct DB** | `postgresql://postgres:postgres@127.0.0.1:55322/postgres` |
| **Supabase Studio** | `http://127.0.0.1:55323` |
| **Mailpit (Local Email Catcher)** | `http://127.0.0.1:55324` |
| **Seeded Student (Reader)** | Email: `student@shelfhelp.edu.vn` / Student ID: `24125000` / Pass: `Password123!` |
| **Seeded Admin (Librarian)** | Email: `admin@shelfhelp.edu.vn` / Pass: `Password123!` |

### Global Invariants (Must Hold on EVERY Test Case)
1. **Zero uncaught browser errors:** No `pageerror`, no React `ErrorBoundary` crash screen (except when intentionally tested), and no unexpected `console.error`.
2. **Zero HTTP 5xx responses:** Every PostgREST and Edge Function call must return `2xx` or expected `4xx` (`{ error: { reason, message } }`), never `500`.
3. **Code-splitting isolation:** While signed in as a **Student**, DevTools Network tab must **NOT** load any `AdminLayout-*.js`, `CirculationPage-*.js`, `BooksPage-*.js`, `PeoplePage-*.js`, or `FinancialLedgerPage-*.js` chunks.
4. **Responsive layout:** Test Reader flows at **`390×844` (mobile)** and **`1280×800` (desktop)**; test Admin flows at **`1280×800` (desktop)**. No horizontal overflow or clipped primary buttons.
5. **Data parity:** Every UI mutation must be confirmed both visually (after page reload) and via SQL query against `127.0.0.1:55322`.

---

## Suite 1 — Auth, Registration, Recovery, Lockout, Guards, 404, Offline & Active Sessions (`UC-01..04`, `UC-32`, `FR-GLOB-02`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T1.0** | **Register & OTP (`UC-01`):** Open `/register`, submit a new `@shelfhelp.edu.vn` email, Student ID, name, password. On `VerifyOtpPage`, click **"I have verified"** *before* confirming email, then check Mailpit (`http://127.0.0.1:55324`) for verification email. | Clicking *"I have verified"* before confirmation does **not** bypass verification (BUG-02 stays fixed). Mailpit receives initial signup email automatically without clicking Resend. | `SELECT status FROM public.profiles WHERE email = '<new-email>';` → `pending_verification` until confirmed. |
| **T1.1** | Open `/login`. Enter Student ID `24125000` + `Password123!` with **"Keep me signed in"** unchecked. Submit. | Signs in cleanly to Reader Discover (`/`). `sessionStorage` holds Supabase auth token; `localStorage` does **not** hold password or refresh token. | `SELECT id, status, role FROM public.profiles WHERE student_id = '24125000';` → `active`, `student`. |
| **T1.2** | Sign out. Enter `student@shelfhelp.edu.vn` + wrong password `Wrong123!` **5 times** consecutively. | 5th attempt returns HTTP `429` with lockout countdown / `Retry-After` message; login button respects lockout state. | `SELECT failed_count, locked_until FROM public.auth_login_attempts ORDER BY updated_at DESC LIMIT 1;` → `failed_count >= 5`, `locked_until > now()`. *(Reset row before T1.3: `DELETE FROM public.auth_login_attempts;`)* |
| **T1.2b** | **Password recovery (`UC-03`):** Open `/forgot-password`, request reset for `student@shelfhelp.edu.vn`, open recovery link from Mailpit (`http://127.0.0.1:55324`). | App lands on **`ResetPasswordPage`** (NOT redirected to Discover — BUG-01 stays fixed). Submitting a new password succeeds. *(Reset password back to `Password123!` if changed.)* | Auth user password updated; recovery session handled cleanly. |
| **T1.3** | Sign in as Student (`student@shelfhelp.edu.vn`). Navigate directly to `/admin/dashboard`. | Renders **`403 — Access denied`** card with **"Return to ShelfHelp"** button. | Network tab shows **0 Admin JS chunks** downloaded. |
| **T1.4** | Navigate directly to `/this-page-does-not-exist-xyz`. | Renders **`404 — Page not found`** card with return button (does not silently fail or white-screen). | Zero console/page errors. |
| **T1.5** | Toggle browser DevTools network to **Offline** (or dispatch `window.dispatchEvent(new Event('offline'))`). | Top dark banner appears: *"You are currently offline. Changes and submissions are paused..."*; primary submit/renew buttons become dimmed & non-interactive (`body.sh-offline-mode`). Switch back Online → banner disappears immediately. | — |
| **T1.6** | **Reader Profile, Avatar & Sessions (`UC-04`, `UC-32`):** Open **Profile**. Edit contact fields & upload a JPEG avatar (`<= 300 KB`). Open **Active Sessions**. | Profile edits persist after reload; avatar renders via signed URL; Active Sessions shows parsed Device & Browser (NOT `"Unknown device"`) and IP/location. | `SELECT full_name, phone, avatar_path FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';` and `SELECT action FROM public.audit_logs WHERE action LIKE '%session%' ORDER BY at DESC LIMIT 5;` |
| **T1.7** | **Reader Membership Checkout (`UC-05`):** In **Profile → Membership**, select an active plan and complete simulated online checkout. | Active membership badge & entitlement limits update immediately; receipt issued. | `SELECT plan_name, max_items, can_reserve, end_date FROM public.memberships WHERE uid = '11111111-1111-1111-1111-111111111111' ORDER BY created_at DESC LIMIT 1;` and `SELECT type, amount FROM public.receipts WHERE type = 'membership' ORDER BY created_at DESC LIMIT 1;` |

---

## Suite 2 — Reader Discovery, Vietnamese Search, Wishlist & Availability Alerts (`UC-06`, `UC-08`, `FR-SRCH-06`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T2.1** | On Reader Discover (`/`), search Vietnamese keywords with and without diacritics (e.g. `hoa` vs `hóa`, `nguyen` vs `Nguyễn`). | Both queries return matching books with cover, title, author, availability badge. | `SELECT count(*) FROM public.rpc_search_books('hoa', null, null, null, 20, 0);` matches UI count. |
| **T2.1b** | **ISBN Barcode Scan (`UC-07`):** Open the Scan ISBN screen. Test manual ISBN entry fallback with a seeded book ISBN (and an unknown ISBN). | Known ISBN opens matching `BookDetailPage`; unknown ISBN shows clean not-found message. | `SELECT id, isbn FROM public.books WHERE isbn IS NOT NULL LIMIT 1;` matches navigated book. |
| **T2.2** | Open a **Book Detail** page. Click **Wishlist** heart icon. Reload page. | Heart stays active; Wishlist counter increments. Open Wishlist tab → book appears. | `SELECT * FROM public.wishlists WHERE uid = '11111111-1111-1111-1111-111111111111';` contains the book. |
| **T2.3** | **Wishlist availability notification (`FR-SRCH-06`):** Pick a wishlisted book with 0 waiting reservations. In DB/Admin, move one of its copies from `borrowed` → `available`. | Within seconds, Reader notification bell badge increments (Realtime!) and shows **"Wishlist book now available"**. | `SELECT type, title, ref_id FROM public.notifications WHERE uid = '11111111-1111-1111-1111-111111111111' AND type = 'wishlist_available' ORDER BY created_at DESC LIMIT 1;` AND `SELECT template, status FROM public.email_outbox WHERE template = 'wishlist_available' ORDER BY created_at DESC LIMIT 1;` |
| **T2.4** | Move the same copy `borrowed` → `available` a 2nd time within 24 hours. | No duplicate notification created (24-hour dedup). | Count of `wishlist_available` rows for that `(uid, book_id)` in last 24h remains **`1`**. |

---

## Suite 3 — Cart, Atomic Checkout, Pickup & Payment History (`UC-09`, `UC-10`, `UC-11`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T3.1** | On an available book, click **Add to Cart**. Open Cart, change borrow duration (e.g., `7 days`), click **Checkout** (free or simulated online payment). | Confirmation screen displays `RSH-XXXXXX` pickup code, QR code, and 48-hour pickup deadline. Cart becomes empty. | `SELECT status, duration_days, pickup_deadline FROM public.loan_items WHERE uid = '11111111-1111-1111-1111-111111111111' ORDER BY created_at DESC LIMIT 1;` → `duration_days = 7` (BUG-06 stays fixed), `copies.status = 'held'`, `cart_items` empty. |
| **T3.2** | Open **My Loans → Payment History**. Click the latest loan/payment card. | Opens Receipt Details with pickup QR code (for loan transactions) and **Save Receipt** (PNG export) button. Click **Save Receipt** → downloads `.png` without error. | `SELECT number, amount, method, type FROM public.receipts WHERE uid = '11111111-1111-1111-1111-111111111111' ORDER BY created_at DESC LIMIT 5;` |

---

## Suite 4 — Loans, Renewal Hardening (`DEC-52`), Fine Details, Idempotency & Edit Review (`UC-11..13`, `UC-15`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T4.1** | **Fine display details (`FR-LOAN-05`):** Ensure student has an overdue loan & unpaid `overdue_fine` (seed or run `SELECT public.job_nightly_loans();` on a backdated borrowed item). Open **My Loans → Active Loans** and **My Loans → Fines**. | Active overdue card shows **Est. fine**, **cap (`replacement_price`)**, and **Auto-lost on `<date>`**. Fines tab shows **Cap**, **Auto-lost**, and (if a prior partial overdue fine was paid on the same loan) **Paid earlier + Top-up = Total**. | `SELECT li.status, ch.amount, ch.type, b.replacement_price FROM public.loan_items li JOIN public.charges ch ON ch.loan_item_id = li.id JOIN public.books b ON b.id = li.book_id WHERE li.uid = '11111111-1111-1111-1111-111111111111' AND ch.status = 'unpaid';` |
| **T4.2** | **Idempotent charge payment (`FR-SYS-02`):** In **My Loans → Fines**, select an unpaid charge → **Settle** → confirm payment. | Success screen shows receipt number(s) and updated remaining debt. Reload page → charge moves to **Paid**. | `SELECT key, scope FROM public.payment_idempotency_keys ORDER BY created_at DESC LIMIT 1;` exists (`scope = 'pay_reader_charges'`); `charges.status = 'paid'`; `receipts` row created; `profiles.debt_outstanding` matches sum of remaining unpaid charges. |
| **T4.3** | **Renewal hardening & `DEC-52`:** On an active non-overdue borrowed loan (0 debt), click **Renew Loan**. For a non-member renewing a **Premium** book, observe the **Premium renewal fee required** prompt → click **Pay & Renew**. | Free renewal extends `due_date` & increments `renew_count`. Non-member Premium renewal shows fee confirmation prompt, pays fee + extends `due_date` atomically. Overdue or debt-hold loans cannot be renewed. | `SELECT due_at, renew_count FROM public.loan_items WHERE id = '<id>';` updated; `SELECT action, actor, after FROM public.audit_logs WHERE action IN ('renew_loan', 'renew_loan_paid') ORDER BY at DESC LIMIT 2;` populated. |
| **T4.4** | **Realtime `loan_items`:** Keep **My Loans** open in Tab A. In DB/Admin (Tab B), update one of the student's `loan_items` (e.g., return or handover). | Tab A automatically refreshes loan list without manual reload. | `SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime';` includes `loan_items`, `copies`, `reservations`, `notifications`. |
| **T4.5** | **Write & Edit Review (`FR-LOAN-04`):** Open **My Loans → History**. On a `returned` loan without a review, click **Write a review** → submit 4★. Return to History → click **Edit Review** → prefilled with 4★, change to 5★ & save. | Review updates to `★ Review submitted · 5/5` and **Edit Review** button remains visible. | `SELECT rating, headline, comment FROM public.book_reviews WHERE loan_item_id = '<id>';` → `rating = 5` (single row, upserted). |

---

## Suite 5 — Reader Reservations, Queue Detail & Global Banners (`UC-14`, `FR-GLOB-01`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T5.1** | As a member with 0 debt, open a book with `0 available` circulating copies. Click **Reserve Book**. | Reservation succeeds; if book was in Wishlist, it is removed from Wishlist. Open **Wishlist & Reservation → Reservations** → click **Currently Queueing** to inspect ordered queue with `(You)` indicator, then test **Cancel Reservation**. | `SELECT status, queue_position FROM public.reservations WHERE uid = '11111111-1111-1111-1111-111111111111' ORDER BY created_at DESC LIMIT 1;` → `waiting` (then `cancelled` after cancel); matching `wishlists` row deleted on reserve. |
| **T5.2** | **Global status banners (`FR-GLOB-01`):** Test conditions in DB one by one and reload Reader shell: (a) `debt_outstanding = 10000`, (b) `reservation_ban_until = now() + interval '5 days'`, (c) `status = 'restricted'`, (d) active membership ending in 3 days, (e) `ready_for_pickup` item with deadline in 6 hours. | Each condition renders its corresponding unified top status banner in `ReaderLayout` cleanly without overlapping the top bar. *(Restore profile state afterward.)* | Verified via `public.profiles`, `public.memberships`, `public.loan_items`. |

---

## Suite 6 — Reader Suggestions & ShelfHelp AI Assistant (`UC-16`, `UC-17`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T6.1** | Click **Suggest Book** in Reader top bar. Submit a new book suggestion (Title, Author, Reason 10–500 chars). Verify it appears in **My Suggestions**, then test **Withdraw**. | Status updates cleanly; duplicate/validation errors show inline messages. | `SELECT s.status, sg.canonical_title FROM public.suggestions s JOIN public.suggestion_groups sg ON sg.id = s.group_id ORDER BY s.created_at DESC LIMIT 1;` |
| **T6.2** | Open **ShelfHelp AI Assistant** (`/assistant`). Send a research prompt (e.g., *"Recommend books about algorithms and data structures"*). | Assistant responds with grounded recommendations & clickable book cards; clicking a card opens `BookDetailPage`. Create new chat, rename chat, delete chat. | `SELECT count(*) FROM public.chats;`, `SELECT count(*) FROM public.chat_messages;`, `SELECT count(*) FROM public.chat_usage_log;` (usage log persists even after deleting a chat). |

---

## Suite 7 — Admin Circulation, Books, Write-Offs & Inventory (`UC-19`, `UC-20`, `UC-21`, `UC-22`, `UC-26`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T7.1** | Sign in as **Admin** (`admin@shelfhelp.edu.vn` / `Password123!`). Open **Circulation → Handover**. Look up the `RSH-XXXXXX` code from T3.1, confirm handover. | Loan transitions to `borrowed`; copy moves to `borrowed`; reader receives handover notification. | `SELECT status, handover_at, due_at FROM public.loan_items WHERE id = '<id>';` → `borrowed`; `inventory_transactions` row added. |
| **T7.2** | Open **Circulation → Return**. Enter the borrowed copy barcode, set condition `fair` (or `damaged` with tier), complete return. Then test **Correct Return Condition**. | Return succeeds, receipt/charge issued if applicable, copy updates to `available` (or `held` if reservation waiting). | `SELECT action, entity_type FROM public.audit_logs ORDER BY at DESC LIMIT 3;` records return/correction; `inventory_transactions` is immutable (`UPDATE`/`DELETE` rejected with `42501`). |
| **T7.3** | Open **Books**: (a) Create/Edit a book (with ISBN lookup) + Add Copies + test CSV Import; (b) Open **Write-offs** tab, create draft slip → complete slip; (c) Open **History** tab, filter by type/barcode, export CSV. | All tabs render cleanly; completed write-off slip becomes immutable; history table shows every copy transition. | `SELECT status FROM public.writeoff_slips ORDER BY created_at DESC LIMIT 1;` → `completed`; `copies.status = 'retired'`; `books.embedding_hash IS NOT NULL` on saved book. |
| **T7.4** | **Lost-Book Resolution (`UC-18` & BUG-07 check):** As Admin, mark an active loan **Lost** (`mark-loan-lost`). As Student, pay the `loss_fee` charge in **My Loans → Fines**. Then as Admin in **People**, inspect Restore checklist & restore account. | Marking lost creates `loss_fee` & sets student `restricted`. Paying `loss_fee` waives linked unpaid `overdue_fine`, stamps `lost_resolved_at`, and keeps student `restricted` until staff approves Restore (BUG-07 stays fixed). Admin Restore sets status back to `active`. | `SELECT status, lost_resolved_at FROM public.loan_items WHERE id = '<id>';` (`lost`, non-null); `SELECT status FROM public.charges WHERE loan_item_id = '<id>' AND type = 'overdue_fine';` (`waived`); `SELECT status FROM public.profiles WHERE id = '<uid>';` (`restricted` before Restore, `active` after). |

---

## Suite 8 — Admin Acquisitions, People, Money, Dashboard, Reports & Staff Sessions (`UC-23..32`)

| ID | UI Steps (Browser) | Expected UI Result | Data / DB Verification |
| :--- | :--- | :--- | :--- |
| **T8.1** | **Acquisitions (`UC-24`/`UC-25`):** Open `/admin/acquisitions`. Approve/add a suggestion group to a batch → Mark Ordered → Receive batch line with shelf location. | New physical copies are auto-generated; batch auto-completes when all lines received. | `SELECT status FROM public.batches ORDER BY created_at DESC LIMIT 1;`, `SELECT type FROM public.inventory_transactions WHERE type = 'batch_receipt' ORDER BY created_at DESC LIMIT 1;`, `batch_activity` row immutable. |
| **T8.2** | **People (`UC-31`):** Open `/admin/people`. Open a student detail drawer. Test **Counter Membership** issuance & check **Set Inactive / Restore** checklist UI. | Opening student drawer logs `view_student`; counter membership creates active membership + immutable receipt. | `SELECT action FROM public.audit_logs WHERE action = 'view_student' ORDER BY at DESC LIMIT 1;`, `SELECT plan_name, end_date FROM public.memberships ORDER BY created_at DESC LIMIT 1;`. |
| **T8.3** | **Money (`UC-23`):** Open `/admin/money`. Create a **Manual Receipt** (with mandatory reason), inspect Receipt Detail, then execute **Reverse Receipt**. | Positive manual receipt + linked negative reversal receipt both appear; attempting to reverse the same receipt twice is blocked. | `SELECT number, amount, reverses_receipt_id FROM public.receipts ORDER BY created_at DESC LIMIT 2;` (unique index prevents double reversal; `UPDATE`/`DELETE` blocked). |
| **T8.4** | **Dashboard & Reports (`UC-27`):** Open `/admin/dashboard` and `/admin/reports`. Verify KPI cards, category chart, Top 10 rankings, and export CSV/Excel/PDF. | All charts/KPIs load with non-broken data; export downloads file and logs export audit event. | `SELECT public.get_dashboard_kpis(30);`, `SELECT action FROM public.audit_logs WHERE action = 'report_export' ORDER BY at DESC LIMIT 1;`. |
| **T8.5** | **Queues, Counter Payment, Notifications & Staff Profile (`UC-13`, `UC-28..30`, `UC-32`):** Open `/admin/queues` (send reminder + cancel a waiting reservation with reason), `/admin/circulation` (settle a counter charge via `record-counter-payment`), `/admin/notifications` (mark read), `/admin/profile` (edit profile + Active Sessions tab). | All screens render without error; reminder 24h cooldown enforced; staff queue cancel promotes FIFO without strike; counter payment issues receipt; staff sessions show parsed device/browser. | `SELECT count(*) FROM public.notifications WHERE type = 'reminder';` and `SELECT number, method FROM public.receipts ORDER BY created_at DESC LIMIT 1;` |

---

## Suite 9 — Scheduled `pg_cron` Jobs & `job-email-outbox` Verification (`0031`)

Run via SQL against `postgresql://postgres:postgres@127.0.0.1:55322/postgres` and HTTP against `http://127.0.0.1:55321/functions/v1/job-email-outbox`:

```sql
-- 1. Verify all 11 pg_cron jobs are registered
SELECT jobname, schedule, active FROM cron.job ORDER BY jobname;
-- Expected: imports-storage-cleanup, job-due-notifications, job-hold-expiry,
-- job-membership-reminders, job-nightly-loans, job-payment-expiry,
-- job-pickup-warnings, reconcile, ttl-cleanup, ttl-notifications, unverified-cleanup

-- 2. Verify pure-SQL jobs execute cleanly
SELECT public.job_nightly_loans();
SELECT public.job_due_notifications();
SELECT public.job_hold_expiry();
SELECT public.job_payment_expiry();
SELECT public.job_membership_reminders();
SELECT public.job_pickup_warnings();
SELECT public.job_reconcile();
SELECT public.job_ttl_cleanup();
```

```powershell
# 3. Trigger job-email-outbox with local service_role secret
$svc = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU"
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:55321/functions/v1/job-email-outbox" -Headers @{ "x-cron-secret" = $svc; "Content-Type" = "application/json" } -Body "{}"
```

Verify in DB:
```sql
SELECT status, count(*) FROM public.email_outbox GROUP BY status;
-- Expected: previously 'pending' rows with next_attempt_at <= now() are now 'sent'
```

---

## Agent Execution Report Template

When the testing agent finishes running this playbook, report results in this exact format:

```markdown
### Local Browser + Data Test Run Summary
- **Date:** YYYY-MM-DD HH:MM
- **Environment:** Local Docker Supabase (`55321–55324`) + Vite (`5173`)
- **pgTAP (`npm run db:test`):** 166/166 PASS / FAIL
- **Console / Page Errors:** 0 (or list exact errors)

| Test ID | Area | UI Status | Data Status | Evidence / Notes |
| :--- | :--- | :---: | :---: | :--- |
| T1.1 | Student ID Sign-In | PASS/FAIL | PASS/FAIL | ... |
| ... | ... | ... | ... | ... |

### Defects Found (if any)
- **DEF-01:** Test ID, Steps to Reproduce, Expected vs Actual, Console/Network/SQL output, Screenshot path.
```
