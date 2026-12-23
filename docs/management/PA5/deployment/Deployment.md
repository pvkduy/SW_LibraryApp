# ShelfHelp: Smart Library Management System
# PA5 Software Architecture — Deployment View (C4 Deployment)

**Version:** 2.1 (PA5 final release)

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 28/Nov/2026 | 1.3 | PA4 submission baseline: Vercel/Supabase (`ap-northeast-2`) topology, node catalogue, UC-02/UC-32 auth notes, and PA4 status | Nguyễn Anh Khôi |
| 09/Dec/2026 | 2.0 | PA5 final release: applied PA5 scope cuts (`Changes.md`), locked Google Gemini API, aligned local ports (`55321–55324`), added `chats` RLS writes, updated UC-32 SQL RPCs, and refreshed §4.5 topology status through migration `0031` | Nguyễn Anh Khôi |
| 23/Dec/2026 | 2.1 | Final PA5 consistency sweep through migration `0036`: added browser-to-bibliographic cover lookup edge (`Web Application → Bibliographic Metadata Services`), synced `0036` scope note, and updated E2E count to 5 Playwright specs | Nguyễn Anh Khôi |

---

## Table of Contents

- [1. Introduction](#1-introduction)
- [2. Mapping containers and platform services to infrastructure nodes](#2-mapping-containers-and-platform-services-to-infrastructure-nodes)
- [3. Deployment diagram](#3-deployment-diagram)
- [4. Infrastructure node catalogue](#4-infrastructure-node-catalogue)
  - [4.1 User Workstation / Mobile Device](#41-user-workstation--mobile-device)
  - [4.2 Static Hosting & Global Edge CDN](#42-static-hosting--global-edge-cdn)
  - [4.3 Supabase Managed Platform](#43-supabase-managed-platform)
    - [4.3.1 Edge Functions Runtime Node](#431-edge-functions-runtime-node)
    - [4.3.2 Managed Database Server Node](#432-managed-database-server-node)
    - [4.3.3 Supabase Managed Platform Services](#433-supabase-managed-platform-services)
  - [4.4 External Third-Party and Supporting Cloud Services](#44-external-third-party-and-supporting-cloud-services)
  - [4.5 Implementation status of the topology](#45-implementation-status-of-the-topology)
- [5. Deployment environments](#5-deployment-environments)
- [6. Security, networking, and resilience](#6-security-networking-and-resilience)
- [7. Related views](#7-related-views)

---

## 1. Introduction

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

### 1.1 Purpose

This document specifies the final PA5 **Deployment Architecture** for ShelfHelp. It maps each software container defined in the Container view to the physical, virtualized, and managed cloud infrastructure nodes that execute it, specifying the hardware/cloud services used, running containers, and inter-node communication protocols.

### 1.2 Scope

The deployment architecture maps the containers of every feature from PA1 through PA5 onto the infrastructure that runs them; §4.5 records the completed PA5 implementation state through migration `0036`.

1. **Production cloud topology:** Vercel serves the static SPA from its global CDN; Supabase Edge Functions, database, Auth, Storage and Realtime all run in AWS `ap-northeast-2` (Seoul).
2. **Local development topology:** Containerized local development stack orchestrated via Docker Desktop and the Supabase CLI.
3. **Continuous Integration (CI) topology:** Automated ephemeral test runners managed by GitHub Actions.

### 1.3 References

| ID | Document | Use in this document |
| :--- | :--- | :--- |
| R1 | `Container.md` | Authoritative software container catalogue and protocols (C4 Level 2) |
| R2 | `System-Context.md` | External systems and technological foundations (C4 Level 1) |
| R3 | `Component.md` | Internal module decomposition of Web Application and API (C4 Level 3) |
| R4 | `Changes.md` | Release change log |

---

## 2. Mapping containers and platform services to infrastructure nodes

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

The table below maps every runtime element of the production topology to the infrastructure node that executes it. The ownership boundary follows `Container.md` §2 and §4: the Web Application, the ShelfHelp API, and the PostgreSQL database are team-owned containers; Supabase Auth, Storage, and Realtime are managed platform services the team configures but does not operate; the remaining rows are external third-party systems.

| Runtime element | Element type | Target infrastructure node | Cloud / Hardware platform |
| :--- | :--- | :--- | :--- |
| **ShelfHelp Web Application** | Team-owned container (client-side SPA bundle) | **User Web Browser**, loaded from the global asset CDN | Client device (mobile/laptop) via the Vercel Edge Network |
| **ShelfHelp API** | Team-owned container (stateless serverless functions) | **Edge Functions Runtime Node** | Supabase Edge Runtime, Deno V8 isolates pinned to the project region `ap-northeast-2` alongside the database (see §4.3.1) |
| **PostgreSQL Database** | Team-owned container (schema, RLS, RPCs) on managed infrastructure | **Managed Database Server Node** | Supabase Managed PostgreSQL 15 on Linux, AWS `ap-northeast-2`, paid plan assumed for production (§6.3) |
| **Supabase Auth** | Managed platform service (not team-owned) | **Auth Service Node** | GoTrue microservice, Supabase Cloud, AWS `ap-northeast-2` |
| **Supabase Storage** | Managed platform service (not team-owned) | **Storage Service Node** | Supabase Storage, Node.js service backed by an S3-compatible object store, AWS `ap-northeast-2` |
| **Supabase Realtime** | Managed platform service (not team-owned) | **Realtime Cluster Node** | Supabase Realtime, Elixir / Phoenix Channels cluster, AWS `ap-northeast-2` |
| **Email Delivery Provider** | External system | **Email Cloud Service** | Transactional SMTP / API (Resend, Brevo, or SendGrid; Mailpit locally) |
| **Payment Provider (simulator)** | External system | **Payment Gateway Service** | Cloud HTTPS payment simulator |
| **AI Provider** | External system | **AI Platform Infrastructure** | Cloud embedding and LLM inference endpoints |
| **Bibliographic Metadata Services** | External system | **Bibliographic Repositories** | Google Books and Open Library public REST APIs |

---

## 3. Deployment diagram

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

<details>
<summary>Mermaid source</summary>

```mermaid
---
title: "Deployment diagram: ShelfHelp Smart Library Management System (Production)"
config:
  layout: dagre
  flowchart:
    nodeSpacing: 50
    rankSpacing: 100
    curve: basis
  theme: base
  themeVariables:
    clusterBkg: "#ffffff"
    clusterBorder: "#80808c"
    lineColor: "#44445a"
    edgeLabelBackground: "#f4f4f6"
    tertiaryColor: "#f4f4f6"
---
flowchart LR
    subgraph client["Web Browser [laptop, desktop or smartphone]"]
        webapp["<b>ShelfHelp Web Application</b><br/>[React 19.3.1, Vite 8.3.5]<br/>SPA with Reader and Admin modes"]
    end

    subgraph cdn["Static Hosting and Edge CDN [Vercel]"]
        assets["<b>Static Web Assets</b><br/>[HTML, JS, CSS, WebP]<br/>Minified SPA bundle"]
    end

    subgraph supa["Supabase Managed Platform [AWS ap-northeast-2]"]
        auth["<b>Supabase Auth</b><br/>[GoTrue, JWT, PKCE]<br/>Identity, OTP, sessions, roles"]
        storage["<b>Supabase Storage</b><br/>[S3-compatible]<br/>Covers, avatars, evidence, CSVs"]
        api["<b>ShelfHelp API</b><br/>[Edge Functions: Deno V8, TypeScript]<br/>Commands and scheduled jobs"]
        realtime["<b>Supabase Realtime</b><br/>[Phoenix Channels, WebSocket]<br/>Availability, notifications, loans"]
        db[("<b>PostgreSQL 15 on Linux</b><br/>Tables, RLS, triggers,<br/>ledgers, RPCs, pg_cron")]
    end

    subgraph ext["External Services"]
        email["<b>Email Provider</b><br/>Resend, Brevo or SendGrid"]
        payment["<b>Payment Simulator</b><br/>Payments and refunds"]
        ai["<b>AI Provider</b><br/>Embeddings and LLM"]
        isbn["<b>Bibliographic Services</b><br/>Google Books, Open Library"]
    end

    webapp -->|"Fetches SPA bundle<br/>HTTPS"| assets
    webapp -->|"Sign in<br/>PKCE"| auth
    webapp -->|"Files<br/>signed URLs"| storage
    webapp -->|"Commands<br/>HTTPS, JWT"| api
    webapp -->|"Live updates<br/>WSS, RLS"| realtime
    webapp -->|"Reads, own profile and cart<br/>PostgREST, RLS"| db
    webapp -->|"Cover lookup"| isbn

    auth -->|"Verification and reset email<br/>SMTP"| email
    api -->|"Notifications"| email
    api -->|"Verifies JWT, creates users"| auth
    api -->|"RPCs, service role"| db
    db -->|"pg_cron jobs via pg_net"| api
    realtime -->|"Reads change stream<br/>logical replication"| db

    api -->|"Payments, refunds"| payment
    api -->|"Embeddings, RAG"| ai
    api -->|"ISBN and cover lookup"| isbn

    classDef own fill:#eef0ff,stroke:#5b5fd6,color:#1a1a3a
    classDef managed fill:#f2f2f4,stroke:#80808c,color:#1a1a2a
    classDef external fill:#e4e4e8,stroke:#80808c,color:#1a1a2a
    class webapp,assets,api,db own
    class auth,storage,realtime managed
    class payment,ai,isbn,email external
```

</details>

![Diagram](mermaid/deployment.png)

*Deployment diagram: the Web Browser and Vercel Edge CDN, the Supabase Managed Platform in AWS `ap-northeast-2` (PostgreSQL, Edge Functions, Auth, Storage, Realtime), and external Email, Payment, AI, and Bibliographic services. Blue nodes indicate team-owned containers; light grey nodes indicate Supabase managed services; darker grey nodes indicate external third-party services.*

Every client-to-platform and API-to-external relationship is drawn explicitly (`PKCE` for Auth, signed URLs for Storage, `WSS + RLS` for Realtime, `PostgREST + RLS` for direct database reads/writes, `HTTPS + JWT` for API commands, and `HTTPS` for direct cover lookup).

Source: `mermaid/deployment.mmd`.

---

## 4. Infrastructure node catalogue

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

### 4.1 User Workstation / Mobile Device

| Property | Value |
| :--- | :--- |
| **Node type** | Client Physical Hardware & Browser Execution Environment |
| **Hardware / OS** | Student smartphones (iOS / Android), student laptops (macOS / Windows), librarian desktop workstations |
| **Execution container** | **ShelfHelp Web Application** executed within modern evergreen browsers (current versions of Google Chrome, Mozilla Firefox, Apple Safari, and Microsoft Edge). Camera barcode scanning varies across phones and browsers, so manual ISBN entry is always available as a fallback. |

**Description and responsibilities:**
The client hardware executes the compiled single-page application in browser memory. It renders both **Reader Mode** (optimized for mobile touchscreens and responsive viewports) and **Admin Mode** (optimized for multi-column desktop workflows), manages navigation through lightweight browser history state, and interfaces with device peripherals such as webcams for browser-native barcode scanning.

**Communication protocols:**
- **Static Hosting & CDN (Vercel):** Inbound download of static HTML/JS/CSS assets via **HTTPS (port 443)**.
- **PostgreSQL Database:** Catalog search and row reads, plus direct writes to personal `cart_items`, `notifications` (`read_at` on own rows), `chats` (`title` update / delete on own rows), and `profiles` contact fields via **PostgREST over HTTPS** under Row Level Security.
- **ShelfHelp API:** Invocation of business mutation commands over **HTTPS POST** with the caller's JWT bearer token.
- **Supabase Auth, Storage and Realtime:**
  - **Supabase Auth:** Registration, OTP verification, and JWT session refresh over **HTTPS / PKCE**.
  - **Supabase Storage:** Upload of avatars and evidence photos and retrieval of book covers via **HTTPS** with signed URLs.
  - **Supabase Realtime:** Ingestion of live availability counters and personal loan notifications via persistent **WebSocket (WSS, port 443)**.
- **Bibliographic Metadata Services:** Outbound **HTTPS** requests to public Open Library and Google Books endpoints from the Admin book editor for automatic and manual cover image lookup (and direct browser display of verified `covers.openlibrary.org` cover URLs).

---

### 4.2 Static Hosting & Global Edge CDN

| Property | Value |
| :--- | :--- |
| **Node type** | Distributed Edge Content Delivery Network (CDN) |
| **Cloud platform** | Vercel Global Edge Network |
| **Deployed assets** | **Static Web Assets**: Compiled, minified HTML5, ES modules (JavaScript), CSS, and optimized SVGs/images |

**Description and responsibilities:**
Hosts the immutable build output produced by Vite. Deployed automatically via Git push triggers in CI. Edge nodes cache static assets across geographically distributed Points of Presence (PoPs), serving readers with minimal round-trip latency, automatic HTTP/2 and HTTP/3 multiplexing, and Gzip/Brotli compression. Non-asset URL paths rewrite to `/index.html` to support client-side HTML5 History API routing.

**Communication protocols:**
- **Web Browser:** Serves cached assets to client browsers over **HTTPS (port 443)** with automated SSL/TLS certificate management.
- **CI Runner (GitHub Actions):** Ingests new production releases via secure deployment webhooks/APIs over **HTTPS**.

---

### 4.3 Supabase Managed Platform

The Supabase project and every persistent backend service (database, storage, auth, and realtime) are provisioned in the **AWS Seoul region (`ap-northeast-2`)**. The Edge Functions runtime is **region-pinned to the same region**, because every ShelfHelp command executes as a single PostgreSQL transaction and therefore gains nothing from running at a distant edge PoP.

#### 4.3.1 Edge Functions Runtime Node

| Property | Value |
| :--- | :--- |
| **Node type** | Serverless function runtime node, colocated with the database region |
| **Cloud service** | Supabase Edge Runtime (isolated Deno V8 workers pinned to `ap-northeast-2`) |
| **Containers running** | **ShelfHelp API** (stateless business command handlers and scheduled background job functions) |

**Description and responsibilities:**
Executes stateless TypeScript functions on Deno V8 isolates that run in the same region as the database. Validates incoming JSON payloads with shared domain validation and type guards, extracts and verifies caller identity from JWT tokens, reloads profile status to enforce debt holds and suspension policies, applies `@shelfhelp/shared` domain logic, and routes commands to PostgreSQL stored procedures in `ap-northeast-2`.

**Communication protocols:**
- **Web Application:** Receives command requests over **HTTPS POST** with JWT bearer authentication.
- **PostgreSQL Database:** Invokes transactional stored procedures via **PostgREST HTTPS** using the internal `service_role` key, within the same region.
- **Supabase Auth:** Invokes GoTrue administrative endpoints over **HTTPS** (`service_role`) to create and manage user records (`register-student`, `set-student-inactive`). Listing and revoking active sessions (`UC-32`) execute `SECURITY DEFINER` SQL RPCs against `auth.sessions` and `auth.refresh_tokens` under `service_role`.
- **PostgreSQL Database (`pg_cron`):** Receives background job trigger requests over **HTTPS** initiated by `pg_net` bearing the `x-job-secret` header.
- **External Providers:** Dispatches outbound HTTPS/SMTP calls to Email, Payment, AI, and Bibliographic APIs.

#### 4.3.2 Managed Database Server Node

| Property | Value |
| :--- | :--- |
| **Node type** | Managed Relational Database Node |
| **Cloud service** | Supabase PostgreSQL 15 on Linux. Production assumes a paid plan, but a pilot may run on the free tier with the plan limits checked before launch. |
| **Containers running** | PostgreSQL Database (`public` schema, `auth` schema, `storage` schema, extensions: `pg_trgm`, `unaccent`, `pgvector`, `pg_cron`, `pg_net`) |

**Description and responsibilities:**
The primary system of record. Enforces data integrity through foreign keys, check constraints, immutable ledger triggers, and deny-by-default Row Level Security (RLS). Houses all core transactional business logic inside security definer RPCs (`rpc_confirm_handover_for_admin`, `rpc_process_return_with_evidence_for_admin`, etc.), where mutation RPC execution is restricted strictly to `service_role`. Manages full-text search indexes (`tsvector`), vector similarity search (`pgvector` HNSW indexes), and scheduled crons via `pg_cron`.

**Communication protocols:**
- **Web Application:** Serves client reads and personal profile/cart writes over **PostgREST HTTPS** filtered by RLS.
- **ShelfHelp API:** Accepts RPC invocations from Edge Functions over **PostgREST HTTPS** authenticated via `service_role`.
- **Supabase Realtime:** Streams Write-Ahead Log (WAL) events to the Realtime cluster via **PostgreSQL logical replication**.
- **ShelfHelp API (`pg_cron`):** Dispatches outbound HTTP requests to Edge Function job handlers via the **`pg_net`** extension over HTTPS.

#### 4.3.3 Supabase Managed Platform Services

These three services are managed platform services, not team-owned containers (`Container.md` §2): the team configures them through platform settings and policies but does not operate their internals, so they are drawn as external containers on the Supabase node.

| Service node | Platform technology | Service running | Description & Protocols |
| :--- | :--- | :--- | :--- |
| **Auth Service Node** | GoTrue (Go microservice) | **Supabase Auth** (managed) | Manages OTP verification, sign-in, password hashing (bcrypt), sign-in throttling, session records (`auth.sessions`), refresh-token revocation, and JWT rotation with embedded `app_metadata.role`. Student registration is validated by `register-student` and created through the Admin API; direct public sign-up must be disabled in local config and managed Auth settings. Exposes HTTPS endpoints to Web App and API (never exposing `auth.sessions` via PostgREST); dispatches verification emails via external SMTP. Active-session listing/revocation (`UC-32`) runs via `SECURITY DEFINER` SQL RPCs under `service_role`. |
| **Storage Service Node** | Supabase Storage (Node.js service) | **Supabase Storage** (managed) | Multi-tenant object storage managing dedicated buckets (`covers`, `avatars`, `evidence`, `imports`); enforces bucket access policies (evidence photos are limited to 10 MiB) and serves private files via time-limited signed URLs over HTTPS. |
| **Realtime Cluster Node** | Phoenix Channels (Elixir / BEAM) | **Supabase Realtime** (managed) | Ingests table mutations from PostgreSQL via **logical replication** and broadcasts filtered updates (book availability counters, notifications, loan changes) to active clients over **WebSocket (WSS)** under RLS. |

---

### 4.4 External Third-Party and Supporting Cloud Services

| Service | Infrastructure / Service provider | Communication protocol | Role & Operational Characteristics |
| :--- | :--- | :--- | :--- |
| **Email Delivery Provider** | Resend, Brevo, or SendGrid cloud infrastructure | **SMTP (port 587) / HTTPS REST API** | Relays transactional verification OTPs, password reset links, and loan overdue reminder emails. Supabase Auth and the Edge Function email outbox queue connect via TLS-encrypted SMTP/HTTPS. |
| **Payment Provider (simulator)** | Cloud Web Service | **HTTPS REST API** | Simulates online student payments for membership purchases, fees, and fine settlements via a shared provider helper. |
| **AI Provider** | Google Gemini API (`gemini-embedding-001`, `gemini-3.5-flash-lite`) | **HTTPS REST API** | Generates semantic vector embeddings for book descriptions and powers grounded conversational recommendations with citations for the research assistant (`_shared/ai.ts`). |
| **Bibliographic Metadata Services** | Public Web APIs (Google Books, Open Library) | **HTTPS REST API** | Public bibliographic endpoints queried by `lookup-isbn` (metadata + `covers.openlibrary.org` cover fallback) and directly by the Admin book editor in the browser for automatic/manual cover image lookup. |

### 4.5 Implementation status of the topology

This table summarizes the deployed topology components implemented in `src/` through migration `0036`.

| Node or integration | Implemented in `src/` (through migration `0036`) |
| :--- | :--- |
| **Static Hosting & Edge CDN** | Vercel-ready Vite SPA build with `React.lazy` / `Suspense` route-level code-splitting (Admin chunks isolated from Reader mode) |
| **Edge Functions Runtime Node** | 50 business Edge Functions (+ `hello` and `_shared/{ai,auth,http,inventory-rpc}.ts`), colocated with Postgres in `ap-northeast-2`, including UC-02 `sign-in`, UC-32 session handlers, `chat-send`, inline `save-book` embedding sync, and `job-email-outbox` |
| **Managed Database Server Node** | Complete schema (`0001`–`0036`), RLS, immutable triggers, transactional RPCs, Vietnamese FTS, HNSW vector index (`books_embedding_hnsw_idx`) + `rpc_match_books`, virtual shelf auto-assigner (`0036`), and 11 `pg_cron` jobs tracked in `cron.job_run_details` |
| **Auth Service Node** | Registration (`register-student`), OTP verification, Supabase Auth rate limits, UC-02 server-enforced lockout & selectable session persistence, password reset, JWT issuance, and UC-32 session listing/revocation |
| **Storage Service Node** | Buckets for `covers`, `avatars` (owner RLS in `0021`), `evidence`, and `imports` + scheduled 7-day `imports-storage-cleanup` job |
| **Realtime Cluster Node** | `supabase_realtime` publication and frontend subscriptions for `notifications`, `copies`, `reservations`, and `loan_items` |
| **External integrations** | ISBN & cover lookup (Google Books / Open Library via `lookup-isbn` and browser cover lookup), local simulated payment, Google Gemini API (`_shared/ai.ts`), `email_outbox` + `job-email-outbox` |
| **Supporting services & testing** | CI pipeline (`.github/workflows/ci.yml` on port `55321`), static hosting, 13 pgTAP suites (210 assertions), 5 Playwright E2E specs (`src/e2e/`), `ErrorBoundary`, and Supabase platform logs |

---

## 5. Deployment environments

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

ShelfHelp defines four formal deployment environments, matching `Container.md` §6 and the three hosted Supabase projects (`dev`, `staging`, `prod`):

| Aspect | Local Development | Continuous Integration (CI) | Dev / Staging | Production |
| :--- | :--- | :--- | :--- | :--- |
| **Target Host** | Local developer workstation (macOS / Linux / Windows) | GitHub Actions virtual runner (`ubuntu-latest`) | Vercel preview deployment plus a separate hosted Supabase project (`staging`) | Vercel Edge Network plus Supabase Cloud (`ap-northeast-2`) |
| **Frontend Serving** | Vite Dev Server (`localhost:5173`) with HMR | Vite production build verification (`npm run build`) | Vercel preview URL per pull request, via HTTPS | Vercel global PoPs via HTTPS |
| **Edge Functions** | Local Deno runtime (`supabase functions serve`) | Deno smoke and integration tests against the local stack | Deployed to the staging Supabase project | Supabase Edge Runtime, region-pinned to `ap-northeast-2` |
| **Database** | Docker container (`supabase/postgres:15`) on port `55322` (`config.toml`; API on `55321`, Studio on `55323`) | Ephemeral Docker container initialized via Supabase CLI | Separate Supabase project; migrations applied by CI | Managed PostgreSQL 15 on a paid plan for automated daily backups and PITR; schema reproducible from migrations |
| **Auth & Storage** | Local GoTrue and Storage containers with in-memory mailer | Local Docker stack with test seed data | Staging Supabase project services | Supabase Auth and S3-compatible cloud storage |
| **Mail Handling** | Mailpit / Inbucket local webmail catcher (`localhost:55324`) | Null / mock mail transporter | Staging SMTP credentials, test recipients only | Production SMTP relay (Resend / Brevo) |
| **Testing Executed** | Manual exploratory testing, `pgTAP` database suites, and Playwright E2E tests | `npm run verify` (typecheck, spec-matrix), `npm run lint`, pgTAP database tests (`supabase test db`), Edge Function smoke test, Playwright E2E | Playwright against the preview deployment; migration dry run | Playwright smoke tests, production health checks |

---

## 6. Security, networking, and resilience

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

### 6.1 Network encryption and boundaries

- **Zero plaintext traffic:** All external and inter-node communication is strictly encrypted using **HTTPS (TLS 1.2+)** or **WSS** over port 443. Plain HTTP requests are redirected automatically at the CDN edge.
- **Mediation of client access:** Client browsers never connect to the PostgreSQL database directly (via database port 5432 or connection poolers). All browser data access is mediated through PostgREST over HTTPS under Row Level Security (RLS) policies, or delegated to serverless Edge Functions for transactional operations requiring elevated privileges.

### 6.2 Credential and secret management

- **Client exposure:** The frontend bundle receives only public parameters: the Supabase project URL (`VITE_SUPABASE_URL`) and the publishable/anonymous public key (`VITE_SUPABASE_PUBLISHABLE_KEY`).
- **Secret confinement:** The database `service_role` key, external email SMTP credentials, and AI provider API keys exist exclusively within Supabase Edge Function environment secrets and GitHub Actions CI secrets. They are never transmitted to client browsers.
- **Bootstrapping protection:** Supabase Auth rate limits, generic login errors, server-side failed-sign-in lockout (`429` + `Retry-After`), and per-function rate limits protect auth flows.
- **Observability:** A React error boundary + toast notifications cover browser errors alongside Supabase Edge Function/Postgres platform logs, the append-only `audit_logs` and `inventory_transactions` tables, and `cron.job_run_details` for scheduled job history.

### 6.3 Backup, recovery, and reliability

- **Automated database backups:** Automated daily physical backups and Point-in-Time Recovery (PITR) via continuous WAL archiving are provisioned per Supabase plan. Production assumes a **paid plan** because free-tier projects pause after inactivity, have capped backups and recovery, and stop cron jobs. The pilot may still run on the free tier once its limits are checked before launch, with jobs catching up on resume.
- **Schema as code:** In all tiers, the entire relational schema, table structures, RLS policies, triggers, seed data, and RPCs are version-controlled in `src/supabase/migrations/`. In the event of catastrophic infrastructure loss or environment replication, an identical database environment can be reproduced deterministically using `supabase db reset`.
- **Stateless compute:** Edge Functions and the frontend SPA maintain no local state; any failed worker isolate is terminated and replaced instantly without data loss.

---

## 7. Related views

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Nguyễn Anh Khôi

- **Level 1 — System Context:** `System-Context.md`
- **Level 2 — Container View:** `Container.md`
- **Level 3 — Component View:** `Component.md`
- **Level 4 — Deployment View:** **This document** (`Deployment.md`)
- **Source diagrams:** `mermaid/deployment.mmd`

Environment definitions are summarised in `Container.md` §6; §5 above gives the environment-specific infrastructure detail.
