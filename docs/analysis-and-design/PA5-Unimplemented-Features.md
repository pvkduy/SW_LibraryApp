# PA5 — Unimplemented Goals & Remaining Scope

**Date:** 09/Dec/2026  
**Scope:** Reconciled against the PA4 “Still to build (Planned for PA5)” status tables, `src/` through migration `0030` (`0030_reader_reservation_uc14.sql`), and [`PA5-Scope-Cuts.md`](./PA5-Scope-Cuts.md). Cut items (Sentry, Cloudflare Turnstile, Vitest/MSW, `embed-queue`, `copy_events`, custom `job_runs`, TanStack Query, React Router, `settings`/`settings_history` + feature flags, all-mutation idempotency gateway, full `_shared/adapters/`, and the separate student home dashboard `FR-HOME-01` + standalone `/browse/new` and `/browse/top` routes) are excluded; partially cut items are restated below as their actual PA5 targets.

All primary Admin screens (**Dashboard**, **Circulation**, **Books**, **Acquisitions**, **Queues**, **People**, **Money**, **Reports**, **Notifications**, and **Staff Profile & Sessions**) and primary Reader screens (**Discover**, **Wishlist & Reservation** + Queue Detail, **My Loans / Fines / Payment History**, **Suggestions**, **ShelfHelp AI Assistant**, **Notifications**, and **Profile / Membership / Sessions**) are now implemented.

---

## Completed Since 30/Nov/2026 (`0019` → `0030`)

- **Admin Mode:** Dashboard KPIs & rankings (`UC-27`), Reports & Exports (`CSV`/`Excel`/`PDF`), Acquisitions suggestion review & batch receiving (`UC-24`/`UC-25`), People directory + account status + counter membership administration (`UC-31`), Money receipt detail + manual receipts + general reversals + unified export modal (`UC-23`), Staff Profile avatar editor (`UC-04`) & Active Sessions (`UC-32`), Admin Notification Center (`UC-28`), and `audit_logs` staff audit trail (`FR-SYS-03`).
- **Reader Mode:** Membership plans/checkout/entitlements (`UC-05`), Profile editing + password change + avatar crop/upload (`UC-04`), Book Suggestions (`UC-16`), ShelfHelp AI Assistant with HNSW vector search & persistent chat history (`UC-17`), Reader Notification Center with realtime bell (`UC-28`), unified **Wishlist & Reservation** + **Currently Queueing** detail view + full `BookDetailPage` reservation flow & server-side `UC-14` enforcement (`0030`).
- **Shared / Security / Schema:** Active Sessions (`UC-32`), `UC-02` server-side login lockout with `Retry-After` & “Keep me signed in” (`0029`), `avatars` bucket owner RLS (`0021`), `ttl-notifications` retention cron (`0023`), and all PA5 database tables (`memberships`, `email_outbox`, `suggestions`, `suggestion_groups`, `batches`, `batch_lines`, `batch_activity`, `chats`, `chat_messages`, `chat_usage_log`, `audit_logs`, `auth_login_attempts`, `books_embedding_hnsw_idx`, `rpc_match_books`, `rpc_get_book_queue`).

---

## Admin Mode

### Remaining
- **None of the core PA5 admin screens are missing.** Remaining admin-adjacent work is limited to scheduled backend automation and E2E test coverage below.

---

## Reader Mode

### Missing
- **Wishlist availability notifications** — `FR-SRCH-06` (`UC-08 §3.1`). Wishlist add/remove/list and auto-clear on reservation are implemented, but the copy-becomes-available event (`return`, `receive`, or `unfreeze` when no reservation queue exists) does not yet enqueue in-app/email alerts to wishlisted readers with 24-hour deduplication.

### Partial / needs completion
- **Fine display details** — `FR-LOAN-05`. `FinesPage` and `LoansPage` show unpaid/paid charges and overdue status, but do not yet display the per-item replacement-price cap, scheduled lost-conversion date, and paid-plus-top-up fine reconciliation breakdown inline.
- **Renewal eligibility hardening** — `FR-LOAN-03`. `rpc_renew_loan` (`0022`) enforces `borrowed` status, renewal count limit, and waiting reservations, but still needs server-side checks for overdue timestamps, debt hold, and account status, plus fee-bearing renewal routing through payment first (`DEC-52`).
- **Review editing UI** — `FR-LOAN-04`. The backend (`submit-book-review`) already upserts reviews, but `LoansPage` hides the review action once a review is submitted instead of exposing an **Edit Review** button.
- **Global status banners** — `FR-GLOB-01`. Restricted and debt alerts exist in `ReaderLayout` and reservation ban notices appear on reservation/book-detail views, but global layout banners for active reservation bans, membership expiring soon, and pickup windows ending soon are not yet unified in `ReaderLayout`.
- **Global error / 404 / offline handling** — `FR-GLOB-02`. Book detail has a 404 card and auth has a 403 view, but an app-wide unknown-route 404 screen, an offline (`navigator.onLine`) banner that disables mutating actions, and a top-level React `ErrorBoundary` are still missing.

