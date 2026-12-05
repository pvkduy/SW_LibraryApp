# Team HCD (Group 7) - VNUHCM University of Science

# ShelfHelp: Smart Library Management System

## PA5 Use-Case Change Log

**Version:** 1.1  
**Date:** 05/Dec/2026  
**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Team HCD

---

## Revision History

| Date        | Version | Description                                | Author          |
| :---------- | :------ | :----------------------------------------- | :-------------- |
| 30/Nov/2026 | 1.0     | Initial PA5 change log recording all scope-cut impacts on use-case documents | Nguyễn Anh Khôi |
| 05/Dec/2026 | 1.1     | Recorded UC-11, spec (`FR-LOAN-10` / `TS-64`), and C4 Component updates for reader Payment History and PNG receipt export | Nguyễn Anh Khôi |

---

## Overview

This document records all changes made in the **PA5 use-case directory** relative to the PA4 baseline. Changes stem from the PA5 scope cuts defined in `docs/analysis-and-design/PA5-Scope-Cuts.md`. PA3 and PA4 originals remain untouched; all edits live exclusively in `docs/management/PA5/use-case/`.

---

## 1. UC-02 — Sign in and sign out (v1.3)

**Section:** §3.5 Failed-Attempt Throttling and Lockout  
**Change:** The sentence "the system should also consider a CAPTCHA challenge before the lockout threshold" has been updated to reflect that **Cloudflare Turnstile is out of scope**. Supabase Auth's built-in rate limiting and 429 responses serve as the bot-protection layer alongside the per-identifier lockout. (Minor rewording in §2.1 step 8 also clarifies the student landing screen as the Catalog / Discover view.)

> **Scope cut referenced:** Cloudflare Turnstile → Supabase Auth rate limits + 429 handling.

---

## 2. UC-05 — Manage membership (v1.1)

**Section:** §3.1 Membership Snapshot Immutability  
**Change:** The reference to "global system policies or plan parameters in the `settings` table" has been updated. Policy defaults now live in `@shelfhelp/shared` and environment variables. The runtime `settings` table (and `settings_history`) are out of scope. Membership snapshot immutability still applies because defaults are fixed at build time.

> **Scope cut referenced:** `settings`/`settings_history` tables → `@shelfhelp/shared` defaults + env vars.

---

## 3. UC-10 — Check out books (PA5 annotation)

**Section:** §3.3 Pickup Deadlines and Automated Expiration  
**Change:** Cron job name corrected from the placeholder `expire-held-items` to the canonical names defined in FR-SYS-01:
- `job-hold-expiry` — transitions overdue reservation holds to `expired`
- `job-payment-expiry` — transitions overdue payment windows to `expired`

> **Spec reference:** FR-SYS-01 in FULLSPEC §9.6.

---

## 4. UC-11 — View loans, charges, and payment history (PA5 → v1.1)

**Sections affected:** §1.1, §2.1.3, §3.1  
**Changes:**

- **PA5 annotation (30/Nov/2026, §3.1):** Cron job name corrected from the placeholder `accrue-overdue-fines` to the canonical name `job-nightly-loans` per FR-SYS-01.
- **v1.1 (05/Dec/2026, §1.1 & §2.1.3):** Aligned Payment History & Receipt Details with the PA5 reader implementation:
  - Accessed from **My Loans** via the top-bar **Payment History** button (compacting to **Receipts** on narrow screens), alongside paid fine receipts under **My Loans → Fines → Paid**.
  - Merges immutable `public.receipts` with non-cancelled `public.loan_requests` (joined with `loan_items` and `payments`, deduplicating online-paid `borrow_fee` receipts against their parent request) so **free standard loans (`0₫`) and counter-pending borrow checkouts** also appear with their `RSH-XXXXXX` pickup code without inserting zero-amount rows into `public.receipts` (preserving `DEC-09`).
  - Uses a simple chronological card list (matching `Payment History.png`) and opens a checkout-style **Receipt Details** view that conditionally displays the pickup QR code only for loan/pickup transactions (omitted for fine and membership receipts) and replaces browser printing (`Print / Save PDF`) with client-side PNG image export (**Save Receipt**).
  - Corresponding updates applied to `FR-LOAN-10` / `TS-64` in `src/speckit/specs/005a-loans-reader/spec.md` and `src/speckit/specs/SHELFHELP_FULLSPEC.md`, and the **My Library** component in `docs/management/PA5/architecture/component/Component.md` (v1.5).

