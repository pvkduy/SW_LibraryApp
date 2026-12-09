# ShelfHelp: Smart Library Management System
# PA5 Software Architecture — Technology Stack and System Context (C4 Level 1)

**Version:** 1.5 (PA5 final implementation sync)

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 23/Nov/2026 | 1.0 | Initial draft: technology stack, System Context diagram, actors, external systems, and key principles | Nguyễn Anh Khôi |
| 24/Nov/2026 | 1.1 | Completed architecture sections: Supabase modelled as external platform, RPC EXECUTE restrictions, React 19.3.1 / Vite 8.3.5 versions locked, diagrams as rendered images | Nguyễn Anh Khôi |
| 27/Nov/2026 | 1.2 | PA4 alignment: UC-02 and UC-32 specifications integrated into §3.5 (sign-in lockout, persistent sessions, active-session revocation) and use-case traceability updated to UC-01–UC-32 | Nguyễn Anh Khôi |
| 28/Nov/2026 | 1.3 | PA4 submission polish: implementation status (§5) promoted to top-level heading with PA5-planned items and `PA4/src/` scope notes; Related views (§6) added; formatting standardized across all C4 views | Nguyễn Anh Khôi |
| 30/Nov/2026 | 1.4 | PA5 scope cuts: removed Sentry, Cloudflare Turnstile, Vitest/MSW, `embed-queue` worker, `copy_events`, `job_runs` (replaced by `cron.job_run_details`), TanStack Query, React Router, `settings` table/feature flags, all-mutation idempotency gateway, and full `_shared/adapters/` suite per `PA5-Scope-Cuts.md` | Nguyễn Anh Khôi |
| 09/Dec/2026 | 1.5 | PA5 final sync through migration `0031`: updated §5 Implementation Status to PA5 completion, clarified UC-32 `SECURITY DEFINER` SQL RPC session access, and added `memberships` & `batch_activity` to immutable tables | Nguyễn Anh Khôi |

---

## Table of Contents

