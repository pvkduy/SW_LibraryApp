# Team HCD (Group 7) - VNUHCM University of Science

# ShelfHelp: Smart Library Management System

## PA5 Change Log

**Version:** 1.3  
**Date:** 23/Dec/2026  
**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Team HCD

---

## Revision History

| Date        | Version | Description                                                                                                              | Author          |
| :---------- | :------ | :----------------------------------------------------------------------------------------------------------------------- | :-------------- |
| 10/Dec/2026 | 1.0     | Consolidated PA5 change log relative to PA3/PA4 baselines: scope cuts, feature alignments, and final sync (`0031`)       | Nguyễn Anh Khôi |
| 15/Dec/2026 | 1.1     | Synced UC-17 (`1.1 → 1.2`) and `Component.md` with extended ShelfHelp AI structured filtering/sorting and Premium badges | Nguyễn Anh Khôi |
| 15/Dec/2026 | 1.2     | Final polish sync through migration `0036` (13 `pgTAP` suites / 210 assertions): `account_restore_ready` + Ready-to-Restore queue & deep-linked notifications (`0035`), virtual shelf auto-assigner (`0036`), ShelfHelp AI soft-suggest (`0.70`) & prompt-only reply language, scoped clerical condition audit correction modal, and UI validation/error-color standardization | Nguyễn Anh Khôi |
| 23/Dec/2026 | 1.3     | Final PA5 consistency sweep: aligned `UC-12` (`1.0 → 1.1`) with `RenewalCheckoutPage` paid-renewal checkout flow, aligned `UC-19` (`1.3 → 1.4`) and C4/Deployment views (`System-Context.md`, `Container.md`, `Component.md`, `Deployment.md`) with browser-side & `lookup-isbn` cover lookup + Catalog tier-change confirmation modal, synced `0036` scope notes, and updated Playwright suite count to **5 E2E specs** (`uc06-catalog.spec.ts`) | Nguyễn Anh Khôi |

---

## Overview

This document summarizes all changes in `docs/management/PA5/` relative to the PA3/PA4 baselines, covering PA5 scope cuts, feature alignments, and the final PA5 implementation sync through migration `0036`. PA3 and PA4 originals remain untouched.

---

## 1. Use-Case Specifications, Diagrams & Vision

