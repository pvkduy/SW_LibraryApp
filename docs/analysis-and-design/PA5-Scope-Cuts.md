# PA5 Scope Cuts and Simplifications

**Date:** 30/Nov/2026  
**Purpose:** Decide which unimplemented PA5 architectural targets should be cut or simplified for a course project, so the final stack is consistent, demoable, and easy to present.

**Related report:** [`PA5-Unimplemented-Features.md`](./PA5-Unimplemented-Features.md)

**Guiding rule:** Cut anything that is not visible in the demo, not graded, or requires an external account/secret. Prefer platform-native tools over custom plumbing.

---

## 1. Cut Outright

| Target | Why cut it | What to present instead |
|---|---|---|
| **Sentry** | External account, DSN configuration, source maps, and little visible value in a short demo. | React error boundary + toast + Supabase Edge Function/Postgres logs. Show the Supabase logs dashboard if asked. |
| **Cloudflare Turnstile** | Adds external keys, a CAPTCHA dependency, and can break local/demo login flows. | Supabase Auth rate limits + generic login errors + existing `429` handling. Mention CAPTCHA as future work. |
| **Vitest + MSW** | Another test runner and mock layer on top of existing pgTAP + Playwright. | Keep pgTAP and Playwright. If unit tests are required, use Node’s built-in `node:test` for a few shared pure functions. No MSW. |
| **`embed-queue` cron worker** | Background queue table + scheduled worker adds moving parts for a small catalog. | Use a one-time backfill script for existing books + inline embedding update in `save-book` when `embedding_hash` changes. |
| **`copy_events`** | `inventory_transactions` already records copy status and count history. | Present `inventory_transactions` as the copy audit trail. |
| **Custom `job_runs` table/UI** | Extra schema and admin UI for background jobs. | Use Supabase’s `cron.job_run_details` for run history. |
| **TanStack Query** | Large refactor for little visible gain; `supabase-js` + hooks already work. | Keep current data-fetching hooks. Mention query caching as future work. |
| **React Router** *(optional cut)* | Current manual router works for the demo; a late router migration risks breaking navigation. | Keep the current lightweight router. If there is spare time, add React Router only — not TanStack Query. |
| **`settings` table + feature flags** | Settings screen is already cut; defaults live in shared code. | Keep `@shelfhelp/shared` defaults and environment variables. |
| **Full all-mutation idempotency gateway** | Huge surface area; only checkout/payment actually need replay safety in the demo. | Keep the existing `checkout-cart` idempotency key; explain that Postgres RPCs provide the transaction boundary. |
| **Full `_shared/adapters/` suite** | Five interfaces is architecture theatre for this scope. | Keep at most one thin `providers.ts` module, or use direct calls. |
| **Separate student home dashboard (`FR-HOME-01` / `R-05`) & dedicated `/browse/new`, `/browse/top` grids (`R-08`)** | A standalone dashboard with pickup/due-soon cards and membership badge duplicates `My Loans` and `Profile`, and dedicated 24-per-page browse routes duplicate the main catalog. | Merge into the unified Catalog / Discover page (`/`, `R-05`/`R-06`), where the existing **"Popular This Week"** horizontal carousel (`FR-SRCH-04`) and the sortable/filterable **"All Titles"** grid already cover curated and recency/popularity browsing; global status banners remain in the reader shell (`FR-GLOB-01`). |

---

## 2. Keep — Worth Keeping for the App & Presentation