- [1. Introduction](#1-introduction)
- [2. Architecture overview](#2-architecture-overview)
- [3. Technology stack](#3-technology-stack)
- [4. C4 Level 1 — System Context](#4-c4-level-1--system-context)
- [5. Implementation status](#5-implementation-status)
- [6. Related views](#6-related-views)

---

## 1. Introduction

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

### 1.1 Purpose

This document records the final PA5 software architecture of ShelfHelp, the university library management system. It covers:

1. **Technology stack** — the frontend, backend, database, authentication, storage, and external services used by the system.
2. **C4 Model Level 1** — a System Context diagram in Mermaid, with a written explanation of the system, its users, and its external dependencies.

The Level 2 and Level 3 views are in `Container.md` and `Component.md`; the deployment view is in `Deployment.md`.

### 1.2 Scope

The view documents the software architecture of the whole project, covering every feature from PA1 through PA5. It is a deliberately stable view: PA4 and PA5 capabilities use the same two actors and the same five external systems, so the context diagram remains unchanged across the final release; §5 records the completed PA5 implementation state.

### 1.3 References

| ID | Document | Use in this document |
| :--- | :--- | :--- |
| R1 | `SHELFHELP_FULLSPEC.md` | Authoritative requirements specification |
| R2 | `DECISIONS.md` | Recorded architectural decisions |
| R3 | `Vision-Document.md` | Stakeholders, quality targets, and feature catalogue (`FEAT-01`–`FEAT-26`, v2.2) |
| R4 | `Use-Case-Diagrams.md` | Actors and the 32 active use cases (`UC-01` to `UC-32`) |
| R5 | `use-case-specifications/UC01.md`–`UC32.md` | PA5 use-case specifications (`UC-01` to `UC-32`) |
| R6 | `project-plan` | Phase plan and Build 2 scope |

---

## 2. Architecture overview

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

### 2.1 Architectural style

ShelfHelp is a React single-page application backed by the managed **Supabase platform**. The browser reads data through PostgREST under Row Level Security (RLS); core business writes run in server-side Supabase Edge Functions that execute single-transaction PostgreSQL RPCs. Direct client writes via PostgREST are restricted to personal user data under strict RLS: personal `cart_items` (own rows), `notifications` (`read_at` on own rows), own `chats` (title rename via column-level grant and deletion), and `profiles` contact fields (enforced via column-level grants and triggers to prevent clients from updating protected columns like `role` or `status`). There is no custom long-running backend server. Scheduled work (overdue fines, reminders, expiry, email delivery, cleanup, and reconciliation) runs through `pg_cron` and Edge Functions.

The team owns the application code, database schema, Edge Functions, and policies, but does not operate the Supabase infrastructure. The platform is therefore modelled as an external dependency at C4 Level 1 (see §4), and its managed services are shown explicitly in the Level 2 view. This style keeps the deployable simple for a five-person team while still providing transactional integrity, server-side authorization, and a single source of truth for data.

### 2.2 System capabilities

The system provides the following capabilities in two modes over one shared backend. Together they cover all 32 active use cases and all 26 features in the vision catalogue.

| Area | Capabilities |
| :--- | :--- |
| **Identity and membership** | Self-registration and email verification, sign-in/out with failed-attempt lockout and optional persistent sessions, credential recovery, active-session inventory and remote revocation, profile and avatar, two membership tiers with entitlement snapshots |
| **Catalog and discovery** | Book and copy maintenance, diacritic-insensitive search and filters, browsing, ISBN barcode lookup, book detail, reviews, wishlist |
| **Borrowing and fulfilment** | Cart, atomic checkout, copy holds, 48-hour pickup window, online or counter payment, handover, return, renewal, lost-book resolution |
| **Reservations and acquisitions** | FIFO reservation queues with automatic promotion and strikes, student suggestions, acquisition batches, shipment receipt |
| **Money and inventory** | Charges and payments, immutable receipts and reversals, copy status history, write-off slips with evidence |
| **Administration and insight** | Student account management, reservation queues, reminders, notification centre, dashboards and report exports, grounded AI recommendations |

### 2.3 Key principles

| Principle | Meaning |
| :--- | :--- |
| **Server-authoritative writes** | Protected business tables have no client write policy. Loans, copies, payments, receipts, charges, memberships, and reservations are written only by Edge Functions. All transactional write RPCs are defined as `SECURITY DEFINER` with `EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`, and granted exclusively to `service_role`. |
| **One command, one transaction** | Checkout, handover, return, payment, and renewal either commit completely or roll back completely. |
| **Shared domain logic** | Entitlements, gating, fines, reservation promotion, and loss handling live in `src/shared` and are reused by functions, the browser, and tests. |
| **Defence in depth** | RLS filters rows, Edge Functions check role and account status, and database constraints and triggers enforce invariants. |

### 2.4 Delivery across PA1–PA5

| Phase | Added in this phase | Architectural elements exercised |
| :--- | :--- | :--- |
| **PA1** | Project proposal, actors, feature list | Problem scope and initial technology direction |
| **PA2** | Vision document, Spec Kit setup, requirement IDs | Feature catalogue, quality attributes, traceability |
| **PA3** | 31 use cases, UI prototypes, first FR (authentication) | React auth screens, `register-student` function, `profiles`/`books`/`copies` schema, RLS, auth triggers |
| **PA4** | Architecture baseline, circulation and reader loan/fine slice, `UC-02` and `UC-32` specifications | `handover-items`, `return-loan`, `record-counter-payment`, `cancel-reservation`, `checkout-cart`, `complete-simulated-payment`, catalog/import/write-off/inventory handlers, circulation/queue tables and RPCs, reader loan/fine/reservation flows, and admin circulation/queues/ledger screens; `public.notifications` and `public.reservation_strike_events` are created in `0013`, together with the `UC-02` and `UC-32` specifications |
| **PA5** | Final release | Remaining catalog and acquisition workflows, receipt operations, analytics, automated reminders, simplified AI assistant (HNSW + `rpc_match_books` + `chat-send` with one-time backfill + inline `save-book` embedding sync + persistent `chats`/`chat_messages`), `UC-02` failed-sign-in lockout and persistent-session hardening, `UC-32` active-session endpoints (`list-sessions`, `revoke-session`, `revoke-other-sessions`), and scheduled `pg_cron` jobs; also the remaining tables (`memberships`, `email_outbox`, `suggestions`, `batches`, `chats`, `chat_messages`, and `audit_logs`). `copy_events`, `job_runs`, `settings`, `embed-queue`, TanStack Query, React Router, Vitest/MSW, Sentry, Cloudflare Turnstile, and the full `_shared/adapters/` suite are out of scope. |

In the PA4 circulation test slice, loan requests and items for handover testing are provided via deterministic database seeds (`src/supabase/seed.sql`) and direct staff counter operations. §5 records which elements of this view are implemented.

---

## 3. Technology stack

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

### 3.1 Stack at a glance

| Layer | Technology | Version / status | Role |
| :--- | :--- | :--- | :--- |
| **Frontend** | React + Vite; JavaScript/JSX UI, strict TypeScript in the shared package | React 19.3.1, Vite 8.3.5 | Reader and admin SPA |
| **Backend logic** | Supabase Edge Functions (Deno, TypeScript) | Deployed on Supabase | One function per business command; validation, authorization, one transaction |
| **Database** | Supabase PostgreSQL | 15 (managed) | Primary store, constraints, triggers, RLS, search, scheduling |
| **Authentication** | Supabase Auth | Managed service | Identity, verification, password reset, JWT with role claim |
| **Cloud storage** | Supabase Storage | Managed service | Covers, avatars, evidence photos, CSV imports |
| **Scheduling** | `pg_cron` + `pg_net` | Extensions | Nightly jobs, reminders, expiry, email outbox, cleanup, reconciliation |
| **External APIs** | Email provider, payment simulator, embedding API, LLM API, Google Books, Open Library | See §3.7 | Email, payments, RAG, ISBN metadata |
| **Hosting** | Static host + CDN (Vercel) | Deployment | Serves the SPA over HTTPS |
| **CI/CD and testing** | GitHub Actions, Supabase CLI, Docker, Playwright, pgTAP | Development | Build, migrations, quality gates |

Supabase is a single managed platform that provides the function runtime, PostgreSQL, Auth, Storage, and scheduled jobs. The team owns the schema, functions, and policies deployed there; the infrastructure is operated by Supabase, which is why it appears as an external system in §4.2.

### 3.2 Frontend

The frontend is a responsive **React 19.3.1 + Vite 8.3.5** application. Reader Mode is mobile-first; Admin Mode is desktop-first. Reader and admin routes are structured as separate route trees so admin code is kept out of student navigation; route-level `React.lazy` / `Suspense` code-splitting keeps admin bundles off student devices.

- **Routing and access:** Guarded role and account-status routes. Students opening `/admin/*` receive a 403 page; staff are redirected to `/admin`.
- **Data and forms:** supabase-js with custom hooks owns server state; forms use React controls validated by the shared domain schemas. TanStack Query and React Router are out of scope for this project.
- **UI:** Hand-written CSS and native HTML controls are used; date and number formatting follows `Asia/Ho_Chi_Minh`.
- **Client utilities:** Barcode lookup, barcode labels, CSV/Excel/PDF exports, and image cropping use implementation-appropriate browser APIs or libraries.
- **Language note:** the UI is currently JavaScript/JSX; the shared domain and type contracts are strict TypeScript, following an incremental path toward an all-TypeScript frontend.

### 3.3 Backend

The backend logic is a set of **stateless Supabase Edge Functions** written in TypeScript on Deno and deployed on the external Supabase platform. Each function validates the request, authenticates the caller, authorizes the action, runs the shared domain logic, and writes inside one PostgreSQL transaction.

- **Commands:** account, catalog, borrowing, money, circulation, write-off, acquisition, notifications, and assistant functions (for example `register-student`, `checkout-cart`, `handover-items`, `return-loan`, `purchase-membership`, `reverse-receipt`, `chat-send`).
- **Reads:** simple reads use PostgREST under RLS. Complex reads use SQL RPCs such as `rpc_search_books` and `get_dashboard_kpis`.
- **Concurrency and idempotency:** row-level locks in a fixed order; checkout uses `FOR UPDATE SKIP LOCKED`; checkout and payment mutations accept an idempotency key. Full all-mutation idempotency is out of scope; Postgres RPCs provide the transaction boundary.
- **External calls:** Third-party services (email, AI embedding, LLM, ISBN lookup) are called via direct `fetch` in a small `_shared/ai.ts` helper. A full adapter interface layer is future work.

### 3.4 Database

**Supabase PostgreSQL 15** is the system of record. Supabase operates the database server; the team owns the schema, migrations, RLS policies, and transactional RPCs.

- **Schema as code:** migrations under `src/supabase/migrations/`, applied by CI and not manual dashboard edits.
- **Integrity:** UUID keys, `timestamptz` in UTC, integer VND amounts, `CHECK` constraints for every status, and unique indexes preventing double holds, duplicate active loans, and repeated receipt reversals.
- **Immutability:** `receipts`, `inventory_transactions`, `audit_logs`, `memberships` (snapshot fields), and `batch_activity` reject updates and deletes.
- **Search:** `unaccent`, `pg_trgm`, full-text `tsvector` columns, and a `pgvector` HNSW index support Vietnamese search and RAG retrieval.
- **Security:** RLS is enabled on every table; a table without a policy is unreadable. Students see their own rows; staff see what their screens need.

### 3.5 Authentication and authorization

- **Supabase Auth**, a managed service of the Supabase platform, handles email verification, sign-in/out, password reset, and session records (`auth.sessions`). Student registration is validated by the `register-student` Edge Function, which creates Auth users through the Admin API; direct public sign-up is disabled. The browser uses PKCE and auto-refreshes the session. Verification, reset, and notification messages leave through the external email provider described in §3.7.
- **Persistent sessions and credential handling (`UC-02`):** The application never stores the user's password in browser storage, cookies, state, or logs. Selecting *"Keep me signed in"* persists only the revocable Supabase refresh token in `localStorage` (`persistSession: true`, `autoRefreshToken: true`), keeping the access token in memory; leaving it unchecked stores the token in `sessionStorage` so it clears when the tab closes. Sign-in uses standard `<form>` `autocomplete` attributes for browser password managers.
- **Server-enforced lockout and throttling (`UC-02`):** After five consecutive failed sign-in attempts for the same identifier (email or Student ID) within 15 minutes, the identifier is locked server-side for 10 minutes (HTTP 429 with `Retry-After` and a generic message), paired with a per-IP/device rate limit. A successful sign-in or password reset clears the counter, and password recovery is never blocked.
- **Active-session inventory and revocation (`UC-32`):** Because `auth.sessions` is not exposed through PostgREST, Edge Functions (`list-sessions`, `revoke-session`, `revoke-other-sessions`) invoke `SECURITY DEFINER` PostgreSQL RPCs (`rpc_list_own_sessions_for_user`, `rpc_revoke_own_session_for_user`, `rpc_revoke_other_sessions_for_user`) under `service_role` to query and revoke `auth.sessions` / `auth.refresh_tokens` directly. Callers are identified strictly from their verified JWT, no raw tokens are returned, revocation is idempotent and audit-logged, and the current session ends only through normal sign-out.
- **Role and authorization:** `app_metadata.role` in the JWT is the source of truth (`student` or `admin`), and `profiles.role` is a display copy; both are written only by server code. RLS enforces row access, and Edge Functions additionally check role, account status (`active`, `restricted`, `inactive`), debt hold, membership entitlement, and reservation ban.
- **Revocation:** every protected handler reloads `profiles.status`, so a deactivated admin is refused even with an old token. Supabase Auth rate limits and generic login errors replace CAPTCHA; Cloudflare Turnstile is out of scope.
- **Secrets:** only the Supabase URL and anon key reach the browser. The service-role key and provider keys exist only in Edge Function secrets and CI.

### 3.6 Cloud file storage

**Supabase Storage**, a managed service of the Supabase platform, holds binary assets.

| Bucket | Visibility | Write | Read | Limit |
| :--- | :--- | :--- | :--- | :--- |
| `covers` | Public read | Staff | Anyone | 1 MB; JPEG/PNG/WebP |
| `avatars` | Private | Owner (`{uid}/avatar.jpg`) | Owner and staff via signed URL | 300 KB; JPEG |
| `evidence` | Private | Staff | Staff via signed URL | 10 MiB; JPEG/PNG/WebP |
| `imports` | Private | Staff | Staff; deleted after 7 days | 2 MB; CSV |

The local configuration defines these bucket settings; evidence and certain staff bucket policies are present in migrations. Avatar ownership policies and scheduled import cleanup require further implementation or environment verification.

### 3.7 External APIs and service integrations

| Service | Purpose | Failure behaviour |
| :--- | :--- | :--- |
| SMTP / transactional email provider (Resend, Brevo, or SendGrid) | Delivery of verification, reset, and notification email | Retries through the outbox; the in-app notification remains |
| Payment provider (simulator) | Membership, Premium fee, fine, damage, and loss payments; refunds | Local deterministic payment simulator (thin provider helper) |
| Embedding API (Google Gemini API) | Vectors for books and queries (English/Vietnamese, 1536-dim) | Assistant falls back to keyword retrieval (`rpc_search_books`) |
| LLM API (Google Gemini API) | Intent classification, query rewrite, and grounded answer | Assistant shows the retrieved book list without synthesis |
| Google Books, Open Library | ISBN metadata during cataloguing and import | Manual entry fallback |
### 3.8 Hosting, CI/CD, and testing

- **Hosting & Environments:** The SPA is deployed to a static host and global CDN over HTTPS; the backend is hosted on Supabase. Environments span local Docker stacks, automated CI, and cloud deployment (detailed in Container view §6).
- **CI/CD:** GitHub Actions executes linting, type-checking, spec-matrix traceability, pgTAP database tests, Edge Function smoke tests, and Playwright end-to-end tests.
- **Testing:** pgTAP covers database schema/RPC invariants and RLS; Playwright covers critical user journeys. Vitest and MSW are out of scope.

---

## 4. C4 Level 1 — System Context

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

### 4.1 Purpose of the view

The System Context view shows ShelfHelp as a single system, the people who use it, and the external systems it depends on. In the diagram, the two people are shown as person shapes, ShelfHelp is the single system box, external systems are the grey boxes, and each arrow is a directed dependency labelled with its purpose and protocol. Ownership, not hosting, defines the boundary: the team's application, schema, Edge Functions, and policies are inside ShelfHelp even though they run on the Supabase platform. The platform is shown as one external system at this level and is decomposed in the Level 2 view.

### 4.2 System Context diagram

<details>
<summary>Mermaid source</summary>

```mermaid
%%{init: {"c4": {"c4ShapeMargin": 70, "diagramMarginX": 40, "diagramMarginY": 20}}}%%
C4Context
    title System Context — ShelfHelp Smart Library Management System
    UpdateLayoutConfig($c4ShapeInRow="3", $c4BoundaryInRow="1")

    Person(student, "Student (Reader)", "Searches, borrows, reserves and pays for library material.")
    System(shelfhelp, "ShelfHelp", "Reader and admin web applications plus the library logic and configuration deployed on the Supabase platform.")
    Person(librarian, "Librarian (Admin)", "Runs catalog, circulation, money, acquisitions and reporting.")

    System_Ext(supabase, "Supabase Platform", "Auth, PostgreSQL, Storage, Realtime and Edge Functions; scheduled jobs via pg_cron and pg_net.")
    System_Ext(payment, "Payment Provider (simulator)", "Local simulated payment and refund endpoint.")
    System_Ext(ai, "AI Provider", "Embedding and LLM APIs for grounded research recommendations.")

    System_Ext(email, "Email Delivery Provider", "SMTP relay or transactional email service for verification, reset and notification email.")
    System_Ext(isbn, "Bibliographic Metadata Services", "Google Books and Open Library ISBN metadata.")

    Rel(student, shelfhelp, "Uses Reader Mode", "HTTPS")
    Rel(librarian, shelfhelp, "Uses Admin Mode", "HTTPS")
    Rel(shelfhelp, supabase, "Stores data, auth, functions", "HTTPS")
    Rel(shelfhelp, email, "Notification email", "SMTP/HTTPS")
    Rel(supabase, email, "Verification/Reset email", "SMTP")
    Rel(shelfhelp, payment, "Payments, refunds", "HTTPS")
    Rel(shelfhelp, ai, "Embeddings, answers", "HTTPS")
    Rel(shelfhelp, isbn, "ISBN metadata lookup", "HTTPS")

    UpdateRelStyle(student, shelfhelp, $offsetX="-50", $offsetY="-40")
    UpdateRelStyle(shelfhelp, payment, $offsetX="10")
    UpdateRelStyle(librarian, shelfhelp, $offsetX="-30", $offsetY="-34")
    UpdateRelStyle(shelfhelp, supabase, $offsetX="-90", $offsetY="-10")
    UpdateRelStyle(shelfhelp, email, $offsetX="-40", $offsetY="130")
    UpdateRelStyle(supabase, email, $offsetX="-135")
    UpdateRelStyle(shelfhelp, isbn, $offsetX="10", $offsetY="150")
```
</details>

![Diagram](mermaid/system-context.png)


Both people reach ShelfHelp over HTTPS: the Student through Reader Mode, the Librarian through Admin
Mode. ShelfHelp itself is a single system box, while everything it depends on sits outside the boundary —
the Supabase Platform, which supplies database, Auth, Storage, Realtime and Edge Functions. Supabase Auth
handles verification and reset mail through its configured email service; the application dispatches its
own notification email, calls the payment provider on the server, and queries the AI provider for
grounded answers. §5 records which of these integrations are implemented.

§4.3 describes the actors, §4.4 the external systems, and §4.5 explains each relationship in turn.

Source: `mermaid/system-context.mmd`.

### 4.3 People (actors)

| Actor | Description | Main goals | Use cases |
| :--- | :--- | :--- | :--- |
| **Student (Reader)** | University student using Reader Mode on a phone or laptop; may be a non-member or a Premium member. | Find and borrow books, manage loans, charges, and active sessions, reserve titles, suggest acquisitions, get AI recommendations | UC-01 to UC-18, UC-28, UC-32 |
| **Librarian (Admin)** | Library staff using Admin Mode on a desktop; holds the single `admin` role. | Maintain the catalog, run circulation, manage money, acquisitions, students, own active sessions, and reports | UC-02, UC-04, UC-13, UC-18, UC-19 to UC-32 |

Staff accounts cannot borrow; a staff member who is also a student uses a separate student account. The two roles do not form a generalisation hierarchy.

### 4.4 External systems

| External system | What it provides | Interaction with ShelfHelp |
| :--- | :--- | :--- |
| **Supabase Platform** | Managed backend: PostgreSQL, Auth, Storage, Realtime, Edge Functions runtime, scheduled jobs | The team's schema, functions, and policies are deployed there. The browser reads via PostgREST under RLS and authenticates through Supabase Auth; business writes run in Edge Functions and commit in one PostgreSQL transaction. Privileged `SECURITY DEFINER` SQL RPCs against `auth.sessions` back `UC-32`. |
| **Email Delivery Provider** | Delivery of verification, reset, and notification email | Supabase Auth sends verification and reset mail; the application dispatches notification email from its outbox. |
| **Payment Provider (simulator)** | Online payment and refunds | Payments and refunds use the local payment simulator via a thin shared provider helper; no card data is processed. |
| **AI Provider** | Embeddings and grounded answer generation | Embedding and LLM calls with data minimisation and server-side validation of retrieved book IDs. |
| **Bibliographic Metadata Services** | ISBN metadata (title, authors, publisher, year, description) | Used only during cataloguing and import; failure falls back to manual entry |

**Supporting services.** Static hosting and the CI toolchain are operational dependencies rather than business systems. They are described in §3.8 instead of being drawn as external system boxes. Cloudflare Turnstile and Sentry are out of scope for this project.

### 4.5 Explanation of the diagram

**The system.** ShelfHelp is one software system containing both Reader and Admin experiences and the server-side library logic. Users reach it over HTTPS; there is no native app and no public third-party API.

**The two actors.** The Student uses Reader Mode for personal goals: discovery, borrowing, payments, reservations, suggestions, notifications, and the assistant. The Librarian uses Admin Mode for operational goals: catalog accuracy, circulation, money, acquisitions, student management, and reporting. Both relationships represent browser traffic; the difference is the role and the authorized capabilities behind it.

**External dependencies.** The platform and providers are described in §4.4. The context diagram shows the end-state dependency set, which is stable across PA4 and PA5; §5 records which integrations are implemented.

### 4.6 Scope boundaries and assumptions

**Out of scope:** a real payment gateway, university student-information-system integration, procurement systems, e-books, native mobile apps, inter-library loan, multiple branches, offline mode, and self-hosted Supabase or other server infrastructure.

**Assumptions:** one library branch and one staff role; students have institutional email addresses; the catalog stays around or below 50,000 titles, where PostgreSQL search is sufficient; payment is simulated and no card data is processed; email is best-effort with an in-app notification as the durable record; Supabase remains the managed platform and hosting provider for the backend.

Feature and use-case traceability is maintained in the Level 2 container view and the Level 3 component view.

---

## 5. Implementation status

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

This section is the single place where implementation status is recorded, so the views above can describe the architecture without interruption. Status reflects repository code in `src/` through migration `0031` (`0031_pa5_unimplemented_completion.sql`); the code remains the authority. Items explicitly cut per `PA5-Scope-Cuts.md` are noted in the final column.

| Element | Built (in `src/` through `0031`) | Out of Scope / Future Work |
| :--- | :--- | :--- |
| **Web Application shell** | React 19.3.1 (`^19.2.8`) + Vite 8.3.5 (`^8.3.0`) SPA, role/status route guards, `React.lazy` / `Suspense` route-level code-splitting, top-level `ErrorBoundary`, `OfflineBanner`, app-wide 404, global reader status banners, `supabase-js` data access | TanStack Query and React Router (cut per `PA5-Scope-Cuts.md`) |
| **Identity and sessions** | Registration and OTP verification, sign-in/out (`sign-in`), password reset, JWT with `app_metadata.role`, server-enforced UC-02 lockout (`auth_login_attempts`, `Retry-After`), selectable *"Keep me signed in"* storage, UC-32 Active Sessions (`list-sessions`, `revoke-session`, `revoke-other-sessions`) for both Reader and Admin | Cloudflare Turnstile CAPTCHA (cut; replaced by Supabase Auth rate limits + UC-02 lockout) |
| **Catalog, circulation, and reporting** | Books, copies, search (`rpc_search_books`), import, write-off, inventory history, handover, return + condition correction, hardened & fee-bearing renewal (`DEC-52`), counter & online payments with idempotency, manual receipts & general reversals, Admin Dashboard KPIs & rankings (`UC-27`), Reports & CSV/Excel/PDF exports, People directory & lifecycle (`UC-31`) | — |
| **Reservations, wishlist, and fines** | Reservation queues (`UC-14`/`UC-29`), wishlist CRUD + availability notifications (`FR-SRCH-06` with 24h dedup), reader fines & fine-cap/auto-lost display, Payment History + PNG receipts, review create & edit (`FR-LOAN-04`), automated strike/hold expiry & reminder schedules | — |
| **Acquisitions and assistant** | Reader Suggestions (`UC-16`), Admin Acquisitions & batch receiving (`UC-24`/`UC-25`), ShelfHelp AI Assistant (`chat-send`, `_shared/ai.ts`, Google Gemini API, `chats`, `chat_messages`, `chat_usage_log`, HNSW `rpc_match_books`, inline `save-book` embedding sync, backfill script) | Background `embed-queue` worker (cut; replaced by inline sync + backfill script) |
| **Scheduled work & Realtime** | 11 `pg_cron` jobs (`ttl-notifications`, `job-nightly-loans`, `job-due-notifications`, `job-hold-expiry`, `job-payment-expiry`, `job-membership-reminders`, `job-pickup-warnings`, `unverified-cleanup`, `ttl-cleanup`, `reconcile`, `imports-storage-cleanup`), `job-email-outbox` Edge Function, and `supabase_realtime` publication on `notifications`, `copies`, `reservations`, `loan_items` | Custom `job_runs` table/UI (cut; uses `cron.job_run_details`) |
| **External integrations** | ISBN lookup (Google Books / Open Library), local simulated payment, Google Gemini API via `_shared/ai.ts`, `email_outbox` + `job-email-outbox` (Resend / webhook / local sink) | Full `_shared/adapters/` interface suite (cut; thin direct-fetch helpers used) |
| **Audit, testing, and operations** | Immutable `receipts`, `inventory_transactions`, `audit_logs`, `memberships`, `batch_activity`; 10 pgTAP suites (166 assertions in `src/supabase/tests/`); 4 Playwright E2E specs (`src/e2e/`); Supabase platform logs + `ErrorBoundary` | `copy_events`, `settings` table, Vitest, MSW, and Sentry (cut per `PA5-Scope-Cuts.md`) |

---

## 6. Related views

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

- **Level 1 — System Context:** **This document** (`System-Context.md`)
- **Level 2 — Container View:** `Container.md`
- **Level 3 — Component View:** `Component.md`
- **Level 4 — Deployment View:** `Deployment.md`
- **Source diagrams:** `mermaid/system-context.mmd`
