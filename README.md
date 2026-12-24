# ShelfHelp — Smart Library Management System

**Course:** CS300 / CSC13002 — Introduction to Software Engineering  
**Team:** HCD (Group 7)  
**Repository:** https://github.com/pvkduy/SW_LibraryApp

ShelfHelp is a full-stack university library management web application supporting two role-separated workspaces:

- **Reader Mode (Students):** Vietnamese diacritic-insensitive catalog search and filtering, ISBN barcode scanning, wishlists, multi-item borrowing cart, atomic checkout with free/online/counter payment paths, active loans, renewals, reviews, fines and PNG receipt exports, FIFO reservations, book procurement suggestions, notifications, active session management, and the **ShelfHelp AI** research recommendation assistant.
- **Admin Mode (Librarians):** Executive KPI dashboard, circulation desk handover and return with condition grading and damage fee assessment, counter payment settlement, catalog and copy lifecycle management (ISBN lookup, bulk CSV import, printable Code 128 barcode labels, write-off slips, immutable inventory audit log), reservation queue oversight and reminders, acquisition batches, student account management (including restricted-account restoration workflow), immutable financial receipt ledger with reversals, and CSV/Excel/PDF reporting.

---

## Tech Stack & Architecture

| Layer | Technology | Location |
| :--- | :--- | :--- |
| **Frontend (SPA)** | React 19.3.1, Vite 8.3.5, JavaScript | `src/frontend/` |
| **Backend API** | Supabase Edge Functions (Deno, TypeScript — 50+ handlers) | `src/supabase/functions/` |
| **Database** | PostgreSQL 15 via Supabase (36 migrations, RLS, triggers, `pg_cron`, `pgvector`, `pg_trgm`) | `src/supabase/migrations/` |
| **Auth & Storage** | Supabase Auth (JWT `app_metadata.role`, session management), Supabase Storage | `src/supabase/config.toml` |
| **AI Assistant (RAG)** | `pgvector` HNSW semantic search + Google Gemini API (with keyword fallback) | `src/supabase/functions/chat-send/` |
| **Shared Domain Logic** | `@shelfhelp/shared` (TypeScript types, entitlements, policy rules, reason codes) | `src/shared/` |
| **Testing & Verification** | `pgTAP` (13 suites / 210 assertions), Playwright E2E (5 specs), `oxlint`, `tsc`, `spec-matrix` | `src/supabase/tests/`, `src/e2e/` |
| **Specifications** | GitHub Spec Kit (`constitution.md` v1.2.0, `SHELFHELP_FULLSPEC.md`, 21 modular feature specs) | `src/speckit/` |

### Security & Data Integrity Highlights
- **Deny-by-default Row-Level Security (RLS)** on all tables; client browsers can read only authorized rows and cannot directly mutate protected business tables.
- **Server-authoritative transactional writes** via Edge Functions invoking `SECURITY DEFINER` PostgreSQL RPCs (`EXECUTE` revoked from `anon` and `authenticated`).
- **Concurrency & ledger safety:** `FOR UPDATE SKIP LOCKED` copy allocation, checkout/payment idempotency keys, and database triggers blocking `UPDATE`/`DELETE` on append-only tables (`receipts`, `inventory_transactions`, `audit_logs`, `memberships`, `batch_activity`).

---

## Repository Structure

```text
SW_LibraryApp/
├── docs/
│   └── management/PA5/         # Final PA1–PA5 deliverables (.md + .pdf), testing (.xlsx),
│                               # reflective report, AI usage reports, and per-student git logs
├── src/
│   ├── frontend/               # React + Vite SPA (Reader Mode & Admin Mode)
│   ├── shared/                 # @shelfhelp/shared domain rules and validation
│   ├── supabase/               # config.toml, 36 migrations, Edge Functions, seed data, 13 pgTAP suites
│   ├── e2e/                    # Playwright E2E test suites (5 specs)
│   ├── scripts/                # Catalog seeding, demo media, embedding scripts, spec-matrix gate
│   └── speckit/                # Spec Kit constitution, templates, scripts, and 21 feature specs
├── .github/                    # GitHub Actions CI workflow
├── package.json                # npm workspaces (src/frontend, src/shared, src/e2e)
├── package-lock.json           # Locked workspace dependencies
├── tsconfig.base.json          # Shared TypeScript base configuration
└── README.md
```

---