| Target | Why keep / how it fits |
|---|---|
| **React + Vite + Supabase** | Already working; clean SPA + Edge Functions + Postgres RPCs + RLS architecture. |
| **`pg_cron` scheduled jobs** | Pure SQL `pg_cron` jobs are cheap to add and keep data accurate: `nightly-loans`, `due-notifications`, `hold-expiry`, `payment-expiry`, `membership-reminders`, `pickup-warnings`, `email-outbox`, `unverified-cleanup`, `ttl-cleanup`, `reconcile`, plus scheduled import cleanup. Use `cron.job_run_details` instead of a custom `job_runs` table/UI. |
| **In-app notifications + Email outbox** | Notification center + `email_outbox` table dispatched by the `email-outbox` `pg_cron` job (with Mailpit locally / provider key in prod). |
| **Realtime subscriptions** | Keep `book-copies` realtime and add notification + loan-item realtime subscriptions for live UI updates. |
| **AI Assistant (`pgvector` + HNSW)** | Strong, visible demo feature using `books.embedding` + HNSW + `rpc_match_books` + `chat-send` (with one-time backfill + inline `save-book` sync instead of `embed-queue`). |
| **Active sessions + sign out other devices** | Security-visible UC-32 demo (`list-sessions`, `revoke-session`, `revoke-other-sessions`, "This device" badge). |
| **Lightweight `audit_logs` table** | Records sensitive status/money/role actions alongside immutable `receipts` and `inventory_transactions`. |
| **pgTAP + Playwright** | Existing automated database and E2E test evidence. |
| **Supabase logs + error boundary + Mailpit** | Credible observability and auth/notification email testing without Sentry. |

---

## 3. Simplified AI Assistant (Keep HNSW + Embeddings, Cut Queue Plumbing)

`books.embedding vector(1536)`, `embedding_hash`, and `embedding_model` already exist in `0001_init.sql`. Keeping HNSW and embeddings gives real semantic book recommendations without needing `embed-queue` or `_shared/adapters/`.

### How to implement it simply

1. **HNSW index (1 SQL statement in a migration):**
   ```sql
   create index if not exists books_embedding_hnsw_idx
     on public.books using hnsw (embedding vector_cosine_ops);
   ```
2. **Vector search RPC (`rpc_match_books`):**
   - Takes `query_embedding vector(1536)` plus optional filters (`p_available_only`, `p_category`, `p_limit`).
   - Returns the top 10–15 active books ordered by cosine distance (`embedding <=> query_embedding`).
3. **One-time backfill + inline sync (no `embed-queue`):**
   - Run a short one-time Node/Deno script to embed all existing books where `embedding is null` using `title + authors + description + category + keywords`.
   - In `save-book` (and optionally `import-books`), recompute the embedding inline only when `embedding_hash` changes.
4. **One `chat-send` Edge Function + direct API helper:**
   - Call the embedding & LLM APIs via direct `fetch` in a small `_shared/ai.ts` helper (no `Embedder` / `LlmClient` adapter interfaces).
   - Flow: embed user prompt → call `rpc_match_books` (fallback to `rpc_search_books` if needed) → one grounded LLM call using only the returned books (`id`, `title`, `authors`, `description`, `available_copies`, `rating_avg`) → return reply + clickable book IDs.
5. **Simple Chat UI with Persistent Conversation History (`chats` + `chat_messages`):**
   - One reader chat drawer/page wired to `chat-send`, with a simple chat history menu (`New chat`, length-limited `Rename`, and `Delete`), starter prompts, typing indicator, plain text queries and responses, and clickable book cards/links that open `BookDetailPage` (follow-up chips removed).
   - Rate limit (`20/hour`, `100/day`) is enforced globally per student (`uid`) across all conversations.

---

### Honest architecture statement

> “External integrations are isolated behind small shared provider functions. We use Supabase Auth for auth email, a local payment simulator, and direct ISBN lookup. A full adapter interface layer is future work.”

---

## 7. Suggested PA5 Architecture Story

> “React SPA → Supabase Edge Functions → Postgres RPCs and RLS. Semantic AI book recommendations run on `pgvector` HNSW + one `chat-send` Edge Function. Scheduled work (`nightly-loans`, `hold-expiry`, `payment-expiry`, reminders, `email-outbox`, cleanup, and `reconcile`) runs as `pg_cron` jobs. Notifications use Realtime + `email_outbox`. Sensitive money and inventory records are immutable. Access control is Supabase Auth + RLS + Edge Function role checks. Testing is pgTAP + Playwright. Observability uses Supabase platform logs plus a React error boundary.”

This fits on one slide and is easy to defend.

---

## 8. Documentation Hygiene

If these targets are cut, update the architecture docs and SHELFHELP_FULLSPECS and speckit files to remove them
- Sentry, Cloudflare Turnstile, Vitest/MSW
- `embed-queue` background worker (replaced by backfill script + inline embed on `save-book`)
- TanStack Query, React Router (if cut)
- Full adapter suite and all-mutation idempotency gateway
