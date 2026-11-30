# PA5 — Unimplemented Goals & Remaining Scope

**Date:** 30/Nov/2026  
**Scope:** Reconciled against the PA4 “Still to build (Planned for PA5)” status tables, `src/` through migration `0018`, and [`PA5-Scope-Cuts.md`](./PA5-Scope-Cuts.md). Cut items (Sentry, Cloudflare Turnstile, Vitest/MSW, `embed-queue`, `copy_events`, custom `job_runs`, TanStack Query, React Router, `settings`/`settings_history` + feature flags, all-mutation idempotency gateway, and full `_shared/adapters/`) are excluded; partially cut items are restated below as their actual PA5 targets.

Current implemented admin screens are **Circulation**, **Books**, **Queues**, and **Money**. Current reader screens are **Discover**, **Wishlist**, **Loans**, **Fines**, **Reservations**, and a read-only **Profile**.

---

## Admin Mode

### Missing

- **Dashboard / analytics** — `FR-ANLY-01`, `FR-ANLY-02` (UC-27). Build the 8 KPI cards, range selector, category trend chart, and top-10 borrowed titles (`get_dashboard_kpis`, `get_rankings`); replace the placeholder Dashboard nav view.
- **Reports and exports** — `FR-ANLY-04` (UC-27). Build Circulation, Fines & Revenues, and Inventory preset reports with CSV/PDF/Excel export, 20,000-row guard, and Vietnamese-font PDF; replace the placeholder Reports nav view.
- **Suggestion review** — `FR-SUGG-03`, `FR-SUGG-04`, `FR-SUGG-09` (UC-24). Add suggestion grouping, justification view, reject-with-reason, add-to-batch, and requester notification flow.
- **Acquisition batches** — `FR-SUGG-05`, `FR-SUGG-07`, `FR-SUGG-08` (UC-24/25). Add batch creation, quantity editing, “ordered” lock, line receiving, staging location, auto-close, and `batch_receipt` transactions.
- **Student directory / People** — `FR-SET-03` (UC-31). Build student search, filters, master/detail view, membership and strike history, and `view_student` audit-on-open; replace the placeholder People nav view.
- **Account status actions** — `FR-AUTH-07`, `FR-AUTH-08` (UC-31). Add Set Inactive, Restore checklist, restore note, student notification, and audit entry.
- **Membership administration** — `FR-MEM-07`, `FR-MEM-10` (UC-31). Add counter membership register/renew, refund/terminate, and membership snapshot/receipt creation.
- **Receipt detail** — `FR-RCPT-03` (UC-23). Allow Money ledger rows to open a detail panel with reference, reversal link, creator, and printable view.
- **Manual receipt** — `FR-RCPT-04` (UC-23). Add manual receipt form with mandatory reason, reference, and `manual` receipt flag (`create-manual-receipt`).
- **General receipt reversal/refund** — `FR-RCPT-05` (UC-23). Add admin reversal action (`reverse-receipt`), reason-code selector, and linked negative receipt workflow beyond the automatic lost-return/cancellation reversals.
- **Receipt log export** — `FR-RCPT-02` (UC-23). Add export to the existing Money ledger filtering/search/pagination view.

### Partial / needs completion

- **Receipt ledger** — `FR-RCPT-01`, `FR-RCPT-06` are largely implemented (receipts are produced and immutable); remaining work is detail, manual entry, general reversal, and export above.
- **Staff audit trail** — `FR-SYS-03`. Copy movement/condition history is already covered by `inventory_transactions`; remaining work is adding the immutable `audit_logs` table and writing entries for status changes, money actions, role changes, restores, condition corrections, and staff views of student detail.

---

## Reader Mode

### Missing

