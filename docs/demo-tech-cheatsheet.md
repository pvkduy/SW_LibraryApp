# ShelfHelp — Demo Tech & Supabase Survival Guide

> **How to use this tonight:** Read Sections 1–4 once like a story (10 minutes). Skim Section 5 for the C4 diagrams. Tomorrow morning, review **Section 7 (Professor Quiz Q&A)** and **Section 8 (Buzzword Cheat Table)**.
>
> Everything in here matches your exact codebase (`src/`) and your final PA5 architecture docs (`docs/management/PA5/`).

---

## 1. The Whole System in 30 Seconds (The Bank Analogy)

Think of **ShelfHelp** like a modern bank branch:

1. **The Frontend (React + Vite)** is the **bank lobby & kiosk screen** in the user's browser. It looks nice, shows your balance, and lets you fill out forms—but you are **never** allowed to walk behind the counter and edit the bank's ledger yourself.
2. **Supabase** is the **entire bank building & security infrastructure** (the database vault, the ID card office, the file cabinet, the live announcement board, and the teller windows).
3. **PostgREST + RLS** is the **glass display window**—your browser can *read* data directly (like the book catalog or your own loans), because the database automatically hides everyone else's private rows.
4. **Edge Functions** are the **bank tellers behind the glass**. Whenever you want to do something important (borrow a book, pay a fine, return a copy, buy a membership), your browser sends a request to a teller. The teller checks your ID card (**JWT**), verifies you aren't banned, checks the rules, and passes the order to the vault.
5. **PostgreSQL RPCs** are the **vault's atomic machines**. They execute all database steps (lock the book copy, create the loan, create the receipt, write the audit log) as **one single all-or-nothing transaction**. If step 3 fails, steps 1 and 2 automatically undo themselves.

```text
  [ User's Browser: React SPA ]
       │
       ├── 1. Sign in / Password reset ──────────────► [ Supabase Auth (ID office) ]
       ├── 2. Upload/view covers & photos ───────────► [ Supabase Storage (File cabinet) ]
       ├── 3. Live bell & stock updates (WebSocket) ─► [ Supabase Realtime (Live board) ]
       ├── 4. Read books / own loans ────────────────► [ PostgREST + RLS (Glass window) ]
       └── 5. Do important actions (Borrow/Pay/etc.) ► [ Edge Functions (50 Bank Tellers) ]
                                                              │
                                                              ▼ (uses master key: service_role)
                                                       [ PostgreSQL RPCs (Vault Machines) ]
                                                              │
                                                              ▼
                                                       [ PostgreSQL 15 Database (The Vault) ]
```

**One-sentence summary to memorize:**
> *"ShelfHelp is a React single-page app backed by Supabase. Browsers read data directly through PostgREST protected by Row-Level Security, while all important business writes go through server-side Edge Functions that run atomic PostgreSQL RPC transactions."*

---

## 2. The Tech Stack — Translated into Plain English