| Document | Version | Summary of PA5 Changes |
| :--- | :--- | :--- |
| **UC-02** (Sign in / sign out) | `1.1 → 1.2` | Replaced Cloudflare Turnstile/CAPTCHA note (§3.5) with Supabase Auth rate limiting + `429` handling alongside server lockout; removed stale PA4 status banner. |
| **UC-05** (Manage membership) | `1.0 → 1.1` | Replaced runtime `settings`/`settings_history` table reference (§3.1) with `@shelfhelp/shared` build-time defaults and env vars; snapshot immutability retained. |
| **UC-10** (Check out books) | PA5 note | Corrected placeholder cron job `expire-held-items` (§3.3) to `job-hold-expiry` and `job-payment-expiry`. |
| **UC-11** (Loans, charges & receipts) | `1.0 → 1.1` | Corrected cron job `accrue-overdue-fines` → `job-nightly-loans` (§3.1); aligned Payment History (§1.1, §2.1.3) to merge `receipts` with non-cancelled `loan_requests`/`payments` (without inserting zero-amount receipt rows), show pickup QR conditionally, and export PNG via **Save Receipt**. |
| **UC-12** (Renew a loan) | `1.0 → 1.1` | Aligned non-member Premium renewal flow (§2.2.5) with dedicated `RenewalCheckoutPage` payment method selection (`Mobile Banking` / `Credit / Debit Card`), atomic `renew-loan` (`pay_renewal_fee: true`) settlement, and Transaction Completed receipt screen. |
| **UC-17** (AI research assistant) | `1.0 → 1.3` | Locked Google Gemini API; standardized `chats`/`chat_messages` + service-role `chat_usage_log` (tamper-proof `20/hr`, `100/day` limits); added chat **Rename** (≤80 chars); removed prompt chips & `level` badges; clarified study-nudge vs. refusal behavior; added server-enforced structured filtering/sorting (Standard/Premium `collection`, availability, language, category, year range, rating, page bounds, author, publisher, sort order, result count, and server-only active-loan exclusion), pure browse/filter queries, `Premium` badges, soft suggestion fallback (`partial_match` / `0.70` similarity threshold), and prompt-only reply language enforcement. |
| **UC-18** (Resolve lost-book case) | `1.1 → 1.2` | Replaced manual student "Request Review" button with automatic `account_restore_ready` staff notification + Admin **Ready to Restore** queue/dot (`0035`); aligned restoration checklist to 2-point automated clearance + mandatory Staff Verification attestation and Verification Note. |
| **UC-19** (Catalog & copies) | `1.1 → 1.4` | Replaced async `embed-queue` worker and `book_embeddings` (§2.1, §3.3) with inline `save-book` sync via `embedding_hash` on `books.embedding` + one-time backfill script; added automatic virtual shelf assignment (`assign_virtual_shelf_location`, 20 active copies/shelf) when `shelf_location` is omitted (`0036`); documented local-DB-first `lookup-isbn` with `covers.openlibrary.org` cover fallback, automatic/manual browser cover lookup in `BookEditorModal`, and the Confirm Tier Change modal for Standard/Premium switching. |
| **UC-21** (Process book return) | `1.0 → 1.1` | Clarified scoped **Clerical Condition Audit Correction** modal for post-return clerical logging fixes (audit log only; does not auto-mutate copy status or billing). |
| **UC-25** (Receive shipment) | `1.1 → 1.2` | Documented automatic virtual shelf assignment (`0036`) when target shelf staging location is omitted on shipment receipt. |
| **UC-28** (View notifications) | `1.1 → 1.2` | Enabled full-card clickable deep links for Reader and Admin notifications (`0035`, `notificationLinks.js`). |
| **UC-31** (Manage students) | `1.1 → 1.2` | Added **Ready to Restore** KPI filter queue, People sidebar notification dot, and 2-point automated restoration checklist + attestation (`0035`). |
| **UC-32** (Manage active sessions) | `1.0` | Removed stale PA4 "not implemented" status banner (implemented in PA5). |
| **Terminology alignment** | — | Reworded generic "Home dashboard" / `/search` / `/browse` references in UC-01, UC-02, UC-06, UC-07, UC-11, and UC-17 to **Catalog / Discover view (`/`)**. |
| **Use-Case Diagrams** | `1.1 → 1.2` | Bumped to PA5 title/version; diagram topology unchanged across all 32 use cases (`UC-01`–`UC-32`). |
| **Vision Document** | `2.1 → 2.3` | Replaced full `PaymentProvider` adapter suite (§4.1, §4.2) with local payment simulator invoked via a thin shared provider helper; expanded §5.14 Key Application Workflows to 4 end-to-end workflows with standalone Mermaid sources and PNG embeds. |

> **Note:** Business-level idempotency (e.g., preventing double payment), `audit_logs`, and `inventory_transactions` immutability are **not** scope cuts and remain in force.

---

## 2. Software Architecture & Deployment Views (`v1.3 → v2.0`)

All four C4 documents (`System-Context.md`, `Container.md`, `Component.md`, `Deployment.md`) share these PA5 updates relative to the PA4 `v1.3` baseline:

