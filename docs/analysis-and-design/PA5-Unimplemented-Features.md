# PA5 — Unimplemented Goals & Remaining Scope

**Date:** 09/Dec/2026  
**Scope:** Reconciled against the PA4 “Still to build (Planned for PA5)” status tables, `src/` through migration `0031` (`0031_pa5_unimplemented_completion.sql`), and [`PA5-Scope-Cuts.md`](./PA5-Scope-Cuts.md). All core PA5 code targets (Reader Mode, Admin Mode, `pg_cron` jobs + `job-email-outbox`, Realtime publication, route-level code-splitting, and pgTAP tests through `0031`) are now implemented and verified (10 pgTAP suites, 166/166 assertions passing).

All primary Admin screens (**Dashboard**, **Circulation**, **Books**, **Acquisitions**, **Queues**, **People**, **Money**, **Reports**, **Notifications**, and **Staff Profile & Sessions**) and primary Reader screens (**Discover**, **Wishlist & Reservation** + Queue Detail, **My Loans / Fines / Payment History**, **Suggestions**, **ShelfHelp AI Assistant**, **Notifications**, and **Profile / Membership / Sessions**) are now implemented.

---

## Completed Since 30/Nov/2026 (`0019` → `0030`)

- **Admin Mode:** Dashboard KPIs & rankings (`UC-27`), Reports & Exports (`CSV`/`Excel`/`PDF`), Acquisitions suggestion review & batch receiving (`UC-24`/`UC-25`), People directory + account status + counter membership administration (`UC-31`), Money receipt detail + manual receipts + general reversals + unified export modal (`UC-23`), Staff Profile avatar editor (`UC-04`) & Active Sessions (`UC-32`), Admin Notification Center (`UC-28`), and `audit_logs` staff audit trail (`FR-SYS-03`).
- **Reader Mode:** Membership plans/checkout/entitlements (`UC-05`), Profile editing + password change + avatar crop/upload (`UC-04`), Book Suggestions (`UC-16`), ShelfHelp AI Assistant with HNSW vector search & persistent chat history (`UC-17`), Reader Notification Center with realtime bell (`UC-28`), unified **Wishlist & Reservation** + **Currently Queueing** detail view + full `BookDetailPage` reservation flow & server-side `UC-14` enforcement (`0030`).
- **Shared / Security / Schema:** Active Sessions (`UC-32`), `UC-02` server-side login lockout with `Retry-After` & “Keep me signed in” (`0029`), `avatars` bucket owner RLS (`0021`), `ttl-notifications` retention cron (`0023`), and all PA5 database tables (`memberships`, `email_outbox`, `suggestions`, `suggestion_groups`, `batches`, `batch_lines`, `batch_activity`, `chats`, `chat_messages`, `chat_usage_log`, `audit_logs`, `auth_login_attempts`, `books_embedding_hnsw_idx`, `rpc_match_books`, `rpc_get_book_queue`).

- **Completed in `0031` (09/Dec/2026):** Wishlist availability notifications with 24h dedup & `POL-07` priority (`FR-SRCH-06`), inline fine cap / auto-lost date / paid-plus-top-up breakdown (`FR-LOAN-05`), hardened & fee-bearing renewal (`FR-LOAN-03` / `DEC-52`), Edit Review UI (`FR-LOAN-04`), unified global status banners (`FR-GLOB-01`), global 404 / `ErrorBoundary` / `OfflineBanner` (`FR-GLOB-02`), 10 pure-SQL `pg_cron` jobs + `job-email-outbox` Edge Function, charge payment idempotency (`FR-SYS-02`), `supabase_realtime` publication on `copies`/`reservations`/`loan_items` + `LoansPage` subscription, `React.lazy`/`Suspense` route-level code-splitting, shared domain modules (`memberships`, `reservations`, `suggestions`), and pgTAP suites for `0030` & `0031` (10 files, 166/166 assertions).
- **Documentation Synced (09/Dec/2026):** `System-Context.md` (v1.5), `Container.md` (v1.5), `Component.md` (v1.6), `Deployment.md` (v1.5), `Project-Plan.md` (v3.0), `Test-Plan.md` (updated automated counts & ports), `component-api-request.mmd` & `component-api-scheduled-job.mmd`, and `.github/workflows/ci.yml` (`55321`).

---

## Remaining PA5 Submission Packaging Items

- **Manual Functional Test Cases, Test Execution Results & Bug Report** (`docs/management/PA5/testing/` — ≥ 50 manual functional test cases across ≥ 5 use cases including UC-17 AI Assistant).
- **Reflective Report & PA5 AI Usage Report** (`docs/management/PA5/`).
- **Export PA5 Git log & Render final PA5 PDFs** (converting all final `.md` deliverables in `docs/management/PA5/` to `.pdf` and packaging `PA5-Group07.zip`).