| Tech / Term | Plain-English Meaning | What it actually does in ShelfHelp |
| :--- | :--- | :--- |
| **React (19)** | A library for building interactive web screens out of reusable pieces (components). | Powers both **Reader Mode** (students) and **Admin Mode** (librarians) in one app (`src/frontend/`). |
| **Vite (8)** | A super-fast tool that runs the frontend during development and bundles it into plain HTML/JS/CSS for deployment. | Serves the app locally at `http://localhost:5173` and creates the production build. |
| **SPA (Single-Page Application)** | A website that loads **once**, then swaps screens in the browser using JavaScript instead of reloading the whole page from a server. | Fast, app-like navigation. We also use **`React.lazy` / `Suspense` code-splitting** so Admin screens are never even downloaded by a student's browser. |
| **JavaScript / JSX vs. TypeScript** | JS is the browser's language; JSX lets you write HTML-like tags inside JS; TypeScript is JS with strict type-checking to catch bugs before code runs. | The UI (`src/frontend/`) is JS/JSX, while our shared rules (`src/shared/`) and backend Edge Functions (`src/supabase/functions/`) are strict TypeScript. |
| **`@shelfhelp/shared`** | A shared code folder used by both the frontend and backend. | Holds business rules (borrowing limits, fine formulas, error codes, validation schemas) in **one place** so frontend previews and backend checks stay consistent. |
| **Supabase** | A "Backend-as-a-Service" (BaaS) platform built on PostgreSQL. | Gives us Database + Auth + Storage + Realtime + Edge Functions + Cron Jobs out of the box—so a 5-person team doesn't have to build and maintain a custom Express/Spring server. |
| **PostgreSQL 15** | The relational database (tables, rows, columns, SQL). | Our single source of truth for all 30+ tables (books, copies, loans, fines, receipts, users, etc.). |
| **Deno** | A modern, secure runtime for running TypeScript on the server (similar to Node.js). | Supabase Edge Functions run on Deno. |
| **Docker** | Runs software inside isolated mini-containers on your laptop. | `npm run db:start` uses Docker to run a complete local copy of Supabase (Postgres, Auth, Storage, Studio, Mailpit) offline on your machine. |
| **Vercel (CDN)** | A cloud host that puts our static frontend files on servers worldwide so they load fast over HTTPS. | Production hosting target for the React SPA. |
| **GitHub Actions (CI)** | Automated robot that runs tests every time code is pushed to GitHub. | Runs linting (`oxlint`), TypeScript checks, `spec-matrix`, database tests (`pgTAP`), and browser tests (`Playwright`). |
| **GitHub Spec Kit** | A structured workflow for writing specs before coding (`src/speckit/`). | Holds our `constitution.md`, `SHELFHELP_FULLSPEC.md`, and 21 modular feature specs so every feature maps to a requirement ID (`108/108` FRs tracked). |

---

## 3. Supabase Nitty-Gritty — Every Buzzword Demystified

This is the section that turns scary buzzwords into concepts you can explain in 2 sentences.

### A. How Data Moves: PostgREST, Edge Functions, and RPCs

#### 1. PostgREST
- **Plain English:** A tool built into Supabase that automatically turns your PostgreSQL tables into a web API.
- **Why it matters:** When our frontend runs `supabase.from('books').select('*')`, it is calling PostgREST over HTTPS—we didn't have to write 50 boilerplate "GET" endpoints by hand.
- **Is it safe?** Yes, *only* because **Row-Level Security (RLS)** filters every query inside the database.

#### 2. Row-Level Security (RLS) & "Deny-by-Default"
- **Plain English:** Security rules attached directly to each database table that decide *which specific rows* a user is allowed to see or edit.
- **Analogy:** Imagine one giant Excel spreadsheet of every student's loans, but each student wears magic glasses that only let them see rows where `user_id == MY_ID`.
- **Deny-by-Default:** We turn RLS **ON** for every table. If you forget to write a rule allowing access, the database blocks *everything* automatically.
- **What can the browser write directly through PostgREST?** Almost nothing! Only 4 personal low-risk things under strict RLS:
  1. Own shopping cart (`cart_items`)
  2. Marking own notifications as read (`notifications.read_at`)
  3. Renaming/deleting own AI chat threads (`chats`)
  4. Own contact info in `profiles` (column-level grants + triggers block changing `role` or `status`!)
- **What can the browser NEVER write directly?** Loans, copies, payments, receipts, fines/charges, memberships, reservations, audit logs, inventory history. Those **must** go through Edge Functions.

#### 3. Edge Functions (Our "Backend API")
- **Plain English:** Small, standalone server scripts (written in TypeScript on Deno) that wake up when called via HTTPS, do one job, and shut back down (**serverless / stateless**).
- **In ShelfHelp:** We have **50 business Edge Functions** in `src/supabase/functions/`—one folder per action, such as `checkout-cart`, `handover-items`, `return-loan`, `purchase-membership`, `reverse-receipt`, `chat-send`, `lookup-isbn`.
- **Why do we need them instead of just letting the browser talk to Postgres?**
  1. **Security:** Secrets (`service_role` key, Gemini AI key, email API key) live safely on the server—never in the browser.
  2. **Authority:** They double-check the user's JWT, reload `profiles.status` from the DB (to catch recently banned/restricted accounts), and enforce business rules.
  3. **External APIs:** Only Edge Functions talk to Gemini AI, the payment simulator, email relays, and ISBN lookup services.