- **PA5 scope cuts applied:** Removed Sentry, Cloudflare Turnstile, Vitest/MSW, `job-embed-queue`, `copy_events`, custom `job_runs` (uses `cron.job_run_details`), runtime `settings`, TanStack Query, React Router, all-mutation idempotency gateway, and full `_shared/adapters/` suite.
- **Completed PA5 status through migration `0036`:** Transitioned implementation-status sections from PA4/planned splits to the completed PA5 state (route-level `React.lazy`/`Suspense` code-splitting, `ErrorBoundary`, `OfflineBanner`, 404, global status banners, UC-02 lockout, UC-32 sessions, deep-linked notifications & Ready-to-Restore queue (`0035`), virtual shelf auto-assigner (`0036`), `RenewalCheckoutPage`, browser/API cover lookup, **13 `pgTAP` suites / 210 assertions**, and **5 Playwright E2E specs**).
- **UC-32 session mechanism:** Updated `list-sessions`, `revoke-session`, and `revoke-other-sessions` from GoTrue Auth Admin API calls to `SECURITY DEFINER` SQL RPCs (`rpc_list_own_sessions_for_user`, `rpc_revoke_own_session_for_user`, `rpc_revoke_other_sessions_for_user`) against `auth.sessions` / `auth.refresh_tokens`.
- **Ledger immutability:** Added `memberships` (snapshot fields) and `batch_activity` alongside `receipts`, `inventory_transactions`, and `audit_logs`.

### View-Specific Updates

| Document | View-Specific Changes |
| :--- | :--- |
| **`System-Context.md`** (`v2.0`) | Updated scope/framing to PA1–PA5 completion (§1, §2, §4, §5). |
| **`Container.md`** (`v2.0`) | Renamed `set-account-inactive` → `set-student-inactive` (§4); updated `supabase_realtime` publication tables to `notifications`, `copies`, `reservations`, `loan_items` (§4, §9); documented `avatars` owner RLS and `imports-storage-cleanup` (§9). |
| **`Component.md`** (`v2.0`) & API Mermaid diagrams | Updated Web App catalogue (§5.1–§5.2) with reader Payment History + PNG export, fee-bearing renewal, review edit, fine cap/auto-lost display, and `App.jsx` code-splitting; expanded command surface (§7.1, §8) from 24 to **50 business Edge Functions** (+ `hello` and 4 `_shared/` helpers) and **11 pure-SQL `pg_cron` jobs** + `job-email-outbox`; aligned RPC names; regenerated `component-api-request.{mmd,png}` (removed obsolete `jobLogger → db` edge) and `component-api-scheduled-job.{mmd,png}` (updated to `pg_cron SQL jobs + job-email-outbox`, removed `AI Provider` node/edge). |
| **`Deployment.md`** (`v2.0`) | Locked AI Provider to **Google Gemini API** (`gemini-embedding-001`, `gemini-3.5-flash-lite`); added direct PostgREST RLS writes on own `chats` rows (§4.2); aligned local Docker/Supabase ports with `config.toml` (`55321` API, `55322` Postgres, `55323` Studio, `55324` Mailpit/Inbucket); noted ~306 kB main Vite JS bundle with isolated Admin chunks (§4.5, §5). |

---

## 3. Project Management & Testing

- **`Project-Plan.md` (`v2.0 → v3.0`, `SH-SDP-PA5`):** Updated scope to 32 active use cases (`UC-01`–`UC-32`), recorded Sprint 4 (`Build 2`, `0018`) and Sprint 5 (`Code Complete`, `0031`, 166/166 `pgTAP`, 4 Playwright specs, 108/108 FR coverage) execution summaries and Gantt statuses, aligned Risks **R4** (inline/backfill embeddings + `_shared/ai.ts` Gemini fallback) and **R5** (32 UCs + `pgTAP`), and updated submission target to `PA5-Group07.zip`.
- **`Test-Plan.md` (`v1.1`, PA5):** Master Test Plan synced through migration `0036`—covering all 50 Edge Functions, full schema & immutability checks, **13 `pgTAP` suites (210 assertions)**, **5 Playwright E2E specs** (`smoke`, `books`, `reader-book`, `assistant`, `uc06-catalog`), local test ports (`55321`/`55324`), Sprint 5 actuals, and explicit PA5 scope exclusions.