- **Full home dashboard** — `FR-HOME-01` (R-05). Add status banners, ready-for-pickup cards with countdowns, due-soon/overdue cards, membership badge, New Arrivals row, and Top Books row alongside the existing catalog greeting and “Popular This Week” row.
- **Dedicated browse views** — `FR-SRCH-04`. Add paginated 24-per-page grids for New Arrivals and Top Books.
- **Membership** — `FR-MEM-01`–`FR-MEM-05`, `FR-MEM-08` (UC-05). Build the plans page, `purchase-membership` purchase/renew flow, membership status/history, expiry reminders, and real entitlement resolution (removing the `isMember = false` hardcode in checkout).
- **Profile editing and password change** — `FR-PROF-01`, `FR-PROF-02` (UC-04). Add name/phone/faculty edit, unsaved-changes confirmation, and current-password re-authentication flow to the currently read-only Profile view.
- **Avatar upload/crop/removal** — `FR-PROF-03` (UC-04). Add avatar UI, crop/resize pipeline, 300 KB limit enforcement, and `avatars` bucket owner storage policies.
- **Book suggestions** — `FR-SUGG-01`, `FR-SUGG-02` (UC-16). Add submit form, catalog/group matching, max-five-open rule, status timeline, rejection reason display, and withdraw action.
- **AI assistant** — `FR-AI-01`–`FR-AI-07` (UC-17). Replace the placeholder hint with: `books_embedding_hnsw_idx` HNSW index, `rpc_match_books` vector search RPC, a one-time backfill script for existing books where `embedding is null`, inline embedding sync in `save-book` when `embedding_hash` changes, the `chat-send` Edge Function (calling embedding/LLM APIs via direct `fetch` in `_shared/ai.ts`, with keyword fallback), and a session-state chat drawer/page rendering clickable book cards (`chats` persistence optional).
- **Notification center** — `FR-NOTIF-01` (UC-28). Build reader notification list, unread badge, mark-one/mark-all read, deep links, and realtime badge (repointing the reader bell away from Reservations).
- **Scheduled email and in-app reminders** — `FR-NOTIF-02`, `FR-NOTIF-03`. Add `email_outbox`, due-date, overdue, membership-expiry, pickup-ending, and lost-warning schedules, plus outbox email dispatch (direct `fetch`/SMTP helper; Mailpit locally).
- **Wishlist availability notifications** — `FR-SRCH-06` (partial). Wire the “notify when available with no queue” event onto existing wishlist add/remove/list behavior.

### Partial / needs completion

- **Fine display** — `FR-LOAN-05`. Extend unpaid charges and payment history to display running fines, replacement-price caps, lost-conversion dates, and paid-plus-top-up fine reconciliation together.
- **Renewal eligibility** — `FR-LOAN-03`. Extend current checks (status, two-renewal limit, waiting reservations) to also enforce overdue status, debt hold, item limit, and fee-bearing renewal through payment first.
- **Review editing** — `FR-LOAN-04`. Expose review editing in the UI after submission (the backend already upserts reviews).
- **Status banners** — `FR-GLOB-01`. Add reservation ban, membership expiring, and pickup ending banners alongside existing restricted and debt banners.
- **Global error/404/offline handling** — `FR-GLOB-02`. Add a global 404 page, an offline banner that disables mutating actions, and a React error boundary + toast notifications alongside the existing 403 page.
- **Payment expiry and reservation hold expiry** — `FR-CART-06`, `FR-RES-03`. Add the scheduled payment-expiry and 48-hour hold-expiry/strike `pg_cron` jobs alongside existing action-time checks.

---

## Both Modes / Shared Backend & Platform Targets

- **Active sessions (UC-32 / FR-AUTH-11)** — Build `/profile/sessions` and `/admin/profile/sessions` screens, `list-sessions`, `revoke-session`, and `revoke-other-sessions` Edge Functions against the Auth Admin API, the “This device” badge, and EC-37/EC-39 handling.
- **UC-02 auth hardening** — Add server-enforced 5-failures/15-minute identifier lockout with 10-minute block and `Retry-After` (alongside Supabase Auth rate limits and existing client `429` handling), per-IP/device rate limiting, and the “Keep me signed in” refresh-token-only persistence toggle.
- **Frontend code-splitting** — Add route-level `React.lazy` / `Suspense` code-splitting so Admin code is not bundled with Reader navigation (keeping the existing lightweight manual router and `supabase-js` hooks).
- **Payment idempotency keys** — `FR-SYS-02`. Extend idempotency-key enforcement (already present on `checkout-cart`) to remaining payment mutations (`purchase-membership`, `pay-reader-charges`).
- **Scheduled job handlers (`pg_cron`)** — Add `pg_cron` schedules (using Supabase’s built-in `cron.job_run_details` for run history) and Edge Function / SQL handlers for: `job-nightly-loans`, `job-due-notifications`, `job-hold-expiry`, `job-payment-expiry`, `job-membership-reminders`, `job-pickup-warnings`, `job-email-outbox`, `unverified-cleanup`, `ttl-cleanup`, `reconcile`, and 7-day `imports` cleanup.
- **Remaining database tables & indexes** — Add migrations for `memberships`, `email_outbox`, `suggestions` (and `suggestion_groups`), `batches` (and `batch_lines`, `batch_activity`), `audit_logs`, `books_embedding_hnsw_idx`, and `rpc_match_books` (`chats` / `chat_messages` only if persistent history is desired).
- **Realtime subscriptions** — Add notification and own `loan_items` realtime subscriptions alongside the existing book-detail copy subscription.
- **Storage operations** — Add scheduled 7-day `imports` bucket cleanup and `avatars` owner-path storage policies.
- **Shared rules, schemas & test coverage** — Complete `@shelfhelp/shared` rules and schemas for remaining PA5 modules (memberships, full renewal/fine/loss rules, suggestions/batches, assistant); expand pgTAP (`src/supabase/tests/`) and Playwright E2E (`src/e2e/`) suites (plus optional `node:test` unit tests for pure shared helpers).