#### 4. RPC (Remote Procedure Call) / Stored Procedure
- **Plain English:** A function written in SQL (`PL/pgSQL`) and saved **inside PostgreSQL itself**. You call it by name from code, like `supabaseAdmin.rpc('rpc_checkout_cart_for_user', { ... })`.
- **Why put logic inside Postgres RPCs instead of doing 5 separate queries from JavaScript?**
  - **1 round-trip instead of 5** (faster).
  - **Atomic Transactions ("All or Nothing"):** Everything inside a Postgres RPC runs inside **one single database transaction**. Example: During book return (`rpc_process_return_with_evidence_for_admin`), it updates the loan, updates the copy status, calculates fines, creates a charge, promotes the next person in the reservation queue, and writes an audit log. If *anything* crashes halfway, PostgreSQL rolls back *all* of it so data can never get corrupted or half-saved.

#### 5. `SECURITY DEFINER` + `REVOKE EXECUTE` (Sounds scary, super simple!)
- **Plain English:**
  - Normally, a SQL function runs with the permissions of whoever called it.
  - **`SECURITY DEFINER`** means: *"Run this SQL function with elevated owner privileges so it can bypass RLS and update protected tables (like `loans`, `copies`, `receipts`, `auth.sessions`)."*
  - **`REVOKE EXECUTE` from `PUBLIC`, `anon`, `authenticated` + `GRANT EXECUTE` to `service_role`:** This locks the door so **browsers can NEVER call these write RPCs directly**. Only our trusted Edge Functions (which hold the `service_role` key) are allowed to invoke them.
- **Summary:** Browser → Edge Function (checks auth) → uses `service_role` → calls `SECURITY DEFINER` RPC → commits transaction safely.

#### 6. `anon` (Publishable) Key vs. `service_role` Key
- **`anon` / Publishable Key:** Safe to put in frontend code (`src/frontend/.env.local`). It only lets the browser talk to Supabase under strict **RLS** rules.
- **`service_role` Key:** The **master skeleton key** that bypasses RLS and can call privileged RPCs. It lives **ONLY** in server-side Edge Function environment secrets and is **NEVER** sent to the browser.

---

### B. Concurrency, Money & Data Integrity (Professors LOVE asking these!)

#### 7. `FOR UPDATE SKIP LOCKED` & Fixed Lock Order (Race Conditions)
- **The Problem:** What if Student A and Student B both click "Checkout" on the **very last copy** of *Clean Code* at the exact same millisecond? Without locking, both could be promised the same physical book!
- **The Solution (`FOR UPDATE SKIP LOCKED`):** Inside the checkout RPC, Postgres grabs an available copy row and **locks** it (`FOR UPDATE`). If Student B's request arrives 1 millisecond later, `SKIP LOCKED` tells Postgres *"skip any copy someone else is currently locking and grab a different copy—or if none are left, cleanly tell Student B it's out of stock."*
- **Fixed Lock Order (`profiles` → `books` → `copies` in ascending ID):** Locking tables in a consistent order prevents **deadlocks** (where Transaction 1 waits for Transaction 2 while Transaction 2 waits for Transaction 1 forever).

#### 8. Idempotency Keys
- **The Problem:** A student clicks "Pay Fine" on slow campus Wi-Fi. It hangs, so they click it twice—or the network retries the request. Without protection, they get charged twice and get two receipts!
- **The Solution:** The frontend sends a unique `idempotency_key` (a random ID for that checkout/payment attempt). The database stores it in `payment_idempotency_keys`. If the exact same key arrives a second time, the server recognizes it and returns the **original result** instead of charging them again.