> **Spec reference:** `FR-LOAN-10`, `FR-SYS-01`, `DEC-09` in FULLSPEC §4.6, §9.6 & `000-core/spec.md`.

---

## 5. UC-17 — Get research recommendations (v1.1 → v1.2)

**Sections affected:** §1.1, §1.2, §2.1 steps 2–9, §2.2.2, §2.2.4, §3.1, §5.1  
**Changes:**

- **v1.1 (30/Nov/2026):** Standardized persistent storage table names from `ai_conversations` / `ai_messages` to `chats` / `chat_messages`, removed generated follow-up prompt chips, clarified global per-student rate limiting (`20/hour`, `100/day`), and added length-limited **Rename** (up to 80 chars) alongside **New Chat** and **Delete**.
- **v1.2 (03/Dec/2026):** Locked Google Gemini API as supporting AI provider, removed starter prompt chips and book `level` badges (no concrete `level` column in `books`), added `chat_usage_log` (service-role only, storing token counts and latency without message text) so chat deletion cannot reset rate limits, and documented gentle study-nudge vs. refusal behavior.

> **Spec reference:** `FR-AI-01`..`07`, `POL-15` in FULLSPEC §4.15 & §7 R-20.

---

## 6. UC-19 — Maintain catalog and copies (v1.2)

**Sections affected:** §2.1 step 7, §3.3  
**Changes:**

- **§2.1 step 7:** The bullet "Enqueues an asynchronous re-embedding task…" has been replaced with inline embedding sync: `save-book` updates `books.embedding` when any embedded field changes (detected via `embedding_hash`). A one-time backfill script covers books without an existing embedding. There is no background embed-queue worker.
- **§3.3 Search Vector and AI Re-embedding Pipeline:** Updated to reflect the inline sync approach. The reference to `book_embeddings` table has been corrected to `books.embedding` column. The phrase "automatically marks the book for background re-embedding" is replaced with an accurate description of the `embedding_hash`-based inline update.

> **Scope cut referenced:** `embed-queue` cron worker → inline `save-book` embedding sync + one-time backfill script.

---

## 7. Vision Document (v2.2)

**Sections affected:** §4.1 Product Perspective, §4.2 Assumption 4  
**Changes:**

- **§4.1:** "External interfaces include an abstract **PaymentProvider** adapter…" updated to: local payment gateway simulator invoked via a thin shared provider helper (full `PaymentProvider` adapter interface suite is out of scope per PA5 scope cuts).
- **§4.2 Assumption 4:** Updated to reflect that the system uses a thin provider helper rather than a full adapter interface suite. Postgres RPCs and the transaction boundary provide sufficient isolation.

> **Scope cut referenced:** full `_shared/adapters/` suite → direct `fetch` / thin provider helpers.

---

## 8. Use-Case Diagrams (v1.2)

**Change:** Version bumped from 1.1 (PA4) to 1.2 (PA5) and document title updated. Diagram content and use-case topology are unchanged — PA5 scope cuts remove implementation details but do not add or remove any use cases.

---

## 9. Terminology Alignment (Catalog / Discover View Rewording)

Minor screen-name phrasing in **UC-01** (§2.1 step 9), **UC-02** (§2.1 step 8), **UC-06** (§1.1, §2.1, §2.2.4), **UC-07** (§2.1, §2.2.4), **UC-11** (§2.1.2 step 1), and **UC-17** (§2.1 step 1) was reworded so that generic references to a reader "Home dashboard" or separate `/search` and `/browse` screens consistently refer to the **Catalog / Discover view (`/`)**.

> **Note:** Idempotency references in UC text that describe business logic (e.g., "prevent double payment"), `audit_logs` table references, and `inventory_transactions` immutability references are **not** scope-cut items and remain valid.
