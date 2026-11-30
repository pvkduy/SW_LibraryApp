# Team HCD (Group 7) - VNUHCM University of Science

# ShelfHelp: Smart Library Management System

## PA5 Use-Case Change Log

**Version:** 1.0  
**Date:** 30/Nov/2026  
**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Team HCD

---

## Revision History

| Date        | Version | Description                                | Author          |
| :---------- | :------ | :----------------------------------------- | :-------------- |
| 30/Nov/2026 | 1.0     | Initial PA5 change log recording all scope-cut impacts on use-case documents | Nguyễn Anh Khôi |

---

## Overview

This document records all changes made in the **PA5 use-case directory** relative to the PA4 baseline. Changes stem from the PA5 scope cuts defined in `docs/analysis-and-design/PA5-Scope-Cuts.md`. PA3 and PA4 originals remain untouched; all edits live exclusively in `docs/management/PA5/use-case/`.

---

## 1. UC-02 — Sign in and sign out (v1.3)

**Section:** §3.5 Failed-Attempt Throttling and Lockout  
**Change:** The sentence "the system should also consider a CAPTCHA challenge before the lockout threshold" has been updated to reflect that **Cloudflare Turnstile is out of scope**. Supabase Auth's built-in rate limiting and 429 responses serve as the bot-protection layer alongside the per-identifier lockout.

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

## 4. UC-11 — My active loans (PA5 annotation)

**Section:** §3.1 Real-Time Fine Computation and Cap Display  
**Change:** Cron job name corrected from the placeholder `accrue-overdue-fines` to the canonical name `job-nightly-loans` per FR-SYS-01.

> **Spec reference:** FR-SYS-01 in FULLSPEC §9.6.

---

## 5. UC-17 — Get research recommendations (v1.1)

**Sections affected:** §2.1 step 8, §2.2.4, §5.1  
**Changes:**

- **§2.1 step 8:** Persistence of conversation exchange to `ai_conversations` and `ai_messages` tables has been replaced with session-state management. Chat history is maintained for the duration of the browser session; persistent storage of conversation threads is optional and not required for the core flow.
- **§2.2.4 Managing Chat Sessions:** The "Delete" action now clears the in-session conversation memory buffer (instead of removing rows from PostgreSQL). An optional note is added for implementations that enable persistent chat storage.
- **§5.1 Postconditions:** Reworded from "conversation thread and messages persisted in PostgreSQL" to "session conversation context is updated with the new exchange."

> **Scope cut referenced:** `chats`/`chat_messages` persistence → React session state.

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

## Files NOT Changed

The following use-case files were reviewed and determined to require no edits (no scope-cut-impacted language found):

UC-01, UC-03, UC-04, UC-06, UC-07, UC-08, UC-09, UC-12, UC-13, UC-14, UC-15, UC-16, UC-18, UC-20, UC-21, UC-22, UC-23, UC-24, UC-25, UC-26, UC-27, UC-28, UC-29, UC-30, UC-31, UC-32

> **Note:** Idempotency references in UC text that describe business logic (e.g., "prevent double payment"), `audit_logs` table references, and `inventory_transactions` immutability references are **not** scope-cut items and remain valid.