#### 9. Immutable (Append-Only) Ledgers & Database Triggers
- **Plain English:** A **Trigger** is an automatic alarm/hook inside Postgres that runs whenever someone tries to `INSERT`, `UPDATE`, or `DELETE` a row.
- **In ShelfHelp:** For financial and audit safety, **5 tables are strictly append-only (immutable)**:
  1. `receipts`
  2. `inventory_transactions` (every copy status change)
  3. `audit_logs`
  4. `memberships` (plan snapshot fields—so changing plan prices later doesn't rewrite old receipts)
  5. `batch_activity`
- Database triggers **reject any `UPDATE` or `DELETE`** on these tables—even from an admin!
- **How do refunds work if you can't delete a receipt?** Just like real accounting: you issue a **new linked Reversal receipt** (`reverse-receipt`) that points back to the original receipt. The full paper trail stays intact forever.

#### 10. Migrations (`0001`–`0036`) — "Schema as Code"
- **Plain English:** Numbered SQL files in `src/supabase/migrations/` that describe every change to our database (creating tables, adding columns, RLS policies, RPCs, indexes, cron jobs) in chronological order.
- **Why?** Nobody makes random manual clicks in the database dashboard. Running `npm run db:reset` replays all 36 migrations + seed data from scratch, guaranteeing every teammate's laptop, CI, and production have the **exact same database**.

---

### C. Auth, Sessions & Security

#### 11. Supabase Auth (GoTrue), JWT, PKCE, and `app_metadata.role`
- **Supabase Auth (GoTrue):** Managed login service that hashes passwords (`bcrypt`), sends verification OTPs and password-reset emails, and tracks active sessions (`auth.sessions`).
- **Why is public signup disabled in config?** Look at `config.toml`: `enable_signup = false`. Students register through our `register-student` Edge Function instead, so we can validate their university email + Student ID first, then create the Auth user and `profiles` row together via the Admin API.
- **JWT (JSON Web Token):** A digitally signed "digital ID card" given to the browser after login. The browser sends it in the `Authorization: Bearer <token>` header on every request.
- **Why store role in `app_metadata.role` (not `user_metadata`)?** Users can edit their own `user_metadata`, but **only the server** can write `app_metadata`. So a clever student can't hack their own token to become `admin`.
- **Why reload `profiles.status` on every Edge Function call?** A JWT stays valid for up to 1 hour. If a librarian bans/deactivates an account, reloading `profiles.status` from the DB immediately blocks them even if their old JWT hasn't expired yet.
- **PKCE:** A modern, extra-secure login/reset handshake protocol that prevents code interception attacks in browser apps.
- **"Keep me signed in" (`UC-02`):** We **never** store passwords anywhere. Checking "Keep me signed in" stores the revocable Supabase **refresh token** in `localStorage` (survives closing browser); leaving it unchecked stores it in `sessionStorage` (wiped when tab closes).
- **Brute-Force Lockout (`UC-02`):** 5 consecutive failed logins for the same email/Student ID within 15 minutes → **10-minute server-side lockout** (tracked in `auth_login_attempts`, returns HTTP `429` with `Retry-After`).
- **Active Sessions (`UC-32`):** Because Supabase does not expose the internal `auth.sessions` table to the browser via PostgREST, our Edge Functions (`list-sessions`, `revoke-session`, `revoke-other-sessions`) call `SECURITY DEFINER` SQL RPCs that read/revoke rows in `auth.sessions` and `auth.refresh_tokens` directly (and log it in `audit_logs`).

---

### D. Storage, Realtime, Cron Jobs & Search/AI

#### 12. Supabase Storage, Buckets & Signed URLs
- **Plain English:** Cloud file folders (S3-compatible) for images and CSVs, with size/type rules and access policies.
- **Our 4 Buckets:**
  - `covers` — **Public** (anyone can see book covers; only librarians upload; max 1 MB).
  - `avatars` — **Private** (only owner can upload `{uid}/avatar.jpg`; max 300 KB).
  - `evidence` — **Private** (checkout/return/write-off damage photos; librarians only; max 10 MiB).
  - `imports` — **Private** (bulk CSV uploads; librarians only; max 2 MB; auto-deleted after 7 days by a cron job).
- **Signed URL:** A temporary, self-expiring link generated for a **private** file so an authorized user can view it without making the whole folder public.

#### 13. Supabase Realtime (WebSockets + Logical Replication)
- **Plain English:** Instead of the browser asking *"anything new yet?"* every 2 seconds (polling), the browser opens one live two-way pipe (**WebSocket / WSS**) to Supabase Realtime.
- **How it works:** PostgreSQL streams changes (via **logical replication**) to Supabase Realtime, which pushes live updates straight to the browser—still respecting **RLS**!
- **4 tables enabled for Realtime in ShelfHelp:** `notifications` (bell badge!), `copies` (live stock count!), `reservations` (queue updates!), and `loan_items` (handover/return status!).

#### 14. `pg_cron` & `pg_net` (Scheduled Background Jobs)
- **Plain English:** `pg_cron` is an alarm clock built right inside PostgreSQL that runs tasks automatically on a schedule (e.g., every night or every few minutes). `pg_net` lets Postgres make HTTP calls to Edge Functions (secured with an `x-job-secret` header).
- **Our 11 Scheduled Jobs:** Accrue nightly overdue fines & auto-mark 60-day lost loans (`job-nightly-loans`), expire uncollected 48h pickup holds & issue strikes (`job-hold-expiry`), expire unpaid 30m checkouts (`job-payment-expiry`), send due/membership/pickup warnings, clean up old notifications/unverified accounts/7-day CSV imports, reconcile state, plus `job-email-outbox` to send queued emails with retries.
- **Audit of jobs:** Postgres automatically records every job run (success/failure/time) in `cron.job_run_details`.

#### 15. Search & ShelfHelp AI (RAG + `pgvector`)
- **Vietnamese Accent-Insensitive Search:**
  - Uses Postgres extensions **`unaccent`** (strips diacritics so `"phong tro ba nguoi"` matches *"Phòng trọ ba người"*), **`tsvector`** (full-text search index), and **`pg_trgm`** (trigram fuzzy matching for partial words/typos) inside `rpc_search_books`.
- **How ShelfHelp AI Works (RAG = Retrieval-Augmented Generation):**
  - **Problem with normal ChatGPT/Gemini:** It doesn't know what books our library actually owns, and it might hallucinate fake books.
  - **Step 1 — Embeddings (`pgvector` + HNSW):** Every book in our catalog (all 200 seeded books + any newly saved book via `save-book`) is turned into a list of numbers called a **vector embedding** (via Google's `gemini-embedding-001`) that captures its *meaning*. These vectors are stored in PostgreSQL using the **`pgvector`** extension and indexed with **HNSW** (a super-fast similarity search index).
  - **Step 2 — Retrieve (`rpc_match_books`):** When a student asks *"books about designing reliable distributed systems"*, `chat-send` embeds the student's question and asks Postgres (`rpc_match_books`) to find the closest real books by meaning + filters.
  - **Step 3 — Grounded Answer + Anti-Hallucination Check:** We send **only those retrieved real books** to Google Gemini (`_shared/ai.ts`) and tell it to answer in the student's prompt language. Before replying to the user, our server **strips out any book ID not in the retrieved set**, so the AI can **never** recommend a book that doesn't exist in our database!
  - **Graceful Fallback:** If the Gemini API key is missing or Gemini is down, `chat-send` automatically falls back to PostgreSQL keyword search (`rpc_search_books`) so the feature still works instead of crashing.
  - **Weak-Match Soft Suggest:** If match similarity is weak (`< 0.70`), the UI offers a pre-filled **Suggest Book** button so the student can request the library to buy it!

---

## 4. Real Walkthroughs — Trace One Action End-to-End

If a professor says *"Walk me through what happens technically when a student clicks Checkout"*, tell this exact story:

### Walkthrough A: Simple Read (Opening the Catalog)
1. Browser sends a query via `supabase-js` to **PostgREST** with the user's **JWT**.
2. PostgreSQL checks **RLS** (books are readable by authenticated users) and runs `rpc_search_books` using `unaccent` + `tsvector` + `pg_trgm`.
3. Matching books + live copy counts come back as JSON and React renders the cards. *(No Edge Function needed for simple reads!)*

### Walkthrough B: Protected Write (Clicking "Checkout Cart")
1. **Browser:** `api.invoke('checkout-cart', { items, payment_method, idempotency_key })` sends an HTTPS POST request with the student's **JWT** in the header.
2. **Edge Function (`src/supabase/functions/checkout-cart/index.ts`):**
   - Calls `requireUser(req)` (`_shared/auth.ts`), which verifies the JWT with **Supabase Auth**, checks `app_metadata.role === 'student'`, and reloads `profiles.status` from the DB to ensure they are `active` (not `restricted` or `inactive`).
   - Validates the JSON body.
   - Uses the server-only **`service_role`** client to call the database RPC: `rpc_checkout_cart_for_user`.
3. **PostgreSQL RPC (`SECURITY DEFINER`):**
   - Checks the **`idempotency_key`** (so double-clicks don't create duplicate loans).
   - Verifies borrowing limits, zero debt hold, and no duplicate active loan.
   - Picks available physical copies using **`FOR UPDATE SKIP LOCKED`** (preventing race conditions).
   - Inside **one atomic transaction**: marks copies as `held`, creates `loan_requests` + `loan_items`, creates `payments`/`receipts` if applicable, logs `inventory_transactions` + `audit_logs`, and clears `cart_items`.
4. **Live Reflection:** **Supabase Realtime** detects the `copies` / `loan_items` change and updates other open screens automatically.
5. **Response:** Edge Function returns `{ success: true, ... }` (or our standard error envelope `{ error: { reason, message, details } }`).

---

## 5. The C4 Architecture Diagrams — Explained Simply

If quizzed on the C4 diagrams in `docs/management/PA5/architecture/`, remember the **Google Maps Zoom Analogy**:

| Diagram | Zoom Level | What it shows in ShelfHelp | Key point to mention |
| :--- | :--- | :--- | :--- |
| **C4 Level 1 — System Context** | Satellite view (the whole world) | **2 users** (Student, Librarian), **1 box** (ShelfHelp), and **5 external systems** (Supabase Platform, Email Provider, Payment Simulator, AI Provider, Google Books/Open Library). | Boundary is based on **ownership**, not hosting: we own the code/schema/functions inside ShelfHelp, while Supabase operates the underlying cloud infrastructure. |
| **C4 Level 2 — Container** | City map (the running apps & databases) | Splits ShelfHelp into **3 team-owned containers** (**Web App**, **ShelfHelp API / Edge Functions**, **PostgreSQL DB**) talking to **3 Supabase managed services** (**Auth**, **Storage**, **Realtime**) + external APIs. | A "container" means a separately running/deployable unit (not a Docker container!). `@shelfhelp/shared` is a library, *not* a container. |
| **C4 Level 3 — Component** | Floor plan inside a building | Opens up the **Web App** (Reader Mode vs Admin Mode modules + `Data Access & Realtime Client`) and the **API** (Request Path for user commands vs Scheduled-Job Path for `pg_cron`). | Shows **separation of concerns**: thin Edge Function handlers rely on `_shared/auth.ts`, `_shared/http.ts`, `@shelfhelp/shared`, and SQL RPCs. |
| **Deployment View** | Physical servers & cloud regions | **Browser** ← **Vercel CDN** (static SPA) + **Supabase Cloud in AWS `ap-northeast-2` (Seoul)**. | Edge Functions are **region-pinned to `ap-northeast-2`** right next to Postgres—because every command talks to the DB, putting functions far away would actually add latency! |

---

## 6. Testing, Verification & Local Setup (1-Minute Facts)

- **Local Development Stack:** Everything runs locally in Docker via Supabase CLI (`npm run db:start` + `npm run db:reset`):
  - Web App (Vite): `localhost:5173`
  - Supabase API / Auth / Edge Functions: `127.0.0.1:55321`
  - PostgreSQL DB: `127.0.0.1:55322`
  - Supabase Studio (DB visual viewer): `127.0.0.1:55323`
  - **Mailpit** (fake local inbox that catches OTP/reset/reminder emails offline!): `127.0.0.1:55324`
- **Automated Testing:**
  - **`pgTAP` (13 suites, 210 assertions):** Unit tests written in SQL that run *inside* PostgreSQL to prove RLS blocks unauthorized users, lockouts work, fines calculate accurately, and immutable triggers actually block deletes!
  - **Playwright E2E (5 specs):** Automated Chromium browser tests that click through real user journeys end-to-end.
  - **`npm run verify`:** Runs TypeScript checks (`shared`, Deno Edge Functions, E2E) + **`spec-matrix`** (verifies `108/108` functional requirements trace to specs/code).
  - **`oxlint`:** Fast linter checking code quality across the frontend and shared package.

---

## 7. Rapid-Fire "Professor Quiz" Q&A

Read these out loud once—these are the exact questions professors love to ask during CS300 demos:

1. **Q: Why did you choose Supabase instead of building a Node.js / Express or Java Spring backend?**
   > **A:** Because we're a 5-person student team building 32 use cases. Supabase gives us managed PostgreSQL, Auth, File Storage, Realtime WebSockets, Cron Jobs, and serverless Edge Functions in one platform—so we spent our time on business logic, security, and data integrity instead of boilerplate server plumbing.

2. **Q: Wait—if the browser connects directly to Supabase with a key, can't a hacker open DevTools and edit the database or give themselves Admin role?**
   > **A:** No, because of three layers of defense (**defense in depth**):
   > 1. The browser only has the public `anon` key, and **Row-Level Security (RLS)** is deny-by-default on every table—clients have **zero** direct write policies on business tables like loans, copies, receipts, or charges.
   > 2. Protected columns like `profiles.role` and `profiles.status` are blocked by column-level grants and triggers, and the real role lives in JWT `app_metadata.role` which only the server can write.
   > 3. All important mutations go through Edge Functions calling `service_role`-only `SECURITY DEFINER` RPCs.

3. **Q: What's the difference between an Edge Function and a PostgreSQL RPC?**
   > **A:** An **Edge Function** is a serverless TypeScript HTTP endpoint running on Deno—it handles HTTP/CORS, verifies the user's JWT, calls external APIs (like Gemini or ISBN lookup), and validates input. An **RPC** is a SQL stored procedure running *inside* PostgreSQL—it executes multi-step database writes inside **one atomic transaction** with row locking.

4. **Q: Why not put all the logic in Edge Functions without SQL RPCs?**
   > **A:** Because Supabase Edge Functions talk to Postgres over HTTP (PostgREST), where separate queries aren't in one transaction. Putting the write inside a PostgreSQL RPC guarantees **atomicity** (all steps succeed or all roll back together) and lets us use `FOR UPDATE SKIP LOCKED` for concurrency safety.

5. **Q: What happens if two students try to check out the last copy of a book at the exact same time?**
   > **A:** Our checkout RPC selects available copies using PostgreSQL's **`FOR UPDATE SKIP LOCKED`**. The first transaction locks the copy row; the second skips locked rows and sees 0 available, cleanly failing with an out-of-stock error instead of double-booking the copy.

6. **Q: What happens if a student double-clicks "Pay" on slow Wi-Fi?**
   > **A:** Checkout and payment requests send an **idempotency key** stored in `payment_idempotency_keys`. Retries with the same key return the original outcome instead of charging the student twice.

7. **Q: Can a librarian delete or edit a receipt to hide money?**
   > **A:** No. `receipts`, `inventory_transactions`, `audit_logs`, `memberships` snapshots, and `batch_activity` are **append-only (immutable)**—database triggers block all `UPDATE` and `DELETE` statements. Refunds are handled by creating a new linked **Reversal receipt**.

8. **Q: If a librarian bans/deactivates a user, can that user keep making requests until their 1-hour JWT expires?**
   > **A:** No. Every protected Edge Function reloads `profiles.status` directly from PostgreSQL on every request, so a deactivated or restricted account is blocked immediately.

9. **Q: How does "Keep me signed in" work? Do you store the password in `localStorage`?**
   > **A:** Never. Passwords are never stored in browser storage, cookies, or logs. Checking "Keep me signed in" stores only the revocable Supabase **refresh token** in `localStorage`; unchecking it stores it in `sessionStorage` so it clears when the tab closes.

10. **Q: How does the Active Sessions ("Sign out other devices") feature work?**
    > **A:** Supabase doesn't expose `auth.sessions` to PostgREST, so our Edge Functions (`list-sessions`, `revoke-session`, `revoke-other-sessions`) verify the user's JWT and call `SECURITY DEFINER` SQL RPCs under `service_role` to list or revoke rows in `auth.sessions` and `auth.refresh_tokens`, while logging an audit entry.

11. **Q: How does Vietnamese search work without typing accents (e.g., `"phong tro ba nguoi"`)?**
    > **A:** PostgreSQL uses the **`unaccent`** extension to strip Vietnamese diacritics, combined with full-text search (`tsvector`) and trigram fuzzy matching (`pg_trgm`) inside `rpc_search_books`.

12. **Q: How do you stop the AI Assistant from hallucinating books that aren't in the library?**
    > **A:** We use **RAG** (Retrieval-Augmented Generation). First, we convert the student's question into a vector embedding and search our real catalog in Postgres using **`pgvector` + HNSW** (`rpc_match_books`). We feed *only* those retrieved books to Gemini, and before sending the answer back, our server **filters out any book ID not in the retrieved set**. If Gemini fails, we fall back to Postgres keyword search.

13. **Q: How do notifications and stock counts update live without refreshing the page?**
    > **A:** Via **Supabase Realtime** over a persistent **WebSocket (WSS)** connection. PostgreSQL streams changes on `notifications`, `copies`, `reservations`, and `loan_items` via logical replication, and Realtime pushes authorized updates to subscribed browsers under RLS.

14. **Q: How do overdue fines and 48-hour hold expirations happen automatically if there's no always-on backend server?**
    > **A:** PostgreSQL's built-in **`pg_cron`** extension runs 11 scheduled background jobs automatically (nightly overdue fines, hold expiry, payment expiry, reminders, cleanups), and `pg_net` triggers the `job-email-outbox` Edge Function using a secret header (`x-job-secret`).

15. **Q: Why are Reader Mode and Admin Mode in one React app—isn't that insecure?**
    > **A:** Frontend code is never a security boundary—real security is enforced by **RLS** and **Edge Functions** checking `app_metadata.role`. Still, we separate their route trees and use **`React.lazy` / `Suspense` code-splitting** so Admin JS chunks aren't even downloaded by students, and students hitting `/admin/*` get a 403 page.

16. **Q: Why did you pin Supabase Edge Functions to AWS `ap-northeast-2` (Seoul) instead of running them globally at the edge?**
    > **A:** Because our PostgreSQL database lives in `ap-northeast-2`. Since every Edge Function executes a database RPC, pinning the functions to the same region as the database avoids cross-continent round-trips and makes requests faster.

17. **Q: How do you make sure frontend business calculations (like fines or borrowing limits) don't drift from the backend?**
    > **A:** Shared domain rules live in **`@shelfhelp/shared`** (used by both the browser and Edge Functions), and our CI runs **13 `pgTAP` database test suites (210 assertions)** plus **5 Playwright E2E specs** to verify parity between the UI, Edge Functions, and SQL RPCs.

---

## 8. Pocket Buzzword-to-Plain-English Cheat Table

Scan this in 30 seconds right before the demo:

| Buzzword | 5-Word Translation |
| :--- | :--- |
| **SPA** | Single-page React web app |
| **PostgREST** | Auto-generated REST API for Postgres |
| **RLS (Row-Level Security)** | Database hides unauthorized table rows |
| **Deny-by-default** | Blocked unless explicitly allowed |
| **Edge Function** | Small serverless TypeScript backend endpoint |
| **Deno** | Runtime executing our Edge Functions |
| **RPC (Stored Procedure)** | Saved multi-step SQL function inside Postgres |
| **Atomic Transaction** | All DB steps succeed, or all undo |
| **`SECURITY DEFINER`** | SQL function runs with elevated privileges |
| **`anon` key vs `service_role` key** | Public browser key vs. server master key |
| **JWT** | Signed digital ID card for logged-in user |
| **`app_metadata.role`** | Tamper-proof role (`student`/`admin`) in JWT |
| **PKCE** | Secure browser authentication handshake |
| **`FOR UPDATE SKIP LOCKED`** | Row lock preventing double-borrowing last copy |
| **Idempotency Key** | Prevents double-charging on retry/double-click |
| **Immutable / Append-only** | Table triggers block edits and deletes |
| **Migration (`0001`–`0036`)** | Version-controlled SQL files building the DB |
| **Signed URL** | Temporary private link to a stored file |
| **Realtime / WebSocket** | Live push updates without page refresh |
| **`pg_cron` / `pg_net`** | Scheduled background jobs inside Postgres |
| **`unaccent` / `tsvector` / `pg_trgm`** | Accent-free Vietnamese & fuzzy text search |
| **`pgvector` / HNSW / Embedding** | Meaning-based AI book search in Postgres |
| **RAG** | AI answers grounded in real DB records |
| **`pgTAP`** | Automated SQL tests running inside Postgres |
| **Playwright** | Automated browser end-to-end tests |
| **Mailpit** | Fake local email inbox for offline demo |