---

## Both Modes / Shared Backend & Platform Targets

- **Scheduled job handlers (`pg_cron`) & email dispatch** — `FR-SYS-01`, `FR-NOTIF-02`, `FR-NOTIF-03`, `FR-CART-06`, `FR-RES-03`. Only `ttl-notifications` (`0023`) is currently scheduled in `cron.job`, and `email_outbox` rows (`0020`, `0021`) are enqueued without a worker dispatching them. Still needed:
  - `job-nightly-loans` (overdue transitions, daily fine accrual, auto-lost conversion)
  - `job-due-notifications` (due-soon & overdue reminders)
  - `job-hold-expiry` (48-hour reservation hold expiry, strike/ban recording, and FIFO promotion)
  - `job-payment-expiry` (30-minute online / 48-hour counter payment expiry & copy release)
  - `job-membership-reminders` & `job-pickup-warnings`
  - `job-email-outbox` (SMTP/Mailpit delivery worker with retry/backoff)
  - `unverified-cleanup`, `ttl-cleanup`, `reconcile`, and 7-day `imports` Storage bucket cleanup
- **Payment idempotency on charge payments** — `FR-SYS-02`. `checkout-cart` and `purchase-membership` enforce `idempotency_key`; extend the same key check to `pay-reader-charges`.
- **Own `loan_items` realtime subscription** — Realtime subscriptions are active for `notifications`, `copies`, and `reservations`, but `LoansPage` does not yet subscribe to `postgres_changes` on `loan_items`.
- **Frontend route-level code-splitting** — `App.jsx` statically imports all Admin and Reader pages (production JS bundle ~1.15 MB); add `React.lazy` / `Suspense` splitting so Admin bundles are not downloaded in Reader mode.
- **Shared rules, schemas & test coverage** — Expand `@shelfhelp/shared` validation schemas/rules for newer PA5 modules (memberships, suggestions/batches, reservations, assistant), add pgTAP tests for `0029`/`0030` (`rpc_reserve_book` + `rpc_get_book_queue`), and expand Playwright E2E suites (`src/e2e/` currently covers `smoke`, `books`, `reader-book`, and `assistant`) to cover memberships, reservations, suggestions, acquisitions, people, money, and reports.

---

## Documentation, Mermaid Diagrams & Consistency

- **Verify / rerender edited Mermaid diagrams to `.png`** — Confirm all `.mmd` → `.png` pairs in `docs/management/PA5/` reflect final PA5 updates (including `Component.md` updates and `0030` reservation flow):
  - `docs/management/PA5/architecture/system-context/mermaid/system-context.mmd` → `system-context.png`
  - `docs/management/PA5/architecture/container/mermaid/container-part1.mmd` → `container-part1.png`
  - `docs/management/PA5/architecture/container/mermaid/container-part2.mmd` → `container-part2.png`
  - `docs/management/PA5/architecture/component/mermaid/component-webapp-reader.mmd` → `component-webapp-reader.png`
  - `docs/management/PA5/architecture/component/mermaid/component-webapp-admin.mmd` → `component-webapp-admin.png`
  - `docs/management/PA5/architecture/component/mermaid/component-api-request.mmd` → `component-api-request.png`
  - `docs/management/PA5/architecture/component/mermaid/component-api-scheduled-job.mmd` → `component-api-scheduled-job.png`
  - `docs/management/PA5/deployment/mermaid/deployment.mmd` → `deployment.png`
- **Update PA5 Project Plan** — Update `docs/management/PA5/project-plan/Project-Plan.md` from its PA3 v2.0 baseline (`SH-SDP-PA3`, `13/Nov/2026`, 31 use cases, Risk R4 adapter mention, Sprint 4 marked `Planned`) to PA5 actuals, 32 use cases (`UC-32`), and `PA5-Scope-Cuts.md`.
- **Render PA5 deliverable PDFs** — Update the PDF export script (cf. `docs/analysis-and-design/render-pa4-pdfs.mjs`) to target `docs/management/PA5/` and export final PDFs for Architecture, Use Cases, Vision, Project Plan, Test Plan, and Deployment (currently only `app-survey/`, `project-proposal/`, and `team-contract/` have PDFs).