---

## Documentation, Mermaid Diagrams & Consistency

- **Rerender edited Mermaid diagrams to `.png`** — Regenerate the six PA5-updated Mermaid diagrams whose `.mmd` sources changed while `.png` renders are still pre-cut PA4 versions:
  - `docs/management/PA5/architecture/system-context/mermaid/system-context.mmd` → `system-context.png`
  - `docs/management/PA5/architecture/container/mermaid/container-part1.mmd` → `container-part1.png`
  - `docs/management/PA5/architecture/container/mermaid/container-part2.mmd` → `container-part2.png`
  - `docs/management/PA5/architecture/component/mermaid/component-api-request.mmd` → `component-api-request.png`
  - `docs/management/PA5/architecture/component/mermaid/component-api-scheduled-job.mmd` → `component-api-scheduled-job.png`
  - `docs/management/PA5/deployment/mermaid/deployment.mmd` → `deployment.png`
- **Fix PA5 Use-Case Diagram links and references** — Update `docs/management/PA5/use-case/Use-Case-Diagrams.md` so Diagrams 2–5 reference local `mermaid/02..05.png` instead of `../../PA3/use-case-diagrams/mermaid/*.png`, and update §8 References to point to the PA5 use-case, vision, and diagram files.
- **Update PA5 Project Plan** — Update `docs/management/PA5/project-plan/Project-Plan.md` from its PA3 v2.0 baseline (`SH-SDP-PA3`, `13/Nov/2026`, `PA3-Group07.zip`, 31 use cases, Risk R4 adapter mention, Sprint 4 marked `Planned`) to PA5 actuals, 32 use cases (`UC-32`), and `PA5-Scope-Cuts.md`.
- **Clean up PA5 Architecture & Deployment headers and stale references** — Update `# PA4 Software Architecture` titles in `docs/management/PA5/architecture/` and `deployment/` to PA5; update `System-Context.md` §1.3 R3 (`Vision-Document.md` v2.1 → v2.2) and §2.4 (`Delivery across PA1–PA4`); fix residual pre-cut wording in `Component.md` §7 (`Business Command Handlers` row still mentioning `Integration Adapters` and `Job Tracking & Error Logger`); and update implementation status tables as PA5 features are completed.
- **Clean up residual pre-cut phrasing in Speckit specs** — Align `src/speckit/specs/014-platform/spec.md` SC-002 (*“Every mutating Edge Function is retry-safe via idempotency key”*), `012-assistant/spec.md` (FR-AI-01 *“conversation list with delete”*, §Edge Cases *“30-day TTL”*, `ChatConversation`), `000-core/spec.md` (role tables referencing `settings`), and `SHELFHELP_FULLSPEC.md` (§4.18/§4.19/FR-MEM-01/02 stray `settings` phrasing) with `PA5-Scope-Cuts.md`.
- **Render PA5 deliverable PDFs** — Update the PDF export script (cf. `docs/analysis-and-design/render-pa4-pdfs.mjs`) to target `docs/management/PA5/` and regenerate final PA5 PDFs after all docs and Mermaid diagrams are updated.