## Local Setup & Running the App

### Prerequisites

| Tool | Requirement | Check |
| :--- | :--- | :--- |
| **Node.js** | `>= 20` (recommended `24`) | `node --version` |
| **npm** | `>= 10` | `npm --version` |
| **Docker Desktop** | Running locally | `docker info` |

### 1. Install Dependencies

From the repository root:

```bash
npm install
```

This repository uses **npm workspaces** (`src/frontend`, `src/shared`, `src/e2e`), so dependencies are hoisted into the root `node_modules/`.

### 2. Start Local Supabase & Seed the Database

```bash
npm run db:start
npm run db:reset
```

`db:reset` applies all 36 migrations, loads the deterministic 200-book / 566-copy catalog with precomputed `pgvector` embeddings, and uploads local demo media.

### 3. Configure Environment Variables

**Frontend (required):**

```bash
cp src/frontend/.env.example src/frontend/.env.local
```

The default values in `src/frontend/.env.example` work out of the box with the local Supabase stack (`http://127.0.0.1:55321`). Never place `service_role` or cloud secret keys in `src/frontend/.env.local`.

**Edge Functions (optional — enables live Gemini LLM responses in ShelfHelp AI):**

```bash
cp src/supabase/.env.example src/supabase/.env.local
```

Add a `GEMINI_API_KEY` to `src/supabase/.env.local` if you want live Gemini synthesis; without a key, ShelfHelp AI falls back gracefully to PostgreSQL catalog search.

### 4. Serve Edge Functions & Frontend

Open two terminals from the repository root:

```bash
# Terminal 1 — Local Supabase Edge Functions runtime
npm run functions:serve

# Terminal 2 — Vite development server (http://localhost:5173)
npm run dev
```

### Local Service Endpoints

| Service | URL |
| :--- | :--- |
| **Web Application (Vite)** | http://localhost:5173 |
| **Supabase API / Auth / Functions** | http://127.0.0.1:55321 |
| **PostgreSQL** | `postgresql://postgres:postgres@127.0.0.1:55322/postgres` |
| **Supabase Studio** | http://localhost:55323 |
| **Mailpit (Local Email Inbox / OTPs)** | http://localhost:55324 |

### Seeded Local Demo Accounts

| Role | Email / Student ID | Password | Notes |
| :--- | :--- | :--- | :--- |
| **Student (Active, Clean)** | `student@shelfhelp.edu.vn` (`24125000`) | `Password123!` | Active account, 0 debt, seeded pickup & borrowed items |
| **Student (Overdue / Debt Hold)** | `minh.nguyen@shelfhelp.edu.vn` (`24125088`) | `Password123!` | Overdue loan with unpaid fine and waiting reservation |
| **Librarian (Admin)** | `admin@shelfhelp.edu.vn` | `Password123!` | Full access to `/admin` workspaces |

---

## Verification & Testing Commands

| Command | Description |
| :--- | :--- |
| `npm run verify` | Runs TypeScript checks (`shared`, Deno Edge Functions, E2E) and `spec-matrix` (`108/108` FR traceability) |
| `npm run lint` | Runs `oxlint` across workspace packages |
| `npm run build` | Builds the production Vite frontend bundle |
| `npm run db:test` | Runs all 13 `pgTAP` database test suites (210 assertions) |
| `npm run e2e` | Runs Playwright browser E2E tests (run `npm run e2e:install` once first) |
| `npm run seed:books:check` | Validates catalog seed invariants (ISBN checksums, fixture isolation) |

---

## Documentation & Spec Kit Index

- **PA5 Final Deliverables (`docs/management/PA5/`):**
  - `project-proposal/`, `team-contract/`, `app-survey/`
  - `vision-document/`, `project-plan/`
  - `use-case/` (`Use-Case-Diagrams`, `Use-Case-Specifications`, `UC01`–`UC32`)
  - `architecture/` (`system-context`, `container`, `component`), `deployment/`
  - `testing/` (`Test-Plan`, `test-cases-execution.xlsx`, `bug-report.xlsx`)
  - `reflective-report/`, `ai-usage-reports/`, `git-log/`
- **Spec Kit Artifacts (`src/speckit/`):**
  - `.specify/memory/constitution.md` (`v1.2.0`)
  - `specs/SHELFHELP_FULLSPEC.md` and `specs/000-core/` through `specs/014-platform/`
