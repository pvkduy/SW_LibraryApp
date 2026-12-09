# ShelfHelp: Smart Library Management System

# Master Test Plan

**Version:** 1.0  
**Date:** 30/Nov/2026  
**Document Identifier:** SH-TP-PA5  
**Course:** CS300 - CSC13002 - Introduction to Software Engineering | **Team:** HCD (Group 7) | **Process:** Scrum  

---

## Revision History

| Date | Version | Description | Author |
| :--- | :--- | :--- | :--- |
| 30/Nov/2026 | 1.0 | Initial Master Test Plan for PA5 final release, aligned with PA5 architecture, use cases, and vision baseline | Nguyễn Anh Khôi, Lê Văn Vĩ |

---

## Table of Contents

- [1. Introduction](#1-introduction)
  - [1.1 Purpose](#11-purpose)
  - [1.2 Scope](#12-scope)
  - [1.3 Intended Audience](#13-intended-audience)
  - [1.4 Document Terminology and Acronyms](#14-document-terminology-and-acronyms)
  - [1.5 References](#15-references)
- [2. Evaluation Mission and Test Motivation](#2-evaluation-mission-and-test-motivation)
  - [2.1 Background](#21-background)
  - [2.2 Evaluation Mission](#22-evaluation-mission)
  - [2.3 Test Motivators](#23-test-motivators)
- [3. Target Test Items](#3-target-test-items)
- [4. Outline of Planned Tests](#4-outline-of-planned-tests)
  - [4.1 Outline of Test Inclusions](#41-outline-of-test-inclusions)
  - [4.2 Outline of Other Candidates for Potential Inclusion](#42-outline-of-other-candidates-for-potential-inclusion)
  - [4.3 Outline of Test Exclusions](#43-outline-of-test-exclusions)
- [5. Test Approach](#5-test-approach)
  - [5.1 Initial Test-Idea Catalogs and Other Reference Sources](#51-initial-test-idea-catalogs-and-other-reference-sources)
  - [5.2 Testing Techniques and Types](#52-testing-techniques-and-types)
    - [5.2.1 Data and Database Integrity Testing](#521-data-and-database-integrity-testing)
    - [5.2.2 Function Testing](#522-function-testing)
    - [5.2.3 Business Cycle Testing](#523-business-cycle-testing)
    - [5.2.4 User Interface Testing](#524-user-interface-testing)
    - [5.2.5 Performance Profiling](#525-performance-profiling)
    - [5.2.6 Load Testing](#526-load-testing)
    - [5.2.7 Stress Testing](#527-stress-testing)
    - [5.2.8 Volume Testing](#528-volume-testing)
    - [5.2.9 Security and Access Control Testing](#529-security-and-access-control-testing)
    - [5.2.10 Failover and Recovery Testing](#5210-failover-and-recovery-testing)
    - [5.2.11 Configuration Testing](#5211-configuration-testing)
    - [5.2.12 Installation Testing](#5212-installation-testing)
- [6. Entry and Exit Criteria](#6-entry-and-exit-criteria)
  - [6.1 Test Plan](#61-test-plan)
    - [6.1.1 Test Plan Entry Criteria](#611-test-plan-entry-criteria)
    - [6.1.2 Test Plan Exit Criteria](#612-test-plan-exit-criteria)
    - [6.1.3 Suspension and Resumption Criteria](#613-suspension-and-resumption-criteria)
- [7. Deliverables](#7-deliverables)
  - [7.1 Test Evaluation Summaries](#71-test-evaluation-summaries)
  - [7.2 Reporting on Test Coverage](#72-reporting-on-test-coverage)
  - [7.3 Incident Logs and Change Requests](#73-incident-logs-and-change-requests)
  - [7.4 Smoke Test Suite and Supporting Test Scripts](#74-smoke-test-suite-and-supporting-test-scripts)
  - [7.5 Additional Work Products](#75-additional-work-products)
    - [7.5.1 Detailed Test Results](#751-detailed-test-results)
    - [7.5.2 Traceability Matrices](#752-traceability-matrices)
- [8. Testing Workflow](#8-testing-workflow)
- [9. Environmental Needs](#9-environmental-needs)
  - [9.1 Base System Hardware](#91-base-system-hardware)
  - [9.2 Base Software Elements in the Test Environment](#92-base-software-elements-in-the-test-environment)
  - [9.3 Productivity and Support Tools](#93-productivity-and-support-tools)
  - [9.4 Test Environment Configurations](#94-test-environment-configurations)
- [10. Responsibilities, Staffing, and Training Needs](#10-responsibilities-staffing-and-training-needs)
  - [10.1 People and Roles](#101-people-and-roles)
- [11. Iteration Milestones](#11-iteration-milestones)
- [12. Risks, Dependencies, Assumptions, and Constraints](#12-risks-dependencies-assumptions-and-constraints)
- [13. Management Process and Procedures](#13-management-process-and-procedures)
  - [13.1 Measuring and Assessing the Extent of Testing](#131-measuring-and-assessing-the-extent-of-testing)
  - [13.2 Problem Reporting, Escalation, and Issue Resolution](#132-problem-reporting-escalation-and-issue-resolution)
  - [13.3 Traceability Strategies](#133-traceability-strategies)
  - [13.4 Approval and Signoff](#134-approval-and-signoff)

---

## 1. Introduction

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Anh Khôi | **Edited by:** Lê Văn Vĩ

### 1.1 Purpose

The purpose of this Master Test Plan is to gather the information necessary to plan and control the test effort for the **ShelfHelp: Smart Library Management System** across its iterative builds and final PA5 release. It describes the testing approach and serves as the top-level plan used by Team HCD to direct verification activities.

This *Test Plan* for ShelfHelp supports the following objectives:

- Identifies the software items, database objects, and features (`FEAT-01` to `FEAT-26` and `UC-01` to `UC-32`) targeted by the tests.
- Identifies the motivation for and ideas behind the test areas to be covered.
- Outlines the testing approach, techniques, and automated/manual verification methods used.
- Identifies the required resources, test environments, tools, and role assignments across the 5-member team.
- Lists the deliverable elements of the test effort and the entry and exit criteria governing test execution.

### 1.2 Scope

This Test Plan addresses three levels of testing tailored to the ShelfHelp architecture:

1. **Database and Integration Testing:** Automated verification of PostgreSQL schema constraints, append-only ledger triggers, Row-Level Security (RLS) policies, and `SECURITY DEFINER` stored procedures (RPCs), alongside Supabase Edge Function command handlers (`src/supabase/tests/` and CI function smoke tests).
2. **System, End-to-End (E2E), and Manual Functional Testing:** Automated Playwright browser tests (`src/e2e/`) paired with an in-depth manual functional test suite covering at least **5 core Use Cases with $\ge 10$ test cases per use case ($\ge 50$ test cases total)**—explicitly including functional correctness and grounding validation of the **AI Research Assistant (`UC-17`)**—with documented execution results and linked bug reports.
3. **Static Verification and Traceability:** Automated linting (`oxlint`), strict TypeScript type-checking (`tsc`), and requirement-to-test-scenario traceability verification (`spec-matrix.mjs`).

Types of testing addressed in this plan include **Data and Database Integrity**, **Function**, **User Interface**, **Security and Access Control**, **Configuration**, and light **Performance and Concurrency** testing. Standalone unit test runners and mock layers (`Vitest`, `MSW`), external error/bot SaaS dependencies (`Sentry`, `Cloudflare Turnstile`), and enterprise stress, volume, failover, business cycle, and native installation testing are **excluded** from scope (detailed in Section 4.3).

### 1.3 Intended Audience

This document is written for the members of **Team HCD (Group 7)**—specifically the QA & Tester Lead, Project Manager, Scrum Master, and Developers—to align test execution, defect triage, and release readiness criteria. It is also intended for the **CS300 Course Instructors and Teaching Assistants** evaluating the PA5 testing deliverables and verification rigor.

### 1.4 Document Terminology and Acronyms

The table below defines the key domain terms, technical acronyms, and architectural concepts required to interpret this Test Plan:

| Term / Acronym | Definition |
| :--- | :--- |
| **Reader Mode / Admin Mode** | The two operating modes of the ShelfHelp web application: **Reader Mode** serves university students (`role = student`, mobile-first), and **Admin Mode** serves library staff (`role = admin`, desktop-first). |
| **Loan Request & Loan Item** | A **Loan Request** is a single checkout submission from a student's cart (`loan_requests`). Each book inside the request is tracked independently as a **Loan Item** (`loan_items`) moving through `awaiting_payment`, `payment_failed`, `ready_for_pickup`, `borrowed`, `overdue`, `returned`, `cancelled`, `expired`, or `lost`. |
| **Hold & Pickup Window** | A temporary lock (`status = 'held'`) placed on a specific physical copy when a loan item enters `awaiting_payment` (30-minute online / 48-hour counter window) or `ready_for_pickup` (48-hour counter collection window with a pickup code). |
| **Reservation Queue & Strike** | A strict first-in-first-out (FIFO) waitlist placed by an active member on an out-of-stock circulating book. Failing to collect a promoted hold within 48 hours records a **Strike** (1st strike = formal warning; 2nd strike within 180 days = 30-day reservation ban). |
| **Debt Hold & Restricted Account** | A student with any unpaid `charges` (overdue fines, damage fees, or replacement fees) is under a **Debt Hold**, blocking new checkouts, renewals, reservations, and handovers. A loan unreturned at 60 days overdue converts to `lost` and sets the account status to **Restricted** until settled and verified by staff. |
| **Write-Off Slip** | An immutable staff document (`writeoff_slips`) retiring one or more physical copies as permanently `lost`, `damaged` (irreparable, requiring photo evidence), or `retired` without deleting historical loan records. |
| **RLS (Row-Level Security)** | PostgreSQL security mechanism enforced on every table (`deny-by-default`). Restricts client PostgREST queries so students can read only active catalog records and their own personal rows, while blocking direct client writes to business tables. |
| **RPC (`SECURITY DEFINER`)** | PostgreSQL stored procedures that execute business mutations, row locking (`FOR UPDATE SKIP LOCKED`), and audit logging inside a single atomic ACID transaction. Direct `EXECUTE` is revoked from client roles (`anon`, `authenticated`) and granted exclusively to the server `service_role`. |
| **pgTAP** | A TAP-producing unit and integration testing framework for PostgreSQL used by Team HCD (`supabase test db`) to test database constraints, triggers, RLS policies, and RPC logic directly inside transactions. |
| **RAG & `pgvector` HNSW** | **Retrieval-Augmented Generation**: the AI Research Assistant embeds natural-language queries, retrieves matching library books via a PostgreSQL `pgvector` Hierarchical Navigable Small World (**HNSW**) cosine-distance index (`rpc_match_books`), and generates grounded recommendations restricted strictly to retrieved catalog IDs. |

### 1.5 References

| ID | Document Title | Version / Date | Source / Location |
| :--- | :--- | :--- | :--- |
| R1 | ShelfHelp Vision Document | v2.2 / 30/Nov/2026 | `PA5/vision-document/Vision-Document.md` |
| R2 | ShelfHelp Software Development Plan (Project Plan) | v3.0 / 09/Dec/2026 | `PA5/project-plan/Project-Plan.md` |
| R3 | Use-Case Diagrams and Use-Case Specifications (`UC-01` to `UC-32`) | v1.2 / 05/Dec/2026 | `PA5/use-case/Use-Case-Diagrams.md` & `PA5/use-case/use-case-specifications/UC01.md`–`UC32.md` |
| R4 | PA5 Use-Case Change Log | v1.1 / 05/Dec/2026 | `PA5/Changes.md` |
| R5 | Software Architecture — System Context View (C4 Level 1) | v1.5 / 09/Dec/2026 | `PA5/architecture/system-context/System-Context.md` |
| R6 | Software Architecture — Container View (C4 Level 2) | v1.5 / 09/Dec/2026 | `PA5/architecture/container/Container.md` |
| R7 | Software Architecture — Component View (C4 Level 3) | v1.6 / 09/Dec/2026 | `PA5/architecture/component/Component.md` |
| R8 | Software Architecture — Deployment View (C4 Deployment) | v1.5 / 09/Dec/2026 | `PA5/deployment/Deployment.md` |
| R9 | Team Contract & Project Proposal | v1.0 / Oct 2026 | `PA5/team-contract/team-contract.md` & `PA5/project-proposal/Project-Proposal.md` |

---

## 2. Evaluation Mission and Test Motivation

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Minh Phú | **Edited by:** Lê Văn Vĩ

### 2.1 Background

ShelfHelp is a responsive web-based library management platform designed for university academic libraries (client context: VNUHCM Libraries). It replaces manual paper-based and spreadsheet workflows by digitizing the lending cycle across two synchronized operating modes: a mobile-first **Reader Mode** for students (discovery, barcode scanning, cart/checkout, reservations, renewals, fine payments, and an AI research assistant) and a desktop-first **Admin Mode** for librarians (counter handover and return, condition grading, write-off slips, financial receipt ledgering, acquisition batches, and analytics).

Architecturally, ShelfHelp consists of a **React 19.3.1 + Vite 8.3.5** Single-Page Application (SPA) backed by the **Supabase platform (PostgreSQL 15, Supabase Auth, Storage, Realtime, and Deno Edge Functions)**. To guarantee financial and inventory accuracy, client browsers are denied direct write access to sensitive business tables; all business mutations execute via stateless Edge Functions that invoke single-transaction `SECURITY DEFINER` PostgreSQL RPCs protected by deny-by-default Row-Level Security (RLS). Testing is therefore centered on proving database transaction invariants, role authorization boundaries, and end-to-end user journeys.

### 2.2 Evaluation Mission

The mission of the evaluation effort for PA5 is to:

- **Verify the specification:** Confirm that the implemented features (`FEAT-01` to `FEAT-26`) and 32 use cases (`UC-01` to `UC-32`) satisfy all functional and non-functional requirements defined in the Vision Document, Use-Case Specifications, and Architecture views.
- **Find important functional and security defects:** Uncover regressions in multi-step state machines (loan lifecycle, reservation promotion, overdue fine accrual, and lost-book resolution) and ensure zero unauthorized data exposure or privilege escalation across student and admin roles.
- **Ensure release and demonstration readiness:** Certify that the Final Release build operates reliably with zero open critical or high-severity defects for the PA5 live demonstration.

### 2.3 Test Motivators

Testing in this project is driven by the following key motivators:

- **Quality & Technical Risks:**
  - *State Machine and Rule Parity:* Business logic for entitlements, fines, damage tiers, and reservation queue promotion spans shared TypeScript (`@shelfhelp/shared`) and transactional SQL RPCs.
  - *Concurrency and Hot-Row Contention:* Simultaneous checkouts for the last available copy of a high-demand textbook must never result in double holds or negative stock counts (`FOR UPDATE SKIP LOCKED`).
  - *Access Control and Ledger Immutability:* Students must never read other students' records, invoke admin RPCs, or mutate append-only tables (`receipts`, `inventory_transactions`, `audit_logs`).
- **Use Cases and Functional Requirements:** Full coverage of the 26 product features (`FEAT-01` to `FEAT-26`) and 32 active use cases (`UC-01` to `UC-32`), continuously audited by the repository's CI traceability gate (`spec-matrix.mjs`).
- **Non-Functional Requirements:** Responsive viewport layout compatibility (`360 px` to `1920 px`), Vietnamese diacritic-insensitive search accuracy, server-enforced sign-in lockout (`UC-02`), active-session revocation (`UC-32`), and graceful fallback when external AI or ISBN services fail.

---

## 3. Target Test Items

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Văn Vĩ | **Edited by:** Nguyễn Anh Khôi

The listing below identifies the software, database, and supporting product elements targeted for testing:

1. **ShelfHelp Web Application (`src/frontend/`):**
   - App Shell, lightweight browser-state router, React error boundary, and role/account-status route guards (`student` vs `admin`; `active`, `pending_verification`, `restricted`, `inactive`).
   - **Reader Mode Components:** Authentication & Profile (including `UC-02` lockout countdown, *"Keep me signed in"*, and `UC-32` active-session management), Catalog & Discovery (search, filters, book detail, barcode scanner, reviews, wishlist), Cart & Checkout (simulated payment), My Library (loans, renewals, reservations, charges, membership), and Notifications & AI Assistant.
   - **Admin Mode Components:** Admin Circulation & Queues (desk handover, return with condition grading, reservation queues, due/overdue reminders), Admin Catalog & Inventory (books, copies, bulk CSV import, inventory history, write-off slips), Admin Money & Reporting (receipts, reversals, manual receipts, KPI dashboard, CSV/Excel/PDF exports), and Admin Acquisitions & Students (suggestion review, acquisition batches, student account status controls).
2. **ShelfHelp API — Supabase Edge Functions (`src/supabase/functions/`):**
   - Shared middleware (`_shared/http.ts`, `_shared/auth.ts`, `_shared/ai.ts`, `_shared/inventory-rpc.ts`) and 50 stateless business command handlers across the 10 command families (Account & Sessions, Catalog & Inventory, Borrowing & Reservations, Money & Memberships, Circulation, Write-off, Acquisition, Notification, Assistant, and `job-email-outbox` alongside 11 pure-SQL `pg_cron` jobs).
3. **PostgreSQL Database Schema, RLS, Triggers, and RPCs (`src/supabase/migrations/`):**
   - Complete relational schema through `0031`: `profiles`, `books`, `copies`, `loan_requests`, `loan_items`, `reservations`, `reservation_strike_events`, `wishlists`, `cart_items`, `charges`, `payments`, `payment_idempotency_keys`, `receipts`, `notifications`, `inventory_transactions`, `writeoff_slips`, `writeoff_slip_copies`, `book_reviews`, `membership_plans`, `memberships`, `suggestion_groups`, `suggestions`, `batches`, `batch_lines`, `batch_activity`, `chats`, `chat_messages`, `chat_usage_log`, `email_outbox`, `audit_logs`, and `auth_login_attempts`.
   - Declarative `CHECK` and `UNIQUE` constraints, append-only immutability triggers (`reject_mutation()`), counter synchronization triggers, Vietnamese full-text search functions (`immutable_unaccent`, `normalize_vi_exact`, `rpc_search_books`), `pgvector` HNSW index and `rpc_match_books`, and transactional `SECURITY DEFINER` RPCs (`rpc_confirm_handover_for_admin`, `rpc_process_return_with_evidence_for_admin`, `rpc_settle_counter_charge_for_admin`, `rpc_mark_loan_lost_for_admin`, `rpc_cancel_reservation_staff_for_user`, `rpc_send_loan_reminders_for_admin`, `rpc_renew_loan_for_user`, `rpc_pay_reader_charges_for_user`, `rpc_submit_book_review_for_user`).
4. **Shared Domain Package (`src/shared/` — `@shelfhelp/shared`):**
   - Pure TypeScript domain rules, state enumerations, policy defaults, validation schemas, and standardized error reason codes.
5. **Managed Platform & External Service Integrations:**
   - Supabase Auth (GoTrue OTP verification, JWT role claims, session Admin API), Supabase Storage buckets and access policies (`covers`, `avatars`, `evidence`, `imports`), Supabase Realtime subscriptions, local simulated payment helper, ISBN lookup (Google Books / Open Library with manual fallback), Email outbox (Inbucket/Mailpit locally), and AI embedding/LLM provider helper with keyword-search fallback.

---

## 4. Outline of Planned Tests

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Anh Khôi | **Edited by:** Lê Văn Vĩ

### 4.1 Outline of Test Inclusions

Testing covers the following 12 functional groups, aligned directly with the traceability table in `PA5/architecture/container/Container.md` (§7), the Vision Features (`FEAT-01` to `FEAT-26`), the 32 Use Cases (`UC-01` to `UC-32`), and our automated/manual test suites:

| Feature Group (`Container.md` §7) | Features (`FEAT`) | Use Cases (`UC`) | Key Planned Verification Areas | Primary Test Levels & Scenarios |
| :--- | :--- | :--- | :--- | :--- |
| **1. Accounts, Identity & Profile** | `FEAT-01`, `FEAT-02` | `UC-01`–`UC-04`, `UC-31`, `UC-32` | Student registration with institutional email OTP; sign-in/out; 5-attempt / 15-min lockout (`429` + `Retry-After`); *"Keep me signed in"* refresh-token storage; password recovery; profile editing & avatar upload (`<= 300 KB`); active-session listing and remote revocation; admin account inactivation/restoration checklists. | pgTAP (`rls_test.sql`), Playwright E2E (`smoke.spec.ts`), Manual (`TS-01`–`TS-06`, `TS-32`, `TS-41`, `TS-42`, `TS-59`, `TS-61`, `TS-67`) |
| **2. Membership & Entitlements** | `FEAT-03` | `UC-05` | Standard vs. Yearly Premium plan display; simulated plan purchase and immutable entitlement snapshot creation; tier quota, duration, and renewal enforcement; 7-day expiry reminder; membership receipt reversal and termination. | Manual & Integration (`TS-14`, `TS-33`–`TS-36`) |
| **3. Catalog, Search, Barcode & Wishlist** | `FEAT-04`–`FEAT-07` | `UC-06`–`UC-08` | Diacritic-insensitive Vietnamese full-text search (`hóa`/`hoa`/`họa`, `Nguyễn`/`nguyen`, `Đặng`/`dang`); multi-facet filtering, sorting, and pagination; book detail physical shelf coordinates and live copy counters; camera ISBN barcode scan with manual fallback; wishlist toggle and stock alerts. | Playwright E2E (`reader-book.spec.ts`), pgTAP (`rls_test.sql`), Manual (`TS-07`–`TS-13`) |
| **4. Cart, Checkout & Payment** | `FEAT-08`, `FEAT-09` | `UC-09`, `UC-10` | Multi-item cart rules and quota validation; atomic checkout copy hold (`FOR UPDATE SKIP LOCKED`) with idempotency key; free path (`ready_for_pickup`, 48h window) vs. paid path (`awaiting_payment`, 30m online / 48h counter); simulated payment success, failure, retry, expiry, and cancellation with auto-refund. | Integration & Manual (`TS-14`–`TS-19`) |
| **5. Loans, Renewals, Reviews, Fines & Loss** | `FEAT-10`–`FEAT-14` | `UC-11`, `UC-12`, `UC-15`, `UC-18` | My Loans dashboard (ongoing vs. history); online due-date renewal rules; post-return book ratings and reviews (`book_reviews`); overdue fine accrual (`2,000 VND/day` policy / `5,000 VND/day` seeded demo rate, capped at `replacement_price`); 60-day chronic overdue lost conversion, account restriction, and resolution paths A/B. | pgTAP (`reader_loans_test.sql`, `circulation_test.sql`), Manual (`TS-22`–`TS-25`, `TS-28`–`TS-30`, `TS-61`) |
| **6. Reservations & Strikes** | `FEAT-16`, `FEAT-17` | `UC-14`, `UC-29` | Member reservation on zero-available circulating books; FIFO promotion on copy return (skipping at-limit members while keeping position); 48h hold expiry, first-strike warning, and second-strike 30-day reservation ban within 180 days; reader and admin queue cancellation. | pgTAP (`circulation_test.sql`), Playwright E2E (`reader-book.spec.ts`), Manual (`TS-37`–`TS-40`) |
| **7. Suggestions & Acquisitions** | `FEAT-18`–`FEAT-20` | `UC-16`, `UC-24`, `UC-25` | Student book suggestions and automatic ISBN clustering; admin approval/rejection; acquisition batch creation, PO export, ordering, and shipment receipt auto-cataloging. | Manual & Integration (`TS-44`–`TS-46`) |
| **8. Desk Circulation & Inventory** | `FEAT-21`–`FEAT-23` | `UC-19`–`UC-22`, `UC-26` | Book creation/editing with ISBN autofill and inline embedding sync; bulk CSV import; copy barcode generation and status changes; desk handover (`handover-items`) and return (`return-loan`) with condition grading and damage fee assessment; append-only `inventory_transactions` log; multi-copy write-off slips with photo evidence. | pgTAP (`circulation_test.sql`), Playwright E2E (`books.spec.ts`), Manual (`TS-20`, `TS-21`, `TS-24`–`TS-26`, `TS-31`, `TS-47`–`TS-52`, `TS-63`, `TS-66`) |
| **9. Receipts, Ledger & Reversals** | `FEAT-24` | `UC-13`, `UC-23` | Sequential receipt generation (`RC-YYYY-XXXXXX`); reader online and counter charge settlement; manual receipt with mandatory reason; linked negative reversal receipts (single reversal constraint); database trigger blocking `UPDATE`/`DELETE` on `receipts`. | pgTAP (`rls_test.sql`, `circulation_test.sql`, `reader_loans_test.sql`), Manual (`TS-21`, `TS-25`, `TS-53`, `TS-64`) |
| **10. Analytics & Reporting** | `FEAT-25` | `UC-27` | Executive dashboard KPIs, category borrowing turnover, most/least borrowed rankings, and CSV/Excel/PDF report exports. | Manual & Integration (`TS-54`, `TS-55`) |
| **11. AI Research Assistant** | `FEAT-26` | `UC-17` | Grounded RAG book recommendations via `pgvector` HNSW (`rpc_match_books`) and `chat-send`; pedagogical reading sequence; server-side filtering of hallucinated book IDs; availability filters; graceful fallback to keyword search (`rpc_search_books`) on AI provider failure. | Manual & Integration (`TS-56`, `TS-57`) |
| **12. Notifications & Reminders** | `FEAT-15` | `UC-28`, `UC-30` | In-app notification center (unread badge, mark read); due-soon and overdue scheduled reminders; admin due/overdue grouping and bulk "Remind All" with 24-hour per-student cooldown. | pgTAP (`circulation_test.sql`), Manual (`TS-27`, `TS-43`, `TS-65`) |

### 4.2 Outline of Other Candidates for Potential Inclusion

The following testing areas are identified as optional candidates that may be exercised on a best-effort basis if schedule buffer permits, or retained for post-course expansion:

- **Isolated Pure-Function Unit Tests (`node:test`):** As noted in `Deployment.md` (§4.5) and `Component.md` (§9.3), Node's built-in `node:test` runner is a lightweight candidate for testing pure helper functions in `@shelfhelp/shared` (such as Vietnamese diacritic normalization or pure fine calculation formulas) without introducing third-party test frameworks.
- **Automated Multi-Browser Playwright Matrix (Firefox & WebKit):** Extending automated Playwright CI runs from Desktop Chromium to include headless Firefox and WebKit/Safari engines, which are currently covered by manual cross-browser configuration checks (Section 5.2.11).
- **Automated Accessibility Auditing (`axe-core` / Lighthouse):** Running automated WCAG 2.1 AA contrast and ARIA compliance scans across all routes to supplement manual keyboard and DevTools accessibility checks.

### 4.3 Outline of Test Exclusions

The following test types, tools, and architectural features are **explicitly excluded** from this Test Plan, along with their engineering justifications:

- **Standalone Frontend Unit Test Runners & Mock Layers (`Vitest` and `MSW`):** Excluded to avoid maintaining a redundant test runner and mock layer alongside `pgTAP` and `Playwright`. Because business writes execute in PostgreSQL RPCs under RLS, mocking PostgREST/RPC responses in the browser provides low fidelity compared to running `pgTAP` and Playwright against the actual local Docker Supabase stack (`System-Context.md` §3.8, `Deployment.md` §4.5).
- **Business Cycle Testing (Section 5.2.3):** Excluded. Emulating daily, weekly, and monthly library cycles in real time over a simulated year is infeasible within a 10-week academic schedule. Time-sensitive business rules (48-hour hold expiry, 7-day membership reminders, 60-day chronic overdue lost conversion, 180-day strike window) are verified deterministically by seeding backdated timestamps in PostgreSQL and invoking the scheduled `job-*` handlers or RPCs directly.
- **Dedicated Load, Stress, and Volume Testing (Sections 5.2.6, 5.2.7, 5.2.8):** Excluded. ShelfHelp is deployed on managed cloud infrastructure (Supabase and Vercel) at a course demonstration scale. High-volume traffic generation against shared cloud tiers risks rate-limiting or project suspension and does not help achieve the evaluation mission. Concurrency safety is instead verified through targeted last-copy race and idempotency checks (Section 5.2.5).
- **Failover and Recovery Testing (Section 5.2.10):** Excluded. Physical server power interruptions, disk failures, and cluster failover are managed by Supabase (AWS `ap-northeast-2`) and Vercel Edge CDN (`Deployment.md` §6.3). Application-level schema reproducibility is verified via deterministic `supabase db reset` runs in CI.
- **Installation Testing (Section 5.2.12):** Excluded. ShelfHelp is a zero-install web application served over HTTPS to standard web browsers; there is no client installer, desktop executable, or native mobile app package.
- **Real Payment Gateways & Dedicated Optical Hardware:** Real financial transactions (live MoMo/VNPay merchant accounts) and dedicated USB laser barcode scanners are out of project scope (`Vision-Document.md` §4.2, `System-Context.md` §4.6). Testing uses the deterministic payment simulator and device webcams with manual ISBN entry fallback.
- **De-Scoped Architectural Plumbing:** As documented in `Changes.md` and the v1.4 Architecture views (`System-Context.md`, `Container.md`, `Component.md`, `Deployment.md`), the following items were simplified or cut for the course project and are excluded from testing:
  - *External SaaS Monitoring & CAPTCHA (`Sentry`, `Cloudflare Turnstile`):* Replaced by the React error boundary + Supabase platform logs, and Supabase Auth rate limits + server-side `429` sign-in lockout (`UC-02`).
  - *Background Embedding Queue (`job-embed-queue`):* Replaced by a one-time embedding backfill script and inline embedding sync in `save-book` when `embedding_hash` changes (`UC-19`).
  - *Custom `job_runs`, `copy_events`, and Runtime `settings` Tables:* Replaced by Supabase's built-in `cron.job_run_details`, the immutable `inventory_transactions` ledger, and build-time policy defaults in `@shelfhelp/shared` (`UC-05`).
  - *Third-Party Client Routers/Caches (`React Router`, `TanStack Query`) & Full `_shared/adapters/` Suite:* Replaced by the lightweight browser-state router, custom `supabase-js` hooks, and thin direct-fetch provider helpers (`_shared/ai.ts`).

---

## 5. Test Approach

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Minh Phú | **Edited by:** Lê Văn Vĩ

The ShelfHelp test approach combines **automated continuous integration gates** with **structured manual scenario verification**:

1. **Static & Traceability Gate (`npm run lint`, `npm run verify`):** Every pull request and push to `main` executes `oxlint`, strict TypeScript compilation across `@shelfhelp/shared`, Deno Edge Functions, and Playwright specs, and `src/scripts/spec-matrix.mjs` to ensure every functional requirement is linked to a valid test scenario.
2. **Database & RPC Layer (`pgTAP` via `npm run db:test`):** The local Supabase Docker stack is reset from scratch (`0001_init.sql` through the latest migration plus `seed.sql`), and `pgTAP` SQL test suites verify RLS row isolation, column-level grants, immutability triggers, and `SECURITY DEFINER` transactional RPCs independent of the user interface.
3. **Edge Function & End-to-End UI Layer (`Playwright` via `npm run e2e` & Manual Functional Tests):** Edge Functions are served against the local Supabase instance and verified via HTTP smoke tests and Playwright browser automation (`Chromium`), supplemented by a formal manual functional test campaign ($\ge 5$ use cases, $\ge 10$ test cases each, $\ge 50$ total) across Reader and Admin workflows using deterministic seeded accounts (`student@shelfhelp.edu.vn`, `admin@shelfhelp.edu.vn`).

### 5.1 Initial Test-Idea Catalogs and Other Reference Sources

Specific test cases, test data fixtures, and verification assertions are systematically derived and refined from the following project sources:

1. **32 RUP Use-Case Specifications (`PA5/use-case/use-case-specifications/UC01.md` to `UC32.md`):**
   - *Basic Flows* define the primary positive functional test cases for Reader and Admin workflows.
   - *Alternative and Exception Flows* directly drive negative and edge-case tests (e.g., `UC-02` 5-attempt failed sign-in lockout and `Retry-After` countdown; `UC-10` last-copy race condition and payment expiry; `UC-14` reservation hold expiry and 2-strike 30-day ban; `UC-17` AI provider outage fallback to keyword search; `UC-21` damaged return fee assessment; `UC-32` remote revocation of another device's session).
   - *Special Requirements and Pre/Postconditions* define the database state invariants checked before and after each test.
2. **Refined Spec Kit Feature Specifications & Traceability Matrix (`src/speckit/specs/` & `src/scripts/spec-matrix.mjs`):**
   - Throughout PA3 and PA4, Spec Kit generated baseline acceptance criteria and test scenarios (`TS-01` to `TS-67`) for implemented features. For PA5, the team reviews, validates, and refines these generated scenarios—correcting expected outputs to match actual business rules and error reason codes, adding missing boundary/negative edge cases (`EC-01` to `EC-39`), and expanding coverage into $\ge 50$ detailed manual functional test cases (including functional correctness and grounding checks for the AI Research Assistant).
3. **Vision Document Feature Catalogue & Non-Functional Requirements (`PA5/vision-document/Vision-Document.md` §5–§6):**
   - Supplies the 26 high-level feature acceptance goals (`FEAT-01` to `FEAT-26`) and measurable NFR targets (FCP $\le 2.0\text{ s}$, LCP $\le 3.0\text{ s}$, search latency $\le 500\text{ ms}$, auth/session latency $\le 800\text{ ms}$–$1.0\text{ s}$, viewport range `360 px`–`1920 px`, integer VND currency storage, and WCAG 2.1 AA accessibility).
4. **C4 Software Architecture & Deployment Views (`PA5/architecture/` & `PA5/deployment/Deployment.md`):**
   - Supply security boundary test ideas: verifying that client browsers can only write to personal `cart_items`, `notifications.read_at`, and granted `profiles` contact columns via PostgREST, that all mutation RPCs reject direct execution by `anon` and `authenticated` roles, and that Edge Functions return the standardized error envelope (`{ error: { reason, message, details } }`).
5. **Deterministic Database Seed Catalog (`src/supabase/seed.sql` & `src/scripts/seed-books.mjs`):**
   - Provides reproducible test fixtures across all entity states (verified/unverified/restricted students, admin staff, active and draft books, Vietnamese diacritic titles, copies in `available`/`held`/`borrowed`/`damaged`/`lost` states, active/overdue loans, reservation queues, unpaid charges, and financial receipts).

### 5.2 Testing Techniques and Types

#### 5.2.1 Data and Database Integrity Testing

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Exercise PostgreSQL schema constraints, triggers, Row-Level Security (RLS) policies, and transactional `SECURITY DEFINER` stored procedures (RPCs) independent of the React UI to detect unauthorized data mutation, constraint bypass, or ledger corruption. |
| **Technique:** | • Execute all 10 automated `pgTAP` test scripts (`rls_test.sql`, `circulation_test.sql`, `reader_loans_test.sql`, `assistant_test.sql`, `admin_complete_test.sql`, `audit_bugfixes_test.sql`, `reader_suggestions_test.sql`, `auth_lockout_test.sql`, `reader_reservations_test.sql`, `pa5_completion_test.sql` — 166 assertions total) against a freshly reset local Supabase PostgreSQL 15 instance.<br>• Seed valid and invalid fixture records and invoke each RPC (`rpc_confirm_handover_for_admin`, `rpc_process_return_with_evidence_for_admin`, `rpc_settle_counter_charge_for_admin`, `rpc_mark_loan_lost_for_admin`, `rpc_renew_loan_for_user`, `rpc_pay_reader_charges_for_user`, `rpc_submit_book_review_for_user`, `rpc_reserve_book`, `job_nightly_loans`, etc.) under simulated JWT claims.<br>• Attempt direct `UPDATE` and `DELETE` statements on immutable tables (`receipts`, `inventory_transactions`, `audit_logs`, `memberships`, `batch_activity`) to verify that `reject_mutation()` raises SQLSTATE `42501`. |
| **Oracles:** | • Self-verifying `pgTAP` assertions (`lives_ok`, `throws_ok`, `results_eq`, `is_empty`, `has_function_privilege`).<br>• Database state inspection confirming that `available_copies`, `loan_items.status`, `charges`, and `receipts` update atomically in a single transaction. |
| **Required Tools:** | • Supabase CLI (`supabase db reset`, `supabase test db`)<br>• Docker Desktop (PostgreSQL 15 container with `pgTAP` extension) |
| **Success Criteria:** | • 100% of `pgTAP` test assertions pass in local and GitHub Actions CI runs.<br>• All migrations and `seed.sql` apply cleanly from an empty database without SQL errors.<br>• Zero unauthorized client write paths or mutable ledger rows exist. |
| **Special Considerations:** | • Postgres RLS filters unauthorized `SELECT`/`UPDATE`/`DELETE` operations to `0 rows affected` without raising an error, whereas missing column/table privileges or failed `WITH CHECK` policies raise SQLSTATE `42501`; `pgTAP` tests must assert the exact expected behavior for each operation. |

#### 5.2.2 Function Testing

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Verify that end-to-end application features, Edge Function command handlers, AI-powered recommendation workflows, and business rules accept valid inputs, reject invalid inputs with standardized error reason codes, and produce expected state transitions across Reader and Admin modes. |
| **Technique:** | • **Manual Functional Test Campaign ($\ge 50$ Test Cases):** Select at least 5 core use cases (including `UC-17` AI Research Assistant) and design at least 10 functional test cases per use case by reviewing, refining, and expanding Spec Kit–generated test scenarios (`TS-01` to `TS-67`). Execute each test case against the implemented application and record the `Test Case ID`, `Execution Date`, `Status (Pass/Fail)`, and `Actual Result`.<br>• **Automated E2E & API Verification:** Execute Playwright E2E test suites (`smoke.spec.ts`, `books.spec.ts`, `reader-book.spec.ts`, `assistant.spec.ts`) and Edge Function smoke checks via `curl` / browser fetch to confirm adherence to the JSON error envelope (`{ error: { reason, message, details } }`).<br>• **AI Functional Correctness (`UC-17`):** Validate that natural-language prompts return grounded recommendations referencing only actual catalog titles (`rpc_match_books`), respect availability/language filters, strip hallucinated book IDs, and fall back to keyword search (`rpc_search_books`) on provider errors. |
| **Oracles:** | • Expected outcomes defined in use-case postconditions (`UC-01`–`UC-32`) and refined manual test case specifications.<br>• Automated Playwright DOM assertions and HTTP response status/payload checks.<br>• Local Inbucket/Mailpit webmail inspection (`localhost:55324`) for verification OTPs, password resets, and overdue reminder emails. |
| **Required Tools:** | • Manual Test Case & Execution Log (Markdown / Spreadsheet) and Web Browser<br>• Playwright Test (`@playwright/test`)<br>• Supabase Edge Runtime (`supabase functions serve`) & `curl` / `jq`<br>• Deterministic seed scripts (`src/supabase/seed.sql`, `src/scripts/seed-books.mjs`) & Inbucket/Mailpit (`localhost:55324`) |
| **Success Criteria:** | • At least 50 manual functional test cases across $\ge 5$ use cases (including AI functional validation) are executed with documented results, and every failed test case is linked to a formal Bug Report.<br>• All automated Playwright specs, CI Edge Function smoke tests, and `npm run spec-matrix` checks pass.<br>• Zero critical or high-severity functional defects remain open at Final Release. |
| **Special Considerations:** | • Time-dependent behaviors (overdue fine accrual, 48h hold expiry, 24h reminder cooldown, 60-day lost conversion) are tested by seeding backdated timestamps in PostgreSQL and invoking the target RPC or `job-*` handler directly rather than waiting in real time. |

#### 5.2.3 Business Cycle Testing

Not applicable. See Section 4.3 (Outline of Test Exclusions) for justification.

#### 5.2.4 User Interface Testing

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Verify that the React SPA user interface provides accurate navigation, responsive layouts across mobile (Reader Mode) and desktop (Admin Mode) viewports, proper UX state feedback (loading skeletons, empty states, inline validation errors, toast alerts, and confirmation modals), and accessibility compliance (`Vision-Document.md` §6.1, §6.4). |
| **Technique:** | • Traverse Reader and Admin screens across mobile (`360 px` width) and desktop (`1280 px`–`1920 px` width) viewports.<br>• Verify keyboard navigation (Tab order, Enter/Escape handling in dialogs), form validation focus movement, and button disablement during in-flight mutations.<br>• Inspect browser console and page error listeners in Playwright (`watchProblems` helper) to ensure zero uncaught runtime or React rendering errors. |
| **Oracles:** | • Visual and DOM verification against UI prototypes and use-case screen flows.<br>• Zero uncaught `pageerror` or `console.error` events during Playwright runs. |
| **Required Tools:** | • Playwright Test (Chromium browser automation)<br>• Browser Developer Tools (Chrome / Safari / Edge responsive device toolbar and accessibility inspector) |
| **Success Criteria:** | • All major Reader and Admin screens render without layout overflow or broken controls between `360 px` and `1920 px`.<br>• Loading, empty, error boundary, and destructive-action confirmation states function as specified. |
| **Special Considerations:** | • Camera barcode scanning (`UC-07`) depends on physical camera availability and permissions; UI testing must verify that denying camera permission cleanly presents the manual ISBN input fallback. |

#### 5.2.5 Performance Profiling

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Verify key responsiveness and concurrency safety targets from `Vision-Document.md` §6.2: fast initial page load, low-latency catalog search and session loading, and race-free concurrent checkout for the last available book copy. |
| **Technique:** | • **Page Load & API/Search Latency:** Measure initial page load (FCP $\le 2.0\text{ s}$, LCP $\le 3.0\text{ s}$), authentication/session inventory latency ($\le 800\text{ ms}$–$1.0\text{ s}$), and `rpc_search_books` query latency ($\le 500\text{ ms}$) on the seeded catalog using browser DevTools Network/Performance panels.<br>• **Checkout Concurrency & Replay Safety (`UC-10`, `TS-15`):** Dispatch two concurrent `checkout-cart` requests for a book with `available_copies = 1` to verify that `FOR UPDATE SKIP LOCKED` grants the hold to exactly one request while returning `409 NOT_AVAILABLE` to the second, and repeat a checkout with the same `idempotency_key` to confirm no duplicate loan is created. |
| **Oracles:** | • Browser DevTools timing metrics and PostgreSQL query execution times.<br>• Database state query confirming `available_copies >= 0` and at most one active `loan_items` hold per `copy_id`. |
| **Required Tools:** | • Chrome DevTools (Performance / Network / Lighthouse panel)<br>• Playwright / Node or `curl` concurrent request runner |
| **Success Criteria:** | • Catalog search, sign-in/session inventory, and standard mutations complete within target latency thresholds under normal demo conditions.<br>• Concurrent last-copy checkout tests produce zero double-allocated copies and zero negative stock counters. |
| **Special Considerations:** | • Measurements are conducted against the local Docker stack or hosted demo environment under single-user and light concurrent conditions; full multi-hundred-user load testing is excluded (Section 4.3). |

#### 5.2.6 Load Testing

Not applicable. Merged into the light performance and concurrency verification in Section 5.2.5; full load testing is excluded per Section 4.3.

#### 5.2.7 Stress Testing

Not applicable. See Section 4.3 (Outline of Test Exclusions) for justification.

#### 5.2.8 Volume Testing

Not applicable. See Section 4.3 (Outline of Test Exclusions) for justification.

#### 5.2.9 Security and Access Control Testing

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Verify application-level and database-level security controls (`Vision-Document.md` §6.3, `UC-02`, `UC-32`): deny-by-default Row-Level Security (RLS), role-based route and Edge Function guards, server-enforced sign-in lockout, active-session isolation, and secret confinement. |
| **Technique:** | • **Database RLS & Privilege Tests (`rls_test.sql`, `circulation_test.sql`, `reader_loans_test.sql`):** Execute queries as unauthenticated (`anon`), `student`, and `admin` users. Verify that students can read only their own `profiles`, `loan_items`, `charges`, and `receipts`, cannot read `books.embedding` or draft books, cannot escalate `profiles.role`, and cannot execute `SECURITY DEFINER` admin/mutation RPCs directly (`has_function_privilege = false`).<br>• **Route & API Authorization (`TS-04`, `TS-06`, `TS-61`):** Attempt to access `/admin/*` or invoke admin Edge Functions with a student JWT or an `inactive`/`restricted` account JWT; verify `403 FORBIDDEN_ROLE` or `ACCOUNT_NOT_ACTIVE`.<br>• **Sign-In Lockout & Session Security (`UC-02`, `UC-32`, `TS-02`, `TS-67`):** Submit 5 consecutive failed sign-in attempts within 15 minutes and verify the 10-minute server lockout (`HTTP 429` with `Retry-After`). Verify that `list-sessions` and `revoke-session` expose only the caller's own sessions without raw tokens and never store plaintext passwords in `localStorage` or `sessionStorage`.<br>• **Bundle & Storage Check (`TS-42`):** Verify that `service_role` keys are absent from client env/bundles and that Storage policies reject cross-user avatar uploads or oversized files (`> 300 KB` for avatars, `> 10 MiB` for evidence). |
| **Oracles:** | • `pgTAP` security assertions (`42501` insufficient privilege or `0 rows` affected).<br>• HTTP `401`, `403`, and `429` responses with matching error `reason` codes.<br>• Browser storage inspector confirming only revocable refresh tokens (when *"Keep me signed in"* is checked) and never passwords are persisted. |
| **Required Tools:** | • `pgTAP` (`supabase test db`)<br>• Playwright Test & Browser DevTools Application/Storage inspector<br>• `curl` for direct Edge Function token/role probing |
| **Success Criteria:** | • All 23+ RLS and privilege assertions in `rls_test.sql`, `circulation_test.sql`, and `reader_loans_test.sql` pass.<br>• Zero unauthorized cross-student data reads, direct client writes to protected tables, or privilege escalations are possible. |
| **Special Considerations:** | • Direct public sign-up on Supabase Auth is disabled in favor of the validated `register-student` Edge Function; testing must confirm unverified accounts (`pending_verification`) are blocked from borrowing and catalog mutations. |

#### 5.2.10 Failover and Recovery Testing

Not applicable. See Section 4.3 (Outline of Test Exclusions) for justification.

#### 5.2.11 Configuration Testing

| Item | Description |
| :--- | :--- |
| **Technique Objective:** | Verify that the ShelfHelp web application renders and operates properly across supported modern desktop and mobile browsers and responsive viewport sizes (`Vision-Document.md` §6.4). |
| **Technique:** | • Execute automated Playwright E2E regression tests on Desktop Chromium (`1280x720`).<br>• Perform manual smoke and layout verification of core Reader flows (mobile viewport `360 px`–`430 px`) and Admin flows (desktop viewport `1280 px`–`1920 px`) across the team's target browsers: **Google Chrome**, **Apple Safari** (macOS / iOS), **Microsoft Edge**, and **Mozilla Firefox**. |
| **Oracles:** | • Consistent UI rendering, functional interactive controls, and correct Vietnamese diacritic display in catalog views and exported reports across tested browsers. |
| **Required Tools:** | • Playwright Test (`chromium` project)<br>• Desktop and mobile browsers (Chrome, Safari, Edge, Firefox) and Chrome DevTools device emulation |
| **Success Criteria:** | • Core Reader and Admin workflows complete without browser-specific functional regressions or layout breakage on supported viewports. |
| **Special Considerations:** | • Browser-native camera barcode detection varies across browsers (e.g., desktop Firefox/Safari); configuration testing verifies that unsupported browsers smoothly fall back to manual ISBN/barcode entry. |

#### 5.2.12 Installation Testing

Not applicable. See Section 4.3 (Outline of Test Exclusions) for justification.

---

## 6. Entry and Exit Criteria

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Lê Minh Thuận | **Edited by:** Lê Văn Vĩ

### 6.1 Test Plan

#### 6.1.1 Test Plan Entry Criteria

Execution of a build test cycle under this Test Plan begins when the following criteria are met:

1. **Database & Migrations Ready:** All PostgreSQL migrations (`src/supabase/migrations/`) and deterministic seed files (`src/supabase/seed.sql`, `src/scripts/seed-books.mjs`) apply cleanly via `npm run db:reset` without SQL errors.
2. **Static Verification Passing:** `npm run lint` (`oxlint`) and `npm run verify` (`tsc --noEmit` across shared, Deno functions, and E2E specs, plus `npm run spec-matrix`) pass with zero errors.
3. **Local / Target Environment Operational:** The Supabase stack (PostgreSQL, Auth, Storage, Realtime, Edge Functions) and Vite frontend build (`npm run build` / `npm run dev`) start and respond to the `/functions/v1/hello` and `/` smoke checks.
4. **Feature Code Merged or PR Opened:** The target feature branch is submitted via Pull Request with clear Jira issue traceability or deployed to the target test environment.

#### 6.1.2 Test Plan Exit Criteria

Execution of the Test Plan for the PA5 Final Release is complete when:

1. **100% Automated CI Pipeline Green:** All four GitHub Actions CI jobs—`static` (lint, typecheck, spec-matrix), `db` (`pgTAP` suites), `functions` (Edge Function smoke test), and `e2e` (Playwright test suites)—pass on the `main` branch.
2. **Traceability Completeness:** `node src/scripts/spec-matrix.mjs` reports zero uncovered functional requirements (`FR-*`) and zero dangling test scenario references (`TS-*`).
3. **Manual Functional Test Suite Execution ($\ge 50$ Test Cases):** At least 5 core use cases (including the AI Research Assistant, `UC-17`) have been tested with at least 10 refined functional test cases per use case ($\ge 50$ total), with every execution recorded (`Test Case ID`, `Execution Date`, `Pass/Fail Status`, `Actual Result`).
4. **Bug Report & Defect Resolution Gate:** Every failed test case (including defects discovered and fixed during iterative testing) is linked to at least one structured Bug Report entry (`Bug ID`, `Description`, `Steps to Reproduce`, `Expected vs. Actual Result`, `Severity`, `Status`), and zero **Critical** or **High** severity defects remain open at release.
5. **Sign-Off:** The QA & Tester Lead, Product Owner, and Project Manager / Team Leader formally approve the release build and test summary report for the PA5 live demonstration.

#### 6.1.3 Suspension and Resumption Criteria

- **Suspension Criteria:** Testing is temporarily suspended if:
  1. A blocking defect prevents the local Supabase Docker stack from booting or causes `supabase db reset` migration failures.
  2. Authentication (`Supabase Auth` / `LoginPage`) or core routing (`App Shell`) fails completely, blocking access to downstream Reader or Admin screens.
  3. The hosted Supabase or external AI/email service experiences an unplanned outage during cloud integration verification.
- **Resumption Criteria:** Testing resumes once the responsible Developer resolves the blocking migration, runtime, or configuration defect, verifies that `npm run db:reset` and `smoke.spec.ts` pass locally, and deploys the fixed commit to the test branch.

---

## 7. Deliverables

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Lê Minh Thuận | **Edited by:** Lê Văn Vĩ

### 7.1 Test Evaluation Summaries

At the conclusion of the PA5 test effort (and summarized in Sprint Review minutes), the team delivers a **Test Summary Report** aggregating the manual functional test campaign and automated suites. The Test Summary includes:
- Total number of features / use cases tested ($\ge 5$ core use cases in the manual functional campaign plus automated CI suites).
- Total number of test cases executed ($\ge 50$ manual functional test cases, $\ge 10$ per selected use case).
- Number of **Passed** test cases and number of **Failed** test cases broken down per feature / use case.

### 7.2 Reporting on Test Coverage

Requirements-to-test coverage is measured and reported at two levels:
1. **Manual Functional Coverage:** Per-use-case breakdown confirming at least 10 refined functional test cases (covering positive basic flows, negative validation/gating flows, and boundary/edge cases, including AI functional correctness) for each of the $\ge 5$ selected use cases.
2. **Automated Specification Coverage:** Measured on every CI run by **`spec-matrix.mjs`** (`npm run spec-matrix`), which parses all functional requirements (`FR-*`) and test scenario mappings (`TS-*`), failing the build if any requirement lacks a test scenario.

### 7.3 Incident Logs and Change Requests

The team delivers a structured **Bug Report Log** documenting all defects discovered during the testing process (including bugs found on earlier runs and subsequently fixed prior to the final pass), tracked alongside Jira Bug issues (`SCRUM-xx`) and scope change logs (`PA5/Changes.md`). Each bug report entry records:
- **Bug ID** and **Linked Failed Test Case ID(s)** (every failed test case is linked to at least one bug report).
- **Description** and **Steps to Reproduce**.
- **Expected Result vs. Actual Result**.
- **Severity** (*Critical*, *High*, *Medium*, *Low*) and **Status** (*Open*, *Fixed / Verified*, *Closed*).

### 7.4 Smoke Test Suite and Supporting Test Scripts

The repository delivers an automated regression and smoke test suite executed on every Pull Request via `.github/workflows/ci.yml`:

- **Database `pgTAP` Test Scripts (`src/supabase/tests/` — 10 files, 166 assertions):** `rls_test.sql` (23), `circulation_test.sql` (30), `reader_loans_test.sql` (13), `admin_complete_test.sql` (27), `assistant_test.sql` (18), `reader_suggestions_test.sql` (16), `audit_bugfixes_test.sql` (9), `auth_lockout_test.sql` (9), `reader_reservations_test.sql` (9), and `pa5_completion_test.sql` (12).
- **Edge Function Smoke Script (`.github/workflows/ci.yml`):** Automated `curl` and `jq` verification of Edge Runtime boot on port `55321`, `200 OK` success envelope, and `400 VALIDATION_FAILED` error contract.
- **Playwright E2E Test Suite (`src/e2e/` — 4 specs):** `smoke.spec.ts` (app shell boot and signed-out login gate), `books.spec.ts` (catalog, book editor, copy management, and write-off flows), `reader-book.spec.ts` (student sign-in, catalog detail, wishlist toggling, and variant bottom sheet), and `assistant.spec.ts` (ShelfHelp AI Assistant chat, citation cards, and persistence).

### 7.5 Additional Work Products

#### 7.5.1 Detailed Test Results

1. **Manual Functional Test Case & Execution Document:** Contains the $\ge 50$ refined functional test cases across $\ge 5$ use cases, recording for each test case: **Test Case ID**, **Use Case / Feature Reference**, **Preconditions & Test Inputs**, **Expected Result**, **Execution Date**, **Status (`Pass` or `Fail`)**, and **Actual Result** (with linked Bug IDs for any failed executions).
2. **Automated CI Logs & Artifacts:** Automated test execution logs and Playwright HTML reports (including failure screenshots, traces, and videos retained for 7 days as GitHub Actions artifacts `playwright-report`) generated in `.github/workflows/ci.yml` and `src/e2e/test-results/`.

#### 7.5.2 Traceability Matrices

Bidirectional traceability matrices mapping features (`FEAT-01`–`FEAT-26`), use cases (`UC-01`–`UC-32`), architecture containers/components, manual test cases (`TC-*`), and automated test scenarios (`TS-01`–`TS-67`) are maintained across `PA5/architecture/container/Container.md` (§7), `PA5/architecture/component/Component.md` (§11), Section 4.1 of this Test Plan, the Manual Test Case Document, and the automated `src/scripts/spec-matrix.mjs` verification script.

---

## 8. Testing Workflow

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Văn Vĩ | **Edited by:** Nguyễn Anh Khôi

Team HCD integrates testing directly into its 2-week Scrum development workflow rather than treating it as a separate post-development phase:

1. **Spec Kit Review, Refinement & Test Case Design:** Before and during PA5 verification, the team reviews all previously generated Spec Kit acceptance criteria and test scenarios (`TS-01`–`TS-67`) from PA3 and PA4, refines inaccurate expected results, adds missing negative/boundary edge cases, and authors at least 50 formal functional test cases ($\ge 10$ per use case across $\ge 5$ core use cases, including the AI Research Assistant).
2. **Developer Local Verification:** While implementing a story on a feature branch (`feat/SCRUM-xx-*`), the assigned Developer writes or updates corresponding `pgTAP` SQL tests (`src/supabase/tests/`) and Playwright E2E specs (`src/e2e/`), running `npm run verify`, `npm run db:test`, and `npm run e2e` against their local Docker Supabase stack.
3. **Continuous Integration & Four-Eyes Peer Review:** Opening a Pull Request triggers the GitHub Actions CI pipeline (`.github/workflows/ci.yml`). In accordance with the Team Contract's **Four-Eyes Quality Principle**, a distinct reviewer inspects the code, and the QA & Tester Lead (Lê Văn Vĩ) verifies the feature against its use-case specification before merge.
4. **Manual Test Execution, Bug Reporting & Sign-Off:** At each build milestone (`Build 1` to `Final Release`), team members execute the assigned manual functional test cases against the running application, recording the execution date, `Pass`/`Fail` status, and actual results. Every failed test case is logged in the **Bug Report** with reproduction steps and severity, fixed on a branch, re-executed to verify resolution, and summarized in the final Test Summary table for Sprint Review sign-off.

---

## 9. Environmental Needs

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Minh Phú | **Edited by:** Lê Văn Vĩ

### 9.1 Base System Hardware

The following hardware and cloud infrastructure resources support the ShelfHelp test effort:

| Resource | Quantity | Name and Type |
| :--- | :---: | :--- |
| **Local Developer & Test Workstations** | 5 | Team member personal laptops (macOS / Windows) with $\ge 16\text{ GB}$ RAM and webcam (for optical barcode & avatar capture testing), running Docker Desktop and local browsers |
| **Client Mobile Test Devices** | $\ge 2$ | iOS and Android smartphones (or Chrome DevTools mobile device emulators) for Reader Mode responsive and camera barcode testing |
| **CI Virtual Test Runners** | Ephemeral (per PR/push) | GitHub Actions hosted runners (`ubuntu-latest`) executing Dockerized Supabase, Deno Edge Runtime, and headless Chromium |
| **Cloud Database & API Server** | 1 project per active tier | Supabase Managed Platform in AWS `ap-northeast-2` (Seoul): PostgreSQL 15, GoTrue Auth, S3-compatible Storage, Elixir Realtime, and Deno V8 Edge Functions |
| **Static Hosting & CDN** | 1 | Vercel Global Edge Network serving compiled React/Vite SPA production and preview bundles |

### 9.2 Base Software Elements in the Test Environment

The following base software elements are required in the local, CI, and cloud test environments:

| Software Element Name | Version | Type and Other Notes |
| :--- | :---: | :--- |
| **macOS / Windows 11 / Ubuntu Linux** | Current stable (`ubuntu-latest` in CI) | Operating Systems for developer workstations and CI runners |
| **Node.js & npm** | $\ge 20$ (`22` in CI) | JavaScript/TypeScript runtime and workspace package manager |
| **Docker Desktop / Docker Engine** | Current stable | Container runtime for the local Supabase stack |
| **PostgreSQL** | `15` (`supabase/postgres:15`) | Relational DBMS with `pgTAP`, `pg_trgm`, `unaccent`, `pgvector`, `pg_cron`, and `pg_net` extensions |
| **Deno Runtime** | Supabase Edge Runtime compatible | Serverless TypeScript runtime for Supabase Edge Functions |
| **React & Vite** | React `19.2.8` (`19.3.1` in C4 arch views) / Vite `8.3.0` (`8.3.5` in C4 arch views) | Frontend UI library and build/dev server (`http://127.0.0.1:5173`) |
| **Evergreen Web Browsers** | Latest 2 stable major versions | Google Chrome / Chromium (primary automated E2E browser), Apple Safari, Microsoft Edge, Mozilla Firefox |

### 9.3 Productivity and Support Tools

The following tools are employed to support the testing process:

| Tool Category or Type | Tool Brand Name | Vendor or In-house | Version |
| :--- | :---: | :---: | :---: |
| **E2E Functional & UI Testing** | Playwright (`@playwright/test`) | Microsoft (Open Source) | `^1.64.1` |
| **Database & RLS Unit/Integration Testing** | pgTAP (via `supabase test db`) | pgTAP / Supabase CLI | Supabase CLI `^2.122.1` |
| **Static Linter** | Oxlint (`oxlint`) | Oxc Project (Open Source) | `^1.81.0` |
| **Type Checker** | TypeScript (`tsc --noEmit`) | Microsoft (Open Source) | `^5.6.3` |
| **Requirements Traceability Checker** | `spec-matrix.mjs` | In-house (`src/scripts/spec-matrix.mjs`) | `1.0` |
| **Database Seeding Utility** | `seed.sql` & `seed-books.mjs` | In-house (`src/supabase/seed.sql`, `src/scripts/seed-books.mjs`) | `1.0` |
| **Local Email Testing Catcher** | Inbucket / Mailpit | Supabase Local Stack (`localhost:55324`) | Bundled with Supabase CLI |
| **CI/CD Automation** | GitHub Actions | GitHub | `.github/workflows/ci.yml` |
| **Project & Defect Tracking** | Jira Software | Atlassian | Cloud |

### 9.4 Test Environment Configurations

The following client configurations are supported and verified for ShelfHelp:

| Configuration Name | Description | Implemented in Physical / Emulated Configuration |
| :--- | :--- | :--- |
| **Student Mobile Configuration (Reader Mode)** | Mobile-first responsive viewport (`360 px`–`430 px` width) with touch navigation and device camera access for ISBN barcode scanning. | iOS Safari / Android Chrome on team smartphones + Chrome DevTools mobile emulation. |
| **Student & Staff Desktop Configuration (Reader & Admin Mode)** | Desktop-first responsive viewport (`1280 px`–`1920 px` width) with keyboard/mouse navigation, multi-column circulation tables, and file upload/export support. | Automated Playwright Desktop Chromium (`1280x720`) + Chrome, Safari, Edge, and Firefox on macOS/Windows laptops. |

---

## 10. Responsibilities, Staffing, and Training Needs

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Văn Vĩ | **Edited by:** Nguyễn Anh Khôi

### 10.1 People and Roles

In accordance with the Team Contract and Software Development Plan (`PA5/project-plan/Project-Plan.md` §3.2), all 5 members of Team HCD act as full-stack engineers contributing to test authoring and peer verification, while designated leads own test management, architecture, and infrastructure:

| Role | Minimum Resources Allocated | Assigned Team Member(s) & Specific Responsibilities |
| :--- | :---: | :--- |
| **Test Manager & Test Analyst (QA Lead)** | 1 (Part-time, ~10 h/week total project allocation) | **Lê Văn Vĩ (24125050 — Product Owner / QA & Tester Lead):**<br>• Leads the Master Test Plan, refines Spec Kit test scenarios (`TS-01`–`TS-67`), and compiles the final Test Summary and Bug Report.<br>• Designs and executes manual functional test cases ($\ge 10$ per assigned use case); verifies completed features against use-case specifications and evaluates exit criteria for release sign-off. |
| **Test Designer & Test System / Database Administrator** | 1 (Part-time, ~10 h/week total project allocation) | **Nguyễn Minh Phú (24125103 — Backend Lead):**<br>• Designs the automated test architecture (`pgTAP` database harness, Playwright E2E configuration, and GitHub Actions `.github/workflows/ci.yml`).<br>• Maintains the local Supabase Docker test bed and deterministic seed data (`seed.sql`, `seed-books.mjs`); refines and executes manual functional test cases ($\ge 10$ per assigned use case). |
| **Scrum Master & UI/Security Test Reviewer** | 1 (Part-time, ~10 h/week total project allocation) | **Nguyễn Anh Khôi (24125060 — Scrum Master / Frontend Lead / Team Leader):**<br>• Reviews frontend UI/UX conformance against prototypes and responsive/accessibility standards; coordinates sprint test review ceremonies.<br>• Refines and executes manual functional test cases ($\ge 10$ per assigned use case) and verifies security/session flows. |
| **Project Manager & Circulation/Ledger Tester** | 1 (Part-time, ~10 h/week total project allocation) | **Lê Minh Thuận (24125105 — Project Manager):**<br>• Tracks testing milestones, schedule dependencies, and deliverable packaging.<br>• Refines and executes manual functional test cases ($\ge 10$ per assigned use case) across circulation, inventory, and financial receipt workflows. |
| **AI & Spec Kit Traceability Lead / Tester** | 1 (Part-time, ~10 h/week total project allocation) | **Phạm Võ Khang Duy (24125098 — AI & Spec Kit Lead):**<br>• Maintains Spec Kit traceability (`spec-matrix.mjs`) and coordinates refinement of generated Spec Kit scenarios.<br>• Refines and executes manual functional test cases ($\ge 10$ per assigned use case), including functional correctness, grounding, and fallback validation of the RAG AI Research Assistant (`UC-17`). |

---

## 11. Iteration Milestones

**Performed by:** Nguyễn Anh Khôi | **Reviewed by:** Lê Minh Thuận | **Edited by:** Nguyễn Anh Khôi

The testing effort aligns with the 5-sprint schedule and build milestones defined in the Software Development Plan (`PA5/project-plan/Project-Plan.md` §4.2.1, §4.2.3, §4.2.4):

| Milestone | Planned Start Date | Actual Start Date | Planned End Date | Actual End Date |
| :--- | :---: | :---: | :---: | :---: |
| **Sprint 2 (PA2): Spec Kit Setup & Test Traceability Baseline (`M0`)** | 17/10/2026 | 17/10/2026 | 31/10/2026 | 31/10/2026 |
| **Sprint 3 (PA3): Use-Case Baseline & Build 1 Test Cycle (Auth FR, `rls_test.sql`, `smoke.spec.ts`)** | 31/10/2026 | 31/10/2026 | 14/11/2026 | 14/11/2026 |
| **Sprint 4 (PA4): Build 2 Test Cycle (Catalog, Cart, Circulation, Queues, `circulation_test.sql`, `reader_loans_test.sql`, `books.spec.ts`, `reader-book.spec.ts`)** | 14/11/2026 | 14/11/2026 | 28/11/2026 | 28/11/2026 |
| **Sprint 5 (PA5): Build 3 Test Cycle (Fines, Reminders, Receipts, RAG AI Assistant Integration, `assistant_test.sql`, `assistant.spec.ts`)** | 28/11/2026 | 28/11/2026 | 05/12/2026 | 05/12/2026 |
| **Sprint 5 (PA5): System Hardening, Full Regression (`admin_complete`, `audit_bugfixes`, `auth_lockout`, `reader_reservations`, `pa5_completion`) & UAT** | 05/12/2026 | 05/12/2026 | 10/12/2026 | 09/12/2026 (automated); manual UAT in progress |
| **Sprint 5 (PA5): Final Release Build Sign-Off & Live System Demo** | 08/12/2026 | 09/12/2026 | 12/12/2026 | TBD |

---

## 12. Risks, Dependencies, Assumptions, and Constraints

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Phạm Võ Khang Duy | **Edited by:** Lê Văn Vĩ

### Risks

| Risk | Likelihood | Impact | Mitigation Strategy | Contingency (Risk is realized) |
| :--- | :---: | :---: | :--- | :--- |
| **R1: Business Rule & State Machine Drift between TypeScript and SQL** | High | High | Keep pure business calculations in `@shelfhelp/shared` and enforce critical invariants in PostgreSQL constraints, triggers, and `SECURITY DEFINER` RPCs tested by `pgTAP`. | Treat database RPC constraints as authoritative; update shared TypeScript helpers and re-run `pgTAP` and Playwright suites. |
| **R2: Concurrent Checkout Race on Popular Books** | Medium | High | Use fixed lock ordering (`profiles` $\rightarrow$ `books` $\rightarrow$ `copies`) and `FOR UPDATE SKIP LOCKED` inside atomic checkout RPCs; enforce idempotency keys on `checkout-cart`. | Roll back conflicting transaction and return `409 NOT_AVAILABLE` or `429 RATE_LIMITED` with user retry guidance. |
| **R3: Missing or Misconfigured RLS Policy Exposes Student Data** | Medium | High | Enable deny-by-default RLS on every table, revoke direct `EXECUTE` on mutation RPCs from client roles, and maintain automated `pgTAP` tests per table and role. | Immediately block merge via CI `db` job failure; patch migration policy and re-verify with `npm run db:test`. |
| **R4: External LLM / Embedding API Latency, Quota, or Hallucination** | Medium | Medium | Isolate AI calls in `_shared/ai.ts`, validate returned book IDs server-side against `rpc_match_books` results, and implement automatic fallback to `rpc_search_books` keyword search. | Demonstrate fallback keyword retrieval and grounded pre-embedded catalog responses during live testing/demo. |
| **R5: Camera Barcode Scanning Inconsistency Across Devices** | Medium | Low | Always provide an inline manual ISBN/barcode text input fallback alongside the camera scanner modal (`UC-07`). | Switch to manual ISBN/barcode input during test execution or demonstration if device camera access is unavailable. |
| **R6: Free-Tier Cloud Infrastructure Pausing or Rate Limits** | Medium | Medium | Run primary automated testing (`pgTAP` and Playwright) against the local Dockerized Supabase stack; check hosted project status prior to staging/demo tests. | Wake hosted project before demo and keep local Docker stack ready as a self-contained backup environment. |

### Dependencies

| Dependency between | Potential Impact of Dependency | Owners |
| :--- | :--- | :--- |
| **Database Migrations & Seed Data (`src/supabase/migrations/`, `seed.sql`) $\rightarrow$ `pgTAP` and Playwright E2E Tests** | E2E and database tests rely on deterministic seeded UUIDs, accounts (`student@shelfhelp.edu.vn`), and catalog items; schema drift or broken seeds will cause false test failures. | Nguyễn Minh Phú (Backend Lead) |
| **Feature Spec Updates $\rightarrow$ CI `spec-matrix` Gate** | Adding or renaming a functional requirement (`FR-*`) without mapping it to a test scenario (`TS-*`) fails the required `static` CI job. | Phạm Võ Khang Duy (AI & Spec Kit Lead), Lê Văn Vĩ (Product Owner / QA & Tester Lead) |
| **Docker Desktop & Supabase CLI $\rightarrow$ Local & CI Test Execution** | Local `db:test` and `e2e` runs require Docker containers for Postgres, GoTrue, Storage, and Edge Runtime to boot cleanly. | All Developers |

### Assumptions

| Assumption to be proven | Impact of Assumption being incorrect | Owners |
| :--- | :--- | :--- |
| **Local Supabase Docker stack accurately mirrors hosted Supabase Cloud (`ap-northeast-2`) behavior.** | Deployment to production could reveal environment-specific CORS, secret, or SMTP differences. Mitigated by smoke testing the hosted deployment. | Nguyễn Minh Phú |
| **Deterministic Payment Simulator reliably represents online payment success, failure, and expiry states.** | Payment state transitions (`awaiting_payment` $\rightarrow$ `ready_for_pickup` / `payment_failed` / `expired`) would not be verifiable without external merchant credentials. | Lê Văn Vĩ, Lê Minh Thuận |
| **All 5 team members maintain 10 hours/week capacity with a 15–20% buffer for bug fixes and peer reviews.** | Late defect resolution in Sprint 5 could compress final regression testing before the 12/12/2026 deadline. | Nguyễn Anh Khôi (Scrum Master / Frontend Lead / Team Leader) |

### Constraints

| Constraint on | Impact Constraint has on test effort | Owners |
| :--- | :--- | :--- |
| **Fixed 10-Week Academic Schedule (Oct – 12/Dec/2026)** | Requires focusing test automation on high-risk database invariants (`pgTAP`) and core E2E paths (`Playwright`), cutting redundant unit/mock layers (`Vitest`/`MSW`) and enterprise load/failover tests. | Team HCD |
| **Free-Tier / Academic Cloud Quotas & Zero External Paid SaaS Requirement** | External monitoring (`Sentry`), bot CAPTCHA (`Cloudflare Turnstile`), and high-volume cloud load generation are excluded to avoid external secret dependencies and quota exhaustion. | Team HCD |

---

## 13. Management Process and Procedures

**Performed by:** Lê Văn Vĩ | **Reviewed by:** Nguyễn Anh Khôi | **Edited by:** Lê Văn Vĩ

### 13.1 Measuring and Assessing the Extent of Testing

Test progress and coverage are assessed at every Pull Request and Sprint Review using four metrics:

1. **Manual Functional Test Summary Metrics:** Number of features/use cases tested ($\ge 5$), total manual functional test cases executed ($\ge 50$, with $\ge 10$ per use case), and the count of **Passed** vs. **Failed** test cases per feature.
2. **Requirement Traceability Coverage:** Percentage of active functional requirements (`FR-*`) mapped to test scenarios (`TS-*`) (target: **100%**, enforced automatically by `npm run spec-matrix`).
3. **Automated Test Pass Rate:** Pass rate of `pgTAP` database assertions (`npm run db:test`), Edge Function smoke tests, and Playwright E2E test specs (`npm run e2e`) in GitHub Actions CI (target: **100%** on `main`).
4. **Bug Report & Defect Backlog Status:** Number of defects logged in the Bug Report (with 100% of failed test cases linked to a Bug ID) and open defects by severity (target at Final Release: **0 Critical, 0 High**).

### 13.2 Problem Reporting, Escalation, and Issue Resolution

1. **Reporting:** When a test case fails during manual execution or in CI, the tester records `Status = Fail` and the `Actual Result` on the test execution log and creates a linked **Bug Report** entry (and Jira issue) containing: **Bug ID**, **Linked Test Case ID**, **Description**, **Steps to Reproduce**, **Expected vs. Actual Result**, **Severity** (*Critical*, *High*, *Medium*, *Low*), and **Status**. Even defects fixed before the final test pass remain documented in the Bug Report to demonstrate iterative defect discovery and resolution.
2. **Resolution:** The Scrum Master / QA Lead assigns the defect to the responsible module Developer. The Developer implements the fix on a branch, re-executes the failed manual test case (or updates the relevant `pgTAP` / Playwright test), and submits a Pull Request for peer review under the Four-Eyes Principle.
3. **Escalation:** Any defect blocking a sprint milestone for more than 24 hours is escalated at the bi-weekly Scrum meeting so the Project Manager and Scrum Master can reallocate team buffer capacity.

### 13.3 Traceability Strategies

ShelfHelp enforces bidirectional traceability across four layers:

- **Vision Feature (`FEAT-01`–`FEAT-26`) & Use Case (`UC-01`–`UC-32`) $\leftrightarrow$ Architecture Components:** Maintained in `PA5/vision-document/Vision-Document.md`, `PA5/use-case/Use-Case-Diagrams.md`, `PA5/architecture/container/Container.md` (§7), and `PA5/architecture/component/Component.md` (§11).
- **Functional Requirement (`FR-*`) $\leftrightarrow$ Test Scenario (`TS-01`–`TS-67`):** Enforced automatically on every commit by `src/scripts/spec-matrix.mjs` and summarized by feature group in Section 4.1 of this Test Plan.
- **Code & Test Changes $\leftrightarrow$ Jira Issue Keys:** Enforced via branch naming (`feat/SCRUM-xx-*`) and Git commit messages.

### 13.4 Approval and Signoff

Initial approval of this Master Test Plan and final sign-off on its satisfactory execution for the PA5 release require agreement from the following Team HCD roles:

| Role | Incumbent Name | Student ID | Sign-Off Responsibility |
| :--- | :--- | :---: | :--- |
| **Product Owner / QA & Tester Lead** | **Lê Văn Vĩ** | 24125050 | Approves test plan scope, verifies test scenario execution, and signs off on exit criteria compliance. |
| **Scrum Master / Frontend Lead / Team Leader** | **Nguyễn Anh Khôi** | 24125060 | Approves UI/security verification and confirms zero blocking sprint backlog defects. |
| **Project Manager** | **Lê Minh Thuận** | 24125105 | Approves milestone completion and final PA5 deliverable packaging. |
| **Backend Lead** | **Nguyễn Minh Phú** | 24125103 | Confirms CI pipeline, database migrations, `pgTAP`, and Playwright suites are green. |
| **AI & Spec Kit Lead** | **Phạm Võ Khang Duy** | 24125098 | Confirms `spec-matrix` traceability and AI Research Assistant verification. |
